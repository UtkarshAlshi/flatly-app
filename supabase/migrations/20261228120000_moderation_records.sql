-- Reports that can be judged and closed even after an account is deleted.
--
-- What is kept, and for how long (the privacy policy must match):
--   report evidence and notes   until 90 days after the report is resolved
--   email hash of an account    only if it was deleted while suspended or with
--                               an open report; cleared when the report is
--                               dismissed, or 1 year after the suspension
--   report and decision records 1 year, or while a suspension still applies
-- purge_moderation_records() applies these. flatly.retention holds the first
-- and last period.
alter table flatly.reports
  drop constraint reports_target_fkey,
  add column evidence jsonb,
  add column resolved_at timestamptz;
update flatly.reports set resolved_at=now() where status='resolved';
create index reports_target on flatly.reports (target) where status<>'resolved';
alter table flatly.moderation_actions alter column target drop not null;
alter table flatly.account_flags
  add column reason text,
  add column email_hash text,
  add column barred_until timestamptz;
create index barred_email on flatly.account_flags (email_hash) where email_hash is not null;

create function flatly.email_hash(email text) returns text
language sql immutable set search_path='' as $$
  select encode(sha256(convert_to(lower(trim(email)),'UTF8')),'hex') where nullif(trim(email),'') is not null
$$;

-- The suspended predecessor of an account that signed up again, if any.
create function flatly.barred_by(person uuid) returns uuid
language sql stable set search_path='' as $$
  select f.id from flatly.account_flags f join auth.users u on u.id=person
  where f.id<>person and f.email_hash=flatly.email_hash(u.email) and f.barred_until>now()
  order by f.barred_until desc limit 1
$$;

create function flatly.report_evidence(viewer uuid,person uuid,listing uuid) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object(
    'name',p.value->>'name','role',p.role,'about',p.value->>'about',
    'listing',(select jsonb_build_object('title',l.value->>'title','locality',l.value->>'locality',
        'about',l.value->>'about','rules',l.value->>'rules','photos',l.value->'photos')
      from flatly.listings l where l.owner=person and (listing is null or l.id=listing)),
    'messages',(select coalesce(jsonb_agg(jsonb_build_object(
        'from',case when m.sender=viewer then 'reporter' else 'reported' end,'body',m.body,'at',m.created_at) order by m.id),'[]')
      from (select m.* from flatly.messages m join flatly.interests i on i.id=m.interest
        where least(i.sender,i.recipient)=least(viewer,person) and greatest(i.sender,i.recipient)=greatest(viewer,person)
        order by m.id desc limit 20) m)
  ) from flatly.profiles p where p.id=person
$$;

create or replace function public.submit_report(person uuid,listing uuid,reason text,notes text) returns void language plpgsql security definer set search_path='' as $$
declare viewer uuid:=flatly.me();
begin
  if person is null or viewer=person then raise exception 'Invalid report target'; end if;
  perform flatly.lock_pair(viewer,person);
  perform flatly.me();
  if not exists(select from flatly.profiles where id=person)
    or (listing is not null and not exists(select from flatly.listings l where l.id=listing and l.owner=person))
  then raise exception 'Invalid report target'; end if;
  if (select count(*) from flatly.reports where reporter=viewer and created_at>now()-interval '1 day')>=10
  then raise exception 'Daily report limit reached'; end if;
  insert into flatly.reports(reporter,target,listing,reason,notes,evidence)
    values(viewer,person,listing,reason,trim(coalesce(notes,'')),flatly.report_evidence(viewer,person,listing));
end $$;

-- A photo named in an unresolved report stays until the report is resolved.
create or replace function flatly.photo_in_use(object_path text) returns boolean
language sql stable set search_path='' as $$
  select exists(select from flatly.listings l where l.value->'photos' ? object_path)
    or exists(select from flatly.photo_reservations r where r.path=object_path and r.created_at>now()-interval '15 minutes')
    or exists(select from flatly.reports r where r.status<>'resolved' and r.evidence->'listing'->'photos' ? object_path)
$$;

create or replace function public.request_deletion() returns void language plpgsql security definer set search_path='' as $$
declare viewer uuid:=auth.uid(); suspended boolean; hash text;
begin
  if viewer is null then raise exception 'Authentication required' using errcode='42501'; end if;
  perform flatly.lock_person(viewer);
  if exists(select from flatly.account_flags where id=viewer and status='deleted') then return; end if;
  if not exists(select from auth.users where id=viewer) then raise exception 'Account unavailable'; end if;
  suspended:=exists(select from flatly.account_flags where id=viewer and status='suspended');
  if suspended or exists(select from flatly.reports where target=viewer and status<>'resolved') then
    select flatly.email_hash(email) into hash from auth.users where id=viewer;
  end if;
  insert into flatly.account_flags as f(id,status,email_hash,barred_until)
    values(viewer,'deleted',hash,case when suspended then now()+interval '1 year' end)
    on conflict(id) do update set status='deleted',created_at=now(),email_hash=excluded.email_hash,barred_until=excluded.barred_until;
  delete from flatly.profiles where id=viewer;
end $$;

