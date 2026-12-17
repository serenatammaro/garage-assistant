import type { MessageSender } from "../messaging";

/**
 * Meta WhatsApp Business Cloud API sender (Graph API).
 * STATUS: implemented, NOT verified against a real WhatsApp Business account.
 * Free-form text is only allowed inside the 24h customer-service window; outside it an
 * approved template is required (see INTEGRATIONS.md).
 */
export class WhatsAppCloudSender implements MessageSender {
  channel = "whatsapp" as const;
  provider = "whatsapp-cloud";
  simulated = false;
  constructor(private phoneNumberId: string, private accessToken: string, private fetchFn: typeof fetch = fetch) {}

  async send(to: string, body: string) {
    const version = process.env.WHATSAPP_GRAPH_VERSION ?? "v23.0";
    const res = await this.fetchFn(`https://graph.facebook.com/${version}/${this.phoneNumberId}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: to.replace(/^\+/, ""), type: "text", text: { body } }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      // Surface Meta's error (e.g. 131030 "recipient not in allowed list" on test numbers); never the token.
      const err = (await res.json().catch(() => null)) as { error?: { code?: number; message?: string } } | null;
      const detail = err?.error ? ` (${err.error.code ?? "?"}: ${String(err.error.message ?? "").slice(0, 160)})` : "";
      throw new Error(`WhatsApp Cloud API error ${res.status}${detail}`);
    }
    const j = (await res.json()) as { messages?: { id: string }[] };
    return { providerMessageId: j.messages?.[0]?.id ?? "unknown" };
  }
}
