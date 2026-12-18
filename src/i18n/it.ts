/** Italian dictionary (default locale). Add en.ts with the same shape to support English. */
export const it = {
  app: { name: "GarageAssistant", tagline: "Voi lavorate. Noi rispondiamo." },
  nav: {
    home: "Home", calendar: "Calendario", callbacks: "Richiamate", history: "Storico", customers: "Clienti",
    services: "Servizi", settings: "Impostazioni", stats: "Statistiche", demo: "Demo", logout: "Esci",
  },
  common: {
    save: "Salva", cancel: "Annulla", confirm: "Conferma", back: "Indietro", call: "Chiama", search: "Cerca",
    demoData: "Dati dimostrativi", simulated: "Simulato", estimated: "Stima", measured: "Misurato", none: "Nessuno",
    yes: "Sì", no: "No", today: "Oggi", tomorrow: "Domani", all: "Tutti", filter: "Filtra", open: "Apri",
  },
  status: {
    appointment: { pending: "Da confermare", confirmed: "Confermato", cancelled: "Annullato", completed: "Completato", no_show: "Non presentato" },
    callback: { new: "Nuova", pending: "In attesa", in_progress: "In corso", completed: "Completata", cancelled: "Annullata" },
    priority: { low: "Bassa", normal: "Normale", high: "Alta", urgent: "Urgente" },
    urgent: { open: "Aperta", acknowledged: "Presa in carico", resolved: "Risolta" },
    channel: { phone: "Telefono", whatsapp: "WhatsApp", web: "Sito web", manual: "Manuale", system: "Sistema" },
    outcome: {
      booked: "Prenotato", pending_booking: "Prenotazione da confermare", callback: "Richiamata", urgent: "Urgenza",
      info: "Informazioni", cancelled: "Annullato", modified: "Modificato", failed: "Fallito", incomplete: "Incompleto", handover: "Passato al titolare",
    },
    source: { phone: "Telefono", whatsapp: "WhatsApp", web: "Sito", manual: "Manuale" },
  },
  agent: {
    greeting: (biz: string, name?: string) =>
      `Buongiorno, ha contattato ${biz}. Sono ${name ? `${name}, l'assistente` : "l'assistente"} virtuale automatico dell'officina. Posso prenotare un appuntamento, dare informazioni o farla richiamare. Come posso aiutarla?`,
    greetingWeb: (biz: string, name?: string) =>
      `Ciao! Sono ${name ? `${name}, l'assistente` : "l'assistente"} virtuale automatico di ${biz}. Posso prenotare un appuntamento, darti informazioni o farti richiamare.`,
    paused: "Al momento l'assistente automatico non è attivo. La preghiamo di riprovare più tardi o di chiamare direttamente l'officina.",
    askService: (list: string) => `Per quale servizio? Ad esempio: ${list}.`,
    askName: "Mi può dire il suo nome e cognome?",
    askFirstName: "Per sicurezza le chiedo sempre nome e cognome. Mi dice il suo nome?",
    askLastName: "E il cognome?",
    confirmCallerId: (n: string) => `Il numero da cui mi contatta è ${n}. Posso usarlo per ricontattarla?`,
    askPhone: "Mi può lasciare un numero di telefono per ricontattarla?",
    badPhone: "Non ho capito il numero. Me lo può ripetere, cifra per cifra?",
    askVehicle: "Che auto ha? Marca e modello, per favore.",
    askVehicleOptional: "Che auto è? Marca e modello. Se non lo sa, dica pure «non lo so».",
    askDetails: "Mi racconta qualcosa in più sul problema? Per esempio da quando succede, se ci sono spie accese o rumori. Così il titolare la richiama già informato.",
    askPlate: "Per la revisione mi serve la targa del veicolo.",
    badPlate: "Non ho capito la targa. Me la può ripetere? Ad esempio AB123CD.",
    askWhen: "Ha una preferenza di giorno o di mattina/pomeriggio? Altrimenti le propongo le prime disponibilità.",
    noSlots: "Mi dispiace, non trovo disponibilità nei prossimi giorni per questo servizio. Vuole che la faccia richiamare dal titolare?",
    offer: (svc: string, opts: string[]) => `Per ${svc} ho queste disponibilità: ${opts.map((o, i) => `${i + 1}) ${o}`).join("; ")}. Quale preferisce?`,
    badChoice: "Non ho capito quale opzione preferisce. Può dirmi 1, 2 o 3?",
    confirmBooking: (svc: string, when: string, veh: string, who?: string) =>
      `Riepilogo: ${svc} ${when}${who ? ` a nome di ${who}` : ""}, veicolo ${veh}. Confermo la prenotazione?`,
    booked: (svc: string, when: string, coll: string | null) =>
      `Fatto! Prenotazione confermata: ${svc.toLowerCase()} ${when}. La consegna del veicolo è a quell'ora${coll ? `; ${coll.charAt(0).toLowerCase() + coll.slice(1).replace(/\.$/, "")}` : ""}. Posso aiutarla in altro?`,
    bookedPending: (svc: string, when: string) =>
      `Ho registrato la richiesta di ${svc} per ${when}, ma deve ancora essere confermata dall'officina. La ricontatteremo per la conferma. Posso aiutarla in altro?`,
    preferredUnavailable: "Nel giorno richiesto non ho disponibilità. ",
    slotTaken: "Mi dispiace, quell'orario è appena stato occupato. Le propongo altre disponibilità.",
    needsHuman: (svc: string) => `Per ${svc} serve una valutazione del titolare, quindi non posso fissare io l'appuntamento. La faccio richiamare.`,
    askReason: "Mi descrive brevemente il motivo, così il titolare la richiama già informato?",
    callbackCreated: "Perfetto, ho registrato la richiesta: il titolare la richiamerà appena possibile. Non posso indicarle un orario preciso. Posso aiutarla in altro?",
    technical: "Capisco. Non posso fare diagnosi a distanza né indicare costi: serve che il titolare valuti il veicolo. La faccio richiamare.",
    price: "Non posso indicare prezzi: il preventivo lo prepara il titolare dopo aver visto il veicolo. Vuole essere richiamato?",
    danger: "Se ci sono persone in pericolo o fumo/fiamme, si allontani dal veicolo e chiami subito il 112. ",
    urgentIntro: "Capisco, è una situazione urgente. Raccolgo subito le informazioni per avvisare il titolare.",
    askLocation: "Dove si trova il veicolo adesso?",
    urgentDone: (notified: boolean) =>
      notified
        ? "Ho avvisato subito il titolare, che la ricontatterà al più presto per organizzare i prossimi passi, per esempio il carro attrezzi o l'intervento di un meccanico. Io non posso prendere impegni a nome dell'officina."
        : "Ho registrato la richiesta urgente, ma l'avviso immediato non è partito: la richiesta resta in evidenza e il titolare la ricontatterà appena possibile per i prossimi passi. Io non posso prendere impegni a nome dell'officina.",
    askVerifyPhone: "Per motivi di sicurezza, mi conferma il numero di telefono usato per la prenotazione?",
    askVerifyPlate: "E la targa del veicolo?",
    notVerified: "Non trovo appuntamenti futuri con questi dati. Per sicurezza non posso fornire altre informazioni. Vuole essere richiamato dall'officina?",
    foundAppt: (desc: string) => `Ho trovato: ${desc}.`,
    askCancelConfirm: "Vuole annullarlo? Risponda sì o no.",
    cancelled: "L'appuntamento è stato annullato. Posso aiutarla in altro?",
    askNewSlot: "Le propongo nuove disponibilità.",
    modified: (when: string) => `L'appuntamento è stato spostato a ${when}. Posso aiutarla in altro?`,
    nothingElse: "Grazie per averci contattato. Buona giornata!",
    anythingElse: "Posso aiutarla in altro?",
    handOver: "Per questa richiesta è meglio che parli direttamente con il titolare. Mi descrive in breve di cosa ha bisogno? Lascio i dettagli al titolare, che la richiamerà al più presto.",
    didntUnderstand: "Mi scusi, non ho capito. Posso prenotare un appuntamento (tagliando, revisione, gomme...), dare informazioni sugli orari o farla richiamare dal titolare.",
    injection: "Posso aiutarla solo con appuntamenti, informazioni sull'officina o richieste di richiamata.",
    techFailure: "Mi scusi, ho un problema tecnico. Se mi lascia nome e numero, la faccio richiamare dall'officina.",
    interruptedCallback: "Chiamata interrotta prima del completamento: ricontattare il cliente.",
    whatsappWindow: "Messaggio automatico",
  },
};
export type Dict = typeof it;
