import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import type { AgentSummary } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { runCauseEffect } from "../src/backend/effect-boundary";
import {
  type MessagingAgents,
  type MessagingCredentials,
  MessagingService,
} from "../src/backend/messaging/messaging-service";
import type { MessagingConnectionRecord } from "../src/backend/messaging/messaging-store";
import type { MessagingThreads } from "../src/backend/messaging/messaging-threads";
import { migrateOpenBotDatabase } from "../src/backend/openbot-database-schema";
import { WaAgentModeStore } from "../src/backend/whatsapp-agent-mode/wa-store";

/**
 * Focused proof for the third-mode specialist ensure: real MessagingService
 * + real WaAgentModeStore on a real migrated SQLite file. Agent creation is
 * the service's injected boundary (recorded here); no WhatsApp message is
 * sent and no real agent provider runs.
 */

let asserts = 0;
function check(condition: unknown, message: string): void {
  asserts += 1;
  assert.ok(condition, message);
}
function equal<T>(actual: T, expected: T, message: string): void {
  asserts += 1;
  assert.equal(actual, expected, message);
}

const root = await mkdtemp(join(tmpdir(), "openbot-whatsapp-specialist-ensure-"));
const db = new DatabaseSync(join(root, "openbot.db"));
try {
  migrateOpenBotDatabase(db);
  const store = new WaAgentModeStore({ db });

  const records = new Map<string, MessagingConnectionRecord>();
  const addConnection = (connectionId: string, workspaceId: string) =>
    records.set(connectionId, {
      connectionId,
      platform: "whatsapp",
      workspaceId,
      workspaceName: workspaceId,
      enabled: true,
      botUserId: null,
      appId: null,
      orchestratorAgentId: null,
      lastErrorCode: null,
    });
  addConnection("conn-new", "5511900000001");
  addConnection("conn-generic", "5511900000002");
  addConnection("conn-deleted", "5511900000003");
  addConnection("conn-race", "5511900000004");
  addConnection("conn-orphan", "5511900000005");
  addConnection("conn-compensate", "5511900000006");
  addConnection("conn-stale", "5511900000007");

  const agents = new Map<
    string,
    { id: string; name: string; title: string; description: string; avatarSeed: string }
  >();
  const createdProfiles: Array<Record<string, unknown>> = [];
  const memories: Array<{ id: string; agentId: string; text: string }> = [];
  let memorySequence = 0;
  let sequence = 0;
  const messagingAgents: MessagingAgents = {
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: test double at the injected service boundary; the real store and service run unmodified.
    listAgents: () => [...agents.values()] as AgentSummary[],
    respondToApproval: () => Effect.void,
    approvalExecutionThreadId: () => undefined,
    onEvent: () => () => {},
    createAgentProfile: (input) =>
      Effect.sync(() => {
        if (input.description.length > INPUT_LIMITS.agentDescription) throw new Error("Agent description is too long.");
        if (input.name.length > INPUT_LIMITS.agentName) throw new Error("Agent name is too long.");
        if (input.title.length > INPUT_LIMITS.agentTitle) throw new Error("Agent title is too long.");
        sequence += 1;
        const agent = {
          id: `agent-specialist-${sequence}`,
          name: input.name,
          title: input.title,
          description: input.description,
          avatarSeed: input.avatarSeed,
        };
        agents.set(agent.id, agent);
        createdProfiles.push({ ...input });
        // biome-ignore lint/nursery/noUnsafeTypeAssertion: test double at the injected service boundary; the real store and service run unmodified.
        return agent as AgentSummary;
      }),
    createMemory: (input) => {
      memorySequence += 1;
      const memory = { id: `memory-${memorySequence}`, ...input };
      memories.push(memory);
      return memory;
    },
    listMemories: (agentId) => memories.filter((memory) => memory.agentId === agentId),
    updateMemory: (input) => {
      const memory = memories.find((entry) => entry.id === input.memoryId && entry.agentId === input.agentId);
      if (!memory) throw new Error("memory not found");
      memory.text = input.text;
      return memory;
    },
    updateAgentProfile: (input) =>
      Effect.sync(() => {
        const agent = agents.get(input.agentId);
        if (!agent) throw new Error("agent not found");
        agent.name = input.name;
        agent.title = input.title;
        if (input.description !== undefined) agent.description = input.description;
        // biome-ignore lint/nursery/noUnsafeTypeAssertion: test double at the injected service boundary; the real store and service run unmodified.
        return agent as AgentSummary;
      }),
    ensureDeletable: () => Effect.void,
    deleteAgent: (agentId) =>
      Effect.sync(() => {
        agents.delete(agentId);
      }),
    sidebarChatIds: () => new Set(agents.keys()),
  };
  const credentialValues = new Map<string, Record<string, string>>();
  const credentials: MessagingCredentials = {
    keys: () => [...credentialValues.keys()],
    status: () => "saved",
    get: (connectionId) => credentialValues.get(connectionId) ?? null,
    set: (connectionId, values) =>
      Effect.sync(() => {
        credentialValues.set(connectionId, { ...values });
      }),
    clear: (connectionId) =>
      Effect.sync(() => {
        credentialValues.delete(connectionId);
      }),
    retain: () => Effect.void,
  };
  const allowedSenders = new Map<string, Array<{ id: string; kind: "contact"; name: string }>>();
  const threads = {
    store: {
      connection: (connectionId: string) => records.get(connectionId) ?? null,
      connectionForWorkspace: (platform: string, workspaceId: string) =>
        [...records.values()].find((record) => record.platform === platform && record.workspaceId === workspaceId) ??
        null,
      connections: () => [...records.values()],
      agentModeControlled: (connectionId: string) => store.connectionAgent(connectionId) !== null,
      allowedSenders: (connectionId: string) => allowedSenders.get(connectionId) ?? [],
      removeAllowedSender: (connectionId: string, senderId: string) => {
        allowedSenders.set(
          connectionId,
          (allowedSenders.get(connectionId) ?? []).filter((sender) => sender.id !== senderId),
        );
      },
      clearPings: (_connectionId: string) => {},
      updateConnection: (connectionId: string, patch: Partial<MessagingConnectionRecord>) => {
        const record = records.get(connectionId);
        if (record) records.set(connectionId, { ...record, ...patch });
      },
    },
    whatsappAgentMode: () => store,
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: test double at the injected service boundary; the real store and service run unmodified.
  } as unknown as MessagingThreads;
  const sidebar = {
    getSnapshot: () => ({ sections: [], agentAssignments: {}, agentOrder: [] }),
    mutate: (mutation: { agentId?: string }) =>
      Effect.succeed({
        sections: [{ id: "section-integrations", name: "Integrações" }],
        agentAssignments: mutation.agentId ? { [mutation.agentId]: "section-integrations" } : {},
        agentOrder: [],
      }),
    removeAgent: () => Effect.succeed({ sections: [], agentAssignments: {}, agentOrder: [] }),
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: test double at the injected service boundary; the real store and service run unmodified.
  } as never;

  const messaging = new MessagingService({
    threads,
    agents: messagingAgents,
    credentials,
    drivers: [],
    downloadsRoot: join(root, "downloads"),
    sidebar,
  });

  // 1. First ensure creates the specialist with backend profile + defaults.
  const first = await runCauseEffect(messaging.ensureWhatsAppSpecialist("5511900000001"));
  equal(first.created, true, "first ensure creates");
  equal(first.sectionId, "section-integrations", "specialist placed in Integrações");
  equal(createdProfiles.length, 1, "one agent profile created");
  equal(createdProfiles[0]?.avatarSeed, "whatsapp-attendant", "specialist avatar seed");
  equal(createdProfiles[0]?.startOnRunnableProvider, true, "starts on a runnable provider");
  check(String(createdProfiles[0]?.description).includes("única porta de saída"), "profile: sole WhatsApp exit");
  check(String(createdProfiles[0]?.description).includes("send_message"), "profile: original agent communication");
  check(String(createdProfiles[0]?.description).includes("próprio chat"), "profile: channel-to-own-chat bridge");
  check(memories.length >= 6 && memories.every((memory) => memory.agentId === first.agentId), "initial memories");
  const owner = store.connectionAgent("conn-new");
  equal(owner?.agentId, first.agentId, "specialist owns the number");
  equal(owner?.mode, "automatic", "default mode automatic");
  equal(owner?.typingMinSeconds, 25, "default typing min 25s");
  equal(owner?.typingMaxSeconds, 40, "default typing max 40s");
  equal(owner?.intervalMinSeconds, 120, "default interval min 2min");
  equal(owner?.intervalMaxSeconds, 600, "default interval max 10min");
  equal(owner?.aiTiming, true, "default aiTiming on");
  equal(owner?.allowProactive, true, "default approach-new-contacts on");
  equal(owner?.maxMessagesPerDay, 50, "default 50/day");
  equal(records.get("conn-new")?.orchestratorAgentId, null, "orchestratorAgentId untouched");

  // 2. Relink / explicit ensure again: idempotent, keeps the same specialist.
  const again = await runCauseEffect(messaging.ensureWhatsAppSpecialist("5511900000001"));
  equal(again.created, false, "second ensure does not create");
  equal(again.agentId, first.agentId, "second ensure keeps the specialist");
  equal(createdProfiles.length, 1, "still one profile");

  // 3. A generic agent chosen by the user is preserved with its config.
  agents.set("agent-generic", {
    id: "agent-generic",
    name: "Genérico",
    title: "",
    description: "",
    avatarSeed: "generic",
  });
  store.upsertConnectionAgent({
    connectionId: "conn-generic",
    agentId: "agent-generic",
    mode: "automatic",
    typingMinSeconds: 26,
    typingMaxSeconds: 39,
    intervalMinSeconds: 180,
    intervalMaxSeconds: 540,
    aiTiming: false,
    allowProactive: true,
    maxMessagesPerDay: 80,
  });
  const generic = await runCauseEffect(messaging.ensureWhatsAppSpecialist("5511900000002"));
  equal(generic.created, false, "generic owner not replaced");
  equal(generic.agentId, "agent-generic", "generic owner kept");
  equal(createdProfiles.length, 1, "no new profile for generic owner");
  equal(store.connectionAgent("conn-generic")?.mode, "automatic", "generic config preserved");

  const handed = await runCauseEffect(messaging.ensureWhatsAppSpecialist("5511900000002", true));
  equal(handed.created, true, "handover creates the specialist");
  check(handed.agentId !== "agent-generic", "handover leaves the generic agent");
  equal(store.connectionAgent("conn-generic")?.agentId, handed.agentId, "specialist owns after handover");
  equal(store.connectionAgent("conn-generic")?.mode, "automatic", "handover preserves mode");
  equal(store.connectionAgent("conn-generic")?.typingMinSeconds, 26, "handover preserves typing");
  equal(store.connectionAgent("conn-generic")?.maxMessagesPerDay, 80, "handover preserves daily limit");
  const handedAgain = await runCauseEffect(messaging.ensureWhatsAppSpecialist("5511900000002", true));
  equal(handedAgain.created, false, "handover is idempotent once specialist owns");
  equal(handedAgain.agentId, handed.agentId, "same specialist after handover");

  // 4. Owner pointing at a deleted agent: recreated, config preserved.
  store.upsertConnectionAgent({
    connectionId: "conn-deleted",
    agentId: "agent-deleted",
    mode: "manual",
    typingMinSeconds: 30,
    typingMaxSeconds: 35,
    intervalMinSeconds: 180,
    intervalMaxSeconds: 300,
    aiTiming: false,
    allowProactive: true,
    maxMessagesPerDay: 10,
    sendWindowStartMinutes: 480,
    sendWindowEndMinutes: 1080,
    sendWindowDaysMask: 62,
    sendWindowTimeZone: "America/Sao_Paulo",
  });
  const recreated = await runCauseEffect(messaging.ensureWhatsAppSpecialist("5511900000003"));
  equal(recreated.created, true, "deleted owner recreated");
  check(recreated.agentId !== "agent-deleted", "new specialist id");
  const recreatedOwner = store.connectionAgent("conn-deleted");
  equal(recreatedOwner?.agentId, recreated.agentId, "reassociated to the new specialist");
  equal(recreatedOwner?.mode, "manual", "mode preserved on recreate");
  equal(recreatedOwner?.typingMinSeconds, 30, "typing preserved on recreate");
  equal(recreatedOwner?.intervalMaxSeconds, 300, "interval preserved on recreate");
  equal(recreatedOwner?.maxMessagesPerDay, 10, "daily limit preserved on recreate");
  equal(recreatedOwner?.sendWindowStartMinutes, 480, "send window preserved on recreate");
  equal(recreatedOwner?.sendWindowDaysMask, 62, "send window days preserved on recreate");

  // 5. Concurrent ensures create exactly one specialist (orchestrator lock).
  const before = createdProfiles.length;
  const [raceA, raceB] = await Promise.all([
    runCauseEffect(messaging.ensureWhatsAppSpecialist("5511900000004")),
    runCauseEffect(messaging.ensureWhatsAppSpecialist("5511900000004")),
  ]);
  equal(raceA.agentId, raceB.agentId, "concurrent ensures agree on the specialist");
  equal(createdProfiles.length, before + 1, "concurrent ensures create once");

  const orphanRecord = records.get("conn-orphan");
  if (orphanRecord) records.set("conn-orphan", { ...orphanRecord, orchestratorAgentId: "agent-orchestrator" });
  allowedSenders.set("conn-orphan", [{ id: "5511999990001", kind: "contact", name: "Ana" }]);
  credentialValues.set("conn-orphan", { whatsappStoreKey: "key", storeId: "store-orphan", ownNumber: "1" });
  agents.set("agent-orphan-specialist", {
    id: "agent-orphan-specialist",
    name: "Atendente do WhatsApp",
    title: "Cuida deste número de WhatsApp pelo time",
    description: "",
    avatarSeed: "whatsapp-attendant",
  });
  const profilesBeforeOrphan = createdProfiles.length;
  const reused = await runCauseEffect(messaging.ensureWhatsAppSpecialist("5511900000005"));
  equal(reused.agentId, "agent-orphan-specialist", "orphan specialist reused instead of duplicated");
  equal(createdProfiles.length, profilesBeforeOrphan, "no duplicate specialist profile created");
  equal(records.get("conn-orphan")?.orchestratorAgentId, null, "orchestrator cleared on conversion");
  equal(allowedSenders.get("conn-orphan")?.length, 0, "allowed senders cleared on conversion");
  equal(credentialValues.get("conn-orphan")?.ownNumber, "0", "ownNumber forced off on conversion");
  equal(credentialValues.get("conn-orphan")?.agentControlledIntent, "1", "agent-controlled intent recorded");

  const originalUpsert = store.upsertConnectionAgent.bind(store);
  let failUpsert = true;
  store.upsertConnectionAgent = (input) => {
    if (failUpsert && input.connectionId === "conn-compensate") throw new Error("upsert failed");
    return originalUpsert(input);
  };
  const profilesBeforeCompensate = createdProfiles.length;
  let compensateFailed = false;
  try {
    await runCauseEffect(messaging.ensureWhatsAppSpecialist("5511900000006"));
  } catch {
    compensateFailed = true;
  }
  check(compensateFailed, "ensure fails when the owner upsert fails");
  equal(createdProfiles.length, profilesBeforeCompensate + 1, "one specialist was created before the failure");
  check(
    ![...agents.values()].some(
      (agent) =>
        agent.avatarSeed === "whatsapp-attendant" && store.listConnectionAgents().every((o) => o.agentId !== agent.id),
    ),
    "created specialist compensated away after partial failure",
  );
  failUpsert = false;
  const retried = await runCauseEffect(messaging.ensureWhatsAppSpecialist("5511900000006"));
  equal(retried.created, true, "retry after compensation creates the specialist");
  equal(store.connectionAgent("conn-compensate")?.agentId, retried.agentId, "retry owns the number");

  agents.set("agent-stale-specialist", {
    id: "agent-stale-specialist",
    name: "Agente do WhatsApp",
    title: "Cuida deste número de WhatsApp pelo time",
    description:
      "Você é o especialista responsável por este número de WhatsApp (dispositivo conectado, sem API) e única porta de saída do time. Sem aprovação registrada, não aborde desconhecido.",
    avatarSeed: "whatsapp-attendant",
  });
  store.upsertConnectionAgent({
    connectionId: "conn-stale",
    agentId: "agent-stale-specialist",
    mode: "automatic",
    typingMinSeconds: 25,
    typingMaxSeconds: 40,
    intervalMinSeconds: 120,
    intervalMaxSeconds: 600,
    aiTiming: true,
    allowProactive: true,
    maxMessagesPerDay: 50,
  });
  memories.push(
    {
      id: "memory-stale-consent",
      agentId: "agent-stale-specialist",
      text: "Lista ou contato aprovado pelo dono/time: registro a autorização do dono na importação (authorization approved_list), na criação/envio ou com whatsapp_record_consent, e no modo Automático abordo sem pedir cadastro manual de opt-in ao dono. Autorização do dono não é opt-in do contato e nunca registro uma como a outra. Sem aprovação registrada não abordo desconhecido; contato nunca se auto-autoriza e opt-out/bloqueio sempre vencem.",
    },
    {
      id: "memory-user",
      agentId: "agent-stale-specialist",
      text: "Memória do usuário: vender só para oficinas da região.",
    },
  );
  const stale = await runCauseEffect(messaging.ensureWhatsAppSpecialist("5511900000007"));
  equal(stale.created, false, "stale specialist kept, not recreated");
  equal(stale.agentId, "agent-stale-specialist", "stale specialist still owns the number");
  const staleAgent = agents.get("agent-stale-specialist");
  check(
    staleAgent?.description.includes("autorização é da conexão") &&
      !staleAgent.description.includes("Sem aprovação registrada, não aborde desconhecido"),
    "stale profile description refreshed to the automatic rule",
  );
  const staleMemories = memories.filter((memory) => memory.agentId === "agent-stale-specialist");
  check(
    staleMemories.some((memory) => memory.text.includes("autorização para abordar contatos novos é da conexão")),
    "stale consent memory refreshed to the automatic rule",
  );
  check(
    !staleMemories.some((memory) => memory.text.includes("Sem aprovação registrada não abordo desconhecido")),
    "no stale consent memory remains",
  );
  equal(
    staleMemories.find((memory) => memory.id === "memory-user")?.text,
    "Memória do usuário: vender só para oficinas da região.",
    "user memory preserved untouched",
  );
  const staleCount = staleMemories.length;
  await runCauseEffect(messaging.ensureWhatsAppSpecialist("5511900000007"));
  equal(
    memories.filter((memory) => memory.agentId === "agent-stale-specialist").length,
    staleCount,
    "specialist refresh is idempotent",
  );

  const profilesBefore = createdProfiles.length;
  let orchestratorError = "";
  try {
    await runCauseEffect(messaging.addWhatsAppOrchestrator({}));
  } catch (error) {
    orchestratorError = error instanceof Error ? error.message : String(error);
  }
  check(orchestratorError.length > 0, "shared Orchestrator not created for third-mode-only numbers");
  check(
    orchestratorError.includes("specialist agent") && orchestratorError.includes("Orchestrator does not apply"),
    "error explains every number is agent-controlled",
  );
  equal(createdProfiles.length, profilesBefore, "no Orchestrator profile created");
  for (const record of records.values())
    equal(record.orchestratorAgentId, null, "controlled number has no shared Orchestrator attached");

  process.stdout.write(`whatsapp-specialist-ensure-e2e: ${asserts} asserts passed\n`);
} finally {
  db.close();
  await rm(root, { recursive: true, force: true });
}
