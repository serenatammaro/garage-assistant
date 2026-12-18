import { splitFullName } from "@/lib/names";
import { DateTime } from "luxon";
import { one, withSystem, type Queryable } from "@/lib/db";
import { nowUtc } from "@/lib/time";

/**
 * FICTIONAL demonstration data. No real business, person, phone number or plate.
 * All durations, capacities and opening hours are DEMONSTRATION VALUES.
 */

export const DEMO_SLUG = "officina-demo";
export const DEMO_SLUG_2 = "gommista-demo";
export const DEMO_OWNER_EMAIL = "titolare@demo.garageassistant.local";
export const DEMO_OWNER2_EMAIL = "titolare@gommista.demo.local";
export const DEMO_OWNER_PHONE = "+393330000001";

const TZ = "Europe/Rome";

async function q(tx: Queryable, sql: string, p: unknown[] = []) {
  return tx.query<Record<string, string>>(sql, p);
}

async function ins(tx: Queryable, sql: string, p: unknown[] = []): Promise<string> {
  const r = await one<{ id: string }>(tx, sql + " returning id", p);
  return r!.id;
}

function nextBusinessDay(from: DateTime, offset: number): DateTime {
  let d = from.startOf("day");
  let n = 0;
  while (true) {
    if (d.weekday <= 5 && !(d.month === 12 && [24, 25, 26, 31].includes(d.day)) && !(d.month === 1 && d.day === 1)) {
      if (n === offset) return d;
      n++;
    }
    d = d.plus({ days: 1 });
  }
}

const at = (d: DateTime, hh: number, mm = 0) => d.set({ hour: hh, minute: mm, second: 0, millisecond: 0 });

export async function resetDemoData() {
  return withSystem(async (tx) => {
    await q(tx, "delete from tenants where is_demo");
    await q(tx, "delete from app_users where email like '%.local'");
    const main = await seedMainTenant(tx);
    await seedSecondTenant(tx);
    return main;
  });
}

async function seedSecondTenant(tx: Queryable) {
  const tid = await ins(
    tx,
    `insert into tenants (slug, name, business_type, phone, whatsapp, address, city, is_demo, brand_color, tagline, settings)
     values ($1, 'Gommista Demo Due', 'gommista', '+390000000002', '+390000000002', 'Via Fittizia 2', 'Paese Immaginario', true, '#047857', 'Secondo tenant dimostrativo', '{}')`,
    [DEMO_SLUG_2],
  );
  await q(tx, "select set_config('app.tenant_id', $1, true)", [tid]);
  const uid = await ins(tx, "insert into app_users (email, display_name) values ($1, 'Titolare Gommista Demo')", [DEMO_OWNER2_EMAIL]);
  await q(tx, "insert into memberships (tenant_id, user_id, role) values ($1, $2, 'owner')", [tid, uid]);
  for (let wd = 1; wd <= 5; wd++)
    await q(tx, "insert into opening_hours values (app_current_tenant(), $1, '08:30', '18:00', '12:30', '14:30')", [wd]);
  const res = await ins(tx, "insert into resources (tenant_id, code, name, quantity) values (app_current_tenant(), 'smontagomme', 'Smontagomme', 1)");
  await q(
    tx,
    `insert into services (tenant_id, code, name, duration_minutes, auto_booking, requires_approval, resource_id, is_demo_value, keywords)
     values (app_current_tenant(), 'gomme', 'Cambio gomme', 45, true, false, $1, true, '{gomme,pneumatici}')`,
    [res],
  );
  const c = await ins(tx, "insert into customers (tenant_id, name, phone) values (app_current_tenant(), 'Cliente Segreto Altro Tenant', '+393339999999')");
  await q(tx, "insert into vehicles (tenant_id, customer_id, make, model, plate) values (app_current_tenant(), $1, 'Fiat', 'Uno', 'ZZ999ZZ')", [c]);
}

