begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(1);

create function pg_temp.require(condition boolean, context text) returns void
language plpgsql as $$
begin
  if condition is distinct from true then raise exception 'Flatly test failed: %',context; end if;
end $$;

create function pg_temp.denied(statement text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when insufficient_privilege then return;
  end;
  raise exception 'Expected access to be denied: %',statement;
end $$;

create function pg_temp.refused(statement text, message text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when raise_exception then
    if sqlerrm=message then return; end if;
    raise;
  end;
  raise exception 'Expected a refusal: %',statement;
end $$;

create function pg_temp.require_photo_operations_denied(path text, viewer_label text)
returns void language plpgsql as $$
declare operation text; previous_operation text:=current_setting('storage.operation',true);
begin
  foreach operation in array array[
    'storage.object.list', 'storage.object.list_v2',
    'storage.object.sign', 'storage.object.sign_many'
  ] loop
    perform set_config('storage.operation',operation,true);
    perform pg_temp.require(
      not exists(select from storage.objects where bucket_id='room-photos' and name=path),
      viewer_label||' cannot read the photo via '||operation
    );
  end loop;
  perform set_config('storage.operation',coalesce(previous_operation,''),true);
end $$;

create function pg_temp.fixture(name text,role text) returns jsonb language sql as $$
  select jsonb_build_object(
    'name',name,'role',role,'adult',true,'complete',true,'visible',true,'about','Test household',
    'localities',array['Baner'],'budget',20000,'deposit',80000,'occupancy',4,'stay',6,'room','private',
    'furnishing','Any','moveFrom',current_date,'moveUntil',current_date+20,'amenities','[]'::jsonb,
    'answers',(select jsonb_object_agg(id,jsonb_build_object('habit',choices[1],'wants',choices[1],'importance','flexible','share',id<>'smoke')) from flatly.questions where essential)
  )
$$;

insert into auth.users(id,email) values
  ('aaaaaaaa-0000-4000-a000-000000000001','flatly-a@example.invalid'),
  ('bbbbbbbb-0000-4000-a000-000000000002','flatly-b@example.invalid'),
  ('cccccccc-0000-4000-a000-000000000003','flatly-c@example.invalid');

-- Cities. The fixtures name no city, like rows and requests from app versions
-- up to 0.1.5, so the rest of this file also covers those as Pune.
do $$
declare
  s constant uuid:='eeeeeeee-0000-4000-a000-000000000005';
  h constant uuid:='ffffffff-0000-4000-a000-000000000006';
  seeker jsonb:=pg_temp.fixture('City seeker','seeker');
  host jsonb:=pg_temp.fixture('City host','host');
  room jsonb:=jsonb_build_object('title','City room','locality','Baner','rent',15000,'deposit',40000,
    'occupancy',2,'room','private','furnishing','Furnished','available',current_date+2,'amenities','[]'::jsonb,
    'about','','rules','','status','active','photos','[]'::jsonb);
  room_id uuid;
begin
  insert into auth.users(id,email) values(s,'city-s@example.invalid'),(h,'city-h@example.invalid');
  -- Rows written before the migration.
  insert into flatly.profiles(id,value) values(s,seeker||jsonb_build_object('id',s)),(h,host||jsonb_build_object('id',h));
  insert into flatly.listings(owner,value) values(h,room||jsonb_build_object('owner',h,'expires',current_date+30)) returning id into room_id;
  update flatly.listings set value=value||jsonb_build_object('id',room_id) where owner=h;

  set local role anon;
  perform pg_temp.require(jsonb_array_length(public.cities())=1 and public.cities()->0->>'name'='Pune'
    and jsonb_array_length(public.cities()->0->'areas')=8,'only Pune is open, readable before sign-in');
  reset role;
  set local role authenticated;
  perform pg_temp.denied('select * from flatly.cities');
  perform set_config('request.jwt.claim.sub',s::text,true);
  perform pg_temp.require(public.my_profile()->>'city'='Pune','an existing profile reads as Pune');
  perform pg_temp.require(public.browse('discover')->0->>'city'='Pune'
    and public.browse('discover')->0->'listing'->>'city'='Pune','existing Pune people still find each other');
  -- The old app saves without a city; the new one with it.
  perform public.save_profile(seeker);
  perform pg_temp.require(public.my_profile()->>'city'='Pune','an old app saves to Pune');
  perform public.save_profile(seeker||'{"city":"Pune"}');
  perform pg_temp.require(jsonb_array_length(public.browse('discover'))=1,'old and new rows match');
  perform pg_temp.refused(format('select public.save_profile(%L)',seeker||'{"city":"Mumbai","localities":["Powai"]}'),'Flatly isn’t open in that city yet');
  perform pg_temp.refused(format('select public.save_profile(%L)',seeker||'{"city":"Atlantis"}'),'Flatly isn’t open in that city yet');
  perform pg_temp.refused(format('select public.save_profile(%L)',seeker||'{"localities":["Powai"]}'),'Check your housing details and confirm you are 18 or over');
  -- Setup saves the name before a city is chosen, but cannot finish that way.
  perform public.save_profile(seeker||'{"city":"","localities":[],"complete":false}');
  perform pg_temp.require(public.my_profile()->>'city'='','an unfinished profile can wait for its city');
  perform pg_temp.refused(format('select public.save_profile(%L)',seeker||'{"city":"","localities":[]}'),'Check your housing details and confirm you are 18 or over');
  perform public.save_profile(seeker);
  perform set_config('request.jwt.claim.sub',h::text,true);
  perform pg_temp.require(public.my_listing()->>'city'='Pune','an existing room reads as Pune');
  perform public.save_listing(room);
  perform pg_temp.require(public.my_listing()->>'city'='Pune','an old app publishes in Pune');
  perform pg_temp.refused(format('select public.save_listing(%L)',room||'{"city":"Mumbai","locality":"Powai"}'),'Flatly isn’t open in that city yet');
  perform pg_temp.refused(format('select public.save_listing(%L)',room||'{"locality":"Powai"}'),'Check your room details and photos');
  reset role;

  -- Opening a city needs no new app. An area name can exist in two cities.
  update flatly.cities set open=true,areas=array_append(areas,'Baner') where name='Mumbai';
  set local role authenticated;
  perform pg_temp.require(jsonb_array_length(public.cities())=2,'an opened city can be chosen');
  perform public.save_listing(room||'{"city":"Mumbai"}');
  perform pg_temp.require(jsonb_array_length(public.browse('discover'))=0,'a host sees nobody searching another city');
  perform set_config('request.jwt.claim.sub',s::text,true);
  perform pg_temp.require(jsonb_array_length(public.browse('discover'))=0 and public.candidate(room_id) is null,
    'the same area name in another city does not match');
  perform pg_temp.denied(format('select public.act_on_candidate(%L,''interest'')',room_id));
  perform public.save_profile(seeker||'{"city":"Mumbai"}');
  perform pg_temp.require(public.browse('discover')->0->>'city'='Mumbai','people in the same city match');
  reset role;

  -- Closing it, or dropping an area, keeps what people already have.
  update flatly.cities set open=false,areas=array['Powai'] where name='Mumbai';
  set local role authenticated;
  perform pg_temp.require(jsonb_array_length(public.cities())=2,'a closed city stays visible to people in it');
  perform public.save_profile(seeker||'{"city":"Mumbai","budget":21000}');
  perform pg_temp.require(jsonb_array_length(public.browse('discover'))=1,'they still find each other');
  perform set_config('request.jwt.claim.sub',h::text,true);
  perform public.save_listing(room||'{"city":"Mumbai","rent":16000}');
  perform public.save_listing(room);
  perform pg_temp.refused(format('select public.save_listing(%L)',room||'{"city":"Mumbai"}'),'Flatly isn’t open in that city yet');
  reset role;
  update flatly.cities set areas=array['Powai'] where name='Mumbai';
  perform set_config('request.jwt.claim.sub','',true);
  delete from auth.users where id in (s,h);
end $$;

do $$
declare
  a constant uuid:='aaaaaaaa-0000-4000-a000-000000000001';
  b constant uuid:='bbbbbbbb-0000-4000-a000-000000000002';
  c constant uuid:='cccccccc-0000-4000-a000-000000000003';
  d constant uuid:='dddddddd-0000-4000-a000-000000000004';
  profile_a jsonb:=pg_temp.fixture('Seeker','seeker');
  profile_b jsonb:=pg_temp.fixture('Host','host');
  profile_c jsonb:=pg_temp.fixture('Unrelated','seeker');
  path text:=b::text||'/test.jpg';
  unlisted_path text:=b::text||'/unlisted.jpg';
  room_id uuid; connection uuid; reserved text; result jsonb; baseline jsonb; detail jsonb; report_id uuid; i integer;
begin
  perform pg_temp.require(not exists(
    select from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='flatly' and c.relkind='r' and not c.relrowsecurity
  ),'all private tables have RLS');
  perform pg_temp.require(not has_table_privilege('authenticated','flatly.profiles','select')
    and not has_table_privilege('anon','flatly.listings','select')
    and not has_function_privilege('authenticated','flatly.disclosed_fit(jsonb,jsonb,jsonb)','execute')
    and not has_function_privilege('authenticated','flatly.fit(jsonb,jsonb,jsonb)','execute'),
    'private tables and raw scoring are unavailable to client roles');
  perform pg_temp.require(exists(select from storage.buckets where id='room-photos' and public=false),
    'room photo bucket is private');
  set local role anon;
  perform pg_temp.denied('select public.browse(''discover'')');
  perform pg_temp.denied('select public.moderation_queue()');
  reset role;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.save_profile(profile_b);
  perform pg_temp.require(flatly.can_upload_photo(b,path),'host upload permission');
  perform pg_temp.require(not flatly.can_upload_photo(b,a::text||'/test.jpg'),'foreign upload denied');
  perform set_config('storage.operation','storage.object.upload',true);
  insert into storage.objects(bucket_id,name) values('room-photos',path),('room-photos',unlisted_path);
  perform set_config('storage.operation','storage.object.get_authenticated',true);
  perform pg_temp.require(flatly.can_read_photo(b,path)
    and exists(select from storage.objects where bucket_id='room-photos' and name=path),
    'active host can download their uploaded object before publishing');
  perform set_config('storage.operation','object.get_authenticated_info',true);
  perform pg_temp.require(flatly.can_read_photo(b,path)
    and exists(select from storage.objects where bucket_id='room-photos' and name=path),
    'active host can authorize metadata before downloading');
  perform pg_temp.require_photo_operations_denied(path,'host');
  perform set_config('storage.operation','',true);
  perform public.save_listing(jsonb_build_object(
    'id',c,'owner',c,'title','Room test','locality','Baner','rent',15000,'deposit',40000,
    'occupancy',2,'room','private','furnishing','Furnished','available',current_date+2,'amenities','[]'::jsonb,
    'about','Photo test','rules','Quiet','status','active','photos',array[path]));
  room_id:=(public.my_listing()->>'id')::uuid;
  perform pg_temp.require((public.my_listing()->>'owner')::uuid=b and room_id<>c,'server owns listing ID and owner');

  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.save_profile(profile_a||jsonb_build_object('id',b));
  perform pg_temp.require((public.my_profile()->>'id')::uuid=a and public.my_listing() is null,'profile and listing ownership');
  perform pg_temp.denied('select * from flatly.profiles');
  perform pg_temp.denied('update flatly.listings set value=''{}''');
  perform pg_temp.denied('select public.save_listing(''{}'')');
  perform pg_temp.require(flatly.can_read_photo(a,path),'housing-eligible seeker can read room media');
  perform pg_temp.require(not exists(select from storage.objects where bucket_id='room-photos' and name=path),'direct SELECT does not authorize photo');
  perform pg_temp.require_photo_operations_denied(path,'eligible seeker');
  perform set_config('storage.operation','storage.object.get_authenticated',true);
  perform pg_temp.require(exists(select from storage.objects where bucket_id='room-photos' and name=path),'eligible seeker can download published object');
  perform pg_temp.require(not exists(select from storage.objects where bucket_id='room-photos' and name=unlisted_path),
    'eligible seeker cannot download unlisted object under the same host prefix');
  perform pg_temp.require(not flatly.can_read_photo(b,path),'viewer must match authenticated identity');
  -- Storage may supply the complete JWT claims object instead of the legacy
  -- per-claim setting. Exercise the policy using both forms.
  perform set_config('request.jwt.claim.sub','',true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  perform pg_temp.require(auth.uid()=a and flatly.can_read_photo(a,path)
    and exists(select from storage.objects where bucket_id='room-photos' and name=path),
    'JSON JWT claims permit the eligible seeker download');
  perform set_config('storage.operation','',true);
  perform pg_temp.require(flatly.can_read_photo(a,path)
    and not exists(select from storage.objects where bucket_id='room-photos' and name=path),
    'missing operation denies even when photo eligibility succeeds');
  perform set_config('storage.operation','object.get_authenticated_info',true);
  perform pg_temp.require(flatly.can_read_photo(a,path)
    and exists(select from storage.objects where bucket_id='room-photos' and name=path)
    and not exists(select from storage.objects where bucket_id='room-photos' and name=unlisted_path),
    'eligible seeker can authorize only published photo metadata');
  perform set_config('storage.operation','storage.object.get_authenticated',true);
  perform set_config('request.jwt.claims','{}',true);
  perform pg_temp.require(auth.uid() is null and
    not exists(select from storage.objects where bucket_id='room-photos' and name=path),
    'missing JWT subject denies the correct download operation');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
  perform pg_temp.require(auth.uid()=b and flatly.can_read_photo(b,path)
    and exists(select from storage.objects where bucket_id='room-photos' and name=path),
    'JSON JWT claims permit owner download independently of candidate eligibility');
  perform set_config('request.jwt.claims','{}',true);
  perform set_config('request.jwt.claim.sub',a::text,true);

  perform pg_temp.require(not flatly.can_upload_photo(a,a::text||'/test.jpg'),'seeker cannot upload');

  result:=public.browse('discover');
  perform pg_temp.require(jsonb_array_length(result)=1 and result->0->'fit'->>'band'='aligned'
    and result->0->'fit'->'score'='null'::jsonb and result->0->'fit'->>'coverage'='0','eligible discovery and matching');
  perform pg_temp.require(not (result::text like '%Smoking indoors%'),'private habit suppressed');
  perform pg_temp.require(public.browse('discover',0,array['Aundh'])='[]'::jsonb,'discovery filters before paging');
  perform public.act_on_candidate(room_id,'save');
  perform pg_temp.require(jsonb_array_length(public.browse('saved'))=1,'saved candidate');
  -- Add a second host to verify private edits cannot reorder results.
  perform set_config('request.jwt.claim.sub',b::text,true);
  result:=public.my_listing();
  perform set_config('request.jwt.claim.sub',c::text,true);
  perform public.save_profile(jsonb_set(profile_b,'{name}','"Other host"'));
  perform public.save_listing(result||'{"title":"Second room","photos":[]}'::jsonb);
  perform set_config('request.jwt.claim.sub',a::text,true);
  baseline:=public.browse('discover');
  perform pg_temp.require(jsonb_array_length(baseline)=2,'two rooms for ranking check');
  detail:=public.candidate(room_id);
  perform pg_temp.require(detail->'photos'=jsonb_build_array(path) and baseline->0->'photos' is null,
    'only the detail view lists every published photo');
  perform pg_temp.require(detail->>'image'=path and detail->'fit'->'conflicts'='[]'::jsonb,
    'published candidate path equals the object key and has no housing conflicts');
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.save_profile(jsonb_set(profile_b,'{answers,smoke}', '{"habit":"Allowed","wants":"Allowed","importance":"essential","share":false}'));
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform pg_temp.require(public.browse('discover')=baseline and public.candidate(room_id)=detail,
    'private hard-answer edit changes neither discovery nor candidate projection');
  perform pg_temp.require(jsonb_array_length(public.browse('saved'))=1 and flatly.can_read_photo(a,path),
    'saved and photo eligibility are independent of private questionnaire data');
  -- A held interest looks exactly like a delivered one to its sender.
  perform pg_temp.require(public.act_on_candidate(room_id,'interest')='sent',
    'private dealbreaker is not disclosed to the sender');
  perform pg_temp.require(public.act_on_candidate(room_id,'interest')='pending','held replay reports pending');
  perform pg_temp.require(jsonb_array_length(public.list_interests())=1
    and public.list_interests()->0->>'status'='pending' and not (public.list_interests()->0->>'incoming')::boolean,
    'sender sees a held interest as an ordinary pending request');
  connection:=(public.list_interests()->0->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform pg_temp.require(public.list_interests()='[]'::jsonb,'recipient never sees a held interest');
  perform pg_temp.denied(format('select public.decide_interest(%L,true)',connection));
  perform pg_temp.denied(format('select public.decide_interest(%L,false)',connection));
  perform pg_temp.require(exists(select from jsonb_array_elements(public.browse('discover')) x where x->>'id'=a::text),
    'a held interest does not change what the recipient discovers');
  -- A seeker whose latest move-in date has passed leaves discovery only.
  -- The room was free before that date, so housing dates alone still overlap.
  detail:=public.my_listing();
  perform public.save_listing(detail||jsonb_build_object('available',current_date-40));
  perform set_config('request.jwt.claim.sub',a::text,true);
  result:=public.my_profile();
  perform public.save_profile(result||jsonb_build_object('moveFrom',current_date-30,'moveUntil',current_date-2));
  perform pg_temp.require(jsonb_array_length(public.list_interests())=1,'an expired seeker keeps their requests');
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform pg_temp.require(not exists(select from jsonb_array_elements(public.browse('discover')) x where x->>'id'=a::text),
    'an expired seeker is not discovered');
  perform public.act_on_candidate(a,'save');
  perform pg_temp.require(exists(select from jsonb_array_elements(public.browse('saved')) x where x->>'id'=a::text),
    'an expired seeker stays in saved results');
  perform public.act_on_candidate(a,'unsave');
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.save_profile(result);
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform pg_temp.require(exists(select from jsonb_array_elements(public.browse('discover')) x where x->>'id'=a::text),
    'updated dates return a seeker to discovery');
  perform public.save_listing(detail);
  -- The recipient taps Interested too: still no difference from a first send.
  perform pg_temp.require(public.act_on_candidate(a,'interest')='sent','recipient interest while held looks sent');
  perform pg_temp.require(public.act_on_candidate(a,'interest')='pending','recipient replay looks pending');
  perform pg_temp.require(jsonb_array_length(public.list_interests())=1
    and not (public.list_interests()->0->>'incoming')::boolean,'recipient sees only their own outgoing request');
  perform public.act_on_candidate(a,'save');
  perform pg_temp.require(not exists(select from jsonb_array_elements(public.browse('discover')) x where x->>'id'=a::text),
    'recipient outgoing request is hidden from discovery like any other');
  perform pg_temp.require(public.act_on_candidate(a,'interest')='pending','saving does not reset the request');
  -- Both asked, and the answers now fit: the next ask connects them.
  perform public.save_profile(profile_b);
  perform pg_temp.require(public.list_interests()->0->>'status'='pending','an answer edit alone changes nothing');
  perform pg_temp.require(public.act_on_candidate(a,'interest')='accepted','mutual held interest connects once it fits');
  perform pg_temp.require(public.list_interests()->0->>'status'='accepted','mutual interest is connected');
  reset role;
  delete from flatly.interests where id=connection;
  perform pg_temp.require((select count(*) from flatly.contact_attempts where sender=a)=2
    and (select count(*) from flatly.contact_attempts where sender=b)=4,'every ask spends the budget, held or not');
  delete from flatly.contact_attempts;
  delete from flatly.actions where action='interest';
  set local role authenticated;
  perform public.save_profile(jsonb_set(profile_b,'{answers,smoke}', '{"habit":"Allowed","wants":"Allowed","importance":"essential","share":false}'));
  perform set_config('request.jwt.claim.sub',a::text,true);
  -- One held interest is left in place, then delivered by the sender's own retry.
  perform pg_temp.require(public.act_on_candidate(room_id,'interest')='sent','held again');
  reset role;
  perform pg_temp.require((select count(*) from flatly.contact_attempts where sender=a and not accepted)=1,
    'an ask that does not fit is recorded durably');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.save_profile(profile_b);
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.save_profile(jsonb_set(profile_a,'{answers}',(
    select jsonb_object_agg(id, answer||'{"wants":"Any"}'::jsonb)
    from jsonb_each(profile_a->'answers') as x(id,answer))));
  perform pg_temp.require(public.candidate(room_id)->'fit'->'band'='null'::jsonb,'flexible defaults do not count as evidence');
  perform pg_temp.require(exists(select from storage.objects where bucket_id='room-photos' and name=path),
    'absence of a disclosed compatibility band does not block photo access');
  perform public.save_profile(profile_a);
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform pg_temp.require(public.list_interests()='[]'::jsonb,'held interest stays hidden until the sender asks again');
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform pg_temp.require(public.act_on_candidate(room_id,'interest')='pending','delivering a held interest is silent to the sender');
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform pg_temp.require((public.list_interests()->0->>'incoming')::boolean,'the recipient now sees the request');
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform pg_temp.require(public.act_on_candidate(room_id,'interest')='pending','replayed interest reports its status');
  perform pg_temp.require(jsonb_array_length(public.list_interests())=1,'duplicate interest prevented');
  connection:=(public.list_interests()->0->>'id')::uuid;
  perform pg_temp.denied(format('select public.send_message(%L,''not accepted'')',connection));
  perform pg_temp.denied(format('select public.decide_interest(%L,true)',connection));

  perform set_config('request.jwt.claim.sub',c::text,true);
  perform public.save_profile(profile_c||'{"budget":1000}'::jsonb);
  perform pg_temp.require(public.browse('discover')='[]'::jsonb and public.candidate(room_id) is null,'ineligible candidate projection');
  perform pg_temp.require(not flatly.can_read_photo(c,path)
    and not exists(select from storage.objects where bucket_id='room-photos' and name=path),
    'unrelated ineligible user cannot download the published object');
  perform set_config('storage.operation','object.get_authenticated_info',true);
  perform pg_temp.require(not exists(select from storage.objects where bucket_id='room-photos' and name=path),
    'unrelated ineligible user cannot authorize published object metadata');
  perform pg_temp.require_photo_operations_denied(path,'unrelated user');
  perform pg_temp.require(public.list_interests()='[]'::jsonb,'unrelated interest invisible');
  perform pg_temp.denied(format('select public.read_messages(%L)',connection));

  -- Accepting a pending request through act_on_candidate also evaluates
  -- private eligibility, so it spends the same durable budget.
  reset role;
  insert into flatly.contact_attempts(sender,accepted) select b,false from generate_series(1,30);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',b::text,true);
  begin
    perform public.act_on_candidate(a,'interest');
    raise exception 'Pending acceptance bypassed the attempt limit';
  exception when raise_exception then
    if sqlerrm<>'Daily interest limit reached' then raise; end if;
  end;
  perform pg_temp.require(public.list_interests()->0->>'status'='pending','limited acceptance leaves consent pending');
  reset role;
  delete from flatly.contact_attempts where sender=b;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',c::text,true);

  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.save_profile(jsonb_set(profile_b,'{answers,smoke}', '{"habit":"Allowed","wants":"Allowed","importance":"essential","share":false}'));
  perform pg_temp.require(public.decide_interest(connection,true)='unavailable',
    'private dealbreaker rejects approval with the generic status');
  perform pg_temp.require(public.list_interests()='[]'::jsonb,'a request that no longer fits leaves the recipient list');
  perform pg_temp.denied(format('select public.decide_interest(%L,true)',connection));
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform pg_temp.require(public.list_interests()->0->>'status'='pending','sender still sees it as pending');
  perform set_config('request.jwt.claim.sub',b::text,true);
  -- The recipient knows this person asked, so even a fitting edit must not
  -- answer them; only the sender asking again can.
  perform public.save_profile(profile_b);
  perform pg_temp.require(public.act_on_candidate(a,'interest')='sent' and public.act_on_candidate(a,'interest')='pending',
    'recipient cannot re-test a request they already failed to accept');
  reset role;
  update flatly.interests set wanted_at=null where id=connection;
  delete from flatly.contact_attempts where sender=b and accepted;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.act_on_candidate(room_id,'interest');
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform pg_temp.require((public.list_interests()->0->>'incoming')::boolean,'sender retry delivers it again');
  reset role;
  perform pg_temp.require((select count(*) from flatly.contact_attempts where sender=b and not accepted)=1,
    'rejected approval is recorded durably');
  -- Repeated rejected approvals spend the same daily budget.
  insert into flatly.contact_attempts(sender,accepted) select b,false from generate_series(1,29);
  set local role authenticated;
  begin
    perform public.decide_interest(connection,true);
    raise exception 'Approval bypassed the attempt limit';
  exception when raise_exception then
    if sqlerrm<>'Daily interest limit reached' then raise; end if;
  end;
  reset role;
  delete from flatly.contact_attempts where sender=b;
  set local role authenticated;
  perform public.save_profile(profile_b);
  perform pg_temp.require(public.decide_interest(connection,true)='accepted','eligible approval is accepted');
  perform public.save_profile(jsonb_set(profile_b,'{answers,smoke}', '{"habit":"Allowed","wants":"Allowed","importance":"essential","share":false}'));
  begin
    perform public.decide_interest(connection,true);
    raise exception 'Replayed acceptance unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm<>'This request was already answered' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.act_on_candidate(room_id,'interest');
  perform pg_temp.require(public.list_interests()->0->>'status'='accepted','sender replay preserves accepted consent despite changed private answers');
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.save_profile(profile_b);
  perform public.send_message(connection,'Hello from the host');
  perform pg_temp.require(jsonb_array_length(public.read_messages(connection))=1,'accepted participant can read');
  for i in 1..14 loop perform public.send_message(connection,'A follow-up'); end loop;
  begin
    perform public.send_message(connection,'One too many');
    raise exception 'Rate limit did not reject message';
  exception when raise_exception then
    if sqlerrm not like 'Message limit reached%' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub',a::text,true);
  perform pg_temp.require((public.list_interests()->0->>'unread')::boolean,'unread indicator');
  perform pg_temp.require(public.read_messages(connection)->0->>'body'='Hello from the host','other participant can read');
  perform pg_temp.require(not (public.list_interests()->0->>'unread')::boolean,'reading clears unread');
  perform public.submit_report(b,room_id,'Misleading listing','Fixture report');
  perform pg_temp.denied('select * from flatly.reports');
  perform pg_temp.denied('select public.moderation_queue()');
  perform pg_temp.denied(format('select public.review_report(%L,''suspend'',''fake'')',connection));
  perform public.block_person(b);
  perform pg_temp.require(public.list_interests()='[]'::jsonb and not flatly.can_read_photo(a,path),'block hides connections and photo');
  perform pg_temp.require(not exists(select from storage.objects where bucket_id='room-photos' and name=path),
    'block revokes the seeker download through Storage RLS');
  perform set_config('storage.operation','object.get_authenticated_info',true);
  perform pg_temp.require(not exists(select from storage.objects where bucket_id='room-photos' and name=path),
    'block revokes the seeker metadata lookup through Storage RLS');
  perform pg_temp.require_photo_operations_denied(path,'blocked seeker');
  perform pg_temp.denied(format('select public.send_message(%L,''after block'')',connection));

  perform set_config('request.jwt.claim.sub',b::text,true);
  perform pg_temp.denied(format('select public.read_messages(%L)',connection));
  perform set_config('storage.operation','storage.object.get_authenticated',true);
  perform pg_temp.require(exists(select from storage.objects where bucket_id='room-photos' and name=path),
    'block does not revoke the active owner download');
  perform pg_temp.denied(format('select public.reserve_room_photo(%L,%L)',b,b::text||'/00000000-0000-4000-8000-000000000000.jpg'));
  perform pg_temp.denied('select public.orphaned_room_photos()');
  perform pg_temp.require(public.can_read_room_photo(path),'proxy authorizes the active owner');
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform pg_temp.require(not public.can_read_room_photo(path),'proxy denies the blocked seeker at origin');
  perform set_config('request.jwt.claim.sub',c::text,true);
  perform pg_temp.require(not public.can_read_room_photo(path),'proxy denies an unrelated user');
  perform set_config('request.jwt.claim.sub',b::text,true);
  reset role;

  -- Rejected and accepted attempts share one durable daily budget.
  insert into flatly.contact_attempts(sender,accepted) select c,false from generate_series(1,30);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',c::text,true);
  perform public.save_profile(profile_c);
  begin
    perform public.act_on_candidate(room_id,'interest');
    raise exception 'Attempt limit did not reject';
  exception when raise_exception then
    if sqlerrm<>'Daily interest limit reached' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub',b::text,true);
  reset role;

  -- Reservations make the 24-object quota hold under concurrent uploads.
  set local role service_role;
  for i in 1..24 loop
    perform pg_temp.require(public.reserve_room_photo(c,c::text||'/'||gen_random_uuid()::text||'.jpg'),'reservation '||i||' fits');
  end loop;
  perform pg_temp.require(not public.reserve_room_photo(c,c::text||'/'||gen_random_uuid()::text||'.jpg'),
    'reservations cannot exceed the 24-object quota');
  reset role;
  select r.path into reserved from flatly.photo_reservations r where r.owner=c order by r.path limit 1;
  insert into storage.objects(bucket_id,name) values('room-photos',reserved);
  set local role service_role;
  perform pg_temp.require(not public.reserve_room_photo(c,c::text||'/'||gen_random_uuid()::text||'.jpg'),
    'a written reservation is not counted twice but still occupies its slot');
  perform public.release_room_photo(reserved);
  begin
    perform public.reserve_room_photo(c,b::text||'/'||gen_random_uuid()::text||'.jpg');
    raise exception 'Foreign reservation path accepted';
  exception when raise_exception then
    if sqlerrm<>'Invalid photo reservation' then raise; end if;
  end;
  reset role;
  delete from flatly.photo_reservations where owner=c;
  -- Supabase forbids direct deletes and the test must not rewrite existing
  -- Storage rows, so insert pre-aged objects: one orphan, one published.
  insert into storage.objects(bucket_id,name,created_at) values
    ('room-photos',b::text||'/old-orphan.jpg',now()-interval '2 days'),
    ('room-photos',b::text||'/old-published.jpg',now()-interval '2 days');
  update flatly.listings set value=jsonb_set(value,'{photos}',value->'photos'||to_jsonb(b::text||'/old-published.jpg'))
    where owner=b;
  set local role service_role;
  perform pg_temp.require(public.orphaned_room_photos() ? (b::text||'/old-orphan.jpg')
    and not (public.orphaned_room_photos() ? (b::text||'/old-published.jpg')),
    'orphan review lists unreferenced objects and keeps published photos');
  perform pg_temp.require(not (public.orphaned_room_photos() ? unlisted_path),'orphan review skips objects inside the grace period');
  perform pg_temp.require(not (public.orphaned_room_photos('30 days') ? (b::text||'/old-orphan.jpg')),
    'orphan review respects a longer grace period');
  reset role;
  -- Removal claims a path first, so a listing can no longer be saved with it.
  set local role service_role;
  perform pg_temp.require(public.claim_unused_photos(c)='[]'::jsonb,'claims are limited to one owner and the grace period');
  perform pg_temp.require(public.claim_unused_photos(b)=to_jsonb(array[b::text||'/old-orphan.jpg']),
    'only the unused old photo is claimed');
  perform pg_temp.require(public.claim_unused_photos()=to_jsonb(array[b::text||'/old-orphan.jpg']),
    'a failed removal is offered again');
  perform pg_temp.require(public.finish_photo_removals(array[b::text||'/old-orphan.jpg'])=0,
    'a claim is kept while the object still exists');
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',b::text,true);
  begin
    perform public.save_listing(public.my_listing()||jsonb_build_object('photos',array[b::text||'/old-orphan.jpg']));
    raise exception 'Saved a listing with a photo being removed';
  exception when raise_exception then
    if sqlerrm<>'Check your room details and photos' then raise; end if;
  end;
  perform pg_temp.denied('select public.claim_unused_photos()');
  reset role;
  insert into flatly.photo_removals(path) values(b::text||'/gone.jpg');
  perform pg_temp.require(public.finish_photo_removals(array[b::text||'/gone.jpg'])=1,'a completed removal is forgotten');
  -- A photo in an open report outlives its listing.
  update flatly.listings set value=jsonb_set(value,'{photos}','[]') where owner=b;
  update flatly.reports set evidence=jsonb_set(evidence,'{listing,photos}',to_jsonb(array[b::text||'/old-published.jpg'])) where reporter=a;
  perform pg_temp.require(not (public.orphaned_room_photos() ? (b::text||'/old-published.jpg')),'reported photo is kept');
  select id into report_id from flatly.reports where reporter=a;
  set local role service_role;
  result:=public.moderation_queue()->0;
  perform pg_temp.require(result->>'id'=report_id::text and result->>'target_status'='active'
    and result->'evidence'->>'name'='Host' and result->'evidence'->'listing'->>'title'='Room test'
    and jsonb_array_length(result->'evidence'->'messages')=15
    and result->'evidence'->'messages'->0->>'from'='reported','service role has the report queue with its evidence');
  perform public.review_report(report_id,'suspend','integration test');
  perform pg_temp.require(public.moderation_queue()='[]','review closes report');
  reset role;
  perform pg_temp.require(not flatly.active(b),'suspension effective');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform pg_temp.require(public.account_status()->>'status'='suspended'
    and public.account_status()->>'reason'='Misleading listing' and not (public.account_status()::text like '%'||a::text||'%'),
    'a suspended person learns the category, not the reporter');
  perform pg_temp.denied(format('select public.reinstate_account(%L,''self'')',b));
  perform pg_temp.denied(format('select public.moderation_history(%L)',b));
  reset role;
  set local role service_role;
  perform pg_temp.require(public.moderation_history(b)->0->>'decision'='suspend','history records the suspension');
  perform public.reinstate_account(b,'appeal upheld');
  perform pg_temp.require(public.moderation_history(b)->1->>'decision'='reinstate','history records the reinstatement');
  begin
    perform public.reinstate_account(b,'twice');
    raise exception 'Reinstated an account that is not suspended';
  exception when raise_exception then
    if sqlerrm<>'Account is not suspended' then raise; end if;
  end;
  reset role;
  perform pg_temp.require(flatly.active(b),'reinstatement restores access');
  insert into flatly.account_flags(id,status) values(b,'suspended');
  set local role authenticated;
  perform pg_temp.denied('select public.my_listing()');
  perform public.request_deletion();
  perform public.request_deletion();
  perform pg_temp.denied('select public.my_profile()');
  perform pg_temp.denied('select public.deletion_queue()');
  perform pg_temp.require(not flatly.can_read_photo(b,path),'deleted account cannot read former media');
  reset role;
  perform pg_temp.require(not exists(select from flatly.profiles where id=b),'profile deleted');
  perform pg_temp.require(not exists(select from flatly.messages where interest=connection),'messages deleted');
  set local role service_role;
  perform pg_temp.require(public.deletion_queue()=jsonb_build_array(b),'operator sees queued Auth cleanup');
  perform public.defer_deletion(b);
  perform pg_temp.require(public.deletion_queue()='[]','failed purge yields to other entries');
  reset role;

  -- Deleting a suspended account does not clear the way for a new one.
  insert into auth.users(id,email) values(d,' Flatly-B@example.invalid');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',d::text,true);
  perform pg_temp.require(public.account_status()->>'status'='suspended','suspension follows the email');
  perform pg_temp.denied(format('select public.save_profile(%L)',profile_b));
  reset role;
  set local role service_role;
  perform public.reinstate_account(d,'appeal upheld');
  begin
    perform public.reinstate_account(b,'not allowed');
    raise exception 'Reinstated a deleted account';
  exception when raise_exception then
    if sqlerrm<>'Account is not suspended' then raise; end if;
  end;
  reset role;
  perform pg_temp.require(not flatly.active(b) and not exists(select from flatly.account_flags where email_hash is not null),
    'reinstatement lifts the bar, keeps the deletion and forgets the email');
  set local role authenticated;
  perform public.save_profile(profile_b);

  -- A report against someone who then deletes their account can be closed.
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.submit_report(d,null,'Harassment','Before deletion');
  perform public.submit_report(d,null,'Other','Second report');
  perform pg_temp.require(public.account_status()->>'status'='active','reporter is unaffected');
  perform set_config('request.jwt.claim.sub',d::text,true);
  perform public.request_deletion();
  reset role;
  perform pg_temp.require((select email_hash is not null and barred_until is null from flatly.account_flags where id=d),
    'an open report keeps the email hash without barring it');
  set local role service_role;
  result:=public.moderation_queue();
  perform pg_temp.require(jsonb_array_length(result)=2 and result->0->>'target'=d::text
    and result->0->>'target_status'='deleted' and result->0->'evidence'->>'name'='Host','evidence survives deletion');
  perform public.review_report((result->0->>'id')::uuid,'dismiss','integration test');
  reset role;
  perform pg_temp.require((select email_hash is not null from flatly.account_flags where id=d),'hash waits for the last report');
  set local role service_role;
  perform public.review_report((result->1->>'id')::uuid,'suspend','integration test');
  perform pg_temp.require(public.moderation_queue()='[]','reports on a deleted account close');
  perform pg_temp.require(public.purge_moderation_records()='{"reports":0,"cases":0,"emails":0}'::jsonb,'nothing is due yet');
  reset role;
  perform pg_temp.require((select barred_until>now()+interval '364 days' from flatly.account_flags where id=d),'suspension applies after deletion');
  update flatly.account_flags set barred_until=now()-interval '1 second' where id=d;
  update flatly.reports set resolved_at=now()-interval '91 days' where target=d;
  set local role service_role;
  perform pg_temp.require(public.purge_moderation_records()='{"reports":2,"cases":0,"emails":1}'::jsonb,'retention limits apply');
  reset role;
  perform pg_temp.require(not exists(select from flatly.reports where target=d and (evidence is not null or notes<>''))
    and not exists(select from flatly.account_flags where email_hash is not null),'expired records are cleared');

  -- Case records go after their own period, unless a suspension still applies.
  update flatly.reports set resolved_at=now()-interval '366 days' where target=d;
  update flatly.moderation_actions set created_at=now()-interval '366 days';
  insert into flatly.account_flags(id,status) values(c,'suspended');
  insert into flatly.moderation_actions(target,decision,operator,created_at) values(c,'suspend','test',now()-interval '366 days');
  update flatly.retention set cases='2 years';
  set local role service_role;
  perform pg_temp.require(public.purge_moderation_records()->>'cases'='0','a longer period keeps the records');
  reset role;
  update flatly.retention set cases='1 year';
  set local role service_role;
  perform pg_temp.require(public.purge_moderation_records()->>'cases'='2','expired case records are deleted');
  reset role;
  perform pg_temp.require((select count(*)=1 and bool_and(target=c) from flatly.moderation_actions),
    'only the history of a current suspension remains');
  delete from flatly.account_flags where id=c;

  -- The unattended alert sees counts only, and only with its token.
  insert into flatly.alert_tokens(hash) values(encode(sha256(convert_to(repeat('t',40),'UTF8')),'hex'));
  set local role anon;
  perform pg_temp.require(public.moderation_backlog(repeat('t',40))->>'open_reports'='0','alert token reads the backlog');
  perform pg_temp.denied('select public.moderation_backlog(repeat(''x'',40))');
  perform pg_temp.denied('select public.moderation_backlog(null)');

  -- Policies: optional until published, then required by the server.
  perform pg_temp.require(public.current_policies() is null,'no policies are published');
  perform pg_temp.denied('select public.publish_policies(''1'',''https://x.invalid/t'',''https://x.invalid/p'',''https://x.invalid/r'',''help@x.invalid'')');
  reset role;
  set local role service_role;
  perform public.publish_policies('1','https://x.invalid/t','https://x.invalid/p','https://x.invalid/r','help@x.invalid');
  reset role;
  set local role anon;
  perform pg_temp.require(public.current_policies()->>'version'='1','links are readable before sign-in');
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform pg_temp.require(not (public.account_status()->>'accepted')::boolean,'acceptance is pending');
  foreach reserved in array array[format('public.save_profile(%L)',profile_a),'public.my_profile()','public.browse(''discover'')',
    'public.list_interests()',format('public.can_read_room_photo(%L)',path),format('public.block_person(%L)',c),
    format('public.submit_report(%L,null,''Other'','''')',c),format('public.act_on_candidate(%L,''save'')',room_id),
    format('public.send_message(%L,''x'')',connection)] loop
    begin
      execute 'select '||reserved;
      raise exception 'Continued without the current terms: %',reserved;
    exception when insufficient_privilege then
      if sqlerrm<>'Accept the current terms to continue' then raise; end if;
    end;
  end loop;
  begin
    perform public.accept_policies('0');
    raise exception 'Accepted an old version';
  exception when raise_exception then
    if sqlerrm not like 'The terms changed.%' then raise; end if;
  end;
  perform public.accept_policies('1');
  perform public.accept_policies('1');
  perform pg_temp.require((public.account_status()->>'accepted')::boolean,'acceptance is recorded once');
  perform public.save_profile(profile_a);
  reset role;
end $$;

-- Visits and the weekly report. Every account above counts as a test account.
do $$
declare
  s constant uuid:='11111111-0000-4000-a000-000000000011';
  h constant uuid:='22222222-0000-4000-a000-000000000012';
  x constant uuid:='33333333-0000-4000-a000-000000000013';
  today date:=(now() at time zone 'Asia/Kolkata')::date;
  request uuid; report flatly.weekly_reports;
begin
  delete from flatly.visits;
  insert into flatly.test_accounts select id from auth.users;
  insert into auth.users(id,email) values(s,'visit-s@example.invalid'),(h,'visit-h@example.invalid'),(x,'visit-x@example.invalid');

  set local role authenticated;
  perform pg_temp.denied('select * from flatly.visits');
  perform pg_temp.denied('select * from flatly.test_accounts');
  perform pg_temp.denied('select * from flatly.weekly_reports');
  perform pg_temp.denied('select public.save_weekly_report()');
  perform set_config('request.jwt.claim.sub',s::text,true);
  perform public.account_status();
  reset role;
  perform pg_temp.require(not exists(select from flatly.visits),'no visit is recorded before the policies are accepted');
  set local role authenticated;
  perform public.accept_policies('1');
  perform public.account_status();
  perform public.account_status();
  reset role;
  perform pg_temp.require((select count(*)=1 and bool_and(v.account=s and v.day=today) from flatly.visits v),'one visit a day is recorded');
  insert into flatly.policy_acceptances(account,version) values(h,'1'),(x,'1');
  insert into flatly.account_flags(id,status) values(x,'suspended');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',x::text,true);
  perform pg_temp.require(public.account_status()->>'status'='suspended','a suspended account still reads its status');
  reset role;
  perform pg_temp.require((select count(*)=1 from flatly.visits),'a suspended account is not counted');
  delete from flatly.account_flags where id=x;

  -- s came back a week after joining, h has not, and x joined too recently.
  delete from flatly.visits;
  insert into flatly.visits(account,day) values(s,today-10),(s,today-3),(s,today-2),(s,today),(h,today-8),(x,today-7),(x,today);
  insert into flatly.profiles(id,value) values(s,pg_temp.fixture('Seeker','seeker')),(h,pg_temp.fixture('Host','host')),
    (x,pg_temp.fixture('Unfinished','seeker')||'{"complete":false}');
  insert into flatly.listings(owner,value) values(h,jsonb_build_object('status','active','expires',current_date));
  insert into flatly.interests(sender,recipient,listing,status) select s,h,id,'accepted' from flatly.listings where owner=h returning id into request;
  insert into flatly.interests(sender,recipient,listing) select x,h,id from flatly.listings where owner=h;
  insert into flatly.messages(interest,sender,body) values(request,s,'Hi');

  set local role service_role;
  select w.* into report from public.save_weekly_report() w where w.day=today;
  reset role;
  perform pg_temp.require((report.signed_up,report.seekers_set_up,report.hosts_set_up)=(3,1,1),'people are counted without test accounts');
  perform pg_temp.require((report.rooms_listed,report.rooms_open,report.rooms_marked_filled)=(1,1,0),'rooms are counted');
  perform pg_temp.require((report.requests,report.connections,report.two_way_chats,report.messages)=(2,1,0,1),'a chat needs two writers');
  perform pg_temp.require((report.weekly_users,report.daily_users)=(2,0.4),'users cover seven full days, without today');
  perform pg_temp.require((report.could_return,report.returned)=(2,1),'returning needs a visit a week or more after the first');

  insert into flatly.messages(interest,sender,body) values(request,h,'Hello');
  update flatly.listings set value=value||jsonb_build_object('expires',current_date-1) where owner=h;
  insert into flatly.test_accounts values(x);
  insert into flatly.weekly_reports select today-7,r.signed_up,r.seekers_set_up,r.hosts_set_up,r.rooms_listed,r.rooms_open,
    r.rooms_marked_filled,r.requests,r.connections,r.two_way_chats,r.messages,r.weekly_users,r.daily_users,r.could_return,r.returned
    from flatly.weekly_reports r;
  set local role service_role;
  perform pg_temp.require((select array_agg(w.day)=array[today-7,today] from public.save_weekly_report() w),
    'saving again replaces today and returns earlier weeks');
  reset role;
  select * into report from flatly.weekly_reports w where w.day=today;
  perform pg_temp.require((report.signed_up,report.requests,report.two_way_chats,report.rooms_listed,report.rooms_open)=(2,1,1,1,0),
    'a test account, an expired room and a two-way chat are counted correctly');

  -- Removing the sign-in record removes the visits; the saved totals stay.
  delete from auth.users where id=s;
  perform pg_temp.require(not exists(select from flatly.visits v where v.account=s)
    and exists(select from flatly.weekly_reports w where w.day=today-7 and w.signed_up=3),'visits go with the account');
end $$;

select pass('Flatly access, matching, consent, chat, moderation and deletion');
select * from finish();
rollback;
