import type { Tenant } from "@/lib/tenants";
import type { ToolContext } from "./tools";

export interface AgentReply {
  text: string;
  /** Conversation can be closed (customer said goodbye). */
  end?: boolean;
}

export interface Agent {
  name: string;
  greeting(tenant: Tenant, channel: ToolContext["channel"]): Promise<string>;
  turn(ctx: ToolContext, text: string): Promise<AgentReply>;
}

export class AgentUnavailableError extends Error {}
