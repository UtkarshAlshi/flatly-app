create function flatly.peer(actor uuid, ref uuid) returns uuid
language sql stable set search_path='' as $$
  select case when sender=actor then recipient else sender end
  from flatly.interests
  where id=ref and status='accepted' and actor in (sender,recipient)
    and flatly.active(sender) and flatly.active(recipient) and not flatly.blocked(sender,recipient)
$$;

create function public.list_interests() returns jsonb language plpgsql security definer stable set search_path='' as $$
declare viewer uuid:=flatly.me(); result jsonb;
begin
  select coalesce(jsonb_agg(data order by created_at desc,id),'[]') into result from (
    select i.id,i.created_at,jsonb_build_object(
      'id',i.id,'incoming',i.recipient=viewer,'name',p.value->>'name','title',l.value->>'title','person',p.id,
      'status',i.status,'conversation',case when i.status='accepted' then i.id end,
      'candidate',case when l.owner=viewer then p.id else l.id end,
      'unread',coalesce(m.sender<>viewer and m.id>coalesce(r.last_read,0),false),
      'preview',m.body,'lastAt',m.created_at
    ) data
    from flatly.interests i
    join flatly.profiles p on p.id=case when i.sender=viewer then i.recipient else i.sender end
    join flatly.listings l on l.id=i.listing
    left join lateral (select sender,id,body,created_at from flatly.messages where interest=i.id order by id desc limit 1) m on true
    left join flatly.read_receipts r on r.interest=i.id and r.reader=viewer
    where viewer in (i.sender,i.recipient) and flatly.active(p.id) and not flatly.blocked(i.sender,i.recipient)
    order by i.created_at desc,i.id limit 100
  ) recent;
  return result;
end $$;

create function public.read_messages(ref uuid,before_cursor text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare viewer uuid:=flatly.me(); peer uuid:=flatly.peer(viewer,ref); result jsonb; last_id bigint;
begin
  if peer is null then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  perform flatly.lock_pair(viewer,peer);
  if not flatly.active(viewer) or flatly.peer(viewer,ref) is null then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',id::text,'mine',sender=viewer,'body',body,'at',created_at,'cursor',id::text) order by id),'[]'),max(id)
    into result,last_id from (
      select * from flatly.messages where interest=ref and (before_cursor is null or id<before_cursor::bigint) order by id desc limit 30
    ) page;
  if before_cursor is null and last_id is not null then
    insert into flatly.read_receipts as r values(ref,viewer,last_id)
      on conflict(interest,reader) do update set last_read=greatest(r.last_read,excluded.last_read);
  end if;
  return result;
end $$;

create function public.send_message(ref uuid,content text) returns void language plpgsql security definer set search_path='' as $$
declare viewer uuid:=flatly.me(); peer uuid:=flatly.peer(viewer,ref);
begin
  if peer is null then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  perform flatly.lock_pair(viewer,peer);
  if not flatly.active(viewer) or flatly.peer(viewer,ref) is null then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  if content is null or length(trim(content)) not between 1 and 2000 then raise exception 'Enter a message of 1–2,000 characters'; end if;
  if (select count(*) from flatly.messages where sender=viewer and created_at>now()-interval '1 minute')>=15
  then raise exception 'Message limit reached. Try again in a minute.'; end if;
  insert into flatly.messages(interest,sender,body) values(ref,viewer,trim(content));
end $$;

create function public.block_person(person uuid) returns void language plpgsql security definer set search_path='' as $$
declare viewer uuid:=flatly.me();
begin
  if person is null or viewer=person then raise exception 'Invalid block target'; end if;
  perform flatly.lock_pair(viewer,person);
  perform flatly.me();
  if not exists(select from flatly.profiles where id=person) then raise exception 'Account unavailable'; end if;
  insert into flatly.blocks(actor,target) values(viewer,person) on conflict do nothing;
end $$;

create function public.submit_report(person uuid,listing uuid,reason text,notes text) returns void language plpgsql security definer set search_path='' as $$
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
  insert into flatly.reports(reporter,target,listing,reason,notes) values(viewer,person,listing,reason,trim(coalesce(notes,'')));
end $$;

create function public.request_deletion() returns void language plpgsql security definer set search_path='' as $$
declare viewer uuid:=auth.uid();
begin
  if viewer is null then raise exception 'Authentication required' using errcode='42501'; end if;
  perform flatly.lock_person(viewer);
  if exists(select from flatly.account_flags where id=viewer and status='deleted') then return; end if;
  if not exists(select from auth.users where id=viewer) then raise exception 'Account unavailable'; end if;
  insert into flatly.account_flags as f(id,status) values(viewer,'deleted') on conflict(id) do update set status='deleted',created_at=now();
  delete from flatly.profiles where id=viewer;
end $$;

create function flatly.moderate(ref uuid, decision text, operator text) returns void
language plpgsql set search_path='' as $$
declare target uuid;
begin
  select r.target into target from flatly.reports r where r.id=ref and r.status<>'resolved' for update;
  if not found or target is null or decision is null or decision not in ('suspend','dismiss') or nullif(trim(operator),'') is null then raise exception 'Invalid moderation action'; end if;
  perform flatly.lock_person(target);
  if decision='suspend' then
    insert into flatly.account_flags(id,status) values(target,'suspended') on conflict do nothing;
  end if;
  update flatly.reports set status='resolved' where id=ref;
  insert into flatly.moderation_actions(report,target,decision,operator) values(ref,target,decision,operator);
end $$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('room-photos','room-photos',false,5000000,array['image/jpeg','image/png','image/webp']);

create function flatly.can_read_photo(viewer uuid, path text) returns boolean
language sql stable security definer set search_path='' as $$
  select viewer=auth.uid() and flatly.active(viewer) and (
    split_part(path,'/',1)=viewer::text or exists(
      select from flatly.candidates(viewer) c join flatly.listings l on l.id=c.room
      where c.payload->'listing' is not null and c.payload->'listing'<>'null'::jsonb
        and l.value->'photos' ? path and jsonb_array_length(c.payload->'fit'->'conflicts')=0
    )
  )
$$;

create function flatly.can_upload_photo(viewer uuid,path text) returns boolean
language sql stable security definer set search_path='' as $$
  select viewer=auth.uid() and flatly.active(viewer) and path ~ ('^'||viewer::text||'/[A-Za-z0-9-]+[.](jpg|png|webp)$')
    and exists(select from flatly.profiles p where p.id=viewer and p.role='host' and (p.value->>'complete')::boolean)
    and (select count(*) from storage.objects o where o.bucket_id='room-photos' and split_part(o.name,'/',1)=viewer::text)<24
$$;

create policy room_photo_read on storage.objects for select to authenticated
using (bucket_id='room-photos' and flatly.can_read_photo(auth.uid(),name));
create policy room_photo_upload on storage.objects for insert to authenticated
with check (bucket_id='room-photos' and flatly.can_upload_photo(auth.uid(),name));

revoke execute on all functions in schema flatly from public,anon,authenticated;
grant usage on schema flatly to authenticated;
grant execute on function flatly.can_read_photo(uuid,text),flatly.can_upload_photo(uuid,text) to authenticated;

do $$
declare signature regprocedure;
begin
  for signature in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('my_profile','save_profile','my_listing','save_listing','browse','candidate','act_on_candidate','decide_interest','list_interests','read_messages','send_message','block_person','submit_report','request_deletion')
  loop
    execute format('revoke execute on function %s from public,anon,authenticated',signature);
    execute format('grant execute on function %s to authenticated',signature);
  end loop;
end $$;
