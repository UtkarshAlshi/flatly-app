-- Cities and their areas live here, so an operator can open a city or change
-- its areas without a new app build. Only Pune starts open.
--
-- Closing a city stops new people and rooms there. Accounts and rooms already
-- in it keep working and can still be edited. An area that is taken off the
-- list stays valid for whoever already chose it.
create table flatly.cities (
  name text primary key check (name=trim(name) and length(name) between 1 and 40),
  areas text[] not null check (cardinality(areas)>0 and array_position(areas,null) is null),
  open boolean not null default false,
  position integer generated always as identity
);
alter table flatly.cities enable row level security;
insert into flatly.cities(name,open,areas) values
  ('Pune',true,array['Baner','Aundh','Wakad','Hinjawadi','Kothrud','Viman Nagar','Kharadi','Koregaon Park']),
  ('Bangalore',false,array['Koramangala','HSR Layout','Indiranagar','BTM Layout','Bellandur','Marathahalli','Whitefield','Electronic City','Sarjapur Road','Jayanagar','JP Nagar','Hebbal']),
  ('Mumbai',false,array['Andheri East','Andheri West','Powai','Goregaon','Malad','Borivali','Bandra','Kurla','Ghatkopar','Chembur','Lower Parel','Thane','Airoli','Vashi']),
  ('Hyderabad',false,array['Gachibowli','Hitec City','Madhapur','Kondapur','Manikonda','Nallagandla','Kukatpally','Miyapur','Ameerpet','Begumpet','Banjara Hills','Jubilee Hills']),
  ('Gurgaon',false,array['DLF Phase 1','DLF Phase 2','DLF Phase 3','DLF Phase 4','DLF Phase 5','Sushant Lok','South City','MG Road','Golf Course Road','Golf Course Extension Road','Sohna Road','Sector 14','Palam Vihar']);

-- Records saved before this migration, and by app versions up to 0.1.5, name
-- no city. Those versions only know Pune.
create function flatly.city_of(value jsonb) returns text language sql immutable set search_path='' as $$
  select coalesce(value->>'city','Pune')
$$;

create function flatly.city_available(person uuid,city text) returns boolean language sql stable set search_path='' as $$
  select exists(select from flatly.cities c where c.name=city and c.open)
    or exists(select from flatly.profiles p where p.id=person and flatly.city_of(p.value)=city)
    or exists(select from flatly.listings l where l.owner=person and flatly.city_of(l.value)=city)
$$;

-- The listed areas, plus any this person already uses in the same city.
create function flatly.city_areas(person uuid,city text) returns text[] language sql stable set search_path='' as $$
  select array(
    select unnest(c.areas) from flatly.cities c where c.name=city
    union
    select jsonb_array_elements_text(p.value->'localities') from flatly.profiles p where p.id=person and flatly.city_of(p.value)=city
    union
    select l.value->>'locality' from flatly.listings l where l.owner=person and flatly.city_of(l.value)=city
  )
$$;

-- Open cities, readable before sign-in, plus the caller's own if it closed.
create function public.cities() returns jsonb language sql security definer stable set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name',c.name,'areas',c.areas) order by c.position),'[]')
  from flatly.cities c where c.open or flatly.city_available(auth.uid(),c.name)
$$;

create or replace function public.my_profile() returns jsonb language sql security definer stable set search_path='' as $$
  select value||jsonb_build_object('city',flatly.city_of(value)) from flatly.profiles where id=flatly.me()
$$;

create or replace function public.my_listing() returns jsonb language sql security definer stable set search_path='' as $$
  select value || jsonb_build_object('city',flatly.city_of(value),'status',case when status='active' and (value->>'expires')::date<current_date then 'expired' else status end)
  from flatly.listings where owner=flatly.me()
$$;

-- An unfinished profile may leave the city blank until it is chosen.
create or replace function public.save_profile(value jsonb) returns void language plpgsql security definer set search_path='' as $$
declare person uuid:=flatly.me(); complete boolean:=(value->>'complete')::boolean; profile jsonb;
  city text:=coalesce(value->>'city','Pune');
