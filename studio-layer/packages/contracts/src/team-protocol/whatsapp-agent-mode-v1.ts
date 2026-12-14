import { isDynamicRecord, isString } from "../runtime-values";
import {
  type AdminDecoder,
  adminRoute,
  boolean,
  count,
  empty,
  fields,
  identifier,
  list,
  nullable,
  type OptionalRouteCodec,
  oneOf,
  string,
} from "./admin-wire";

export const WHATSAPP_AGENT_MODE_CAPABILITY = "whatsapp-agent-mode-v1";

export const WHATSAPP_AGENT_MODE_ROUTES = {
  overview: "/v1/whatsapp-agent-mode/overview",
  listConnectionAgents: "/v1/whatsapp-agent-mode/list-connection-agents",
  upsertConnectionAgent: "/v1/whatsapp-agent-mode/upsert-connection-agent",
  listContacts: "/v1/whatsapp-agent-mode/list-contacts",
  upsertContact: "/v1/whatsapp-agent-mode/upsert-contact",
  updateContact: "/v1/whatsapp-agent-mode/update-contact",
  deleteContacts: "/v1/whatsapp-agent-mode/delete-contacts",
  recordConsent: "/v1/whatsapp-agent-mode/record-consent",
  listMemories: "/v1/whatsapp-agent-mode/list-memories",
  addMemory: "/v1/whatsapp-agent-mode/add-memory",
  listJobs: "/v1/whatsapp-agent-mode/list-jobs",
  enqueueSend: "/v1/whatsapp-agent-mode/enqueue-send",
  approveJob: "/v1/whatsapp-agent-mode/approve-job",
  cancelJob: "/v1/whatsapp-agent-mode/cancel-job",
  listPipelines: "/v1/whatsapp-agent-mode/list-pipelines",
  createPipeline: "/v1/whatsapp-agent-mode/create-pipeline",
  createStage: "/v1/whatsapp-agent-mode/create-stage",
  renameStage: "/v1/whatsapp-agent-mode/rename-stage",
  reorderStages: "/v1/whatsapp-agent-mode/reorder-stages",
  moveContactToStage: "/v1/whatsapp-agent-mode/move-contact-to-stage",
  listCampaigns: "/v1/whatsapp-agent-mode/list-campaigns",
  createCampaign: "/v1/whatsapp-agent-mode/create-campaign",
  setCampaignStatus: "/v1/whatsapp-agent-mode/set-campaign-status",
  campaignStats: "/v1/whatsapp-agent-mode/campaign-stats",
  importContactsCsv: "/v1/whatsapp-agent-mode/import-contacts-csv",
  listActivity: "/v1/whatsapp-agent-mode/list-activity",
  listMessages: "/v1/whatsapp-agent-mode/list-messages",
} as const;

const MODES = ["automatic", "assisted", "manual"] as const;
const OPT_IN_STATUSES = ["unknown", "granted", "denied", "opted_out"] as const;
const JOB_STATUSES = ["awaiting_approval", "queued", "sending", "sent", "failed", "cancelled", "uncertain"] as const;
const CAMPAIGN_STATUSES = ["draft", "running", "paused", "completed", "cancelled"] as const;
const MEMORY_KINDS = ["fact", "interest", "need", "objection", "preference", "note", "decision", "summary"] as const;
const PIPELINE_KINDS = ["sales", "support", "relationship", "custom"] as const;
const CONSENT_KINDS = [
  "opt_in",
  "opt_out",
  "block",
  "unblock",
  "owner_authorization",
  "owner_authorization_revoked",
] as const;

const name = string(200);
const text = string(500);
const notes = string(4_000);
const timestamp = string(64);
const phone = string(32);
const mode = oneOf(...MODES);
const nullableId = nullable(identifier);
const nullableName = nullable(name);
const tags = list(string(40), 50);
const ids = (maximum: number) => list(identifier, maximum);

const ranged =
  (minimum: number, maximum: number): AdminDecoder =>
  (value) => {
    if (typeof value !== "number" || !Number.isInteger(value) || value < minimum || value > maximum)
      throw new Error("Invalid WhatsApp Agent Mode number.");
    return value;
  };

