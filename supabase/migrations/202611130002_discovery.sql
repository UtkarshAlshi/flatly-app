create function flatly.fit(viewer jsonb, other jsonb, room jsonb) returns jsonb
language plpgsql stable set search_path='' as $$
declare
  seeker jsonb:=case when viewer->>'role'='seeker' then viewer else other end;
  conflicts text[]:=array[]::text[];
  detail jsonb:='[]';
  covered integer:=0; earned integer:=0; possible integer:=0;
  q flatly.questions; a jsonb; b jsonb; wa integer; wb integer;
  ma boolean; mb boolean; points integer; shared boolean; reason text;
begin
  if viewer->>'role'=other->>'role' or room->>'status'<>'active' or (room->>'expires')::date<current_date then conflicts:=array_append(conflicts,'Room is unavailable'); end if;
  if not (seeker->'localities' ? (room->>'locality')) then conflicts:=array_append(conflicts,'Locality is outside the search area'); end if;
  if (room->>'rent')::integer>(seeker->>'budget')::integer then conflicts:=array_append(conflicts,'Rent is over budget'); end if;
  if (room->>'deposit')::integer>(seeker->>'deposit')::integer then conflicts:=array_append(conflicts,'Deposit is over budget'); end if;
  if room->>'room'<>seeker->>'room' or (room->>'occupancy')::integer>(seeker->>'occupancy')::integer then conflicts:=array_append(conflicts,'Room or occupancy requirements differ'); end if;
  if (room->>'available')::date>(seeker->>'moveUntil')::date then conflicts:=array_append(conflicts,'Move-in dates don’t overlap'); end if;
  if seeker->>'furnishing'<>'Any' and seeker->>'furnishing'<>room->>'furnishing' then conflicts:=array_append(conflicts,'Furnishing needs differ'); end if;
  if not ((room->'amenities') @> (seeker->'amenities')) then conflicts:=array_append(conflicts,'Required amenities are missing'); end if;
  for q in select * from flatly.questions order by id loop
    a:=viewer->'answers'->q.id; b:=other->'answers'->q.id;
    if a is null or b is null then
      if coalesce(a->>'importance'='essential' and a->>'wants'<>'Any',false)
      or coalesce(b->>'importance'='essential' and b->>'wants'<>'Any',false) then
        reason:='A non-negotiable could not be checked';
        if not reason=any(conflicts) then conflicts:=array_append(conflicts,reason); end if;
      end if;
      continue;
    end if;
    covered:=covered+q.essential::integer;
    wa:=case a->>'importance' when 'essential' then 4 when 'important' then 2 else 1 end;
    wb:=case b->>'importance' when 'essential' then 4 when 'important' then 2 else 1 end;
    ma:=a->>'wants'='Any' or a->>'wants'=b->>'habit';
    mb:=b->>'wants'='Any' or b->>'wants'=a->>'habit';
    points:=ma::integer*wa+mb::integer*wb;
    earned:=earned+points; possible:=possible+wa+wb;
    shared:=(a->>'share')::boolean and (b->>'share')::boolean;
    if (not ma and wa=4) or (not mb and wb=4) then
      reason:=case when shared then q.label||' is non-negotiable' else 'A private non-negotiable differs' end;
      if not reason=any(conflicts) then conflicts:=array_append(conflicts,reason); end if;
    end if;
    if shared then
      detail:=detail||jsonb_build_array(jsonb_build_object(
        'category',q.category,'label',q.label,'score',round(100.0*points/(wa+wb)),
        'mine',(a->>'habit')||' · prefers '||(a->>'wants'),
        'theirs',(b->>'habit')||' · prefers '||(b->>'wants'),
        'question','What arrangement works for both of you around '||lower(q.label)||'?'
      ));
    end if;
  end loop;
  return jsonb_build_object('score',case when covered>=3 and cardinality(conflicts)=0 then round(100.0*earned/possible) end,'coverage',covered,'conflicts',conflicts,'details',detail);
end $$;

create function flatly.candidates(viewer uuid, ref uuid default null)
returns table(id uuid, person uuid, room uuid, payload jsonb)
language sql stable set search_path='' as $$
  select case when v.role='host' then p.id else l.id end,
    p.id,l.id,jsonb_build_object(
      'id',case when v.role='host' then p.id else l.id end,
      'person',p.id,'name',p.value->>'name','locality',l.value->>'locality','about',p.value->>'about',
      'rent',case when v.role='host' then (p.value->>'budget')::integer else (l.value->>'rent')::integer end,
      'room',l.value->>'room','available',case when v.role='host' then p.value->>'moveFrom' else l.value->>'available' end,
      'image',case when v.role='seeker' then l.value->'photos'->>0 end,
      'listing',case when v.role='seeker' then l.value-'photos' || '{"photos":[]}'::jsonb end,
      'fit',flatly.fit(v.value,p.value,l.value)
    )
  from flatly.profiles v
  join flatly.profiles p on p.role<>v.role and (ref is null or v.role='seeker' or p.id=ref)
  join flatly.listings l on l.owner=case when v.role='host' then v.id else p.id end and (ref is null or v.role='host' or l.id=ref)
  where v.id=viewer and (v.value->>'complete')::boolean and (v.value->>'visible')::boolean
    and (p.value->>'complete')::boolean and (p.value->>'visible')::boolean
    and flatly.active(p.id) and not flatly.blocked(v.id,p.id)
    and l.status='active' and (l.value->>'expires')::date>=current_date
