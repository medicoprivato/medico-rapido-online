begin;
-- Company contracts: consults over the monthly quota are still carried out and billed the next month.
-- Pharmacies keep the hard monthly limit.
alter table pharmacy.requests add column if not exists over_quota boolean not null default false;

do $$ declare definition text; fixed text; begin
 select pg_get_functiondef('pharmacy.submit_request(jsonb,text,boolean)'::regprocedure) into definition;
 if position('over_quota' in definition)>0 then return; end if;
 fixed:=replace(definition,' and used<lim returning used into used_count;',' and (used<lim or co is not null) returning used into used_count;');
 fixed:=replace(fixed,'insert into pharmacy.request_events(request_id,actor,event) values(rid,actor,''submitted'');','update pharmacy.requests set over_quota=(used_count>lim) where id=rid;
 insert into pharmacy.request_events(request_id,actor,event) values(rid,actor,''submitted'');');
 if (length(fixed)-length(definition))<>length(' (or co is not null)')+length('update pharmacy.requests set over_quota=(used_count>lim) where id=rid;
 ') then raise exception 'submit_request not patched as expected'; end if;
 execute fixed;
end $$;

-- Admin overview: per company, covered employees, consults this month and consults over quota (counts only).
do $$ declare definition text; fixed text; begin
 select pg_get_functiondef('public.b2b_admin_snapshot()'::regprocedure) into definition;
 if position('month_over_quota' in definition)>0 then return; end if;
 fixed:=replace(definition,'''quota'',quota)),''[]''::jsonb) from pharmacy.companies)',
  '''quota'',quota,''employees'',employee_limit,''month_used'',coalesce((select mu.used from pharmacy.monthly_usage mu where mu.company_id=companies.id and mu.month_start=date_trunc(''month'',now() at time zone ''Europe/Rome'')::date),0),''month_over_quota'',(select count(*) from pharmacy.requests r where r.company_id=companies.id and r.over_quota and (r.submitted_at at time zone ''Europe/Rome'')>=date_trunc(''month'',now() at time zone ''Europe/Rome'')))),''[]''::jsonb) from pharmacy.companies)');
 if fixed=definition then raise exception 'admin snapshot not patched'; end if;
 execute fixed;
end $$;
commit;
