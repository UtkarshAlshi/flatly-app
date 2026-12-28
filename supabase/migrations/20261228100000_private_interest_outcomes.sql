-- Stop interest outcomes from disclosing private answers.
-- Until now a sender learned at once whether a private requirement on either
-- side ruled a match out. An interest that does not fit is now held: the
-- sender sees an ordinary pending request and the recipient sees nothing.
--
--   held       stored for the sender, never shown to the recipient as incoming
--   wanted_at  the recipient independently expressed interest while it was held
--   settled    the recipient already tried to accept it, so it is not evaluated
--              again on their side unless the sender asks again
alter table flatly.interests
  add column held boolean not null default false,
  add column settled boolean not null default false,
  add column wanted_at timestamptz;

create or replace function public.act_on_candidate(ref uuid,action text) returns text language plpgsql security definer set search_path='' as $$
declare viewer uuid:=flatly.me(); target uuid; room_id uuid; request flatly.interests; outcome text; fits boolean;
begin
  if ref is null or action is null or action not in ('save','pass','interest','unsave') then raise exception 'Invalid action'; end if;
  if action='unsave' then delete from flatly.actions a where a.actor=viewer and a.ref=act_on_candidate.ref and a.action='save'; return null; end if;
  select c.person,c.room into target,room_id from flatly.candidates(viewer,ref) c;
  if target is null then raise exception 'This result is unavailable' using errcode='42501'; end if;
  perform flatly.lock_pair(viewer,target);
  if not flatly.active(viewer) or not flatly.active(target) or flatly.blocked(viewer,target) then raise exception 'This result is unavailable' using errcode='42501'; end if;
  -- Housing needs are visible to both sides, so refusing on them discloses
  -- nothing private. An existing request may still be replayed.
  if not exists (select from flatly.candidates(viewer,ref) c where c.person=target
      and jsonb_array_length(c.payload->'fit'->'conflicts')=0)
    and (action<>'interest' or not exists(select from flatly.interests i where i.listing=room_id
      and ((i.sender=viewer and i.recipient=target)
        or (i.sender=target and i.recipient=viewer and (not i.held or i.wanted_at is not null))))) then
    raise exception 'This result is unavailable' using errcode='42501';
  end if;
  if action='interest' then
    select * into request from flatly.interests where listing=room_id
      and least(sender,recipient)=least(viewer,target) and greatest(sender,recipient)=greatest(viewer,target);
    if request.id is not null and request.status<>'pending' then
      outcome:=request.status;
    else
      -- Every other path spends one attempt, whether or not it evaluates
      -- anything, so neither the budget nor its error reveals a held request.
      if (select count(*) from flatly.contact_attempts where sender=viewer and created_at>now()-interval '1 day')>=30
      then raise exception 'Daily interest limit reached'; end if;
      fits:=flatly.can_receive(viewer,target,room_id);
      insert into flatly.contact_attempts(sender,accepted) values(viewer,fits);
      if request.id is null then
        insert into flatly.interests(sender,recipient,listing,held) values(viewer,target,room_id,not fits);
        outcome:='sent';
      elsif request.sender=viewer then
        outcome:='pending';
        if request.held and fits then
          if request.wanted_at is not null then
            update flatly.interests set status='accepted',held=false where id=request.id;
            outcome:='accepted';
          else
            update flatly.interests set held=false,settled=false where id=request.id;
          end if;
        end if;
      elsif not request.held then
        -- The recipient can see this request, so this is an acceptance.
        if fits then
          update flatly.interests set status='accepted' where id=request.id;
          outcome:='accepted';
        else
          update flatly.interests set held=true,settled=true where id=request.id;
          return 'unavailable';
        end if;
      else
        outcome:=case when request.wanted_at is null then 'sent' else 'pending' end;
        if fits and not request.settled then
          update flatly.interests set status='accepted',held=false where id=request.id;
          outcome:='accepted';
        else
          update flatly.interests set wanted_at=coalesce(wanted_at,now()) where id=request.id;
        end if;
      end if;
    end if;
  end if;
  insert into flatly.actions as a(actor,ref,action) values(viewer,ref,action)
    on conflict on constraint actions_pkey do update set action=excluded.action;
  return outcome;
