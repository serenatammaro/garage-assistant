# Architecture

## Overview

```
 Customer channels                     Server (Next.js, Node runtime)                       Data
 ─────────────────                     ──────────────────────────────                       ────
 Public site chat  ──/api/chat────────┐
 Public booking    ──/api/booking─────┤   ┌──────────────────────┐   ┌──────────────────┐
 WhatsApp webhook  ──/api/webhooks/───┼──▶│ Receptionist service │──▶│ Validated tools  │──┐
 Voice events      ──/api/voice/events┘   │ (rules / LLM agent)  │   │ (zod, tenant-    │  │
                                          └──────────────────────┘   │  scoped)         │  │
 Dashboard (server components + server actions) ─────────────────────┤                  │  │
                                                                      └──────────────────┘  │
                                          Booking engine · Callbacks · Urgent · Notifications│
                                          History/Audit · Usage limits · Jobs (cron)         ▼
                                                                         Postgres + RLS (Supabase / PGlite)
                                          Provider adapters: Calendar (sandbox/Google), Messaging (mock/WhatsApp
                                          Cloud), Telephony (provider-neutral events), WMS (mock), AI (Anthropic)
```

## Source layout

| Path | Responsibility |
|---|---|
| `supabase/migrations/` | `0001_init.sql` schema, `0002_rls.sql` role `garage_app`, `app_current_tenant()`, policies |
| `src/lib/db` | Driver abstraction (PGlite locally, postgres.js with `DATABASE_URL`), migrations, `withTenant`, `withSystem` |
| `src/lib/booking` | `availability.ts` (pure slot computation + DB/external calendar), `appointments.ts` (transactional booking, cancel, reschedule, sync) |
| `src/lib/ai` | `nlu.ts` Italian parsing, `tools.ts` validated tools, `rule-agent.ts`, `llm-agent.ts`, `receptionist.ts` shared service |
| `src/lib/integrations` | `calendar/` (sandbox, google), `messaging/` (mock, whatsapp cloud + webhook), `telephony/`, `wms/` |
| `src/lib/*.ts` | tenants/settings, history, callbacks, urgent, notifications, jobs, usage, analytics, auth, crypto, ratelimit, time |
| `src/app` | Pages: landing, `/accedi`, `/dashboard/*`, `/officina/[slug]`, `/demo/*`; API routes under `/api` |
| `src/i18n` | Italian dictionary (`it.ts`); structure ready for more locales |
| `src/lib/demo/seed.ts` | Fictional demo tenants, `resetDemoData` |
| `tests/unit`, `tests/e2e` | Vitest, Playwright |

## Multi-tenancy and isolation

- Every tenant-owned table has `tenant_id` and an RLS policy `tenant_id = app_current_tenant()`.
- `withTenant(tenantId, fn)` opens a transaction, sets `app.tenant_id` with `set_config(..., true)` (transaction-local) and `SET LOCAL ROLE garage_app`, a role without `BYPASSRLS`. Forgetting a `where tenant_id = …` therefore cannot leak data.
- `withSystem` (owner role) is used only for: migrations, resolving the tenant of an inbound webhook (by phone number id / slug), cron fan-out, demo reset.
- The dashboard session cookie carries user id + tenant id; membership is re-checked on every request, roles `owner | admin | staff` gate settings.
- Public endpoints identify the tenant by slug, are rate-limited, and never expose customer data. Appointment lookup requires phone **and** plate (caller ID is not identity).
- Rule: never nest `withTenant`, never call the LLM inside a DB transaction.

## Booking engine

- Internal `appointments` table is the single source of truth; external calendars are a mirror plus a source of busy blocks.
- Slot = vehicle drop-off time. Labour duration is placed on working minutes (skips the lunch break and closing time) to compute `work_ends_at`.
- Constraints: opening hours per weekday with break, closures/holidays, blocked periods, minimum lead time, booking horizon, daily max per tenant and per service, resource quantity (lifts, alignment line, tyre machine), external busy events.
- Concurrency: `pg_advisory_xact_lock` per tenant-day, then re-check availability inside the transaction. Idempotency key unique per tenant (retries return the same appointment).
- Status: `confirmed` when the service allows auto-booking and the external calendar was verified; otherwise `pending` with `pending_reason` (approval required, calendar unreachable, auto-booking off).
- All times stored UTC, computed in tenant timezone with Luxon (DST transitions covered by tests).

## AI receptionist

- One service (`startConversation`, `handleCustomerMessage`, `endConversation`) used by web chat, WhatsApp and voice; channel adapters only translate transport.
- The agent can only act through tools: `get_business_info`, `check_availability`, `book_appointment` (only `slot_id`s that the server offered in this conversation), `find_my_appointment`, `cancel_appointment`, `reschedule_appointment`, `create_callback`, `create_urgent_request`, `record_summary`. Inputs are zod-validated and tenant-scoped server-side.
- **RuleAgent** (default): deterministic Italian slot-filling; free, offline, predictable.
- **LlmAgent** (Claude, opt-in): manual tool loop; customer text wrapped in `<customer_message>` and treated as data; system prompt forbids inventing prices, diagnoses, availability and policies and requires AI disclosure. Used only if tenant AI provider = `anthropic`, a credential is configured and usage limits allow. Any error → fallback to callback collection by the rules agent.
- Urgent keywords (breakdown, accident, smoke, brakes…) trigger the urgent workflow: immediate owner notification with fallback channel, 112 advice for danger, never authorising vehicle collection/delivery.

## Channels

- **WhatsApp**: `GET` verify token, `POST` HMAC-SHA256 signature check (`X-Hub-Signature-256`), zod payload, dedup on message id (`webhook_events`), conversation continuity per number within 24h.
- **Voice**: provider-neutral events `call.started | transcript | ended`, secret header, dedup, low-confidence transcripts → ask to repeat; interrupted call → callback (configurable). Modes A (unanswered), B (after hours), C (full) stored per tenant; actual routing depends on the telephony provider/forwarding (see INTEGRATIONS).
- **Web**: chat with HMAC-signed conversation token, booking widget.

## Jobs

`runAllJobs` (Vercel Cron `/api/cron/tick` with `CRON_SECRET`, or in-process scheduler in dev): callback summaries at configured times (idempotent via `scheduled_job_runs`), callback reminders, calendar reconciliation, transcript retention purge.

## History, audit, usage

- `interactions` + `interaction_messages` + `interaction_events`: unified timeline per contact, filterable.
- `audit_log`: every state change with actor (user/agent/system).
- `usage_events`: AI tokens, messages, minutes, with `simulated` flag; spending limits per tenant switch the AI to rules mode when exceeded.
