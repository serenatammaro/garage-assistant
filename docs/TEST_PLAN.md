# Test plan

## Automated

Run: `npm run typecheck && npm test && npm run test:e2e`

Last run (2026-12-17): typecheck clean · **Vitest 65/65 passed** · **Playwright 9/9 passed** (mobile Pixel 7, system Chrome).

### Unit / integration (Vitest, in-memory Postgres with real RLS)
- `tenancy.test.ts` – isolation: read, explicit-id read, insert, update, delete across tenants; system tables; malformed ids.
- `booking.test.ts` – opening hours & lunch break, confirmed + idempotent booking, concurrent double-booking prevention, approval → pending, external calendar failure → pending, external busy blocks + sync, daily limits, manual appointment reduces availability, modify/cancel, invalid data.
- `dst.test.ts` – Europe/Rome spring-forward and fall-back.
- `schedule.test.ts` – weekly hours, invalid breaks, closures, blocked periods, cross-tenant delete.
- `privacy.test.ts` – export/erasure per customer and per phone number, cross-tenant, append-only audit log.
- `phase4.test.ts` – notification outbox retry and max attempts, DB rate limiter, AI spending alert once per day.
- `whatsapp-connect.test.ts` – encrypted token, routing by phone_number_id, Graph API call (mocked), Meta error surfacing, one number per workshop, simulator never reaches Meta, demo recipient allowlist.
- `proxy.test.ts` – optional site password.
- `receptionist.test.ts` – scenarios 1–4, 112 advice, urgent notification failure + fallback, price refusal, FAQ from approved data, prompt injection, cancellation needs phone + plate, AI failure fallback, interrupted call → callback, paused receptionist.
- `channels-jobs.test.ts` – WhatsApp signature, dedup, continuity, provider failure; telephony dedup / low confidence / hang-up; scheduled summary idempotency; full history for a WhatsApp booking; analytics categories; demo reset; session tokens; Google Calendar adapter with mocked HTTP.

### End-to-end (Playwright, mobile)
Dashboard without horizontal scroll (incl. Orari, WhatsApp) · closure add/remove · WhatsApp settings (no token shown, staff blocked) · public booking · public chat (hours, no prices) · manual appointment removes public slot · cross-tenant UI isolation · staff cannot change settings · WhatsApp simulator round-trip.

## Manual checks done
- Phone simulator (Web Speech API, it-IT) scenario 1 end-to-end in the browser.
- WhatsApp simulator scenario 2 end-to-end.
- History detail and mobile layout of all dashboard pages.

## Not yet tested (requires external setup or later phases)
- Google Calendar against a real Google account.
- WhatsApp Cloud API with a real test number (Meta test number is free; needs a Meta developer account – approval required).
- Voice provider with real calls, Italian ASR quality (plates, numbers, dialects).
- LLM agent against the live Anthropic API (quality, latency, refusal fallback, cost).
- Load test of booking concurrency on hosted Postgres (Supabase) via `DATABASE_URL` driver.
- Accessibility audit (labels fixed; full screen-reader pass not done).

## Acceptance tests for the pilot
1. 20 scripted calls in Italian (bookings, urgent, noise, prices, cancellations) with ≥ 90% correct outcome, 0 invented prices/availability.
2. Owner receives urgent notifications within 1 minute on the chosen channel; fallback works when it fails.
3. No double booking under concurrent attempts on hosted DB.