$$;

create function public.browse(mode text, start_at integer default 0, places text[] default null, room_type text default null)
returns jsonb language plpgsql security definer stable set search_path='' as $$
declare viewer uuid:=flatly.me(); result jsonb;
begin
  if mode is null or mode not in ('discover','saved') or start_at is null or start_at not between 0 and 2000
  then raise exception 'Invalid discovery request'; end if;
  select coalesce(jsonb_agg(payload order by score desc nulls last,id),'[]') into result from (
    select c.id,c.payload,(c.payload->'fit'->>'score')::int score
    from flatly.candidates(viewer) c
    left join flatly.actions a on a.actor=viewer and a.ref=c.id
    where (places is null or cardinality(places)=0 or c.payload->>'locality'=any(places))
      and (room_type is null or c.payload->>'room'=room_type)
      and ((mode='saved' and a.action='save') or (mode='discover'
        and jsonb_array_length(c.payload->'fit'->'conflicts')=0
        and coalesce(a.action,'') not in ('pass','interest')
        and not exists(select from flatly.interests i where i.listing=c.room
          and ((i.sender=viewer and i.recipient=c.person) or (i.recipient=viewer and i.sender=c.person and i.status<>'pending')))))
    order by score desc nulls last,c.id offset start_at limit 20
  ) filtered;
  return result;
end $$;

create function public.candidate(ref uuid) returns jsonb language plpgsql security definer stable set search_path='' as $$
declare viewer uuid:=flatly.me(); result jsonb;
begin
  if ref is null then return null; end if;
  select payload into result from flatly.candidates(viewer,ref) c
  where jsonb_array_length(payload->'fit'->'conflicts')=0
    or exists(select from flatly.actions a where a.actor=viewer and a.ref=c.id)
    or exists(select from flatly.interests i where i.listing=c.room
      and ((i.sender=viewer and i.recipient=c.person) or (i.sender=c.person and i.recipient=viewer)));
  return result;
end $$;

create function flatly.can_receive(a uuid,b uuid,ref uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(select from flatly.candidates(a) c where c.person=b and c.room=ref and jsonb_array_length(c.payload->'fit'->'conflicts')=0)
$$;

create function public.act_on_candidate(ref uuid,action text) returns void language plpgsql security definer set search_path='' as $$
declare viewer uuid:=flatly.me(); target uuid; room_id uuid; request flatly.interests;
begin
  if ref is null or action is null or action not in ('save','pass','interest','unsave') then raise exception 'Invalid action'; end if;
  if action='unsave' then delete from flatly.actions a where a.actor=viewer and a.ref=act_on_candidate.ref and a.action='save'; return; end if;
  select c.person,c.room into target,room_id from flatly.candidates(viewer,ref) c;
  if target is null then raise exception 'This result is unavailable' using errcode='42501'; end if;
  perform flatly.lock_pair(viewer,target);
  if not flatly.active(viewer) or not flatly.active(target) or flatly.blocked(viewer,target) then raise exception 'This result is unavailable' using errcode='42501'; end if;
  if action='interest' then
    if not flatly.can_receive(viewer,target,room_id) then raise exception 'Housing needs or dealbreakers conflict'; end if;
    select * into request from flatly.interests where listing=room_id
      and least(sender,recipient)=least(viewer,target) and greatest(sender,recipient)=greatest(viewer,target);
    if request.id is null then
      if (select count(*) from flatly.interests where sender=viewer and created_at>now()-interval '1 day')>=30 then raise exception 'Daily interest limit reached'; end if;
      insert into flatly.interests(sender,recipient,listing) values(viewer,target,room_id);
    elsif request.recipient=viewer and request.status='pending' then
      update flatly.interests set status='accepted' where id=request.id;
    end if;
  end if;
  insert into flatly.actions as a(actor,ref,action) values(viewer,ref,action)
    on conflict on constraint actions_pkey do update set action=excluded.action;
end $$;

create function public.decide_interest(ref uuid,approve boolean) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=flatly.me(); request flatly.interests;
begin
  select * into request from flatly.interests where id=ref and recipient=actor;
  if request.id is null or approve is null then raise exception 'Request unavailable' using errcode='42501'; end if;
  perform flatly.lock_pair(actor,request.sender);
  if not flatly.active(actor) or not flatly.active(request.sender) or flatly.blocked(actor,request.sender) then raise exception 'Request unavailable' using errcode='42501'; end if;
  if approve and not flatly.can_receive(actor,request.sender,request.listing) then raise exception 'The request no longer fits the room'; end if;
  update flatly.interests set status=case when approve then 'accepted' else 'declined' end where id=ref and status='pending';
  if not found then raise exception 'This request was already answered'; end if;
end $$;
