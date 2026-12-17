-- Phase 4 hardening

-- Audit log is append-only for the application role.
revoke update, delete on audit_log from garage_app;

-- Shared rate-limit counters (work across server instances).
create table rate_limits (
  key text primary key,
  window_start timestamptz not null,
  count int not null
);

-- Notification outbox: failed sends are retried by the job runner.
alter table notifications add column attempts int not null default 0;
alter table notifications add column next_attempt_at timestamptz;
create index notifications_retry on notifications(status, next_attempt_at) where status in ('queued', 'failed');

-- One WhatsApp phone_number_id routes to exactly one workshop.
create unique index integration_whatsapp_number on integration_configs ((config->>'phoneNumberId'))
  where kind = 'whatsapp' and config ? 'phoneNumberId';
