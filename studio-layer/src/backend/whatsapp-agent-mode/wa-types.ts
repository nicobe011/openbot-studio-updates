export const WA_OPERATION_MODES = ["automatic", "assisted", "manual"] as const;
export type WaOperationMode = (typeof WA_OPERATION_MODES)[number];

const WA_MODE_RANK: Record<WaOperationMode, number> = { automatic: 0, assisted: 1, manual: 2 };

export function waEffectiveMode(
  connectionMode: WaOperationMode,
  modeOverride: WaOperationMode | null | undefined,
): WaOperationMode {
  if (!modeOverride) return connectionMode;
  return WA_MODE_RANK[modeOverride] > WA_MODE_RANK[connectionMode] ? modeOverride : connectionMode;
}

export const WA_OPT_IN_STATUSES = ["unknown", "granted", "denied", "opted_out"] as const;
export type WaOptInStatus = (typeof WA_OPT_IN_STATUSES)[number];

export const WA_AUTHORIZATION_SOURCES = ["owner_approval", "approved_list", "contact_initiated"] as const;
export type WaAuthorizationSource = (typeof WA_AUTHORIZATION_SOURCES)[number];

export interface WaOwnerAuthorization {
  source: WaAuthorizationSource | string;
  detail?: string | null;
}

export function waOwnerAuthorized(contact: Pick<WaContact, "ownerAuthorizedAt">): boolean {
  return contact.ownerAuthorizedAt !== null;
}

export function waCanApproach(contact: WaContact): boolean {
  if (contact.blocked || contact.optInStatus === "opted_out" || contact.optInStatus === "denied") return false;
  return contact.optInStatus === "granted" || waOwnerAuthorized(contact);
}

export const WA_SEND_JOB_STATUSES = [
  "awaiting_approval",
  "queued",
  "sending",
  "sent",
  "failed",
  "cancelled",
  "uncertain",
] as const;
export type WaSendJobStatus = (typeof WA_SEND_JOB_STATUSES)[number];

export const WA_CAMPAIGN_STATUSES = ["draft", "running", "paused", "completed", "cancelled"] as const;
export type WaCampaignStatus = (typeof WA_CAMPAIGN_STATUSES)[number];

export const WA_SEND_JOB_KINDS = ["reply", "proactive", "followup", "campaign"] as const;
export type WaSendJobKind = (typeof WA_SEND_JOB_KINDS)[number];

export const WA_MEMORY_KINDS = [
  "fact",
  "interest",
  "need",
  "objection",
  "preference",
  "note",
  "decision",
  "summary",
] as const;
export type WaMemoryKind = (typeof WA_MEMORY_KINDS)[number];

export const WA_TYPING_MIN_LIMIT_SECONDS = 25;
export const WA_TYPING_MAX_LIMIT_SECONDS = 40;
export const WA_INTERVAL_MIN_LIMIT_SECONDS = 120;
export const WA_INTERVAL_MAX_LIMIT_SECONDS = 600;