const detail: AdminDecoder = (value) => {
  if (!isDynamicRecord(value) || Object.keys(value).length > 32) throw new Error("Invalid WhatsApp Agent Mode detail.");
  if (JSON.stringify(value).length > 4_000) throw new Error("Invalid WhatsApp Agent Mode detail.");
  return JSON.parse(JSON.stringify(value)) as ReturnType<AdminDecoder>;
};

const stats: AdminDecoder = (value) => {
  if (!isDynamicRecord(value) || Object.keys(value).length > 16) throw new Error("Invalid WhatsApp Agent Mode stats.");
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      if (key.length > 48) throw new Error("Invalid WhatsApp Agent Mode stats.");
      return [key, count(item)];
    }),
  );
};

const kindName: AdminDecoder = (value) => {
  if (!isString(value) || !/^[a-z][a-z0-9_]{0,63}$/u.test(value)) throw new Error("Invalid WhatsApp Agent Mode kind.");
  return value;
};

const sendWindow = {
  sendWindowStartMinutes: nullable(ranged(0, 1_439)),
  sendWindowEndMinutes: nullable(ranged(1, 1_440)),
  sendWindowDaysMask: nullable(ranged(1, 127)),
  sendWindowTimeZone: nullable(name),
};

const connectionAgent = fields(
  {
    connectionId: identifier,
    agentId: identifier,
    mode,
    typingMinSeconds: ranged(0, 3_600),
    typingMaxSeconds: ranged(0, 3_600),
    intervalMinSeconds: ranged(0, 86_400),
    intervalMaxSeconds: ranged(0, 86_400),
    aiTiming: boolean,
    allowProactive: boolean,
    maxMessagesPerDay: ranged(0, 100_000),
    createdAt: timestamp,
    updatedAt: timestamp,
  },
  sendWindow,
);

const contact = fields(
  {
    contactId: identifier,
    connectionId: identifier,
    agentId: identifier,
    phone,
    jid: nullableId,
    name: nullableName,
    company: nullableName,
    email: nullable(text),
    crmCustomerId: nullableId,
    pipelineId: nullableId,
    stageId: nullableId,
    stagePosition: ranged(0, 100_000),
    modeOverride: nullable(mode),
    paused: boolean,
    optInStatus: oneOf(...OPT_IN_STATUSES),
    optInSource: nullable(name),
    optOutAt: nullable(timestamp),
    blocked: boolean,
    tags,
    summary: nullable(notes),
    lastMessageAt: nullable(timestamp),
    nextActivityAt: nullable(timestamp),
    createdAt: timestamp,
    updatedAt: timestamp,
  },
  {
    city: nullableName,
    segment: nullableName,
    prospect: boolean,
    ownerAuthorizedAt: nullable(timestamp),
    ownerAuthorizationSource: nullable(name),
  },
);

const memory = fields({
  memoryId: identifier,
  contactId: identifier,
  connectionId: identifier,
  agentId: identifier,
  kind: oneOf(...MEMORY_KINDS),
  content: notes,
  createdAt: timestamp,
  updatedAt: timestamp,
});

const job = fields({
  jobId: identifier,
  contactId: identifier,
  connectionId: identifier,
  agentId: identifier,
  campaignId: nullableId,
  body: string(4_096),
  status: oneOf(...JOB_STATUSES),
  notBefore: timestamp,
  typingSeconds: ranged(0, 3_600),
  intervalSeconds: ranged(0, 86_400),
  timingReason: nullable(text),
  idempotencyKey: string(128),
  attempts: count,
  lastError: nullable(string(1_000)),
  approvedBy: nullableName,
  createdAt: timestamp,
  updatedAt: timestamp,
  sentAt: nullable(timestamp),
});

const pipeline = fields({
  pipelineId: identifier,
  name,
  kind: oneOf(...PIPELINE_KINDS),
  agentId: nullableId,
  connectionId: nullableId,
  createdAt: timestamp,
  updatedAt: timestamp,
});

const stage = fields({
  stageId: identifier,
  pipelineId: identifier,
  name,
  color: string(40),
  position: ranged(0, 100_000),
  createdAt: timestamp,
  updatedAt: timestamp,
});

