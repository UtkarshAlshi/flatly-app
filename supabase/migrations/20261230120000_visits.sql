-- Which days each person opened Flatly, and weekly totals for the beta.
--
-- A visit is one row per person per day in India: no time of day, device,
-- screen or location. It goes with the sign-in record when an account is
-- purged. The saved weekly totals name nobody, so they stay.
create table flatly.visits (
  account uuid references auth.users on delete cascade,
  day date,
  primary key (account,day)
);
create index visits_day on flatly.visits (day);
-- The operator's own and made-up accounts, left out of every total.
create table flatly.test_accounts (
  account uuid primary key references auth.users on delete cascade
);
create table flatly.weekly_reports (
  day date primary key,
  signed_up integer not null,
  seekers_set_up integer not null,
  hosts_set_up integer not null,
  rooms_listed integer not null,
  rooms_open integer not null,
  rooms_marked_filled integer not null,
  requests integer not null,
  connections integer not null,
  two_way_chats integer not null,
  messages integer not null,
  weekly_users integer not null,
  daily_users numeric(8,1) not null,
  could_return integer not null,
  returned integer not null,
  reports integer not null
);
alter table flatly.visits enable row level security;
alter table flatly.test_accounts enable row level security;
alter table flatly.weekly_reports enable row level security;

create function flatly.india_today() returns date language sql stable set search_path='' as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

-- The app already calls this each time it opens, so versions up to 0.1.5 are
-- counted too. Unchanged except for the visit, which waits until the person
-- may use the app and has accepted any published privacy policy.
create or replace function public.account_status() returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare person uuid:=auth.uid(); flag flatly.account_flags; state text:='active'; accepted boolean;
begin
  if person is null then raise exception 'Authentication required' using errcode='42501'; end if;
  select * into flag from flatly.account_flags where id=person;
  if flag.id is null then
    select * into flag from flatly.account_flags where id=flatly.barred_by(person);
    if flag.id is not null then state:='suspended'; end if;
  else
    state:=flag.status;
  end if;
  if not exists(select from auth.users where id=person) then state:='deleted'; end if;
  accepted:=not flatly.policies_pending(person);
  if state='active' and accepted then
    insert into flatly.visits(account,day) values(person,flatly.india_today()) on conflict do nothing;
  end if;
  return jsonb_build_object('status',state,'reason',case when state='suspended' then flag.reason end,
    'policies',public.current_policies(),'accepted',accepted);
end $$;

-- Saves today's totals, replacing any saved earlier today, and returns every
-- saved week. Daily and weekly users cover the last seven full days.
create function public.save_weekly_report() returns setof flatly.weekly_reports
language plpgsql security definer set search_path='' as $$
declare today date:=flatly.india_today();
begin
  delete from flatly.weekly_reports w where w.day=today;
  insert into flatly.weekly_reports
  with people as (
    select v.account,min(v.day) as first_day,max(v.day) filter (where v.day<today) as last_day
    from flatly.visits v where not exists(select from flatly.test_accounts t where t.account=v.account) group by v.account
  ), profiles as (
    select p.role from flatly.profiles p where (p.value->>'complete')::boolean
      and not exists(select from flatly.test_accounts t where t.account=p.id)
  ), rooms as (
    select l.status,(l.value->>'expires')::date as expires from flatly.listings l
    where l.status<>'draft' and not exists(select from flatly.test_accounts t where t.account=l.owner)
  ), pairs as (
    select i.id,i.status from flatly.interests i
    where not exists(select from flatly.test_accounts t where t.account in (i.sender,i.recipient))
  ), chats as (
    select m.interest,count(*) as sent,count(distinct m.sender) as writers
    from flatly.messages m join pairs on pairs.id=m.interest group by m.interest
  ), week as (
    select v.account from flatly.visits v join people using (account) where v.day between today-7 and today-1
  )
  select today,
    (select count(*) from people),
    (select count(*) from profiles where role='seeker'),
    (select count(*) from profiles where role='host'),
    (select count(*) from rooms),
    (select count(*) from rooms where status='active' and expires>=current_date),
    (select count(*) from rooms where status='filled'),
    (select count(*) from pairs),
    (select count(*) from pairs where status='accepted'),
    (select count(*) from chats where writers=2),
    (select coalesce(sum(sent),0) from chats),
    (select count(distinct account) from week),
    (select count(*)/7.0 from week),
    (select count(*) from people where first_day<today-7),
    (select count(*) from people where last_day>=first_day+7),
    (select count(*) from flatly.reports r where not exists(
      select from flatly.test_accounts t where t.account in (r.reporter,r.target)));
  return query select * from flatly.weekly_reports w order by w.day;
end $$;

revoke all on flatly.visits,flatly.test_accounts,flatly.weekly_reports from public,anon,authenticated;
revoke execute on function flatly.india_today(),public.save_weekly_report() from public,anon,authenticated;
grant execute on function public.save_weekly_report() to service_role;
