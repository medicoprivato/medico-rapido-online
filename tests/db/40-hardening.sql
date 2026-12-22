\set ON_ERROR_STOP 0
-- consent missing / false / true
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false); set role authenticated;
select 'no consent', public.b2b_submit('{"firstName":"Mario","lastName":"Rossi","birthDate":"1970-01-01","symptoms":"tosse da ieri","reason":"consulto"}'::jsonb);
select 'consent false', public.b2b_submit('{"consent":false,"firstName":"Mario","lastName":"Rossi","birthDate":"1970-01-01","symptoms":"tosse da ieri","reason":"consulto"}'::jsonb);
select 'consent true', public.b2b_submit('{"consent":true,"firstName":"Mario","lastName":"Rossi","birthDate":"1970-01-01","symptoms":"tosse da ieri","reason":"consulto"}'::jsonb) is not null;
-- legacy gateway gone
select 'gateway', public.b2b_gateway('complete','{}'::jsonb);
reset role;
-- minimum 10 employees
insert into pharmacy.companies(name,plan,employee_limit,quota) values('Troppo piccola','Piccola',9,5);
insert into pharmacy.companies(name,plan,employee_limit,quota) values('Minima','Piccola',10,5) returning 'min10 ok';
-- company area masks small consult counts
insert into auth.users(id) values('00000000-0000-0000-0000-0000000000c1') on conflict do nothing;
insert into pharmacy.companies(id,name,plan,employee_limit,quota,active) values('00000000-0000-0000-0000-0000000000cc','Prova Srl','Piccola',20,5,true);
insert into pharmacy.company_users(user_id,company_id) values('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000cc');
insert into pharmacy.monthly_usage(company_id,month_start,used) values('00000000-0000-0000-0000-0000000000cc',date_trunc('month',now() at time zone 'Europe/Rome')::date,3);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false); set role authenticated;
select 'company counts 3', public.b2b_requests()->'counts';
reset role;
update pharmacy.monthly_usage set used=7 where company_id='00000000-0000-0000-0000-0000000000cc';
set role authenticated;
select 'company counts 7', public.b2b_requests()->'counts';
reset role;
