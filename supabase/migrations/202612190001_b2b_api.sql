
begin;
-- Browser tokens are validated by PostgREST, never by a user-supplied identifier.
-- Private pharmacy tables have forced RLS and no direct grants.
create or replace function public.b2b_identity()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result jsonb;
begin
 if actor is null then raise exception 'Unauthorized' using errcode='42501'; end if;
 select jsonb_build_object('role','admin','active',true) into result from pharmacy.admins where user_id=actor;
 if result is not null then return result; end if;
 select jsonb_build_object('role','medico','active',d.active,'name',d.name) into result from pharmacy.doctors d where d.user_id=actor;
 if result is not null then return result; end if;
 select jsonb_build_object('role','farmacia','active',p.active,'name',p.name,'plan',p.plan,'quota',p.quota) into result from pharmacy.pharmacy_users u join pharmacy.pharmacies p on p.id=u.pharmacy_id where u.user_id=actor;
 if result is not null then return result; end if;
 select jsonb_build_object('role','azienda','active',c.active,'name',c.name,'plan',c.plan) into result from pharmacy.company_users u join pharmacy.companies c on c.id=u.company_id where u.user_id=actor;
 if result is not null then return result; end if;
 select jsonb_build_object('role','dipendente','active',c.active,'name',c.name,'plan',c.plan) into result from pharmacy.employees e join pharmacy.companies c on c.id=e.company_id where e.user_id=actor;
 return coalesce(result,'{"role":"none","active":false}'::jsonb);
end $$;
create or replace function public.b2b_requests()
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result jsonb; role text;
begin
 if actor is null then raise exception 'Unauthorized' using errcode='42501'; end if;
 role:=public.b2b_identity()->>'role';
 if role='azienda' then
  select jsonb_build_object('registered',(select count(*) from pharmacy.employees e where e.company_id=c.id),'used',coalesce((select sum(m.used) from pharmacy.monthly_usage m where m.company_id=c.id and m.month_start=date_trunc('month',now() at time zone 'Europe/Rome')::date),0),'quota',c.quota)
  into result from pharmacy.companies c join pharmacy.company_users u on u.company_id=c.id where u.user_id=actor and c.active;
  return jsonb_build_object('counts',coalesce(result,'{}'::jsonb),'requests','[]'::jsonb);
 end if;
 select coalesce(jsonb_agg(to_jsonb(t) order by t.due_at),'[]'::jsonb) into result from (
  select r.id,r.status,r.priority,r.submitted_at,r.due_at,r.notify_at,
  (r.status='completed') as has_pdf
  from pharmacy.requests r
  where (role='admin')
    or (role='medico' and exists (select 1 from pharmacy.doctors d where d.user_id=actor and d.active)
      and ((r.status='submitted' and r.notify_at<=now()) or (r.assigned_to=actor and r.status='assigned')))
    or (role='farmacia' and exists(select 1 from pharmacy.pharmacy_users u join pharmacy.pharmacies p on p.id=u.pharmacy_id where u.user_id=actor and p.active and u.pharmacy_id=r.pharmacy_id))
    or (role='dipendente' and r.created_by=actor and exists(select 1 from pharmacy.employees e join pharmacy.companies c on c.id=e.company_id where e.user_id=actor and e.company_id=r.company_id and c.active))
  order by r.due_at limit 100
 ) t;
 return jsonb_build_object('requests',result);
end $$;
create or replace function public.b2b_submit(payload jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); first_name text; last_name text; dob text; symptoms text; reason text; clinical jsonb; rid uuid;
begin
 if actor is null then raise exception 'Unauthorized' using errcode='42501'; end if;
 if (public.b2b_identity()->>'active') is distinct from 'true' or (public.b2b_identity()->>'role') not in ('farmacia','dipendente') then raise exception 'Unauthorized' using errcode='42501'; end if;
 if payload->>'consent' <> 'true' then raise exception 'Consent required'; end if;
 first_name:=trim(coalesce(payload->>'firstName',''));last_name:=trim(coalesce(payload->>'lastName',''));
 dob:=payload->>'birthDate';symptoms:=trim(coalesce(payload->>'symptoms',''));reason:=trim(coalesce(payload->>'reason',''));
 if length(first_name)<1 or length(last_name)<1 or dob is null or dob !~ '^\d{4}-\d{2}-\d{2}$' or length(symptoms)<2 or length(reason)<2 then raise exception 'Incomplete'; end if;
 if length(payload::text)>18000 then raise exception 'Too long'; end if;
 if payload::text ~* 'dolore (al petto|toracico)|non respira|fiato corto grave|svenut[oa]|perdita di coscienza|convulsioni|paralisi|bocca storta|parla male|sangue abbondante|vomita sangue|reazione allergica grave|gonfiore della gola|idee di suicidio|pensieri di farsi del male|emorragia|difficoltà a respirare|respira male|labbra blu|dolore al braccio sinistro|mal di testa improvviso e fortissimo|confusione improvvisa|febbre alta nel neonato|sangue nelle feci abbondante|trauma cranico|overdose|avvelenamento|ingestione accidentale' then raise exception 'Emergency'; end if;
 clinical:=payload - 'consent' - 'files';
 rid:=pharmacy.submit_request(clinical,'2026-12',true);
 return rid;
