import { withOwnerName } from "./owner-name";
import { one, withTenant } from "@/lib/db";
import { getDict } from "@/i18n";
import { createCallback } from "@/lib/callbacks";
import { addEvent, addMessage, endInteraction, getInteraction, startInteraction, updateInteraction, type Channel } from "@/lib/history";
import { currentTenant } from "@/lib/tenants";
import { aiBudgetExceeded, alertLimitReachedOnce, recordUsage } from "@/lib/usage";
import { LlmAgent } from "./llm-agent";
import { RuleAgent } from "./rule-agent";
import { loadState, patchState, type ToolContext } from "./tools";
import { AgentUnavailableError, type Agent } from "./types";

/**
 * Channel-independent receptionist service. Phone, WhatsApp and web chat all call these
 * three functions; the business logic (and the tools it may use) is identical across channels.
 */

const t = getDict("it").agent;
const rules = new RuleAgent();
let llmFactory: () => Agent = () => new LlmAgent();

/** Tests: inject a fake LLM agent. */
export function setLlmAgentFactory(f: () => Agent) {
  llmFactory = f;
}

type CustomerChannel = Exclude<Channel, "system" | "manual">;

async function selectAgent(tenantId: string, interactionId: string): Promise<{ agent: Agent; simulateFailure: boolean }> {
  return withTenant(tenantId, async (tx) => {
    const tenant = await currentTenant(tx);
    const state = await loadState(tx, interactionId);
    const cfg = await one<{ provider: string; enabled: boolean }>(tx, "select provider, enabled from integration_configs where kind = 'ai'");
    const wantsLlm = cfg?.enabled && cfg.provider === "anthropic" && !!process.env.ANTHROPIC_API_KEY;
    if (tenant.settings.demo.fail_ai && !state.agent_fallback) return { agent: rules, simulateFailure: true };
    if (!wantsLlm || state.agent_fallback || state.agent === "rules") return { agent: rules, simulateFailure: false };
    if (await aiBudgetExceeded(tx)) {
      await addEvent(tx, interactionId, "usage.limit_reached", { fallback: "rules" });
      await alertLimitReachedOnce(tx);
      return { agent: rules, simulateFailure: false };
    }
    return { agent: llmFactory(), simulateFailure: false };
  });
}

export async function startConversation(input: {
  tenantId: string;
  channel: CustomerChannel;
  externalRef?: string | null;
  callerNumber?: string | null;
  threadKey?: string;
  isDemo?: boolean;
}) {
  return withTenant(input.tenantId, async (tx) => {
    const tenant = await currentTenant(tx);
    const it = await startInteraction(tx, { channel: input.channel, externalRef: input.externalRef, callerNumber: input.callerNumber, isDemo: input.isDemo ?? tenant.is_demo });
    const greeting = tenant.receptionist_enabled ? await rules.greeting(tenant, input.channel) : t.paused;
    if (input.threadKey) await patchState(tx, it.id, { thread: input.threadKey });
    await addMessage(tx, it.id, "assistant", greeting);
    if (!tenant.receptionist_enabled) {
      await updateInteraction(tx, it.id, { outcome: "incomplete", summary: "Assistente automatico in pausa: nessuna richiesta gestita." });
    }
    return { interactionId: it.id, greeting, paused: !tenant.receptionist_enabled };
  });
}

export async function handleCustomerMessage(input: { tenantId: string; interactionId: string; text: string }) {
  const text = input.text.trim().slice(0, 1500);
  const pre = await withTenant(input.tenantId, async (tx) => {
    const tenant = await currentTenant(tx);
    const it = await getInteraction(tx, input.interactionId);
    if (!it) throw new Error("Interaction not found");
    await addMessage(tx, it.id, "customer", text);
    return { tenant, it };
  });
  if (pre.it.ended_at) return { reply: t.nothingElse, end: true };
  if (!pre.tenant.receptionist_enabled) {
    await withTenant(input.tenantId, (tx) => addMessage(tx, input.interactionId, "assistant", t.paused));
    return { reply: t.paused, end: false };
  }
  if (!text) return { reply: t.didntUnderstand, end: false };

  const ctx: ToolContext = {
    tenantId: input.tenantId,
    interactionId: input.interactionId,
    channel: pre.it.channel as ToolContext["channel"],
    callerNumber: pre.it.caller_number,
  };
  const { agent, simulateFailure } = await selectAgent(input.tenantId, input.interactionId);
  let reply: { text: string; end?: boolean };
  try {
    if (simulateFailure) throw new AgentUnavailableError("Errore simulato del fornitore AI (demo)");
    reply = await agent.turn(ctx, text);
    if (agent.name === "rules") await withTenant(input.tenantId, (tx) => recordUsage(tx, "ai_request", 1, "rules"));
  } catch (e) {
    if (!(e instanceof AgentUnavailableError)) console.error("[receptionist] agent error", e);
    await withTenant(input.tenantId, async (tx) => {
      await addEvent(tx, input.interactionId, "ai.failed", { agent: agent.name, error: (e as Error).message.slice(0, 200) });
      await patchState(tx, input.interactionId, { agent_fallback: true });
      await updateInteraction(tx, input.interactionId, { agent: "rules" });
    });
    reply = await rules.startCallbackAfterFailure(ctx, text);
  }
  await withTenant(input.tenantId, async (tx) => {
    reply = { ...reply, text: withOwnerName(reply.text, (await currentTenant(tx)).settings.owner_name) };
    await addMessage(tx, input.interactionId, "assistant", reply.text);
    const it = await getInteraction(tx, input.interactionId);
    if (!it?.agent) await updateInteraction(tx, input.interactionId, { agent: agent.name });
  });
  if (reply.end) await endConversation({ tenantId: input.tenantId, interactionId: input.interactionId, reason: "completed" });
  return { reply: reply.text, end: !!reply.end };
}

export async function endConversation(input: { tenantId: string; interactionId: string; reason: "completed" | "hangup" | "disconnected" | "timeout" }) {
  return withTenant(input.tenantId, async (tx) => {
    const tenant = await currentTenant(tx);
    const it = await getInteraction(tx, input.interactionId);
    if (!it || it.ended_at) return it;
    if (input.reason !== "completed") await addEvent(tx, it.id, `call.${input.reason}`, {});
    const unfinished = !it.outcome;
    if (unfinished && input.reason !== "completed") {
      if (it.caller_number && tenant.settings.interrupted_call_callback && it.channel === "phone") {
        await createCallback(
          tx,
          { phone: it.caller_number, reason: t.interruptedCallback, channel: "phone", priority: "normal", interactionId: it.id, summary: it.summary },
          { type: "system" },
        );
      }
      await updateInteraction(tx, it.id, {
        outcome: "incomplete",
        summary: it.summary ?? (it.caller_number ? "Conversazione interrotta: creata richiesta di richiamata." : "Conversazione interrotta, numero non disponibile."),
      });
    } else if (unfinished) {
      await updateInteraction(tx, it.id, { outcome: "info", resolution_status: "resolved", summary: it.summary ?? "Conversazione conclusa senza richieste operative." });
    }
    const ended = await endInteraction(tx, it.id, "incomplete");
    if (it.channel === "phone" && ended?.duration_seconds != null) {
      await recordUsage(tx, "phone_minutes", Math.max(1, Math.ceil(ended.duration_seconds / 60)), "simulated");
    }
    return ended;
  });
}
