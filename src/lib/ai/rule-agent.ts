import { logUnrecognized } from "@/lib/unrecognized";
import { DateTime } from "luxon";
import { withTenant } from "@/lib/db";
import { getDict } from "@/i18n";
import { listServices, type ServiceRow } from "@/lib/booking/availability";
import { addEvent } from "@/lib/history";
import { currentTenant, type Tenant } from "@/lib/tenants";
import { nowUtc } from "@/lib/time";
import {
  detectIntent, isDanger, isInjection, matchService, norm, parseChoice, parseDatePref, parseName, parseSurname, parsePartOfDay,
  parsePhone, parsePlate, parseVehicle, parseYesNo, URGENT_WORDS,
} from "./nlu";
import { executeTool, hoursText, loadState, patchState, type ToolContext } from "./tools";
import type { Agent, AgentReply } from "./types";

/**
 * Deterministic, offline Italian receptionist (slot-filling state machine).
 * Free to run, predictable for demos and tests. Uses exactly the same validated tools as the LLM agent.
 */

type Awaiting =
  | "service" | "slot" | "name" | "first_name" | "last_name" | "vehicle_opt" | "details" | "phone_confirm" | "phone" | "vehicle" | "plate" | "confirm"
  | "reason" | "location" | "verify_phone_confirm" | "verify_phone" | "verify_plate" | "cancel_confirm" | "resched_slot"
  | "price_callback" | "anything_else" | "human_callback";

interface RB {
  flow?: "booking" | "callback" | "urgent" | "cancel" | "reschedule";
  awaiting?: Awaiting;
  serviceCode?: string;
  serviceName?: string;
  datePref?: string;
  partPref?: "mattina" | "pomeriggio";
  offer?: { slot_id: string; label: string }[];
  slotId?: string;
  slotLabel?: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  /** The request was not understood: the owner sees it labelled as such. */
  unrecognized?: boolean;
  /** Car described in free text when it could not be parsed as make/model. */
  vehicleText?: string;
  vehicleAsked?: boolean;
  /** Ask for more details about the problem before handing over (technical and urgent requests). */
  wantDetails?: boolean;
  detailsAsked?: boolean;
  /** What the caller said when asked for the first name (may contain the surname too). */
  firstNameRaw?: string;
  phone?: string;
  make?: string | null;
  model?: string | null;
  plate?: string;
  reason?: string;
  location?: string;
  danger?: boolean;
  description?: string;
  apptRef?: string;
  apptLabel?: string;
  done?: string[];
}

const t = getDict("it").agent;

const HOURS_WORDS = ["orari", "orario", "aperti", "aprite", "apertura", "chiudete", "chiusi", "a che ora"];

export class RuleAgent implements Agent {
  name = "rules";

  async greeting(tenant: Tenant, channel: ToolContext["channel"]) {
    const name = tenant.settings.assistant_name || undefined;
    return channel === "web" ? t.greetingWeb(tenant.name, name) : t.greeting(tenant.name, name);
  }

  async turn(ctx: ToolContext, text: string): Promise<AgentReply> {
    const { tenant, services, state } = await withTenant(ctx.tenantId, async (tx) => ({
      tenant: await currentTenant(tx),
      services: await listServices(tx),
      state: await loadState(tx, ctx.interactionId),
    }));
    const rb: RB = { ...((state.rb as RB) ?? {}) };
    const out = await this.step(ctx, tenant, services, rb, text);
    await withTenant(ctx.tenantId, (tx) => patchState(tx, ctx.interactionId, { rb }));
    return out;
  }

  /** Used when the LLM provider fails: switch to a deterministic callback collection. */
  async startCallbackAfterFailure(ctx: ToolContext, text: string): Promise<AgentReply> {
    const rb: RB = { flow: "callback", reason: `Richiesta non gestita automaticamente: "${text.slice(0, 200)}"`, description: text.slice(0, 500) };
    const out = await this.finish(ctx, rb, `${t.techFailure.split(".")[0]}. `);
    await withTenant(ctx.tenantId, (tx) => patchState(tx, ctx.interactionId, { rb }));
    return out;
  }

