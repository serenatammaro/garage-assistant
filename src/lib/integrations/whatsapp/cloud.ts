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
    const version = process.env.WHATSAPP_GRAPH_VERSION ?? "v21.0";
    const res = await this.fetchFn(`https://graph.facebook.com/${version}/${this.phoneNumberId}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: to.replace(/^\+/, ""), type: "text", text: { body } }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`WhatsApp Cloud API error ${res.status}`);
    const j = (await res.json()) as { messages?: { id: string }[] };
    return { providerMessageId: j.messages?.[0]?.id ?? "unknown" };
  }
}
