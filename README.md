# GarageAssistant

> **Portfolio** — A multi-tenant SaaS that acts as an AI receptionist for car repair workshops: it answers customers on chat, WhatsApp and phone, books appointments and manages callbacks. Built with Next.js, TypeScript and Postgres with Row Level Security, with a booking engine and tenant isolation covered by unit and end-to-end tests. Alpha/demo: all external integrations are simulated.

**Voi lavorate. Noi rispondiamo.** — AI virtual receptionist and appointment manager for Italian automotive workshops (multi-tenant SaaS, mobile-first, Italian UI).

> Status: **alpha / demo-ready**. Everything runs locally with simulated integrations. No external account, paid service, phone number or real customer data has been used. See "What is real and what is simulated" below before showing this to anyone as a product.

## Quick start (local demo, no credentials needed)

```bash
cd ~/GarageAssistant
npm install
npm run dev            # http://localhost:3100
```

On first start the app creates an embedded Postgres database (PGlite, in `.data/pglite`), applies the migrations and seeds two **fictional** workshops. Open:

| URL | What |
|---|---|
| `/` | Landing page |
| `/accedi` | Demo login (owner, staff, second tenant) |
| `/dashboard` | Workshop dashboard (Home, Calendar, Callbacks, History, Customers, Services, Settings, Stats) |
| `/officina/officina-demo` | Public website of the demo workshop (booking, AI chat, WhatsApp/phone buttons, privacy) |
| `/demo` | Demo hub: 6 scenarios, phone simulator, WhatsApp simulator, reset |

Reset demo data any time from Settings → "Ripristina demo" while the server runs, or with `npm run demo:reset` **only while the dev server is stopped** (the local embedded database must not be opened by two processes at once).

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server on port 3100 (auto-seed + in-process scheduler) |
| `npm run build && npm start` | Production build |
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Vitest unit/integration tests (in-memory Postgres) |
| `npm run test:e2e` | Playwright mobile E2E (uses system Chrome, starts/reuses dev server) |
| `npm run demo:reset` | Delete and re-seed demo tenants (stop the dev server first) |

## Stack

Next.js 16 (App Router, server actions) · TypeScript · Tailwind 4 · Postgres with Row-Level Security (Supabase in production, PGlite locally) · Zod · Luxon (Europe/Rome, DST-safe) · Anthropic SDK (optional LLM agent) · Vitest · Playwright.

## What is real and what is simulated

| Area | Status |
|---|---|
| Multi-tenant schema + RLS isolation | **Implemented and tested** (PGlite = real Postgres; tests prove cross-tenant reads/writes are blocked) |
| Booking engine (hours, lunch break, closures, holidays, limits, resources, idempotency, no double booking, DST) | **Implemented and tested** |
| Rules-based receptionist (Italian, offline) on chat / WhatsApp / voice | **Implemented and tested** |
| Dashboard, public site, callbacks, urgent workflow, history, audit, analytics, jobs | **Implemented**, covered by unit + E2E tests |
| Opening hours / closures / blocked periods editor | **Implemented and tested** (Orari e chiusure) |
| GDPR export / erasure per customer or phone number | **Implemented and tested** (customer page, Settings) |
| Notification outbox with retries, DB-backed rate limits, AI limit alert | **Implemented and tested** |
| Calendar | **Sandbox (simulated)** is the default. Google Calendar adapter written, tested only with mocked HTTP — **not verified against Google** |
| WhatsApp | **Simulated** by default. Cloud API connection screen, sender and webhook implemented and tested with mocked Meta HTTP; **not yet verified against Meta** — step-by-step real test: [docs/WHATSAPP_TEST.md](docs/WHATSAPP_TEST.md) |
| Voice / telephony | **Simulated** (browser phone simulator, Web Speech API). Provider-neutral event API exists; **no provider connected**, no number provisioned |
| LLM agent (Claude) | Implemented with validated tools, budget limits and fallback; **not exercised against the live API** in this phase (no credential configured) |
| Notifications (SMS / email) | Dashboard notifications real; WhatsApp via mock sender; **SMS/email senders not implemented** |
| WMS / management software | **Mock adapter only** |
| Authentication | **Demo login only** (signed cookie). Supabase Auth **not implemented yet** |
| iCloud calendar | **Not implemented** |
| GDPR | Technical measures only — **compliance is not achieved by code**; see `docs/SECURITY.md` |

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) – structure, tenancy, booking, AI, channels, jobs
- [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) – requirement-by-requirement status
- [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) – Google Calendar, WhatsApp, voice providers, telephony modes
- [docs/WHATSAPP_TEST.md](docs/WHATSAPP_TEST.md) – real WhatsApp test with Meta's free test number (Italian)
- [docs/COSTS.md](docs/COSTS.md) – cost model, limits, what is measured vs estimated
- [docs/SECURITY.md](docs/SECURITY.md) – security controls, GDPR outstanding items
- [docs/TEST_PLAN.md](docs/TEST_PLAN.md) – automated and manual tests
- [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) – 10-minute demo walkthrough
- [docs/ROADMAP.md](docs/ROADMAP.md) – next phases and open decisions
- [CHANGELOG.md](CHANGELOG.md)
- [.env.example](.env.example)

## Ground rules this project follows

- No paid service, phone number or subscription is activated without explicit approval.
- The workshop's real phone configuration and WhatsApp Business account are never touched by this code base.
- Demo data is entirely fictional (`.local` e-mail domains, `+3933300000xx` numbers, `is_demo` flags).
- No API key is ever sent to the browser; all integrations run server-side.
- Call recording is off by default (`privacy.record_audio = false`).

## Area superadmin (`/piattaforma`)

Per chi gestisce GarageAssistant, non per le officine. Elenca le richieste che l'assistente non ha capito,
da tutte le officine, per migliorarlo. Il testo è ripulito da numeri, targhe, email e dal nome dopo
"mi chiamo / sono", non è collegato alla conversazione né al cliente e si cancella dopo 180 giorni.
Si attiva impostando `GA_PLATFORM_PASSWORD` (vuota = disattivata). L'officina vede le stesse richieste,
complete, tra le Richiamate con l'etichetta "Non capita dall'assistente".
