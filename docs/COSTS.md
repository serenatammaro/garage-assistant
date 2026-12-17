# Costs

> All figures in the app are **estimates** unless marked "measured". Unit costs are configured by environment variables (see `.env.example`) and must be checked against provider invoices. Nothing paid has been activated.

## Cost drivers per workshop

| Driver | Unit | Default estimate (env var) | Notes |
|---|---|---|---|
| AI (LLM agent only) | input / output tokens | €3.7 / €18.5 per million (`COST_AI_*`) | Approx. Claude Opus 5.5 list price ($4 / $20 per MTok). The default **rules agent costs nothing** |
| Voice minutes | minute | €0.12 (`COST_PHONE_MINUTE_EUR`) | Placeholder: real cost = telephony + STT + TTS + platform fee; depends on provider choice |
| WhatsApp | message / template | €0 (`COST_WHATSAPP_MESSAGE_EUR`) | Service replies inside 24h window vs paid templates – check Meta's current pricing |
| SMS | message | €0.08 (`COST_SMS_EUR`) | Not implemented yet |
| Hosting + DB | month | — | Vercel + Supabase plans; free tiers are fine for a pilot, paid tier for production backups/PITR |

## Controls implemented

- Per-tenant **monthly budget** (default €20) and **AI requests/day** (default 500), editable in Settings → Limiti.
- When a limit is reached the receptionist switches to the rules agent (keeps working, no AI cost); the event is logged in the interaction history (an owner notification for this is still to do).
- All usage is recorded in `usage_events` with a `simulated` flag; demo/simulated usage costs €0 and is shown separately.
- Statistics page separates **measured** (counts from the DB), **estimated** (cost and time estimates, labelled) and **demo** data. Conversation duration is **not** presented as employee time saved.

## Rough sizing method (to validate in a pilot)

Monthly cost ≈ calls × avg minutes × €/min + AI conversations × avg tokens × €/token + paid WhatsApp templates + fixed hosting.
Measure in a pilot: calls/day handled by AI, average call length, % conversations needing the LLM vs rules, template volume.

## Decisions needing approval

- Choice of voice provider and test number (paid).
- Enabling the LLM agent in production (paid per token).
- WhatsApp Cloud API onboarding (template charges).
