
begin;
create or replace function public.b2b_enroll(p_code text)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); company uuid; cap integer; present integer;
begin
 if actor is null or length(coalesce(p_code,''))<12 or length(p_code)>128 then raise exception 'Unauthorized' using errcode='42501'; end if;
 if exists(select 1 from pharmacy.employees where user_id=actor)
 or exists(select 1 from pharmacy.pharmacy_users where user_id=actor)
 or exists(select 1 from pharmacy.doctors where user_id=actor)
 or exists(select 1 from pharmacy.admins where user_id=actor)
 or exists(select 1 from pharmacy.company_users where user_id=actor) then raise exception 'Already registered'; end if;
 select c.id,c.employee_limit into company,cap from pharmacy.companies c
 where c.active and c.code_hash=encode(extensions.digest(p_code,'sha256'),'hex') for update;
 if company is null then raise exception 'Invalid company code' using errcode='42501'; end if;
 select count(*) into present from pharmacy.employees e where e.company_id=company;
 if present>=cap then raise exception 'Employee limit'; end if;
 insert into pharmacy.employees(user_id,company_id) values(actor,company);
 return true;
end $$;
create or replace function public.b2b_admin_manage(p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); new_id uuid; target_id uuid; target_email text; code_hash text; kind text;
begin
 if actor is null or not exists(select 1 from pharmacy.admins where user_id=actor) then raise exception 'Unauthorized' using errcode='42501'; end if;
 if p_action='create_pharmacy' then
  if length(coalesce(p_data->>'name',''))<2 or (p_data->>'plan') not in ('Base','Standard','Plus','Premium','Catena')
     or coalesce((p_data->>'quota')::integer,0)<1 then raise exception 'Invalid pharmacy'; end if;
  insert into pharmacy.pharmacies(name,city,province,plan,quota,vat_number,address,active)
  values(p_data->>'name',coalesce(p_data->>'city',''),coalesce(p_data->>'province',''),
         p_data->>'plan',(p_data->>'quota')::integer,p_data->>'vat_number',p_data->>'address',false)
  returning id into new_id;
 elsif p_action='create_company' then
  if length(coalesce(p_data->>'name',''))<2 or (p_data->>'plan') not in ('Piccola','Media','Grande','Personalizzato')
    or coalesce((p_data->>'quota')::integer,0)<1 or coalesce((p_data->>'employee_limit')::integer,0)<1 or length(coalesce(p_data->>'code',''))<12 then raise exception 'Invalid company'; end if;
  code_hash:=encode(extensions.digest(p_data->>'code','sha256'),'hex');
  insert into pharmacy.companies(name,plan,employee_limit,quota,code_hash,active)
  values(p_data->>'name',p_data->>'plan',(p_data->>'employee_limit')::integer,(p_data->>'quota')::integer,code_hash,false)
  returning id into new_id;
 elsif p_action='assign_user' then
  target_email:=lower(trim(p_data->>'email'));
  select id into target_id from auth.users where lower(email)=target_email;
  if target_id is null then raise exception 'User must first accept invitation'; end if;
  new_id:=(p_data->>'organization_id')::uuid;
  kind:=p_data->>'role';
  if kind='farmacia' then insert into pharmacy.pharmacy_users(user_id,pharmacy_id) values(target_id,new_id);
  elsif kind='azienda' then insert into pharmacy.company_users(user_id,company_id) values(target_id,new_id);
  elsif kind='medico' then insert into pharmacy.doctors(user_id,name,medical_order,registration,active) values(target_id,p_data->>'name',p_data->>'medical_order',p_data->>'registration',false);
  else raise exception 'Invalid role'; end if;
 elsif p_action='set_active' then
  kind:=p_data->>'role';new_id:=(p_data->>'id')::uuid;
  if kind='farmacia' then update pharmacy.pharmacies set active=(p_data->>'active')::boolean where id=new_id;
  elsif kind='azienda' then update pharmacy.companies set active=(p_data->>'active')::boolean where id=new_id;
  elsif kind='medico' then update pharmacy.doctors set active=(p_data->>'active')::boolean where user_id=new_id;
  else raise exception 'Invalid role'; end if;
 else raise exception 'Unknown action'; end if;
 return jsonb_build_object('ok',true,'id',new_id);
