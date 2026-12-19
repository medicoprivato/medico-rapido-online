begin;
create table if not exists pharmacy.service_control (id boolean primary key default true check(id), enabled boolean not null default false);
insert into pharmacy.service_control(id,enabled) values(true,false) on conflict do nothing;
alter table pharmacy.service_control enable row level security;
alter table pharmacy.service_control force row level security;
revoke all on pharmacy.service_control from public,anon,authenticated;
create or replace function pharmacy.require_enabled() returns void language plpgsql security definer set search_path='' as $$
begin if not exists(select 1 from pharmacy.service_control where id and enabled) then raise exception 'Service disabled' using errcode='42501'; end if; end $$;
revoke all on function pharmacy.require_enabled() from public,anon,authenticated;
do $$
declare f record; definition text;
begin
 for f in select oid,proname from pg_proc where pronamespace='public'::regnamespace and proname in ('b2b_submit','b2b_claim','b2b_complete','b2b_enroll','b2b_admin_manage') loop
 definition:=pg_get_functiondef(f.oid);
 if position('perform pharmacy.require_enabled();' in definition)=0 then
 definition:=regexp_replace(definition,'\mbegin\M','begin perform pharmacy.require_enabled();','i');
 execute definition;
 end if;
 end loop;
end $$;
grant execute on function public.b2b_submit(jsonb),public.b2b_claim(uuid),public.b2b_enroll(text),public.b2b_admin_manage(text,jsonb) to authenticated;
-- Completion remains locked until PDF integrity is enforced server-side.
commit;