end $$;
create or replace function public.b2b_claim(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); claimed uuid;
begin
 if actor is null or not exists(select 1 from pharmacy.doctors d where d.user_id=actor and d.active) then raise exception 'Unauthorized' using errcode='42501'; end if;
 update pharmacy.requests set assigned_to=actor,assigned_at=now(),status='assigned'
 where id=p_id and status='submitted' and assigned_to is null and notify_at<=now()
 returning id into claimed;
 if claimed is null then return false; end if;
 insert into pharmacy.request_events(request_id,actor,event) values(claimed,actor,'assigned');
 return true;
end $$;
create or replace function public.b2b_detail(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); r pharmacy.requests%rowtype; allowed boolean:=false; role text;
begin
 if actor is null then raise exception 'Unauthorized' using errcode='42501'; end if;
 select * into r from pharmacy.requests where id=p_id;
 if not found then raise exception 'Not found' using errcode='42501'; end if;
 role:=public.b2b_identity()->>'role';
 if role='medico' then allowed:=r.assigned_to=actor and exists(select 1 from pharmacy.doctors where user_id=actor and active);
 elsif role='farmacia' then allowed:=exists(select 1 from pharmacy.pharmacy_users u join pharmacy.pharmacies p on p.id=u.pharmacy_id where u.user_id=actor and u.pharmacy_id=r.pharmacy_id and p.active);
 elsif role='dipendente' then allowed:=r.created_by=actor and exists(select 1 from pharmacy.employees e join pharmacy.companies c on c.id=e.company_id where e.user_id=actor and e.company_id=r.company_id and c.active);
 end if;
 if not coalesce(allowed,false) then raise exception 'Unauthorized' using errcode='42501'; end if;
 insert into pharmacy.request_events(request_id,actor,event) values(p_id,actor,'read');
 return jsonb_build_object('id',r.id,'status',r.status,'clinical',r.clinical,'submittedAt',r.submitted_at,'dueAt',r.due_at,'assignedTo',r.assigned_to,'priority',r.priority);
end $$;
create or replace function public.b2b_complete(p_id uuid,p_pdf_key text)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); affected uuid;
begin
 if actor is null or p_pdf_key is null or p_pdf_key !~ '^responses/[0-9a-f-]{36}\.pdf$' then raise exception 'Unauthorized' using errcode='42501'; end if;
 if not exists(select 1 from pharmacy.doctors d where d.user_id=actor and d.active) then raise exception 'Unauthorized' using errcode='42501'; end if;
 update pharmacy.requests set status='completed',completed_at=now()
 where id=p_id and status='assigned' and assigned_to=actor returning id into affected;
 if affected is null then return false; end if;
 insert into pharmacy.responses(request_id,doctor_id,pdf_key) values(affected,actor,p_pdf_key);
 insert into pharmacy.request_events(request_id,actor,event) values(affected,actor,'completed');
 return true;
end $$;
create or replace function public.b2b_pdf_key(p_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); key text;
begin
 if actor is null then raise exception 'Unauthorized' using errcode='42501'; end if;
 select s.pdf_key into key from pharmacy.responses s join pharmacy.requests r on r.id=s.request_id
 where r.id=p_id and (
   (r.assigned_to=actor and exists(select 1 from pharmacy.doctors d where d.user_id=actor and d.active))
   or exists(select 1 from pharmacy.pharmacy_users u join pharmacy.pharmacies p on p.id=u.pharmacy_id where u.user_id=actor and u.pharmacy_id=r.pharmacy_id and p.active)
   or (r.created_by=actor and exists(select 1 from pharmacy.employees e join pharmacy.companies c on c.id=e.company_id where e.user_id=actor and e.company_id=r.company_id and c.active))
 );
 if key is null then raise exception 'Unauthorized' using errcode='42501'; end if;
 insert into pharmacy.request_events(request_id,actor,event) values(p_id,actor,'pdf_access');
 return key;
end $$;
-- Explicit grants, with mandatory role checks inside every definer.
revoke all on function public.b2b_identity(),public.b2b_requests(),public.b2b_submit(jsonb),public.b2b_claim(uuid),public.b2b_detail(uuid),public.b2b_complete(uuid,text),public.b2b_pdf_key(uuid) from public,anon;
grant execute on function public.b2b_identity(),public.b2b_requests(),public.b2b_submit(jsonb),public.b2b_claim(uuid),public.b2b_detail(uuid),public.b2b_complete(uuid,text),public.b2b_pdf_key(uuid) to authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('b2b-private','b2b-private',false,10485760,array['application/pdf','image/png','image/jpeg'])
 on conflict (id) do update set public=false,file_size_limit=10485760,allowed_mime_types=excluded.allowed_mime_types;
commit;
