import type {
  WaAgentModeActivity,
  WaAgentModeCampaign,
  WaAgentModeCampaignStatus,
  WaAgentModeConnectionAgent,
  WaAgentModeConsentKind,
  WaAgentModeContact,
  WaAgentModeContactInput,
  WaAgentModeContactMessage,
  WaAgentModeContactPatch,
  WaAgentModeDeleteContactsResult,
  WaAgentModeJobStatus,
  WaAgentModeMemory,
  WaAgentModeMemoryKind,
  WaAgentModeMode,
  WaAgentModeOptInStatus,
  WaAgentModeOverview,
  WaAgentModePipeline,
  WaAgentModePipelineKind,
  WaAgentModePipelineStage,
  WaAgentModePipelineWithStages,
  WaAgentModeSendJob,
} from "@openbot/contracts/ipc";
import {
  WA_AGENT_MODE_CAMPAIGN_STATUSES,
  WA_AGENT_MODE_JOB_STATUSES,
  WA_AGENT_MODE_MEMORY_KINDS,
  WA_AGENT_MODE_MODES,
  WA_AGENT_MODE_OPT_IN_STATUSES,
  WA_AGENT_MODE_PIPELINE_KINDS,
} from "@openbot/contracts/ipc";

export const WA_MODES = WA_AGENT_MODE_MODES;
export type WaMode = WaAgentModeMode;
export const WA_OPT_IN_STATUSES = WA_AGENT_MODE_OPT_IN_STATUSES;
export type WaOptInStatus = WaAgentModeOptInStatus;
export const WA_JOB_STATUSES = WA_AGENT_MODE_JOB_STATUSES;
export type WaJobStatus = WaAgentModeJobStatus;
export const WA_CAMPAIGN_STATUSES = WA_AGENT_MODE_CAMPAIGN_STATUSES;
export type WaCampaignStatus = WaAgentModeCampaignStatus;
export const WA_MEMORY_KINDS = WA_AGENT_MODE_MEMORY_KINDS;
export type WaMemoryKind = WaAgentModeMemoryKind;
export const WA_PIPELINE_KINDS = WA_AGENT_MODE_PIPELINE_KINDS;
export type WaPipelineKind = WaAgentModePipelineKind;
export type WaConsentKind = WaAgentModeConsentKind;
export type WaConnectionAgent = WaAgentModeConnectionAgent;
export type WaContact = WaAgentModeContact;
export type WaContactInput = WaAgentModeContactInput;
export type WaContactPatch = WaAgentModeContactPatch;
export type WaContactMemory = WaAgentModeMemory;
export type WaSendJob = WaAgentModeSendJob;
export type WaPipeline = WaAgentModePipeline;
export type WaPipelineStage = WaAgentModePipelineStage;
export type WaPipelineWithStages = WaAgentModePipelineWithStages;
export type WaCampaign = WaAgentModeCampaign;
export type WaActivity = WaAgentModeActivity;
export type WaContactMessage = WaAgentModeContactMessage;
export type WaDeleteContactsResult = WaAgentModeDeleteContactsResult;
export type WaOverview = WaAgentModeOverview;

export interface WaConnectionAgentInput {
  connectionId: string;
  agentId: string;
  mode: WaMode;
  typingMinSeconds: number;
  typingMaxSeconds: number;
  intervalMinSeconds: number;
  intervalMaxSeconds: number;
  aiTiming: boolean;
  allowProactive: boolean;
  maxMessagesPerDay: number;
  sendWindowStartMinutes?: number | null;
  sendWindowEndMinutes?: number | null;
  sendWindowDaysMask?: number | null;
  sendWindowTimeZone?: string | null;
}

export interface WaCampaignCreateResult {
  campaign: WaCampaign;
  added: number;
  skipped: Array<{ contactId: string; reason: string }>;
}

export interface WaImportResult {
  created: number;
  duplicates: number;
  invalid: Array<{ line: number; reason: string }>;
}

export interface WaContactFilter {
  agentId?: string;
  connectionId?: string;
  pipelineId?: string;
  stageId?: string;
  query?: string;
  limit?: number;
}