  private async step(ctx: ToolContext, tenant: Tenant, services: ServiceRow[], rb: RB, text: string): Promise<AgentReply> {
    if (isInjection(text)) {
      await withTenant(ctx.tenantId, (tx) => addEvent(tx, ctx.interactionId, "security.prompt_injection_detected", {}));
      return { text: `${t.injection} ${rb.awaiting ? this.question(rb, ctx) : t.anythingElse}` };
    }

    const nt = norm(text);
    const urgentSignal = URGENT_WORDS.some((w) => nt.includes(w));
    if ((urgentSignal || isDanger(text)) && rb.flow !== "urgent") {
      return this.startUrgent(ctx, rb, text);
    }

    if (rb.awaiting) {
      const r = await this.handleAwaiting(ctx, tenant, services, rb, text);
      if (r) return r;
    }

    // Fresh request
    const svc = matchService(text, services.filter((s) => s.code !== "riparazione"));
    const faq = this.matchFaq(tenant, text);
    const intent = detectIntent(text, !!svc, !!faq);
    rb.datePref = parseDatePref(text, nowUtc().setZone(tenant.timezone)) ?? rb.datePref;
    rb.partPref = parsePartOfDay(text) ?? rb.partPref;

    switch (intent) {
      case "urgent":
        return this.startUrgent(ctx, rb, text);
      case "cancel":
      case "reschedule":
        Object.assign(rb, { flow: intent, awaiting: undefined, phone: undefined, plate: undefined });
        return this.askVerifyPhone(ctx, rb);
      case "technical":
        Object.assign(rb, { flow: "callback", reason: text.slice(0, 300), wantDetails: true });
        await this.summary(ctx, `Richiesta tecnica: "${text.slice(0, 160)}". Nessuna diagnosi fornita; richiesta di richiamata.`, "technical_enquiry");
        return this.finish(ctx, rb, `${t.technical} `);
      case "price":
        rb.awaiting = "price_callback";
        rb.reason = `Richiesta di prezzo/preventivo: "${text.slice(0, 200)}"`;
        await this.summary(ctx, `Richiesta prezzo/preventivo: "${text.slice(0, 160)}". Nessun prezzo comunicato.`, "price_enquiry");
        return { text: t.price };
      case "booking": {
        rb.flow = "booking";
        if (!svc) {
          rb.awaiting = "service";
          return { text: t.askService(this.serviceList(services)) };
        }
        return this.chooseService(ctx, tenant, rb, svc);
      }
      case "callback":
        Object.assign(rb, { flow: "callback", reason: undefined });
        rb.awaiting = "reason";
        return { text: t.askReason };
      case "faq": {
        const answer = faq!.a === "__HOURS__" ? await withTenant(ctx.tenantId, (tx) => hoursText(tx)) : faq!.a;
        await withTenant(ctx.tenantId, (tx) => addEvent(tx, ctx.interactionId, "faq.answered", { faq: faq!.q }));
        await this.summary(ctx, `Domanda: ${faq!.q} Risposta con informazioni approvate.`, "faq", "info");
        rb.awaiting = "anything_else";
        return { text: `${answer} ${t.anythingElse}` };
      }
      case "goodbye":
        return { text: t.nothingElse, end: true };
      case "greeting":
        return { text: "Buongiorno! Come posso aiutarla?" };
      default:
        // Not understood: never leave the customer stuck. Hand over to the owner with a callback,
        // keeping what was said so the owner calls back already informed.
        Object.assign(rb, { flow: "callback", reason: undefined, description: text.slice(0, 500), awaiting: "reason", unrecognized: true });
        await withTenant(ctx.tenantId, (tx) => addEvent(tx, ctx.interactionId, "intent.detected", { intent: "unknown_to_callback" }));
        await logUnrecognized(ctx.tenantId, ctx.channel, text);
        return { text: t.handOver };
    }
  }

