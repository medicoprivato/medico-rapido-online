begin;
-- 1. A request without an explicit consent=true must be refused (a missing field gave NULL and slipped through).
do $$ declare definition text; fixed text; begin
 select pg_get_functiondef('public.b2b_submit(jsonb)'::regprocedure) into definition;
 fixed:=replace(definition,'if payload->>''consent'' <> ''true'' then','if (payload->>''consent'') is distinct from ''true'' then');
 if fixed=definition and position('is distinct from ''true'' then raise exception ''Consent required''' in definition)=0 then
  raise exception 'b2b_submit consent check not found';
 end if;
 if fixed<>definition then execute fixed; end if;
end $$;

-- 2. The legacy gateway could close a request without a stored PDF. No client uses it: remove it.
drop function if exists public.b2b_gateway(text,jsonb);

-- 3. Contract minimum: 10 employees per company (existing test rows are left untouched).
alter table pharmacy.companies drop constraint if exists companies_min_10_employees;
alter table pharmacy.companies add constraint companies_min_10_employees check (employee_limit>=10) not valid;

-- 4. Company area: monthly consult counts from 1 to 4 are shown as "<5", so no employee can be singled out.
create or replace function public.b2b_mask_small(n bigint) returns jsonb language sql immutable set search_path='' as $f$
 select case when n between 1 and 4 then to_jsonb('<5'::text) else to_jsonb(n) end
$f$;
revoke all on function public.b2b_mask_small(bigint) from public,anon,authenticated;
do $$ declare definition text; fixed text; begin
 select pg_get_functiondef('public.b2b_requests()'::regprocedure) into definition;
 if position('public.b2b_mask_small(' in definition)>0 then return; end if;
 fixed:=replace(definition,'''used'',coalesce(','''used'',public.b2b_mask_small(coalesce(');
 fixed:=replace(fixed,',0),''quota'',c.quota)',',0)),''quota'',c.quota)');
 if fixed=definition or (length(fixed)-length(definition))<>length('public.b2b_mask_small()') then raise exception 'b2b_requests counts not found'; end if;
 execute fixed;
end $$;
commit;
