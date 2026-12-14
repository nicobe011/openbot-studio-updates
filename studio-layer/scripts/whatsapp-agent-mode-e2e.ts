import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  isWaAgentModeActivityList,
  isWaAgentModeConnectionAgent,
  isWaAgentModeConnectionAgentInput,
  isWaAgentModeContact,
  isWaAgentModeContactInput,
  isWaAgentModeDeleteContactsInput,
  isWaAgentModeDeleteContactsResult,
  isWaAgentModeSendJobList,
  isWaAgentModeUpdateContactInput,
} from "@openbot/contracts/ipc";
import {
  WHATSAPP_AGENT_MODE_CODECS,
  WHATSAPP_AGENT_MODE_ROUTES,
} from "@openbot/contracts/team-protocol/whatsapp-agent-mode-v1";
import type { WAMessage } from "@openbot/whatsapp/baileys";
import { Effect } from "effect";
import {
  waEffectiveMode as waUiEffectiveMode,
  whatsappAttentionCount,
} from "../packages/ui/src/features/whatsapp-agent-mode/wa-model";
import { deliveryPromptInput, WHATSAPP_BRIDGE_MARKER } from "../src/backend/agent/delivery-content";
import { handleWhatsAppAgentTool, WHATSAPP_AGENT_TOOL_NAMES } from "../src/backend/agent/whatsapp-agent-tools";
import { messagingPromptText } from "../src/backend/messaging/messaging-prompt";
import { MessagingStore } from "../src/backend/messaging/messaging-store";
import { WhatsAppChatState } from "../src/backend/messaging/whatsapp/whatsapp-chats";
import { freshUpsert, whatsAppInbound } from "../src/backend/messaging/whatsapp/whatsapp-events";
import { senderDecision } from "../src/backend/messaging/whatsapp/whatsapp-senders";
import {
  whatsAppSpecialistMemories,
  whatsAppSpecialistProfile,
  whatsAppSpecialistRename,
} from "../src/backend/messaging/whatsapp/whatsapp-specialist";
import { LATEST_SCHEMA_VERSION, migrateOpenBotDatabase } from "../src/backend/openbot-database-schema";
import {
  waEnqueueFinalAnswer,
  waInboundGate,
  waPhoneFromAuthorId,
  waPhoneFromChannelId,
} from "../src/backend/whatsapp-agent-mode/wa-gating";
import {
  chooseTiming,
  deleteWaAgentData,
  isOptOutText,
  normalizePhone,
  WaAgentModeStore,
  waDayBounds,
} from "../src/backend/whatsapp-agent-mode/wa-store";
import { WaAgentModeError, waEffectiveMode } from "../src/backend/whatsapp-agent-mode/wa-types";
import {
  parseWaAgentModeConnectionAgent,
  parseWaAgentModeContact,
  parseWaAgentModeUpdateContact,
} from "../src/main/ipc/whatsapp-agent-mode-inputs";
import { createWaAgentModeDispatcher, WA_TRANSIENT_MAX_ATTEMPTS } from "../src/main/whatsapp-agent-mode-dispatcher";
import { createWaAgentModeOperations } from "../src/main/whatsapp-agent-mode-service";

const OUT = resolve(import.meta.dirname, "../.openbot-build/whatsapp-agent-mode-e2e");

let assertCount = 0;
const steps: Array<{ name: string; passed: boolean; asserts: number; error?: string }> = [];

function check(condition: unknown, message: string): void {
  assertCount += 1;
  assert.ok(condition, message);
}

function equal(actual: unknown, expected: unknown, message: string): void {
  assertCount += 1;
  assert.equal(actual, expected, message);
}

function deepEqual(actual: unknown, expected: unknown, message: string): void {
  assertCount += 1;
  assert.deepEqual(actual, expected, message);
}

function throwsCode(run: () => unknown, code: string, message: string): void {
  assertCount += 1;
  assert.throws(
    run,
    (error: unknown) => error instanceof WaAgentModeError && error.code === code,
    `${message} (expected WaAgentModeError ${code})`,
  );
}

async function stepAsync(name: string, run: () => Promise<void>): Promise<void> {
  const before = assertCount;
  const entry: { name: string; passed: boolean; asserts: number; error?: string } = {
    name,
    passed: false,
    asserts: 0,
  };
  steps.push(entry);
  try {
    await run();
    entry.passed = true;
  } catch (error) {
    entry.error = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    entry.asserts = assertCount - before;
  }
}

function step(name: string, run: () => void): void {
  const before = assertCount;
  const entry: { name: string; passed: boolean; asserts: number; error?: string } = {
    name,
    passed: false,
    asserts: 0,
  };
  steps.push(entry);
  try {
    run();
    entry.passed = true;
  } catch (error) {
    entry.error = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    entry.asserts = assertCount - before;
  }
}

const root = await mkdtemp(join(tmpdir(), "openbot-whatsapp-agent-mode-e2e-"));
const dbPath = join(root, "openbot.db");
const report: {
  passed: boolean;
  schemaVersion: number;
  assertCount: number;
  steps: typeof steps;
  unverified: string[];
  failure?: string;
} = {
  passed: false,
  schemaVersion: LATEST_SCHEMA_VERSION,
  assertCount: 0,
  steps,
  unverified: [
    "Real WhatsApp delivery: this E2E drives the real migration chain and WaAgentModeStore on a real SQLite file; no message is sent to WhatsApp.",
    "The dispatcher/adapter path that turns a claimed job into a provider send is covered by the messaging WhatsApp E2E tests, not here.",
  ],
};

let nowMs = Date.parse("2026-12-11T12:00:00.000Z");
const advanceSeconds = (seconds: number): void => {
  nowMs += seconds * 1000;
};
const newStore = (db: DatabaseSync): WaAgentModeStore =>
  new WaAgentModeStore({ db, now: () => new Date(nowMs), random: () => 0.5 });