const pipelineWithStages = fields({ pipeline, stages: list(stage, 100) });

const campaign = fields({
  campaignId: identifier,
  connectionId: identifier,
  agentId: identifier,
  pipelineId: nullableId,
  name,
  objective: string(2_000),
  status: oneOf(...CAMPAIGN_STATUSES),
  createdAt: timestamp,
  updatedAt: timestamp,
});

const activity = fields({
  activityId: identifier,
  connectionId: identifier,
  agentId: identifier,
  contactId: nullableId,
  campaignId: nullableId,
  kind: kindName,
  detail,
  createdAt: timestamp,
});

const contactMessage = fields({
  messageId: identifier,
  direction: oneOf("inbound", "outbound"),
  text: string(4_096),
  sentAt: timestamp,
  status: nullable(oneOf(...JOB_STATUSES)),
  authorName: nullableName,
});

const overview = fields({
  connections: count,
  contacts: count,
  optedOutContacts: count,
  campaigns: count,
  queuedJobs: count,
  awaitingApprovalJobs: count,
  sentJobs: count,
  failedJobs: count,
});

const agentFilter = fields({}, { agentId: identifier });
const scoped = { agentId: identifier, connectionId: identifier, contactId: identifier };

export const WHATSAPP_AGENT_MODE_CODECS: ReadonlyMap<string, OptionalRouteCodec> = new Map([
  [WHATSAPP_AGENT_MODE_ROUTES.overview, adminRoute(agentFilter, overview)],
  [WHATSAPP_AGENT_MODE_ROUTES.listConnectionAgents, adminRoute(agentFilter, list(connectionAgent, 500))],
  [
    WHATSAPP_AGENT_MODE_ROUTES.upsertConnectionAgent,
    adminRoute(
      fields(
        { connectionId: identifier, agentId: identifier },
        {
          mode,
          typingMinSeconds: ranged(25, 40),
          typingMaxSeconds: ranged(25, 40),
          intervalMinSeconds: ranged(120, 600),
          intervalMaxSeconds: ranged(120, 600),
          aiTiming: boolean,
          allowProactive: boolean,
          maxMessagesPerDay: ranged(0, 100_000),
          ...sendWindow,
        },
      ),
      connectionAgent,
    ),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.listContacts,
    adminRoute(
      fields(
        {},
        {
          agentId: identifier,
          connectionId: identifier,
          pipelineId: identifier,
          stageId: identifier,
          query: name,
          limit: ranged(1, 5_000),
        },
      ),
      list(contact, 5_000),
    ),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.upsertContact,
    adminRoute(
      fields(
        { connectionId: identifier, agentId: identifier, phone },
        {
          jid: nullableId,
          name: nullableName,
          company: nullableName,
          city: nullableName,
          segment: nullableName,
          email: nullable(text),
          crmCustomerId: nullableId,
          pipelineId: nullableId,
          stageId: nullableId,
          optInStatus: oneOf(...OPT_IN_STATUSES),
          optInSource: nullable(name),
          ownerAuthorizationSource: nullable(name),
          tags,
        },
      ),
      contact,
    ),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.updateContact,
    adminRoute(
      fields({
        ...scoped,
        patch: fields(
          {},
          {
            name: nullableName,
            company: nullableName,
            city: nullableName,
            segment: nullableName,
            email: nullable(text),
            summary: nullable(notes),
            tags,
            modeOverride: nullable(mode),
            paused: boolean,
            nextActivityAt: nullable(timestamp),
            crmCustomerId: nullableId,
          },
        ),
      }),
      contact,
    ),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.deleteContacts,
    adminRoute(
      fields({ items: list(fields(scoped), 1_000) }),
      fields({
        deleted: ranged(0, 1_000),
        contactIds: ids(1_000),
        cancelledJobs: count,
        memories: count,
        suppressions: count,
      }),
    ),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.recordConsent,
    adminRoute(fields({ ...scoped, kind: oneOf(...CONSENT_KINDS), source: name }, { detail: string(1_000) }), contact),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.listMemories,
    adminRoute(fields(scoped, { limit: ranged(1, 1_000) }), list(memory, 1_000)),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.addMemory,
    adminRoute(fields({ ...scoped, kind: oneOf(...MEMORY_KINDS), content: notes }), memory),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.listJobs,
    adminRoute(
      fields(
        {},
        {
          agentId: identifier,
          connectionId: identifier,
          contactId: identifier,
          status: oneOf(...JOB_STATUSES),
          limit: ranged(1, 2_000),
        },
      ),
      list(job, 2_000),
    ),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.enqueueSend,
    adminRoute(
      fields(
        { ...scoped, body: string(4_096), idempotencyKey: string(128) },
        {
          proactive: boolean,
          campaignId: nullableId,
          timingSuggestion: fields(
            {},
            { typingSeconds: ranged(0, 3_600), intervalSeconds: ranged(0, 86_400), reason: text },
          ),
        },
      ),
      job,
    ),
  ],
  [WHATSAPP_AGENT_MODE_ROUTES.approveJob, adminRoute(fields({ jobId: identifier, approvedBy: name }), job)],
  [WHATSAPP_AGENT_MODE_ROUTES.cancelJob, adminRoute(fields({ jobId: identifier }, { reason: text }), job)],
  [WHATSAPP_AGENT_MODE_ROUTES.listPipelines, adminRoute(empty, list(pipelineWithStages, 200))],
  [
    WHATSAPP_AGENT_MODE_ROUTES.createPipeline,
    adminRoute(
      fields(
        { name },
        {
          kind: oneOf(...PIPELINE_KINDS),
          agentId: nullableId,
          connectionId: nullableId,
          stages: list(fields({ name }, { color: string(40) }), 100),
        },
      ),
      pipelineWithStages,
    ),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.createStage,
    adminRoute(fields({ pipelineId: identifier, name }, { position: ranged(0, 100), color: string(40) }), stage),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.renameStage,
    adminRoute(fields({ stageId: identifier, name }, { color: string(40) }), stage),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.reorderStages,
    adminRoute(fields({ pipelineId: identifier, orderedStageIds: ids(100) }), list(stage, 100)),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.moveContactToStage,
    adminRoute(fields({ ...scoped, stageId: identifier }, { position: ranged(0, 100_000) }), contact),
  ],
  [WHATSAPP_AGENT_MODE_ROUTES.listCampaigns, adminRoute(agentFilter, list(campaign, 1_000))],
  [
    WHATSAPP_AGENT_MODE_ROUTES.createCampaign,
    adminRoute(
      fields(
        {
          connectionId: identifier,
          agentId: identifier,
          name,
          objective: string(2_000),
          contactIds: ids(5_000),
        },
        { pipelineId: nullableId },
      ),
      fields({
        campaign,
        added: count,
        skipped: list(fields({ contactId: identifier, reason: text }), 5_000),
      }),
    ),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.setCampaignStatus,
    adminRoute(fields({ campaignId: identifier, status: oneOf(...CAMPAIGN_STATUSES) }, { approvedBy: name }), campaign),
  ],
  [WHATSAPP_AGENT_MODE_ROUTES.campaignStats, adminRoute(fields({ campaignId: identifier }), stats)],
  [
    WHATSAPP_AGENT_MODE_ROUTES.importContactsCsv,
    adminRoute(
      fields(
        { connectionId: identifier, agentId: identifier, csv: string(1_000_000) },
        {
          optInSource: nullable(name),
          ownerAuthorizationSource: nullable(name),
          pipelineId: nullableId,
          stageId: nullableId,
        },
      ),
      fields({
        created: list(contact, 5_000),
        duplicates: list(phone, 5_000),
        invalid: list(fields({ line: ranged(1, Number.MAX_SAFE_INTEGER), reason: text }), 5_000),
      }),
    ),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.listActivity,
    adminRoute(
      fields({}, { agentId: identifier, connectionId: identifier, contactId: identifier, limit: ranged(1, 2_000) }),
      list(activity, 2_000),
    ),
  ],
  [
    WHATSAPP_AGENT_MODE_ROUTES.listMessages,
    adminRoute(fields(scoped, { limit: ranged(1, 500) }), list(contactMessage, 500)),
  ],
]);