async function seedMainTenant(tx: Queryable) {
  const settings = {
    notifications: {
      owner_phone: DEMO_OWNER_PHONE,
      owner_email: "titolare@officina-demo.local",
      preferred_channel: "whatsapp",
      fallback_channel: "sms",
      urgent_immediate: true,
      summary_times: ["14:00", "19:00"],
      callback_reminder_minutes: 60,
    },
    privacy: { store_transcripts: true, record_audio: false, retention_days: 90 },
    usage_limits: { monthly_budget_eur: 20, ai_requests_per_day: 300 },
    external_calendar_blocks: true,
    interrupted_call_callback: true,
    faq: [
      { q: "Quali sono gli orari?", a: "__HOURS__", keywords: ["orari", "orario", "aperti", "apertura", "chiusi", "chiudete"] },
      { q: "Dove siete?", a: "Siamo in Via dell'Artigianato 12, Castelverde (indirizzo dimostrativo).", keywords: ["dove", "indirizzo", "posizione", "raggiungervi"] },
      { q: "Quali pagamenti accettate?", a: "Accettiamo contanti, bancomat e carte di credito (dato dimostrativo).", keywords: ["pagamento", "pagare", "carta", "bancomat", "contanti"] },
      { q: "Fate preventivi?", a: "Il preventivo viene preparato dal titolare solo dopo aver visto il veicolo. Posso farla richiamare.", keywords: ["preventivo", "quanto costa", "prezzo", "costo", "costi", "prezzi"] },
      { q: "Avete l'auto sostitutiva?", a: "L'auto sostitutiva non è garantita: va concordata direttamente con il titolare.", keywords: ["sostitutiva", "cortesia"] },
    ],
    assistant_name: "Cristina",
    owner_name: "Marco",
    demo: { fail_calendar: false, fail_whatsapp: false, fail_ai: false, fail_notifications: false },
  };
  const tid = await ins(
    tx,
    `insert into tenants (slug, name, business_type, phone, whatsapp, email, address, city, is_demo, brand_color, tagline, description,
        privacy_notice, receptionist_mode, max_appointments_per_day, min_lead_minutes, booking_horizon_days, settings)
     values ($1, 'Officina Rossi & Figli (DEMO)', 'officina', '+390510000000', '+393330000000', 'info@officina-demo.local',
       'Viale Cadorna 14', 'Treviso (TV)', true, '#1d4ed8', 'Voi lavorate. Noi rispondiamo.',
       'Officina meccanica indipendente: tagliandi, revisioni, gomme e diagnosi. Attività FITTIZIA a scopo dimostrativo.',
       'Informativa privacy di esempio (segnaposto): i dati raccolti dall''assistente virtuale sono usati solo per gestire la richiesta. Testo legale da definire prima della produzione.',
       'after_hours', 8, 120, 21, $2)
    `,
    [DEMO_SLUG, JSON.stringify(settings)],
  );
  await q(tx, "select set_config('app.tenant_id', $1, true)", [tid]);

  const uid = await ins(tx, "insert into app_users (email, display_name) values ($1, 'Marco Rossi (demo)')", [DEMO_OWNER_EMAIL]);
  await q(tx, "insert into memberships (tenant_id, user_id, role) values ($1, $2, 'owner')", [tid, uid]);
  const staffUid = await ins(tx, "insert into app_users (email, display_name) values ('accettazione@demo.garageassistant.local', 'Giulia Verdi (demo)')");
  await q(tx, "insert into memberships (tenant_id, user_id, role) values ($1, $2, 'staff')", [tid, staffUid]);

  const emp: Record<string, string> = {};
  for (const [k, name, role, phone] of [
    ["marco", "Marco Rossi", "Titolare", DEMO_OWNER_PHONE],
    ["luca", "Luca Bianchi", "Meccanico", "+393330000002"],
    ["giulia", "Giulia Verdi", "Accettazione", "+393330000003"],
  ])
    emp[k] = await ins(tx, "insert into employees (tenant_id, name, role, phone) values (app_current_tenant(), $1, $2, $3)", [name, role, phone]);

  for (let wd = 1; wd <= 5; wd++)
    await q(tx, "insert into opening_hours values (app_current_tenant(), $1, '08:00', '18:30', '12:00', '14:00')", [wd]);
  await q(tx, "insert into opening_hours values (app_current_tenant(), 6, '08:00', '12:00', null, null)");

  const year = nowUtc().setZone(TZ).year;
  for (const [s, e, r] of [
    [`${year}-12-24`, `${year}-12-26`, "Festività natalizie"],
    [`${year}-12-31`, `${year + 1}-01-01`, "Capodanno"],
    [`${year + 1}-08-10`, `${year + 1}-08-21`, "Ferie estive"],
  ])
    await q(tx, "insert into closures (tenant_id, starts_on, ends_on, reason) values (app_current_tenant(), $1, $2, $3)", [s, e, r]);

  const res: Record<string, string> = {};
  for (const [code, name, qty] of [["ponte", "Ponte sollevatore", 2], ["linea", "Linea revisione", 1], ["gomme", "Postazione gomme", 1]] as const)
    res[code] = await ins(tx, "insert into resources (tenant_id, code, name, quantity) values (app_current_tenant(), $1, $2, $3)", [code, name, qty]);

  const svc: Record<string, string> = {};
  const services = [
    ["tagliando", "Tagliando", "Manutenzione programmata secondo il piano del costruttore.", ["tagliando", "manutenzione", "service", "check"], 120, 30, true, false, 4, "ponte", "Ritiro indicativo in giornata, dopo le 17:00 (da confermare).", false],
    ["revisione", "Revisione", "Revisione periodica del veicolo.", ["revisione", "collaudo"], 45, 45, true, false, 6, "linea", "Ritiro indicativo dopo circa un'ora (da confermare).", true],
    ["olio", "Cambio olio", "Sostituzione olio motore e filtro.", ["olio", "cambio olio", "filtro"], 45, 30, true, false, 6, "ponte", "Ritiro indicativo dopo circa un'ora.", false],
    ["gomme", "Cambio gomme", "Sostituzione o cambio stagionale pneumatici.", ["gomme", "pneumatici", "ruote", "invernali", "estive"], 60, 30, true, false, 6, "gomme", "Ritiro indicativo dopo circa un'ora.", false],
    ["diagnosi", "Prima diagnosi", "Appuntamento per una prima verifica. Richiede conferma del titolare.", ["diagnosi", "verifica", "controllo", "spia"], 60, 60, false, true, 2, "ponte", "Tempi di ritiro da definire dopo la verifica.", false],
    ["riparazione", "Richiesta di riparazione", "Riparazioni generiche: richiedono sempre valutazione del titolare.", ["riparazione", "riparare", "guasto"], 60, 60, false, true, 2, "ponte", "Tempi da definire con il titolare.", false],
  ] as const;
  let sort = 0;
  for (const [code, name, desc, kw, dur, step, auto, appr, max, r, coll, plate] of services)
    svc[code] = await ins(
      tx,
      `insert into services (tenant_id, code, name, description, keywords, duration_minutes, slot_interval_minutes, auto_booking,
         requires_approval, max_per_day, resource_id, collection_note, requires_plate, is_demo_value, sort)
       values (app_current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, true, $13)`,
      [code, name, desc, kw, dur, step, auto, appr, max, res[r], coll, plate, sort++],
    );

  const cust: { id: string; name: string; phone: string; veh: string }[] = [];
  const people = [
    ["Giovanni Esposito", "+393331110001", "Fiat", "Panda", "AB123CD", 2017, 98000],
    ["Laura Ferri", "+393331110002", "Volkswagen", "Golf", "EF456GH", 2019, 64000],
    ["Paolo Conti", "+393331110003", "Toyota", "Yaris", "IJ789KL", 2020, 41000],
    ["Sara Galli", "+393331110004", "Renault", "Clio", "MN012OP", 2016, 120000],
    ["Andrea Marino", "+393331110005", "Ford", "Focus", "QR345ST", 2018, 87000],
    ["Elena Costa", "+393331110006", "Peugeot", "208", "UV678WZ", 2021, 23000],
    ["Davide Romano", "+393331110007", "Alfa Romeo", "Giulietta", "XY901ZA", 2015, 143000],
    ["Chiara Greco", "+393331110008", "Dacia", "Sandero", "BC234DE", 2022, 15000],
  ] as const;
  for (const [name, phone, make, model, plate, y, km] of people) {
    const { firstName, lastName } = splitFullName(name);
    const id = await ins(tx, "insert into customers (tenant_id, name, first_name, last_name, phone, notes) values (app_current_tenant(), $1, $2, $3, $4, 'Cliente fittizio (demo)')", [name, firstName, lastName, phone]);
    const veh = await ins(
      tx,
      "insert into vehicles (tenant_id, customer_id, make, model, plate, year, mileage) values (app_current_tenant(), $1, $2, $3, $4, $5, $6)",
      [id, make, model, plate, y, km],
    );
    cust.push({ id, name, phone, veh });
  }

  const now = nowUtc().setZone(TZ);
  const today = now.startOf("day");
  const d0 = today.weekday <= 5 ? today : nextBusinessDay(today, 0);
  const d1 = nextBusinessDay(d0.plus({ days: 1 }), 0);
  const d2 = nextBusinessDay(d1.plus({ days: 1 }), 0);
  const dPrev = (() => {
    let d = today.minus({ days: 1 });
    while (d.weekday > 5) d = d.minus({ days: 1 });
    return d;
  })();

  const appts: [number, string, DateTime, number, string, string][] = [
    [0, "tagliando", at(d0, 8, 30), 120, "confirmed", "manual"],
    [1, "revisione", at(d0, 9, 30), 45, "confirmed", "phone"],
    [2, "gomme", at(d0, 14, 30), 60, "confirmed", "whatsapp"],
    [3, "olio", at(d1, 8, 0), 45, "confirmed", "web"],
    [4, "diagnosi", at(d1, 15, 0), 60, "pending", "phone"],
    [5, "tagliando", at(d2, 8, 0), 120, "confirmed", "manual"],
    [6, "revisione", at(dPrev, 10, 0), 45, "completed", "phone"],
  ];
  const apptIds: string[] = [];
  for (const [ci, code, start, dur, status, source] of appts) {
    let end = start.plus({ minutes: dur });
    if (start.hour < 12 && end.hour >= 12) end = end.plus({ hours: 2 });
    apptIds.push(
      await ins(
        tx,
        `insert into appointments (tenant_id, customer_id, vehicle_id, service_id, starts_at, work_ends_at, status, source, pending_reason,
           collection_note, idempotency_key, calendar_sync_status, created_by)
         values (app_current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, (select collection_note from services where id = $3), $9, 'not_required', 'system:seed')`,
        [cust[ci].id, cust[ci].veh, svc[code], start.toUTC().toISO(), end.toUTC().toISO(), status, source,
         status === "pending" ? "Il servizio richiede conferma del titolare" : null, `seed-${ci}-${code}`],
      ),
    );
  }

  // External (sandbox) calendar: an owner commitment that blocks bookings
  await q(
    tx,
    "insert into calendar_sandbox_events (tenant_id, title, starts_at, ends_at) values (app_current_tenant(), 'Impegno titolare (calendario esterno simulato)', $1, $2)",
    [at(d2, 14, 0).toUTC().toISO(), at(d2, 18, 30).toUTC().toISO()],
  );

  // Integrations: all simulated in demo mode
  for (const [kind, provider, enabled, config] of [
    ["calendar", "sandbox", true, {}],
    ["whatsapp", "mock", true, { note: "Simulatore WhatsApp – nessun account reale collegato" }],
    ["telephony", "simulated", true, { note: "Chiamate simulate nel browser" }],
    ["ai", process.env.ANTHROPIC_API_KEY ? "anthropic" : "rules", true, {}],
    ["wms", "mock", true, { note: "Gestionale officina simulato" }],
  ] as const)
    await q(tx, "insert into integration_configs (tenant_id, kind, provider, enabled, config) values (app_current_tenant(), $1, $2, $3, $4)", [
      kind, provider, enabled, JSON.stringify(config),
    ]);

  // ---------------- sample history (DEMO DATA)
  type Hist = {
    channel: string; ci: number | null; caller?: string; minsAgo: number; dur: number; category: string; summary: string;
    outcome: string; resolution: string; escalated?: boolean; appt?: number;
    msgs: [string, string][]; events: [string, Record<string, unknown>][];
    callback?: { reason: string; priority: string; status: string };
    urgent?: { description: string; location: string; status: string };
  };
  const hist: Hist[] = [
    {
      channel: "phone", ci: 1, caller: cust[1].phone, minsAgo: 60 * 26, dur: 142, category: "booking",
      summary: "Prenotata revisione per Volkswagen Golf EF456GH.", outcome: "booked", resolution: "resolved", appt: 1,
      msgs: [["assistant", "Buongiorno, sono l'assistente virtuale automatico dell'officina. Come posso aiutarla?"], ["customer", "Devo fare la revisione della Golf."], ["assistant", "Perfetto, ho prenotato la revisione."]],
      events: [["availability.checked", { service: "Revisione" }], ["appointment.confirmed", { service: "Revisione" }]],
    },
    {
      channel: "whatsapp", ci: 2, caller: cust[2].phone, minsAgo: 60 * 30, dur: 300, category: "booking",
      summary: "Cambio gomme prenotato via WhatsApp per Toyota Yaris.", outcome: "booked", resolution: "resolved", appt: 2,
      msgs: [["customer", "Ciao, vorrei cambiare le gomme"], ["assistant", "Certo! Ho trovato alcune disponibilità."]],
      events: [["availability.checked", { service: "Cambio gomme" }], ["appointment.confirmed", { service: "Cambio gomme" }]],
    },
    {
      channel: "phone", ci: 6, caller: cust[6].phone, minsAgo: 60 * 5, dur: 95, category: "technical_enquiry",
      summary: "Il cliente segnala un rumore metallico in frenata (Alfa Romeo Giulietta). Nessuna diagnosi fornita: richiesta di richiamata.",
      outcome: "callback", resolution: "open",
      msgs: [["customer", "Sento un rumore strano quando freno"], ["assistant", "Non posso fare diagnosi a distanza: la faccio richiamare dal titolare."]],
      events: [["intent.detected", { intent: "technical_enquiry" }]],
      callback: { reason: "Rumore metallico in frenata – richiede valutazione", priority: "high", status: "new" },
    },
    {
      channel: "web", ci: 7, caller: cust[7].phone, minsAgo: 60 * 3, dur: 210, category: "price_enquiry",
      summary: "Richiesta preventivo per sostituzione frizione Dacia Sandero. Nessun prezzo comunicato.",
      outcome: "callback", resolution: "open",
      msgs: [["customer", "Quanto costa cambiare la frizione?"], ["assistant", "Non posso indicare prezzi: il preventivo lo fa il titolare dopo aver visto l'auto."]],
      events: [["faq.answered", { faq: "Fate preventivi?" }]],
      callback: { reason: "Preventivo frizione", priority: "normal", status: "pending" },
    },
    {
      channel: "phone", ci: 4, caller: cust[4].phone, minsAgo: 60 * 50, dur: 180, category: "urgent",
      summary: "Auto ferma sulla provinciale, carro attrezzi in attesa di sapere dove portare il veicolo.",
      outcome: "urgent", resolution: "resolved", escalated: true,
      msgs: [["customer", "Sono fermo con la Focus, il carro attrezzi chiede dove portarla"], ["assistant", "Ho avvisato subito il titolare. Non posso confermare io l'accettazione del veicolo."]],
      events: [["urgent.created", {}], ["notification.sent", { channel: "whatsapp" }]],
      urgent: { description: "Ford Focus ferma, carro attrezzi in attesa di istruzioni", location: "SP 12 km 4 (dimostrativo)", status: "resolved" },
    },
    {
      channel: "phone", ci: null, caller: undefined, minsAgo: 60 * 8, dur: 25, category: "unknown",
      summary: "Chiamata interrotta prima di raccogliere la richiesta. Numero non disponibile.",
      outcome: "incomplete", resolution: "open", msgs: [], events: [["call.disconnected", {}]],
    },
    {
      channel: "whatsapp", ci: 0, caller: cust[0].phone, minsAgo: 60 * 2, dur: 60, category: "faq",
      summary: "Richiesta orari di apertura. Risposta con informazioni approvate.",
      outcome: "info", resolution: "resolved",
      msgs: [["customer", "A che ora aprite sabato?"], ["assistant", "Il sabato siamo aperti dalle 08:00 alle 12:00."]],
      events: [["faq.answered", { faq: "Quali sono gli orari?" }]],
    },
  ];
  for (const h of hist) {
    const started = now.minus({ minutes: h.minsAgo });
    const iid = await ins(
      tx,
      `insert into interactions (tenant_id, channel, customer_id, caller_number, started_at, ended_at, duration_seconds, category, summary,
         outcome, escalated, resolution_status, appointment_id, agent, is_demo)
       values (app_current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'rules', true)`,
      [h.channel, h.ci != null ? cust[h.ci].id : null, h.caller ?? null, started.toUTC().toISO(), started.plus({ seconds: h.dur }).toUTC().toISO(),
       h.dur, h.category, h.summary, h.outcome, !!h.escalated, h.resolution, h.appt != null ? apptIds[h.appt] : null],
    );
    let i = 0;
    for (const [role, content] of h.msgs)
      await q(tx, "insert into interaction_messages (tenant_id, interaction_id, role, content, created_at) values (app_current_tenant(), $1, $2, $3, $4)", [
        iid, role, content, started.plus({ seconds: 10 * i++ }).toUTC().toISO(),
      ]);
    await q(tx, "insert into interaction_events (tenant_id, interaction_id, type, detail, created_at) values (app_current_tenant(), $1, 'interaction.started', '{}', $2)", [iid, started.toUTC().toISO()]);
    for (const [type, detail] of h.events)
      await q(tx, "insert into interaction_events (tenant_id, interaction_id, type, detail, created_at) values (app_current_tenant(), $1, $2, $3, $4)", [
        iid, type, JSON.stringify(detail), started.plus({ seconds: 20 * i++ }).toUTC().toISO(),
      ]);
    if (h.callback && h.ci != null) {
      const cb = await ins(
        tx,
        `insert into callbacks (tenant_id, customer_id, name, phone, vehicle_text, reason, summary, channel, priority, status, interaction_id, created_at, assigned_employee_id)
         values (app_current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [cust[h.ci].id, cust[h.ci].name, cust[h.ci].phone, people[h.ci][2] + " " + people[h.ci][3], h.callback.reason, h.summary, h.channel,
         h.callback.priority, h.callback.status, iid, started.toUTC().toISO(), h.callback.status === "pending" ? emp.giulia : null],
      );
      await q(tx, "update interactions set callback_id = $2 where id = $1", [iid, cb]);
    }
    if (h.urgent && h.ci != null) {
      const u = await ins(
        tx,
        `insert into urgent_requests (tenant_id, customer_id, name, phone, location, vehicle_text, description, status, interaction_id, notified_at, created_at, resolved_at)
         values (app_current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $9)`,
        [cust[h.ci].id, cust[h.ci].name, cust[h.ci].phone, h.urgent.location, people[h.ci][2] + " " + people[h.ci][3], h.urgent.description,
         h.urgent.status, iid, started.toUTC().toISO()],
      );
      await q(tx, "update interactions set urgent_id = $2 where id = $1", [iid, u]);
    }
  }

  await q(
    tx,
    `insert into notifications (tenant_id, kind, channel, title, body, status) values
     (app_current_tenant(), 'system', 'dashboard', 'Benvenuto nella demo', 'Questa è un''officina fittizia. Tutti i dati e le integrazioni sono simulati.', 'sent')`,
  );
  for (let i = 0; i < 14; i++) {
    await q(tx, "insert into usage_events (tenant_id, kind, quantity, cost_estimate_eur, provider, created_at) values (app_current_tenant(), 'phone_minutes', $1, 0, 'simulated', $2)", [
      2 + (i % 4), now.minus({ days: i }).toUTC().toISO(),
    ]);
  }
  await q(tx, "insert into audit_log (tenant_id, actor_type, action, detail) values (app_current_tenant(), 'system', 'demo.reset', '{}')");
  return { tenantId: tid, ownerUserId: uid };
}
