begin;
-- Company area: the number of enrolled employees from 1 to 4 is also shown as "<5".
do $$ declare definition text; fixed text; begin
 select pg_get_functiondef('public.b2b_requests()'::regprocedure) into definition;
 if position('''registered'',public.b2b_mask_small(' in definition)>0 then return; end if;
 fixed:=replace(definition,'''registered'',(select count(*) from pharmacy.employees e where e.company_id=c.id)','''registered'',public.b2b_mask_small((select count(*) from pharmacy.employees e where e.company_id=c.id))');
 if fixed=definition then raise exception 'registered count not found'; end if;
 execute fixed;
end $$;
commit;
