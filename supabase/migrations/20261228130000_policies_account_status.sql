-- 1. Published policies and recorded acceptance.
-- Links and versions live here, so they can change without a new app build.
-- Until an operator publishes a version nothing is shown or required.
create table flatly.policies (
  seq bigint generated always as identity primary key,
  version text not null unique check (length(version) between 1 and 40),
  terms_url text not null check (terms_url ~ '^https://[^[:space:]]+$'),
  privacy_url text not null check (privacy_url ~ '^https://[^[:space:]]+$'),
  rules_url text not null check (rules_url ~ '^https://[^[:space:]]+$'),
  support_email text not null check (support_email ~ '^[^[:space:]@?&]+@[^[:space:]@?&]+[.][^[:space:]@?&]+$'),
  published_at timestamptz not null default now()
);
create table flatly.policy_acceptances (
  account uuid references auth.users on delete cascade,
  version text references flatly.policies(version),
  accepted_at timestamptz not null default now(),
  primary key (account,version)
);
alter table flatly.policies enable row level security;
alter table flatly.policy_acceptances enable row level security;

create function public.publish_policies(version text,terms_url text,privacy_url text,rules_url text,support_email text) returns void
language sql security definer set search_path='' as $$
  insert into flatly.policies as p(version,terms_url,privacy_url,rules_url,support_email)
    values(version,terms_url,privacy_url,rules_url,support_email)
    on conflict on constraint policies_version_key do update set terms_url=excluded.terms_url,privacy_url=excluded.privacy_url,
      rules_url=excluded.rules_url,support_email=excluded.support_email
$$;

create function public.current_policies() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('version',version,'terms',terms_url,'privacy',privacy_url,'rules',rules_url,'support',support_email)
  from flatly.policies order by seq desc limit 1
$$;

create function flatly.policies_pending(person uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(select from (select version from flatly.policies order by seq desc limit 1) latest
    where not exists(select from flatly.policy_acceptances a where a.account=person and a.version=latest.version))
$$;

create function public.accept_policies(version text) returns void
language plpgsql security definer set search_path='' as $$
declare person uuid:=auth.uid();
begin
  if not flatly.active(person) then raise exception 'Account unavailable' using errcode='42501'; end if;
  if accept_policies.version is distinct from (select p.version from flatly.policies p order by p.seq desc limit 1)
  then raise exception 'The terms changed. Read the new version before you continue.'; end if;
  insert into flatly.policy_acceptances(account,version) values(person,accept_policies.version) on conflict do nothing;
end $$;

-- 2. What a signed-in person may do, including when they are suspended. It
-- names the report category behind a suspension, never the reporter.
create function public.account_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare person uuid:=auth.uid(); flag flatly.account_flags; state text:='active';
begin
  if person is null then raise exception 'Authentication required' using errcode='42501'; end if;
  select * into flag from flatly.account_flags where id=person;
  if flag.id is null then
    select * into flag from flatly.account_flags where id=flatly.barred_by(person);
    if flag.id is not null then state:='suspended'; end if;
  else
    state:=flag.status;
  end if;
  if not exists(select from auth.users where id=person) then state:='deleted'; end if;
  return jsonb_build_object('status',state,'reason',case when state='suspended' then flag.reason end,
    'policies',public.current_policies(),'accepted',not flatly.policies_pending(person));
end $$;

-- 3. Every app RPC resolves its caller through me(), so none of them works
-- until the current version is accepted, whatever the client shows. Only
-- account_status, accept_policies and request_deletion stay available.
create or replace function flatly.me() returns uuid language plpgsql stable set search_path='' as $$
begin
  if not flatly.active(auth.uid()) then raise exception 'Account unavailable' using errcode='42501'; end if;
  if flatly.policies_pending(auth.uid()) then raise exception 'Accept the current terms to continue' using errcode='42501'; end if;
  return auth.uid();
end $$;

-- 4. A suspension that followed an email address also blocks a new profile.
create function flatly.refuse_barred() returns trigger
language plpgsql set search_path='' as $$
begin
  if flatly.barred_by(new.id) is not null then raise exception 'Account unavailable' using errcode='42501'; end if;
  return new;
end $$;
create trigger refuse_barred before insert or update on flatly.profiles
  for each row execute function flatly.refuse_barred();

revoke all on flatly.policies,flatly.policy_acceptances from public,anon,authenticated;
revoke execute on function flatly.policies_pending(uuid),flatly.refuse_barred(),
  public.publish_policies(text,text,text,text,text),public.current_policies(),
  public.accept_policies(text),public.account_status() from public,anon,authenticated;
grant execute on function public.publish_policies(text,text,text,text,text) to service_role;
grant execute on function public.current_policies() to anon,authenticated;
grant execute on function public.accept_policies(text),public.account_status() to authenticated;