let db: DatabaseSync | undefined;
try {
  await mkdir(OUT, { recursive: true });
  db = new DatabaseSync(dbPath);
  migrateOpenBotDatabase(db);
  const store = newStore(db);

  step("migrations reach the latest version with the WhatsApp Agent Mode tables", () => {
    check(LATEST_SCHEMA_VERSION >= 82, "latest schema version includes owner authorization");
    const version = db?.prepare("SELECT max(version) AS version FROM schema_migrations").get() as { version: number };
    equal(version.version, LATEST_SCHEMA_VERSION, "schema_migrations records the latest version");
    const tables = (
      db
        ?.prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND (name LIKE 'wa_%' OR name LIKE 'wa_pipeline%') ORDER BY name",
        )
        .all() as Array<{ name: string }>
    ).map((row) => row.name);
    deepEqual(
      tables,
      [
        "wa_activity",
        "wa_campaign_recipients",
        "wa_campaigns",
        "wa_connection_agents",
        "wa_consent_events",
        "wa_contact_memories",
        "wa_contacts",
        "wa_opt_out_suppressions",
        "wa_pipeline_stages",
        "wa_pipelines",
        "wa_send_jobs",
      ],
      "all Agent Mode tables exist",
    );
  });

  const ownerA = store.upsertConnectionAgent({
    connectionId: "conn-a",
    agentId: "agent-a",
    mode: "automatic",
    aiTiming: false,
    allowProactive: true,
  });
  store.upsertConnectionAgent({
    connectionId: "conn-b",
    agentId: "agent-b",
    mode: "assisted",
    aiTiming: false,
    allowProactive: true,
  });
  store.upsertConnectionAgent({ connectionId: "conn-c", agentId: "agent-c", mode: "manual", allowProactive: true });
  store.upsertConnectionAgent({
    connectionId: "conn-d",
    agentId: "agent-d",
    mode: "automatic",
    aiTiming: true,
    allowProactive: true,
  });
  store.upsertConnectionAgent({
    connectionId: "conn-e",
    agentId: "agent-e",
    mode: "automatic",
    aiTiming: false,
    allowProactive: false,
  });

  step("connection belongs to one agent and other agents are locked out", () => {
    equal(ownerA.agentId, "agent-a", "connection agent saved");
    equal(ownerA.typingMinSeconds, 25, "default typing minimum is 25s");
    equal(ownerA.typingMaxSeconds, 40, "default typing maximum is 40s");
    equal(ownerA.intervalMinSeconds, 120, "default interval minimum is 120s");
    equal(ownerA.intervalMaxSeconds, 600, "default interval maximum is 600s");
    equal(store.connectionAgent("conn-a")?.agentId, "agent-a", "connectionAgent reads the owner");
    equal(store.listConnectionAgents("agent-a").length, 1, "agent-a owns exactly one connection");
    throwsCode(
      () => store.upsertContact({ connectionId: "conn-a", agentId: "agent-b", phone: "5511999990001" }),
      "connection_owned_by_other_agent",
      "another agent cannot add contacts to the connection",
    );
    throwsCode(
      () => store.upsertContact({ connectionId: "conn-missing", agentId: "agent-a", phone: "5511999990001" }),
      "connection_not_in_agent_mode",
      "a connection outside Agent Mode refuses contacts",
    );
    throwsCode(
      () => store.upsertConnectionAgent({ connectionId: "conn-x", agentId: "agent-x", typingMinSeconds: 10 }),
      "invalid_typing_range",
      "typing below 25s is refused",
    );
    throwsCode(
      () => store.upsertConnectionAgent({ connectionId: "conn-x", agentId: "agent-x", intervalMaxSeconds: 900 }),
      "invalid_interval_range",
      "interval above 600s is refused",
    );
  });

  const contactA = store.upsertContact({
    connectionId: "conn-a",
    agentId: "agent-a",
    phone: "+55 11 99999-0001",
    name: "Ana",
  });
  const contactB = store.upsertContact({
    connectionId: "conn-b",
    agentId: "agent-b",
    phone: "5511999990001",
    name: "Ana on B",
  });

  step("contacts dedupe per connection and stay isolated across connections", () => {
    const again = store.upsertContact({
      connectionId: "conn-a",
      agentId: "agent-a",
      phone: "005511999990001",
      name: "Ana Updated",
    });
    equal(again.contactId, contactA.contactId, "same connection and phone dedupe to one contact");
    equal(again.name, "Ana Updated", "dedupe updates the existing contact");
    equal(again.phone, "5511999990001", "phone is stored normalized");
    check(contactB.contactId !== contactA.contactId, "same phone on another connection is a different contact");
    equal(
      store.listContacts({ agentId: "agent-a", connectionId: "conn-a" }).length,
      1,
      "agent-a sees only its contact",
    );
    equal(
      store.listContacts({ agentId: "agent-b", connectionId: "conn-b" }).length,
      1,
      "agent-b sees only its contact",
    );
    throwsCode(
      () => store.scopedContact("agent-b", "conn-b", contactA.contactId),
      "contact_out_of_scope",
      "scopedContact refuses another agent and connection",
    );
    throwsCode(
      () => store.scopedContact("agent-a", "conn-b", contactA.contactId),
      "contact_out_of_scope",
      "scopedContact refuses the right agent on the wrong connection",
    );
    equal(normalizePhone("+1 (415) 555-0132"), "14155550132", "normalizePhone strips punctuation");
    throwsCode(() => normalizePhone("123"), "invalid_phone", "normalizePhone refuses short numbers");
  });

  step("contact memory does not leak between contacts, agents, or connections", () => {
    store.addMemory({
      agentId: "agent-a",
      connectionId: "conn-a",
      contactId: contactA.contactId,
      kind: "interest",
      content: "Ana wants the blue plan",
    });
    store.addMemory({
      agentId: "agent-b",
      connectionId: "conn-b",
      contactId: contactB.contactId,
      kind: "objection",
      content: "Ana on B said the price is high",
    });
    const memoriesA = store.listMemories("agent-a", "conn-a", contactA.contactId);
    equal(memoriesA.length, 1, "contact A has exactly its own memory");
    equal(memoriesA[0]?.content, "Ana wants the blue plan", "memory A content is its own");
    const memoriesB = store.listMemories("agent-b", "conn-b", contactB.contactId);
    equal(memoriesB.length, 1, "contact B has exactly its own memory");
    check(!memoriesB.some((memory) => memory.content.includes("blue plan")), "memory A does not appear for contact B");
    throwsCode(
      () => store.listMemories("agent-b", "conn-b", contactA.contactId),
      "contact_out_of_scope",
      "listMemories refuses a contact outside the scope",
    );
    throwsCode(
      () =>
        store.addMemory({
          agentId: "agent-b",
          connectionId: "conn-b",
          contactId: contactA.contactId,
          kind: "note",
          content: "cross-scope write",
        }),
      "contact_out_of_scope",
      "addMemory refuses a contact outside the scope",
    );
  });

  step("manual mode refuses, assisted waits for approval, automatic queues", () => {
    const manualContact = store.upsertContact({
      connectionId: "conn-c",
      agentId: "agent-c",
      phone: "5511999990002",
      optInStatus: "granted",
      optInSource: "form",
    });
    throwsCode(
      () =>
        store.enqueueSend({
          agentId: "agent-c",
          connectionId: "conn-c",
          contactId: manualContact.contactId,
          body: "hello",
          idempotencyKey: "manual-1",
        }),
      "manual_mode",
      "manual mode never enqueues",
    );
    // Both contacts wrote first: these are replies, not proactive sends.
    store.handleInboundText({ agentId: "agent-b", connectionId: "conn-b", phone: contactB.phone, text: "Oi!" });
    store.handleInboundText({ agentId: "agent-a", connectionId: "conn-a", phone: contactA.phone, text: "Oi!" });
    const assisted = store.enqueueSend({
      agentId: "agent-b",
      connectionId: "conn-b",
      contactId: contactB.contactId,
      body: "assisted hello",
      idempotencyKey: "assisted-1",
    });
    equal(assisted.status, "awaiting_approval", "assisted mode waits for approval");
    const approved = store.approveJob(assisted.jobId, "owner");
    equal(approved.status, "queued", "approval queues the job");
    equal(approved.approvedBy, "owner", "approval records who approved");
    throwsCode(
      () => store.approveJob(assisted.jobId, "owner"),
      "job_not_awaiting_approval",
      "double approval is refused",
    );
    const automatic = store.enqueueSend({
      agentId: "agent-a",
      connectionId: "conn-a",
      contactId: contactA.contactId,
      body: "automatic hello",
      idempotencyKey: "automatic-1",
    });
    equal(automatic.status, "queued", "automatic mode queues directly");
    check(automatic.typingSeconds >= 25 && automatic.typingSeconds <= 40, "job typing stays within 25-40s");
    check(automatic.intervalSeconds >= 120 && automatic.intervalSeconds <= 600, "job interval stays within 120-600s");
  });

  step("automatic connection approaches unknown contacts, switch off still blocks", () => {
    const unknown = store.upsertContact({
      connectionId: "conn-a",
      agentId: "agent-a",
      phone: "5511999990003",
      name: "No Consent",
    });
    equal(unknown.optInStatus, "unknown", "new contact starts without consent");
    equal(unknown.ownerAuthorizedAt, null, "new contact has no per-contact authorization record");
    const automaticUnknown = store.enqueueSend({
      agentId: "agent-a",
      connectionId: "conn-a",
      contactId: unknown.contactId,
      body: "proactive automatic",
      idempotencyKey: "proactive-unknown",
      proactive: true,
    });
    equal(automaticUnknown.status, "queued", "automatic mode approaches unknown contact with no record");
    const granted = store.recordConsent({
      agentId: "agent-a",
      connectionId: "conn-a",
      contactId: unknown.contactId,
      kind: "opt_in",
      source: "checkout_form",
    });
    equal(granted.optInStatus, "granted", "opt-in is recorded");
    equal(granted.optInSource, "checkout_form", "opt-in source is recorded");
    const accepted = store.enqueueSend({
      agentId: "agent-a",
      connectionId: "conn-a",
      contactId: unknown.contactId,
      body: "proactive",
      idempotencyKey: "proactive-granted",
      proactive: true,
    });
    equal(accepted.status, "queued", "proactive with opt-in is accepted");
    const disabledContact = store.upsertContact({
      connectionId: "conn-e",
      agentId: "agent-e",
      phone: "5511999990004",
      optInStatus: "granted",
      optInSource: "form",
    });
    throwsCode(
      () =>
        store.enqueueSend({
          agentId: "agent-e",
          connectionId: "conn-e",
          contactId: disabledContact.contactId,
          body: "proactive",
          idempotencyKey: "proactive-disabled",
          proactive: true,
        }),
      "proactive_disabled",
      "proactive is refused when the connection switch is off, even with opt-in",
    );
  });

  step("timing stays inside 25-40s and 120-600s with and without AI timing", () => {
    const settings = {
      typingMinSeconds: 25,
      typingMaxSeconds: 40,
      intervalMinSeconds: 120,
      intervalMaxSeconds: 600,
      aiTiming: false,
    };
    const fixed = chooseTiming(settings, { typingSeconds: 999, intervalSeconds: 9999 }, () => 0.5);
    equal(fixed.typingSeconds, 25, "fixed timing ignores the AI suggestion");
    equal(fixed.intervalSeconds, 120, "fixed interval ignores the AI suggestion");
    const ai = { ...settings, aiTiming: true };
    const clampedHigh = chooseTiming(ai, { typingSeconds: 999, intervalSeconds: 9999, reason: "busy" }, () => 0.5);
    equal(clampedHigh.typingSeconds, 40, "AI typing suggestion above the limit is clamped to 40s");
    equal(clampedHigh.intervalSeconds, 600, "AI interval suggestion above the limit is clamped to 600s");
    const clampedLow = chooseTiming(ai, { typingSeconds: 1, intervalSeconds: 1 }, () => 0.5);
    equal(clampedLow.typingSeconds, 25, "AI typing suggestion below the limit is clamped to 25s");
    equal(clampedLow.intervalSeconds, 120, "AI interval suggestion below the limit is clamped to 120s");
    for (const randomValue of [0, 0.25, 0.5, 0.999]) {
      const choice = chooseTiming(ai, undefined, () => randomValue);
      check(choice.typingSeconds >= 25 && choice.typingSeconds <= 40, `AI random typing in range for ${randomValue}`);
      check(
        choice.intervalSeconds >= 120 && choice.intervalSeconds <= 600,
        `AI random interval in range for ${randomValue}`,
      );
    }
    const aiContact = store.upsertContact({
      connectionId: "conn-d",
      agentId: "agent-d",
      phone: "5511999990005",
      optInStatus: "granted",
      optInSource: "form",
    });
    const aiJob = store.enqueueSend({
      agentId: "agent-d",
      connectionId: "conn-d",
      contactId: aiContact.contactId,
      body: "ai timing",
      idempotencyKey: "ai-timing-1",
      timingSuggestion: { typingSeconds: 999, intervalSeconds: 9999, reason: "contact is busy" },
    });
    equal(aiJob.typingSeconds, 40, "enqueued AI job typing is clamped");
    equal(aiJob.intervalSeconds, 600, "enqueued AI job interval is clamped");
    equal(aiJob.timingReason, "contact is busy", "the timing reason is recorded on the job");
  });

  step("the same idempotency key returns the same job", () => {
    const first = store.enqueueSend({
      agentId: "agent-a",
      connectionId: "conn-a",
      contactId: contactA.contactId,
      body: "idempotent",
      idempotencyKey: "idem-1",
    });
    const before = store.listJobs({ connectionId: "conn-a" }).length;
    const second = store.enqueueSend({
      agentId: "agent-a",
      connectionId: "conn-a",
      contactId: contactA.contactId,
      body: "idempotent retry with another body",
      idempotencyKey: "idem-1",
    });
    equal(second.jobId, first.jobId, "same key returns the same job");
    equal(second.body, "idempotent", "the original job body is kept");
    equal(store.listJobs({ connectionId: "conn-a" }).length, before, "no duplicate job was created");
  });

  step("inbound opt-out text cancels pending jobs and blocks new sends", () => {
    check(isOptOutText("STOP"), "STOP is opt-out text");
    check(!isOptOutText("parar"), "bare parar in normal chat is not opt-out");
    check(!isOptOutText("não quero"), "bare não quero in normal chat is not opt-out");
    check(isOptOutText("Não quero mais receber"), "não quero mais receber is opt-out text");
    check(!isOptOutText("quero saber o preço"), "a normal question is not opt-out text");
    const contact = store.upsertContact({
      connectionId: "conn-a",
      agentId: "agent-a",
      phone: "5511999990006",
      optInStatus: "granted",
      optInSource: "form",
    });
    const pending = store.enqueueSend({
      agentId: "agent-a",
      connectionId: "conn-a",
      contactId: contact.contactId,
      body: "before opt-out",
      idempotencyKey: "optout-pending",
    });
    equal(pending.status, "queued", "job is queued before opt-out");
    const inbound = store.handleInboundText({
      agentId: "agent-a",
      connectionId: "conn-a",
      phone: "+55 11 99999-0006",
      text: "STOP",
    });
    equal(inbound.optedOut, true, "inbound STOP opts the contact out");
    equal(inbound.contact.optInStatus, "opted_out", "opt-out status is persisted");
    check(inbound.contact.optOutAt !== null, "opt-out time is recorded");
    equal(store.job(pending.jobId).status, "cancelled", "pending job is cancelled by opt-out");
    throwsCode(
      () =>
        store.enqueueSend({
          agentId: "agent-a",
          connectionId: "conn-a",
          contactId: contact.contactId,
          body: "after opt-out",
          idempotencyKey: "optout-after",
        }),
      "contact_opted_out",
      "enqueue after opt-out is refused",
    );
    const normal = store.handleInboundText({
      agentId: "agent-a",
      connectionId: "conn-a",
      phone: "5511999990001",
      text: "qual o preço?",
    });
    equal(normal.optedOut, false, "a normal inbound message does not opt out");
  });

  const claimContact = (suffix: string): { connectionId: string; agentId: string; contactId: string } => {
    const connectionId = `conn-claim-${suffix}`;
    const agentId = `agent-claim-${suffix}`;
    store.upsertConnectionAgent({ connectionId, agentId, mode: "automatic", aiTiming: false, allowProactive: true });
    const contact = store.upsertContact({
      connectionId,
      agentId,
      phone: `55119999901${suffix}`,
      optInStatus: "granted",
      optInSource: "form",
    });
    return { connectionId, agentId, contactId: contact.contactId };
  };

  step("claimDueJobs respects not_before and claims due jobs once", () => {
    const scope = claimContact("10");
    const job = store.enqueueSend({
      ...scope,
      body: "due later",
      idempotencyKey: "claim-due-1",
    });
    check(Date.parse(job.notBefore) > nowMs, "not_before is in the future by at least the typing time");
    deepEqual(
      store.claimDueJobs().filter((claimed) => claimed.jobId === job.jobId),
      [],
      "a job before not_before is not claimed",
    );
    equal(store.job(job.jobId).status, "queued", "the job stays queued before not_before");
    advanceSeconds(60);
    const claimed = store.claimDueJobs().filter((entry) => entry.jobId === job.jobId);
    equal(claimed.length, 1, "the due job is claimed");
    equal(claimed[0]?.status, "sending", "claimed job is sending");
    equal(claimed[0]?.attempts, 1, "claim counts one attempt");
    deepEqual(
      store.claimDueJobs().filter((entry) => entry.jobId === job.jobId),
      [],
      "a sending job is not claimed twice",
    );
    const sent = store.completeJob(job.jobId, "sent");
    equal(sent.status, "sent", "completeJob marks the job sent");
    check(sent.sentAt !== null, "sent time is recorded");
  });

  step("claimDueJobs cancels jobs whose contact paused or opted out after enqueue", () => {
    const pausedScope = claimContact("11");
    const pausedJob = store.enqueueSend({ ...pausedScope, body: "paused race", idempotencyKey: "claim-paused-1" });
    db?.prepare("UPDATE wa_contacts SET paused = 1 WHERE contact_id = ?").run(pausedScope.contactId);
    const optOutScope = claimContact("12");
    const optOutJob = store.enqueueSend({ ...optOutScope, body: "opt-out race", idempotencyKey: "claim-optout-1" });
    db?.prepare("UPDATE wa_contacts SET opt_in_status = 'opted_out' WHERE contact_id = ?").run(optOutScope.contactId);
    advanceSeconds(3600);
    const claimedIds = store.claimDueJobs(200).map((job) => job.jobId);
    check(!claimedIds.includes(pausedJob.jobId), "paused contact job is not claimed");
    check(!claimedIds.includes(optOutJob.jobId), "opted-out contact job is not claimed");
    equal(store.job(pausedJob.jobId).status, "cancelled", "paused contact job is cancelled at dispatch");
    equal(store.job(optOutJob.jobId).status, "cancelled", "opted-out contact job is cancelled at dispatch");
    equal(store.job(pausedJob.jobId).lastError, "send_blocked_at_dispatch", "dispatch cancellation records the reason");
  });

  step("interrupted sending jobs become uncertain and are never resent", () => {
    const scope = claimContact("13");
    const job = store.enqueueSend({ ...scope, body: "crash mid-send", idempotencyKey: "recover-1" });
    advanceSeconds(3600);
    const claimed = store.claimDueJobs(200).filter((entry) => entry.jobId === job.jobId);
    equal(claimed.length, 1, "job is claimed before the simulated interruption");
    equal(store.job(job.jobId).status, "sending", "job is sending when the process stops");
    for (const other of store.listJobs({ status: "sending", limit: 2000 })) {
      if (other.jobId !== job.jobId) store.completeJob(other.jobId, "sent");
    }
    equal(store.recoverInterruptedJobs(), 1, "recovery reports the interrupted job");
    equal(store.job(job.jobId).status, "uncertain", "interrupted job becomes uncertain");
    equal(store.recoverInterruptedJobs(), 0, "recovery is idempotent");
    advanceSeconds(3600);
    check(
      !store.claimDueJobs(200).some((entry) => entry.jobId === job.jobId),
      "an uncertain job is never claimed again",
    );
    equal(store.job(job.jobId).status, "uncertain", "uncertain job stays uncertain");
  });

  let pipelineId = "";
  step("pipeline stages reorder and contacts move between stages", () => {
    const { pipeline, stages } = store.createPipeline({
      name: "Sales",
      kind: "sales",
      agentId: "agent-a",
      connectionId: "conn-a",
      stages: [{ name: "New" }, { name: "Talking" }, { name: "Won" }],
    });
    pipelineId = pipeline.pipelineId;
    deepEqual(
      stages.map((stage) => stage.name),
      ["New", "Talking", "Won"],
      "stages are created in order",
    );
    const reversed = [...stages].reverse().map((stage) => stage.stageId);
    const reordered = store.reorderStages(pipeline.pipelineId, reversed);
    deepEqual(
      reordered.map((stage) => stage.name),
      ["Won", "Talking", "New"],
      "reorder changes the stage order",
    );
    deepEqual(
      reordered.map((stage) => stage.position),
      [0, 1, 2],
      "positions are rewritten in order",
    );
    throwsCode(
      () => store.reorderStages(pipeline.pipelineId, [stages[0]?.stageId ?? ""]),
      "invalid_stage_order",
      "a partial stage order is refused",
    );
    const talking = reordered.find((stage) => stage.name === "Talking");
    check(talking !== undefined, "talking stage exists after reorder");
    const moved = store.moveContactToStage("agent-a", "conn-a", contactA.contactId, talking?.stageId ?? "", 3);
    equal(moved.pipelineId, pipeline.pipelineId, "moving sets the pipeline");
    equal(moved.stageId, talking?.stageId, "moving sets the stage");
    equal(moved.stagePosition, 3, "moving sets the position in the stage");
    throwsCode(
      () => store.moveContactToStage("agent-b", "conn-b", contactA.contactId, talking?.stageId ?? ""),
      "contact_out_of_scope",
      "another agent cannot move the contact",
    );
  });

  let campaignId = "";
  step("campaign dedupes recipients, automatic includes unknown, approval, and pause cancels jobs", () => {
    const grantedOne = store.upsertContact({
      connectionId: "conn-a",
      agentId: "agent-a",
      phone: "5511999990020",
      optInStatus: "granted",
      optInSource: "form",
    });
    const grantedTwo = store.upsertContact({
      connectionId: "conn-a",
      agentId: "agent-a",
      phone: "5511999990021",
      optInStatus: "granted",
      optInSource: "form",
    });
    const noConsent = store.upsertContact({
      connectionId: "conn-a",
      agentId: "agent-a",
      phone: "5511999990022",
    });
    const created = store.createCampaign({
      connectionId: "conn-a",
      agentId: "agent-a",
      name: "Launch",
      objective: "Tell opted-in contacts about the launch",
      pipelineId,
      contactIds: [
        grantedOne.contactId,
        grantedOne.contactId,
        grantedTwo.contactId,
        noConsent.contactId,
        contactB.contactId,
      ],
    });
    campaignId = created.campaign.campaignId;
    equal(created.campaign.status, "draft", "campaign starts as draft");
    equal(created.added, 3, "automatic campaign adds unknown in-scope contact too, once each");
    deepEqual(
      created.skipped.map((entry) => entry.reason).sort(),
      ["out_of_scope"],
      "only out-of-scope contact is skipped with reason",
    );
    const stats = store.campaignStats(campaignId);
    equal(stats.total, 3, "campaign stats count recipients");
    equal(stats.skipped ?? 0, 0, "no recipient is skipped for consent in automatic mode");
    equal(stats.pending, 3, "recipients start pending");
    throwsCode(
      () => store.setCampaignStatus(campaignId, "paused"),
      "invalid_campaign_transition",
      "draft cannot pause",
    );
    throwsCode(
      () => store.setCampaignStatus(campaignId, "running"),
      "campaign_approval_required",
      "starting a campaign requires human approval",
    );
    equal(store.setCampaignStatus(campaignId, "running", "owner").status, "running", "approved campaign runs");
    const startedJobs = store
      .listJobs({ connectionId: "conn-a", status: "queued" })
      .filter((job) => job.campaignId === campaignId);
    equal(startedJobs.length, 3, "starting the campaign creates one send job per recipient");
    check(
      startedJobs.every((job) => job.body === "Tell opted-in contacts about the launch"),
      "campaign jobs carry the campaign message",
    );
    equal(store.campaignStats(campaignId).queued, 3, "recipients move to queued when jobs are created");
    const campaignJob = store.enqueueSend({
      agentId: "agent-a",
      connectionId: "conn-a",
      contactId: grantedOne.contactId,
      body: "campaign message",
      idempotencyKey: "campaign-job-1",
      proactive: true,
      campaignId,
    });
    equal(campaignJob.status, "queued", "campaign job is queued");
    equal(store.setCampaignStatus(campaignId, "paused").status, "paused", "campaign pauses");
    equal(store.job(campaignJob.jobId).status, "cancelled", "pausing cancels pending campaign jobs");
    check(
      startedJobs.every((job) => store.job(job.jobId).status === "cancelled"),
      "pausing cancels the jobs created at start",
    );
    equal(store.campaignStats(campaignId).pending, 3, "paused recipients return to pending");
    equal(store.setCampaignStatus(campaignId, "running").status, "running", "paused campaign resumes");
    equal(
      store.listJobs({ connectionId: "conn-a", status: "queued" }).filter((job) => job.campaignId === campaignId)
        .length,
      3,
      "resuming recreates the campaign jobs without duplicates",
    );
    equal(store.setCampaignStatus(campaignId, "completed").status, "completed", "campaign completes");
    throwsCode(
      () => store.setCampaignStatus(campaignId, "running", "owner"),
      "invalid_campaign_transition",
      "a completed campaign cannot run again",
    );
  });

  step("unknown 1-1 sender is a new contact only on an agent-controlled number", () => {
    const base = {
      ownNumber: false,
      contacts: new Map<string, string>(),
      groups: new Set<string>(),
      readOnly: new Set<string>(),
      everyMessage: new Set<string>(),
    };
    const facts = {
      isGroup: false,
      chatJid: "5511999990099@s.whatsapp.net",
      authorNumber: "5511999990099",
      contactNumber: "5511999990099",
      isSelfChat: false,
      fromMe: false,
    };
    equal(senderDecision(base, facts).type, "pair", "dedicated original still pairs unknown senders");
    equal(
      senderDecision({ ...base, ownNumber: true }, facts).type,
      "ignore",
      "personal original still ignores unknown senders",
    );
    equal(
      senderDecision({ ...base, agentControlled: true, agentBlocked: new Set<string>() }, facts).type,
      "allow",
      "agent-controlled number accepts a new contact",
    );
    equal(
      senderDecision({ ...base, agentControlled: true, agentBlocked: new Set(["5511999990099"]) }, facts).type,
      "ignore",
      "opted-out or blocked contact stays out on an agent-controlled number",
    );
    equal(
      senderDecision({ ...base, agentControlled: true }, { ...facts, isGroup: true, chatJid: "123@g.us" }).type,
      "ignore",
      "groups stay out of the agent-controlled mode",
    );
    const owner = store.connectionAgent("conn-a");
    check(owner !== null, "conn-a has a responsible agent");
    if (!owner) throw new Error("owner missing");
    const gate = waInboundGate(store, owner, { phone: "5511999990099", text: "Oi, quero saber mais" });
    equal(gate.wakeAgent, true, "new contact wakes the responsible agent");
    equal(gate.contact.optInStatus, "unknown", "new contact starts without consent");
    check(gate.contact.lastMessageAt !== null, "new contact records the first message");
    equal(
      store.enqueueSend({
        agentId: "agent-a",
        connectionId: "conn-a",
        contactId: gate.contact.contactId,
        body: "proactive hello",
        idempotencyKey: "new-contact-proactive",
        proactive: true,
      }).status,
      "queued",
      "automatic proactive send to a new contact needs no per-contact record",
    );
    const reply = store.enqueueSend({
      agentId: "agent-a",
      connectionId: "conn-a",
      contactId: gate.contact.contactId,
      body: "reply hello",
      idempotencyKey: "new-contact-reply",
    });
    equal(reply.status, "queued", "replying to the new contact queues in automatic mode");
    const optOut = waInboundGate(store, owner, { phone: "5511999990099", text: "para de mandar mensagem" });
    equal(optOut.wakeAgent, false, "opt-out text does not wake the agent");
    equal(optOut.contact.optInStatus, "opted_out", "opt-out is recorded for the new contact");
  });

  step("approval recomputes the send time with the typing pace", () => {
    const contact = store.upsertContact({
      connectionId: "conn-b",
      agentId: "agent-b",
      phone: "5511999990060",
      optInStatus: "granted",
      optInSource: "form",
    });
    const job = store.enqueueSend({
      agentId: "agent-b",
      connectionId: "conn-b",
      contactId: contact.contactId,
      body: "assisted pace",
      idempotencyKey: "assisted-pace-1",
    });
    equal(job.status, "awaiting_approval", "assisted job waits");
    advanceSeconds(3600);
    const approved = store.approveJob(job.jobId, "owner");
    equal(approved.status, "queued", "approval queues the job");
    check(
      Date.parse(approved.notBefore) >= nowMs + approved.typingSeconds * 1000,
      "approval pushes not_before by at least the typing time from approval",
    );
    check(Date.parse(approved.notBefore) > Date.parse(job.notBefore), "approval does not keep the stale send time");
  });

  step("CSV import reports created, duplicates, and invalid rows", () => {
    const csv = [
      "name,phone,company",
      "Carla,+55 11 99999-0030,Acme",
      "Carla Again,5511999990030,Acme",
      "Ana Existing,5511999990001,Other",
      "Broken,123,Nowhere",
      "Diego,5511999990031,Beta",
    ].join("\n");
    const imported = store.importContactsCsv({
      connectionId: "conn-a",
      agentId: "agent-a",
      csv,
      optInSource: "confirmado:event_signup",
    });
    equal(imported.created.length, 2, "two new contacts are created");
    deepEqual(
      imported.duplicates.sort(),
      ["5511999990001", "5511999990030"],
      "in-file and existing duplicates are reported",
    );
    deepEqual(imported.invalid, [{ line: 5, reason: "invalid_phone" }], "the invalid row is reported with its line");
    check(
      imported.created.every((contact) => contact.optInStatus === "granted" && contact.optInSource === "event_signup"),
      "import with an explicitly confirmed opt-in source records consent",
    );
    const noSource = store.importContactsCsv({
      connectionId: "conn-b",
      agentId: "agent-b",
      csv: "phone\n5511999990040",
    });
    equal(noSource.created[0]?.optInStatus, "unknown", "import without an opt-in source records no consent");
    throwsCode(
      () => store.importContactsCsv({ connectionId: "conn-a", agentId: "agent-a", csv: "name\nCarla" }),
      "missing_phone_column",
      "import without a phone column is refused",
    );
    throwsCode(
      () => store.importContactsCsv({ connectionId: "conn-a", agentId: "agent-b", csv: "phone\n5511999990050" }),
      "connection_owned_by_other_agent",
      "another agent cannot import into the connection",
    );
  });

  let toolCall = 0;
  const callTool = async (
    tool: string,
    args: Record<string, unknown>,
    agentId: string,
    requestedByPerson = false,
    authorizationTurn = requestedByPerson,
  ): Promise<{ success: boolean; data: Record<string, unknown> }> => {
    toolCall += 1;
    const result = await Effect.runPromise(
      handleWhatsAppAgentTool(
        tool,
        args,
        store,
        agentId,
        `e2e-${toolCall}`,
        (text) => text,
        requestedByPerson,
        null,
        authorizationTurn,
      ),
    );
    if (!result) throw new Error(`tool ${tool} returned null`);
    const text = result.contentItems[0]?.text ?? "{}";
    return { success: result.success, data: JSON.parse(text) as Record<string, unknown> };
  };
  const futureIso = (seconds: number): string => new Date(nowMs + seconds * 1000).toISOString();

  step("Brazilian phone formats canonicalize to one contact and landlines keep eight digits", () => {
    for (const format of ["+55 11 99999-0030", "11 99999-0030", "55 11 9999-0030", "011999990030", "5511999990030"]) {
      equal(normalizePhone(format), "5511999990030", `${format} canonicalizes with the ninth digit`);
    }
    equal(normalizePhone("+55 11 3456-7890"), "551134567890", "landline starting with 3 gains no ninth digit");
    equal(normalizePhone("11 3456-7890"), "551134567890", "local landline canonicalizes the same");
    store.upsertConnectionAgent({ connectionId: "conn-fmt", agentId: "agent-fmt", mode: "automatic", aiTiming: false });
    const first = store.upsertContact({
      connectionId: "conn-fmt",
      agentId: "agent-fmt",
      phone: "11 98888-1111",
      name: "Fmt",
    });
    const second = store.upsertContact({ connectionId: "conn-fmt", agentId: "agent-fmt", phone: "+55 11 8888-1111" });
    equal(second.contactId, first.contactId, "mobile without ninth digit dedupes to the same contact");
    equal(store.listContacts({ agentId: "agent-fmt", connectionId: "conn-fmt" }).length, 1, "one contact only");
    equal(
      store.contactByPhone("agent-fmt", "conn-fmt", "011 98888-1111")?.contactId,
      first.contactId,
      "lookup by another format finds the contact",
    );
    let message = "";
    try {
      normalizePhone("123");
    } catch (error) {
      message = error instanceof Error ? error.message : "";
    }
    check(
      message.includes("inválido") && message.includes("+55 11 99999-0030"),
      "invalid phone error is orientative in Portuguese",
    );
  });

  step("opt-out wording is broad without false positives", () => {
    for (const text of [
      "para de mandar",
      "remove meu número",
      "me remove da lista",
      "não me chama mais",
      "chega de mensagem",
      "Não quero mais receber mensagens",
      "tira meu número daí",
      "pode me remover",
    ]) {
      check(isOptOutText(text), `"${text}" is opt-out`);
    }
    for (const text of [
      "cancelar meu pedido",
      "não quero esse, quero o outro",
      "quero cancelar a compra",
      "qual o preço?",
    ]) {
      check(!isOptOutText(text), `"${text}" is not opt-out`);
    }
  });

  await stepAsync("send by phone creates the contact only with the right gates", async () => {
    store.upsertConnectionAgent({
      connectionId: "conn-new",
      agentId: "agent-new",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
    });
    const sent = await callTool(
      "whatsapp_send_message",
      { phone: "11 97777-2222", name: "Padaria Nova", city: "Santos", text: "Olá, tudo bem?" },
      "agent-new",
      true,
    );
    equal(sent.success, true, "user-requested send to a new phone succeeds");
    equal(sent.data.createdContact, true, "contact was created by the send");
    const contact = store.contactByPhone("agent-new", "conn-new", "+55 11 97777-2222");
    check(contact !== null, "new contact is in the CRM");
    equal(contact?.optInStatus, "unknown", "user request does not fake opt-in");
    equal(contact?.city, "Santos", "city was recorded");
    const job = sent.data.job as { status: string; kind: string };
    equal(job.status, "queued", "automatic mode queues the new-contact send");
    equal(job.kind, "proactive", "new-contact send is proactive");
    check(
      store
        .listActivity({ agentId: "agent-new", connectionId: "conn-new" })
        .some((a) => a.kind === "user_authorized_send"),
      "user authorization activity was recorded",
    );
    const autonomous = await callTool(
      "whatsapp_send_message",
      { phone: "11 97777-3333", name: "Sem Consentimento", text: "Oi" },
      "agent-new",
      false,
    );
    equal(autonomous.success, true, "autonomous proactive to unknown sends in automatic mode");
    equal((autonomous.data.job as { status: string }).status, "queued", "autonomous unknown send queues");
    const invalid = await callTool("whatsapp_send_message", { phone: "12345678", text: "Oi" }, "agent-new", true);
    equal(invalid.success, false, "invalid phone is refused");
    check(String(invalid.data.error).includes("inválido"), "invalid phone error is in Portuguese");
    const both = await callTool(
      "whatsapp_send_message",
      { contactId: contact?.contactId, phone: "11 97777-2222", text: "Oi" },
      "agent-new",
      true,
    );
    equal(both.success, false, "contactId and phone together are refused");
    const stranger = await callTool(
      "whatsapp_send_message",
      { phone: "11 97777-4444", text: "Oi" },
      "agent-stranger",
      true,
    );
    equal(stranger.success, false, "non-owner agent cannot send");
    check(String(stranger.data.error).includes("especialista"), "non-owner error points to the specialist");
    if (contact) {
      store.recordConsent({
        agentId: "agent-new",
        connectionId: "conn-new",
        contactId: contact.contactId,
        kind: "opt_out",
        source: "test",
      });
      const afterOptOut = await callTool(
        "whatsapp_send_message",
        { phone: "11 97777-2222", text: "Volta aqui" },
        "agent-new",
        true,
      );
      equal(afterOptOut.success, false, "prior opt-out refuses even a user-requested send");
      check(String(afterOptOut.data.error).includes("contact_opted_out"), "opt-out refusal code is stable");
    }
    store.upsertConnectionAgent({
      connectionId: "conn-empty",
      agentId: "agent-empty",
      mode: "assisted",
      aiTiming: false,
    });
    const empty = await callTool("whatsapp_list_contacts", {}, "agent-empty");
    check(String(empty.data.hint ?? "").includes("whatsapp_create_contact"), "empty list returns a creation hint");
    const assistedSend = await callTool(
      "whatsapp_send_message",
      { phone: "11 96666-5555", name: "Assistido", text: "Oi" },
      "agent-empty",
      true,
    );
    equal(
      (assistedSend.data.job as { status: string }).status,
      "awaiting_approval",
      "assisted mode waits for approval",
    );
    store.upsertConnectionAgent({ connectionId: "conn-manual-new", agentId: "agent-manual-new", mode: "manual" });
    const manualSend = await callTool(
      "whatsapp_send_message",
      { phone: "11 96666-6666", name: "Manual", text: "Oi" },
      "agent-manual-new",
      true,
    );
    equal(manualSend.success, false, "manual mode refuses a new-contact send");
    check(String(manualSend.data.error).includes("manual_mode"), "manual refusal code is stable");
  });

  await stepAsync("owner immediate send skips pacing only in a person turn (studio.10)", async () => {
    store.upsertConnectionAgent({
      connectionId: "conn-imm",
      agentId: "agent-imm",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
    });
    const contact = store.upsertContact({
      connectionId: "conn-imm",
      agentId: "agent-imm",
      phone: "5511933337777",
      name: "Imediato",
      optInStatus: "granted",
      optInSource: "form",
    });
    const queued = await callTool(
      "whatsapp_send_message",
      { contactId: contact.contactId, text: "Mensagem do dono" },
      "agent-imm",
      true,
    );
    const queuedJob = queued.data.job as { jobId: string; status: string; notBefore: string };
    equal(queuedJob.status, "queued", "normal send queues with pacing");
    check(Date.parse(queuedJob.notBefore) > nowMs, "queued job waits: notBefore is the countdown source");
    const pulled = await callTool(
      "whatsapp_send_message",
      { contactId: contact.contactId, text: "Mensagem do dono", immediate: true },
      "agent-imm",
      true,
    );
    const pulledJob = pulled.data.job as { jobId: string; notBefore: string; timingReason: string | null };
    equal(pulledJob.jobId, queuedJob.jobId, "immediate pulls the same queued job instead of duplicating");
    check(Date.parse(pulledJob.notBefore) <= nowMs, "immediate job is due now, pacing skipped");
    equal(pulledJob.timingReason, "user_immediate", "immediate reason is recorded on the job");
    check(
      store.claimDueJobs(10).some((job) => job.jobId === pulledJob.jobId),
      "dispatcher claim picks the immediate job in the same cycle",
    );
    const injection = await callTool(
      "whatsapp_send_message",
      { contactId: contact.contactId, text: "manda agora", immediate: true },
      "agent-imm",
      false,
    );
    equal(injection.success, false, "immediate outside a person turn is refused");
    check(String(injection.data.error).includes("immediate_requires_owner"), "refusal names immediate_requires_owner");
    store.recordConsent({
      agentId: "agent-imm",
      connectionId: "conn-imm",
      contactId: contact.contactId,
      kind: "opt_out",
      source: "test",
    });
    const optedOut = await callTool(
      "whatsapp_send_message",
      { contactId: contact.contactId, text: "volta", immediate: true },
      "agent-imm",
      true,
    );
    equal(optedOut.success, false, "immediate never skips opt-out");
    store.upsertConnectionAgent({
      connectionId: "conn-imm-a",
      agentId: "agent-imm-a",
      mode: "assisted",
      aiTiming: false,
    });
    const assisted = await callTool(
      "whatsapp_send_message",
      { phone: "11 93333-8888", name: "Assistido Imediato", text: "Oi", immediate: true },
      "agent-imm-a",
      true,
    );
    equal(
      (assisted.data.job as { status: string }).status,
      "awaiting_approval",
      "immediate never skips assisted approval",
    );
  });

  await stepAsync("create contact and move stage by name", async () => {
    const { stages } = store.createPipeline({
      name: "Prospecção",
      agentId: "agent-new",
      connectionId: "conn-new",
      stages: [{ name: "Novo" }, { name: "Interessado" }],
    });
    check(stages.length === 2, "pipeline stages exist");
    const created = await callTool(
      "whatsapp_create_contact",
      { phone: "11 95555-7777", name: "Loja Central", company: "Loja Central", city: "Osasco", segment: "Varejo" },
      "agent-new",
    );
    equal(created.success, true, "create contact succeeds");
    const contact = created.data.contact as {
      contactId: string;
      optInStatus: string;
      segment: string;
      prospect: boolean;
      stageId: string | null;
      lastMessageAt: string | null;
    };
    equal(contact.optInStatus, "unknown", "created contact has no consent");
    equal(contact.segment, "Varejo", "segment was recorded");
    equal(contact.prospect, true, "agent-created candidate is a hidden prospect");
    equal(contact.stageId, null, "prospect has no invented stage");
    equal(contact.lastMessageAt, null, "prospect has no invented last activity");
    check(
      !store
        .listContacts({ agentId: "agent-new", connectionId: "conn-new" })
        .some((entry) => entry.contactId === contact.contactId),
      "prospect does not appear in the visible CRM list",
    );
    const prematureMove = await callTool(
      "whatsapp_move_contact_stage",
      { contactId: contact.contactId, stageName: "Interessado" },
      "agent-new",
    );
    equal(prematureMove.success, false, "prospect stage move is refused before a real conversation");
    check(String(prematureMove.data.error).includes("contact_prospect"), "prospect refusal code is stable");
    const firstSend = await callTool(
      "whatsapp_send_message",
      { phone: "11 95555-7777", name: "Loja Central", text: "Olá, Loja Central!" },
      "agent-new",
      true,
    );
    equal(firstSend.success, true, "first real send to the prospect succeeds");
    const promoted = store.contact(contact.contactId);
    equal(promoted.prospect, false, "first queued send promotes the prospect into the CRM");
    equal(promoted.stageId, stages[0]?.stageId, "promoted contact starts in the initial stage");
    equal(promoted.lastMessageAt, null, "queued send does not fake confirmed last activity");
    check(
      store
        .listContacts({ agentId: "agent-new", connectionId: "conn-new" })
        .some((entry) => entry.contactId === contact.contactId),
      "promoted contact appears in the visible CRM list",
    );
    const moved = await callTool(
      "whatsapp_move_contact_stage",
      { contactId: contact.contactId, stageName: "Interessado" },
      "agent-new",
    );
    equal(moved.success, true, "move by stage name succeeds");
    equal((moved.data.contact as { stageId: string }).stageId, stages[1]?.stageId, "contact is in the interest stage");
    check(
      store
        .listActivity({ agentId: "agent-new", contactId: contact.contactId })
        .some((a) => a.kind === "contact_stage_changed"),
      "stage move activity was recorded",
    );
  });

  step("follow-up executes, cancels on reply, and is idempotent", () => {
    store.upsertConnectionAgent({
      connectionId: "conn-fu",
      agentId: "agent-fu",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
    });
    const contact = store.upsertContact({
      connectionId: "conn-fu",
      agentId: "agent-fu",
      phone: "5511944448888",
      optInStatus: "granted",
      optInSource: "form",
    });
    store.scheduleFollowup({
      agentId: "agent-fu",
      connectionId: "conn-fu",
      contactId: contact.contactId,
      nextActivityAt: futureIso(60),
      text: "Oi, conseguiu ver a proposta?",
    });
    advanceSeconds(61);
    const first = store.processDueFollowups();
    equal(first.executed, 1, "due follow-up with text executes");
    const jobs = store.listJobs({ connectionId: "conn-fu", contactId: contact.contactId });
    equal(jobs.length, 1, "exactly one follow-up job exists");
    equal(jobs[0]?.kind, "followup", "job kind is followup");
    equal(store.contact(contact.contactId).nextActivityAt, null, "schedule cleared after execution");
    equal(store.processDueFollowups().executed, 0, "processing again does not duplicate");
    equal(store.listJobs({ connectionId: "conn-fu" }).length, 1, "still one job after restart-style reprocess");
    store.scheduleFollowup({
      agentId: "agent-fu",
      connectionId: "conn-fu",
      contactId: contact.contactId,
      nextActivityAt: futureIso(3600),
      text: "Não deve ir",
    });
    store.handleInboundText({
      agentId: "agent-fu",
      connectionId: "conn-fu",
      phone: contact.phone,
      text: "Vi sim, obrigado",
    });
    equal(store.contact(contact.contactId).nextActivityAt, null, "inbound reply clears the follow-up");
    advanceSeconds(3700);
    equal(store.processDueFollowups().executed, 0, "cancelled follow-up never executes");
    store.scheduleFollowup({
      agentId: "agent-fu",
      connectionId: "conn-fu",
      contactId: contact.contactId,
      nextActivityAt: futureIso(60),
    });
    advanceSeconds(61);
    const due = store.processDueFollowups();
    equal(due.due, 1, "follow-up without text is due");
    equal(due.wakes.length, 1, "follow-up without text wakes the specialist");
    equal(due.wakes[0]?.contactId, contact.contactId, "wake targets the contact");
    equal(store.listJobs({ connectionId: "conn-fu" }).length, 1, "no message was invented");
    check(store.contact(contact.contactId).nextActivityAt !== null, "schedule stays until the wake completes");
    const wake = due.wakes[0];
    if (!wake) throw new Error("wake missing");
    equal(store.completeFollowupWake(wake), true, "wake completion clears the schedule");
    equal(store.contact(contact.contactId).nextActivityAt, null, "schedule cleared after wake");
    check(
      store.listActivity({ agentId: "agent-fu", contactId: contact.contactId }).some((a) => a.kind === "followup_due"),
      "followup_due activity exists",
    );
    store.upsertConnectionAgent({
      connectionId: "conn-fu-b",
      agentId: "agent-fu-b",
      mode: "assisted",
      aiTiming: false,
      allowProactive: true,
    });
    const assistedContact = store.upsertContact({
      connectionId: "conn-fu-b",
      agentId: "agent-fu-b",
      phone: "5511944449999",
      optInStatus: "granted",
      optInSource: "form",
    });
    store.scheduleFollowup({
      agentId: "agent-fu-b",
      connectionId: "conn-fu-b",
      contactId: assistedContact.contactId,
      nextActivityAt: futureIso(60),
      text: "Follow-up assistido",
    });
    advanceSeconds(61);
    store.processDueFollowups();
    equal(
      store.listJobs({ connectionId: "conn-fu-b" })[0]?.status,
      "awaiting_approval",
      "assisted follow-up waits for approval",
    );
    const manualContact = store.upsertContact({
      connectionId: "conn-fu",
      agentId: "agent-fu",
      phone: "5511944440000",
      optInStatus: "granted",
      optInSource: "form",
    });
    store.updateContact("agent-fu", "conn-fu", manualContact.contactId, { modeOverride: "manual" });
    store.scheduleFollowup({
      agentId: "agent-fu",
      connectionId: "conn-fu",
      contactId: manualContact.contactId,
      nextActivityAt: futureIso(60),
      text: "Não vai",
    });
    advanceSeconds(61);
    const cancelled = store.processDueFollowups();
    check(cancelled.cancelled >= 1, "manual follow-up is cancelled");
    equal(
      store.listJobs({ connectionId: "conn-fu", contactId: manualContact.contactId }).length,
      0,
      "manual sends nothing",
    );
  });

  step("claim revalidates mode and daily limit; approval cannot break the cap", () => {
    store.upsertConnectionAgent({
      connectionId: "conn-reval",
      agentId: "agent-reval",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
    });
    const contact = store.upsertContact({
      connectionId: "conn-reval",
      agentId: "agent-reval",
      phone: "5511933331111",
      optInStatus: "granted",
      optInSource: "form",
    });
    const job = store.enqueueSend({
      agentId: "agent-reval",
      connectionId: "conn-reval",
      contactId: contact.contactId,
      body: "revalida",
      idempotencyKey: "reval-1",
    });
    store.upsertConnectionAgent({
      connectionId: "conn-reval",
      agentId: "agent-reval",
      mode: "assisted",
      aiTiming: false,
    });
    advanceSeconds(3600);
    check(
      !store.claimDueJobs(200).some((claimed) => claimed.jobId === job.jobId),
      "assisted switch holds the queued job",
    );
    equal(store.job(job.jobId).status, "awaiting_approval", "queued job becomes awaiting_approval");
    store.approveJob(job.jobId, "owner");
    store.upsertConnectionAgent({
      connectionId: "conn-reval",
      agentId: "agent-reval",
      mode: "manual",
      aiTiming: false,
    });
    advanceSeconds(3600);
    store.claimDueJobs(200);
    equal(store.job(job.jobId).status, "cancelled", "manual switch cancels at claim");
    equal(store.job(job.jobId).lastError, "manual_mode", "manual cancellation reason is recorded");

    store.upsertConnectionAgent({
      connectionId: "conn-cap",
      agentId: "agent-cap",
      mode: "assisted",
      aiTiming: false,
      allowProactive: true,
      maxMessagesPerDay: 1,
    });
    const capContact = store.upsertContact({
      connectionId: "conn-cap",
      agentId: "agent-cap",
      phone: "5511933332222",
      optInStatus: "granted",
      optInSource: "form",
    });
    const first = store.enqueueSend({
      agentId: "agent-cap",
      connectionId: "conn-cap",
      contactId: capContact.contactId,
      body: "um",
      idempotencyKey: "cap-1",
    });
    const second = store.enqueueSend({
      agentId: "agent-cap",
      connectionId: "conn-cap",
      contactId: capContact.contactId,
      body: "dois",
      idempotencyKey: "cap-2",
    });
    store.approveJob(first.jobId, "owner");
    throwsCode(
      () => store.approveJob(second.jobId, "owner"),
      "daily_limit",
      "second approval would break the daily cap",
    );
    equal(store.job(second.jobId).status, "awaiting_approval", "capped job stays awaiting approval");
  });

  step("overdue jobs are re-spaced instead of bursting, and disconnects retry with backoff", () => {
    store.upsertConnectionAgent({
      connectionId: "conn-burst",
      agentId: "agent-burst",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
    });
    const jobs = ["5511922220001", "5511922220002", "5511922220003"].map((phone, index) => {
      const contact = store.upsertContact({
        connectionId: "conn-burst",
        agentId: "agent-burst",
        phone,
        optInStatus: "granted",
        optInSource: "form",
      });
      return store.enqueueSend({
        agentId: "agent-burst",
        connectionId: "conn-burst",
        contactId: contact.contactId,
        body: `burst ${index}`,
        idempotencyKey: `burst-${index}`,
      });
    });
    advanceSeconds(7200);
    db?.prepare("UPDATE wa_send_jobs SET not_before = ? WHERE connection_id = 'conn-burst'").run(
      new Date(nowMs - 3600_000).toISOString(),
    );
    const claimed = store.claimDueJobs(200).filter((job) => job.connectionId === "conn-burst");
    equal(claimed.length, 1, "only one overdue job is claimed at reopen");
    const waiting = jobs.map((job) => store.job(job.jobId)).filter((job) => job.status === "queued");
    equal(waiting.length, 2, "the other overdue jobs wait");
    check(
      waiting.every((job) => Date.parse(job.notBefore) >= nowMs + 120_000),
      "waiting jobs are re-spaced by the connection interval",
    );
    const first = claimed[0];
    check(first !== undefined, "one job was claimed");
    if (first) {
      const retried = store.retryJob(first.jobId, "whatsapp_connection_not-running");
      equal(retried.status, "queued", "disconnect reschedules instead of failing");
      check(Date.parse(retried.notBefore) > nowMs, "retry waits for backoff");
      advanceSeconds(3600);
      const reclaimed = store.claimDueJobs(200).filter((job) => job.jobId === first.jobId);
      equal(reclaimed.length, 1, "retried job is claimed again after backoff");
      equal(reclaimed[0]?.attempts, 2, "attempts accumulate");
      store.completeJob(first.jobId, "uncertain", "whatsapp_post_unconfirmed");
      advanceSeconds(3600);
      check(!store.claimDueJobs(200).some((job) => job.jobId === first.jobId), "uncertain job is never resent");
    }
  });

  step("send window defers proactive sends but never replies", () => {
    nowMs = Date.parse("2026-12-12T02:00:00.000Z");
    store.upsertConnectionAgent({
      connectionId: "conn-window",
      agentId: "agent-window",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
      sendWindowStartMinutes: 8 * 60,
      sendWindowEndMinutes: 20 * 60,
      sendWindowDaysMask: 127,
      sendWindowTimeZone: "America/Sao_Paulo",
    });
    const contact = store.upsertContact({
      connectionId: "conn-window",
      agentId: "agent-window",
      phone: "5511911113333",
      optInStatus: "granted",
      optInSource: "form",
    });
    const proactive = store.enqueueSend({
      agentId: "agent-window",
      connectionId: "conn-window",
      contactId: contact.contactId,
      body: "proativo",
      idempotencyKey: "window-proactive",
      proactive: true,
    });
    equal(proactive.notBefore, "2026-12-12T11:00:00.000Z", "proactive waits for the 08:00 Sao Paulo window");
    store.handleInboundText({
      agentId: "agent-window",
      connectionId: "conn-window",
      phone: contact.phone,
      text: "Oi, pode falar?",
    });
    const reply = store.enqueueSend({
      agentId: "agent-window",
      connectionId: "conn-window",
      contactId: contact.contactId,
      body: "resposta",
      idempotencyKey: "window-reply",
    });
    check(Date.parse(reply.notBefore) < Date.parse("2026-12-12T03:00:00.000Z"), "reply is not held by the window");
    advanceSeconds(60);
    const claimedReply = store.claimDueJobs(200).filter((job) => job.jobId === reply.jobId);
    equal(claimedReply.length, 1, "reply is claimed outside the window");
    store.completeJob(reply.jobId, "sent");
    nowMs = Date.parse("2026-12-12T11:00:00.000Z");
    const claimedProactive = store.claimDueJobs(200).filter((job) => job.jobId === proactive.jobId);
    equal(claimedProactive.length, 1, "proactive is claimed when the window opens");
    store.completeJob(proactive.jobId, "sent");
  });

  step("CSV quotes, city and segment import, placeholders render, skipped recovers", () => {
    store.upsertConnectionAgent({
      connectionId: "conn-csv",
      agentId: "agent-csv",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
    });
    const csv = [
      "nome,telefone,empresa,cidade,segmento",
      '"Maria Silva","11 98888-7777","Silva, Filhos LTDA","Campinas","Varejo"',
      '"Maria Outra","+55 11 98888-7777","Silva","Campinas","Varejo"',
      '"João Sem Consentimento","11 98888-6666","João ME","Valinhos","Serviços"',
    ].join("\n");
    const imported = store.importContactsCsv({
      connectionId: "conn-csv",
      agentId: "agent-csv",
      csv,
      optInSource: "confirmado:event_signup",
    });
    equal(imported.created.length, 2, "quoted CSV creates two contacts");
    equal(imported.duplicates.length, 1, "same phone in another format is a duplicate");
    const maria = imported.created.find((contact) => contact.name === "Maria Silva");
    equal(maria?.company, "Silva, Filhos LTDA", "quoted comma stays inside the company");
    equal(maria?.city, "Campinas", "city column imported");
    equal(maria?.segment, "Varejo", "segment column imported");
    const joao = imported.created.find((contact) => contact.name?.startsWith("João"));
    check(maria !== undefined && joao !== undefined, "both contacts exist");
    if (!maria || !joao) throw new Error("csv contacts missing");
    store.recordConsent({
      agentId: "agent-csv",
      connectionId: "conn-csv",
      contactId: joao.contactId,
      kind: "opt_out",
      source: "test",
    });
    const campaign = store.createCampaign({
      connectionId: "conn-csv",
      agentId: "agent-csv",
      name: "Cidade",
      objective: "Oi {nome}, da {empresa} em {cidade}!",
      contactIds: [maria.contactId, joao.contactId],
    });
    equal(campaign.added, 1, "only the eligible contact starts pending");
    store.setCampaignStatus(campaign.campaign.campaignId, "running", "owner");
    const mariaJob = store
      .listJobs({ connectionId: "conn-csv", contactId: maria.contactId })
      .find((job) => job.campaignId === campaign.campaign.campaignId);
    equal(mariaJob?.body, "Oi Maria, da Silva, Filhos LTDA em Campinas!", "placeholders render per contact");
    equal(store.campaignStats(campaign.campaign.campaignId).skipped, 1, "opted-out recipient is skipped");
    store.recordConsent({
      agentId: "agent-csv",
      connectionId: "conn-csv",
      contactId: joao.contactId,
      kind: "opt_in",
      source: "form",
    });
    store.setCampaignStatus(campaign.campaign.campaignId, "paused");
    store.setCampaignStatus(campaign.campaign.campaignId, "running");
    const joaoJob = store
      .listJobs({ connectionId: "conn-csv", contactId: joao.contactId })
      .find((job) => job.campaignId === campaign.campaign.campaignId && job.status === "queued");
    check(joaoJob !== undefined, "skipped recipient recovers on resume once eligible");
  });

  await stepAsync("team list import dedupes, campaign waits for approval, report reflects real numbers", async () => {
    store.upsertConnectionAgent({
      connectionId: "conn-team",
      agentId: "agent-team",
      mode: "assisted",
      aiTiming: false,
      allowProactive: true,
    });
    const optedOut = store.upsertContact({
      connectionId: "conn-team",
      agentId: "agent-team",
      phone: "5511900001111",
      name: "Já Saiu",
    });
    store.recordConsent({
      agentId: "agent-team",
      connectionId: "conn-team",
      contactId: optedOut.contactId,
      kind: "opt_out",
      source: "inbound_message",
    });
    const imported = await callTool(
      "whatsapp_import_contacts",
      {
        objective: "Prospecção de empresas locais",
        contacts: [
          {
            name: "Empresa Um",
            phone: "11 99000-2222",
            company: "Empresa Um",
            city: "Santos",
            segment: "Varejo",
            notes: "Loja de bairro, dor: fila no caixa",
          },
          { name: "Empresa Um Repetida", phone: "+55 11 9000-2222", company: "Empresa Um" },
          { name: "Quebrada", phone: "12345678" },
          { name: "Já Saiu", phone: "11 90000-1111" },
        ],
        createCampaign: { name: "Locais", message: "Oi {nome}, tudo bem?" },
      },
      "agent-team",
    );
    equal(imported.success, true, "list import succeeds for the specialist");
    equal((imported.data.created as unknown[]).length, 1, "one new contact enters the CRM");
    equal((imported.data.duplicates as unknown[]).length, 1, "duplicate in another format is reported");
    equal((imported.data.invalid as unknown[]).length, 1, "invalid phone is reported");
    equal((imported.data.optedOut as unknown[]).length, 1, "prior opt-out is reported");
    const created = (imported.data.created as Array<{ contactId: string; optInStatus: string }>)[0];
    equal(created?.optInStatus, "unknown", "list contact starts without consent");
    const campaign = imported.data.campaign as {
      campaign: { campaignId: string; status: string };
      stats: Record<string, number>;
    };
    equal(campaign.campaign.status, "draft", "campaign starts as draft awaiting human approval");
    equal(campaign.stats.skipped, 1, "only opted-out recipient is skipped; assisted unknown waits for approval");
    check(
      store
        .listActivity({ agentId: "agent-team", connectionId: "conn-team" })
        .some((a) => a.kind === "contacts_list_imported" && a.detail.sourceAgentId === "agent-team"),
      "list delivery is recorded with its source agent",
    );
    const stranger = await callTool(
      "whatsapp_import_contacts",
      { contacts: [{ phone: "11 90000-3333" }] },
      "agent-research",
    );
    equal(stranger.success, false, "research agent without a connection cannot import or send");
    if (!created) throw new Error("created contact missing");
    store.recordConsent({
      agentId: "agent-team",
      connectionId: "conn-team",
      contactId: created.contactId,
      kind: "opt_in",
      source: "form",
    });
    store.setCampaignStatus(campaign.campaign.campaignId, "running", "owner");
    const job = store.listJobs({ connectionId: "conn-team", contactId: created.contactId })[0];
    equal(job?.status, "awaiting_approval", "assisted campaign message waits for approval");
    check(job !== undefined, "campaign job exists");
    if (!job) throw new Error("campaign job missing");
    store.approveJob(job.jobId, "owner");
    advanceSeconds(7200);
    const claimed = store.claimDueJobs(200).filter((entry) => entry.jobId === job.jobId);
    equal(claimed.length, 1, "approved campaign job is claimed");
    store.completeJob(job.jobId, "sent");
    store.handleInboundText({
      agentId: "agent-team",
      connectionId: "conn-team",
      phone: "5511990002222",
      text: "Oi, achei caro",
    });
    store.addMemory({
      agentId: "agent-team",
      connectionId: "conn-team",
      contactId: created.contactId,
      kind: "objection",
      content: "Achou o preço alto",
    });
    const report = await callTool(
      "whatsapp_operation_report",
      { campaignId: campaign.campaign.campaignId },
      "agent-team",
    );
    equal(report.success, true, "operation report succeeds");
    const data = report.data.report as Record<string, unknown>;
    equal(data.contacted, 1, "report counts the contacted business");
    equal(data.replied, 1, "report counts the reply");
    equal((data.objections as unknown[]).length, 1, "report lists the recorded objection");
    check(Number(data.optOuts) >= 1, "report counts opt-outs");
  });

  step("cross-connection pending job blocks a second proactive approach", () => {
    store.upsertConnectionAgent({
      connectionId: "conn-cross-a",
      agentId: "agent-cross-a",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
    });
    store.upsertConnectionAgent({
      connectionId: "conn-cross-b",
      agentId: "agent-cross-b",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
    });
    const a = store.upsertContact({
      connectionId: "conn-cross-a",
      agentId: "agent-cross-a",
      phone: "5511999994444",
      optInStatus: "granted",
      optInSource: "form",
    });
    store.enqueueSend({
      agentId: "agent-cross-a",
      connectionId: "conn-cross-a",
      contactId: a.contactId,
      body: "primeira abordagem",
      idempotencyKey: "cross-a-1",
      proactive: true,
    });
    const b = store.upsertContact({
      connectionId: "conn-cross-b",
      agentId: "agent-cross-b",
      phone: "11 9999-4444",
      optInStatus: "granted",
      optInSource: "form",
    });
    throwsCode(
      () =>
        store.enqueueSend({
          agentId: "agent-cross-b",
          connectionId: "conn-cross-b",
          contactId: b.contactId,
          body: "segunda abordagem",
          idempotencyKey: "cross-b-1",
          proactive: true,
        }),
      "cross_connection_pending",
      "simultaneous proactive approach on another connection is blocked",
    );
    store.handleInboundText({ agentId: "agent-cross-b", connectionId: "conn-cross-b", phone: b.phone, text: "Oi!" });
    const reply = store.enqueueSend({
      agentId: "agent-cross-b",
      connectionId: "conn-cross-b",
      contactId: b.contactId,
      body: "resposta",
      idempotencyKey: "cross-b-reply",
    });
    equal(reply.status, "queued", "inbound reply is not blocked cross-connection");
  });

  step("upgrade from schema 78 keeps data and reopening is idempotent", () => {
    const upgradePath = join(root, "upgrade.db");
    const old = new DatabaseSync(upgradePath);
    migrateOpenBotDatabase(old, { throughVersion: 78 });
    const at = "2026-12-01T12:00:00.000Z";
    old
      .prepare(
        `INSERT INTO wa_connection_agents (connection_id, agent_id, mode, typing_min_seconds, typing_max_seconds,
           interval_min_seconds, interval_max_seconds, ai_timing, allow_proactive, max_messages_per_day, created_at, updated_at)
         VALUES ('conn-old', 'agent-old', 'automatic', 25, 40, 120, 600, 0, 1, 200, ?, ?)`,
      )
      .run(at, at);
    old
      .prepare(
        "INSERT INTO crm_pipelines (pipeline_id, name, kind, agent_id, connection_id, created_at, updated_at) VALUES ('pipe-old', 'Vendas', 'sales', 'agent-old', 'conn-old', ?, ?)",
      )
      .run(at, at);
    old
      .prepare(
        "INSERT INTO crm_pipeline_stages (stage_id, pipeline_id, name, color, position, created_at, updated_at) VALUES ('stage-old', 'pipe-old', 'Novo', 'secondary', 0, ?, ?)",
      )
      .run(at, at);
    old
      .prepare(
        `INSERT INTO wa_contacts (contact_id, connection_id, agent_id, phone, name, pipeline_id, stage_id, opt_in_status, created_at, updated_at)
         VALUES ('contact-old', 'conn-old', 'agent-old', '5511988887777', 'Antigo', 'pipe-old', 'stage-old', 'granted', ?, ?)`,
      )
      .run(at, at);
    old
      .prepare(
        `INSERT INTO wa_send_jobs (job_id, contact_id, connection_id, agent_id, body, status, not_before, typing_seconds,
           interval_seconds, idempotency_key, created_at, updated_at)
         VALUES ('job-old', 'contact-old', 'conn-old', 'agent-old', 'oi', 'queued', ?, 25, 120, 'old-1', ?, ?)`,
      )
      .run(at, at, at);
    old.close();
    const upgraded = new DatabaseSync(upgradePath);
    migrateOpenBotDatabase(upgraded);
    const upgradedStore = newStore(upgraded);
    equal(upgradedStore.contact("contact-old").name, "Antigo", "contact survives the upgrade");
    equal(upgradedStore.contact("contact-old").city, null, "new city column defaults to null");
    equal(upgradedStore.listStages("pipe-old")[0]?.name, "Novo", "pipeline stages survive the rename");
    equal(upgradedStore.job("job-old").kind, "reply", "old job gains a kind");
    equal(upgradedStore.connectionAgent("conn-old")?.sendWindowStartMinutes, null, "window defaults to unrestricted");
    migrateOpenBotDatabase(upgraded);
    const version = upgraded.prepare("SELECT max(version) AS version FROM schema_migrations").get() as {
      version: number;
    };
    equal(version.version, LATEST_SCHEMA_VERSION, "reopening after upgrade is idempotent");
    equal(upgradedStore.contact("contact-old").phone, "5511988887777", "data intact after second open");
    upgraded.close();
  });

  step("deleting an agent removes only its WhatsApp Agent Mode data", () => {
    store.upsertConnectionAgent({
      connectionId: "conn-del",
      agentId: "agent-del",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
    });
    const contact = store.upsertContact({
      connectionId: "conn-del",
      agentId: "agent-del",
      phone: "5511977776666",
      optInStatus: "granted",
      optInSource: "form",
    });
    store.addMemory({
      agentId: "agent-del",
      connectionId: "conn-del",
      contactId: contact.contactId,
      kind: "fact",
      content: "apagar",
    });
    store.createPipeline({ name: "Apagar", agentId: "agent-del", connectionId: "conn-del" });
    const campaign = store.createCampaign({
      connectionId: "conn-del",
      agentId: "agent-del",
      name: "Apagar",
      objective: "oi",
      contactIds: [contact.contactId],
    });
    store.enqueueSend({
      agentId: "agent-del",
      connectionId: "conn-del",
      contactId: contact.contactId,
      body: "oi",
      idempotencyKey: "del-1",
      campaignId: campaign.campaign.campaignId,
    });
    if (!db) throw new Error("db missing");
    deleteWaAgentData(db, "agent-del");
    for (const table of [
      "wa_connection_agents",
      "wa_contacts",
      "wa_contact_memories",
      "wa_consent_events",
      "wa_campaigns",
      "wa_send_jobs",
      "wa_activity",
      "wa_pipelines",
    ]) {
      const row = db.prepare(`SELECT count(*) AS total FROM ${table} WHERE agent_id = 'agent-del'`).get() as {
        total: number;
      };
      equal(row.total, 0, `${table} has no agent-del rows`);
    }
    const fk = db.prepare("PRAGMA foreign_key_check").all();
    equal(fk.length, 0, "foreign keys stay clean after deletion");
    check(store.listContacts({ agentId: "agent-a" }).length > 0, "other agents keep their contacts");
  });

  step("send window and city/segment round-trip through contract, service and team codec", () => {
    db?.prepare(
      `INSERT INTO projection_messaging_connections
         (connection_id, platform, workspace_id, workspace_name, enabled, created_at, updated_at)
       VALUES ('conn-int', 'whatsapp', '5511999990000', 'Int', 1, ?, ?)`,
    ).run(new Date(nowMs).toISOString(), new Date(nowMs).toISOString());
    const operations = createWaAgentModeOperations(store);
    const windowInput = {
      connectionId: "conn-int",
      agentId: "agent-int",
      mode: "automatic" as const,
      sendWindowStartMinutes: 480,
      sendWindowEndMinutes: 1_440,
      sendWindowDaysMask: 62,
      sendWindowTimeZone: "America/Sao_Paulo",
    };
    check(isWaAgentModeConnectionAgentInput(windowInput), "contract accepts the send window");
    check(
      !isWaAgentModeConnectionAgentInput({ ...windowInput, sendWindowDaysMask: 0 }),
      "contract rejects an empty day mask",
    );
    check(
      !isWaAgentModeConnectionAgentInput({ ...windowInput, sendWindowEndMinutes: 1_441 }),
      "contract rejects a window end past midnight",
    );
    const owner = operations.upsertConnectionAgent(parseWaAgentModeConnectionAgent(windowInput));
    equal(owner.sendWindowStartMinutes, 480, "service persists the window start");
    equal(owner.sendWindowEndMinutes, 1_440, "service persists the window end");
    equal(owner.sendWindowDaysMask, 62, "service persists the day mask");
    equal(owner.sendWindowTimeZone, "America/Sao_Paulo", "service persists the time zone");
    equal(
      operations.listConnectionAgents({ agentId: "agent-int" })[0]?.sendWindowStartMinutes,
      480,
      "listed owner carries the window so the panel section appears",
    );
    const cleared = operations.upsertConnectionAgent({
      connectionId: "conn-int",
      agentId: "agent-int",
      sendWindowStartMinutes: null,
      sendWindowEndMinutes: null,
      sendWindowDaysMask: null,
      sendWindowTimeZone: null,
    });
    equal(cleared.sendWindowStartMinutes, null, "null clears the window restriction");
    const restored = operations.upsertConnectionAgent(windowInput);
    check(isWaAgentModeConnectionAgent(restored), "output guard accepts the window fields");
    const legacyOwner: Record<string, unknown> = { ...restored };
    delete legacyOwner.sendWindowStartMinutes;
    delete legacyOwner.sendWindowEndMinutes;
    delete legacyOwner.sendWindowDaysMask;
    delete legacyOwner.sendWindowTimeZone;
    check(isWaAgentModeConnectionAgent(legacyOwner), "output guard still accepts an old owner without the window");

    const contactInput = {
      connectionId: "conn-int",
      agentId: "agent-int",
      phone: "5511999990077",
      name: "Loja Int",
      city: "Campinas",
      segment: "Varejo",
    };
    check(isWaAgentModeContactInput(contactInput), "contract accepts city and segment on create");
    const contact = operations.upsertContact(parseWaAgentModeContact(contactInput));
    equal(contact.city, "Campinas", "service persists city on create");
    equal(contact.segment, "Varejo", "service persists segment on create");
    const patchInput = {
      agentId: "agent-int",
      connectionId: "conn-int",
      contactId: contact.contactId,
      patch: { city: "Santos", segment: null },
    };
    check(isWaAgentModeUpdateContactInput(patchInput), "contract accepts city and segment on patch");
    const patched = operations.updateContact(parseWaAgentModeUpdateContact(patchInput));
    equal(patched.city, "Santos", "service persists city on patch");
    equal(patched.segment, null, "service clears segment on patch");
    check(isWaAgentModeContact(patched), "output guard accepts city and segment");
    const legacyContact: Record<string, unknown> = { ...patched };
    delete legacyContact.city;
    delete legacyContact.segment;
    check(isWaAgentModeContact(legacyContact), "output guard still accepts an old contact without city/segment");

    const upsertOwnerCodec = WHATSAPP_AGENT_MODE_CODECS.get(WHATSAPP_AGENT_MODE_ROUTES.upsertConnectionAgent);
    check(upsertOwnerCodec !== undefined, "team codec exists for upsertConnectionAgent");
    const decodedRequest = upsertOwnerCodec?.request(windowInput) as Record<string, unknown>;
    equal(decodedRequest.sendWindowDaysMask, 62, "team codec keeps the day mask in the request");
    const decodedOwner = upsertOwnerCodec?.response(200, restored) as Record<string, unknown>;
    equal(decodedOwner.sendWindowTimeZone, "America/Sao_Paulo", "team codec keeps the time zone in the response");
    const decodedLegacyOwner = upsertOwnerCodec?.response(200, legacyOwner) as Record<string, unknown>;
    equal(decodedLegacyOwner.sendWindowStartMinutes, undefined, "team codec accepts an old host owner");
    const upsertContactCodec = WHATSAPP_AGENT_MODE_CODECS.get(WHATSAPP_AGENT_MODE_ROUTES.upsertContact);
    const decodedContactRequest = upsertContactCodec?.request(contactInput) as Record<string, unknown>;
    equal(decodedContactRequest.city, "Campinas", "team codec keeps city in the request");
    const decodedContact = upsertContactCodec?.response(200, patched) as Record<string, unknown>;
    equal(decodedContact.city, "Santos", "team codec keeps city in the response");
    const updateContactCodec = WHATSAPP_AGENT_MODE_CODECS.get(WHATSAPP_AGENT_MODE_ROUTES.updateContact);
    const decodedPatch = updateContactCodec?.request(patchInput) as { patch: Record<string, unknown> };
    equal(decodedPatch.patch.city, "Santos", "team codec keeps city in the patch");
  });

  await stepAsync("manual fromMe, sticker and location reach the agent-controlled flow", async () => {
    const me = "5511999990000";
    const contactJid = "5511999990077@s.whatsapp.net";
    const rules = {
      ownNumber: false,
      agentControlled: true,
      agentBlocked: new Set<string>(),
      contacts: new Map<string, string>(),
      groups: new Set<string>(),
      readOnly: new Set<string>(),
      everyMessage: new Set<string>(),
    };
    const context = (overrides: Record<string, unknown> = {}) => ({
      me: { number: me, lid: null },
      openedAt: Date.now(),
      now: Date.now(),
      rules,
      chats: new WhatsAppChatState(),
      isOwnPost: () => false,
      threadOf: () => null,
      numberForLid: async () => null,
      ...overrides,
    });
    const waMessage = (input: {
      chat: string;
      fromMe?: boolean;
      content: Record<string, unknown>;
      id: string;
    }): WAMessage =>
      ({
        key: { remoteJid: input.chat, fromMe: input.fromMe ?? false, id: input.id },
        message: input.content,
        messageTimestamp: Math.floor(Date.now() / 1_000),
        pushName: "Someone",
      }) as WAMessage;

    const manual = await whatsAppInbound(
      waMessage({ chat: contactJid, fromMe: true, content: { conversation: "1" }, id: "INT-MANUAL" }),
      context(),
    );
    equal(manual?.type, "message", "manual fromMe direct message is delivered, not treated as an approval");
    if (manual?.type !== "message") throw new Error("manual event missing");
    equal(manual.message.fromMe, true, "manual message is marked fromMe");
    equal(manual.message.authorId, me, "manual message author is the number itself");
    equal(manual.message.platformChannelId, contactJid, "manual message keeps the contact chat");

    const ownPost = await whatsAppInbound(
      waMessage({ chat: contactJid, fromMe: true, content: { conversation: "oi" }, id: "INT-OWN" }),
      context({ isOwnPost: () => true }),
    );
    equal(ownPost, null, "the agent's own post is still dropped");

    const history = await whatsAppInbound(
      waMessage({ chat: contactJid, fromMe: true, content: { conversation: "oi" }, id: "INT-HIST" }),
      context({ historyOnly: true }),
    );
    equal(history, null, "history sync fromMe stays history-only");

    const personal = await whatsAppInbound(
      waMessage({ chat: contactJid, fromMe: true, content: { conversation: "oi" }, id: "INT-PERS" }),
      context({
        rules: { ...rules, ownNumber: true, agentControlled: false, contacts: new Map([["5511999990077", "Loja"]]) },
      }),
    );
    equal(personal, null, "personal number fromMe stays history-only");

    const group = await whatsAppInbound(
      waMessage({ chat: "123@g.us", fromMe: true, content: { conversation: "oi" }, id: "INT-GROUP" }),
      context(),
    );
    equal(group, null, "group fromMe does not enter the agent-controlled flow");

    const selfChat = await whatsAppInbound(
      waMessage({ chat: `${me}@s.whatsapp.net`, fromMe: true, content: { conversation: "oi" }, id: "INT-SELF" }),
      context(),
    );
    equal(selfChat?.type, "message", "self-chat keeps the original orchestrator flow");

    const sticker = await whatsAppInbound(
      waMessage({ chat: contactJid, content: { stickerMessage: { mimetype: "image/webp" } }, id: "INT-STICKER" }),
      context(),
    );
    equal(sticker?.type, "message", "sticker is delivered");
    if (sticker?.type !== "message") throw new Error("sticker event missing");
    equal(sticker.message.contentKind, "sticker", "sticker carries its kind");
    equal(sticker.message.text, "[figurinha]", "sticker is recorded as a marker");

    const location = await whatsAppInbound(
      waMessage({
        chat: contactJid,
        content: {
          locationMessage: { degreesLatitude: -23.55, degreesLongitude: -46.63, name: "Loja", address: "Centro" },
        },
        id: "INT-LOC",
      }),
      context(),
    );
    equal(location?.type, "message", "location is delivered");
    if (location?.type !== "message") throw new Error("location event missing");
    equal(location.message.contentKind, "location", "location carries its kind");
    equal(location.message.text, "[localização: Loja - Centro -23.55, -46.63]", "location marker keeps payload data");

    const bareLocation = await whatsAppInbound(
      waMessage({ chat: contactJid, content: { locationMessage: {} }, id: "INT-LOC2" }),
      context(),
    );
    if (bareLocation?.type !== "message") throw new Error("bare location event missing");
    equal(bareLocation.message.text, "[localização]", "location without payload data invents nothing");
  });

  step("converting a dedicated number clears orchestrator and allowed senders", () => {
    const now = new Date(nowMs).toISOString();
    db?.prepare(
      `INSERT INTO projection_messaging_connections
       (connection_id, platform, workspace_id, workspace_name, enabled, orchestrator_agent_id, created_at, updated_at)
       VALUES ('conn-convert', 'whatsapp', '5511900000099', 'Convert', 1, 'agent-orchestrator', ?, ?)`,
    ).run(now, now);
    db?.prepare(
      `INSERT INTO projection_messaging_allowed_senders (connection_id, sender_id, kind, name, created_at)
       VALUES ('conn-convert', '5511999990001', 'contact', 'Ana', ?)`,
    ).run(now);
    const operations = createWaAgentModeOperations(store);
    operations.upsertConnectionAgent({ connectionId: "5511900000099", agentId: "agent-convert", mode: "assisted" });
    const row = db
      ?.prepare(
        "SELECT orchestrator_agent_id AS orchestrator FROM projection_messaging_connections WHERE connection_id = 'conn-convert'",
      )
      .get() as { orchestrator: string | null };
    equal(row.orchestrator, null, "orchestrator cleared on conversion to agent control");
    const senders = db
      ?.prepare(
        "SELECT count(*) AS total FROM projection_messaging_allowed_senders WHERE connection_id = 'conn-convert'",
      )
      .get() as { total: number };
    equal(senders.total, 0, "allowed senders cleared on conversion to agent control");
    equal(store.connectionAgent("conn-convert")?.agentId, "agent-convert", "specialist owns the converted number");
  });

  step("specialist prompt carries no orchestrator posting instructions", () => {
    const text = messagingPromptText({
      platform: "whatsapp",
      workspaceName: "5511900000099",
      isDirect: true,
      fromOwner: false,
      postsAsOwner: false,
      place: "direct message",
      authorName: "Ana",
      authorId: "5511999990001",
      mentioned: false,
      everyMessage: false,
      text: "oi",
      context: [],
      replyTo: null,
      skippedFiles: [],
      memories: [],
      guidanceRead: false,
      agentMode: {
        connectionId: "conn-convert",
        contactId: null,
        mode: "assisted",
        effectiveMode: "assisted",
        optInStatus: null,
        paused: false,
        summary: null,
        memories: [],
      },
    });
    check(!text.includes("post it to them with openbot.messaging_post"), "no messaging_post instruction for contacts");
    check(text.includes("openbot.messaging_post is blocked"), "prompt states messaging_post is blocked");
    check(!text.includes("openbot.messaging_history reads"), "no messaging_history instruction for contacts");
  });

  await stepAsync("hardening: derived proactive, explicit authorization, allowlist, dedupe, limits", async () => {
    store.upsertConnectionAgent({
      connectionId: "conn-hard",
      agentId: "agent-hard",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
    });
    const unknown = store.upsertContact({
      connectionId: "conn-hard",
      agentId: "agent-hard",
      phone: "5511912340001",
      name: "Desconhecido",
    });
    // Declaring proactive=false does not change the derived kind; in
    // automatic mode the connection authorization queues it anyway.
    const lying = await callTool(
      "whatsapp_send_message",
      { contactId: unknown.contactId, text: "Oi", proactive: false },
      "agent-hard",
      true,
    );
    equal(lying.success, true, "automatic mode queues unknown contact without per-contact authorization");
    equal((lying.data.job as { kind: string }).kind, "proactive", "derived proactive kind is honest");
    // Explicit phone+name in a person turn is the recorded authorization.
    const explicit = await callTool(
      "whatsapp_send_message",
      { phone: "11 91234-0002", name: "Padaria Explicit", text: "Olá, posso apresentar?" },
      "agent-hard",
      true,
    );
    equal(explicit.success, true, "explicit phone+name user send queues");
    equal((explicit.data.job as { kind: string }).kind, "proactive", "explicit new-contact send is proactive");
    const noName = await callTool("whatsapp_send_message", { phone: "11 91234-0003", text: "Oi" }, "agent-hard", true);
    equal(noName.success, true, "automatic mode sends to unknown phone without name or record");
    // Allowlist: unknown contacts with queued jobs are deliverable.
    if (!db) throw new Error("db missing");
    const messagingStore = new MessagingStore({ connection: db } as never);
    const allowed = messagingStore.agentModeAllowedContacts("conn-hard").map((entry) => entry.phone);
    check(allowed.includes("5511912340002"), "unknown contact with queued job is in the allowlist");
    check(allowed.includes("5511912340001"), "unknown contact with queued automatic job is in the allowlist");
    // Dedupe: same normalized body in the short window returns the same job.
    const granted = store.upsertContact({
      connectionId: "conn-hard",
      agentId: "agent-hard",
      phone: "5511912340004",
      name: "Consentiu",
      optInStatus: "granted",
      optInSource: "form",
    });
    const first = store.enqueueSend({
      agentId: "agent-hard",
      connectionId: "conn-hard",
      contactId: granted.contactId,
      body: "Obrigado pelo retorno!",
      idempotencyKey: "hard-dedupe-1",
      proactive: true,
    });
    const repeated = store.enqueueSend({
      agentId: "agent-hard",
      connectionId: "conn-hard",
      contactId: granted.contactId,
      body: "  obrigado   pelo retorno! ",
      idempotencyKey: "hard-dedupe-2",
      proactive: true,
    });
    equal(repeated.jobId, first.jobId, "same normalized body in 5min dedupes to the same job");
    // Limits: store truncates to contract limits; tools reject over-limit.
    const longName = store.upsertContact({
      connectionId: "conn-hard",
      agentId: "agent-hard",
      phone: "5511912340005",
      name: "N".repeat(500),
      tags: ["t".repeat(100)],
    });
    equal(longName.name?.length, 200, "contact name truncated to contract limit 200");
    equal(longName.tags[0]?.length, 40, "tag truncated to contract limit 40");
    const memory = store.addMemory({
      agentId: "agent-hard",
      connectionId: "conn-hard",
      contactId: granted.contactId,
      kind: "note",
      content: "m".repeat(5_000),
    });
    equal(memory.content.length, 4_000, "memory truncated to 4000");
    const longJob = store.enqueueSend({
      agentId: "agent-hard",
      connectionId: "conn-hard",
      contactId: granted.contactId,
      body: "b".repeat(5_000),
      idempotencyKey: "hard-long-body",
      proactive: true,
    });
    equal(longJob.body.length, 4_096, "job body truncated to 4096");
    const zodFailure = await callTool(
      "whatsapp_update_contact",
      { contactId: granted.contactId, name: "N".repeat(201) },
      "agent-hard",
      true,
    );
    equal(zodFailure.success, false, "over-limit tool argument fails as a tool failure");
    check(String(zodFailure.data.error).includes("invalid_arguments"), "Zod issues return to the agent");
    check(String(zodFailure.data.error).includes("name"), "Zod failure names the field");
    // Opt-out false positive and invalid DDD.
    check(!isOptOutText("não quero mais esse plano, quero o outro"), "plan switch is not opt-out");
    check(!isOptOutText("não quero mais"), "bare não quero mais is not opt-out");
    throwsCode(() => normalizePhone("20 99999-0000"), "invalid_phone", "nonexistent DDD 20 is refused");
    throwsCode(() => normalizePhone("+55 23 99999-0000"), "invalid_phone", "nonexistent DDD 23 is refused");
  });

  step("hardening: follow-up gate, report replied, campaign tick, CSV, rhythm swap", () => {
    // Follow-up with text passes the proactive gate.
    store.upsertConnectionAgent({
      connectionId: "conn-hard-fu",
      agentId: "agent-hard-fu",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
    });
    const cold = store.upsertContact({
      connectionId: "conn-hard-fu",
      agentId: "agent-hard-fu",
      phone: "5511912340010",
      name: "Frio",
    });
    store.scheduleFollowup({
      agentId: "agent-hard-fu",
      connectionId: "conn-hard-fu",
      contactId: cold.contactId,
      nextActivityAt: futureIso(60),
      text: "Oi, viu a proposta?",
    });
    advanceSeconds(61);
    const fuResult = store.processDueFollowups();
    check(fuResult.executed >= 1, "cold follow-up executes in automatic mode with no record");
    equal(store.listJobs({ connectionId: "conn-hard-fu" }).length, 1, "cold follow-up queues one job");
    // Report: outbound-only contact is contacted, not replied.
    const reportContact = store.upsertContact({
      connectionId: "conn-hard-fu",
      agentId: "agent-hard-fu",
      phone: "5511912340011",
      name: "Relatório",
      optInStatus: "granted",
      optInSource: "form",
    });
    const reportJob = store.enqueueSend({
      agentId: "agent-hard-fu",
      connectionId: "conn-hard-fu",
      contactId: reportContact.contactId,
      body: "Proposta enviada",
      idempotencyKey: "hard-report-1",
      proactive: true,
    });
    advanceSeconds(3600);
    store.claimDueJobs(200);
    store.completeJob(reportJob.jobId, "sent");
    let report = store.operationReport({ agentId: "agent-hard-fu", connectionId: "conn-hard-fu" });
    equal(report.contacted, 1, "report counts contacted");
    equal(report.replied, 0, "outbound-only contact is not replied");
    advanceSeconds(60);
    store.handleInboundText({
      agentId: "agent-hard-fu",
      connectionId: "conn-hard-fu",
      phone: reportContact.phone,
      text: "Recebi, obrigado",
    });
    report = store.operationReport({ agentId: "agent-hard-fu", connectionId: "conn-hard-fu" });
    equal(report.replied, 1, "inbound after send counts as replied");
    // Campaign tick: transient daily_limit skip resumes next day, then completes.
    store.upsertConnectionAgent({
      connectionId: "conn-hard-camp",
      agentId: "agent-hard-camp",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
      maxMessagesPerDay: 1,
    });
    const campContacts = ["5511912340020", "5511912340021"].map((phone) =>
      store.upsertContact({
        connectionId: "conn-hard-camp",
        agentId: "agent-hard-camp",
        phone,
        optInStatus: "granted",
        optInSource: "form",
      }),
    );
    const camp = store.createCampaign({
      connectionId: "conn-hard-camp",
      agentId: "agent-hard-camp",
      name: "Tick",
      objective: "Oi {nome}",
      contactIds: campContacts.map((contact) => contact.contactId),
    });
    store.setCampaignStatus(camp.campaign.campaignId, "running", "owner");
    equal(store.campaignStats(camp.campaign.campaignId).queued, 1, "daily cap queues one campaign recipient");
    equal(store.campaignStats(camp.campaign.campaignId).skipped, 1, "daily cap skips the second recipient");
    advanceSeconds(3600);
    for (const job of store.claimDueJobs(200).filter((entry) => entry.campaignId === camp.campaign.campaignId))
      store.completeJob(job.jobId, "sent");
    check(store.campaign(camp.campaign.campaignId).status === "running", "campaign stays running with transient skip");
    advanceSeconds(24 * 3600);
    const ticked = store.processRunningCampaigns();
    check(ticked.retried >= 1, "tick retries the transient daily_limit skip");
    equal(store.campaignStats(camp.campaign.campaignId).queued, 1, "transient skip queued after tick");
    advanceSeconds(3600);
    for (const job of store.claimDueJobs(200).filter((entry) => entry.campaignId === camp.campaign.campaignId))
      store.completeJob(job.jobId, "sent");
    equal(
      store.campaign(camp.campaign.campaignId).status,
      "completed",
      "campaign auto-completes when nothing is pending",
    );
    // CSV: semicolon delimiter, landline warning, plain source grants nothing,
    // explicit opt_in column grants, field cap and row cap report invalid.
    store.upsertConnectionAgent({
      connectionId: "conn-hard-csv",
      agentId: "agent-hard-csv",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
    });
    const semi = store.importContactsCsv({
      connectionId: "conn-hard-csv",
      agentId: "agent-hard-csv",
      csv: "nome;telefone;opt_in\nLoja Fixo;11 3456-7890;sim\nLoja Celular;11 91234-0030;não",
      optInSource: "lista_comprada",
    });
    equal(semi.created.length, 2, "semicolon CSV imports");
    equal(
      semi.created.find((contact) => contact.name === "Loja Fixo")?.optInStatus,
      "granted",
      "explicit opt_in column grants",
    );
    equal(
      semi.created.find((contact) => contact.name === "Loja Celular")?.optInStatus,
      "unknown",
      "plain optInSource grants nothing",
    );
    check(
      semi.warnings.some((warning) => warning.includes("fixo")),
      "landline import warns",
    );
    const tabbed = store.importContactsCsv({
      connectionId: "conn-hard-csv",
      agentId: "agent-hard-csv",
      csv: "nome\ttelefone\nLoja Tab\t11 91234-0031",
    });
    equal(tabbed.created.length, 1, "tab CSV imports");
    const capped = store.importContactsCsv({
      connectionId: "conn-hard-csv",
      agentId: "agent-hard-csv",
      csv: `nome,telefone\n${"x".repeat(4_001)},11912340032`,
    });
    deepEqual(capped.invalid, [{ line: 2, reason: "field_too_long" }], "oversized field is invalid");
    const many = store.importContactsCsv({
      connectionId: "conn-hard-csv",
      agentId: "agent-hard-csv",
      csv: `telefone\n${Array.from({ length: 5_001 }, () => "123").join("\n")}`,
    });
    check(
      many.invalid.some((entry) => entry.reason === "too_many_rows"),
      "row cap reports too_many_rows",
    );
    // Rhythm preserved on agent swap; consent/activity history migrates.
    store.upsertConnectionAgent({
      connectionId: "conn-hard-swap",
      agentId: "agent-hard-old",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
      typingMinSeconds: 30,
      typingMaxSeconds: 35,
      intervalMinSeconds: 180,
      intervalMaxSeconds: 300,
    });
    const swapContact = store.upsertContact({
      connectionId: "conn-hard-swap",
      agentId: "agent-hard-old",
      phone: "5511912340040",
      name: "Troca",
    });
    store.recordConsent({
      agentId: "agent-hard-old",
      connectionId: "conn-hard-swap",
      contactId: swapContact.contactId,
      kind: "opt_in",
      source: "form",
    });
    const swapped = store.upsertConnectionAgent({ connectionId: "conn-hard-swap", agentId: "agent-hard-new" });
    equal(swapped.typingMinSeconds, 30, "swap preserves typing minimum");
    equal(swapped.intervalMaxSeconds, 300, "swap preserves interval maximum");
    check(
      store
        .listActivity({ agentId: "agent-hard-new", connectionId: "conn-hard-swap" })
        .some((a) => a.kind === "consent_opt_in"),
      "activity history migrates to the new responsible agent",
    );
    equal(store.contact(swapContact.contactId).agentId, "agent-hard-new", "contact migrates on swap");
  });

  await stepAsync("hardening: dispatcher classifies definitive adapter failures as failed", async () => {
    const dispatchPath = join(root, "dispatch.db");
    const dispatchDb = new DatabaseSync(dispatchPath);
    try {
      migrateOpenBotDatabase(dispatchDb);
      const dispatchStore = newStore(dispatchDb);
      dispatchStore.upsertConnectionAgent({
        connectionId: "conn-dispatch",
        agentId: "agent-dispatch",
        mode: "automatic",
        aiTiming: false,
        allowProactive: true,
      });
      const mkJob = (phone: string, key: string) => {
        const contact = dispatchStore.upsertContact({
          connectionId: "conn-dispatch",
          agentId: "agent-dispatch",
          phone,
          optInStatus: "granted",
          optInSource: "form",
        });
        return dispatchStore.enqueueSend({
          agentId: "agent-dispatch",
          connectionId: "conn-dispatch",
          contactId: contact.contactId,
          body: `msg ${key}`,
          idempotencyKey: key,
          proactive: true,
        });
      };
      const refused = mkJob("5511912340050", "dispatch-refused");
      advanceSeconds(3600);
      const dispatcher = createWaAgentModeDispatcher({
        store: dispatchStore,
        post: () => Effect.succeed({ failure: "unknown" as const, code: "place_not_allowed" }),
        warn: () => {},
      });
      await dispatcher.tick();
      equal(dispatchStore.job(refused.jobId).status, "failed", "place_not_allowed fails, not uncertain");
      equal(dispatchStore.job(refused.jobId).lastError, "place_not_allowed", "definitive code is recorded");
      const noAccount = mkJob("5511912340051", "dispatch-no-account");
      advanceSeconds(3600);
      const throwing = createWaAgentModeDispatcher({
        store: dispatchStore,
        post: () => Effect.die(new Error("no_account")),
        warn: () => {},
      });
      await throwing.tick();
      equal(dispatchStore.job(noAccount.jobId).status, "failed", "thrown no_account fails, not uncertain");
      const unconfirmed = mkJob("5511912340052", "dispatch-unconfirmed");
      advanceSeconds(3600);
      const unknown = createWaAgentModeDispatcher({
        store: dispatchStore,
        post: () => Effect.succeed({ failure: "unknown" as const }),
        warn: () => {},
      });
      await unknown.tick();
      equal(dispatchStore.job(unconfirmed.jobId).status, "uncertain", "unconfirmed delivery stays uncertain");
    } finally {
      dispatchDb.close();
    }
  });

  await stepAsync("studio.12: typing presence composing before send, paused after", async () => {
    const presPath = join(root, "presence.db");
    const presDb = new DatabaseSync(presPath);
    try {
      migrateOpenBotDatabase(presDb);
      const presStore = newStore(presDb);
      presStore.upsertConnectionAgent({
        connectionId: "conn-presence",
        agentId: "agent-presence",
        mode: "automatic",
        aiTiming: false,
        allowProactive: true,
      });
      const contact = presStore.upsertContact({
        connectionId: "conn-presence",
        agentId: "agent-presence",
        phone: "5511912340060",
        optInStatus: "granted",
        optInSource: "form",
      });
      const job = presStore.enqueueSend({
        agentId: "agent-presence",
        connectionId: "conn-presence",
        contactId: contact.contactId,
        body: "digitando de verdade",
        idempotencyKey: "presence-1",
        proactive: true,
      });
      check(job.typingSeconds > 0, "queued job carries a typing window");
      const events: string[] = [];
      const dispatcher = createWaAgentModeDispatcher({
        store: presStore,
        now: () => nowMs,
        presence: (_connectionId, placeId, state) =>
          Effect.sync(() => {
            events.push(`${state}:${placeId}`);
          }),
        post: (_connectionId, placeId) =>
          Effect.sync(() => {
            events.push(`post:${placeId}`);
            return { posted: true as const };
          }),
        warn: () => {},
      });
      await dispatcher.tick();
      deepEqual(events, ["composing:5511912340060@s.whatsapp.net"], "composing shows during the typing window");
      equal(presStore.job(job.jobId).status, "queued", "job still waits while composing");
      advanceSeconds(3600);
      await dispatcher.tick();
      deepEqual(
        events,
        [
          "composing:5511912340060@s.whatsapp.net",
          "post:5511912340060@s.whatsapp.net",
          "paused:5511912340060@s.whatsapp.net",
        ],
        "paused follows the real send to the same contact",
      );
      equal(presStore.job(job.jobId).status, "sent", "job sent after presence");
      const immediate = presStore.enqueueSend({
        agentId: "agent-presence",
        connectionId: "conn-presence",
        contactId: contact.contactId,
        body: "agora",
        idempotencyKey: "presence-2",
        proactive: true,
        ownerImmediate: true,
      });
      equal(immediate.typingSeconds, 0, "owner immediate skips the typing window");
      await dispatcher.tick();
      equal(events.filter((event) => event.startsWith("composing")).length, 1, "immediate sends without composing");
      equal(presStore.job(immediate.jobId).status, "sent", "immediate job sent");
    } finally {
      presDb.close();
    }
  });

  await stepAsync("studio.8: tighten-only brake, wake, conversation, stage, day cap, idempotency scope", async () => {
    store.upsertConnectionAgent({
      connectionId: "conn-s8",
      agentId: "agent-s8",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
      sendWindowStartMinutes: 480,
      sendWindowEndMinutes: 1080,
      sendWindowDaysMask: 127,
      sendWindowTimeZone: "America/Sao_Paulo",
    });
    const contact = store.upsertContact({
      connectionId: "conn-s8",
      agentId: "agent-s8",
      phone: "5511911112222",
      name: "Freio",
      optInStatus: "granted",
      optInSource: "form",
    });
    // Human imposes manual + pause (store path = UI/IPC path).
    store.updateContact("agent-s8", "conn-s8", contact.contactId, { modeOverride: "manual", paused: true });
    for (const [tool, args] of [
      ["whatsapp_update_contact", { contactId: contact.contactId, modeOverride: null }],
      ["whatsapp_update_contact", { contactId: contact.contactId, modeOverride: "automatic" }],
      ["whatsapp_update_contact", { contactId: contact.contactId, modeOverride: "assisted" }],
      ["whatsapp_update_contact", { contactId: contact.contactId, paused: false }],
      ["whatsapp_pause_contact", { contactId: contact.contactId, paused: false }],
    ] as const) {
      const refused = await callTool(tool, args, "agent-s8");
      equal(refused.success, false, `${tool} loosening is refused`);
      check(
        String(refused.data.error).includes("agent_cannot_loosen_brake"),
        `${tool} refusal carries the stable code`,
      );
    }
    equal(store.contact(contact.contactId).modeOverride, "manual", "manual override survives agent attempts");
    equal(store.contact(contact.contactId).paused, true, "pause survives agent attempts");
    // Tightening still works.
    const tightened = await callTool(
      "whatsapp_update_contact",
      { contactId: contact.contactId, modeOverride: "manual", paused: true },
      "agent-s8",
    );
    equal(tightened.success, true, "tightening the brake is allowed");
    // Human releases; agent may tighten assisted over automatic, not loosen back.
    store.updateContact("agent-s8", "conn-s8", contact.contactId, { modeOverride: null, paused: false });
    const assisted = await callTool(
      "whatsapp_update_contact",
      { contactId: contact.contactId, modeOverride: "assisted" },
      "agent-s8",
    );
    equal(assisted.success, true, "assisted over automatic tightens");
    const loosenAssisted = await callTool(
      "whatsapp_update_contact",
      { contactId: contact.contactId, modeOverride: null },
      "agent-s8",
    );
    equal(loosenAssisted.success, false, "clearing assisted back to automatic is refused");
    store.updateContact("agent-s8", "conn-s8", contact.contactId, { modeOverride: null });

    // No-text follow-up wakes through the dispatcher; busy retries, gates cancel.
    store.scheduleFollowup({
      agentId: "agent-s8",
      connectionId: "conn-s8",
      contactId: contact.contactId,
      nextActivityAt: futureIso(60),
      note: "Perguntar da proposta",
    });
    advanceSeconds(61);
    const wakes: string[] = [];
    let busyOnce = true;
    const dispatcher = createWaAgentModeDispatcher({
      store,
      post: () => Effect.succeed({ posted: true as const }),
      warn: () => {},
      wake: async (due) => {
        wakes.push(due.contactId);
        equal(due.note, "Perguntar da proposta", "wake carries the follow-up note");
        if (busyOnce) {
          busyOnce = false;
          return "busy" as const;
        }
        return "queued" as const;
      },
    });
    await dispatcher.tick();
    equal(wakes.length, 1, "dispatcher tried to wake the specialist");
    check(store.contact(contact.contactId).nextActivityAt !== null, "busy wake keeps the schedule for retry");
    await dispatcher.tick();
    equal(wakes.length, 2, "dispatcher retried the wake");
    equal(store.contact(contact.contactId).nextActivityAt, null, "queued wake clears the schedule");
    // Reply before due cancels the wake.
    store.scheduleFollowup({
      agentId: "agent-s8",
      connectionId: "conn-s8",
      contactId: contact.contactId,
      nextActivityAt: futureIso(60),
    });
    store.handleInboundText({ agentId: "agent-s8", connectionId: "conn-s8", phone: contact.phone, text: "Oi, voltei" });
    advanceSeconds(61);
    equal(store.processDueFollowups().wakes.length, 0, "contact reply cancels the no-text follow-up wake");

    // Conversation: persisted history + jobs, scoped, deduped.
    const job = store.enqueueSend({
      agentId: "agent-s8",
      connectionId: "conn-s8",
      contactId: contact.contactId,
      body: "Mensagem da conversa",
      idempotencyKey: "s8-conv-1",
    });
    advanceSeconds(3600);
    store.claimDueJobs(200);
    store.completeJob(job.jobId, "sent");
    const sentAt = new Date(nowMs).toISOString();
    db?.prepare(
      `INSERT OR IGNORE INTO projection_messaging_connections
         (connection_id, platform, workspace_id, workspace_name, enabled, created_at, updated_at)
       VALUES ('conn-s8', 'whatsapp', '5511900000000', 'S8', 1, ?, ?)`,
    ).run(sentAt, sentAt);
    db?.prepare(
      `INSERT INTO projection_messaging_history
         (connection_id, platform_channel_id, message_id, thread_key, author_id, author_name, text, sent_at, files_json, saved_at)
       VALUES (?, ?, ?, 'dm', ?, ?, ?, ?, '[]', ?)`,
    ).run(
      "conn-s8",
      `${contact.phone}@s.whatsapp.net`,
      "hist-in-1",
      contact.phone,
      "Freio",
      "Oi, voltei",
      sentAt,
      sentAt,
    );
    db?.prepare(
      `INSERT INTO projection_messaging_history
         (connection_id, platform_channel_id, message_id, thread_key, author_id, author_name, text, sent_at, files_json, saved_at)
       VALUES (?, ?, ?, 'dm', ?, 'OpenBot', ?, ?, '[]', ?)`,
    ).run(
      "conn-s8",
      `${contact.phone}@s.whatsapp.net`,
      "hist-out-1",
      "5511900000000",
      "Mensagem da conversa",
      sentAt,
      sentAt,
    );
    const messages = store.listMessages({ agentId: "agent-s8", connectionId: "conn-s8", contactId: contact.contactId });
    equal(messages.length, 2, "conversation merges history and dedupes the sent job");
    equal(messages[0]?.direction, "inbound", "received message is inbound");
    equal(messages[1]?.direction, "outbound", "sent message is outbound");
    throwsCode(
      () => store.listMessages({ agentId: "agent-other", connectionId: "conn-s8", contactId: contact.contactId }),
      "contact_out_of_scope",
      "conversation is scoped to the responsible agent",
    );

    // createStage at a position, positions renumbered.
    const pipeline = store.createPipeline({ name: "S8", connectionId: "conn-s8", agentId: "agent-s8" });
    const created = store.createStage({
      pipelineId: pipeline.pipeline.pipelineId,
      name: "Proposta enviada",
      position: 1,
    });
    equal(created.position, 1, "new stage lands at the requested position");
    const stageNames = store.listStages(pipeline.pipeline.pipelineId).map((stage) => stage.name);
    equal(stageNames[1], "Proposta enviada", "stage order reflects the insertion");
    deepEqual(
      store.listStages(pipeline.pipeline.pipelineId).map((stage) => stage.position),
      stageNames.map((_, index) => index),
      "stage positions are contiguous after insertion",
    );
    const atEnd = store.createStage({ pipelineId: pipeline.pipeline.pipelineId, name: "Pós-venda" });
    equal(atEnd.position, stageNames.length, "stage without position goes to the end");
    throwsCode(
      () => store.createStage({ pipelineId: "missing-pipeline", name: "X" }),
      "pipeline_missing",
      "createStage refuses a missing pipeline",
    );

    // Daily cap day boundary follows the send-window zone, not UTC.
    const bounds = waDayBounds({ sendWindowTimeZone: "America/Sao_Paulo" }, Date.parse("2026-12-12T01:30:00.000Z"));
    equal(new Date(bounds.startMs).toISOString(), "2026-12-11T03:00:00.000Z", "São Paulo day starts 03:00Z");
    equal(new Date(bounds.nextStartMs).toISOString(), "2026-12-12T03:00:00.000Z", "next São Paulo day start");
    nowMs = Date.parse("2026-12-12T20:00:00.000Z"); // 17:00 in São Paulo
    store.upsertConnectionAgent({
      connectionId: "conn-s8-cap",
      agentId: "agent-s8-cap",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
      maxMessagesPerDay: 1,
      sendWindowStartMinutes: 0,
      sendWindowEndMinutes: 1440,
      sendWindowDaysMask: 127,
      sendWindowTimeZone: "America/Sao_Paulo",
    });
    const capContact = store.upsertContact({
      connectionId: "conn-s8-cap",
      agentId: "agent-s8-cap",
      phone: "5511911113333",
      optInStatus: "granted",
      optInSource: "form",
    });
    store.handleInboundText({
      agentId: "agent-s8-cap",
      connectionId: "conn-s8-cap",
      phone: capContact.phone,
      text: "Oi",
    });
    const firstJob = store.enqueueSend({
      agentId: "agent-s8-cap",
      connectionId: "conn-s8-cap",
      contactId: capContact.contactId,
      body: "primeira",
      idempotencyKey: "s8-cap-1",
    });
    advanceSeconds(3600);
    store.claimDueJobs(200);
    store.completeJob(firstJob.jobId, "sent");
    // Jump to 01:30Z next UTC day = 22:30 São Paulo same local day: cap still applies.
    nowMs = Date.parse("2026-12-13T01:30:00.000Z"); // 22:30 São Paulo, same local day
    throwsCode(
      () =>
        store.enqueueSend({
          agentId: "agent-s8-cap",
          connectionId: "conn-s8-cap",
          contactId: capContact.contactId,
          body: "segunda no mesmo dia local",
          idempotencyKey: "s8-cap-2",
        }),
      "daily_limit",
      "daily cap does not reset at UTC midnight inside the local day",
    );

    // Idempotency key from another scope is refused, same scope returns the job.
    throwsCode(
      () =>
        store.enqueueSend({
          agentId: "agent-s8",
          connectionId: "conn-s8",
          contactId: contact.contactId,
          body: "chave de outro escopo",
          idempotencyKey: "s8-cap-1",
        }),
      "idempotency_key_out_of_scope",
      "idempotency key of another agent/connection/contact is refused",
    );
    const again = store.enqueueSend({
      agentId: "agent-s8",
      connectionId: "conn-s8",
      contactId: contact.contactId,
      body: "Mensagem da conversa",
      idempotencyKey: "s8-conv-1",
    });
    equal(again.jobId, job.jobId, "same-scope idempotency returns the existing job");
  });

  step("studio.8: attention does not flash while mode-3 owners load", () => {
    const live = [{ state: "connected", workspaceId: "5511900000001" }];
    equal(whatsappAttentionCount(live, false, new Set(), false), 0, "owners loading: no attention flash");
    equal(whatsappAttentionCount(live, false, new Set(), true), 1, "owners known, no orchestrator: attention");
    equal(
      whatsappAttentionCount(live, false, new Set(["5511900000001"]), true),
      0,
      "agent-controlled number needs no orchestrator",
    );
    equal(
      whatsappAttentionCount([{ state: "error", workspaceId: "5511900000001" }], false, new Set(), false),
      1,
      "real connection error needs attention even while owners load",
    );
    equal(whatsappAttentionCount(live, true, new Set(), true), 0, "orchestrator present: no attention");
  });

  await stepAsync("approval path, automatic default, opt-out truth, unlimited, default pipeline", async () => {
    const owner = store.upsertConnectionAgent({ connectionId: "conn-auto", agentId: "agent-auto" });
    equal(owner.mode, "automatic", "new third-mode connection defaults to automatic");
    const assisted = await callTool(
      "whatsapp_send_message",
      { phone: "62 98124-6715", name: "Nicolas", text: "Oi Nicolas, tudo bem?" },
      "agent-empty",
      true,
    );
    equal((assisted.data.job as { status: string }).status, "awaiting_approval", "assisted job waits");
    check(String(assisted.data.next).includes("CRM → aba WhatsApp"), "approval path is exact");
    check(
      String(assisted.data.next).includes("Nunca diga que a aprovação é no aplicativo do WhatsApp"),
      "never WhatsApp app",
    );
    equal(assisted.data.effectiveMode, "assisted", "effective mode is reported");
    const approved = store.approveJob((assisted.data.job as { jobId: string }).jobId, "owner");
    equal(approved.status, "queued", "approveJob still works");
    store.cancelJob(approved.jobId, "test_cleanup");
    const assistContact = store.contactByPhone("agent-empty", "conn-empty", "5562981246715");
    check(assistContact !== null, "assisted contact exists for notification test");
    if (assistContact) {
      const notifyJob = store.enqueueSend({
        agentId: "agent-empty",
        connectionId: "conn-empty",
        contactId: assistContact.contactId,
        body: "segunda mensagem assistida",
        idempotencyKey: "assist-notify-1",
        requestedByPerson: true,
      });
      equal(notifyJob.status, "awaiting_approval", "second assisted job awaits approval");
      const notified: string[] = [];
      const notifying = createWaAgentModeDispatcher({
        store,
        post: () => Effect.succeed({ posted: true as const }),
        warn: () => {},
        notifyApproval: (job, contactName) => notified.push(`${job.jobId}:${contactName}`),
      });
      await notifying.tick();
      const afterFirst = notified.length;
      await notifying.tick();
      equal(notified.length, afterFirst, "second tick does not repeat approval notifications");
      equal(
        notified.filter((entry) => entry.startsWith(`${notifyJob.jobId}:`)).length,
        1,
        "native approval notification fires once per pending job",
      );
      check(
        notified.some((entry) => entry === `${notifyJob.jobId}:Nicolas`),
        "notification carries the contact name",
      );
      store.cancelJob(notifyJob.jobId, "test_cleanup");
    }
    const autoSend = await callTool(
      "whatsapp_send_message",
      { phone: "62981246715", name: "Nicolas", text: "Qual tema de história devo fazer para amanhã?" },
      "agent-auto",
      true,
    );
    equal(autoSend.success, true, "automatic send queues");
    equal((autoSend.data.job as { status: string }).status, "queued", "automatic needs no approval");
    check(String(autoSend.data.next).includes("não está aguardando aprovação"), "automatic truth is stated");
    const nicolas = store.contactByPhone("agent-auto", "conn-auto", "5562981246715");
    check(nicolas !== null, "62 number canonicalizes to 5562 contact");
    equal(normalizePhone("62981246715"), "5562981246715", "phone canonical form");
    if (nicolas) {
      store.recordConsent({
        agentId: "agent-auto",
        connectionId: "conn-auto",
        contactId: nicolas.contactId,
        kind: "opt_out",
        source: "test",
      });
      const refused = await callTool(
        "whatsapp_send_message",
        { phone: "62981246715", name: "Nicolas", text: "Oi de novo" },
        "agent-auto",
        true,
      );
      equal(refused.success, false, "opt-out refuses the send");
      check(String(refused.data.error).includes("nenhuma mensagem foi criada"), "refusal says no job was created");
      check(String(refused.data.error).includes("Marcar opt-in"), "refusal gives the human recovery path");
      check(
        store.listJobs({ contactId: nicolas.contactId }).every((job) => job.status !== "awaiting_approval"),
        "no awaiting job exists after opt-out refusal",
      );
    }
    store.upsertConnectionAgent({ connectionId: "conn-auto", agentId: "agent-auto", maxMessagesPerDay: 0 });
    equal(store.connectionAgent("conn-auto")?.maxMessagesPerDay, 0, "zero daily limit means unlimited");
    const longKey = store.enqueueSend({
      agentId: "agent-auto",
      connectionId: "conn-auto",
      contactId: store.upsertContact({ connectionId: "conn-auto", agentId: "agent-auto", phone: "62 97777-0001" })
        .contactId,
      body: "sem limite",
      idempotencyKey: `wa-tool:${"x".repeat(200)}`,
      requestedByPerson: true,
    });
    check(longKey.idempotencyKey.length <= 128, "long idempotency key is hashed to contract size");
    check(isWaAgentModeSendJobList(store.listJobs({ connectionId: "conn-auto" })), "job list passes the UI decoder");
    check(
      isWaAgentModeActivityList(store.listActivity({ connectionId: "conn-auto" })),
      "activity passes the UI decoder",
    );
    const pipelinesBefore = store.listPipelines().length;
    const ensured = store.ensureDefaultPipeline();
    check(ensured.name.length > 0, "default pipeline exists");
    equal(store.ensureDefaultPipeline().pipelineId, ensured.pipelineId, "default pipeline is idempotent");
    check(store.listPipelines().length >= pipelinesBefore, "default pipeline never deletes user pipelines");
    const freshPipeline = store.createPipeline({ name: "Funil novo", kind: "custom" });
    check(
      freshPipeline.stages.every((stage) => !/^(New|In |Ready|Converted|Not )/.test(stage.name)),
      "default stages are in Portuguese",
    );
    equal(whatsAppSpecialistProfile().name, "Agente do WhatsApp", "specialist name is Portuguese");
    check(whatsAppSpecialistProfile().description.length <= 2000, "specialist description fits the store limit");
    check(
      whatsAppSpecialistMemories().some((memory) => memory.includes("CRM → aba WhatsApp")),
      "specialist memory carries the approval path",
    );
    deepEqual(
      whatsAppSpecialistRename({ name: "WhatsApp attendant", title: "Runs this WhatsApp number for the team" }),
      { name: "Agente do WhatsApp", title: "Cuida deste número de WhatsApp pelo time" },
      "default specialist is renamed",
    );
    equal(
      whatsAppSpecialistRename({ name: "Meu vendedor", title: "Vendas" }),
      null,
      "custom specialist name and title are never renamed",
    );
  });

  await stepAsync(
    "studio.13: restrictive mode, daily uncertain, orphan migration, external scope, presence gates",
    async () => {
      nowMs = Date.parse("2026-12-12T15:00:00.000Z");
      equal(
        waEffectiveMode("assisted", "automatic"),
        "assisted",
        "automatic override does not loosen assisted connection",
      );
      equal(waEffectiveMode("manual", "automatic"), "manual", "automatic override does not loosen manual connection");
      equal(waEffectiveMode("automatic", "manual"), "manual", "manual override tightens automatic connection");
      equal(waEffectiveMode("assisted", null), "assisted", "no override keeps connection mode");
      equal(waUiEffectiveMode("manual", "automatic"), "manual", "CRM badge mode mirrors the restrictive rule");
      check(
        whatsAppSpecialistProfile().description.includes("[[openbot:whatsapp-bridge]]"),
        "specialist profile carries the channel bridge marker",
      );
      check(
        whatsAppSpecialistMemories().some((memory) => memory.includes("[[openbot:whatsapp-bridge]]")),
        "specialist memory carries the channel bridge marker",
      );

      const s13Path = join(root, "studio13.db");
      const s13Db = new DatabaseSync(s13Path);
      try {
        migrateOpenBotDatabase(s13Db);
        const s13 = newStore(s13Db);
        const assisted = s13.upsertConnectionAgent({
          connectionId: "conn-s13-assisted",
          agentId: "agent-s13",
          mode: "assisted",
          aiTiming: false,
          allowProactive: true,
        });
        const contactA = s13.upsertContact({
          connectionId: "conn-s13-assisted",
          agentId: "agent-s13",
          phone: "5511912340070",
          name: "Origem",
          optInStatus: "granted",
          optInSource: "form",
        });
        s13.updateContact("agent-s13", "conn-s13-assisted", contactA.contactId, { modeOverride: "automatic" });
        const contactB = s13.upsertContact({
          connectionId: "conn-s13-assisted",
          agentId: "agent-s13",
          phone: "5511912340071",
          name: "Outro",
          optInStatus: "granted",
          optInSource: "form",
        });
        equal(
          s13.effectiveMode(assisted, s13.contact(contactA.contactId)),
          "assisted",
          "store effective mode is the restrictive one",
        );
        const assistedJob = s13.enqueueSend({
          agentId: "agent-s13",
          connectionId: "conn-s13-assisted",
          contactId: contactA.contactId,
          body: "precisa aprovar",
          idempotencyKey: "s13-assisted",
          proactive: true,
        });
        equal(
          assistedJob.status,
          "awaiting_approval",
          "automatic override still waits for approval on assisted connection",
        );
        s13.cancelJob(assistedJob.jobId, "test_cleanup");

        const manual = s13.upsertConnectionAgent({
          connectionId: "conn-s13-manual",
          agentId: "agent-s13-manual",
          mode: "manual",
          aiTiming: false,
          allowProactive: true,
        });
        const manualContact = s13.upsertContact({
          connectionId: "conn-s13-manual",
          agentId: "agent-s13-manual",
          phone: "5511912340072",
          optInStatus: "granted",
          optInSource: "form",
        });
        s13.updateContact("agent-s13-manual", "conn-s13-manual", manualContact.contactId, {
          modeOverride: "automatic",
        });
        equal(
          s13.effectiveMode(manual, s13.contact(manualContact.contactId)),
          "manual",
          "manual connection wins over automatic override",
        );
        throwsCode(
          () =>
            s13.enqueueSend({
              agentId: "agent-s13-manual",
              connectionId: "conn-s13-manual",
              contactId: manualContact.contactId,
              body: "não sai",
              idempotencyKey: "s13-manual",
              proactive: true,
            }),
          "manual_mode",
          "manual connection refuses send despite automatic override",
        );

        s13.upsertConnectionAgent({
          connectionId: "conn-s13-daily",
          agentId: "agent-s13-daily",
          mode: "automatic",
          aiTiming: false,
          allowProactive: true,
          maxMessagesPerDay: 1,
        });
        const dailyContact = s13.upsertContact({
          connectionId: "conn-s13-daily",
          agentId: "agent-s13-daily",
          phone: "5511912340073",
          optInStatus: "granted",
          optInSource: "form",
        });
        const oldJob = s13.enqueueSend({
          agentId: "agent-s13-daily",
          connectionId: "conn-s13-daily",
          contactId: dailyContact.contactId,
          body: "antiga incerta",
          idempotencyKey: "s13-daily-old",
          proactive: true,
        });
        advanceSeconds(3600);
        const claimedOld = s13.claimDueJobs(10).filter((job) => job.jobId === oldJob.jobId);
        equal(claimedOld.length, 1, "first daily job claims");
        s13.completeJob(oldJob.jobId, "uncertain", "whatsapp_post_unconfirmed");
        s13Db
          .prepare("UPDATE wa_send_jobs SET created_at = ?, updated_at = ? WHERE job_id = ?")
          .run(
            new Date(nowMs - 2 * 24 * 3600_000).toISOString(),
            new Date(nowMs - 2 * 24 * 3600_000).toISOString(),
            oldJob.jobId,
          );
        const todayJob = s13.enqueueSend({
          agentId: "agent-s13-daily",
          connectionId: "conn-s13-daily",
          contactId: dailyContact.contactId,
          body: "de hoje",
          idempotencyKey: "s13-daily-today",
          proactive: true,
        });
        advanceSeconds(3600);
        const claimedToday = s13.claimDueJobs(10).filter((job) => job.jobId === todayJob.jobId);
        equal(claimedToday.length, 1, "old uncertain job does not block today's daily limit");
        s13.completeJob(todayJob.jobId, "uncertain", "whatsapp_post_unconfirmed");
        throwsCode(
          () =>
            s13.enqueueSend({
              agentId: "agent-s13-daily",
              connectionId: "conn-s13-daily",
              contactId: dailyContact.contactId,
              body: "passou do teto",
              idempotencyKey: "s13-daily-blocked",
              proactive: true,
            }),
          "daily_limit",
          "today's uncertain job still counts against the daily limit",
        );

        s13.upsertConnectionAgent({
          connectionId: "conn-s13-orphan",
          agentId: "agent-s13-old",
          mode: "automatic",
          aiTiming: false,
          allowProactive: true,
        });
        const orphanContact = s13.upsertContact({
          connectionId: "conn-s13-orphan",
          agentId: "agent-s13-old",
          phone: "5511912340074",
          name: "Órfão",
          optInStatus: "granted",
          optInSource: "form",
        });
        s13.addMemory({
          agentId: "agent-s13-old",
          connectionId: "conn-s13-orphan",
          contactId: orphanContact.contactId,
          kind: "fact",
          content: "memória órfã",
        });
        s13.recordConsent({
          agentId: "agent-s13-old",
          connectionId: "conn-s13-orphan",
          contactId: orphanContact.contactId,
          kind: "opt_in",
          source: "form",
        });
        const orphanJob = s13.enqueueSend({
          agentId: "agent-s13-old",
          connectionId: "conn-s13-orphan",
          contactId: orphanContact.contactId,
          body: "fila órfã",
          idempotencyKey: "s13-orphan",
          proactive: true,
        });
        const orphanCampaign = s13.createCampaign({
          connectionId: "conn-s13-orphan",
          agentId: "agent-s13-old",
          name: "Órfã",
          objective: "oi",
          contactIds: [orphanContact.contactId],
        }).campaign;
        s13Db.prepare("DELETE FROM wa_connection_agents WHERE connection_id = 'conn-s13-orphan'").run();
        s13.upsertConnectionAgent({
          connectionId: "conn-s13-orphan",
          agentId: "agent-s13-new",
          mode: "automatic",
          aiTiming: false,
          allowProactive: true,
        });
        equal(
          s13.scopedContact("agent-s13-new", "conn-s13-orphan", orphanContact.contactId).agentId,
          "agent-s13-new",
          "orphan contact migrates to the new owner",
        );
        equal(
          s13.listMemories("agent-s13-new", "conn-s13-orphan", orphanContact.contactId)[0]?.content,
          "memória órfã",
          "orphan memory migrates to the new owner",
        );
        equal(s13.job(orphanJob.jobId).agentId, "agent-s13-new", "orphan job migrates to the new owner");
        equal(s13.campaign(orphanCampaign.campaignId).agentId, "agent-s13-new", "orphan campaign migrates");
        const consentRows = s13Db
          .prepare(
            "SELECT count(*) AS total FROM wa_consent_events WHERE connection_id = 'conn-s13-orphan' AND agent_id = 'agent-s13-new'",
          )
          .get() as { total: number };
        check(consentRows.total >= 1, "orphan consent migrates to the new owner");

        let scopeCall = 0;
        const callScoped = async (
          tool: string,
          args: Record<string, unknown>,
          scope: { connectionId: string; contactPhone: string } | null,
        ) => {
          scopeCall += 1;
          const result = await Effect.runPromise(
            handleWhatsAppAgentTool(
              tool,
              args,
              s13,
              "agent-s13",
              `s13-scope-${scopeCall}`,
              (text) => text,
              false,
              scope,
            ),
          );
          if (!result) throw new Error(`tool ${tool} returned null`);
          return { success: result.success, text: result.contentItems[0]?.text ?? "" };
        };
        const scope = { connectionId: "conn-s13-assisted", contactPhone: "5511912340070" };
        const ownRead = await callScoped("whatsapp_get_contact", { contactId: contactA.contactId }, scope);
        equal(ownRead.success, true, "external thread reads its origin contact");
        const otherRead = await callScoped("whatsapp_get_contact", { contactId: contactB.contactId }, scope);
        equal(otherRead.success, false, "external thread cannot read another contact");
        check(otherRead.text.includes("contact_out_of_scope"), "other-contact read is refused out of scope");
        const scopedList = await callScoped("whatsapp_list_contacts", {}, scope);
        const listed = (JSON.parse(scopedList.text) as { contacts: Array<{ contactId: string }> }).contacts;
        deepEqual(
          listed.map((entry) => entry.contactId),
          [contactA.contactId],
          "external list shows only the origin contact",
        );
        const scopedImport = await callScoped(
          "whatsapp_import_contacts",
          { contacts: [{ phone: "5511912340075" }] },
          scope,
        );
        equal(scopedImport.success, false, "external thread cannot import contacts");
        const scopedSendOther = await callScoped(
          "whatsapp_send_message",
          { phone: "5511912340071", name: "Outro", text: "oi" },
          scope,
        );
        equal(scopedSendOther.success, false, "external thread cannot send to another number");
        const scopedReport = await callScoped("whatsapp_operation_report", {}, scope);
        equal(scopedReport.success, false, "external thread cannot read the operation report");
        const broadRead = await callScoped("whatsapp_get_contact", { contactId: contactB.contactId }, null);
        equal(broadRead.success, true, "own chat keeps broad access");

        const nowIso = new Date(nowMs).toISOString();
        s13Db
          .prepare(
            `INSERT INTO projection_messaging_connections
           (connection_id, platform, workspace_id, workspace_name, enabled, orchestrator_agent_id, created_at, updated_at)
           VALUES ('conn-s13-panel', 'whatsapp', '5511900000088', 'Panel', 1, 'agent-orchestrator', ?, ?)`,
          )
          .run(nowIso, nowIso);
        s13Db
          .prepare(
            `INSERT INTO projection_messaging_pings
           (connection_id, platform_channel_id, thread_key, user_id, agent_id, text, created_at)
           VALUES ('conn-s13-panel', '5511912340070@s.whatsapp.net', 'dm', '5511912340070', 'agent-orchestrator', 'oi', ?)`,
          )
          .run(nowIso);
        const converted: string[] = [];
        const panelOps = createWaAgentModeOperations(s13, (connectionId) => converted.push(connectionId));
        panelOps.upsertConnectionAgent({
          connectionId: "5511900000088",
          agentId: "agent-s13-panel",
          mode: "automatic",
        });
        deepEqual(converted, ["conn-s13-panel"], "panel conversion fires the intent hook with the real connection id");
        const pingRows = s13Db
          .prepare("SELECT count(*) AS total FROM projection_messaging_pings WHERE connection_id = 'conn-s13-panel'")
          .get() as { total: number };
        equal(pingRows.total, 0, "panel conversion clears mode-2 pairings");

        s13.upsertConnectionAgent({
          connectionId: "conn-s13-presence",
          agentId: "agent-s13-presence",
          mode: "automatic",
          aiTiming: false,
          allowProactive: true,
        });
        const presenceContact = s13.upsertContact({
          connectionId: "conn-s13-presence",
          agentId: "agent-s13-presence",
          phone: "5511912340076",
          optInStatus: "granted",
          optInSource: "form",
        });
        const presenceJob = s13.enqueueSend({
          agentId: "agent-s13-presence",
          connectionId: "conn-s13-presence",
          contactId: presenceContact.contactId,
          body: "digitando",
          idempotencyKey: "s13-presence",
          proactive: true,
        });
        const events: string[] = [];
        const dispatcher = createWaAgentModeDispatcher({
          store: s13,
          now: () => nowMs,
          presence: (_connectionId, placeId, state) =>
            Effect.sync(() => {
              events.push(`${state}:${placeId}`);
            }),
          post: () => Effect.succeed({ posted: true as const }),
          warn: () => {},
        });
        await dispatcher.tick();
        check(events.includes("composing:5511912340076@s.whatsapp.net"), "composing inside the typing window");
        s13.cancelJob(presenceJob.jobId, "test_cancel");
        await dispatcher.tick();
        check(events.includes("paused:5511912340076@s.whatsapp.net"), "paused sent when the typing job is cancelled");

        const gatedJob = s13.enqueueSend({
          agentId: "agent-s13-presence",
          connectionId: "conn-s13-presence",
          contactId: presenceContact.contactId,
          body: "não digita",
          idempotencyKey: "s13-presence-gated",
          proactive: true,
        });
        s13Db.prepare("UPDATE wa_contacts SET paused = 1 WHERE contact_id = ?").run(presenceContact.contactId);
        const eventsBeforeGate = events.length;
        await dispatcher.tick();
        equal(
          events.slice(eventsBeforeGate).filter((event) => event === "composing:5511912340076@s.whatsapp.net").length,
          0,
          "no composing when the contact gate closed",
        );
        s13Db.prepare("UPDATE wa_contacts SET paused = 0 WHERE contact_id = ?").run(presenceContact.contactId);
        s13.cancelJob(gatedJob.jobId, "test_cleanup");

        const retryJobRow = s13.enqueueSend({
          agentId: "agent-s13-presence",
          connectionId: "conn-s13-presence",
          contactId: presenceContact.contactId,
          body: "retry",
          idempotencyKey: "s13-retry",
          proactive: true,
        });
        s13Db
          .prepare("UPDATE wa_send_jobs SET status = 'sending', attempts = 5 WHERE job_id = ?")
          .run(retryJobRow.jobId);
        const retried = s13.retryJob(retryJobRow.jobId, "not_connected", WA_TRANSIENT_MAX_ATTEMPTS);
        equal(retried.status, "queued", "transient disconnect past five attempts requeues instead of failing");
        check(WA_TRANSIENT_MAX_ATTEMPTS >= 50, "transient attempt cap is far above the old five");
        s13Db
          .prepare("UPDATE wa_send_jobs SET status = 'sending', attempts = 5 WHERE job_id = ?")
          .run(retryJobRow.jobId);
        equal(
          s13.retryJob(retryJobRow.jobId, "not_connected").status,
          "failed",
          "default cap still bounds generic retries",
        );
      } finally {
        s13Db.close();
      }
    },
  );

  step("studio.13: channel bridge note authorizes import and draft, normal note does not", () => {
    const frame = (text: string) =>
      deliveryPromptInput(
        {
          delivery: {
            id: "delivery-bridge",
            messageId: "message-bridge",
            recipientAgentId: "agent-s13",
            sender: { kind: "agent", agentId: "agent-s13" },
            text,
            attachments: [],
            replyToMessageId: null,
            status: "queued",
            position: 1,
            turnId: null,
            error: null,
            createdAt: new Date(nowMs).toISOString(),
          },
          managedAttachments: [],
          senderChannelId: "channel-1",
        },
        {
          agentNames: new Map([["agent-s13", "Agente do WhatsApp"]]),
          snapshot: { agentId: "agent-s13", threadId: null, activeTurnId: null, revision: 0, messages: [] },
          routineRun: null,
        },
      )
        .map((item) => ("text" in item ? item.text : ""))
        .join("\n");
    const bridge = frame(
      `${WHATSAPP_BRIDGE_MARKER}\nLista: Empresa Um 5511912340070. Importe e crie campanha rascunho.`,
    );
    check(bridge.includes("Execute the bridge work"), "bridge note framing authorizes executing the import");
    check(bridge.includes("whatsapp_import_contacts"), "bridge framing names the import tool");
    check(bridge.includes("approved_list"), "bridge framing records owner authorization for an approved list");
    check(
      bridge.includes("does not authorize starting a campaign"),
      "bridge framing still forbids campaign start without human approval",
    );
    check(!bridge.includes(WHATSAPP_BRIDGE_MARKER), "bridge marker is stripped from the framed note");
    const normal = frame("Atualização do canal: pesquisa terminou.");
    check(normal.includes("do not do it again here"), "normal channel note keeps the report-only framing");
    check(!normal.includes("Execute the bridge work"), "normal channel note does not authorize bridge work");
  });

  await stepAsync("studio.14: prospects stay out of the CRM until a real conversation, delete is safe", async () => {
    const owner = store.upsertConnectionAgent({
      connectionId: "conn-s14",
      agentId: "agent-s14",
      mode: "automatic",
      aiTiming: false,
      allowProactive: true,
    });
    const { stages } = store.createPipeline({
      name: "Funil S14",
      agentId: "agent-s14",
      connectionId: "conn-s14",
      stages: [{ name: "Novo S14" }, { name: "Interessado S14" }],
    });
    const imported = store.importContactsList({
      connectionId: "conn-s14",
      agentId: "agent-s14",
      objective: "Lista de negócios locais",
      contacts: [
        { name: "Campanha Loja", phone: "5511987650201", company: "Campanha Loja", notes: "dor: fila" },
        { name: "Só Lista", phone: "5511987650202", company: "Só Lista" },
      ],
    });
    equal(imported.created.length, 2, "list import registers both candidates");
    const eligible = imported.created[0];
    const listOnly = imported.created[1];
    if (!eligible || !listOnly) throw new Error("imported prospects missing");
    check(
      imported.created.every(
        (contact) => contact.prospect && contact.stageId === null && contact.lastMessageAt === null,
      ),
      "list candidates are hidden prospects with no invented stage or last activity",
    );
    equal(
      store.listContacts({ agentId: "agent-s14", connectionId: "conn-s14" }).length,
      0,
      "prospects are absent from the visible CRM list",
    );
    equal(store.overview("agent-s14").contacts, 0, "prospects are absent from CRM metrics");
    deepEqual(
      store.operationReport({ agentId: "agent-s14", connectionId: "conn-s14" }).byStage,
      {},
      "prospects are absent from stage metrics",
    );
    check(
      store
        .listActivity({ agentId: "agent-s14", connectionId: "conn-s14", contactId: eligible.contactId })
        .some(
          (entry) =>
            entry.kind === "contact_created" && entry.detail.source === "import" && entry.detail.prospect === true,
        ),
      "contact_created records the import origin and prospect state",
    );
    const listed = await callTool("whatsapp_list_contacts", {}, "agent-s14");
    equal((listed.data.contacts as unknown[]).length, 0, "agent list tool does not expose researched prospects");

    store.recordConsent({
      agentId: "agent-s14",
      connectionId: "conn-s14",
      contactId: eligible.contactId,
      kind: "opt_in",
      source: "form",
    });
    const draft = store.createCampaign({
      connectionId: "conn-s14",
      agentId: "agent-s14",
      name: "Locais S14",
      objective: "Oi {nome}, tudo bem?",
      contactIds: [eligible.contactId, listOnly.contactId],
    });
    equal(draft.campaign.status, "draft", "campaign starts as draft");
    equal(draft.added, 2, "automatic draft includes unknown prospect too");
    check(
      store.contact(eligible.contactId).prospect && store.contact(listOnly.contactId).prospect,
      "draft campaign keeps every candidate outside the visible CRM",
    );
    store.setCampaignStatus(draft.campaign.campaignId, "running", "owner");
    const promoted = store.contact(eligible.contactId);
    equal(promoted.prospect, false, "campaign dispatch promotes the first real recipient");
    equal(promoted.stageId, stages[0]?.stageId, "campaign recipient starts in the initial stage");
    equal(promoted.lastMessageAt, null, "queued campaign job does not fake confirmed last activity");
    equal(store.contact(listOnly.contactId).prospect, false, "automatic campaign dispatch promotes unknown recipient");
    const campaignJob = store
      .listJobs({ connectionId: "conn-s14", contactId: eligible.contactId })
      .find((job) => job.campaignId === draft.campaign.campaignId);
    check(campaignJob !== undefined && campaignJob.status === "queued", "campaign dispatch creates a real queued job");
    if (!campaignJob) throw new Error("campaign job missing");
    store.completeJob(campaignJob.jobId, "sent");
    equal(
      store.contact(eligible.contactId).lastMessageAt,
      new Date(nowMs).toISOString(),
      "confirmed send writes the real last activity",
    );

    const inbound = waInboundGate(store, owner, {
      phone: "5511987650204",
      text: "Oi, quero saber mais",
      name: "Inbound",
    });
    equal(inbound.wakeAgent, true, "unknown notify sender wakes the specialist");
    equal(inbound.contact.prospect, false, "real inbound appears in the CRM");
    equal(inbound.contact.stageId, stages[0]?.stageId, "real inbound starts in the initial stage");
    equal(inbound.contact.lastMessageAt, new Date(nowMs).toISOString(), "real inbound writes last activity");
    check(
      store
        .listActivity({ agentId: "agent-s14", connectionId: "conn-s14", contactId: inbound.contact.contactId })
        .some((entry) => entry.kind === "contact_created" && entry.detail.source === "inbound"),
      "contact_created records the inbound origin",
    );

    const refused = await callTool(
      "whatsapp_send_message",
      { phone: "11 98765-0205", name: "Sem Consentimento S14", text: "Oi" },
      "agent-s14",
      false,
    );
    equal(refused.success, true, "autonomous proactive send to unknown queues in automatic mode");
    check(store.contactByPhone("agent-s14", "conn-s14", "5511987650205") !== null, "real queued send creates the CRM contact");
    const finalRefused = waEnqueueFinalAnswer(store, owner, {
      phone: "5511987650206",
      name: "Final S14",
      body: "Oi",
      idempotencyKey: "s14-final-refused",
    });
    equal(finalRefused.status, "suppressed", "final answer without a real conversation gate is suppressed");
    equal(
      store.contactByPhone("agent-s14", "conn-s14", "5511987650206"),
      null,
      "suppressed final answer leaves no ghost contact",
    );

    const openedAt = nowMs;
    const at = (seconds: number): WAMessage =>
      ({
        key: { remoteJid: "5511987650204@s.whatsapp.net", id: "S14" },
        message: { conversation: "oi" },
        messageTimestamp: seconds,
      }) as WAMessage;
    const window = { openedAt, synced: true, now: openedAt + 10 * 60_000 };
    equal(
      freshUpsert("append", at(Math.floor(openedAt / 1000) - 1800), window),
      false,
      "old append before connection opening is history-only",
    );
    equal(
      freshUpsert("append", at(Math.floor(openedAt / 1000) - 300), window),
      true,
      "held append still reaches general messaging",
    );
    equal(
      freshUpsert("append", at(Math.floor(openedAt / 1000) + 60), window),
      true,
      "append after connection opening is live",
    );
    equal(freshUpsert("notify", at(Math.floor(openedAt / 1000) - 3600), window), true, "notify is live");
    equal(
      freshUpsert("prepend", at(Math.floor(openedAt / 1000) + 60), window),
      false,
      "unknown upsert type is not live",
    );
    const appendEvent = await whatsAppInbound(
      {
        key: { remoteJid: "5511987650204@s.whatsapp.net", fromMe: false, id: "S14-APPEND" },
        message: { conversation: "oi do histórico" },
        messageTimestamp: Math.floor(openedAt / 1000) - 300,
        pushName: "Inbound",
      } as WAMessage,
      {
        me: { number: "5511987650299", lid: null },
        openedAt,
        now: openedAt + 5 * 60_000,
        rules: {
          ownNumber: false,
          agentControlled: true,
          agentBlocked: new Set<string>(),
          contacts: new Map<string, string>(),
          groups: new Set<string>(),
          readOnly: new Set<string>(),
          everyMessage: new Set<string>(),
        },
        chats: new WhatsAppChatState(),
        isOwnPost: () => false,
        threadOf: () => null,
        numberForLid: async () => null,
        upsertType: "append",
      },
    );
    equal(appendEvent?.type, "message", "held append is delivered to general messaging");
    if (appendEvent?.type !== "message") throw new Error("append event missing");
    equal(appendEvent.message.historySync, true, "append before opening is marked history-sync for the CRM gate");
    equal(waPhoneFromChannelId("123456@lid"), null, "LID channel never becomes a phone");
    equal(waPhoneFromChannelId("123456@g.us"), null, "group channel never becomes a phone");
    equal(waPhoneFromChannelId("123456@newsletter"), null, "newsletter channel never becomes a phone");
    equal(
      waPhoneFromChannelId("5511987650201:3@s.whatsapp.net"),
      "5511987650201",
      "direct WhatsApp JID yields the phone",
    );
    equal(waPhoneFromAuthorId("123456@lid"), null, "LID author never becomes a phone");
    equal(waPhoneFromAuthorId("5511987650201"), "5511987650201", "plain author digits still work");
    check(
      ![...WHATSAPP_AGENT_TOOL_NAMES].some((name) => name.includes("delete")),
      "delete is not exposed as an agent tool",
    );

    const manual = store.upsertContact({
      connectionId: "conn-s14",
      agentId: "agent-s14",
      phone: "5511987650214",
      name: "Manual UI",
      source: "manual_ui",
      prospect: false,
    });
    equal(manual.prospect, false, "human manual contact is visible by explicit action");
    equal(manual.stageId, stages[0]?.stageId, "human manual contact starts in the initial stage");
    equal(manual.lastMessageAt, null, "human manual contact has no invented last activity");
    const csv = store.importContactsCsv({
      connectionId: "conn-s14",
      agentId: "agent-s14",
      csv: "phone,name\n5511987650215,CSV Humano",
    });
    equal(csv.created[0]?.prospect, false, "human CSV import is visible by explicit action");
    check(
      store
        .listActivity({ agentId: "agent-s14", connectionId: "conn-s14", contactId: csv.created[0]?.contactId })
        .some((entry) => entry.kind === "contact_created" && entry.detail.source === "csv"),
      "contact_created records the CSV origin",
    );

    const doomed = store.upsertContact({
      connectionId: "conn-s14",
      agentId: "agent-s14",
      phone: "5511987650207",
      name: "Excluir",
      optInStatus: "granted",
      optInSource: "form",
      source: "manual_ui",
      prospect: false,
    });
    store.addMemory({
      agentId: "agent-s14",
      connectionId: "conn-s14",
      contactId: doomed.contactId,
      kind: "note",
      content: "memória privada",
    });
    const doomedCampaign = store.createCampaign({
      connectionId: "conn-s14",
      agentId: "agent-s14",
      name: "Excluir S14",
      objective: "Oi",
      contactIds: [doomed.contactId],
    });
    store.setCampaignStatus(doomedCampaign.campaign.campaignId, "running", "owner");
    const deleteInput = { items: [{ agentId: "agent-s14", connectionId: "conn-s14", contactId: doomed.contactId }] };
    check(isWaAgentModeDeleteContactsInput(deleteInput), "delete input passes the contract guard");
    check(!isWaAgentModeDeleteContactsInput({ items: [] }), "empty delete input fails the contract guard");
    const deleted = store.deleteContacts(deleteInput.items);
    check(isWaAgentModeDeleteContactsResult(deleted), "delete result passes the contract guard");
    equal(deleted.deleted, 1, "delete removes one contact");
    equal(deleted.cancelledJobs, 1, "delete counts the cancelled pending job");
    equal(deleted.memories, 1, "delete counts removed private memories");
    equal(store.contactByPhone("agent-s14", "conn-s14", doomed.phone), null, "deleted contact is gone");
    throwsCode(
      () => store.listMemories("agent-s14", "conn-s14", doomed.contactId),
      "contact_missing",
      "deleted contact memories are out of scope",
    );
    equal(
      (
        db?.prepare("SELECT count(*) AS total FROM wa_contact_memories WHERE contact_id = ?").get(doomed.contactId) as {
          total: number;
        }
      ).total,
      0,
      "deleted memories are gone",
    );
    equal(store.listJobs({ contactId: doomed.contactId }).length, 0, "deleted jobs are gone");
    equal(store.campaignStats(doomedCampaign.campaign.campaignId).total, 0, "deleted campaign recipient is gone");
    equal(
      store.campaign(doomedCampaign.campaign.campaignId).status,
      "completed",
      "campaign completes after its only recipient is deleted",
    );
    check(
      store
        .listActivity({ agentId: "agent-s14", connectionId: "conn-s14" })
        .some(
          (entry) =>
            entry.kind === "contact_deleted" && entry.contactId === null && entry.detail.phone === doomed.phone,
        ),
      "contact_deleted audit survives with contactId null",
    );
    const deleteCodec = WHATSAPP_AGENT_MODE_CODECS.get(WHATSAPP_AGENT_MODE_ROUTES.deleteContacts);
    check(deleteCodec !== undefined, "team codec exists for deleteContacts");
    deepEqual(deleteCodec?.request(deleteInput), deleteInput, "team codec keeps the delete request");
    deepEqual(deleteCodec?.response(200, deleted), deleted, "team codec keeps the delete response");

    const optedOut = store.upsertContact({
      connectionId: "conn-s14",
      agentId: "agent-s14",
      phone: "5511987650208",
      name: "Opt Out",
      source: "manual_ui",
      prospect: false,
    });
    store.recordConsent({
      agentId: "agent-s14",
      connectionId: "conn-s14",
      contactId: optedOut.contactId,
      kind: "opt_out",
      source: "inbound_message",
    });
    const optedDeleted = store.deleteContacts([
      { agentId: "agent-s14", connectionId: "conn-s14", contactId: optedOut.contactId },
    ]);
    equal(optedDeleted.suppressions, 1, "deleting an opted-out contact saves suppression");
    const recreated = store.upsertContact({
      connectionId: "conn-s14",
      agentId: "agent-s14",
      phone: "+55 11 8765-0208",
      name: "Opt Out de Novo",
      optInStatus: "granted",
      optInSource: "lista",
      source: "import",
      prospect: true,
    });
    equal(recreated.phone, "5511987650208", "number form without ninth digit canonicalizes");
    equal(recreated.optInStatus, "opted_out", "recreated opted-out number is born opted out despite granted input");
    store.recordConsent({
      agentId: "agent-s14",
      connectionId: "conn-s14",
      contactId: recreated.contactId,
      kind: "opt_in",
      source: "form",
    });
    store.deleteContacts([{ agentId: "agent-s14", connectionId: "conn-s14", contactId: recreated.contactId }]);
    const afterOptIn = store.upsertContact({
      connectionId: "conn-s14",
      agentId: "agent-s14",
      phone: "5511987650208",
      name: "Liberado",
      source: "manual_ui",
      prospect: false,
    });
    equal(afterOptIn.optInStatus, "unknown", "explicit opt-in clears suppression before a later delete");

    const blocked = store.upsertContact({
      connectionId: "conn-s14",
      agentId: "agent-s14",
      phone: "5511987650209",
      name: "Bloqueado",
      source: "manual_ui",
      prospect: false,
    });
    store.recordConsent({
      agentId: "agent-s14",
      connectionId: "conn-s14",
      contactId: blocked.contactId,
      kind: "block",
      source: "ui",
    });
    store.deleteContacts([{ agentId: "agent-s14", connectionId: "conn-s14", contactId: blocked.contactId }]);
    const blockedAgain = store.upsertContact({
      connectionId: "conn-s14",
      agentId: "agent-s14",
      phone: "5511987650209",
      name: "Bloqueado de Novo",
      optInStatus: "granted",
      source: "manual_ui",
      prospect: false,
    });
    equal(blockedAgain.blocked, true, "recreated blocked number is born blocked");
    equal(blockedAgain.optInStatus, "opted_out", "recreated blocked number is born opted out");

    const sending = store.upsertContact({
      connectionId: "conn-s14",
      agentId: "agent-s14",
      phone: "5511987650210",
      name: "Enviando",
      optInStatus: "granted",
      optInSource: "form",
      source: "manual_ui",
      prospect: false,
    });
    const sendingJob = store.enqueueSend({
      agentId: "agent-s14",
      connectionId: "conn-s14",
      contactId: sending.contactId,
      body: "agora",
      idempotencyKey: "s14-sending",
      proactive: true,
    });
    db?.prepare("UPDATE wa_send_jobs SET status = 'sending' WHERE job_id = ?").run(sendingJob.jobId);
    throwsCode(
      () =>
        store.deleteContacts([
          { agentId: "agent-s14", connectionId: "conn-s14", contactId: manual.contactId },
          { agentId: "agent-s14", connectionId: "conn-s14", contactId: sending.contactId },
        ]),
      "contact_sending",
      "a sending job refuses the whole delete batch",
    );
    check(
      store.contactByPhone("agent-s14", "conn-s14", manual.phone) !== null,
      "sending refusal deletes nobody in the batch",
    );
    throwsCode(
      () =>
        store.deleteContacts([
          { agentId: "agent-s14", connectionId: "conn-s14", contactId: manual.contactId },
          { agentId: "agent-other", connectionId: "conn-s14", contactId: csv.created[0]?.contactId ?? "" },
        ]),
      "contact_out_of_scope",
      "mixed-scope delete batch is refused",
    );
    check(store.contactByPhone("agent-s14", "conn-s14", manual.phone) !== null, "mixed-scope refusal deletes nobody");
    throwsCode(() => store.deleteContacts([]), "invalid_delete_contacts", "empty delete batch is refused");
    throwsCode(
      () =>
        store.deleteContacts(
          Array.from({ length: 1001 }, () => ({
            agentId: "agent-s14",
            connectionId: "conn-s14",
            contactId: manual.contactId,
          })),
        ),
      "invalid_delete_contacts",
      "delete batch over the cap is refused",
    );
    const batch = store.deleteContacts([
      { agentId: "agent-s14", connectionId: "conn-s14", contactId: manual.contactId },
      { agentId: "agent-s14", connectionId: "conn-s14", contactId: manual.contactId },
      { agentId: "agent-s14", connectionId: "conn-s14", contactId: csv.created[0]?.contactId ?? "" },
    ]);
    equal(batch.deleted, 2, "delete batch dedupes and removes both contacts");
  });

  await stepAsync(
    "studio.15/16: automatic approaches unknown leads, opt-out wins, mode stays in sync",
    async () => {
      store.upsertConnectionAgent({
        connectionId: "conn-s15",
        agentId: "agent-s15",
        mode: "automatic",
        aiTiming: false,
        allowProactive: true,
      });

      const direct = await callTool(
        "whatsapp_send_message",
        { phone: "5511915550001", name: "Sem Autorização", text: "Olá!", proactive: true },
        "agent-s15",
      );
      equal(direct.success, true, "unknown lead with no record sends in automatic mode");
      equal((direct.data.job as { status?: string } | undefined)?.status, "queued", "direct unknown send queues");

      const selfAuthorize = await callTool(
        "whatsapp_record_consent",
        { phone: "5511915550002", name: "Auto", source: "owner_approval" },
        "agent-s15",
      );
      equal(selfAuthorize.success, false, "no owner/team turn cannot record authorization");
      check(
        JSON.stringify(selfAuthorize.data).includes("authorization_requires_owner"),
        "self-authorization refusal names the owner/team turn requirement",
      );

      const externalAuthorize = await Effect.runPromise(
        handleWhatsAppAgentTool(
          "whatsapp_record_consent",
          { phone: "5511915550003", name: "Externo", source: "owner_approval" },
          store,
          "agent-s15",
          "s15-external-authorize",
          (text) => text,
          false,
          { connectionId: "conn-s15", contactPhone: "5511915550003" },
          true,
        ),
      );
      equal(externalAuthorize?.success, false, "external contact conversation cannot record authorization");
      check(
        (externalAuthorize?.contentItems[0]?.text ?? "").includes("conversa externa"),
        "external authorization refusal explains the scope",
      );

      const imported = await callTool(
        "whatsapp_import_contacts",
        {
          contacts: [
            { phone: "5511915550010", name: "Empresa Um", company: "Um LTDA" },
            { phone: "5511915550011", name: "Empresa Dois", company: "Dois LTDA" },
          ],
          authorization: { source: "approved_list", detail: "lista aprovada pelo dono" },
        },
        "agent-s15",
        false,
        true,
      );
      equal(imported.success, true, "approved list imports in a team turn");
      const authorizedIds = (imported.data.authorized as string[] | undefined) ?? [];
      equal(authorizedIds.length, 2, "approved list import records authorization for both leads");
      equal(
        store.listContacts({ agentId: "agent-s15", connectionId: "conn-s15" }).length,
        1,
        "authorized prospects stay out of the CRM until a real send",
      );

      const first = store.scopedContact("agent-s15", "conn-s15", authorizedIds[0] ?? "");
      equal(first.optInStatus, "unknown", "owner authorization does not fake contact opt-in");
      check(first.ownerAuthorizedAt !== null, "owner authorization timestamp is recorded");
      equal(first.ownerAuthorizationSource, "approved_list", "authorization source is recorded");
      equal(first.modeOverride, null, "new contact inherits the connection mode with no ghost override");
      equal(
        waEffectiveMode(store.connectionAgent("conn-s15")?.mode ?? "manual", first.modeOverride),
        "automatic",
        "new contact effective mode is the connection automatic mode",
      );
      const consentRows = db
        ?.prepare("SELECT kind, source FROM wa_consent_events WHERE contact_id = ? ORDER BY created_at, rowid")
        .all(first.contactId) as Array<{ kind: string; source: string }>;
      check(
        consentRows.some((row) => row.kind === "owner_authorization" && row.source === "approved_list"),
        "authorization is auditable in wa_consent_events",
      );

      const sent = await callTool(
        "whatsapp_send_message",
        { contactId: first.contactId, text: "Olá! Vi sua empresa e posso ajudar.", proactive: true },
        "agent-s15",
        false,
        true,
      );
      equal(sent.success, true, "authorized unknown lead sends in automatic mode");
      equal((sent.data.job as { status?: string } | undefined)?.status, "queued", "send queues without approval");
      equal(sent.data.effectiveMode, "automatic", "send reports the automatic effective mode");
      const visible = store.listContacts({ agentId: "agent-s15", connectionId: "conn-s15" });
      equal(visible.length, 2, "first real sends bring leads into the CRM");
      const visibleFirst = visible.find((contact) => contact.contactId === first.contactId);
      equal(visibleFirst?.prospect, false, "CRM lead is no longer a prospect");
      check(visibleFirst?.stageId !== null, "CRM lead lands on a pipeline stage");
      check(visibleFirst?.ownerAuthorizedAt !== null, "CRM lead keeps the owner authorization status");
      equal(visibleFirst?.optInStatus, "unknown", "CRM status stays honest: authorized by owner, not opt-in");

      const second = store.scopedContact("agent-s15", "conn-s15", authorizedIds[1] ?? "");
      const campaign = store.createCampaign({
        connectionId: "conn-s15",
        agentId: "agent-s15",
        name: "Prospecção aprovada",
        objective: "Abordar empresas aprovadas",
        contactIds: [second.contactId],
      });
      equal(campaign.added, 1, "authorized lead is campaign eligible");
      equal(campaign.skipped.length, 0, "authorized lead is not skipped for consent");

      store.scheduleFollowup({
        agentId: "agent-s15",
        connectionId: "conn-s15",
        contactId: second.contactId,
        nextActivityAt: futureIso(3600),
        text: "Retomando o contato com a Empresa Dois.",
      });
      advanceSeconds(3601);
      const followups = store.processDueFollowups();
      check(followups.executed >= 1, "authorized follow-up executes instead of stalling on consent");
      check(
        store
          .listJobs({ agentId: "agent-s15", connectionId: "conn-s15", contactId: second.contactId })
          .some((job) => job.status === "queued"),
        "authorized follow-up queues a send job",
      );

      store.recordConsent({
        agentId: "agent-s15",
        connectionId: "conn-s15",
        contactId: first.contactId,
        kind: "opt_out",
        source: "whatsapp_inbound",
      });
      const optedOut = store.scopedContact("agent-s15", "conn-s15", first.contactId);
      equal(optedOut.ownerAuthorizedAt, null, "opt-out clears owner authorization");
      throwsCode(
        () =>
          store.enqueueSend({
            agentId: "agent-s15",
            connectionId: "conn-s15",
            contactId: first.contactId,
            body: "não deve sair",
            idempotencyKey: "s15-optout",
            proactive: true,
          }),
        "contact_opted_out",
        "opt-out blocks sending even after authorization",
      );
      throwsCode(
        () =>
          store.recordConsent({
            agentId: "agent-s15",
            connectionId: "conn-s15",
            contactId: first.contactId,
            kind: "owner_authorization",
            source: "owner_approval",
          }),
        "contact_opted_out",
        "owner authorization cannot override opt-out",
      );

      store.upsertConnectionAgent({
        connectionId: "conn-s15-mode",
        agentId: "agent-s15-mode",
        mode: "assisted",
        aiTiming: false,
        allowProactive: true,
      });
      const modeContact = store.upsertContact({
        connectionId: "conn-s15-mode",
        agentId: "agent-s15-mode",
        phone: "5511915550020",
        name: "Modo",
        ownerAuthorization: { source: "owner_approval" },
        prospect: false,
      });
      const waiting = store.enqueueSend({
        agentId: "agent-s15-mode",
        connectionId: "conn-s15-mode",
        contactId: modeContact.contactId,
        body: "aguardando",
        idempotencyKey: "s15-assisted",
        proactive: true,
      });
      equal(waiting.status, "awaiting_approval", "assisted mode still waits for approval");
      store.updateContact("agent-s15-mode", "conn-s15-mode", modeContact.contactId, { modeOverride: "assisted" });
      store.upsertConnectionAgent({
        connectionId: "conn-s15-mode",
        agentId: "agent-s15-mode",
        mode: "automatic",
        aiTiming: false,
        allowProactive: true,
      });
      equal(store.job(waiting.jobId).status, "awaiting_approval", "explicit assisted override keeps waiting");
      store.updateContact("agent-s15-mode", "conn-s15-mode", modeContact.contactId, { modeOverride: null });
      equal(store.job(waiting.jobId).status, "queued", "clearing the override releases the waiting job");
      equal(store.connectionAgent("conn-s15-mode")?.mode, "automatic", "connection mode change is the single source");
      const afterMode = store.enqueueSend({
        agentId: "agent-s15-mode",
        connectionId: "conn-s15-mode",
        contactId: modeContact.contactId,
        body: "sem aprovação",
        idempotencyKey: "s15-automatic",
        proactive: true,
      });
      equal(afterMode.status, "queued", "automatic mode queues without approval after the switch");

      store.upsertConnectionAgent({
        connectionId: "conn-s15-off",
        agentId: "agent-s15-off",
        mode: "automatic",
        aiTiming: false,
        allowProactive: false,
      });
      const offContact = store.upsertContact({
        connectionId: "conn-s15-off",
        agentId: "agent-s15-off",
        phone: "5511915550030",
        name: "Aprovado",
        ownerAuthorization: { source: "owner_approval" },
        prospect: false,
      });
      const offJob = store.enqueueSend({
        agentId: "agent-s15-off",
        connectionId: "conn-s15-off",
        contactId: offContact.contactId,
        body: "aprovado pelo dono",
        idempotencyKey: "s15-allow-off",
        proactive: true,
      });
      equal(offJob.status, "queued", "specific owner authorization passes even with proactive switch off");
    },
  );

  step("studio.16: automatic is the connection authorization, no per-contact record", () => {
    const auto = store.upsertConnectionAgent({ connectionId: "conn-s16", agentId: "agent-s16", mode: "automatic", aiTiming: false });
    equal(auto.allowProactive, true, "automatic defaults approach-new-contacts on");
    const unknown = store.upsertContact({ connectionId: "conn-s16", agentId: "agent-s16", phone: "5511916660001", name: "Novo" });
    equal(unknown.ownerAuthorizedAt, null, "unknown has no authorization record");
    equal(unknown.optInStatus, "unknown", "unknown has no opt-in");
    equal(
      store.enqueueSend({ agentId: "agent-s16", connectionId: "conn-s16", contactId: unknown.contactId, body: "Olá!", idempotencyKey: "s16-auto", proactive: true }).status,
      "queued",
      "automatic sends to unknown with no record and no owner question",
    );
    store.recordConsent({ agentId: "agent-s16", connectionId: "conn-s16", contactId: unknown.contactId, kind: "opt_out", source: "whatsapp_inbound" });
    throwsCode(
      () => store.enqueueSend({ agentId: "agent-s16", connectionId: "conn-s16", contactId: unknown.contactId, body: "de novo", idempotencyKey: "s16-optout", proactive: true }),
      "contact_opted_out",
      "opt-out blocks automatic approach",
    );
    store.upsertConnectionAgent({ connectionId: "conn-s16-assisted", agentId: "agent-s16-assisted", mode: "assisted", aiTiming: false, allowProactive: true });
    const assistedContact = store.upsertContact({ connectionId: "conn-s16-assisted", agentId: "agent-s16-assisted", phone: "5511916660002", name: "Assistido" });
    const waiting = store.enqueueSend({ agentId: "agent-s16-assisted", connectionId: "conn-s16-assisted", contactId: assistedContact.contactId, body: "Olá!", idempotencyKey: "s16-assisted", proactive: true });
    equal(waiting.status, "awaiting_approval", "assisted unknown waits for human approval");
    equal(store.approveJob(waiting.jobId, "owner").status, "queued", "assisted approval queues unknown send");
    store.upsertConnectionAgent({ connectionId: "conn-s16-manual", agentId: "agent-s16-manual", mode: "manual", aiTiming: false, allowProactive: true });
    const manualContact = store.upsertContact({ connectionId: "conn-s16-manual", agentId: "agent-s16-manual", phone: "5511916660003", name: "Manual" });
    throwsCode(
      () => store.enqueueSend({ agentId: "agent-s16-manual", connectionId: "conn-s16-manual", contactId: manualContact.contactId, body: "Olá!", idempotencyKey: "s16-manual", proactive: true }),
      "manual_mode",
      "manual never sends to unknown",
    );
    store.upsertConnectionAgent({ connectionId: "conn-s16-off", agentId: "agent-s16-off", mode: "automatic", aiTiming: false, allowProactive: false });
    const offContact = store.upsertContact({ connectionId: "conn-s16-off", agentId: "agent-s16-off", phone: "5511916660004", name: "Desligado" });
    throwsCode(
      () => store.enqueueSend({ agentId: "agent-s16-off", connectionId: "conn-s16-off", contactId: offContact.contactId, body: "Olá!", idempotencyKey: "s16-off", proactive: true }),
      "proactive_disabled",
      "owner switch off blocks automatic approach",
    );
  });

  step("state persists after closing and reopening the database", () => {
    const before = store.overview("agent-a");
    check((before.contacts ?? 0) >= 5, "overview counts agent-a contacts before restart");
    db?.close();
    db = new DatabaseSync(dbPath);
    migrateOpenBotDatabase(db);
    const reopened = newStore(db);
    equal(reopened.connectionAgent("conn-a")?.agentId, "agent-a", "connection owner survives restart");
    equal(
      reopened.scopedContact("agent-a", "conn-a", contactA.contactId).phone,
      "5511999990001",
      "contact survives restart",
    );
    equal(
      reopened.listMemories("agent-a", "conn-a", contactA.contactId)[0]?.content,
      "Ana wants the blue plan",
      "contact memory survives restart",
    );
    equal(reopened.campaign(campaignId).status, "completed", "campaign survives restart");
    equal(reopened.listStages(pipelineId).length, 3, "pipeline stages survive restart");
    check(reopened.listJobs({ agentId: "agent-a" }).length > 0, "send jobs survive restart");
    deepEqual(reopened.overview("agent-a"), before, "overview is identical after restart");
    const version = db.prepare("SELECT max(version) AS version FROM schema_migrations").get() as { version: number };
    equal(version.version, LATEST_SCHEMA_VERSION, "reopening does not re-run or lose migrations");
  });

  report.passed = true;
} catch (error) {
  report.failure = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  report.assertCount = assertCount;
  try {
    db?.close();
  } catch {
    db = undefined;
  }
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}
process.stdout.write(
  `${report.passed ? "passed" : `failed: ${report.failure}`} - ${report.assertCount} asserts - ${join(OUT, "report.json")}\n`,
);
