-- Replays of an existing request must not evaluate current private answers.
-- New interest and pending acceptance continue enforcing full eligibility.
create or replace function public.act_on_candidate(ref uuid,action text) returns void language plpgsql security definer set search_path='' as $$
declare viewer uuid:=flatly.me(); target uuid; room_id uuid; request flatly.interests;
begin
  if ref is null or action is null or action not in ('save','pass','interest','unsave') then raise exception 'Invalid action'; end if;
  if action='unsave' then delete from flatly.actions a where a.actor=viewer and a.ref=act_on_candidate.ref and a.action='save'; return; end if;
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
    if request.id is null or (request.recipient=viewer and request.status='pending') then
      if not flatly.can_receive(viewer,target,room_id) then raise exception 'Interest unavailable for this result'; end if;
    end if;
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

create or replace function public.decide_interest(ref uuid,approve boolean) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=flatly.me(); request flatly.interests;
begin
  select * into request from flatly.interests where id=ref and recipient=actor;
  if request.id is null or approve is null then raise exception 'Request unavailable' using errcode='42501'; end if;
  perform flatly.lock_pair(actor,request.sender);
  if not flatly.active(actor) or not flatly.active(request.sender) or flatly.blocked(actor,request.sender) then raise exception 'Request unavailable' using errcode='42501'; end if;
  select * into request from flatly.interests where id=ref and recipient=actor and status='pending';
  if not found then raise exception 'This request was already answered'; end if;
  if approve and not flatly.can_receive(actor,request.sender,request.listing) then raise exception 'Interest unavailable for this result'; end if;
  update flatly.interests set status=case when approve then 'accepted' else 'declined' end where id=ref and status='pending';
end $$;
