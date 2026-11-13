create schema flatly;
revoke all on schema flatly from public;

create table flatly.account_flags (
  id uuid primary key,
  status text not null check (status in ('suspended','deleted')),
  created_at timestamptz not null default now()
);
create table flatly.profiles (
  id uuid primary key references auth.users on delete cascade,
  value jsonb not null,
  role text generated always as (value->>'role') stored not null check (role in ('host','seeker')),
  updated_at timestamptz not null default now()
);
create table flatly.listings (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null unique references flatly.profiles on delete cascade,
  value jsonb not null,
  status text generated always as (value->>'status') stored not null check (status in ('draft','active','paused','filled','expired')),
  updated_at timestamptz not null default now()
);
create table flatly.blocks (
  actor uuid references flatly.profiles on delete cascade,
  target uuid references flatly.profiles on delete cascade,
  primary key (actor,target),
  check (actor <> target)
);
create table flatly.actions (
  actor uuid references flatly.profiles on delete cascade,
  ref uuid not null,
  action text not null check (action in ('save','pass','interest')),
  primary key (actor,ref)
);
create table flatly.interests (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null references flatly.profiles on delete cascade,
  recipient uuid not null references flatly.profiles on delete cascade,
  listing uuid not null references flatly.listings on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now(),
  check (sender <> recipient)
);
create unique index one_request_per_pair_room on flatly.interests (least(sender,recipient), greatest(sender,recipient),listing);
create index interests_sender on flatly.interests (sender,created_at desc);
create index interests_recipient on flatly.interests (recipient,created_at desc);
create index profiles_role on flatly.profiles (role);
create index listings_status on flatly.listings (status);
create index blocks_target on flatly.blocks (target);
create table flatly.messages (
  id bigint generated always as identity primary key,
  interest uuid not null references flatly.interests on delete cascade,
  sender uuid not null references flatly.profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp()
);
create index message_history on flatly.messages (interest,id desc);
create index message_rate on flatly.messages (sender,created_at desc);
create table flatly.read_receipts (
  interest uuid references flatly.interests on delete cascade,
  reader uuid references flatly.profiles on delete cascade,
  last_read bigint not null,
  primary key (interest,reader)
);
create table flatly.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid references flatly.profiles on delete set null,
  target uuid references flatly.profiles on delete set null,
  listing uuid references flatly.listings on delete set null,
  reason text not null check (reason in ('Harassment','Suspected scam','Misleading listing','Inappropriate content','Privacy concern','Other')),
  notes text not null check (char_length(notes)<=1000),
  status text not null default 'open' check (status in ('open','reviewed','resolved')),
  created_at timestamptz not null default now()
);
create index reports_queue on flatly.reports (status,created_at);
create table flatly.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  report uuid references flatly.reports on delete set null,
  target uuid not null,
  decision text not null,
  operator text not null,
  created_at timestamptz not null default now()
);
create table flatly.questions (
  id text primary key, category text not null, label text not null,
  choices text[] not null, essential boolean not null
);

do $$
declare name text;
begin
  for name in select tablename from pg_tables where schemaname='flatly' loop
    execute format('alter table flatly.%I enable row level security',name);
  end loop;
end $$;

create function flatly.active(person uuid) returns boolean language sql stable set search_path='' as $$
  select person is not null
    and exists(select from auth.users where id=person)
    and not exists(select from flatly.account_flags where id=person)
$$;

create function flatly.me() returns uuid language plpgsql stable set search_path='' as $$
begin
  if not flatly.active(auth.uid()) then raise exception 'Account unavailable' using errcode='42501'; end if;
  return auth.uid();
end $$;

create function flatly.blocked(a uuid,b uuid) returns boolean language sql stable set search_path='' as $$
  select exists(select from flatly.blocks where (actor=a and target=b) or (actor=b and target=a))
$$;

create function flatly.lock_person(person uuid) returns void language sql set search_path='' as $$
  select pg_advisory_xact_lock(hashtextextended(person::text,1))
$$;

create function flatly.lock_pair(a uuid,b uuid) returns void language plpgsql set search_path='' as $$
begin
  perform flatly.lock_person(least(a,b));
  perform flatly.lock_person(greatest(a,b));
end $$;

create function flatly.locality(value text) returns boolean language sql immutable set search_path='' as $$
  select value in ('Baner','Aundh','Wakad','Hinjawadi','Kothrud','Viman Nagar','Kharadi','Koregaon Park')
$$;

create function flatly.valid_array(value jsonb, allowed text[]) returns boolean language sql immutable set search_path='' as $$
  select jsonb_typeof(value)='array' and jsonb_array_length(value)<=cardinality(allowed)
    and not exists(select from jsonb_array_elements_text(value) as item where not (item=any(allowed)))
