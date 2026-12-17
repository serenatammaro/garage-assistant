# Integrations

All integrations are behind provider interfaces and selected per tenant in `integration_configs`. Secrets are stored encrypted (AES-256-GCM, `ENCRYPTION_KEY`) and never sent to the browser. **Nothing below has been connected to a real account.** Provider prices and conditions change: verify on the providers' official pages before any decision. No paid service will be activated without explicit approval.

## 1. Google Calendar (first external calendar)

Status: adapter written (`src/lib/integrations/calendar/google.ts`): freeBusy query, event insert/update/delete, OAuth token refresh. Unit-tested with mocked HTTP only.

To go live:
1. Google Cloud project → enable **Google Calendar API**.
2. OAuth consent screen (External; publishing/verification is needed for the `calendar` scope if used outside test users).
3. OAuth client "Web application" with redirect URI `https://<domain>/api/integrations/google/callback` → set `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
4. **To build**: the connect/callback routes and the Settings button (not yet implemented); store refresh token encrypted in `integration_configs`.
5. Pick the calendar id per workshop; decide whether external events block slots (`settings.external_calendar_blocks`).

Behaviour: the internal DB stays the source of truth. If Google is unreachable at booking time the appointment is saved as **pending** (never auto-confirmed) and the reconciliation job retries the sync.

## 2. WhatsApp Business Platform (Cloud API)

Status: webhook receiver (verify token, signature, dedup, tenant resolution by `phone_number_id`), Graph API sender and a connection screen (Settings → Collega WhatsApp) implemented; tested with mocked Meta HTTP and the local simulator, **not yet against Meta**. Step-by-step real test with Meta's free test number: [WHATSAPP_TEST.md](WHATSAPP_TEST.md).

Requirements and decisions before go-live (owner must decide; **the existing WhatsApp Business account must not be modified without approval**):
- **Number compatibility**: a number registered on the WhatsApp Business *app* cannot be used on the Cloud API at the same time; migrating it (or using a new number) is a business decision.
- **Onboarding**: Meta Business account, WhatsApp Business Account (WABA), app in Meta for Developers, permanent system-user token.
- **Business verification** may be needed for higher limits and display name approval.
- **Webhooks**: callback URL `https://<domain>/api/webhooks/whatsapp`, verify token `WHATSAPP_VERIFY_TOKEN`, app secret `WHATSAPP_APP_SECRET` for signatures; subscribe to `messages`.
- **24-hour customer service window**: free-form replies only within 24h of the customer's last message. Outside it, only **pre-approved templates** (e.g. appointment reminder, callback summary to the owner).
- **Outbound permission**: proactive messages to customers need their opt-in.
- **Charges**: Meta bills per message/template category per country; the pricing model has changed several times — check the current official WhatsApp pricing page. Set `COST_WHATSAPP_MESSAGE_EUR` accordingly.
- Templates to prepare (Italian): appointment confirmation, reminder, callback summary for the owner, urgent alert for the owner.

## 3. Voice / telephony

Status: provider-neutral event API at `/api/voice/events` (`call.started`, `transcript` with confidence, `call.ended`) secured by `x-ga-voice-secret`; browser phone simulator for demos. **No provider connected, no number provisioned, the workshop's real phone configuration is untouched.**

### Modes
- **A – unanswered calls**: the workshop's line forwards on no-answer/busy to the AI number (conditional call forwarding, configured on the carrier/PBX).
- **B – after hours**: forwarding active only outside opening hours (PBX time rule or scheduled forwarding), or AI number publicised for off-hours.
- **C – full**: all calls go to the AI, which transfers/creates callbacks.
Forwarding must be configured by the owner on their carrier/PBX; costs of forwarded calls depend on their tariff.

### Provider evaluation (to be validated – figures intentionally not quoted)
| Criterion | Vapi | Retell AI | Twilio (Voice + own STT/TTS/LLM) |
|---|---|---|---|
| Model | Hosted voice-agent platform, bring-your-own LLM/STT/TTS | Hosted voice-agent platform | Telephony building blocks; we orchestrate |
| Italian | Depends on chosen STT/TTS vendors — test accents/dialect, plates spelled out | Same | Same (full control of vendors) |
| Italian numbers | Usually via Twilio/Telnyx import; Italian numbers require address/identity documents | Same | Native; regulatory bundle required for IT numbers |
| Integration with this app | Server tools/webhooks → map to our event API | Same | Media streams/webhooks → our event API |
| Data protection | Check DPA, EU data residency, retention, recording defaults (must be off) | Same | Same; more control |
| Pricing | Per-minute platform fee + telephony + model costs | Similar | Telephony per minute + separate STT/TTS/LLM |

Recommendation: prototype with one hosted platform on a **test number** (after approval of the cost) and measure Italian recognition on plates, phone numbers and dates before committing. Keep the event API so the provider remains replaceable.

## 4. AI (Anthropic Claude)

- Default agent is the deterministic **rules agent** (no external calls, no cost).
- LLM agent: set tenant AI provider to `anthropic` and configure a credential server-side. Locally the recommended sign-in is `ant auth login` (Claude Console browser sign-in); the current enablement check also requires `ANTHROPIC_API_KEY`, so set that variable (production: in the hosting platform's secret store).
- Model `AI_MODEL` (default `claude-opus-5-5`), `AI_EFFORT` (default `low`). Server-side refusal fallbacks are enabled (`fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta).
- Usage is recorded per tenant; budget/daily limits switch back to the rules agent.

## 5. Management software (WMS / gestionale)

Mock adapter only. Real integration requires the vendor's official API and the workshop's authorisation — no scraping, no direct DB access.

## 6. SMS / e-mail

Not implemented. Candidates: an SMS gateway with Italian sender-ID support; transactional e-mail provider. Needed for owner notifications fallback outside WhatsApp.
