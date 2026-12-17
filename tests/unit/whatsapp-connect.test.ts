import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { withTenant, one } from "@/lib/db";
import { handleWhatsAppWebhook } from "@/lib/integrations/whatsapp/webhook";
import { connectWhatsApp, disconnectWhatsApp, numberUsedElsewhere, whatsAppStatus } from "@/lib/integrations/whatsapp/connect";
import { freshDemo } from "./helpers";

let tenantId: string;
let otherTenantId: string;
const PNID = "123456789012345";
const TOKEN = "EAAtestTOKEN-not-real-0123456789";

const inbound = (id: string, from: string, body: string, pnid = PNID) => ({
  object: "whatsapp_business_account",
  entry: [{ changes: [{ value: { metadata: { phone_number_id: pnid }, messages: [{ id, from, type: "text", text: { body } }] } }] }],
});

describe("WhatsApp Cloud API connection (Meta HTTP mocked)", () => {
  beforeEach(async () => {
    ({ tenantId, otherTenantId } = await freshDemo());
  });
  afterEach(() => vi.unstubAllGlobals());

  it("stores the token encrypted, routes inbound messages by phone_number_id and replies through the Graph API", async () => {
    await withTenant(tenantId, (tx) => connectWhatsApp(tx, { phoneNumberId: PNID, accessToken: TOKEN }));
    const raw = await withTenant(tenantId, (tx) => one<{ secrets_encrypted: string; config: unknown }>(tx, "select secrets_encrypted, config from integration_configs where kind = 'whatsapp'"));
    expect(raw!.secrets_encrypted).not.toContain(TOKEN);
    expect(JSON.stringify(raw!.config)).not.toContain(TOKEN);
    expect((await withTenant(tenantId, (tx) => whatsAppStatus(tx))).connected).toBe(true);

    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ messages: [{ id: "wamid.out1" }] }), { status: 200 });
    }));
    const r = await handleWhatsAppWebhook(inbound("wamid.in1", "393401234567", "A che ora aprite?"));
    expect(r.processed).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain(`/${PNID}/messages`);
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe(`Bearer ${TOKEN}`);
    const sent = JSON.parse(String(calls[0].init.body));
    expect(sent.to).toBe("393401234567");
    expect(sent.text.body).toMatch(/assistente virtuale/);
    const out = await withTenant(tenantId, (tx) => one<{ status: string; provider: string }>(tx, "select status, provider from outbound_messages order by created_at desc limit 1"));
    expect(out).toMatchObject({ status: "sent", provider: "whatsapp-cloud" });
  });

  it("records Meta errors (e.g. recipient not allowed on a test number) without leaking the token", async () => {
    await withTenant(tenantId, (tx) => connectWhatsApp(tx, { phoneNumberId: PNID, accessToken: TOKEN }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: 131030, message: "Recipient phone number not in allowed list" } }), { status: 400 })));
    const r = await handleWhatsAppWebhook(inbound("wamid.in2", "393401234567", "ciao"));
    expect(r.processed).toBe(1);
    const ev = await withTenant(tenantId, (tx) => one<{ detail: { error: string } }>(tx, "select detail from interaction_events where type = 'whatsapp.reply_failed' order by created_at desc limit 1"));
    expect(ev!.detail.error).toMatch(/131030/);
    expect(ev!.detail.error).not.toContain(TOKEN);
  });

  it("messages for an unknown phone_number_id are ignored", async () => {
    const r = await handleWhatsAppWebhook(inbound("wamid.in3", "393401234567", "ciao", "999999999999"));
    expect(r.processed).toBe(0);
  });

  it("a number can be connected to one workshop only; disconnect returns to the simulator", async () => {
    await withTenant(tenantId, (tx) => connectWhatsApp(tx, { phoneNumberId: PNID, accessToken: TOKEN }));
    expect(await numberUsedElsewhere(PNID, otherTenantId)).toBe(true);
    await expect(withTenant(otherTenantId, (tx) => connectWhatsApp(tx, { phoneNumberId: PNID, accessToken: TOKEN }))).rejects.toThrow();
    await withTenant(tenantId, (tx) => disconnectWhatsApp(tx));
    const st = await withTenant(tenantId, (tx) => whatsAppStatus(tx));
    expect(st.connected).toBe(false);
    expect(await numberUsedElsewhere(PNID, otherTenantId)).toBe(false);
  });

  it("rejects malformed connection data", async () => {
    await expect(withTenant(tenantId, (tx) => connectWhatsApp(tx, { phoneNumberId: "abc", accessToken: TOKEN }))).rejects.toThrow();
    await expect(withTenant(tenantId, (tx) => connectWhatsApp(tx, { phoneNumberId: PNID, accessToken: "short" }))).rejects.toThrow();
  });
});

describe("demo simulator safety", () => {
  beforeEach(async () => {
    ({ tenantId } = await freshDemo());
  });
  afterEach(() => vi.unstubAllGlobals());

  it("simulator messages never reach Meta even when a real number is connected", async () => {
    await withTenant(tenantId, (tx) => connectWhatsApp(tx, { phoneNumberId: PNID, accessToken: TOKEN }));
    const fetchSpy = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    const { DEMO_SLUG } = await import("@/lib/demo/seed");
    const r = await handleWhatsAppWebhook(inbound("wamid.sim1", "393381112222", "ciao", `demo:${DEMO_SLUG}`));
    expect(r.processed).toBe(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    const out = await withTenant(tenantId, (tx) => one<{ status: string }>(tx, "select status from outbound_messages order by created_at desc limit 1"));
    expect(out!.status).toBe("simulated");
  });
});

describe("demo workshop recipient allowlist", () => {
  beforeEach(async () => {
    ({ tenantId } = await freshDemo());
  });
  afterEach(() => vi.unstubAllGlobals());

  it("owner alerts to the fictional demo number stay simulated; an enabled number gets the real message", async () => {
    const { notifyOwner } = await import("@/lib/notifications");
    const { allowRecipient } = await import("@/lib/integrations/whatsapp/connect");
    const { updateTenantSettings } = await import("@/lib/tenants");
    await withTenant(tenantId, (tx) => connectWhatsApp(tx, { phoneNumberId: PNID, accessToken: TOKEN }));
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ messages: [{ id: "wamid.x" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);

    await withTenant(tenantId, (tx) => notifyOwner(tx, { kind: "urgent", title: "Prova", body: "demo" }));
    expect(fetchSpy).not.toHaveBeenCalled();

    await withTenant(tenantId, async (tx) => {
      await updateTenantSettings(tx, (s) => ({ ...s, notifications: { ...s.notifications, owner_phone: "+393409998877", preferred_channel: "whatsapp" } }));
      await allowRecipient(tx, "+393409998877");
    });
    await withTenant(tenantId, (tx) => notifyOwner(tx, { kind: "urgent", title: "Prova", body: "reale" }));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    // reconnecting (e.g. new 24h token) keeps the allowlist
    await withTenant(tenantId, (tx) => connectWhatsApp(tx, { phoneNumberId: PNID, accessToken: TOKEN + "2" }));
    expect((await withTenant(tenantId, (tx) => whatsAppStatus(tx))).allowedRecipients).toEqual(["+393409998877"]);
  });
});
