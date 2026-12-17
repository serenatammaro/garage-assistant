# Roadmap

## Done – Phase 1–3 (alpha, local)
Schema + RLS, booking engine, rules receptionist + optional LLM agent, simulated channels, dashboard, public site, callbacks, urgent workflow, notifications, jobs, history/audit, analytics, demo mode, tests, docs.

## Next – Phase 4: production foundations (no paid services needed)
1. Supabase project (free tier, EU region) → run migrations with `DATABASE_URL`, verify RLS role switching on hosted Postgres. *Requires creating an account – approval needed.*
2. Supabase Auth (magic link / password + MFA for owners), invitations for staff; disable demo login in production.
3. ✅ Settings UI for opening hours, closures/holidays, blocked periods (FAQ editor still to do).
4. ✅ Customer data export / erasure (retention per data type still to do).
5. ✅ Outbox retries for notifications; ✅ DB-backed rate limiting; CSP still to do.
5b. ✅ WhatsApp Cloud API connection screen + real-test guide; optional site password for tunnels.
6. Google Calendar OAuth connect flow and test with a test Google account.

## Phase 5: real channels (each needs explicit approval)
- WhatsApp Cloud API with Meta's free test number, then templates.
- Voice provider prototype on a test number; Italian ASR evaluation; mode A via conditional forwarding on a test line.
- SMS / e-mail notification providers.
- LLM agent evaluation on scripted Italian conversations (quality, cost, latency) vs rules agent.

## Phase 6: pilot with one workshop
Onboarding checklist, DPA, privacy notice, owner training, acceptance tests (TEST_PLAN.md), weekly cost review.

## Open decisions (owner)
- Hosting region and providers (Vercel/Supabase or alternatives).
- Voice provider and whether to keep the workshop number (forwarding) or publish a new one.
- WhatsApp: migrate existing number or use a new one.
- Default receptionist mode per workshop (A/B/C) and auto-booking policy per service.
- Pricing model of the SaaS.
- iCloud calendar: only if demanded (no official write API comparable to Google; CalDAV would be needed).