create or replace function flatly.moderate(ref uuid, decision text, operator text) returns void
language plpgsql set search_path='' as $$
declare report flatly.reports;
begin
  select * into report from flatly.reports r where r.id=ref and r.status<>'resolved' for update;
  if not found or decision is null or decision not in ('suspend','dismiss') or nullif(trim(operator),'') is null
    -- Reports from before this migration lost their target on deletion. They
    -- can only be dismissed.
    or (decision='suspend' and report.target is null)
  then raise exception 'Invalid moderation action'; end if;
  if report.target is not null then perform flatly.lock_person(report.target); end if;
  if decision='suspend' then
    insert into flatly.account_flags as f(id,status,reason) values(report.target,'suspended',report.reason)
      on conflict(id) do update set reason=coalesce(f.reason,excluded.reason),
        barred_until=case when f.status='deleted' and f.email_hash is not null
          then coalesce(f.barred_until,now()+interval '1 year') end;
  end if;
  update flatly.reports set status='resolved',resolved_at=now() where id=ref;
  if not exists(select from flatly.reports r where r.target=report.target and r.status<>'resolved') then
    update flatly.account_flags set email_hash=null where id=report.target and barred_until is null;
  end if;
  insert into flatly.moderation_actions(report,target,decision,operator) values(ref,report.target,decision,trim(operator));
end $$;

-- Lifts a suspension, including one carried over from a deleted account with
-- the same email. It never undoes a deletion.
create or replace function public.reinstate_account(account uuid,operator text) returns void
language plpgsql security definer set search_path='' as $$
declare lifted boolean;
begin
  if account is null or nullif(trim(operator),'') is null then raise exception 'Invalid moderation action'; end if;
  perform flatly.lock_person(account);
  delete from flatly.account_flags where id=account and status='suspended';
  lifted:=found;
  update flatly.account_flags f set email_hash=null,barred_until=null
    where f.barred_until is not null and (f.id=account
      or f.email_hash=(select flatly.email_hash(u.email) from auth.users u where u.id=account));
  if not (lifted or found) then raise exception 'Account is not suspended'; end if;
  insert into flatly.moderation_actions(report,target,decision,operator) values(null,account,'reinstate',trim(operator));
end $$;

create or replace function public.moderation_queue() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by created_at,id),'[]')
  from (select q.id,q.reporter,q.target,q.listing,q.reason,q.notes,q.created_at,q.evidence,
      coalesce((select f.status from flatly.account_flags f where f.id=q.target),
        case when q.target is null then 'deleted' else 'active' end) as target_status,
      (select count(*) from flatly.moderation_actions a where a.target=q.target and a.decision='suspend') as earlier_suspensions
    from flatly.reports q where q.status='open' order by q.created_at,q.id limit 100) r
$$;

-- Change a period with a plain update; the next purge applies it.
create table flatly.retention (
  only_row boolean primary key default true check (only_row),
  evidence interval not null default '90 days' check (evidence>=interval '1 day'),
  cases interval not null default '1 year' check (cases>=evidence)
);
insert into flatly.retention default values;
alter table flatly.retention enable row level security;

create function public.purge_moderation_records() returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare keep flatly.retention; cleared integer; closed integer; unbarred integer;
begin
  select * into keep from flatly.retention;
  update flatly.account_flags set email_hash=null,barred_until=null where barred_until<=now();
  get diagnostics unbarred=row_count;
  delete from flatly.reports where status='resolved' and resolved_at<now()-keep.cases;
  get diagnostics closed=row_count;
  -- A suspension that still applies keeps its history for an appeal.
  delete from flatly.moderation_actions a where a.created_at<now()-keep.cases
    and not exists(select from flatly.account_flags f where f.id=a.target
      and (f.status='suspended' or f.barred_until is not null));
  update flatly.reports set evidence=null,notes=''
    where status='resolved' and resolved_at<now()-keep.evidence and (evidence is not null or notes<>'');
  get diagnostics cleared=row_count;
  return jsonb_build_object('reports',cleared,'cases',closed,'emails',unbarred);
end $$;

-- A read-only backlog count for an unattended alert. The caller presents a
-- token whose hash an operator stored, so the alert never holds an admin key.
create table flatly.alert_tokens (
  hash text primary key check (hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
alter table flatly.alert_tokens enable row level security;
create function public.moderation_backlog(token text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if token is null or length(token)<32 or not exists(select from flatly.alert_tokens
      where hash=encode(sha256(convert_to(token,'UTF8')),'hex'))
  then raise exception 'Not allowed' using errcode='42501'; end if;
  return jsonb_build_object(
    'open_reports',(select count(*) from flatly.reports where status='open'),
    'overdue_deletions',(select count(*) from flatly.account_flags f join auth.users u on u.id=f.id
      where f.status='deleted' and f.created_at<now()-interval '1 day'));
end $$;

revoke all on flatly.retention,flatly.alert_tokens,flatly.photo_removals from public,anon,authenticated;
revoke execute on function flatly.email_hash(text),flatly.barred_by(uuid),flatly.report_evidence(uuid,uuid,uuid),
  public.purge_moderation_records(),public.moderation_backlog(text) from public,anon,authenticated;
grant execute on function public.purge_moderation_records() to service_role;
grant execute on function public.moderation_backlog(text) to anon;
