begin;
insert into pharmacy.plans(code,monthly_cents,quota,extra_cents) values ('premium',59900,30,1800) on conflict(code) do nothing;
alter table pharmacy.periods add column if not exists plan_code text references pharmacy.plans(code);
create or replace function pharmacy.deadline(p_received timestamptz,p_plan text) returns timestamptz language sql stable strict set search_path='' as $$
select case when p_plan <> 'premium' then p_received+interval '24 hours'
when (p_received at time zone 'Europe/Rome')::time < time '09:00' then (((p_received at time zone 'Europe/Rome')::date + time '10:00') at time zone 'Europe/Rome')
when (p_received at time zone 'Europe/Rome')::time >= time '20:00' then ((((p_received at time zone 'Europe/Rome')::date+1)+time '10:00') at time zone 'Europe/Rome')
else p_received+interval '1 hour' end;
$$;
revoke all on function pharmacy.deadline(timestamptz,text) from public,anon,authenticated;
-- Persist the purchased plan per billing period before enabling priority.
-- No production access or grants are enabled by this migration.
commit;