begin
  perform flatly.lock_person(person);
  perform flatly.me();
  if city<>'' and not flatly.city_available(person,city) then raise exception 'Flatly isn’t open in that city yet'; end if;
  if octet_length(value::text)>20000
    or not coalesce(
      length(trim(value->>'name')) between 1 and 40
      and value->>'role' in ('host','seeker')
      and (value->>'adult')::boolean
      and complete is not null
      and jsonb_typeof(value->'visible')='boolean'
      and length(value->>'about')<=350
      and flatly.valid_array(value->'localities',flatly.city_areas(person,city))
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
  insert into flatly.profiles as p(id,value) values(person,profile||jsonb_build_object('id',person,'city',city,'name',trim(value->>'name')))
    on conflict(id) do update set value=excluded.value, updated_at=now();
end $$;

create or replace function public.save_listing(value jsonb) returns void language plpgsql security definer set search_path='' as $$
declare person uuid:=flatly.me(); ref uuid; listing jsonb;
  city text:=coalesce(value->>'city','Pune');
begin
  perform flatly.lock_person(person);
  perform flatly.me();
  if not exists(select from flatly.profiles p where p.id=person and p.role='host' and (p.value->>'complete')::boolean)
  then raise exception 'Finish a host profile to publish a room' using errcode='42501'; end if;
  if city<>'' and not flatly.city_available(person,city) then raise exception 'Flatly isn’t open in that city yet'; end if;
  if octet_length(value::text)>15000 or not coalesce(
    length(trim(value->>'title')) between 1 and 70
    and value->>'locality'=any(flatly.city_areas(person,city))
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
    values(ref,person,listing||jsonb_build_object('id',ref,'owner',person,'city',city,'expires',current_date+30))
    on conflict(owner) do update set value=excluded.value,updated_at=now();
end $$;

create or replace function flatly.housing_conflicts(viewer jsonb, other jsonb, room jsonb) returns text[]
language plpgsql stable set search_path='' as $$
declare seeker jsonb:=case when viewer->>'role'='seeker' then viewer else other end;
  conflicts text[]:=array[]::text[];
begin
  if viewer->>'role'=other->>'role' or room->>'status'<>'active' or (room->>'expires')::date<current_date then conflicts:=array_append(conflicts,'Room is unavailable'); end if;
  if flatly.city_of(seeker)<>flatly.city_of(room) or not (seeker->'localities' ? (room->>'locality')) then conflicts:=array_append(conflicts,'Locality is outside the search area'); end if;
  if (room->>'rent')::integer>(seeker->>'budget')::integer then conflicts:=array_append(conflicts,'Rent is over budget'); end if;
  if (room->>'deposit')::integer>(seeker->>'deposit')::integer then conflicts:=array_append(conflicts,'Deposit is over budget'); end if;
  if room->>'room'<>seeker->>'room' or (room->>'occupancy')::integer>(seeker->>'occupancy')::integer then conflicts:=array_append(conflicts,'Room or occupancy requirements differ'); end if;
  if (room->>'available')::date>(seeker->>'moveUntil')::date then conflicts:=array_append(conflicts,'Move-in dates don’t overlap'); end if;
  if seeker->>'furnishing'<>'Any' and seeker->>'furnishing'<>room->>'furnishing' then conflicts:=array_append(conflicts,'Furnishing needs differ'); end if;
  if not ((room->'amenities') @> (seeker->'amenities')) then conflicts:=array_append(conflicts,'Required amenities are missing'); end if;
  return conflicts;
end $$;

create or replace function flatly.candidates(viewer uuid, ref uuid default null)
returns table(id uuid, person uuid, room uuid, payload jsonb)
language sql stable set search_path='' as $$
  select case when v.role='host' then p.id else l.id end,
    p.id,l.id,jsonb_build_object(
      'id',case when v.role='host' then p.id else l.id end,
      'person',p.id,'name',p.value->>'name','city',flatly.city_of(l.value),'locality',l.value->>'locality','about',p.value->>'about',
      'rent',case when v.role='host' then (p.value->>'budget')::integer else (l.value->>'rent')::integer end,
      'room',l.value->>'room','available',case when v.role='host' then p.value->>'moveFrom' else l.value->>'available' end,
      'image',case when v.role='seeker' then l.value->'photos'->>0 end,
      'listing',case when v.role='seeker' then l.value-'photos' || jsonb_build_object('photos','[]'::jsonb,'city',flatly.city_of(l.value)) end,
      'fit',flatly.disclosed_fit(v.value,p.value,l.value)
    )
  from flatly.profiles v
  join flatly.profiles p on p.role<>v.role and (ref is null or v.role='seeker' or p.id=ref)
  join flatly.listings l on l.owner=case when v.role='host' then v.id else p.id end and (ref is null or v.role='host' or l.id=ref)
  where v.id=viewer and (v.value->>'complete')::boolean and (v.value->>'visible')::boolean
    and (p.value->>'complete')::boolean and (p.value->>'visible')::boolean
    and flatly.active(p.id) and not flatly.blocked(v.id,p.id)
    and l.status='active' and (l.value->>'expires')::date>=current_date
$$;

create or replace function flatly.report_evidence(viewer uuid,person uuid,listing uuid) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object(
    'name',p.value->>'name','role',p.role,'about',p.value->>'about',
    'listing',(select jsonb_build_object('title',l.value->>'title','city',flatly.city_of(l.value),'locality',l.value->>'locality',
        'about',l.value->>'about','rules',l.value->>'rules','photos',l.value->'photos')
      from flatly.listings l where l.owner=person and (listing is null or l.id=listing)),
    'messages',(select coalesce(jsonb_agg(jsonb_build_object(
        'from',case when m.sender=viewer then 'reporter' else 'reported' end,'body',m.body,'at',m.created_at) order by m.id),'[]')
      from (select m.* from flatly.messages m join flatly.interests i on i.id=m.interest
        where least(i.sender,i.recipient)=least(viewer,person) and greatest(i.sender,i.recipient)=greatest(viewer,person)
        order by m.id desc limit 20) m)
  ) from flatly.profiles p where p.id=person
$$;

drop function flatly.locality(text);
revoke all on flatly.cities from public,anon,authenticated;
revoke execute on function flatly.city_of(jsonb),flatly.city_available(uuid,text),
  flatly.city_areas(uuid,text),public.cities() from public,anon,authenticated;
grant execute on function public.cities() to anon,authenticated;