end $$;

-- Accepting a visible request that no longer fits removes it from the
-- recipient's list, so changing answers and accepting again cannot be repeated.
create or replace function public.decide_interest(ref uuid,approve boolean) returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=flatly.me(); request flatly.interests; fits boolean;
begin
  select * into request from flatly.interests where id=ref and recipient=actor and not held;
  if request.id is null or approve is null then raise exception 'Request unavailable' using errcode='42501'; end if;
  perform flatly.lock_pair(actor,request.sender);
  if not flatly.active(actor) or not flatly.active(request.sender) or flatly.blocked(actor,request.sender) then raise exception 'Request unavailable' using errcode='42501'; end if;
  select * into request from flatly.interests where id=ref and recipient=actor and status='pending' and not held;
  if not found then raise exception 'This request was already answered'; end if;
  if not approve then
    update flatly.interests set status='declined' where id=ref;
    return 'declined';
  end if;
  if (select count(*) from flatly.contact_attempts where sender=actor and created_at>now()-interval '1 day')>=30
  then raise exception 'Daily interest limit reached'; end if;
  fits:=flatly.can_receive(actor,request.sender,request.listing);
  insert into flatly.contact_attempts(sender,accepted) values(actor,fits);
  if not fits then
    update flatly.interests set held=true,settled=true where id=ref;
    return 'unavailable';
  end if;
  update flatly.interests set status='accepted' where id=ref;
  return 'accepted';
end $$;

create or replace function public.list_interests() returns jsonb language plpgsql security definer stable set search_path='' as $$
declare viewer uuid:=flatly.me(); result jsonb;
begin
  select coalesce(jsonb_agg(data order by at desc,id),'[]') into result from (
    select i.id,case when i.held and i.recipient=viewer then i.wanted_at else i.created_at end at,jsonb_build_object(
      'id',i.id,'incoming',i.recipient=viewer and not i.held,'name',p.value->>'name','title',l.value->>'title','person',p.id,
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
    where (i.sender=viewer or (i.recipient=viewer and (not i.held or i.wanted_at is not null)))
      and flatly.active(p.id) and not flatly.blocked(i.sender,i.recipient)
    order by at desc,i.id limit 100
  ) recent;
  return result;
end $$;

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
        and not exists(select from flatly.interests i where i.listing=c.room
          and ((i.sender=viewer and i.recipient=c.person)
            or (i.recipient=viewer and i.sender=c.person and (i.status<>'pending' or i.wanted_at is not null))))))
    order by c.id offset start_at limit 20
  ) filtered;
  return result;
end $$;

-- The detail view also returns every published photo path of a room. The
-- download proxy already authorizes each of them; only the first was listed.
create or replace function public.candidate(ref uuid) returns jsonb language plpgsql security definer stable set search_path='' as $$
declare viewer uuid:=flatly.me(); result jsonb;
begin
  if ref is null then return null; end if;
  select payload||jsonb_build_object('photos',case when payload->'listing'<>'null'::jsonb
      then (select l.value->'photos' from flatly.listings l where l.id=c.room) else '[]'::jsonb end)
    into result from flatly.candidates(viewer,ref) c
  where jsonb_array_length(payload->'fit'->'conflicts')=0
    or exists(select from flatly.actions a where a.actor=viewer and a.ref=c.id)
    or exists(select from flatly.interests i where i.listing=c.room
      and ((i.sender=viewer and i.recipient=c.person)
        or (i.sender=c.person and i.recipient=viewer and (not i.held or i.wanted_at is not null))));
  return result;
end $$;