  private matchFaq(tenant: Tenant, text: string) {
    const nt = norm(text);
    const custom = tenant.settings.faq.find((f) => f.keywords.some((k) => nt.includes(norm(k))));
    if (custom) return custom;
    // Built-in: opening hours always come from the approved schedule, even without a configured FAQ.
    if (HOURS_WORDS.some((k) => nt.includes(k))) return { q: "Quali sono gli orari?", a: "__HOURS__", keywords: [] };
    return null;
  }

  private serviceList(services: ServiceRow[]) {
    return services.filter((s) => s.auto_booking).map((s) => s.name.toLowerCase()).join(", ");
  }

  private async summary(ctx: ToolContext, summary: string, category: string, outcome?: string) {
    await executeTool(ctx, "record_summary", { summary, category });
    if (outcome) {
      await withTenant(ctx.tenantId, async (tx) => {
        await tx.query("update interactions set outcome = coalesce(outcome, $2), resolution_status = 'resolved' where id = $1 and outcome is null", [ctx.interactionId, outcome]);
      });
    }
  }

  private async chooseService(ctx: ToolContext, tenant: Tenant, rb: RB, svc: ServiceRow): Promise<AgentReply> {
    rb.serviceCode = svc.code;
    rb.serviceName = svc.name;
    if (!svc.auto_booking || svc.requires_approval) {
      Object.assign(rb, { flow: "callback", reason: `Richiesta ${svc.name}` });
      await this.summary(ctx, `Richiesta di ${svc.name}: serve valutazione del titolare.`, "callback");
      return this.finish(ctx, rb, `${t.needsHuman(svc.name.toLowerCase())} `);
    }
    return this.offerSlots(ctx, rb);
  }

  private async offerSlots(ctx: ToolContext, rb: RB, intro = ""): Promise<AgentReply> {
    const r = await executeTool(ctx, "check_availability", {
      service_code: rb.serviceCode,
      ...(rb.datePref ? { preferred_date: rb.datePref } : {}),
      ...(rb.partPref ? { part_of_day: rb.partPref } : {}),
    });
    const slots = (r.slots as { slot_id: string; label: string }[] | undefined) ?? [];
    if (!r.ok || !slots.length) {
      if (rb.datePref || rb.partPref) {
        rb.datePref = undefined;
        rb.partPref = undefined;
        return this.offerSlots(ctx, rb, "In quel periodo non ho disponibilità. ");
      }
      rb.awaiting = "human_callback";
      rb.reason = `Nessuna disponibilità online per ${rb.serviceName}`;
      return { text: intro + t.noSlots };
    }
    rb.offer = slots;
    rb.awaiting = rb.flow === "reschedule" ? "resched_slot" : "slot";
    if (rb.datePref && !intro) {
      const tz = (r.timezone as string) ?? "Europe/Rome";
      const firstDay = DateTime.fromISO((r.slots as { start: string }[])[0].start).setZone(tz).toISODate();
      if (firstDay !== rb.datePref) intro = t.preferredUnavailable;
    }
    const note = r.external_calendar_verified === false ? " (Nota: la prenotazione dovrà essere confermata dall'officina.)" : "";
    return { text: intro + t.offer(rb.serviceName!.toLowerCase(), slots.map((s) => s.label)) + note };
  }

  private askVerifyPhone(ctx: ToolContext, rb: RB): AgentReply {
    if (ctx.callerNumber) {
      rb.awaiting = "verify_phone_confirm";
      return { text: `${t.confirmCallerId(this.speakPhone(ctx.callerNumber))} (Serve per ritrovare la prenotazione.)` };
    }
    rb.awaiting = "verify_phone";
    return { text: t.askVerifyPhone };
  }

  private speakPhone(p: string) {
    return p.replace(/^\+39/, "").replace(/(\d{3})(\d{3})(\d+)/, "$1 $2 $3");
  }