export interface WaConnectionAgent {
  connectionId: string;
  agentId: string;
  mode: WaOperationMode;
  typingMinSeconds: number;
  typingMaxSeconds: number;
  intervalMinSeconds: number;
  intervalMaxSeconds: number;
  aiTiming: boolean;
  allowProactive: boolean;
  maxMessagesPerDay: number;
  sendWindowStartMinutes: number | null;
  sendWindowEndMinutes: number | null;
  sendWindowDaysMask: number | null;
  sendWindowTimeZone: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WaConnectionAgentInput {
  connectionId: string;
  agentId: string;
  mode?: WaOperationMode;
  typingMinSeconds?: number;
  typingMaxSeconds?: number;
  intervalMinSeconds?: number;
  intervalMaxSeconds?: number;
  aiTiming?: boolean;
  allowProactive?: boolean;
  maxMessagesPerDay?: number;
  sendWindowStartMinutes?: number | null;
  sendWindowEndMinutes?: number | null;
  sendWindowDaysMask?: number | null;
  sendWindowTimeZone?: string | null;
}

export const WA_CONTACT_SOURCES = [
  "inbound",
  "fromme_manual",
  "send_tool",
  "create_tool",
  "import",
  "ui",
  "final_answer",
  "manual_ui",
  "csv",
] as const;
export type WaContactSource = (typeof WA_CONTACT_SOURCES)[number];

export interface WaContact {
  contactId: string;
  connectionId: string;
  agentId: string;
  phone: string;
  jid: string | null;
  name: string | null;
  company: string | null;
  city: string | null;
  segment: string | null;
  email: string | null;
  crmCustomerId: string | null;
  pipelineId: string | null;
  stageId: string | null;
  stagePosition: number;
  modeOverride: WaOperationMode | null;
  paused: boolean;
  optInStatus: WaOptInStatus;
  optInSource: string | null;
  ownerAuthorizedAt: string | null;
  ownerAuthorizationSource: string | null;
  optOutAt: string | null;
  blocked: boolean;
  tags: string[];
  summary: string | null;
  lastMessageAt: string | null;
  prospect: boolean;
  nextActivityAt: string | null;
  nextActivityText: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WaContactInput {
  connectionId: string;
  agentId: string;
  phone: string;
  jid?: string | null;
  name?: string | null;
  company?: string | null;
  city?: string | null;
  segment?: string | null;
  email?: string | null;
  crmCustomerId?: string | null;
  pipelineId?: string | null;
  stageId?: string | null;
  optInStatus?: WaOptInStatus;
  optInSource?: string | null;
  ownerAuthorization?: WaOwnerAuthorization | null;
  tags?: string[];
  source?: WaContactSource;
  prospect?: boolean;
}

export interface WaDeleteContactItem {
  agentId: string;
  connectionId: string;
  contactId: string;
}

export interface WaDeleteContactsResult {
  deleted: number;
  contactIds: string[];
  cancelledJobs: number;
  memories: number;
  suppressions: number;
}

export interface WaContactMemory {
  memoryId: string;
  contactId: string;
  connectionId: string;
  agentId: string;
  kind: WaMemoryKind;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface WaSendJob {
  jobId: string;
  contactId: string;
  connectionId: string;
  agentId: string;
  campaignId: string | null;
  kind: WaSendJobKind;
  body: string;
  status: WaSendJobStatus;
  notBefore: string;
  typingSeconds: number;
  intervalSeconds: number;
  timingReason: string | null;
  idempotencyKey: string;
  attempts: number;
  lastError: string | null;
  approvedBy: string | null;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
}

export interface WaPipeline {
  pipelineId: string;
  name: string;
  kind: "sales" | "support" | "relationship" | "custom";
  agentId: string | null;
  connectionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WaPipelineStage {
  stageId: string;
  pipelineId: string;
  name: string;
  color: string;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface WaCampaign {
  campaignId: string;
  connectionId: string;
  agentId: string;
  pipelineId: string | null;
  name: string;
  objective: string;
  status: WaCampaignStatus;
  createdAt: string;
  updatedAt: string;
}

export interface WaActivity {
  activityId: string;
  connectionId: string;
  agentId: string;
  contactId: string | null;
  campaignId: string | null;
  kind: string;
  detail: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export class WaAgentModeError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "WaAgentModeError";
    this.code = code;
  }
}

export interface WaContactMessage {
  messageId: string;
  direction: "inbound" | "outbound";
  text: string;
  sentAt: string;
  /** Send-job status for outbound rows that came from the queue; null for history rows. */
  status: WaSendJobStatus | null;
  authorName: string | null;
}

export interface WaFollowupWake {
  connectionId: string;
  agentId: string;
  contactId: string;
  phone: string;
  jid: string | null;
  name: string | null;
  scheduledAt: string;
  note: string | null;
}
