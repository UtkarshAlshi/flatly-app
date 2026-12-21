-- 1. Durable contact-attempt accounting.
-- A rejected interest previously raised an exception, which rolled back any
-- record of the probe. Rejections now commit an attempt row and return the
-- generic 'unavailable' status, so every new-contact attempt counts toward the
-- daily limit whether or not private requirements allowed it. Only the sender
-- and outcome are stored: the attempt row must not become a second record of
-- who was probed.
create table flatly.contact_attempts (
  id bigint generated always as identity primary key,
  sender uuid not null references flatly.profiles on delete cascade,
  accepted boolean not null,
  created_at timestamptz not null default now()
);
create index contact_attempt_rate on flatly.contact_attempts (sender,created_at desc);
alter table flatly.contact_attempts enable row level security;

-- The return type changes from void to text, which requires a drop.
drop function public.act_on_candidate(uuid,text);
create function public.act_on_candidate(ref uuid,action text) returns text language plpgsql security definer set search_path='' as $$
declare viewer uuid:=flatly.me(); target uuid; room_id uuid; request flatly.interests; outcome text;
begin
  if ref is null or action is null or action not in ('save','pass','interest','unsave') then raise exception 'Invalid action'; end if;
  if action='unsave' then delete from flatly.actions a where a.actor=viewer and a.ref=act_on_candidate.ref and a.action='save'; return null; end if;
  select c.person,c.room into target,room_id from flatly.candidates(viewer,ref) c;
  if target is null then raise exception 'This result is unavailable' using errcode='42501'; end if;
  perform flatly.lock_pair(viewer,target);
  if not flatly.active(viewer) or not flatly.active(target) or flatly.blocked(viewer,target) then raise exception 'This result is unavailable' using errcode='42501'; end if;
  if action<>'interest' and not exists (select from flatly.candidates(viewer,ref) c where c.person=target
      and jsonb_array_length(c.payload->'fit'->'conflicts')=0) then
    raise exception 'This result is unavailable' using errcode='42501';
  end if;
  if action='interest' then
    select * into request from flatly.interests where listing=room_id
      and least(sender,recipient)=least(viewer,target) and greatest(sender,recipient)=greatest(viewer,target);
    if request.id is null then
      -- Serialize the sender's own attempts so concurrent probes cannot share
      -- one remaining slot.
      perform flatly.lock_person(viewer);
      if (select count(*) from flatly.contact_attempts where sender=viewer and created_at>now()-interval '1 day')>=30
      then raise exception 'Daily interest limit reached'; end if;
      if not flatly.can_receive(viewer,target,room_id) then
        insert into flatly.contact_attempts(sender,accepted) values(viewer,false);
        return 'unavailable';
      end if;
      insert into flatly.contact_attempts(sender,accepted) values(viewer,true);
      insert into flatly.interests(sender,recipient,listing) values(viewer,target,room_id);
      outcome:='sent';
    elsif request.recipient=viewer and request.status='pending' then
      if not flatly.can_receive(viewer,target,room_id) then
        insert into flatly.contact_attempts(sender,accepted) values(viewer,false);
        return 'unavailable';
      end if;
      update flatly.interests set status='accepted' where id=request.id;
      outcome:='accepted';
    else
      -- Replays never re-evaluate private answers.
      outcome:=request.status;
    end if;
  end if;
  insert into flatly.actions as a(actor,ref,action) values(viewer,ref,action)
    on conflict on constraint actions_pkey do update set action=excluded.action;
  return outcome;
end $$;
revoke execute on function public.act_on_candidate(uuid,text) from public,anon,authenticated;
grant execute on function public.act_on_candidate(uuid,text) to authenticated;

-- 2. Concurrency-safe upload quota.
-- The trusted upload service reserves an exact object path under the owner's
-- lock before it writes. Objects plus unexpired, not-yet-written reservations
-- may never exceed 24, however many uploads run at once.
create table flatly.photo_reservations (
  path text primary key,
  owner uuid not null,
  created_at timestamptz not null default now()
);
create index photo_reservation_owner on flatly.photo_reservations (owner,created_at);
alter table flatly.photo_reservations enable row level security;

create function public.reserve_room_photo(account uuid,object_path text) returns boolean
language plpgsql security definer set search_path='' as $$
declare used integer;
begin
  if account is null or object_path is null
    or object_path !~ ('^'||account::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]jpg$')
  then raise exception 'Invalid photo reservation'; end if;
  perform flatly.lock_person(account);
  delete from flatly.photo_reservations r where r.owner=account and r.created_at<now()-interval '15 minutes';
  select (select count(*) from storage.objects o
            where o.bucket_id='room-photos' and split_part(o.name,'/',1)=account::text)
       + (select count(*) from flatly.photo_reservations r where r.owner=account
            and not exists(select from storage.objects o where o.bucket_id='room-photos' and o.name=r.path))
    into used;
  if used>=24 then return false; end if;
  insert into flatly.photo_reservations(path,owner) values(object_path,account);
  return true;
end $$;

create function public.release_room_photo(object_path text) returns void
language sql security definer set search_path='' as $$
  delete from flatly.photo_reservations where path=object_path
$$;

-- 3. Retained-orphan review for operators. Objects are listed only after a
-- grace period, so a Host who uploaded a photo and has not yet saved the
-- listing is never affected. Nothing here deletes data.
create function public.orphaned_room_photos(min_age interval default interval '1 day') returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(name order by name),'[]') from (
    select o.name from storage.objects o
    where o.bucket_id='room-photos'
      and o.created_at<now()-greatest(coalesce(min_age,interval '1 day'),interval '1 hour')
      and not exists(select from flatly.listings l where l.value->'photos' ? o.name)
      and not exists(select from flatly.photo_reservations r where r.path=o.name)
    order by o.name limit 500
  ) orphaned
$$;

-- 4. Origin authorization for the no-store download proxy. The proxy calls
-- this with the user's JWT on every request, so blocks, suspension, deletion
-- and changed eligibility apply to the very next download.
create function public.can_read_room_photo(object_path text) returns boolean
language sql stable security definer set search_path='' as $$
  select object_path is not null and flatly.can_read_photo(flatly.me(),object_path)
$$;

revoke execute on function public.reserve_room_photo(uuid,text), public.release_room_photo(text),
  public.orphaned_room_photos(interval), public.can_read_room_photo(text) from public,anon,authenticated;
grant execute on function public.reserve_room_photo(uuid,text), public.release_room_photo(text),
  public.orphaned_room_photos(interval) to service_role;
grant execute on function public.can_read_room_photo(text) to authenticated;
