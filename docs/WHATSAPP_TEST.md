# Test reale con WhatsApp (numero di test Meta)

Obiettivo: dal **tuo WhatsApp personale** scrivi a un numero di test fornito gratis da Meta e l'assistente dell'officina demo risponde davvero. Il WhatsApp Business dell'officina **non viene toccato**: il numero di test è separato.

> Verifica sempre i termini e i costi aggiornati sulle pagine ufficiali di Meta. Il numero di test è gratuito; per un numero reale in produzione valgono le tariffe di Meta (vedi INTEGRATIONS.md).

## Cosa serve
1. Un account sviluppatore Meta (developers.facebook.com, si entra con l'account Facebook). Lo crei tu.
2. L'app GarageAssistant raggiungibile da internet in HTTPS: Meta deve poter chiamare il webhook. In locale serve un **tunnel** (es. Cloudflare Tunnel, gratuito, richiede di scaricare il programma `cloudflared`) oppure un deploy di prova.
3. Il file `.env.local` in `~/GarageAssistant` (già creato, non va su GitHub).

## Passi

**A. In Meta for Developers**
1. *Create app* → caso d'uso per WhatsApp / "Connect with customers through WhatsApp" → collega o crea un portfolio business.
2. Menu **WhatsApp → API Setup**: Meta assegna un numero di test. Copia:
   - **Phone number ID**
   - **Temporary access token** (dura 24 ore; poi va rigenerato e reinserito)
3. Nella stessa pagina, campo **To** → *Manage phone number list* → aggiungi il **tuo numero** e conferma con il codice che arriva su WhatsApp (massimo 5 numeri).
4. **App settings → Basic → App secret** → *Show* → copialo.

**B. Sul computer**
5. Apri `~/GarageAssistant/.env.local` e incolla l'App secret dopo `WHATSAPP_APP_SECRET=`.
6. Consigliato: imposta anche `GA_SITE_PASSWORD=` con una password tua. Così, quando l'app è esposta su internet, le pagine chiedono una password; i webhook di Meta restano raggiungibili (sono protetti dalla firma).
7. Riavvia l'app (`npm run dev`) e avvia il tunnel verso `http://localhost:3100`. Annota l'indirizzo `https://…` che il tunnel ti dà.

**C. Webhook in Meta**
8. **WhatsApp → Configuration → Webhook → Edit**:
   - Callback URL: `https://<indirizzo-del-tunnel>/api/webhooks/whatsapp`
   - Verify token: il valore di `WHATSAPP_VERIFY_TOKEN` in `.env.local`
   - *Verify and save*, poi **Manage → messages → Subscribe**.

**D. In GarageAssistant** (aprilo dall'indirizzo del tunnel)
9. Accedi come titolare demo → **Impostazioni → Collega WhatsApp** → inserisci Phone number ID e token → *Collega*. Lo stato deve mostrare tutte le spunte.
10. **Dal tuo telefono scrivi per primo** al numero di test di Meta (es. "Vorrei prenotare un tagliando"). Meta permette risposte libere solo entro 24 ore da un messaggio del cliente: per questo devi scrivere tu per primo.
11. L'assistente risponde. Prova gli scenari: prenotazione, revisione con targa, "A che ora aprite?", richiesta di prezzo, guasto urgente.
12. Facoltativo, per ricevere gli avvisi urgenti su WhatsApp: **Impostazioni → Notifiche** → metti il tuo numero come telefono del titolare e canale WhatsApp; poi nella pagina WhatsApp usa *Invia messaggio di prova* verso il tuo numero (così viene abilitato).

## Sicurezze già attive
- Il token è salvato cifrato e non viene mai più mostrato.
- Ogni messaggio in arrivo è accettato solo con firma valida (App secret) e una sola volta (niente duplicati).
- Officina demo: i messaggi reali partono solo verso i numeri che abiliti tu o come risposta a chi ha scritto. I numeri fittizi della demo e il simulatore non escono mai dal server.
- Ogni numero WhatsApp può essere collegato a una sola officina.

## Problemi comuni
| Sintomo | Causa probabile |
|---|---|
| Meta non verifica il webhook | Tunnel spento, URL sbagliato o verify token diverso da `.env.local` |
| Nessuna risposta, nello Storico c'è "whatsapp.reply_failed" con 131030 | Il tuo numero non è nella lista destinatari del numero di test |
| Errore 401 / token | Token temporaneo scaduto (24 h): rigeneralo e ricollega |
| Errore 131047 | Messaggio fuori dalla finestra di 24 ore: scrivi prima tu dal telefono |
| Il webhook risponde "invalid signature" | `WHATSAPP_APP_SECRET` mancante o sbagliato, oppure l'app non è stata riavviata |
