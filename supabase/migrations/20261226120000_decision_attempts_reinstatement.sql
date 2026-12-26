-- 1. Close the last unbounded eligibility oracle.
-- Approving a pending request evaluates current private eligibility. Its
-- rejection used to raise, which rolled back any record, so a recipient could
-- retry approval without limit while varying their own answers. Approval now
-- shares the durable contact-attempt budget from migration 20261221120000 and
-- returns a status instead of raising on rejection. Declining never evaluates
-- private answers and is never limited.
drop function public.decide_interest(uuid,boolean);
create function public.decide_interest(ref uuid,approve boolean) returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=flatly.me(); request flatly.interests;
begin
  select * into request from flatly.interests where id=ref and recipient=actor;
  if request.id is null or approve is null then raise exception 'Request unavailable' using errcode='42501'; end if;
  perform flatly.lock_pair(actor,request.sender);
  if not flatly.active(actor) or not flatly.active(request.sender) or flatly.blocked(actor,request.sender) then raise exception 'Request unavailable' using errcode='42501'; end if;
  select * into request from flatly.interests where id=ref and recipient=actor and status='pending';
  if not found then raise exception 'This request was already answered'; end if;
  if not approve then
    update flatly.interests set status='declined' where id=ref;
    return 'declined';
  end if;
  if (select count(*) from flatly.contact_attempts where sender=actor and created_at>now()-interval '1 day')>=30
  then raise exception 'Daily interest limit reached'; end if;
  if not flatly.can_receive(actor,request.sender,request.listing) then
    insert into flatly.contact_attempts(sender,accepted) values(actor,false);
    return 'unavailable';
  end if;
  insert into flatly.contact_attempts(sender,accepted) values(actor,true);
  update flatly.interests set status='accepted' where id=ref;
  return 'accepted';
end $$;
revoke execute on function public.decide_interest(uuid,boolean) from public,anon,authenticated;
grant execute on function public.decide_interest(uuid,boolean) to authenticated;

-- 2. Appeals need an outcome. Operators can lift a suspension (never a
-- deletion tombstone), and every reinstatement is recorded alongside the
-- original moderation decisions.
create function public.reinstate_account(account uuid,operator text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if account is null or nullif(trim(operator),'') is null then raise exception 'Invalid moderation action'; end if;
  perform flatly.lock_person(account);
  delete from flatly.account_flags where id=account and status='suspended';
  if not found then raise exception 'Account is not suspended'; end if;
  insert into flatly.moderation_actions(report,target,decision,operator) values(null,account,'reinstate',trim(operator));
end $$;

-- Operators need the decision history, in the order decisions were made, to
-- handle an appeal. created_at is the transaction time and the id is random,
-- so neither orders two decisions made in one transaction; an identity column
-- does. Existing rows are numbered in their current order.
alter table flatly.moderation_actions add column seq bigint generated always as identity;
create function public.moderation_history(account uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('report',report,'decision',decision,'operator',operator,'at',created_at)
    order by seq),'[]')
  from flatly.moderation_actions where target=account
$$;

revoke execute on function public.reinstate_account(uuid,text), public.moderation_history(uuid) from public,anon,authenticated;
grant execute on function public.reinstate_account(uuid,text), public.moderation_history(uuid) to service_role;
