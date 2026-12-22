\set ON_ERROR_STOP 0
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false); set role authenticated;
select public.b2b_submit('{"consent":true,"firstName":"Mario","lastName":"Rossi","birthDate":"1970-01-01","symptoms":"cistite da ieri","reason":"ricetta"}'::jsonb) as rid \gset
select 'A link before', public.b2b_video_link(:'rid');
reset role;
update pharmacy.requests set notify_at=now()-interval '1 min' where id=:'rid';
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false); set role authenticated;
select 'D1 claim', public.b2b_claim(:'rid');
select 'D1 start', left(public.b2b_video_start(:'rid'),40);
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false); set role authenticated;
select 'D2 start', public.b2b_video_start(:'rid');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false); set role authenticated;
select 'A link after', left(public.b2b_video_link(:'rid'),40);
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false); set role authenticated;
select 'B link', public.b2b_video_link(:'rid');
reset role;
select set_config('request.jwt.claim.sub','',false); set role anon;
select 'anon', public.b2b_video_link(:'rid');