export interface WaConnectionOption {
  connectionId: string;
  label: string;
  state?: string | undefined;
  /** Third-mode intent, known before the specialist owner row loads. */
  agentControlled?: boolean | undefined;
}

export interface WaAgentModeActions {
  overview(): Promise<WaOverview>;
  listConnectionAgents(): Promise<WaConnectionAgent[]>;
  upsertConnectionAgent(input: WaConnectionAgentInput): Promise<WaConnectionAgent>;
  listContacts(filter: WaContactFilter): Promise<WaContact[]>;
  upsertContact(input: WaContactInput): Promise<WaContact>;
  updateContact(contact: WaContact, patch: WaContactPatch): Promise<WaContact>;
  deleteContacts(contacts: readonly WaContact[]): Promise<WaDeleteContactsResult>;
  recordConsent(contact: WaContact, kind: WaConsentKind, source: string): Promise<WaContact>;
  listMemories(contact: WaContact): Promise<WaContactMemory[]>;
  addMemory(contact: WaContact, kind: WaMemoryKind, content: string): Promise<WaContactMemory>;
  listJobs(filter: { contactId?: string; status?: WaJobStatus; limit?: number }): Promise<WaSendJob[]>;
  enqueueSend(contact: WaContact, body: string, proactive: boolean): Promise<WaSendJob>;
  approveJob(jobId: string): Promise<WaSendJob>;
  cancelJob(jobId: string): Promise<WaSendJob>;
  listPipelines(): Promise<WaPipelineWithStages[]>;
  createPipeline(input: { name: string; kind: WaPipelineKind }): Promise<WaPipelineWithStages>;
  createStage(pipelineId: string, name: string, position?: number): Promise<WaPipelineStage>;
  renameStage(stageId: string, name: string): Promise<WaPipelineStage>;
  reorderStages(pipelineId: string, orderedStageIds: string[]): Promise<WaPipelineStage[]>;
  moveContactToStage(contact: WaContact, stageId: string, position: number): Promise<WaContact>;
  listCampaigns(): Promise<WaCampaign[]>;
  createCampaign(input: {
    connectionId: string;
    agentId: string;
    name: string;
    objective: string;
    pipelineId?: string | null;
    contactIds: string[];
  }): Promise<WaCampaignCreateResult>;
  setCampaignStatus(campaignId: string, status: WaCampaignStatus): Promise<WaCampaign>;
  campaignStats(campaignId: string): Promise<Record<string, number>>;
  importContactsCsv(input: {
    connectionId: string;
    agentId: string;
    csv: string;
    optInSource?: string | null;
    ownerAuthorizationSource?: string | null;
    pipelineId?: string | null;
    stageId?: string | null;
  }): Promise<WaImportResult>;
  listActivity(filter: { contactId?: string; limit?: number }): Promise<WaActivity[]>;
  listMessages(contact: WaContact, limit?: number): Promise<WaContactMessage[]>;
}

export interface WaCrmProps {
  actions: WaAgentModeActions;
  connections: readonly WaConnectionOption[];
}

/**
 * How many WhatsApp connections need attention. A real connection error
 * (state outside connected/paused/connecting/reconnecting/rate_limited)
 * always counts. "No orchestrator" only counts once the mode-3 owners are
 * known: while they load or failed to load, an empty owner list must not
 * flash attention on an agent-controlled number.
 */
export function whatsappAttentionCount(
  connections: readonly { state: string; workspaceId: string }[],
  hasOrchestrator: boolean,
  agentControlledIds?: ReadonlySet<string>,
  ownersReady = true,
): number {
  const liveOrSetup = new Set(["connected", "paused", "connecting", "reconnecting", "rate_limited"]);
  return connections.filter(
    (connection) =>
      !liveOrSetup.has(connection.state) ||
      (!hasOrchestrator && ownersReady && !agentControlledIds?.has(connection.workspaceId)),
  ).length;
}

const WA_MODE_RANK: Record<WaMode, number> = { automatic: 0, assisted: 1, manual: 2 };

export function waEffectiveMode(connectionMode: WaMode, modeOverride: WaMode | null | undefined): WaMode {
  if (!modeOverride) return connectionMode;
  return WA_MODE_RANK[modeOverride] > WA_MODE_RANK[connectionMode] ? modeOverride : connectionMode;
}
