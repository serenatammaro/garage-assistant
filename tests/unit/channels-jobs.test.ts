import { describe, it, expect, beforeEach, vi } from "vitest";
import { DateTime } from "luxon";
import { withTenant, withSystem } from "@/lib/db";
import { hmacSha256Hex } from "@/lib/crypto";
import { handleWhatsAppWebhook, verifySignature } from "@/lib/integrations/whatsapp/webhook";
import { handleCallEvent } from "@/lib/integrations/telephony";
import { runCallbackSummary } from "@/lib/jobs";
import { createCallback } from "@/lib/callbacks";
import { getAnalytics } from "@/lib/analytics";
import { resetDemoData, DEMO_SLUG } from "@/lib/demo/seed";
import { signSession, verifySession } from "@/lib/auth";
import { GoogleCalendar } from "@/lib/integrations/calendar/google";
import { CalendarUnavailableError } from "@/lib/integrations/calendar";
import { updateTenantSettings } from "@/lib/tenants";
import { freshDemo } from "./helpers";

let tenantId: string;
const wa = (id: string, from: string, body: string) => ({
  object: "whatsapp_business_account",
  entry: [{ changes: [{ value: { metadata: { phone_number_id: `demo:${DEMO_SLUG}` }, messages: [{ id, from, type: "text", text: { body } }] } }] }],
});

