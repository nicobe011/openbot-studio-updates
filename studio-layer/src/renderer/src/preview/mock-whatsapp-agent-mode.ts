import type {
  OpenBotDesktopApi,
  WaAgentModeActivity,
  WaAgentModeCampaign,
  WaAgentModeConnectionAgent,
  WaAgentModeContact,
  WaAgentModeMemory,
  WaAgentModePipeline,
  WaAgentModePipelineStage,
  WaAgentModeSendJob,
} from "@openbot/contracts/ipc";

const WA_MODE_RANK = { automatic: 0, assisted: 1, manual: 2 } as const;

function effectiveMode(
  connectionMode: keyof typeof WA_MODE_RANK,
  modeOverride: keyof typeof WA_MODE_RANK | null,
): keyof typeof WA_MODE_RANK {
  if (!modeOverride) return connectionMode;
  return WA_MODE_RANK[modeOverride] > WA_MODE_RANK[connectionMode] ? modeOverride : connectionMode;
}

const DEFAULT_STAGE_NAMES = [
  "New contacts",
  "In analysis",
  "Ready to contact",
  "In contact",
  "In negotiation",
  "Converted",
  "Not interested",
];

export function mockWhatsappAgentMode(): OpenBotDesktopApi["whatsappAgentMode"] {
  const owners = new Map<string, WaAgentModeConnectionAgent>();
  const contacts = new Map<string, WaAgentModeContact>();
  const memories: WaAgentModeMemory[] = [];
  const jobs = new Map<string, WaAgentModeSendJob>();
  const pipelines = new Map<string, WaAgentModePipeline>();
  const stages = new Map<string, WaAgentModePipelineStage>();
  const campaigns = new Map<string, WaAgentModeCampaign>();
  const recipients = new Map<string, Set<string>>();
  const suppressions = new Map<string, { kind: string; optedOutAt: string | null; source: string | null }>();
  const activity: WaAgentModeActivity[] = [];
  let sequence = 0;
  const id = (prefix: string) => `${prefix}-${++sequence}`;
  const now = () => new Date().toISOString();
  const clone = <T>(value: T): T => structuredClone(value);

  function log(
    connectionId: string,
    agentId: string,
    kind: string,
    contactId: string | null = null,
    campaignId: string | null = null,
    detail: Record<string, unknown> = {},
  ): void {
    activity.unshift({
      activityId: id("activity"),
      connectionId,
      agentId,
      contactId,
      campaignId,
      kind,
      detail,
      createdAt: now(),
    });
  }

  function owner(connectionId: string, agentId: string): WaAgentModeConnectionAgent {
    const found = owners.get(connectionId);
    if (!found) throw new Error("Connection is not in WhatsApp Agent Mode.");
    if (found.agentId !== agentId) throw new Error("Connection belongs to another agent.");
    return found;
  }

  function scopedContact(agentId: string, connectionId: string, contactId: string): WaAgentModeContact {
    const contact = contacts.get(contactId);
    if (!contact) throw new Error("Contact not found.");
    if (contact.agentId !== agentId || contact.connectionId !== connectionId)
      throw new Error("Contact is outside this agent and connection scope.");
    return contact;
  }

  function canApproach(contact: WaAgentModeContact): boolean {
    if (contact.blocked || contact.optInStatus === "opted_out" || contact.optInStatus === "denied") return false;
    return contact.optInStatus === "granted" || Boolean(contact.ownerAuthorizedAt);
  }

  function releaseAwaiting(connectionId: string, contactId?: string): void {
    const connection = owners.get(connectionId);
    if (!connection || connection.mode !== "automatic") return;
    for (const job of jobs.values()) {
      if (job.connectionId !== connectionId || job.status !== "awaiting_approval") continue;
      if (contactId && job.contactId !== contactId) continue;
      const contact = contacts.get(job.contactId);
      if (!contact || contact.paused || contact.blocked) continue;
      if (contact.optInStatus === "opted_out" || contact.optInStatus === "denied") continue;
      if (contact.modeOverride && contact.modeOverride !== "automatic") continue;
      job.status = "queued";
      job.updatedAt = now();
    }
  }

  function cancelPending(contactId: string, reason: string): void {
    for (const job of jobs.values()) {
      if (job.contactId === contactId && (job.status === "awaiting_approval" || job.status === "queued")) {
        job.status = "cancelled";
        job.lastError = reason;
        job.updatedAt = now();
      }
    }
  }

  function normalizePhone(value: string): string {
    const digits = value.replace(/\D/g, "").replace(/^00/, "");
    if (digits.length < 8 || digits.length > 15) throw new Error(`Invalid phone number: ${value}`);
    return digits;
  }

  function upsertContact(input: Parameters<OpenBotDesktopApi["whatsappAgentMode"]["upsertContact"]>[0]) {
    owner(input.connectionId, input.agentId);
    const phone = normalizePhone(input.phone);
    const existing = [...contacts.values()].find(
      (contact) => contact.connectionId === input.connectionId && contact.phone === phone,
    );
    if (existing) {
      existing.jid = input.jid ?? existing.jid;
      existing.name = input.name ?? existing.name;
      existing.company = input.company ?? existing.company;
      existing.city = input.city ?? existing.city;
      existing.segment = input.segment ?? existing.segment;
      existing.email = input.email ?? existing.email;
      existing.crmCustomerId = input.crmCustomerId ?? existing.crmCustomerId;
      existing.pipelineId = input.pipelineId ?? existing.pipelineId;
      existing.stageId = input.stageId ?? existing.stageId;
      existing.tags = input.tags ?? existing.tags;
      if (
        input.ownerAuthorizationSource &&
        !existing.blocked &&
        existing.optInStatus !== "opted_out" &&
        existing.optInStatus !== "denied"
      ) {
        existing.ownerAuthorizedAt = now();
        existing.ownerAuthorizationSource = input.ownerAuthorizationSource;
      }
      existing.updatedAt = now();
      return clone(existing);
    }
    const suppression = suppressions.get(`${input.connectionId}:${phone}`);
    const contact: WaAgentModeContact = {
      contactId: id("contact"),
      connectionId: input.connectionId,
      agentId: input.agentId,
      phone,
      jid: input.jid ?? null,
      name: input.name ?? null,
      company: input.company ?? null,
      city: input.city ?? null,
      segment: input.segment ?? null,
      email: input.email ?? null,
      crmCustomerId: input.crmCustomerId ?? null,
      pipelineId: input.pipelineId ?? null,
      stageId: input.stageId ?? null,
      stagePosition: 0,
      modeOverride: null,
      paused: false,
      optInStatus: suppression
        ? suppression.kind === "denied"
          ? "denied"
          : "opted_out"
        : (input.optInStatus ?? "unknown"),
      optInSource: suppression ? (suppression.source ?? "opt_out_suppression") : (input.optInSource ?? null),
      ownerAuthorizedAt: suppression ? null : input.ownerAuthorizationSource ? now() : null,
      ownerAuthorizationSource: suppression ? null : (input.ownerAuthorizationSource ?? null),
      optOutAt: suppression ? (suppression.optedOutAt ?? now()) : null,
      blocked: suppression?.kind === "blocked",
      prospect: false,
      tags: input.tags ?? [],
      summary: null,
      lastMessageAt: null,
      nextActivityAt: null,
      createdAt: now(),
      updatedAt: now(),
    };
    contacts.set(contact.contactId, contact);
    log(contact.connectionId, contact.agentId, "contact_created", contact.contactId, null, {
      phone,
      source: "manual_ui",
      prospect: false,
    });
    return clone(contact);
  }

  return {
    overview: async (input) => {
      const scoped = <T extends { agentId: string }>(items: T[]) =>
        input.agentId ? items.filter((item) => item.agentId === input.agentId) : items;
      const scopedContacts = scoped([...contacts.values()]);
      const scopedJobs = scoped([...jobs.values()]);
      return {
        connections: scoped([...owners.values()]).length,
        contacts: scopedContacts.length,
        optedOutContacts: scopedContacts.filter((contact) => contact.optInStatus === "opted_out").length,
        campaigns: scoped([...campaigns.values()]).length,
        queuedJobs: scopedJobs.filter((job) => job.status === "queued").length,
        awaitingApprovalJobs: scopedJobs.filter((job) => job.status === "awaiting_approval").length,
        sentJobs: scopedJobs.filter((job) => job.status === "sent").length,
        failedJobs: scopedJobs.filter((job) => job.status === "failed").length,
      };
    },
    listConnectionAgents: async (input) =>
      clone([...owners.values()].filter((entry) => !input.agentId || entry.agentId === input.agentId)),
    upsertConnectionAgent: async (input) => {
      const typingMin = input.typingMinSeconds ?? 25;
      const typingMax = input.typingMaxSeconds ?? 40;
      const intervalMin = input.intervalMinSeconds ?? 120;
      const intervalMax = input.intervalMaxSeconds ?? 600;
      if (typingMin < 25 || typingMax > 40 || typingMin > typingMax)
        throw new Error("Typing range must stay within 25-40 seconds.");
      if (intervalMin < 120 || intervalMax > 600 || intervalMin > intervalMax)
        throw new Error("Message interval must stay within 2-10 minutes.");
      const existing = owners.get(input.connectionId);
      const saved: WaAgentModeConnectionAgent = {
        connectionId: input.connectionId,
        agentId: input.agentId,
        mode: input.mode ?? existing?.mode ?? "automatic",
        typingMinSeconds: typingMin,
        typingMaxSeconds: typingMax,
        intervalMinSeconds: intervalMin,
        intervalMaxSeconds: intervalMax,
        aiTiming: input.aiTiming ?? existing?.aiTiming ?? true,
        allowProactive: input.allowProactive ?? existing?.allowProactive ?? ((input.mode ?? existing?.mode ?? "automatic") === "automatic"),
        maxMessagesPerDay: input.maxMessagesPerDay ?? existing?.maxMessagesPerDay ?? 200,
        sendWindowStartMinutes:
          input.sendWindowStartMinutes !== undefined
            ? input.sendWindowStartMinutes
            : (existing?.sendWindowStartMinutes ?? null),
        sendWindowEndMinutes:
          input.sendWindowEndMinutes !== undefined
            ? input.sendWindowEndMinutes
            : (existing?.sendWindowEndMinutes ?? null),
        sendWindowDaysMask:
          input.sendWindowDaysMask !== undefined ? input.sendWindowDaysMask : (existing?.sendWindowDaysMask ?? null),
        sendWindowTimeZone:
          input.sendWindowTimeZone !== undefined ? input.sendWindowTimeZone : (existing?.sendWindowTimeZone ?? null),
        createdAt: existing?.createdAt ?? now(),
        updatedAt: now(),
      };
      owners.set(saved.connectionId, saved);
      if (saved.mode === "automatic") releaseAwaiting(saved.connectionId);
      if (existing && existing.agentId !== input.agentId) {
        for (const contact of contacts.values())
          if (contact.connectionId === input.connectionId) contact.agentId = input.agentId;
        log(input.connectionId, input.agentId, "connection_agent_changed", null, null, {
          fromAgentId: existing.agentId,
          toAgentId: input.agentId,
        });
      }
      return clone(saved);
    },
    listContacts: async (input) =>
      clone(
        [...contacts.values()]
          .filter(
            (contact) =>
              (!input.agentId || contact.agentId === input.agentId) &&
              (!input.connectionId || contact.connectionId === input.connectionId) &&
              (!input.pipelineId || contact.pipelineId === input.pipelineId) &&
              (!input.stageId || contact.stageId === input.stageId) &&
              (!input.query ||
                [contact.name, contact.company, contact.phone].some((field) => field?.includes(input.query ?? ""))),
          )
          .slice(0, input.limit ?? 500),
      ),
    upsertContact: async (input) => upsertContact(input),
    updateContact: async (input) => {
      const contact = scopedContact(input.agentId, input.connectionId, input.contactId);
      Object.assign(contact, input.patch, { updatedAt: now() });
      if (
        input.patch.modeOverride !== undefined &&
        input.patch.modeOverride !== "manual" &&
        input.patch.paused !== true
      )
        releaseAwaiting(contact.connectionId, contact.contactId);
      if (input.patch.paused === true || input.patch.modeOverride === "manual")
        cancelPending(contact.contactId, "contact_paused");
      return clone(contact);
    },
    deleteContacts: async (input) => {
      if (input.items.length === 0 || input.items.length > 1000)
        throw new Error("invalid_delete_contacts: Selecione de 1 a 1000 contatos para excluir.");
      const seen = new Set<string>();
      const unique = input.items.filter((item) => {
        const key = `${item.agentId}:${item.connectionId}:${item.contactId}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const targets = unique.map((item) => scopedContact(item.agentId, item.connectionId, item.contactId));
      if (
        targets.some((contact) =>
          [...jobs.values()].some((job) => job.contactId === contact.contactId && job.status === "sending"),
        )
      )
        throw new Error(
          "contact_sending: Um contato do lote tem mensagem sendo enviada; espere terminar e exclua de novo.",
        );
      let cancelledJobs = 0;
      let deletedMemories = 0;
      let savedSuppressions = 0;
      for (const contact of targets) {
        cancelledJobs += [...jobs.values()].filter(
          (job) =>
            job.contactId === contact.contactId && (job.status === "awaiting_approval" || job.status === "queued"),
        ).length;
        deletedMemories += memories.filter((memory) => memory.contactId === contact.contactId).length;
        const kind = contact.blocked
          ? "blocked"
          : contact.optInStatus === "opted_out" || contact.optInStatus === "denied"
            ? contact.optInStatus
            : null;
        if (kind) {
          suppressions.set(`${contact.connectionId}:${contact.phone}`, {
            kind,
            optedOutAt: contact.optOutAt ?? now(),
            source: contact.optInSource ?? "contact_deleted",
          });
          savedSuppressions += 1;
        }
        log(contact.connectionId, contact.agentId, "contact_deleted", null, null, {
          phone: contact.phone,
          name: contact.name,
        });
      }
      for (const contact of targets) {
        contacts.delete(contact.contactId);
        for (const [jobId, job] of jobs) if (job.contactId === contact.contactId) jobs.delete(jobId);
        for (let index = memories.length - 1; index >= 0; index -= 1)
          if (memories[index]?.contactId === contact.contactId) memories.splice(index, 1);
        for (const set of recipients.values()) set.delete(contact.contactId);
      }
      return {
        deleted: targets.length,
        contactIds: targets.map((contact) => contact.contactId),
        cancelledJobs,
        memories: deletedMemories,
        suppressions: savedSuppressions,
      };
    },
    recordConsent: async (input) => {
      const contact = scopedContact(input.agentId, input.connectionId, input.contactId);
      if (input.kind === "opt_in" || input.kind === "unblock")
        suppressions.delete(`${input.connectionId}:${contact.phone}`);
      if (input.kind === "opt_in") {
        contact.optInStatus = "granted";
        contact.optInSource = input.source;
        contact.optOutAt = null;
      } else if (input.kind === "opt_out") {
        contact.optInStatus = "opted_out";
        contact.optOutAt = now();
        contact.ownerAuthorizedAt = null;
        contact.ownerAuthorizationSource = null;
        cancelPending(contact.contactId, "opt_out");
      } else if (input.kind === "owner_authorization") {
        if (contact.blocked || contact.optInStatus === "opted_out" || contact.optInStatus === "denied")
          throw new Error("Opt-out or block wins over owner authorization.");
        contact.ownerAuthorizedAt = now();
        contact.ownerAuthorizationSource = input.source;
      } else if (input.kind === "owner_authorization_revoked") {
        contact.ownerAuthorizedAt = null;
        contact.ownerAuthorizationSource = null;
        cancelPending(contact.contactId, "authorization_revoked");
      } else if (input.kind === "block") {
        contact.blocked = true;
        contact.ownerAuthorizedAt = null;
        contact.ownerAuthorizationSource = null;
        cancelPending(contact.contactId, "blocked");
      } else {
        contact.blocked = false;
      }
      contact.updatedAt = now();
      log(input.connectionId, input.agentId, `consent_${input.kind}`, contact.contactId, null, {
        source: input.source,
      });
      return clone(contact);
    },
    listMemories: async (input) => {
      scopedContact(input.agentId, input.connectionId, input.contactId);
      return clone(
        memories
          .filter(
            (memory) =>
              memory.agentId === input.agentId &&
              memory.connectionId === input.connectionId &&
              memory.contactId === input.contactId,
          )
          .slice(0, input.limit ?? 100),
      );
    },
    addMemory: async (input) => {
      scopedContact(input.agentId, input.connectionId, input.contactId);
      const memory: WaAgentModeMemory = {
        memoryId: id("memory"),
        contactId: input.contactId,
        connectionId: input.connectionId,
        agentId: input.agentId,
        kind: input.kind,
        content: input.content,
        createdAt: now(),
        updatedAt: now(),
      };
      memories.unshift(memory);
      return clone(memory);
    },
    listJobs: async (input) =>
      clone(
        [...jobs.values()]
          .filter(
            (job) =>
              (!input.agentId || job.agentId === input.agentId) &&
              (!input.connectionId || job.connectionId === input.connectionId) &&
              (!input.contactId || job.contactId === input.contactId) &&
              (!input.status || job.status === input.status),
          )
          .slice(0, input.limit ?? 200),
      ),
    enqueueSend: async (input) => {
      const connection = owner(input.connectionId, input.agentId);
      const contact = scopedContact(input.agentId, input.connectionId, input.contactId);
      const existing = [...jobs.values()].find((job) => job.idempotencyKey === input.idempotencyKey);
      if (existing) return clone(existing);
      if (contact.blocked) throw new Error("Contact is blocked.");
      if (contact.optInStatus === "opted_out" || contact.optInStatus === "denied")
        throw new Error("Contact opted out of WhatsApp messages.");
      if (contact.paused) throw new Error("Agent is paused for this contact.");
      const mode = effectiveMode(connection.mode, contact.modeOverride);
      if (mode === "manual") throw new Error("Manual mode: the agent must not send to this contact.");
      if (input.proactive) {
        const connectionAuthorized = connection.allowProactive && (mode === "automatic" || mode === "assisted");
        if (!canApproach(contact) && !connectionAuthorized)
          throw new Error("Proactive message without authorization.");
        if (!connection.allowProactive && !contact.ownerAuthorizedAt)
          throw new Error("Approaching new contacts is disabled for this connection.");
      }
      const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));
      const typingSeconds = connection.aiTiming
        ? clamp(
            input.timingSuggestion?.typingSeconds ?? connection.typingMinSeconds,
            connection.typingMinSeconds,
            connection.typingMaxSeconds,
          )
        : connection.typingMinSeconds;
      const intervalSeconds = connection.aiTiming
        ? clamp(
            input.timingSuggestion?.intervalSeconds ?? connection.intervalMinSeconds,
            connection.intervalMinSeconds,
            connection.intervalMaxSeconds,
          )
        : connection.intervalMinSeconds;
      const last = Math.max(
        0,
        ...[...jobs.values()]
          .filter(
            (job) =>
              job.connectionId === input.connectionId &&
              ["queued", "sending", "sent", "uncertain"].includes(job.status),
          )
          .map((job) => Date.parse(job.notBefore)),
      );
      const notBeforeMs = Math.max(Date.now() + typingSeconds * 1000, last ? last + intervalSeconds * 1000 : 0);
      const job: WaAgentModeSendJob = {
        jobId: id("job"),
        contactId: input.contactId,
        connectionId: input.connectionId,
        agentId: input.agentId,
        campaignId: input.campaignId ?? null,
        body: input.body,
        status: mode === "assisted" ? "awaiting_approval" : "queued",
        notBefore: new Date(notBeforeMs).toISOString(),
        typingSeconds,
        intervalSeconds,
        timingReason: input.timingSuggestion?.reason ?? (connection.aiTiming ? "ai_timing" : "fixed_settings"),
        idempotencyKey: input.idempotencyKey,
        attempts: 0,
        lastError: null,
        approvedBy: null,
        createdAt: now(),
        updatedAt: now(),
        sentAt: null,
      };
      jobs.set(job.jobId, job);
      log(
        input.connectionId,
        input.agentId,
        job.status === "queued" ? "send_queued" : "send_awaiting_approval",
        contact.contactId,
        job.campaignId,
        {
          jobId: job.jobId,
          typingSeconds,
          intervalSeconds,
        },
      );
      return clone(job);
    },
    approveJob: async (input) => {
      const job = jobs.get(input.jobId);
      if (!job) throw new Error("Send job not found.");
      if (job.status !== "awaiting_approval") throw new Error("Send job is not awaiting approval.");
      const contact = scopedContact(job.agentId, job.connectionId, job.contactId);
      const connection = owner(job.connectionId, job.agentId);
      if (contact.blocked || contact.optInStatus === "opted_out" || contact.paused) {
        cancelPending(contact.contactId, "approval_blocked_by_contact_state");
        throw new Error("Contact state no longer allows sending.");
      }
      if (effectiveMode(connection.mode, contact.modeOverride) === "manual") {
        cancelPending(contact.contactId, "manual_mode");
        throw new Error("Manual mode: the agent must not send to this contact.");
      }
      job.status = "queued";
      job.approvedBy = input.approvedBy;
      job.updatedAt = now();
      return clone(job);
    },
    cancelJob: async (input) => {
      const job = jobs.get(input.jobId);
      if (!job) throw new Error("Send job not found.");
      if (job.status === "awaiting_approval" || job.status === "queued") {
        job.status = "cancelled";
        job.lastError = input.reason ?? "cancelled_by_user";
        job.updatedAt = now();
      }
      return clone(job);
    },
    listPipelines: async () =>
      clone(
        [...pipelines.values()].map((pipeline) => ({
          pipeline,
          stages: [...stages.values()]
            .filter((stage) => stage.pipelineId === pipeline.pipelineId)
            .sort((a, b) => a.position - b.position),
        })),
      ),
    createPipeline: async (input) => {
      const pipeline: WaAgentModePipeline = {
        pipelineId: id("pipeline"),
        name: input.name,
        kind: input.kind ?? "sales",
        agentId: input.agentId ?? null,
        connectionId: input.connectionId ?? null,
        createdAt: now(),
        updatedAt: now(),
      };
      pipelines.set(pipeline.pipelineId, pipeline);
      const stageInputs: Array<{ name: string; color?: string }> = input.stages?.length
        ? input.stages
        : DEFAULT_STAGE_NAMES.map((name) => ({ name }));
      const created = stageInputs.map((stage, index) => {
        const saved: WaAgentModePipelineStage = {
          stageId: id("stage"),
          pipelineId: pipeline.pipelineId,
          name: stage.name,
          color: stage.color ?? "secondary",
          position: index,
          createdAt: now(),
          updatedAt: now(),
        };
        stages.set(saved.stageId, saved);
        return saved;
      });
      return clone({ pipeline, stages: created });
    },
    createStage: async (input) => {
      if (!pipelines.has(input.pipelineId)) throw new Error("Pipeline not found.");
      const current = [...stages.values()]
        .filter((stage) => stage.pipelineId === input.pipelineId)
        .sort((a, b) => a.position - b.position);
      const position = Math.min(Math.max(input.position ?? current.length, 0), current.length);
      const stage: WaAgentModePipelineStage = {
        stageId: id("stage"),
        pipelineId: input.pipelineId,
        name: input.name,
        color: input.color ?? "secondary",
        position,
        createdAt: now(),
        updatedAt: now(),
      };
      stages.set(stage.stageId, stage);
      current.splice(position, 0, stage);
      current.forEach((entry, index) => {
        entry.position = index;
      });
      return clone(stage);
    },
    renameStage: async (input) => {
      const stage = stages.get(input.stageId);
      if (!stage) throw new Error("Pipeline stage not found.");
      stage.name = input.name;
      if (input.color) stage.color = input.color;
      stage.updatedAt = now();
      return clone(stage);
    },
    reorderStages: async (input) => {
      const current = [...stages.values()].filter((stage) => stage.pipelineId === input.pipelineId);
      if (
        current.length !== input.orderedStageIds.length ||
        current.some((stage) => !input.orderedStageIds.includes(stage.stageId))
      )
        throw new Error("Stage order must list every stage of the pipeline once.");
      input.orderedStageIds.forEach((stageId, index) => {
        const stage = stages.get(stageId);
        if (stage) {
          stage.position = index;
          stage.updatedAt = now();
        }
      });
      return clone(current.sort((a, b) => a.position - b.position));
    },
    moveContactToStage: async (input) => {
      const contact = scopedContact(input.agentId, input.connectionId, input.contactId);
      const stage = stages.get(input.stageId);
      if (!stage) throw new Error("Pipeline stage not found.");
      contact.pipelineId = stage.pipelineId;
      contact.stageId = stage.stageId;
      contact.stagePosition = input.position ?? 0;
      contact.updatedAt = now();
      log(input.connectionId, input.agentId, "contact_stage_changed", contact.contactId, null, {
        pipelineId: stage.pipelineId,
        stageId: stage.stageId,
      });
      return clone(contact);
    },
    listCampaigns: async (input) =>
      clone([...campaigns.values()].filter((campaign) => !input.agentId || campaign.agentId === input.agentId)),
    createCampaign: async (input) => {
      const campaignOwner = owner(input.connectionId, input.agentId);
      const campaign: WaAgentModeCampaign = {
        campaignId: id("campaign"),
        connectionId: input.connectionId,
        agentId: input.agentId,
        pipelineId: input.pipelineId ?? null,
        name: input.name,
        objective: input.objective,
        status: "draft",
        createdAt: now(),
        updatedAt: now(),
      };
      campaigns.set(campaign.campaignId, campaign);
      const added = new Set<string>();
      const skipped: Array<{ contactId: string; reason: string }> = [];
      for (const contactId of [...new Set(input.contactIds)]) {
        let contact: WaAgentModeContact;
        try {
          contact = scopedContact(input.agentId, input.connectionId, contactId);
        } catch {
          skipped.push({ contactId, reason: "out_of_scope" });
          continue;
        }
        if (contact.blocked || contact.optInStatus === "opted_out" || contact.optInStatus === "denied")
          skipped.push({ contactId, reason: "blocked_or_opted_out" });
        else if (!canApproach(contact) && !(campaignOwner.allowProactive && campaignOwner.mode !== "manual"))
          skipped.push({ contactId, reason: "consent_required" });
        else added.add(contactId);
      }
      recipients.set(campaign.campaignId, added);
      log(input.connectionId, input.agentId, "campaign_created", null, campaign.campaignId, {
        added: added.size,
        skipped: skipped.length,
      });
      return clone({ campaign, added: added.size, skipped });
    },
    setCampaignStatus: async (input) => {
      const campaign = campaigns.get(input.campaignId);
      if (!campaign) throw new Error("Campaign not found.");
      const allowed: Record<WaAgentModeCampaign["status"], WaAgentModeCampaign["status"][]> = {
        draft: ["running", "cancelled"],
        running: ["paused", "completed", "cancelled"],
        paused: ["running", "cancelled"],
        completed: [],
        cancelled: [],
      };
      if (!allowed[campaign.status].includes(input.status))
        throw new Error(`Campaign cannot move from ${campaign.status} to ${input.status}.`);
      if (input.status === "running" && campaign.status === "draft" && !input.approvedBy)
        throw new Error("Starting a campaign requires human approval.");
      campaign.status = input.status;
      campaign.updatedAt = now();
      if (input.status === "paused" || input.status === "cancelled") {
        for (const job of jobs.values()) {
          if (
            job.campaignId === campaign.campaignId &&
            (job.status === "awaiting_approval" || job.status === "queued")
          ) {
            job.status = "cancelled";
            job.lastError = `campaign_${input.status}`;
            job.updatedAt = now();
          }
        }
      }
      log(campaign.connectionId, campaign.agentId, `campaign_${input.status}`, null, campaign.campaignId, {
        approvedBy: input.approvedBy ?? null,
      });
      return clone(campaign);
    },
    campaignStats: async (input) => {
      const total = recipients.get(input.campaignId)?.size ?? 0;
      const stats: Record<string, number> = total ? { total, pending: total } : { total: 0 };
      return stats;
    },
    importContactsCsv: async (input) => {
      owner(input.connectionId, input.agentId);
      const lines = input.csv.split(/\r?\n/).filter((line) => line.trim().length > 0);
      if (!lines.length) throw new Error("Import file is empty.");
      const header = (lines[0] ?? "").split(",").map((cell) => cell.trim().toLowerCase());
      const phoneIndex = header.findIndex((cell) =>
        ["phone", "telefone", "numero", "número", "whatsapp"].includes(cell),
      );
      if (phoneIndex < 0) throw new Error("Import needs a phone column.");
      const nameIndex = header.findIndex((cell) => ["name", "nome"].includes(cell));
      const companyIndex = header.findIndex((cell) => ["company", "empresa"].includes(cell));
      const emailIndex = header.findIndex((cell) => cell === "email" || cell === "e-mail");
      const created: WaAgentModeContact[] = [];
      const duplicates: string[] = [];
      const invalid: Array<{ line: number; reason: string }> = [];
      const seen = new Set<string>();
      lines.slice(1).forEach((line, index) => {
        const cells = line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, ""));
        let phone: string;
        try {
          phone = normalizePhone(cells[phoneIndex] ?? "");
        } catch {
          invalid.push({ line: index + 2, reason: "invalid_phone" });
          return;
        }
        if (
          seen.has(phone) ||
          [...contacts.values()].some(
            (contact) => contact.connectionId === input.connectionId && contact.phone === phone,
          )
        ) {
          duplicates.push(phone);
          return;
        }
        seen.add(phone);
        created.push(
          upsertContact({
            connectionId: input.connectionId,
            agentId: input.agentId,
            phone,
            name: nameIndex >= 0 ? cells[nameIndex] || null : null,
            company: companyIndex >= 0 ? cells[companyIndex] || null : null,
            email: emailIndex >= 0 ? cells[emailIndex] || null : null,
            pipelineId: input.pipelineId ?? null,
            stageId: input.stageId ?? null,
            optInStatus: input.optInSource ? "granted" : "unknown",
            optInSource: input.optInSource ?? null,
            ownerAuthorizationSource: input.ownerAuthorizationSource ?? null,
          }),
        );
      });
      return { created, duplicates, invalid };
    },
    listMessages: async (input) => {
      scopedContact(input.agentId, input.connectionId, input.contactId);
      return clone(
        [...jobs.values()]
          .filter((job) => job.contactId === input.contactId && job.status !== "cancelled")
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .slice(-(input.limit ?? 100))
          .map((job) => ({
            messageId: job.jobId,
            direction: "outbound" as const,
            text: job.body,
            sentAt: job.sentAt ?? job.createdAt,
            status: job.status,
            authorName: null,
          })),
      );
    },
    listActivity: async (input) =>
      clone(
        activity
          .filter(
            (entry) =>
              (!input.agentId || entry.agentId === input.agentId) &&
              (!input.connectionId || entry.connectionId === input.connectionId) &&
              (!input.contactId || entry.contactId === input.contactId),
          )
          .slice(0, input.limit ?? 200),
      ),
  };
}
