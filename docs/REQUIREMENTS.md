# Requirements status

Legend: ✅ implemented and covered by automated tests · 🟡 implemented, partially tested or manual only · 🧪 simulated / mock · ⛔ not implemented

| # | Requirement | Status | Notes / evidence |
|---|---|---|---|
| 1 | Mobile-first Italian UI, i18n structure | ✅ | `src/i18n`; E2E runs on Pixel 7 viewport, checks no horizontal scroll |
| 2 | Multi-tenant with RLS | ✅ | `tests/unit/tenancy.test.ts` (6 tests), E2E cross-tenant check |
| 3 | Authentication | 🟡 | Demo signed-cookie login with roles owner/admin/staff. **Supabase Auth ⛔** (required before production) |
| 4 | Europe/Rome timezone incl. DST | ✅ | Luxon; slot tests across DST change |
| 5 | Public site per business (booking, chat, WhatsApp/phone, privacy) | ✅ | `/officina/[slug]`; E2E booking + chat |
| 6 | AI receptionist: discloses AI, never invents availability/prices/diagnoses/policies | ✅ (rules) / 🟡 (LLM) | Rules agent tested; LLM agent implemented with same tools and guardrails but not run against the live API |
| 7 | Validated backend tools, prompt-injection resistance | ✅ | zod tools; slot ids must be server-offered; injection test |
| 8 | Voice modes A/B/C | 🟡 🧪 | Mode stored and applied (after-hours logic); real call routing depends on provider/forwarding — not connected |
| 9 | Caller ID not proof of identity | ✅ | Lookup/cancel requires phone **and** plate; test |
| 10 | WhatsApp webhooks, signature, dedup, continuity | ✅ 🧪 | Tested with signed payloads and mocked Graph API; connection screen in Settings; **not yet verified against Meta** (guide: WHATSAPP_TEST.md) |
| 11 | Booking engine (hours, lunch, holidays, blocked periods, limits, capacity, idempotency, no double booking) | ✅ | `booking.test.ts` (10 tests incl. concurrency) |
| 12 | Pending when external calendar cannot be verified | ✅ | Test with sandbox failure flag |
| 13 | Google Calendar first | 🟡 | Adapter + OAuth refresh written; tested with mocked HTTP only. **OAuth connect UI ⛔** |
| 14 | iCloud | ⛔ | Not implemented (by design for this phase) |
| 15 | Service catalogue (duration, auto-booking, approval, limits, resource, plate) | ✅ | Editable in Servizi |
| 16 | Opening hours / closures / blocked periods editing UI | ✅ | `/dashboard/orari`; `schedule.test.ts` + E2E |
| 17 | Customers & vehicles | ✅ | Upsert on booking; customer page with history |
| 18 | Callbacks (statuses, click-to-call, reminders) | ✅ | `tel:` links; reminder job |
| 19 | Urgent workflow (immediate notification, fallback, 112, never authorise delivery) | ✅ | Tests scenarios 3, 3b, notification failure |
| 20 | Notifications + scheduled summaries | ✅ 🧪 | Dashboard + WhatsApp (mock or Cloud API); outbox retries (4 attempts, backoff); **SMS/e-mail senders ⛔** |
| 21 | Unified interaction history + audit log | ✅ | History page with filters; `audit_log` |
| 22 | Dashboard: Home, Calendar, Callbacks, History, Customers, Services, Settings, pause | ✅ | E2E smoke on all pages |
| 23 | Analytics: measured vs estimated vs demo | ✅ | Test; estimates labelled; conversation duration is **not** presented as time saved |
| 24 | Mock WMS adapter | 🧪 | `integrations/wms` |
| 25 | Demo mode, 6 scenarios, reset | ✅ | `/demo`, `npm run demo:reset`, test |
| 26 | Security / GDPR technical measures | 🟡 | See SECURITY.md. Export/erasure per customer and per phone number ✅ (`privacy.test.ts`); DPA/legal review ⛔ |
| 27 | Cost control / usage limits | ✅ | Monthly budget + AI requests/day → fallback to rules agent |
| 28 | Server-side scheduled jobs | ✅ | Vercel Cron route + dev scheduler; idempotent summary test |
| 29 | Call recording off by default | ✅ | `privacy.record_audio = false`; no recording code path |
| 30 | Tests (Vitest + Playwright) | ✅ | 65 unit/integration + 9 E2E, all passing |
| 31 | Docs, `.env.example`, migrations, seed | ✅ | This folder |
