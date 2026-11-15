-- Grant only authenticated downloads. A SELECT policy without an operation
-- check also authorizes the Storage endpoints that mint bearer URLs.
drop policy room_photo_read on storage.objects;
create policy room_photo_download on storage.objects for select to authenticated
using (bucket_id='room-photos'
  and storage.allow_only_operation('object.get_authenticated')
  and flatly.can_read_photo(auth.uid(),name));

-- A failing purge must not starve the rest of the queue.
alter table flatly.account_flags add column purge_retry_at timestamptz;
create or replace function public.deletion_queue() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(id order by created_at,id),'[]') from (
    select f.id,f.created_at from flatly.account_flags f join auth.users u on u.id=f.id
    where f.status='deleted' and coalesce(f.purge_retry_at,'-infinity') <= now()
    order by f.created_at,f.id limit 100
  ) queued
$$;

create function public.defer_deletion(account uuid) returns void
language sql security definer set search_path='' as $$
  update flatly.account_flags set purge_retry_at=now()+interval '15 minutes'
  where id=account and status='deleted'
$$;

create function public.moderation_queue() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by created_at,id),'[]')
  from (select id,reporter,target,listing,reason,notes,created_at from flatly.reports
    where status='open' order by created_at,id limit 100) r
$$;

create function public.review_report(ref uuid, decision text, operator text) returns void
language sql security definer set search_path='' as $$
  select flatly.moderate(ref,decision,operator)
$$;

revoke execute on function public.defer_deletion(uuid), public.moderation_queue(),
  public.review_report(uuid,text,text) from public,anon,authenticated;
grant execute on function public.defer_deletion(uuid), public.moderation_queue(),
  public.review_report(uuid,text,text) to service_role;