end $$;
-- Keep actual medical data inaccessible to company owners and administrators.
create or replace function public.b2b_outbox_batch()
returns table(id bigint,recipient uuid,kind text,priority boolean,due_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Unauthorized' using errcode='42501'; end if;
 return query select o.id,o.recipient,o.kind,r.priority,r.due_at
 from pharmacy.notification_outbox o join pharmacy.requests r on r.id=o.request_id
 where o.sent_at is null and o.channel='email' and r.notify_at<=now()
 order by o.id limit 30;
end $$;
create or replace function public.b2b_outbox_sent(p_id bigint)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Unauthorized' using errcode='42501'; end if;
 update pharmacy.notification_outbox set sent_at=now() where id=p_id and sent_at is null;
 return found;
end $$;
create or replace function public.b2b_outbox_fill()
returns integer language plpgsql security definer set search_path='' as $$
declare inserted_count integer:=0; affected integer;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Unauthorized' using errcode='42501'; end if;
 insert into pharmacy.notification_outbox(request_id,recipient,kind,channel)
 select r.id,r.assigned_to,'doctor-reminder','email' from pharmacy.requests r
 where r.status='assigned' and r.assigned_to is not null and now()>=r.notify_at+((r.due_at-r.notify_at)/2)
 on conflict do nothing;
 get diagnostics affected=row_count;inserted_count:=inserted_count+affected;
 insert into pharmacy.notification_outbox(request_id,recipient,kind,channel)
 select r.id,a.user_id,'admin-late','email' from pharmacy.requests r cross join pharmacy.admins a
 where r.status in ('submitted','assigned') and
 ((r.priority and r.assigned_to is null and now()>=r.notify_at+interval '15 minutes')
 or (now()>=r.due_at-interval '30 minutes'))
 on conflict do nothing;
 get diagnostics affected=row_count;inserted_count:=inserted_count+affected;
 return inserted_count;
end $$;
create or replace function pharmacy.b2b_queue_message()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  insert into pharmacy.notification_outbox(request_id,recipient,kind,channel)
  select new.id,d.user_id,'new','email' from pharmacy.doctors d where d.active
  on conflict do nothing;
 elsif new.status='completed' and old.status is distinct from 'completed' then
  insert into pharmacy.notification_outbox(request_id,recipient,kind,channel)
  select new.id,u.user_id,'ready','email' from pharmacy.pharmacy_users u where u.pharmacy_id=new.pharmacy_id
  on conflict do nothing;
  insert into pharmacy.notification_outbox(request_id,recipient,kind,channel)
  select new.id,new.created_by,'ready','email' where new.company_id is not null
  on conflict do nothing;
 end if;
 return new;
end $$;
drop trigger if exists b2b_request_notice on pharmacy.requests;
create trigger b2b_request_notice after insert or update of status on pharmacy.requests
for each row execute function pharmacy.b2b_queue_message();
revoke all on function public.b2b_enroll(text),public.b2b_admin_manage(text,jsonb),public.b2b_outbox_batch(),public.b2b_outbox_sent(bigint),public.b2b_outbox_fill() from public,anon,authenticated;
grant execute on function public.b2b_enroll(text),public.b2b_admin_manage(text,jsonb) to authenticated;
grant execute on function public.b2b_outbox_batch(),public.b2b_outbox_sent(bigint),public.b2b_outbox_fill() to service_role;
-- Do not assign administrative access to anyone except an already-authenticated owner account.
insert into pharmacy.admins(user_id)
select id from auth.users where lower(email)='ferriam78@gmail.com'
on conflict do nothing;
commit;
