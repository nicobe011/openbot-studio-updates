import { Effect } from "effect";
import type { MessagingPostFailure } from "../backend/messaging/messaging-threads";
import type { WaAgentModeStore } from "../backend/whatsapp-agent-mode/wa-store";
import type { WaFollowupWake, WaSendJob } from "../backend/whatsapp-agent-mode/wa-types";

export type WaAgentModePostResult = { posted: true } | { failure: MessagingPostFailure; code?: string; error?: string };

export type WaAgentModePresence = (
  connectionId: string,
  placeId: string,
  state: "composing" | "paused",
) => Effect.Effect<void>;

export type WaAgentModePost = (
  connectionId: string,
  placeId: string,
  markdown: string,
) => Effect.Effect<WaAgentModePostResult>;

export interface WaAgentModeDispatcher {
  start(): void;
  stop(): void;
  tick(): Promise<void>;
}

const TICK_MS = 5_000;
const CLAIM_LIMIT = 20;
const PRESENCE_TIMEOUT_MS = 3_000;
export const WA_TRANSIENT_MAX_ATTEMPTS = 50;

/**
 * Adapter failures that definitively did not deliver: the job fails instead
 * of sitting in "uncertain" forever. "not_confirmed" is NOT here: the
 * message may have arrived, so it stays uncertain and is never resent.
 */
export const WA_DEFINITIVE_POST_FAILURES: ReadonlySet<string> = new Set([
  "place_not_allowed",
  "place_read_only",
  "no_account",
  "refused",
]);

/** Adapter failures worth retrying with backoff (connection down, not linked). */
export const WA_TRANSIENT_POST_FAILURES: ReadonlySet<string> = new Set([
  "not_connected",
  "not_linked",
  "not-running",
  "gone",
]);

/** PT messages for dispatcher last_error codes (UI maps via wa-errors.ts). */
export const WA_DISPATCH_ERROR_MESSAGES_PT: Record<string, string> = {
  place_not_allowed: "Este contato não está liberado para envio neste número.",
  place_read_only: "Este contato está somente leitura neste número.",
  no_account: "Este número não tem conta de WhatsApp. Confira o telefone do contato.",
  refused: "O WhatsApp recusou a mensagem; ela não foi entregue.",
  not_connected: "O WhatsApp não está conectado neste número agora.",
  not_linked: "Este número não está vinculado ao WhatsApp.",
  whatsapp_connection_gone: "A conexão de WhatsApp não existe mais ou está desativada.",
  whatsapp_connection_not_running: "A conexão de WhatsApp não está ativa agora.",
  whatsapp_connection_refused: "O WhatsApp recusou a mensagem; ela não foi entregue.",
  whatsapp_post_unconfirmed: "O WhatsApp não confirmou o envio; confira a conversa antes de reenviar.",
  contact_missing: "Este contato não existe mais.",
};

function failureCode(error: unknown): string | null {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  for (const code of [...WA_DEFINITIVE_POST_FAILURES, ...WA_TRANSIENT_POST_FAILURES, "not_confirmed"])
    if (message === code || message.includes(code)) return code;
  return null;
}

export type WaFollowupWakeResult = "queued" | "duplicate" | "busy";

