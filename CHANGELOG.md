# Changelog

## 0.2.0 – 2026-12-17 (phase 4, part 1)

### Added
- Opening hours, closures and blocked periods editor (`/dashboard/orari`).
- GDPR: JSON export and erasure per customer or per phone number; audit log append-only for the app role.
- Notification outbox: undelivered owner notifications retried (4 attempts, 5/15/45 min backoff).
- Rate limits stored in Postgres; owner alerted once a day when the AI spending limit is reached.
- WhatsApp Cloud API connection screen with test message; real-test guide (`docs/WHATSAPP_TEST.md`).
- Optional site password (`GA_SITE_PASSWORD`) for tunnels/test deploys; webhooks stay reachable.
- Opening-hours questions are answered from the schedule even without a configured FAQ.

### Fixed
- Demo simulator traffic and fictional demo numbers can no longer trigger real WhatsApp messages.
- An empty `WHATSAPP_APP_SECRET` is treated as unset.


## 0.1.0 – 2026-12-17 (alpha, local demo)

### Added
- Multi-tenant Postgres schema with RLS (`supabase/migrations`), PGlite for local/demo, postgres.js for `DATABASE_URL`.
- Booking engine: opening hours, lunch break, closures, blocked periods, lead time, horizon, daily and per-service limits, resource capacity, external busy blocks, advisory locks, idempotency, pending status when the external calendar can't be verified, Europe/Rome DST handling.
- AI receptionist service shared by web chat, WhatsApp and voice; validated tools; deterministic Italian rules agent (default); optional Claude agent with budget limits and fallback.
- Channels: WhatsApp webhook (signature, dedup, continuity) and Cloud API sender; provider-neutral voice event API; browser phone and WhatsApp simulators.
- Calendar providers: sandbox (simulated) and Google Calendar (mock-tested).
- Callbacks with reminders and scheduled summaries; urgent workflow with immediate notification, fallback and 112 advice.
- Owner dashboard (Home, Calendar, Callbacks, History, Customers, Services, Settings, Statistics, pause control); public workshop site with booking, chat, privacy notice.
- Unified interaction history, audit log, usage tracking, analytics (measured / estimated / demo).
- Demo mode with two fictional tenants, six scenarios, failure toggles and reset.
- Security headers; encrypted integration secrets.
- Tests: 42 Vitest, 7 Playwright. Documentation set and `.env.example`.

### Known issues
- Collection note per service is static text and can contradict a late drop-off time.
- Rate limiting is in-memory; urgent notification sent inside the DB transaction.
- Supabase Auth, SMS/e-mail senders, opening-hours editor, data-subject export/erasure not implemented.
- Google Calendar, WhatsApp Cloud API, voice provider and LLM agent not verified against real services.
