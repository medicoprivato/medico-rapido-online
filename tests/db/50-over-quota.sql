\set ON_ERROR_STOP 0
-- company with quota 5: the 6th consult of the month is accepted and flagged over_quota
insert into auth.users(id) values('00000000-0000-0000-0000-0000000000e1'),('00000000-0000-0000-0000-0000000000ad') on conflict do nothing;
insert into pharmacy.companies(id,name,plan,employee_limit,quota,active) values('00000000-0000-0000-0000-0000000000c5','Quota Srl','Piccola',20,5,true) on conflict do nothing;
insert into pharmacy.employees(user_id,company_id) values('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000c5') on conflict do nothing;
insert into pharmacy.admins(user_id) values('00000000-0000-0000-0000-0000000000ad') on conflict do nothing;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',false); set role authenticated;
select public.b2b_submit('{"consent":true,"firstName":"Anna","lastName":"Bianchi","birthDate":"1980-01-01","symptoms":"mal di gola","reason":"consulto"}'::jsonb) is not null from generate_series(1,6);
reset role;
select 'over_quota flags', string_agg(over_quota::text,',' order by submitted_at) from pharmacy.requests where company_id='00000000-0000-0000-0000-0000000000c5';
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000ad',false); set role authenticated;
select 'admin view', c from jsonb_array_elements(public.b2b_admin_snapshot()->'companies') c where c->>'name'='Quota Srl';
reset role;
