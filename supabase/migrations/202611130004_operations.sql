create function public.deletion_queue() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(id),'[]') from (
    select f.id from flatly.account_flags f join auth.users u on u.id=f.id
    where f.status='deleted' order by f.created_at limit 100
  ) queued
$$;
revoke execute on function public.deletion_queue() from public,anon,authenticated;
grant execute on function public.deletion_queue() to service_role;