export function createWaAgentModeDispatcher(options: {
  store: WaAgentModeStore;
  post: WaAgentModePost;
  presence?: WaAgentModePresence;
  warn: (message: string, detail: Record<string, unknown>) => void;
  /** Wakes the specialist in the contact conversation for a no-text follow-up. */
  wake?: (wake: WaFollowupWake) => Promise<WaFollowupWakeResult>;
  notifyApproval?: (job: WaSendJob, contactName: string) => void;
  now?: () => number;
}): WaAgentModeDispatcher {
  const { store, post, presence, warn, wake, notifyApproval } = options;
  const now = options.now ?? Date.now;
  const notifiedApprovals = new Set<string>();
  let timer: ReturnType<typeof setInterval> | null = null;
  let running = false;

  const composingJobs = new Map<string, { connectionId: string; placeId: string; notBefore: string }>();

  async function sendPresence(connectionId: string, placeId: string, state: "composing" | "paused"): Promise<void> {
    if (!presence) return;
    try {
      await Effect.runPromise(
        presence(connectionId, placeId, state).pipe(
          Effect.timeout(PRESENCE_TIMEOUT_MS),
          Effect.catch(() => Effect.void),
        ),
      );
    } catch {
      return;
    }
  }

  async function paused(job: WaSendJob, placeId: string): Promise<void> {
    composingJobs.delete(job.jobId);
    if (job.typingSeconds <= 0) return;
    await sendPresence(job.connectionId, placeId, "paused");
  }

  function typingGateOpen(job: WaSendJob): string | null {
    try {
      const owner = store.connectionAgent(job.connectionId);
      if (!owner || owner.agentId !== job.agentId) return null;
      const contact = store.contact(job.contactId);
      if (
        contact.blocked ||
        contact.paused ||
        contact.optInStatus === "opted_out" ||
        contact.optInStatus === "denied" ||
        store.effectiveMode(owner, contact) === "manual"
      )
        return null;
      return contact.jid ?? `${contact.phone}@s.whatsapp.net`;
    } catch {
      return null;
    }
  }

  async function composing(): Promise<void> {
    if (!presence) return;
    const at = now();
    const active = new Set<string>();
    for (const job of store.listJobs({ status: "queued", limit: 200 })) {
      if (job.typingSeconds <= 0) continue;
      const due = Date.parse(job.notBefore);
      if (at < due - job.typingSeconds * 1000 || at >= due) continue;
      const placeId = typingGateOpen(job);
      if (!placeId) continue;
      active.add(job.jobId);
      composingJobs.set(job.jobId, { connectionId: job.connectionId, placeId, notBefore: job.notBefore });
      await sendPresence(job.connectionId, placeId, "composing");
    }
    await reconcileComposing(active, false);
  }

  async function reconcileComposing(active: ReadonlySet<string>, afterClaim: boolean): Promise<void> {
    if (!presence) return;
    const at = now();
    for (const [jobId, tracked] of [...composingJobs]) {
      if (active.has(jobId)) continue;
      let current: WaSendJob | null = null;
      try {
        current = store.job(jobId);
      } catch {
        current = null;
      }
      const due = current ? Date.parse(current.notBefore) : 0;
      const stillTyping =
        current?.status === "queued" &&
        typingGateOpen(current) !== null &&
        current.notBefore === tracked.notBefore &&
        at >= due - current.typingSeconds * 1000 &&
        at < due;
      if (stillTyping) continue;
      if (!afterClaim && current?.status === "queued" && at >= due && current.notBefore === tracked.notBefore) continue;
      composingJobs.delete(jobId);
      await sendPresence(tracked.connectionId, tracked.placeId, "paused");
    }
  }

  async function deliver(job: WaSendJob): Promise<void> {
    let contact: ReturnType<WaAgentModeStore["contact"]>;
    try {
      contact = store.contact(job.contactId);
    } catch (error) {
      store.completeJob(job.jobId, "failed", error instanceof Error ? error.message : "contact_missing");
      return;
    }
    const placeId = contact.jid ?? `${contact.phone}@s.whatsapp.net`;
    let result: WaAgentModePostResult;
    try {
      result = await Effect.runPromise(post(job.connectionId, placeId, job.body));
    } catch (error) {
      await paused(job, placeId);
      const code = failureCode(error);
      if (code !== null && WA_DEFINITIVE_POST_FAILURES.has(code)) {
        store.completeJob(job.jobId, "failed", code);
        return;
      }
      if (code !== null && WA_TRANSIENT_POST_FAILURES.has(code)) {
        store.retryJob(job.jobId, code, WA_TRANSIENT_MAX_ATTEMPTS);
        return;
      }
      store.completeJob(job.jobId, "uncertain", error instanceof Error ? error.message : "post_failed_unknown");
      return;
    }
    await paused(job, placeId);
    if ("posted" in result) {
      store.completeJob(job.jobId, "sent");
      return;
    }
    const code = result.code ?? failureCode(result.error ?? "");
    if (code !== null && WA_DEFINITIVE_POST_FAILURES.has(code)) {
      store.completeJob(job.jobId, "failed", code);
      return;
    }
    if (code !== null && WA_TRANSIENT_POST_FAILURES.has(code)) {
      store.retryJob(job.jobId, code, WA_TRANSIENT_MAX_ATTEMPTS);
      return;
    }
    if (result.failure === "refused") {
      store.completeJob(job.jobId, "failed", "whatsapp_connection_refused");
      return;
    }
    if (result.failure === "not-running" || result.failure === "gone") {
      store.retryJob(job.jobId, `whatsapp_connection_${result.failure}`, WA_TRANSIENT_MAX_ATTEMPTS);
      return;
    }
    // "unknown" without a definitive code: delivery is unconfirmed, never resent.
    store.completeJob(job.jobId, "uncertain", "whatsapp_post_unconfirmed");
  }

  async function tick(): Promise<void> {
    if (running) return;
    running = true;
    try {
      const { wakes } = store.processDueFollowups(CLAIM_LIMIT);
      for (const due of wakes) {
        if (!wake) {
          warn("Follow-up sem texto venceu, mas nenhum mecanismo de acordar o especialista está ligado.", {
            contactId: due.contactId,
          });
          continue;
        }
        try {
          const result = await wake(due);
          if (result === "busy") {
            warn("Especialista ocupado no follow-up sem texto; tenta de novo no próximo ciclo.", {
              contactId: due.contactId,
            });
            continue;
          }
          store.completeFollowupWake(due);
        } catch (error) {
          warn("Não foi possível acordar o especialista no follow-up sem texto; tenta de novo no próximo ciclo.", {
            contactId: due.contactId,
            error: error instanceof Error ? error.name : "unknown",
          });
        }
      }
      if (notifyApproval) {
        const awaiting = store.listJobs({ status: "awaiting_approval", limit: 100 });
        const awaitingIds = new Set(awaiting.map((job) => job.jobId));
        for (const jobId of notifiedApprovals) if (!awaitingIds.has(jobId)) notifiedApprovals.delete(jobId);
        for (const job of awaiting) {
          if (notifiedApprovals.has(job.jobId)) continue;
          notifiedApprovals.add(job.jobId);
          let contactName = job.contactId;
          try {
            const contact = store.contact(job.contactId);
            contactName = contact.name ?? contact.phone;
          } catch {
            contactName = job.contactId;
          }
          notifyApproval(job, contactName);
        }
      }
      await composing();
      store.processRunningCampaigns(CLAIM_LIMIT);
      for (const job of store.claimDueJobs(CLAIM_LIMIT)) await deliver(job);
      await reconcileComposing(new Set(), true);
    } catch (error) {
      warn("WhatsApp Agent Mode dispatch failed.", {
        error: error instanceof Error ? error.name : "unknown",
      });
    } finally {
      running = false;
    }
  }

  return {
    start() {
      if (timer) return;
      timer = setInterval(() => void tick(), TICK_MS);
      timer.unref?.();
      void tick();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
    tick,
  };
}
