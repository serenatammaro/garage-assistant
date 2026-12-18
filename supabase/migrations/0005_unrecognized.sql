-- Requests the assistant did not understand, kept for the platform team to improve it.
-- The text is cleaned of numbers, plates and e-mails before it is stored, and it is not linked to
-- the conversation or the customer. Only the system role can read it (no grant to garage_app).
create table unrecognized_requests (
  id bigserial primary key,
  tenant_id uuid references tenants(id) on delete cascade,
  channel text not null,
  text text not null,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index unrecognized_requests_created on unrecognized_requests(created_at desc);
