import type { WaAgentModeStore } from "./wa-store";
import { normalizePhone } from "./wa-store";
import { WaAgentModeError, type WaConnectionAgent, type WaContact, type WaSendJob } from "./wa-types";

export const WA_CONTACT_MEMORY_PROMPT_LIMIT = 12;
export const WA_CONTACT_MEMORY_PROMPT_CHARACTERS = 300;
export const WA_CONTACT_SUMMARY_PROMPT_CHARACTERS = 600;

export function waConnectionAgent(
  store: WaAgentModeStore | null,
  connectionId: string,
): WaConnectionAgent | null {
  if (!store) return null;
  try {
    return store.connectionAgent(connectionId);
  } catch {
    return null;
  }
}

export function waPhoneFromAuthorId(authorId: string): string | null {
  try {
    return normalizePhone(authorId.split("@")[0] ?? "");
  } catch {
    return null;
  }
}

export function waPhoneFromChannelId(platformChannelId: string): string | null {
  if (platformChannelId.endsWith("@g.us")) return null;
  return waPhoneFromAuthorId(platformChannelId);
}

export interface WaInboundGate {
  owner: WaConnectionAgent;
  contact: WaContact;
  wakeAgent: boolean;
  reason: "opted_out" | "blocked" | "paused" | null;
}

export function waInboundGate(
  store: WaAgentModeStore,
  owner: WaConnectionAgent,
  input: { phone: string; text: string; name?: string | null },
): WaInboundGate {
  const { contact, optedOut } = store.handleInboundText({
    agentId: owner.agentId,
    connectionId: owner.connectionId,
    phone: input.phone,
    text: input.text,
    name: input.name ?? null,
  });
  const reason = optedOut || contact.optInStatus === "opted_out" || contact.optInStatus === "denied"
    ? "opted_out"
    : contact.blocked
      ? "blocked"
      : contact.paused
        ? "paused"
        : null;
  return { owner, contact, wakeAgent: reason === null, reason };
}

export function waContactByPhone(
  store: WaAgentModeStore,
  owner: WaConnectionAgent,
  phone: string,
): WaContact | null {
  try {
    return store.contactByPhone(owner.agentId, owner.connectionId, phone);
  } catch {
    return null;
  }
}

export interface WaContactPromptContext {
  connectionId: string;
  contactId: string;
  mode: WaConnectionAgent["mode"];
  effectiveMode: WaConnectionAgent["mode"];
  optInStatus: WaContact["optInStatus"];
  paused: boolean;
  summary: string | null;
  memories: readonly { kind: string; content: string }[];
}

export function waContactPromptContext(
  store: WaAgentModeStore,
  owner: WaConnectionAgent,
  phone: string,
): WaContactPromptContext | null {
  const contact = waContactByPhone(store, owner, phone);
  if (!contact) return null;
  let memories: WaContactPromptContext["memories"] = [];
  try {
    memories = store
      .listMemories(owner.agentId, owner.connectionId, contact.contactId, WA_CONTACT_MEMORY_PROMPT_LIMIT)
      .map((memory) => ({
        kind: memory.kind,
        content: memory.content.slice(0, WA_CONTACT_MEMORY_PROMPT_CHARACTERS),
      }));
  } catch {
    memories = [];
  }
  return {
    connectionId: owner.connectionId,
    contactId: contact.contactId,
    mode: owner.mode,
    effectiveMode: store.effectiveMode(owner, contact),
    optInStatus: contact.optInStatus,
    paused: contact.paused,
    summary: contact.summary?.slice(0, WA_CONTACT_SUMMARY_PROMPT_CHARACTERS) ?? null,
    memories,
  };
}

export type WaFinalAnswerOutcome =
  | { status: "queued" | "awaiting_approval"; job: WaSendJob }
  | { status: "suppressed"; code: string };

export function waEnqueueFinalAnswer(
  store: WaAgentModeStore,
  owner: WaConnectionAgent,
  input: { phone: string; body: string; idempotencyKey: string; name?: string | null },
): WaFinalAnswerOutcome {
  try {
    const contact =
      waContactByPhone(store, owner, input.phone) ??
      store.upsertContact({
        connectionId: owner.connectionId,
        agentId: owner.agentId,
        phone: input.phone,
        name: input.name ?? null,
      });
    const job = store.enqueueSend({
      agentId: owner.agentId,
      connectionId: owner.connectionId,
      contactId: contact.contactId,
      body: input.body,
      idempotencyKey: input.idempotencyKey,
      proactive: false,
    });
    if (job.status === "awaiting_approval") return { status: "awaiting_approval", job };
    if (job.status === "queued" || job.status === "sending" || job.status === "sent")
      return { status: "queued", job };
    return { status: "suppressed", code: `job_${job.status}` };
  } catch (error) {
    if (error instanceof WaAgentModeError) return { status: "suppressed", code: error.code };
    throw error;
  }
}
