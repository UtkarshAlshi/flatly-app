-- Safe removal of photos that no listing uses.
-- Listing an orphan and deleting it are separate steps, so a listing could be
-- saved with that photo in between. Removal now claims the path first, under
-- the owner's lock that save_listing also takes, and a claimed photo can no
-- longer be saved.
create table flatly.photo_removals (
  path text primary key,
  claimed_at timestamptz not null default now()
);
alter table flatly.photo_removals enable row level security;

create function flatly.photo_in_use(object_path text) returns boolean
language sql stable set search_path='' as $$
  select exists(select from flatly.listings l where l.value->'photos' ? object_path)
    or exists(select from flatly.photo_reservations r where r.path=object_path and r.created_at>now()-interval '15 minutes')
$$;

create or replace function public.orphaned_room_photos(min_age interval default interval '1 day') returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(name order by name),'[]') from (
    select o.name from storage.objects o
    where o.bucket_id='room-photos'
      and o.created_at<now()-greatest(coalesce(min_age,interval '1 day'),interval '1 hour')
      and not flatly.photo_in_use(o.name)
    order by o.name limit 500
  ) orphaned
$$;

-- Returns at most 100 paths that may be deleted now. A path whose deletion
-- failed stays claimed and is returned again by the next call.
create function public.claim_unused_photos(account uuid default null,min_age interval default interval '1 day')
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare item record; claimed jsonb:='[]';
begin
  for item in
    select o.name,split_part(o.name,'/',1)::uuid as owner from storage.objects o
    where o.bucket_id='room-photos'
      and o.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
      and (account is null or split_part(o.name,'/',1)=account::text)
      and o.created_at<now()-greatest(coalesce(min_age,interval '1 day'),interval '1 hour')
      and not flatly.photo_in_use(o.name)
    order by o.name collate "C" limit 100
  loop
    perform flatly.lock_person(item.owner);
    -- Recheck with a fresh snapshot now that the owner cannot save a listing.
    if not flatly.photo_in_use(item.name) then
      insert into flatly.photo_removals(path) values(item.name) on conflict do nothing;
      claimed:=claimed||to_jsonb(item.name);
    end if;
  end loop;
  return claimed;
end $$;

-- Forget claims whose object is really gone. Returns how many were removed.
create function public.finish_photo_removals(paths text[]) returns integer
language sql volatile security definer set search_path='' as $$
  with done as (
    delete from flatly.photo_removals r where r.path=any(paths)
      and not exists(select from storage.objects o where o.bucket_id='room-photos' and o.name=r.path)
    returning 1
  ) select count(*)::integer from done
$$;

create function flatly.refuse_claimed_photos() returns trigger
language plpgsql set search_path='' as $$
begin
  if exists(select from flatly.photo_removals r where new.value->'photos' ? r.path)
  then raise exception 'Check your room details and photos'; end if;
  return new;
end $$;
create trigger refuse_claimed_photos before insert or update on flatly.listings
  for each row execute function flatly.refuse_claimed_photos();

revoke execute on function flatly.photo_in_use(text), flatly.refuse_claimed_photos(),
  public.claim_unused_photos(uuid,interval), public.finish_photo_removals(text[]) from public,anon,authenticated;
grant execute on function public.claim_unused_photos(uuid,interval),
  public.finish_photo_removals(text[]) to service_role;
