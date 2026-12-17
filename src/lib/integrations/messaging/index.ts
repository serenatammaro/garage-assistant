import crypto from "node:crypto";
import { one, type Queryable } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import type { Tenant } from "@/lib/tenants";
import { recordUsage } from "@/lib/usage";
import { WhatsAppCloudSender } from "../whatsapp/cloud";

export type MessageChannel = "whatsapp" | "sms" | "email";

export interface MessageSender {
  channel: MessageChannel;
  provider: string;
  simulated: boolean;
  send(to: string, body: string): Promise<{ providerMessageId: string }>;
}

export class SendError extends Error {}

/** SIMULATED sender: records the message in outbound_messages; can be told to fail. */
class MockSender implements MessageSender {
  simulated = true;
  provider: string;
  constructor(public channel: MessageChannel, private failing: boolean) {
    this.provider = `mock-${channel}`;
  }
  async send() {
    if (this.failing) throw new SendError(`Invio ${this.channel} non riuscito (errore simulato)`);
    return { providerMessageId: `sim_${crypto.randomUUID()}` };
  }
}

export interface SendOpts {
  forceFail?: boolean;
  /** Traffic from the demo simulator: never leaves the server, even if a real WhatsApp is connected. */
  simulatedOnly?: boolean;
  /** Reply to a real inbound message from this same number (the person wrote to us first). */
  replyToInbound?: boolean;
  /** Recipient, used for the demo-tenant allowlist. */
  to?: string;
}

export async function getSender(
  tx: Queryable,
  tenant: Tenant,
  channel: MessageChannel,
  opts: SendOpts = {},
): Promise<MessageSender> {
  const demo = tenant.settings.demo;
  if (channel === "whatsapp" && opts.simulatedOnly) return new MockSender("whatsapp", demo.fail_whatsapp || !!opts.forceFail);
  if (channel === "whatsapp") {
    const cfg = await one<{ enabled: boolean; provider: string; config: Record<string, string>; secrets_encrypted: string | null }>(
      tx,
      "select enabled, provider, config, secrets_encrypted from integration_configs where kind = 'whatsapp'",
    );
    if (cfg?.enabled && cfg.provider === "cloud_api") {
      // Demo workshops hold fictional numbers: real sends only to numbers the owner enabled, or as replies.
      const allowed = ((cfg.config as unknown as { allowedRecipients?: string[] }).allowedRecipients ?? []);
      if (tenant.is_demo && !opts.replyToInbound && !(opts.to && allowed.includes(opts.to))) {
        return new MockSender("whatsapp", demo.fail_whatsapp || !!opts.forceFail);
      }
      const s = decryptSecret(cfg.secrets_encrypted);
      return new WhatsAppCloudSender(cfg.config.phoneNumberId ?? "", s.accessToken ?? "");
    }
    return new MockSender("whatsapp", demo.fail_whatsapp || !!opts.forceFail);
  }
  // Real SMS (e.g. Twilio) and email (e.g. SMTP / Resend) senders: not implemented yet — see INTEGRATIONS.md
  return new MockSender(channel, !!opts.forceFail);
}

/** Send and record a message. Never throws: returns ok=false with the error recorded. */
export async function sendMessage(
  tx: Queryable,
  tenant: Tenant,
  channel: MessageChannel,
  to: string,
  body: string,
  opts: SendOpts = {},
): Promise<{ ok: boolean; error?: string; simulated: boolean; provider: string }> {
  const sender = await getSender(tx, tenant, channel, { ...opts, to });
  try {
    const { providerMessageId } = await sender.send(to, body);
    await tx.query(
      `insert into outbound_messages (tenant_id, channel, provider, recipient, body, status, provider_message_id)
       values (app_current_tenant(), $1, $2, $3, $4, $5, $6)`,
      [channel, sender.provider, to, body, sender.simulated ? "simulated" : "sent", providerMessageId],
    );
    await recordUsage(tx, channel === "whatsapp" ? "whatsapp_message" : channel, 1, sender.provider);
    return { ok: true, simulated: sender.simulated, provider: sender.provider };
  } catch (e) {
    const error = (e as Error).message;
    await tx.query(
      `insert into outbound_messages (tenant_id, channel, provider, recipient, body, status, error)
       values (app_current_tenant(), $1, $2, $3, $4, 'failed', $5)`,
      [channel, sender.provider, to, body, error],
    );
    return { ok: false, error, simulated: sender.simulated, provider: sender.provider };
  }
}