describe("channels, jobs and history", () => {
  beforeEach(async () => {
    ({ tenantId } = await freshDemo());
  });

  it("verifies WhatsApp webhook signatures", () => {
    const body = JSON.stringify({ a: 1 });
    expect(verifySignature(body, `sha256=${hmacSha256Hex("demo-app-secret", body)}`)).toBe(true);
    expect(verifySignature(body, `sha256=${hmacSha256Hex("wrong", body)}`)).toBe(false);
    expect(verifySignature(body, null)).toBe(false);
  });

  it("WhatsApp: duplicate webhook deliveries are processed once", async () => {
    const r1 = await handleWhatsAppWebhook(wa("wamid.1", "393381112222", "Che orari fate?"));
    const r2 = await handleWhatsAppWebhook(wa("wamid.1", "393381112222", "Che orari fate?"));
    expect(r1.processed).toBe(1);
    expect(r2.duplicates).toBe(1);
    expect(r1.replies[0].text).toMatch(/assistente virtuale automatico/);
    const n = await withTenant(tenantId, (tx) => tx.query("select * from interactions where channel = 'whatsapp' and caller_number = '+393381112222'"));
    expect(n).toHaveLength(1);
  });

  it("WhatsApp: messages from the same sender continue the same conversation", async () => {
    await handleWhatsAppWebhook(wa("wamid.a", "393381113333", "Vorrei prenotare un cambio olio"));
    const r = await handleWhatsAppWebhook(wa("wamid.b", "393381113333", "1"));
    expect(r.replies[0].text).toMatch(/nome e cognome/);
  });

  it("WhatsApp provider failure is recorded, not thrown", async () => {
    await withTenant(tenantId, (tx) => updateTenantSettings(tx, (s) => ({ ...s, demo: { ...s.demo, fail_whatsapp: true } })));
    await handleWhatsAppWebhook(wa("wamid.f", "393381114444", "ciao"));
    const failed = await withTenant(tenantId, (tx) => tx.query("select * from outbound_messages where status = 'failed'"));
    expect(failed.length).toBe(1);
    const ev = await withTenant(tenantId, (tx) => tx.query("select * from interaction_events where type = 'whatsapp.reply_failed'"));
    expect(ev.length).toBe(1);
  });

  it("telephony: duplicate events ignored, low-confidence audio asks to repeat, hang-up closes the call", async () => {
    const base = { call_id: "call-1", tenant_slug: DEMO_SLUG };
    const s = await handleCallEvent({ ...base, type: "call.started", event_id: "e1", caller_number: "+393471230000" });
    expect(s.say).toMatch(/assistente virtuale/);
    expect((await handleCallEvent({ ...base, type: "call.started", event_id: "e1" })).duplicate).toBe(true);
    const low = await handleCallEvent({ ...base, type: "call.transcript", event_id: "e2", text: "brrr", confidence: 0.2 });
    expect(low.say).toMatch(/linea è disturbata/);
    await handleCallEvent({ ...base, type: "call.ended", event_id: "e3", reason: "hangup" });
    const it = await withTenant(tenantId, async (tx) => (await tx.query<Record<string, any>>("select * from interactions where external_ref = 'call-1'"))[0]);
    expect(it.ended_at).toBeTruthy();
    expect(it.outcome).toBe("incomplete");
  });

  it("scheduled callback summary is sent once at the configured time, urgent excluded", async () => {
    await withTenant(tenantId, async (tx) => {
      await createCallback(tx, { phone: "+393330000555", reason: "Info revisione", channel: "phone" }, { type: "system" });
      await createCallback(tx, { phone: "+393330000556", reason: "Urgente", channel: "phone", priority: "urgent" }, { type: "system" });
    });
    const at1405 = DateTime.now().setZone("Europe/Rome").set({ hour: 14, minute: 5 }).toUTC();
    const at1300 = at1405.minus({ hours: 1, minutes: 5 });
    expect(await runCallbackSummary(tenantId, at1300)).toEqual([]);
    expect(await runCallbackSummary(tenantId, at1405)).toEqual(["14:00"]);
    expect(await runCallbackSummary(tenantId, at1405)).toEqual([]);
    const n = await withTenant(tenantId, (tx) => tx.query<{ body: string }>("select body from notifications where kind = 'summary' and channel = 'dashboard'"));
    expect(n).toHaveLength(1);
    expect(n[0].body).toMatch(/Info revisione/);
    expect(n[0].body).not.toMatch(/Urgente/);
  });

  it("interaction history is complete for a WhatsApp booking (messages, events, links)", async () => {
    for (const [i, t] of ["Devo fare un cambio olio", "1", "Gino", "Neri", "si", "Opel Corsa", "si"].entries())
      await handleWhatsAppWebhook(wa(`wamid.h${i}`, "393381115555", t));
    const it = await withTenant(tenantId, async (tx) => (await tx.query<Record<string, any>>("select * from interactions where caller_number = '+393381115555'"))[0]);
    expect(it.outcome).toBe("booked");
    expect(it.customer_id).toBeTruthy();
    expect(it.appointment_id).toBeTruthy();
    expect(it.summary).toMatch(/Cambio olio/);
    const msgs = await withTenant(tenantId, (tx) => tx.query("select * from interaction_messages where interaction_id = $1", [it.id]));
    expect(msgs.length).toBeGreaterThanOrEqual(12);
    const audit = await withTenant(tenantId, (tx) => tx.query("select * from audit_log where action = 'appointment.created' and entity_id = $1", [it.appointment_id]));
    expect(audit).toHaveLength(1);
  });

  it("analytics separates measured, estimated and demo data", async () => {
    const a = await withTenant(tenantId, (tx) => getAnalytics(tx, "month"));
    expect(a.containsDemoData).toBe(true);
    expect(a.measured.totalInteractions).toBeGreaterThan(0);
    expect(a.estimated).toHaveProperty("costEur");
  });

  it("demo reset restores a clean dataset", async () => {
    await withTenant(tenantId, (tx) => createCallback(tx, { phone: "+393330000999", reason: "temp", channel: "web" }, { type: "system" }));
    await resetDemoData();
    const n = await withSystem((tx) => tx.query("select * from callbacks where phone = '+393330000999'"));
    expect(n).toHaveLength(0);
    const t = await withSystem((tx) => tx.query("select * from tenants where is_demo"));
    expect(t).toHaveLength(2);
  });

  it("session tokens are tamper-proof and expire", () => {
    const tok = signSession("u1", "t1");
    expect(verifySession(tok)).toMatchObject({ u: "u1", t: "t1" });
    const [p, s] = tok.split(".");
    const forged = Buffer.from(JSON.stringify({ u: "u1", t: "OTHER", exp: 9e9 })).toString("base64url");
    expect(verifySession(`${forged}.${s}`)).toBeNull();
    expect(verifySession(signSession("u1", "t1", 1))).toBeNull();
    expect(p).toBeTruthy();
  });

  it("Google Calendar adapter: freeBusy parsing and failure mapping (mocked HTTP)", async () => {
    const fetchOk = vi.fn(async (url: string) => {
      if (String(url).includes("oauth2")) return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }));
      return new Response(JSON.stringify({ calendars: { primary: { busy: [{ start: "2026-12-18T09:00:00Z", end: "2026-12-18T10:00:00Z" }] } } }));
    });
    const g = new GoogleCalendar({ calendarId: "primary", clientId: "x", clientSecret: "y", refreshToken: "z" }, fetchOk as never);
    expect(await g.getBusy({} as never, "2026-12-18T00:00:00Z", "2026-12-19T00:00:00Z")).toHaveLength(1);
    const g2 = new GoogleCalendar({ calendarId: "primary", clientId: "x", clientSecret: "y", refreshToken: "z" }, (async () => new Response("no", { status: 500 })) as never);
    await expect(g2.getBusy({} as never, "a", "b")).rejects.toBeInstanceOf(CalendarUnavailableError);
  });
});