$$;

create function flatly.valid_answers(value jsonb) returns boolean language sql stable set search_path='' as $$
  select jsonb_typeof(value)='object' and not exists(
    select from jsonb_each(value) as answer(id,a)
    left join flatly.questions q using (id)
    where q.id is null or jsonb_typeof(a)<>'object'
      or not coalesce(a->>'habit'=any(q.choices),false)
      or not coalesce(a->>'wants'='Any' or a->>'wants'=any(q.choices),false)
      or not coalesce(a->>'importance' in ('flexible','important','essential'),false)
      or jsonb_typeof(a->'share') is distinct from 'boolean'
  )
$$;

create function public.my_profile() returns jsonb language sql security definer stable set search_path='' as $$
  select value from flatly.profiles where id=flatly.me()
$$;

create function public.save_profile(value jsonb) returns void language plpgsql security definer set search_path='' as $$
declare person uuid:=flatly.me(); complete boolean:=(value->>'complete')::boolean; profile jsonb;
begin
  perform flatly.lock_person(person);
  perform flatly.me();
  if octet_length(value::text)>20000
    or not coalesce(
      length(trim(value->>'name')) between 1 and 40
      and value->>'role' in ('host','seeker')
      and (value->>'adult')::boolean
      and complete is not null
      and jsonb_typeof(value->'visible')='boolean'
      and length(value->>'about')<=350
      and flatly.valid_array(value->'localities',array['Baner','Aundh','Wakad','Hinjawadi','Kothrud','Viman Nagar','Kharadi','Koregaon Park'])
      and (value->>'budget')::integer between 1000 and 1000000
      and (value->>'deposit')::integer between 0 and 5000000
      and (value->>'occupancy')::integer between 1 and 12
      and (value->>'stay')::integer between 1 and 60
      and value->>'room' in ('private','shared')
      and value->>'furnishing' in ('Any','Furnished','Semi-furnished','Unfurnished')
      and value->>'moveFrom' ~ '^\d{4}-\d{2}-\d{2}$'
      and value->>'moveUntil' ~ '^\d{4}-\d{2}-\d{2}$'
      and (value->>'moveFrom')::date <= (value->>'moveUntil')::date
      and flatly.valid_array(value->'amenities',array['Wi-Fi','Parking','Washing machine','Lift','Power backup','Cook'])
      and flatly.valid_answers(value->'answers'),false)
    or (complete and (jsonb_array_length(value->'localities')=0 or exists(select from flatly.questions q where q.essential and not (value->'answers' ? q.id))))
  then raise exception 'Check your housing details and confirm you are 18 or over'; end if;
  select jsonb_object_agg(key,val) into profile from jsonb_each(value) j(key,val)
    where key=any(array['name','role','adult','complete','visible','about','localities','budget','deposit','occupancy','stay','room','furnishing','moveFrom','moveUntil','amenities','answers']);
  insert into flatly.profiles as p(id,value) values(person,profile||jsonb_build_object('id',person,'name',trim(value->>'name')))
    on conflict(id) do update set value=excluded.value, updated_at=now();
end $$;

create function public.my_listing() returns jsonb language sql security definer stable set search_path='' as $$
  select value || jsonb_build_object('status',case when status='active' and (value->>'expires')::date<current_date then 'expired' else status end)
  from flatly.listings where owner=flatly.me()
$$;

create function public.save_listing(value jsonb) returns void language plpgsql security definer set search_path='' as $$
declare person uuid:=flatly.me(); ref uuid; listing jsonb;
begin
  perform flatly.lock_person(person);
  perform flatly.me();
  if not exists(select from flatly.profiles p where p.id=person and p.role='host' and (p.value->>'complete')::boolean)
  then raise exception 'Finish a host profile to publish a room' using errcode='42501'; end if;
  if octet_length(value::text)>15000 or not coalesce(
    length(trim(value->>'title')) between 1 and 70
    and flatly.locality(value->>'locality')
    and (value->>'rent')::integer between 1000 and 1000000
    and (value->>'deposit')::integer between 0 and 5000000
    and (value->>'occupancy')::integer between 1 and 12
    and value->>'room' in ('private','shared')
    and value->>'furnishing' in ('Furnished','Semi-furnished','Unfurnished')
    and value->>'available' ~ '^\d{4}-\d{2}-\d{2}$'
    and (value->>'available')::date is not null
    and flatly.valid_array(value->'amenities',array['Wi-Fi','Parking','Washing machine','Lift','Power backup','Cook'])
    and length(value->>'about')<=1000 and length(value->>'rules')<=500
    and value->>'status' in ('draft','active','paused','filled')
    and jsonb_typeof(value->'photos')='array' and jsonb_array_length(value->'photos')<=4
    and not exists(select from jsonb_array_elements_text(value->'photos') f(path)
      where path not like person::text||'/%' or not exists(select from storage.objects o where o.bucket_id='room-photos' and o.name=f.path))
  ,false) then raise exception 'Check your room details and photos'; end if;
  select id into ref from flatly.listings where owner=person;
  ref:=coalesce(ref,gen_random_uuid());
  select jsonb_object_agg(key,val) into listing from jsonb_each(value) j(key,val)
    where key=any(array['title','locality','rent','deposit','occupancy','room','furnishing','available','amenities','about','rules','status','photos']);
  insert into flatly.listings as l(id,owner,value)
    values(ref,person,listing||jsonb_build_object('id',ref,'owner',person,'expires',current_date+30))
    on conflict(owner) do update set value=excluded.value,updated_at=now();