  /** Determine the next missing piece of information for the current flow and ask for it. */
  private next(ctx: ToolContext, rb: RB): string {
    if (rb.flow === "booking") {
      if (!rb.name) return this.ask(rb, "first_name");
      if (!rb.phone) return this.askPhone(ctx, rb);
      if (!rb.make) return this.ask(rb, "vehicle");
      if (this.needsPlate(rb) && !rb.plate) return this.ask(rb, "plate");
      rb.awaiting = "confirm";
      const veh = [rb.make, rb.model, rb.plate].filter(Boolean).join(" ");
      return t.confirmBooking(rb.serviceName!.toLowerCase(), rb.slotLabel!, veh, rb.name);
    }
    if (rb.flow === "callback") {
      if (!rb.reason) return this.ask(rb, "reason");
      if (!rb.name) return this.ask(rb, "first_name");
      if (!rb.phone) return this.askPhone(ctx, rb);
      if (!rb.make && !rb.vehicleText && !rb.vehicleAsked) return this.ask(rb, "vehicle_opt");
      if (rb.wantDetails && !rb.detailsAsked) return this.ask(rb, "details");
      return "__CREATE_CALLBACK__";
    }
    if (rb.flow === "urgent") {
      if (!rb.phone) return this.askPhone(ctx, rb);
      if (!rb.location) return this.ask(rb, "location");
      if (!rb.name) return this.ask(rb, "first_name");
      if (!rb.make && !rb.vehicleText && !rb.vehicleAsked) return this.ask(rb, "vehicle_opt");
      // With danger to people the call must stay short: no extra questions.
      if (!rb.danger && rb.wantDetails && !rb.detailsAsked) return this.ask(rb, "details");
      return "__CREATE_URGENT__";
    }
    return t.anythingElse;
  }

  private needsPlate(rb: RB) {
    return rb.serviceCode === "revisione";
  }

  private ask(rb: RB, what: Awaiting): string {
    rb.awaiting = what;
    return this.question(rb);
  }

  private askPhone(ctx: ToolContext, rb: RB): string {
    if (ctx.callerNumber && rb.awaiting !== "phone") {
      rb.awaiting = "phone_confirm";
      return t.confirmCallerId(this.speakPhone(ctx.callerNumber));
    }
    rb.awaiting = "phone";
    return t.askPhone;
  }

  private question(rb: RB, ctx?: ToolContext): string {
    switch (rb.awaiting) {
      case "name": return t.askName;
      case "first_name": return t.askFirstName;
      case "last_name": return t.askLastName;
      case "phone": return t.askPhone;
      case "phone_confirm": return ctx?.callerNumber ? t.confirmCallerId(this.speakPhone(ctx.callerNumber)) : t.askPhone;
      case "vehicle": return t.askVehicle;
      case "vehicle_opt": return t.askVehicleOptional;
      case "details": return t.askDetails;
      case "plate": return t.askPlate;
      case "reason": return t.askReason;
      case "location": return t.askLocation;
      case "verify_phone": return t.askVerifyPhone;
      case "verify_plate": return t.askVerifyPlate;
      case "slot": case "resched_slot": return t.badChoice;
      default: return t.anythingElse;
    }
  }

  private async finish(ctx: ToolContext, rb: RB, prefix: string): Promise<AgentReply> {
    const q = this.next(ctx, rb);
    if (q === "__CREATE_CALLBACK__") {
      const r = await executeTool(ctx, "create_callback", {
        name: rb.name, phone: rb.phone,
        reason: `${rb.unrecognized ? "Non capita dall'assistente: " : ""}${rb.reason ?? "Richiesta di richiamata"}`.slice(0, 300),
        summary: rb.description ?? rb.reason, vehicle: [rb.make, rb.model].filter(Boolean).join(" ") || rb.vehicleText || undefined,
        priority: rb.reason?.toLowerCase().includes("tecnic") ? "high" : "normal",
      });
      const flowDone = { flow: undefined, awaiting: "anything_else" as const };
      Object.assign(rb, flowDone);
      return { text: prefix + (r.ok ? t.callbackCreated : t.techFailure) };
    }
    if (q === "__CREATE_URGENT__") {
      const r = await executeTool(ctx, "create_urgent_request", {
        name: rb.name, phone: rb.phone, location: rb.location, description: rb.description ?? "Richiesta urgente",
        vehicle: [rb.make, rb.model].filter(Boolean).join(" ") || rb.vehicleText || undefined, danger_to_people: !!rb.danger,
      });
      await this.summary(ctx, `URGENTE: ${rb.description}. Posizione: ${rb.location}. Titolare ${r.owner_notified ? "avvisato" : "NON raggiunto (notifica fallita)"}; nessuna autorizzazione data.`, "urgent");
      Object.assign(rb, { flow: undefined, awaiting: "anything_else" });
      return { text: prefix + t.urgentDone(!!r.owner_notified) };
    }
    return { text: prefix + q };
  }

