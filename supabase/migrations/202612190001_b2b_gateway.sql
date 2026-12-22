begin;
-- Only explicitly authenticated users may call this gateway.
-- The private pharmacy schema remains unreachable via the REST Data API.
create or replace function public.b2b_gateway(p_action text, p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
 a uuid := auth.uid();
 rid uuid; org uuid; actor_role text; q jsonb; cnt integer; target uuid;
 request_record pharmacy.requests%rowtype;
 filekey text;
begin
 if a is null or (select auth.role()) <> 'authenticated' then raise exception 'Unauthorized' using errcode='42501'; end if;
 if p_action = 'identity' then
   if exists(select 1 from pharmacy.admins where user_id=a) then return jsonb_build_object('role','admin'); end if;
   if exists(select 1 from pharmacy.doctors where user_id=a and active) then return jsonb_build_object('role','medico'); end if;
   select p.id into org from pharmacy.pharmacy_users u join pharmacy.pharmacies p on p.id=u.pharmacy_id where u.user_id=a and p.active;
   if org is not null then return jsonb_build_object('role','farmacia','organization_id',org); end if;
   select c.id into org from pharmacy.employees e join pharmacy.companies c on c.id=e.company_id where e.user_id=a and c.active;
   if org is not null then return jsonb_build_object('role','dipendente','organization_id',org); end if;
   select c.id into org from pharmacy.company_users u join pharmacy.companies c on c.id=u.company_id where u.user_id=a and c.active;
   if org is not null then return jsonb_build_object('role','azienda','organization_id',org); end if;
   return jsonb_build_object('role','none');
 elsif p_action='submit' then
   if jsonb_typeof(p_data->'clinical') is distinct from 'object' then raise exception 'Invalid clinical payload'; end if;
   if (p_data->>'consent') is distinct from 'true' then raise exception 'Consent required'; end if;
   if length(p_data->'clinical'->>'firstName')<1 or length(p_data->'clinical'->>'lastName')<1 or length(p_data->'clinical'->>'symptoms')<1 or length(p_data->'clinical'->>'reason')<1 or length(p_data->'clinical'->>'birthDate')<1 then raise exception 'Incomplete request'; end if;
   rid:=pharmacy.submit_request(p_data->'clinical','2026-12',true);
   return jsonb_build_object('id',rid,'status','submitted');
 elsif p_action='list' then
   if exists(select 1 from pharmacy.doctors where user_id=a and active) then
     select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'status',r.status,'priority',r.priority,'submittedAt',r.submitted_at,'dueAt',r.due_at,'assignedTo',r.assigned_to) order by r.priority desc,r.due_at),'[]'::jsonb) into q
     from pharmacy.requests r where ((r.status='submitted' and r.notify_at<=now()) or (r.assigned_to=a and r.status='assigned'));
   elsif exists(select 1 from pharmacy.pharmacy_users u join pharmacy.pharmacies p on p.id=u.pharmacy_id where u.user_id=a and p.active) then
     select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'status',r.status,'priority',r.priority,'submittedAt',r.submitted_at,'dueAt',r.due_at) order by r.submitted_at desc),'[]'::jsonb) into q
     from pharmacy.requests r join pharmacy.pharmacy_users u on u.pharmacy_id=r.pharmacy_id join pharmacy.pharmacies p on p.id=u.pharmacy_id where u.user_id=a and p.active;
   elsif exists(select 1 from pharmacy.employees e join pharmacy.companies c on c.id=e.company_id where e.user_id=a and c.active) then
     select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'status',r.status,'priority',r.priority,'submittedAt',r.submitted_at,'dueAt',r.due_at) order by r.submitted_at desc),'[]'::jsonb) into q
     from pharmacy.requests r join pharmacy.employees e on e.company_id=r.company_id join pharmacy.companies c on c.id=e.company_id where r.created_by=a and e.user_id=a and c.active;
   else q:='[]'::jsonb; end if;
   return q;
 elsif p_action='claim' then
   rid:=(p_data->>'id')::uuid;
   return jsonb_build_object('claimed',pharmacy.claim_request(rid));
 elsif p_action='detail' then
   rid:=(p_data->>'id')::uuid;
   select r.* into request_record from pharmacy.requests r where r.id=rid;
   if not found then raise exception 'Not found' using errcode='42501'; end if;
   if not (
     (request_record.assigned_to=a and exists(select 1 from pharmacy.doctors d where d.user_id=a and d.active))
     or exists(select 1 from pharmacy.pharmacy_users u join pharmacy.pharmacies p on p.id=u.pharmacy_id where u.user_id=a and u.pharmacy_id=request_record.pharmacy_id and p.active)
     or (request_record.created_by=a and exists(select 1 from pharmacy.employees e join pharmacy.companies c on c.id=e.company_id where e.user_id=a and e.company_id=request_record.company_id and c.active))
   ) then raise exception 'Unauthorized' using errcode='42501'; end if;
   insert into pharmacy.request_events(request_id,actor,event) values(rid,a,'read');
   return jsonb_build_object('id',rid,'status',request_record.status,'clinical',request_record.clinical,'submittedAt',request_record.submitted_at,'dueAt',request_record.due_at,'assignedTo',request_record.assigned_to,'pdfKey',(select pdf_key from pharmacy.responses where request_id=rid));
 elsif p_action='complete' then
   rid:=(p_data->>'id')::uuid;
   filekey:=p_data->>'pdfKey';
   if filekey is null or filekey<>rid::text||'.pdf' then raise exception 'Invalid document'; end if;
   select r.* into request_record from pharmacy.requests r where r.id=rid for update;
   if not found or request_record.assigned_to is distinct from a or request_record.status<>'assigned' or not exists(select 1 from pharmacy.doctors where user_id=a and active) then raise exception 'Unauthorized' using errcode='42501'; end if;
   insert into pharmacy.responses(request_id,doctor_id,pdf_key) values(rid,a,filekey);
   update pharmacy.requests set status='completed',completed_at=now() where id=rid;
   insert into pharmacy.request_events(request_id,actor,event) values(rid,a,'completed');
   return jsonb_build_object('id',rid,'status','completed');
 elsif p_action='stats' then
   select c.id into org from pharmacy.company_users u join pharmacy.companies c on c.id=u.company_id where u.user_id=a and c.active;
   if org is null then raise exception 'Unauthorized' using errcode='42501'; end if;
   select jsonb_build_object('registered',(select count(*) from pharmacy.employees where company_id=org),'used',coalesce((select sum(used) from pharmacy.monthly_usage where company_id=org and month_start=date_trunc('month',now() at time zone 'Europe/Rome')::date),0),'quota',(select quota from pharmacy.companies where id=org)) into q;
   return q;
 elsif p_action='admin-stats' then
   if not exists(select 1 from pharmacy.admins where user_id=a) then raise exception 'Unauthorized' using errcode='42501'; end if;
   return jsonb_build_object('pharmacies',(select count(*) from pharmacy.pharmacies),'companies',(select count(*) from pharmacy.companies),'requests',(select count(*) from pharmacy.requests),'completed',(select count(*) from pharmacy.requests where status='completed'));
 end if;
 raise exception 'Unknown action' using errcode='22023';
end $$;
revoke all on function public.b2b_gateway(text,jsonb) from public,anon;
grant execute on function public.b2b_gateway(text,jsonb) to authenticated;
commit;