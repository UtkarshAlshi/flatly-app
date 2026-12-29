-- Hosts no longer discover seekers whose latest move-in date has passed. The
-- date is India's, as in the app. Saved results, existing requests and chats
-- are unchanged.
create or replace function public.browse(mode text, start_at integer default 0, places text[] default null, room_type text default null)
returns jsonb language plpgsql security definer stable set search_path='' as $$
declare viewer uuid:=flatly.me(); result jsonb;
begin
  if mode is null or mode not in ('discover','saved') or start_at is null or start_at not between 0 and 2000
  then raise exception 'Invalid discovery request'; end if;
  select coalesce(jsonb_agg(payload order by id),'[]') into result from (
    select c.id,c.payload
    from flatly.candidates(viewer) c
    left join flatly.actions a on a.actor=viewer and a.ref=c.id
    where (places is null or cardinality(places)=0 or c.payload->>'locality'=any(places))
      and (room_type is null or c.payload->>'room'=room_type)
      and ((mode='saved' and a.action='save') or (mode='discover'
        and jsonb_array_length(c.payload->'fit'->'conflicts')=0
        and coalesce(a.action,'') not in ('pass','interest')
        and not exists(select from flatly.profiles s where s.id=c.person and s.value->>'role'='seeker'
          and (s.value->>'moveUntil')::date<(now() at time zone 'Asia/Kolkata')::date)
        and not exists(select from flatly.interests i where i.listing=c.room
          and ((i.sender=viewer and i.recipient=c.person)
            or (i.recipient=viewer and i.sender=c.person and (i.status<>'pending' or i.wanted_at is not null))))))
    order by c.id offset start_at limit 20
  ) filtered;
  return result;
end $$;
