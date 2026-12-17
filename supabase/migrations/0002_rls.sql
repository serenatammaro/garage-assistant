-- Row Level Security: tenant isolation enforced by the database.
-- The server runs every tenant request inside a transaction that does
--   select set_config('app.tenant_id', <tenant uuid>, true); set local role garage_app;
-- garage_app has no BYPASSRLS, so a missing or wrong tenant id returns no rows.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'garage_app') then
    create role garage_app nologin;
  end if;
end $$;

create or replace function app_current_tenant() returns uuid
language sql stable as $$
  select nullif(current_setting('app.tenant_id', true), '')::uuid
$$;

grant usage on schema public to garage_app;
grant execute on function app_current_tenant() to garage_app;

alter table tenants enable row level security;
create policy tenant_self on tenants for all to garage_app
  using (id = app_current_tenant()) with check (id = app_current_tenant());
grant select, update on tenants to garage_app;

alter table employees enable row level security;
create policy tenant_isolation on employees for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on employees to garage_app;

alter table opening_hours enable row level security;
create policy tenant_isolation on opening_hours for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on opening_hours to garage_app;

alter table closures enable row level security;
create policy tenant_isolation on closures for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on closures to garage_app;

alter table blocked_periods enable row level security;
create policy tenant_isolation on blocked_periods for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on blocked_periods to garage_app;

alter table resources enable row level security;
create policy tenant_isolation on resources for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on resources to garage_app;

alter table services enable row level security;
create policy tenant_isolation on services for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on services to garage_app;

alter table customers enable row level security;
create policy tenant_isolation on customers for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on customers to garage_app;

alter table vehicles enable row level security;
create policy tenant_isolation on vehicles for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on vehicles to garage_app;

alter table appointments enable row level security;
create policy tenant_isolation on appointments for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on appointments to garage_app;

alter table interactions enable row level security;
create policy tenant_isolation on interactions for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on interactions to garage_app;

alter table interaction_messages enable row level security;
create policy tenant_isolation on interaction_messages for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on interaction_messages to garage_app;

alter table interaction_events enable row level security;
create policy tenant_isolation on interaction_events for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on interaction_events to garage_app;

alter table callbacks enable row level security;
create policy tenant_isolation on callbacks for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on callbacks to garage_app;

alter table urgent_requests enable row level security;
create policy tenant_isolation on urgent_requests for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on urgent_requests to garage_app;

alter table notifications enable row level security;
create policy tenant_isolation on notifications for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on notifications to garage_app;

alter table outbound_messages enable row level security;
create policy tenant_isolation on outbound_messages for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on outbound_messages to garage_app;

alter table integration_configs enable row level security;
create policy tenant_isolation on integration_configs for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on integration_configs to garage_app;

alter table calendar_sandbox_events enable row level security;
create policy tenant_isolation on calendar_sandbox_events for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on calendar_sandbox_events to garage_app;

alter table audit_log enable row level security;
create policy tenant_isolation on audit_log for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on audit_log to garage_app;

alter table usage_events enable row level security;
create policy tenant_isolation on usage_events for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on usage_events to garage_app;

alter table scheduled_job_runs enable row level security;
create policy tenant_isolation on scheduled_job_runs for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on scheduled_job_runs to garage_app;

alter table memberships enable row level security;
create policy tenant_isolation on memberships for all to garage_app
  using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on memberships to garage_app;

grant usage on all sequences in schema public to garage_app;
-- app_users, webhook_events, schema_migrations: no grants to garage_app (system access only).
grant select on app_users to garage_app;
alter table app_users enable row level security;
create policy app_users_same_tenant on app_users for select to garage_app
  using (exists (select 1 from memberships m where m.user_id = app_users.id and m.tenant_id = app_current_tenant()));
