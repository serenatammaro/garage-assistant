# Demo script (≈10 minutes)

Setup: `npm run demo:reset` (server stopped), then `npm run dev`; or reset from Settings → "Ripristina demo". Use Chrome (phone simulator uses the Web Speech API; you can also type). Everything shown is fictional ("Officina Rossi & Figli (DEMO)").

1. **Landing → Demo hub** (`/demo`). Explain: voice-first receptionist, same brain on phone, WhatsApp and website; the workshop keeps working.
2. **Scenario 1 – Tagliando by phone** (`/demo/telefono`): say "Vorrei prenotare un tagliando". The assistant introduces itself as an AI, proposes real free slots, asks name, confirms the caller's number. Show it appear in **Calendario**.
3. **Scenario 2 – Revisione on WhatsApp** (`/demo/whatsapp`): "Devo fare la revisione" → asks for the plate (e.g. AB123CD) → books. Point out the signed webhook and that duplicates are ignored.
4. **Scenario 3 – Urgent breakdown at lunch** (phone): "Il carro attrezzi aspetta, posso portare l'auto da voi?" → no authorisation given, urgent request created, owner notified immediately (Home shows the alert). Add "esce del fumo" to show the 112 advice.
5. **Scenario 4 – Strange noise** (phone): "Sento un rumore strano quando freno" → no diagnosis, no price, callback created with a summary (**Richiamate**, click-to-call).
6. **Scenario 5 – Manual appointment** (`/dashboard/calendario/nuovo`): add one; show the slot disappearing from the public site and from the assistant.
7. **Scenario 6 – History** (`/dashboard/storico`): open a conversation, show transcript, actions and links to appointment/callback.
8. **Settings**: pause the receptionist, modes A/B/C, notification channels, privacy (recording off), budget limits; demo failure toggles (calendar down → bookings become *pending*; WhatsApp down → recorded failure and fallback).
9. **Statistics**: measured vs estimated vs demo, and why conversation time ≠ time saved.
10. **Tenant isolation**: log in as the second workshop's owner and show none of the first workshop's data.

Close: be explicit that telephony, WhatsApp and Google Calendar are simulated in this demo and what is needed to connect them (INTEGRATIONS.md).