end $$;

insert into flatly.questions values
  ('tidiness','Cleanliness','Shared-space tidiness',array['Tidy daily','Weekly reset','Relaxed'],true),
  ('dishes','Cleanliness','Washing dishes',array['After cooking','Same day','Next day'],false),
  ('kitchen','Cleanliness','Wiping down the kitchen',array['After every use','Daily','Weekly'],false),
  ('bathroom','Cleanliness','Bathroom cleaning',array['Daily','Weekly','As needed'],false),
  ('trash','Cleanliness','Taking the trash out',array['Daily','On rotation','When full'],false),
  ('chores','Cleanliness','Sharing chores',array['Set rota','Informally','Hire help'],false),
  ('maid','Household logistics','Housekeeping help',array['Shared maid','Individual','No maid'],false),
  ('guests','Guests','Overnight guests',array['No overnights','Occasional with notice','Often'],true),
  ('friends','Guests','Friends dropping by',array['Rarely','Occasionally','Often'],false),
  ('notice','Guests','Notice for visitors',array['A day ahead','Same day','Spontaneous'],false),
  ('partners','Guests','Partner visits',array['Rarely','Occasionally','Often'],false),
  ('family','Guests','Family stays',array['No stays','One or two nights','Longer stays'],false),
  ('visitorSpace','Guests','Visitors in shared rooms',array['Ask first','Welcome','Keep visits private'],false),
  ('sleep','Sleep & noise','Sleep schedule',array['Early nights','Regular hours','Late nights'],true),
  ('quiet','Sleep & noise','Quiet hours',array['After 10 pm','After midnight','Flexible hours'],false),
  ('remote','Sleep & noise','Working from home',array['Rarely','Hybrid','Most days'],false),
  ('calls','Sleep & noise','Calls and music',array['Headphones','Low volume','Shared speaker'],false),
  ('food','Food & kitchen','Cooking at home',array['Vegetarian only','All food welcome','Separate cookware'],true),
  ('cooking','Food & kitchen','Frequency of cooking',array['Daily','Sometimes','Rarely'],false),
  ('meals','Food & kitchen','Regular meals',array['Self-cooked','Cook','Tiffin'],false),
  ('groceries','Food & kitchen','Groceries',array['Separate','Share basics','Share most'],false),
  ('counter','Food & kitchen','Kitchen use',array['Scheduled','Coordinate as needed','Open use'],false),
  ('smoke','Lifestyle','Smoking indoors',array['Smoke-free','Occasional','Allowed'],true),
  ('pets','Lifestyle','Pets in the flat',array['Pet-free','Pet friendly','Have a pet'],false),
  ('alcohol','Lifestyle','Alcohol at home',array['Alcohol-free','Occasional','Welcome'],false),
  ('parties','Lifestyle','House gatherings',array['Rarely','Occasionally','Often'],false),
  ('social','Social & privacy','Household vibe',array['Mostly private','Mix of both','Social home'],true),
  ('borrow','Social & privacy','Borrowing personal items',array['Ask every time','Share some items','Keep separate'],false),
  ('sharedSpace','Social & privacy','Shared-space use',array['Coordinate first','Open use','Quiet use'],false),
  ('feedback','Social & privacy','Talking through issues',array['Face to face','Message first','House check-in'],false),
  ('bills','Finances','Utilities, internet and gas',array['Equal split','By usage','Included in rent'],true),
  ('supplies','Finances','Shared supplies',array['Split essentials','Individual','Take turns'],false),
  ('services','Finances','Cook and maid expenses',array['Equal split','Opt-in split','Individual'],false),
  ('purchases','Finances','Shared purchases',array['Agree first','Small purchases okay','Separate'],false),
  ('due','Finances','Bill payment timing',array['Before due date','On due date','Flexible'],false);