  private async startUrgent(ctx: ToolContext, rb: RB, text: string): Promise<AgentReply> {
    Object.assign(rb, { flow: "urgent", danger: isDanger(text), description: text.slice(0, 500), awaiting: undefined, wantDetails: true });
    const v = parseVehicle(text);
    if (v?.make && /fiat|ford|volkswagen|toyota|renault|peugeot|opel|alfa|audi|bmw|mercedes|dacia|citroen|kia|hyundai|lancia/i.test(text)) {
      rb.make = v.make;
      rb.model = v.model;
    }
    await withTenant(ctx.tenantId, (tx) => addEvent(tx, ctx.interactionId, "intent.detected", { intent: "urgent", danger: rb.danger }));
    return this.finish(ctx, rb, `${rb.danger ? t.danger : ""}${t.urgentIntro} `);
  }

  private async handleAwaiting(ctx: ToolContext, tenant: Tenant, services: ServiceRow[], rb: RB, text: string): Promise<AgentReply | null> {
    const yn = parseYesNo(text);
    switch (rb.awaiting) {
      case "service": {
        const svc = matchService(text, services);
        if (!svc) return { text: t.askService(this.serviceList(services)) };
        return this.chooseService(ctx, tenant, rb, svc);
      }
      case "slot":
      case "resched_slot": {
        const idx = parseChoice(text, rb.offer?.length ?? 0);
        if (idx == null) {
          const d = parseDatePref(text, nowUtc().setZone(tenant.timezone));
          const p = parsePartOfDay(text);
          if (d || p || /altr[aie]|diverso|non va|nessun/.test(norm(text))) {
            rb.datePref = d ?? (rb.offer?.length ? DateTime.fromISO(nowUtc().toISO()!).setZone(tenant.timezone).plus({ days: 3 }).toISODate()! : undefined);
            rb.partPref = p ?? undefined;
            return this.offerSlots(ctx, rb);
          }
          return { text: t.badChoice };
        }
        const chosen = rb.offer![idx];
        rb.slotId = chosen.slot_id;
        rb.slotLabel = chosen.label;
        if (rb.awaiting === "resched_slot") {
          const r = await executeTool(ctx, "reschedule_appointment", { appointment_ref: rb.apptRef, slot_id: chosen.slot_id });
          if (!r.ok) return this.offerSlots(ctx, rb, `${t.slotTaken} `);
          await this.summary(ctx, `Appuntamento spostato a ${r.when} (cliente verificato con telefono e targa).`, "reschedule");
          rb.awaiting = "anything_else";
          rb.flow = undefined;
          return { text: t.modified(String(r.when)) };
        }
        return { text: this.next(ctx, rb) };
      }
      case "name": {
        const n = parseName(text);
        if (!n) return { text: t.askName };
        rb.name = n;
        return this.finish(ctx, rb, "");
      }
      case "first_name": {
        const n = parseName(text);
        if (!n) return { text: t.askFirstName };
        rb.firstNameRaw = n;
        rb.awaiting = "last_name";
        return { text: t.askLastName };
      }
      case "last_name": {
        const last = parseSurname(text);
        if (!last) return { text: t.askLastName };
        // If the caller already said the surname with the first name ("Paola Serena" … "Serena"),
        // take it off the end of the first answer; never guess otherwise.
        const said = rb.firstNameRaw ?? "";
        const first = norm(said).endsWith(` ${norm(last)}`) ? said.slice(0, said.length - last.length).trim() : said;
        Object.assign(rb, { firstName: first || undefined, lastName: last, name: [first, last].filter(Boolean).join(" "), firstNameRaw: undefined });
        return this.finish(ctx, rb, "");
      }
      case "phone_confirm": {
        if (yn === true) {
          rb.phone = ctx.callerNumber!;
          return this.finish(ctx, rb, "");
        }
        const p = parsePhone(text);
        if (p) {
          rb.phone = p;
          return this.finish(ctx, rb, "");
        }
        if (yn === false) {
          rb.awaiting = "phone";
          return { text: t.askPhone };
        }
        return { text: t.confirmCallerId(this.speakPhone(ctx.callerNumber ?? "")) };
      }
      case "phone": {
        const p = parsePhone(text);
        if (!p) return { text: t.badPhone };
        rb.phone = p;
        return this.finish(ctx, rb, `Ho segnato ${this.speakPhone(p)}. `);
      }
      case "vehicle": {
        const v = parseVehicle(text);
        if (!v) return { text: t.askVehicle };
        rb.make = v.make;
        rb.model = v.model;
        const plate = parsePlate(text);
        if (plate) rb.plate = plate;
        return this.finish(ctx, rb, "");
      }
      case "vehicle_opt": {
        rb.vehicleAsked = true;
        const dunno = /\b(non (lo )?so|non saprei|boh|non ricordo)\b/i.test(text) || parseYesNo(text) === false;
        const v = dunno ? null : parseVehicle(text);
        if (v?.make) Object.assign(rb, { make: v.make, model: v.model });
        else if (!dunno && text.trim()) rb.vehicleText = text.trim().slice(0, 120);
        const plate = parsePlate(text);
        if (plate) rb.plate = plate;
        return this.finish(ctx, rb, "");
      }
      case "details": {
        rb.detailsAsked = true;
        const nothing = parseYesNo(text) === false || /^(niente|nient'altro|non so|non saprei|basta)\b/i.test(norm(text));
        if (!nothing) rb.description = [rb.description ?? rb.reason, text.trim()].filter(Boolean).join(" — ").slice(0, 1000);
        return this.finish(ctx, rb, "");
      }
      case "plate": {
        const p = parsePlate(text);
        if (!p) return { text: t.badPlate };
        rb.plate = p;
        return this.finish(ctx, rb, "");
      }
      case "confirm": {
        if (yn === false) {
          rb.awaiting = "slot";
          return { text: `Va bene. ${t.offer(rb.serviceName!.toLowerCase(), rb.offer!.map((s) => s.label))}` };
        }
        if (yn !== true) return { text: "Mi conferma la prenotazione? Risponda sì o no." };
        const r = await executeTool(ctx, "book_appointment", {
          slot_id: rb.slotId, customer_name: rb.name, customer_first_name: rb.firstName, customer_last_name: rb.lastName, phone: rb.phone,
          vehicle_make: rb.make ?? undefined, vehicle_model: rb.model ?? undefined, plate: rb.plate,
        });
        if (!r.ok) {
          if (r.slot_taken) return this.offerSlots(ctx, rb, `${t.slotTaken} `);
          return { text: t.techFailure };
        }
        const veh = [rb.make, rb.model, rb.plate].filter(Boolean).join(" ");
        await this.summary(
          ctx,
          `${r.status === "confirmed" ? "Prenotato" : "Richiesta di prenotazione (da confermare)"}: ${r.service} ${r.when} per ${rb.name}, ${veh}.`,
          "booking",
        );
        Object.assign(rb, { flow: undefined, awaiting: "anything_else", offer: undefined });
        return {
          text: r.status === "confirmed"
            ? t.booked(String(r.service), String(r.when), (r.indicative_collection as string) ?? null)
            : t.bookedPending(String(r.service).toLowerCase(), String(r.when)),
        };
      }
      case "reason": {
        rb.reason = text.slice(0, 300);
        // Keep the first sentence too when the callback started from a request that was not understood.
        rb.description = (rb.description && rb.description !== text ? `${rb.description} — ${text}` : text).slice(0, 500);
        await this.summary(ctx, `Richiesta di richiamata: ${text.slice(0, 200)}`, "callback");
        return this.finish(ctx, rb, "");
      }
      case "location": {
        rb.location = text.slice(0, 300);
        return this.finish(ctx, rb, "");
      }
      case "price_callback":
      case "human_callback": {
        if (yn === false) {
          rb.awaiting = "anything_else";
          await this.summary(ctx, `${rb.reason ?? "Richiesta"} – il cliente non desidera essere richiamato.`, "other", "info");
          return { text: t.anythingElse };
        }
        if (yn === true) {
          rb.flow = "callback";
          return this.finish(ctx, rb, "");
        }
        return null;
      }
      case "verify_phone_confirm": {
        if (yn === true) rb.phone = ctx.callerNumber!;
        else {
          const p = parsePhone(text);
          if (!p) {
            rb.awaiting = "verify_phone";
            return { text: t.askVerifyPhone };
          }
          rb.phone = p;
        }
        rb.awaiting = "verify_plate";
        return { text: t.askVerifyPlate };
      }
      case "verify_phone": {
        const p = parsePhone(text);
        if (!p) return { text: t.badPhone };
        rb.phone = p;
        rb.awaiting = "verify_plate";
        return { text: t.askVerifyPlate };
      }
      case "verify_plate": {
        const p = parsePlate(text);
        if (!p) return { text: t.badPlate };
        rb.plate = p;
        const r = await executeTool(ctx, "find_my_appointment", { phone: rb.phone, plate: p });
        const appts = (r.appointments as { appointment_ref: string; description: string }[] | undefined) ?? [];
        if (!r.ok || !appts.length) {
          rb.awaiting = "human_callback";
          rb.reason = `Richiesta di ${rb.flow === "cancel" ? "disdetta" : "spostamento"}: appuntamento non trovato con i dati forniti`;
          return { text: t.notVerified };
        }
        const a = appts[0];
        rb.apptRef = a.appointment_ref;
        rb.apptLabel = a.description;
        if (rb.flow === "cancel") {
          rb.awaiting = "cancel_confirm";
          return { text: `${t.foundAppt(a.description)} ${t.askCancelConfirm}` };
        }
        const svc = services.find((s) => a.description.startsWith(s.name));
        rb.serviceCode = svc?.code;
        rb.serviceName = svc?.name;
        return this.offerSlots(ctx, rb, `${t.foundAppt(a.description)} ${t.askNewSlot} `);
      }
      case "cancel_confirm": {
        if (yn === true) {
          const r = await executeTool(ctx, "cancel_appointment", { appointment_ref: rb.apptRef });
          await this.summary(ctx, `Appuntamento annullato su richiesta del cliente (verificato con telefono e targa): ${rb.apptLabel}.`, "cancellation");
          Object.assign(rb, { flow: undefined, awaiting: "anything_else" });
          return { text: r.ok ? t.cancelled : t.techFailure };
        }
        if (yn === false) {
          Object.assign(rb, { flow: undefined, awaiting: "anything_else" });
          return { text: `Va bene, l'appuntamento resta confermato. ${t.anythingElse}` };
        }
        return { text: t.askCancelConfirm };
      }
      case "anything_else": {
        rb.awaiting = undefined;
        if (yn === false || detectIntent(text, false, false) === "goodbye") return { text: t.nothingElse, end: true };
        if (yn === true && norm(text).split(" ").length <= 2) return { text: "Mi dica pure." };
        return null; // treat as a new request
      }
      default:
        return null;
    }
  }
}
