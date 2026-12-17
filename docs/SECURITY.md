# Security and data protection

> Technical measures support GDPR compliance; they do **not** achieve it. A legal review, records of processing, DPAs with every provider and a DPIA (voice + AI processing) are required before real customer data is processed.

## Controls implemented

| Area | Control |
|---|---|
| Tenant isolation | Postgres RLS on every tenant table; app queries run as role `garage_app` (no BYPASSRLS) with transaction-local `app.tenant_id`; tests try cross-tenant read/write/update/delete by explicit id |
| Secrets | Server-side only; integration secrets encrypted at rest (AES-256-GCM, `ENCRYPTION_KEY`, mandatory in production); no key in client bundles |
| Sessions | HMAC-signed, `httpOnly`, `SameSite=Lax`, `Secure` in production, expiring; membership re-checked on every request; role checks on settings/actions |
| Webhooks | WhatsApp `X-Hub-Signature-256` verified with constant-time compare; voice shared-secret header; cron bearer token; event dedup table |
| Input validation | zod on all API routes, server actions and AI tools; phone and plate normalisation |
| AI safety | Tools are the only way to act; booking only on server-offered slot ids; customer text marked as untrusted data; no prices/diagnoses/invented availability; AI disclosure; budget limits; fallback on failure |
| Identity | Caller ID / WhatsApp number never treated as proof of identity: changes require phone **and** plate; mismatches disclose nothing |
| Abuse | Per-IP/per-thread rate limits on public endpoints (in-memory – see limitations) |
| HTTP | `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, no `X-Powered-By` |
| Audit | `audit_log` for every state change with actor; unified interaction history |
| Privacy defaults | Call recording **off**; transcript storage configurable; retention purge job (`retention_days`); public privacy notice per workshop |
| Demo safety | Demo tenants flagged `is_demo`, fictional data only, demo login, demo WhatsApp simulator and unauthenticated demo voice events refused for non-demo tenants and when `DEMO_MODE=false` |

## Known limitations / to do before production

1. **Supabase Auth** (or equivalent) with MFA for owners; the demo login must be disabled (`DEMO_MODE=false`).
2. Rate limiter is in-memory per instance → move to Postgres/Redis-backed limiter.
3. Content-Security-Policy not yet defined (Next inline scripts need nonces).
4. Urgent notification is dispatched inside the DB transaction; move to an outbox for retries.
5. Data-subject rights tooling: export and erasure/anonymisation of a customer (data model supports it, no UI/API yet).
6. Backups, point-in-time recovery and restore test on the production database.
7. Security review of the LLM agent against live traffic (red-team prompts in Italian), and monitoring of refusals/fallbacks.
8. Dependency scanning and secret scanning in CI.

## GDPR – outstanding decisions (owner / legal)

- Roles: workshop = controller, GarageAssistant = processor → DPA with each workshop; sub-processors list (hosting, database, AI provider, telephony, WhatsApp/Meta, SMS/e-mail).
- Legal basis and notice for: answering calls with AI, storing transcripts, voice processing; disclosure at the start of each call/chat (implemented in the scripts, wording to be validated).
- Data location (EU region for database and, where possible, providers) and international transfers.
- Retention periods for transcripts, interactions, callbacks, audit logs.
- Whether audio recording is ever enabled (default off; would need explicit consent flow).
- Process for data breaches and data-subject requests.
