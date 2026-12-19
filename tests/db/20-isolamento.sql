\set ON_ERROR_STOP 0
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub',u,false), set_config('role','authenticated',false) $$;
-- A submits
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false); set role authenticated;
select public.b2b_submit('{"consent":true,"firstName":"Mario","lastName":"Rossi","birthDate":"1970-01-01","symptoms":"tosse da 3 giorni","reason":"parere"}'::jsonb) as rid \gset
select 'A list', jsonb_array_length(public.b2b_requests()->'requests');
select 'A detail', public.b2b_detail(:'rid')->>'status';
-- emergency
select 'A emergency', public.b2b_submit('{"consent":true,"firstName":"M","lastName":"R","birthDate":"1970-01-01","symptoms":"non respira bene","reason":"aiuto"}'::jsonb);
reset role;
-- B tries
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false); set role authenticated;
select 'B list', public.b2b_requests();
select 'B detail', public.b2b_detail(:'rid');
select 'B direct table', count(*) from pharmacy.requests;
reset role;
-- anon
select set_config('request.jwt.claim.sub','',false); set role anon;
select 'anon list', public.b2b_requests();
reset role;
-- doctors claim race
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false); set role authenticated;
select 'D1 detail before claim', public.b2b_detail(:'rid');
select 'D1 claim', public.b2b_claim(:'rid');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false); set role authenticated;
select 'D2 claim', public.b2b_claim(:'rid');
select 'D2 detail', public.b2b_detail(:'rid');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false); set role authenticated;
select 'D1 detail', public.b2b_detail(:'rid')->>'status';
reset role;
select 'events', count(*) from pharmacy.request_events;
select 'outbox', string_agg(coalesce(to_jsonb(o)::text,''),' | ') from pharmacy.notification_outbox o;
