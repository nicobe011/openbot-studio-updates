import { integerInRange, isBoundedString, isIdentifier } from "./ipc-bounded-values";
import { type DynamicRecord, isBoolean, isDynamicRecord, isOneOf, isString } from "./runtime-values";

export const WA_AGENT_MODE_LIMITS = {
  name: 200,
  text: 500,
  notes: 4_000,
  objective: 2_000,
  body: 4_096,
  csv: 1_000_000,
  phone: 32,
  tag: 40,
  tags: 50,
  color: 40,
  source: 200,
  reason: 500,
  detail: 1_000,
  connectionAgents: 500,
  contacts: 5_000,
  memories: 1_000,
  jobs: 2_000,
  pipelines: 200,
  stages: 100,
  campaigns: 1_000,
  campaignContacts: 5_000,
  activity: 2_000,
  messages: 500,
  typingMinSeconds: 25,
  typingMaxSeconds: 40,
  intervalMinSeconds: 120,
  intervalMaxSeconds: 600,
  maxMessagesPerDay: 100_000,
  deleteContacts: 1_000,
} as const;

export const WA_AGENT_MODE_MODES = ["automatic", "assisted", "manual"] as const;
export type WaAgentModeMode = (typeof WA_AGENT_MODE_MODES)[number];

export const WA_AGENT_MODE_OPT_IN_STATUSES = ["unknown", "granted", "denied", "opted_out"] as const;
export type WaAgentModeOptInStatus = (typeof WA_AGENT_MODE_OPT_IN_STATUSES)[number];

export const WA_AGENT_MODE_JOB_STATUSES = [
  "awaiting_approval",
  "queued",
  "sending",
  "sent",
  "failed",
  "cancelled",
  "uncertain",
] as const;
export type WaAgentModeJobStatus = (typeof WA_AGENT_MODE_JOB_STATUSES)[number];

export const WA_AGENT_MODE_CAMPAIGN_STATUSES = ["draft", "running", "paused", "completed", "cancelled"] as const;
export type WaAgentModeCampaignStatus = (typeof WA_AGENT_MODE_CAMPAIGN_STATUSES)[number];

export const WA_AGENT_MODE_MEMORY_KINDS = [
  "fact",
  "interest",
  "need",
  "objection",
  "preference",
  "note",
  "decision",
  "summary",
] as const;
export type WaAgentModeMemoryKind = (typeof WA_AGENT_MODE_MEMORY_KINDS)[number];

export const WA_AGENT_MODE_PIPELINE_KINDS = ["sales", "support", "relationship", "custom"] as const;
export type WaAgentModePipelineKind = (typeof WA_AGENT_MODE_PIPELINE_KINDS)[number];

export const WA_AGENT_MODE_CONSENT_KINDS = [
  "opt_in",
  "opt_out",
  "block",
  "unblock",
  "owner_authorization",
  "owner_authorization_revoked",
] as const;
export type WaAgentModeConsentKind = (typeof WA_AGENT_MODE_CONSENT_KINDS)[number];

export interface WaAgentModeConnectionAgent {
  connectionId: string;
  agentId: string;
  mode: WaAgentModeMode;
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
  createdAt: string;
  updatedAt: string;
}

export interface WaAgentModeConnectionAgentInput {
  connectionId: string;
  agentId: string;
  mode?: WaAgentModeMode;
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

export interface WaAgentModeContact {
  contactId: string;
  connectionId: string;
  agentId: string;
  phone: string;
  jid: string | null;
  name: string | null;
  company: string | null;
  city?: string | null;
  segment?: string | null;
  email: string | null;
  crmCustomerId: string | null;
  pipelineId: string | null;
  stageId: string | null;
  stagePosition: number;
  modeOverride: WaAgentModeMode | null;
  paused: boolean;
  optInStatus: WaAgentModeOptInStatus;
  optInSource: string | null;
  ownerAuthorizedAt?: string | null;
  ownerAuthorizationSource?: string | null;
  optOutAt: string | null;
  blocked: boolean;
  tags: string[];
  summary: string | null;
  lastMessageAt: string | null;
  prospect?: boolean;
  nextActivityAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WaAgentModeContactInput {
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
  optInStatus?: WaAgentModeOptInStatus;
  optInSource?: string | null;
  ownerAuthorizationSource?: string | null;
  tags?: string[];
}

export interface WaAgentModeContactPatch {
  name?: string | null;
  company?: string | null;
  city?: string | null;
  segment?: string | null;
  email?: string | null;
  summary?: string | null;
  tags?: string[];
  modeOverride?: WaAgentModeMode | null;
  paused?: boolean;
  nextActivityAt?: string | null;
  crmCustomerId?: string | null;
}

export interface WaAgentModeMemory {
  memoryId: string;
  contactId: string;
  connectionId: string;
  agentId: string;
  kind: WaAgentModeMemoryKind;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface WaAgentModeSendJob {
  jobId: string;
  contactId: string;
  connectionId: string;
  agentId: string;
  campaignId: string | null;
  body: string;
  status: WaAgentModeJobStatus;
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

export interface WaAgentModePipeline {
  pipelineId: string;
  name: string;
  kind: WaAgentModePipelineKind;
  agentId: string | null;
  connectionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WaAgentModePipelineStage {
  stageId: string;
  pipelineId: string;
  name: string;
  color: string;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface WaAgentModePipelineWithStages {
  pipeline: WaAgentModePipeline;
  stages: WaAgentModePipelineStage[];
}

export interface WaAgentModeCampaign {
  campaignId: string;
  connectionId: string;
  agentId: string;
  pipelineId: string | null;
  name: string;
  objective: string;
  status: WaAgentModeCampaignStatus;
  createdAt: string;
  updatedAt: string;
}

export interface WaAgentModeActivity {
  activityId: string;
  connectionId: string;
  agentId: string;
  contactId: string | null;
  campaignId: string | null;
  kind: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface WaAgentModeOverview {
  connections: number;
  contacts: number;
  optedOutContacts: number;
  campaigns: number;
  queuedJobs: number;
  awaitingApprovalJobs: number;
  sentJobs: number;
  failedJobs: number;
}

export interface WaAgentModeOverviewInput {
  agentId?: string;
}

export interface WaAgentModeConnectionAgentsInput {
  agentId?: string;
}

export interface WaAgentModeContactsInput {
  agentId?: string;
  connectionId?: string;
  pipelineId?: string;
  stageId?: string;
  query?: string;
  limit?: number;
}

export interface WaAgentModeUpdateContactInput {
  agentId: string;
  connectionId: string;
  contactId: string;
  patch: WaAgentModeContactPatch;
}

export interface WaAgentModeDeleteContactItem {
  agentId: string;
  connectionId: string;
  contactId: string;
}

export interface WaAgentModeDeleteContactsInput {
  items: WaAgentModeDeleteContactItem[];
}

export interface WaAgentModeDeleteContactsResult {
  deleted: number;
  contactIds: string[];
  cancelledJobs: number;
  memories: number;
  suppressions: number;
}

export interface WaAgentModeRecordConsentInput {
  agentId: string;
  connectionId: string;
  contactId: string;
  kind: WaAgentModeConsentKind;
  source: string;
  detail?: string;
}

export interface WaAgentModeMemoriesInput {
  agentId: string;
  connectionId: string;
  contactId: string;
  limit?: number;
}

export interface WaAgentModeAddMemoryInput {
  agentId: string;
  connectionId: string;
  contactId: string;
  kind: WaAgentModeMemoryKind;
  content: string;
}

export interface WaAgentModeJobsInput {
  agentId?: string;
  connectionId?: string;
  contactId?: string;
  status?: WaAgentModeJobStatus;
  limit?: number;
}

export interface WaAgentModeEnqueueSendInput {
  agentId: string;
  connectionId: string;
  contactId: string;
  body: string;
  idempotencyKey: string;
  proactive?: boolean;
  campaignId?: string | null;
  timingSuggestion?: { typingSeconds?: number; intervalSeconds?: number; reason?: string };
}

export interface WaAgentModeApproveJobInput {
  jobId: string;
  approvedBy: string;
}

export interface WaAgentModeCancelJobInput {
  jobId: string;
  reason?: string;
}

export interface WaAgentModeCreatePipelineInput {
  name: string;
  kind?: WaAgentModePipelineKind;
  agentId?: string | null;
  connectionId?: string | null;
  stages?: Array<{ name: string; color?: string }>;
}

export interface WaAgentModeCreateStageInput {
  pipelineId: string;
  name: string;
  position?: number;
  color?: string;
}

export interface WaAgentModeRenameStageInput {
  stageId: string;
  name: string;
  color?: string;
}

export interface WaAgentModeReorderStagesInput {
  pipelineId: string;
  orderedStageIds: string[];
}

export interface WaAgentModeMoveContactToStageInput {
  agentId: string;
  connectionId: string;
  contactId: string;
  stageId: string;
  position?: number;
}

export interface WaAgentModeCampaignsInput {
  agentId?: string;
}

export interface WaAgentModeCreateCampaignInput {
  connectionId: string;
  agentId: string;
  name: string;
  objective: string;
  pipelineId?: string | null;
  contactIds: string[];
}

export interface WaAgentModeCreateCampaignResult {
  campaign: WaAgentModeCampaign;
  added: number;
  skipped: Array<{ contactId: string; reason: string }>;
}

export interface WaAgentModeSetCampaignStatusInput {
  campaignId: string;
  status: WaAgentModeCampaignStatus;
  approvedBy?: string;
}

export interface WaAgentModeCampaignStatsInput {
  campaignId: string;
}

export type WaAgentModeCampaignStats = Record<string, number>;

export interface WaAgentModeImportContactsCsvInput {
  connectionId: string;
  agentId: string;
  csv: string;
  optInSource?: string | null;
  ownerAuthorizationSource?: string | null;
  pipelineId?: string | null;
  stageId?: string | null;
}

export interface WaAgentModeImportContactsCsvResult {
  created: WaAgentModeContact[];
  duplicates: string[];
  invalid: Array<{ line: number; reason: string }>;
  /** Additive: landline, row-cap and unconfirmed-opt-in warnings. */
  warnings?: string[];
}

export const WA_AGENT_MODE_MESSAGE_DIRECTIONS = ["inbound", "outbound"] as const;
export type WaAgentModeMessageDirection = (typeof WA_AGENT_MODE_MESSAGE_DIRECTIONS)[number];

export interface WaAgentModeContactMessage {
  messageId: string;
  direction: WaAgentModeMessageDirection;
  text: string;
  sentAt: string;
  status: WaAgentModeJobStatus | null;
  authorName: string | null;
}

export interface WaAgentModeMessagesInput {
  agentId: string;
  connectionId: string;
  contactId: string;
  limit?: number;
}

export interface WaAgentModeActivityInput {
  agentId?: string;
  connectionId?: string;
  contactId?: string;
  limit?: number;
}

function hasOnly(value: DynamicRecord, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function isNullable<T>(value: unknown, guard: (value: unknown) => value is T): value is T | null {
  return value === null || guard(value);
}

function isLabel(value: unknown, maximum: number): value is string {
  return isBoundedString(value, maximum) && value.trim().length > 0 && value.trim() === value;
}

function isNullableLabel(value: unknown, maximum: number): value is string | null {
  return value === null || isBoundedString(value, maximum);
}

function isOptionalNullable<T>(value: unknown, guard: (value: unknown) => value is T): value is T | null | undefined {
  return value === undefined || isNullable(value, guard);
}

function isTimestamp(value: unknown): value is string {
  return isString(value) && value.length <= 64 && !Number.isNaN(Date.parse(value));
}

function isCount(value: unknown): value is number {
  return integerInRange(value, 0, Number.MAX_SAFE_INTEGER);
}

function isTags(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= WA_AGENT_MODE_LIMITS.tags &&
    value.every((tag) => isLabel(tag, WA_AGENT_MODE_LIMITS.tag))
  );
}

function isIdList(value: unknown, maximum: number): value is string[] {
  return (
    Array.isArray(value) && value.length <= maximum && value.every(isIdentifier) && new Set(value).size === value.length
  );
}

function isList<T>(value: unknown, maximum: number, guard: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.length <= maximum && value.every(guard);
}

const SCOPED_KEYS = ["agentId", "connectionId", "contactId"] as const;

function isScoped(value: DynamicRecord): boolean {
  return isIdentifier(value.agentId) && isIdentifier(value.connectionId) && isIdentifier(value.contactId);
}

export function isWaAgentModeOverviewInput(value: unknown): value is WaAgentModeOverviewInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["agentId"]) &&
    (value.agentId === undefined || isIdentifier(value.agentId))
  );
}

export const isWaAgentModeConnectionAgentsInput = isWaAgentModeOverviewInput;
export const isWaAgentModeCampaignsInput = isWaAgentModeOverviewInput;

export function isWaAgentModeConnectionAgentInput(value: unknown): value is WaAgentModeConnectionAgentInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, [
      "connectionId",
      "agentId",
      "mode",
      "typingMinSeconds",
      "typingMaxSeconds",
      "intervalMinSeconds",
      "intervalMaxSeconds",
      "aiTiming",
      "allowProactive",
      "maxMessagesPerDay",
      "sendWindowStartMinutes",
      "sendWindowEndMinutes",
      "sendWindowDaysMask",
      "sendWindowTimeZone",
    ]) &&
    isIdentifier(value.connectionId) &&
    isIdentifier(value.agentId) &&
    (value.mode === undefined || isOneOf(WA_AGENT_MODE_MODES, value.mode)) &&
    (value.typingMinSeconds === undefined ||
      integerInRange(
        value.typingMinSeconds,
        WA_AGENT_MODE_LIMITS.typingMinSeconds,
        WA_AGENT_MODE_LIMITS.typingMaxSeconds,
      )) &&
    (value.typingMaxSeconds === undefined ||
      integerInRange(
        value.typingMaxSeconds,
        WA_AGENT_MODE_LIMITS.typingMinSeconds,
        WA_AGENT_MODE_LIMITS.typingMaxSeconds,
      )) &&
    (value.intervalMinSeconds === undefined ||
      integerInRange(
        value.intervalMinSeconds,
        WA_AGENT_MODE_LIMITS.intervalMinSeconds,
        WA_AGENT_MODE_LIMITS.intervalMaxSeconds,
      )) &&
    (value.intervalMaxSeconds === undefined ||
      integerInRange(
        value.intervalMaxSeconds,
        WA_AGENT_MODE_LIMITS.intervalMinSeconds,
        WA_AGENT_MODE_LIMITS.intervalMaxSeconds,
      )) &&
    (value.aiTiming === undefined || isBoolean(value.aiTiming)) &&
    (value.allowProactive === undefined || isBoolean(value.allowProactive)) &&
    (value.maxMessagesPerDay === undefined ||
      integerInRange(value.maxMessagesPerDay, 0, WA_AGENT_MODE_LIMITS.maxMessagesPerDay)) &&
    isOptionalNullable(value.sendWindowStartMinutes, (minutes): minutes is number =>
      integerInRange(minutes, 0, 1_439),
    ) &&
    isOptionalNullable(value.sendWindowEndMinutes, (minutes): minutes is number => integerInRange(minutes, 1, 1_440)) &&
    isOptionalNullable(value.sendWindowDaysMask, (mask): mask is number => integerInRange(mask, 1, 127)) &&
    (value.sendWindowTimeZone === undefined || isNullableLabel(value.sendWindowTimeZone, WA_AGENT_MODE_LIMITS.source))
  );
}

export function isWaAgentModeContactsInput(value: unknown): value is WaAgentModeContactsInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["agentId", "connectionId", "pipelineId", "stageId", "query", "limit"]) &&
    (value.agentId === undefined || isIdentifier(value.agentId)) &&
    (value.connectionId === undefined || isIdentifier(value.connectionId)) &&
    (value.pipelineId === undefined || isIdentifier(value.pipelineId)) &&
    (value.stageId === undefined || isIdentifier(value.stageId)) &&
    (value.query === undefined || isBoundedString(value.query, WA_AGENT_MODE_LIMITS.name)) &&
    (value.limit === undefined || integerInRange(value.limit, 1, WA_AGENT_MODE_LIMITS.contacts))
  );
}

export function isWaAgentModeContactInput(value: unknown): value is WaAgentModeContactInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, [
      "connectionId",
      "agentId",
      "phone",
      "jid",
      "name",
      "company",
      "city",
      "segment",
      "email",
      "crmCustomerId",
      "pipelineId",
      "stageId",
      "optInStatus",
      "optInSource",
      "ownerAuthorizationSource",
      "tags",
    ]) &&
    isIdentifier(value.connectionId) &&
    isIdentifier(value.agentId) &&
    isBoundedString(value.phone, WA_AGENT_MODE_LIMITS.phone) &&
    value.phone.trim().length > 0 &&
    (value.jid === undefined || isNullable(value.jid, isIdentifier)) &&
    (value.name === undefined || isNullableLabel(value.name, WA_AGENT_MODE_LIMITS.name)) &&
    (value.company === undefined || isNullableLabel(value.company, WA_AGENT_MODE_LIMITS.name)) &&
    (value.city === undefined || isNullableLabel(value.city, WA_AGENT_MODE_LIMITS.name)) &&
    (value.segment === undefined || isNullableLabel(value.segment, WA_AGENT_MODE_LIMITS.name)) &&
    (value.email === undefined || isNullableLabel(value.email, WA_AGENT_MODE_LIMITS.text)) &&
    (value.crmCustomerId === undefined || isNullable(value.crmCustomerId, isIdentifier)) &&
    (value.pipelineId === undefined || isNullable(value.pipelineId, isIdentifier)) &&
    (value.stageId === undefined || isNullable(value.stageId, isIdentifier)) &&
    (value.optInStatus === undefined || isOneOf(WA_AGENT_MODE_OPT_IN_STATUSES, value.optInStatus)) &&
    (value.optInSource === undefined || isNullableLabel(value.optInSource, WA_AGENT_MODE_LIMITS.source)) &&
    (value.ownerAuthorizationSource === undefined ||
      isNullableLabel(value.ownerAuthorizationSource, WA_AGENT_MODE_LIMITS.source)) &&
    (value.tags === undefined || isTags(value.tags))
  );
}

function isContactPatch(value: unknown): value is WaAgentModeContactPatch {
  return (
    isDynamicRecord(value) &&
    Object.keys(value).length > 0 &&
    hasOnly(value, [
      "name",
      "company",
      "city",
      "segment",
      "email",
      "summary",
      "tags",
      "modeOverride",
      "paused",
      "nextActivityAt",
      "crmCustomerId",
    ]) &&
    (value.name === undefined || isNullableLabel(value.name, WA_AGENT_MODE_LIMITS.name)) &&
    (value.company === undefined || isNullableLabel(value.company, WA_AGENT_MODE_LIMITS.name)) &&
    (value.city === undefined || isNullableLabel(value.city, WA_AGENT_MODE_LIMITS.name)) &&
    (value.segment === undefined || isNullableLabel(value.segment, WA_AGENT_MODE_LIMITS.name)) &&
    (value.email === undefined || isNullableLabel(value.email, WA_AGENT_MODE_LIMITS.text)) &&
    (value.summary === undefined || isNullableLabel(value.summary, WA_AGENT_MODE_LIMITS.notes)) &&
    (value.tags === undefined || isTags(value.tags)) &&
    (value.modeOverride === undefined ||
      isNullable(value.modeOverride, (mode): mode is WaAgentModeMode => isOneOf(WA_AGENT_MODE_MODES, mode))) &&
    (value.paused === undefined || isBoolean(value.paused)) &&
    (value.nextActivityAt === undefined || isNullable(value.nextActivityAt, isTimestamp)) &&
    (value.crmCustomerId === undefined || isNullable(value.crmCustomerId, isIdentifier))
  );
}

export function isWaAgentModeUpdateContactInput(value: unknown): value is WaAgentModeUpdateContactInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, [...SCOPED_KEYS, "patch"]) &&
    isScoped(value) &&
    isContactPatch(value.patch)
  );
}

export function isWaAgentModeDeleteContactsInput(value: unknown): value is WaAgentModeDeleteContactsInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["items"]) &&
    Array.isArray(value.items) &&
    value.items.length >= 1 &&
    value.items.length <= WA_AGENT_MODE_LIMITS.deleteContacts &&
    value.items.every((item) => isDynamicRecord(item) && hasOnly(item, [...SCOPED_KEYS]) && isScoped(item))
  );
}

export function isWaAgentModeDeleteContactsResult(value: unknown): value is WaAgentModeDeleteContactsResult {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["deleted", "contactIds", "cancelledJobs", "memories", "suppressions"]) &&
    integerInRange(value.deleted, 0, WA_AGENT_MODE_LIMITS.deleteContacts) &&
    isIdList(value.contactIds, WA_AGENT_MODE_LIMITS.deleteContacts) &&
    value.contactIds.length === value.deleted &&
    isCount(value.cancelledJobs) &&
    isCount(value.memories) &&
    isCount(value.suppressions)
  );
}

export function isWaAgentModeRecordConsentInput(value: unknown): value is WaAgentModeRecordConsentInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, [...SCOPED_KEYS, "kind", "source", "detail"]) &&
    isScoped(value) &&
    isOneOf(WA_AGENT_MODE_CONSENT_KINDS, value.kind) &&
    isLabel(value.source, WA_AGENT_MODE_LIMITS.source) &&
    (value.detail === undefined || isBoundedString(value.detail, WA_AGENT_MODE_LIMITS.detail))
  );
}

export function isWaAgentModeMemoriesInput(value: unknown): value is WaAgentModeMemoriesInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, [...SCOPED_KEYS, "limit"]) &&
    isScoped(value) &&
    (value.limit === undefined || integerInRange(value.limit, 1, WA_AGENT_MODE_LIMITS.memories))
  );
}

export function isWaAgentModeAddMemoryInput(value: unknown): value is WaAgentModeAddMemoryInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, [...SCOPED_KEYS, "kind", "content"]) &&
    isScoped(value) &&
    isOneOf(WA_AGENT_MODE_MEMORY_KINDS, value.kind) &&
    isBoundedString(value.content, WA_AGENT_MODE_LIMITS.notes) &&
    value.content.trim().length > 0
  );
}

export function isWaAgentModeJobsInput(value: unknown): value is WaAgentModeJobsInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["agentId", "connectionId", "contactId", "status", "limit"]) &&
    (value.agentId === undefined || isIdentifier(value.agentId)) &&
    (value.connectionId === undefined || isIdentifier(value.connectionId)) &&
    (value.contactId === undefined || isIdentifier(value.contactId)) &&
    (value.status === undefined || isOneOf(WA_AGENT_MODE_JOB_STATUSES, value.status)) &&
    (value.limit === undefined || integerInRange(value.limit, 1, WA_AGENT_MODE_LIMITS.jobs))
  );
}

function isTimingSuggestion(
  value: unknown,
): value is { typingSeconds?: number; intervalSeconds?: number; reason?: string } {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["typingSeconds", "intervalSeconds", "reason"]) &&
    (value.typingSeconds === undefined || integerInRange(value.typingSeconds, 0, 3_600)) &&
    (value.intervalSeconds === undefined || integerInRange(value.intervalSeconds, 0, 86_400)) &&
    (value.reason === undefined || isBoundedString(value.reason, WA_AGENT_MODE_LIMITS.reason))
  );
}

export function isWaAgentModeEnqueueSendInput(value: unknown): value is WaAgentModeEnqueueSendInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, [...SCOPED_KEYS, "body", "idempotencyKey", "proactive", "campaignId", "timingSuggestion"]) &&
    isScoped(value) &&
    isBoundedString(value.body, WA_AGENT_MODE_LIMITS.body) &&
    value.body.trim().length > 0 &&
    isBoundedString(value.idempotencyKey, 128) &&
    value.idempotencyKey.length > 0 &&
    (value.proactive === undefined || isBoolean(value.proactive)) &&
    (value.campaignId === undefined || isNullable(value.campaignId, isIdentifier)) &&
    (value.timingSuggestion === undefined || isTimingSuggestion(value.timingSuggestion))
  );
}

export function isWaAgentModeApproveJobInput(value: unknown): value is WaAgentModeApproveJobInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["jobId", "approvedBy"]) &&
    isIdentifier(value.jobId) &&
    isLabel(value.approvedBy, WA_AGENT_MODE_LIMITS.name)
  );
}

export function isWaAgentModeCancelJobInput(value: unknown): value is WaAgentModeCancelJobInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["jobId", "reason"]) &&
    isIdentifier(value.jobId) &&
    (value.reason === undefined || isBoundedString(value.reason, WA_AGENT_MODE_LIMITS.reason))
  );
}

function isStageInput(value: unknown): value is { name: string; color?: string } {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["name", "color"]) &&
    isLabel(value.name, WA_AGENT_MODE_LIMITS.name) &&
    (value.color === undefined || isLabel(value.color, WA_AGENT_MODE_LIMITS.color))
  );
}

export function isWaAgentModeCreatePipelineInput(value: unknown): value is WaAgentModeCreatePipelineInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["name", "kind", "agentId", "connectionId", "stages"]) &&
    isLabel(value.name, WA_AGENT_MODE_LIMITS.name) &&
    (value.kind === undefined || isOneOf(WA_AGENT_MODE_PIPELINE_KINDS, value.kind)) &&
    (value.agentId === undefined || isNullable(value.agentId, isIdentifier)) &&
    (value.connectionId === undefined || isNullable(value.connectionId, isIdentifier)) &&
    (value.stages === undefined || isList(value.stages, WA_AGENT_MODE_LIMITS.stages, isStageInput))
  );
}

export function isWaAgentModeCreateStageInput(value: unknown): value is WaAgentModeCreateStageInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["pipelineId", "name", "position", "color"]) &&
    isIdentifier(value.pipelineId) &&
    isLabel(value.name, WA_AGENT_MODE_LIMITS.name) &&
    (value.position === undefined || integerInRange(value.position, 0, WA_AGENT_MODE_LIMITS.stages)) &&
    (value.color === undefined || isLabel(value.color, WA_AGENT_MODE_LIMITS.color))
  );
}

export function isWaAgentModeMessagesInput(value: unknown): value is WaAgentModeMessagesInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, [...SCOPED_KEYS, "limit"]) &&
    isScoped(value) &&
    (value.limit === undefined || integerInRange(value.limit, 1, WA_AGENT_MODE_LIMITS.messages))
  );
}

export function isWaAgentModeRenameStageInput(value: unknown): value is WaAgentModeRenameStageInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["stageId", "name", "color"]) &&
    isIdentifier(value.stageId) &&
    isLabel(value.name, WA_AGENT_MODE_LIMITS.name) &&
    (value.color === undefined || isLabel(value.color, WA_AGENT_MODE_LIMITS.color))
  );
}

export function isWaAgentModeReorderStagesInput(value: unknown): value is WaAgentModeReorderStagesInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["pipelineId", "orderedStageIds"]) &&
    isIdentifier(value.pipelineId) &&
    isIdList(value.orderedStageIds, WA_AGENT_MODE_LIMITS.stages)
  );
}

export function isWaAgentModeMoveContactToStageInput(value: unknown): value is WaAgentModeMoveContactToStageInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, [...SCOPED_KEYS, "stageId", "position"]) &&
    isScoped(value) &&
    isIdentifier(value.stageId) &&
    (value.position === undefined || integerInRange(value.position, 0, 100_000))
  );
}

export function isWaAgentModeCreateCampaignInput(value: unknown): value is WaAgentModeCreateCampaignInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["connectionId", "agentId", "name", "objective", "pipelineId", "contactIds"]) &&
    isIdentifier(value.connectionId) &&
    isIdentifier(value.agentId) &&
    isLabel(value.name, WA_AGENT_MODE_LIMITS.name) &&
    isBoundedString(value.objective, WA_AGENT_MODE_LIMITS.objective) &&
    value.objective.trim().length > 0 &&
    (value.pipelineId === undefined || isNullable(value.pipelineId, isIdentifier)) &&
    isIdList(value.contactIds, WA_AGENT_MODE_LIMITS.campaignContacts)
  );
}

export function isWaAgentModeSetCampaignStatusInput(value: unknown): value is WaAgentModeSetCampaignStatusInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["campaignId", "status", "approvedBy"]) &&
    isIdentifier(value.campaignId) &&
    isOneOf(WA_AGENT_MODE_CAMPAIGN_STATUSES, value.status) &&
    (value.approvedBy === undefined || isLabel(value.approvedBy, WA_AGENT_MODE_LIMITS.name))
  );
}

export function isWaAgentModeCampaignStatsInput(value: unknown): value is WaAgentModeCampaignStatsInput {
  return isDynamicRecord(value) && hasOnly(value, ["campaignId"]) && isIdentifier(value.campaignId);
}

export function isWaAgentModeImportContactsCsvInput(value: unknown): value is WaAgentModeImportContactsCsvInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, [
      "connectionId",
      "agentId",
      "csv",
      "optInSource",
      "ownerAuthorizationSource",
      "pipelineId",
      "stageId",
    ]) &&
    isIdentifier(value.connectionId) &&
    isIdentifier(value.agentId) &&
    isBoundedString(value.csv, WA_AGENT_MODE_LIMITS.csv) &&
    value.csv.trim().length > 0 &&
    (value.optInSource === undefined || isNullableLabel(value.optInSource, WA_AGENT_MODE_LIMITS.source)) &&
    (value.ownerAuthorizationSource === undefined ||
      isNullableLabel(value.ownerAuthorizationSource, WA_AGENT_MODE_LIMITS.source)) &&
    (value.pipelineId === undefined || isNullable(value.pipelineId, isIdentifier)) &&
    (value.stageId === undefined || isNullable(value.stageId, isIdentifier))
  );
}

export function isWaAgentModeActivityInput(value: unknown): value is WaAgentModeActivityInput {
  return (
    isDynamicRecord(value) &&
    hasOnly(value, ["agentId", "connectionId", "contactId", "limit"]) &&
    (value.agentId === undefined || isIdentifier(value.agentId)) &&
    (value.connectionId === undefined || isIdentifier(value.connectionId)) &&
    (value.contactId === undefined || isIdentifier(value.contactId)) &&
    (value.limit === undefined || integerInRange(value.limit, 1, WA_AGENT_MODE_LIMITS.activity))
  );
}

export function isWaAgentModeOverview(value: unknown): value is WaAgentModeOverview {
  return (
    isDynamicRecord(value) &&
    isCount(value.connections) &&
    isCount(value.contacts) &&
    isCount(value.optedOutContacts) &&
    isCount(value.campaigns) &&
    isCount(value.queuedJobs) &&
    isCount(value.awaitingApprovalJobs) &&
    isCount(value.sentJobs) &&
    isCount(value.failedJobs)
  );
}

export function isWaAgentModeConnectionAgent(value: unknown): value is WaAgentModeConnectionAgent {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.connectionId) &&
    isIdentifier(value.agentId) &&
    isOneOf(WA_AGENT_MODE_MODES, value.mode) &&
    integerInRange(value.typingMinSeconds, 0, 3_600) &&
    integerInRange(value.typingMaxSeconds, 0, 3_600) &&
    integerInRange(value.intervalMinSeconds, 0, 86_400) &&
    integerInRange(value.intervalMaxSeconds, 0, 86_400) &&
    isBoolean(value.aiTiming) &&
    isBoolean(value.allowProactive) &&
    integerInRange(value.maxMessagesPerDay, 0, WA_AGENT_MODE_LIMITS.maxMessagesPerDay) &&
    isOptionalNullable(value.sendWindowStartMinutes, (minutes): minutes is number =>
      integerInRange(minutes, 0, 1_439),
    ) &&
    isOptionalNullable(value.sendWindowEndMinutes, (minutes): minutes is number => integerInRange(minutes, 1, 1_440)) &&
    isOptionalNullable(value.sendWindowDaysMask, (mask): mask is number => integerInRange(mask, 1, 127)) &&
    (value.sendWindowTimeZone === undefined ||
      isNullableLabel(value.sendWindowTimeZone, WA_AGENT_MODE_LIMITS.source)) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

export function isWaAgentModeConnectionAgentList(value: unknown): value is WaAgentModeConnectionAgent[] {
  return isList(value, WA_AGENT_MODE_LIMITS.connectionAgents, isWaAgentModeConnectionAgent);
}

export function isWaAgentModeContact(value: unknown): value is WaAgentModeContact {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.contactId) &&
    isIdentifier(value.connectionId) &&
    isIdentifier(value.agentId) &&
    isBoundedString(value.phone, WA_AGENT_MODE_LIMITS.phone) &&
    value.phone.length > 0 &&
    isNullable(value.jid, isIdentifier) &&
    isNullableLabel(value.name, WA_AGENT_MODE_LIMITS.name) &&
    isNullableLabel(value.company, WA_AGENT_MODE_LIMITS.name) &&
    (value.city === undefined || isNullableLabel(value.city, WA_AGENT_MODE_LIMITS.name)) &&
    (value.segment === undefined || isNullableLabel(value.segment, WA_AGENT_MODE_LIMITS.name)) &&
    isNullableLabel(value.email, WA_AGENT_MODE_LIMITS.text) &&
    isNullable(value.crmCustomerId, isIdentifier) &&
    isNullable(value.pipelineId, isIdentifier) &&
    isNullable(value.stageId, isIdentifier) &&
    integerInRange(value.stagePosition, 0, 100_000) &&
    isNullable(value.modeOverride, (mode): mode is WaAgentModeMode => isOneOf(WA_AGENT_MODE_MODES, mode)) &&
    isBoolean(value.paused) &&
    isOneOf(WA_AGENT_MODE_OPT_IN_STATUSES, value.optInStatus) &&
    isNullableLabel(value.optInSource, WA_AGENT_MODE_LIMITS.source) &&
    (value.ownerAuthorizedAt === undefined || isNullable(value.ownerAuthorizedAt, isTimestamp)) &&
    (value.ownerAuthorizationSource === undefined ||
      isNullableLabel(value.ownerAuthorizationSource, WA_AGENT_MODE_LIMITS.source)) &&
    isNullable(value.optOutAt, isTimestamp) &&
    isBoolean(value.blocked) &&
    isTags(value.tags) &&
    isNullableLabel(value.summary, WA_AGENT_MODE_LIMITS.notes) &&
    isNullable(value.lastMessageAt, isTimestamp) &&
    (value.prospect === undefined || isBoolean(value.prospect)) &&
    isNullable(value.nextActivityAt, isTimestamp) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

export function isWaAgentModeContactList(value: unknown): value is WaAgentModeContact[] {
  return isList(value, WA_AGENT_MODE_LIMITS.contacts, isWaAgentModeContact);
}

export function isWaAgentModeMemory(value: unknown): value is WaAgentModeMemory {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.memoryId) &&
    isIdentifier(value.contactId) &&
    isIdentifier(value.connectionId) &&
    isIdentifier(value.agentId) &&
    isOneOf(WA_AGENT_MODE_MEMORY_KINDS, value.kind) &&
    isBoundedString(value.content, WA_AGENT_MODE_LIMITS.notes) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

export function isWaAgentModeMemoryList(value: unknown): value is WaAgentModeMemory[] {
  return isList(value, WA_AGENT_MODE_LIMITS.memories, isWaAgentModeMemory);
}

export function isWaAgentModeSendJob(value: unknown): value is WaAgentModeSendJob {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.jobId) &&
    isIdentifier(value.contactId) &&
    isIdentifier(value.connectionId) &&
    isIdentifier(value.agentId) &&
    isNullable(value.campaignId, isIdentifier) &&
    isBoundedString(value.body, WA_AGENT_MODE_LIMITS.body) &&
    isOneOf(WA_AGENT_MODE_JOB_STATUSES, value.status) &&
    isTimestamp(value.notBefore) &&
    integerInRange(value.typingSeconds, 0, 3_600) &&
    integerInRange(value.intervalSeconds, 0, 86_400) &&
    isNullableLabel(value.timingReason, WA_AGENT_MODE_LIMITS.reason) &&
    isBoundedString(value.idempotencyKey, 128) &&
    value.idempotencyKey.length > 0 &&
    isCount(value.attempts) &&
    isNullableLabel(value.lastError, WA_AGENT_MODE_LIMITS.detail) &&
    isNullableLabel(value.approvedBy, WA_AGENT_MODE_LIMITS.name) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt) &&
    isNullable(value.sentAt, isTimestamp)
  );
}

export function isWaAgentModeSendJobList(value: unknown): value is WaAgentModeSendJob[] {
  return isList(value, WA_AGENT_MODE_LIMITS.jobs, isWaAgentModeSendJob);
}

export function isWaAgentModePipeline(value: unknown): value is WaAgentModePipeline {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.pipelineId) &&
    isLabel(value.name, WA_AGENT_MODE_LIMITS.name) &&
    isOneOf(WA_AGENT_MODE_PIPELINE_KINDS, value.kind) &&
    isNullable(value.agentId, isIdentifier) &&
    isNullable(value.connectionId, isIdentifier) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

export function isWaAgentModePipelineStage(value: unknown): value is WaAgentModePipelineStage {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.stageId) &&
    isIdentifier(value.pipelineId) &&
    isLabel(value.name, WA_AGENT_MODE_LIMITS.name) &&
    isLabel(value.color, WA_AGENT_MODE_LIMITS.color) &&
    integerInRange(value.position, 0, 100_000) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

export function isWaAgentModePipelineStageList(value: unknown): value is WaAgentModePipelineStage[] {
  return isList(value, WA_AGENT_MODE_LIMITS.stages, isWaAgentModePipelineStage);
}

export function isWaAgentModePipelineWithStages(value: unknown): value is WaAgentModePipelineWithStages {
  return (
    isDynamicRecord(value) && isWaAgentModePipeline(value.pipeline) && isWaAgentModePipelineStageList(value.stages)
  );
}

export function isWaAgentModePipelineWithStagesList(value: unknown): value is WaAgentModePipelineWithStages[] {
  return isList(value, WA_AGENT_MODE_LIMITS.pipelines, isWaAgentModePipelineWithStages);
}

export function isWaAgentModeCampaign(value: unknown): value is WaAgentModeCampaign {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.campaignId) &&
    isIdentifier(value.connectionId) &&
    isIdentifier(value.agentId) &&
    isNullable(value.pipelineId, isIdentifier) &&
    isLabel(value.name, WA_AGENT_MODE_LIMITS.name) &&
    isBoundedString(value.objective, WA_AGENT_MODE_LIMITS.objective) &&
    isOneOf(WA_AGENT_MODE_CAMPAIGN_STATUSES, value.status) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

export function isWaAgentModeCampaignList(value: unknown): value is WaAgentModeCampaign[] {
  return isList(value, WA_AGENT_MODE_LIMITS.campaigns, isWaAgentModeCampaign);
}

function isSkipped(value: unknown): value is { contactId: string; reason: string } {
  return isDynamicRecord(value) && isIdentifier(value.contactId) && isLabel(value.reason, WA_AGENT_MODE_LIMITS.reason);
}

export function isWaAgentModeCreateCampaignResult(value: unknown): value is WaAgentModeCreateCampaignResult {
  return (
    isDynamicRecord(value) &&
    isWaAgentModeCampaign(value.campaign) &&
    isCount(value.added) &&
    isList(value.skipped, WA_AGENT_MODE_LIMITS.campaignContacts, isSkipped)
  );
}

export function isWaAgentModeCampaignStats(value: unknown): value is WaAgentModeCampaignStats {
  return (
    isDynamicRecord(value) &&
    Object.keys(value).length <= 16 &&
    Object.entries(value).every(([key, count]) => key.length <= 48 && isCount(count))
  );
}

function isInvalidImportLine(value: unknown): value is { line: number; reason: string } {
  return (
    isDynamicRecord(value) &&
    integerInRange(value.line, 1, Number.MAX_SAFE_INTEGER) &&
    isLabel(value.reason, WA_AGENT_MODE_LIMITS.reason)
  );
}

export function isWaAgentModeImportContactsCsvResult(value: unknown): value is WaAgentModeImportContactsCsvResult {
  return (
    isDynamicRecord(value) &&
    isWaAgentModeContactList(value.created) &&
    isList(
      value.duplicates,
      WA_AGENT_MODE_LIMITS.contacts,
      (phone): phone is string => isBoundedString(phone, WA_AGENT_MODE_LIMITS.phone) && phone.length > 0,
    ) &&
    isList(value.invalid, WA_AGENT_MODE_LIMITS.contacts, isInvalidImportLine) &&
    (value.warnings === undefined ||
      isList(value.warnings, WA_AGENT_MODE_LIMITS.contacts, (warning): warning is string =>
        isBoundedString(warning, WA_AGENT_MODE_LIMITS.detail),
      ))
  );
}

function isActivityDetail(value: unknown): value is Record<string, unknown> {
  if (!isDynamicRecord(value) || Object.keys(value).length > 32) return false;
  try {
    return JSON.stringify(value).length <= WA_AGENT_MODE_LIMITS.notes;
  } catch {
    return false;
  }
}

export function isWaAgentModeActivity(value: unknown): value is WaAgentModeActivity {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.activityId) &&
    isIdentifier(value.connectionId) &&
    isIdentifier(value.agentId) &&
    isNullable(value.contactId, isIdentifier) &&
    isNullable(value.campaignId, isIdentifier) &&
    isString(value.kind) &&
    /^[a-z][a-z0-9_]{0,63}$/u.test(value.kind) &&
    isActivityDetail(value.detail) &&
    isTimestamp(value.createdAt)
  );
}

export function isWaAgentModeActivityList(value: unknown): value is WaAgentModeActivity[] {
  return isList(value, WA_AGENT_MODE_LIMITS.activity, isWaAgentModeActivity);
}

export function isWaAgentModeContactMessage(value: unknown): value is WaAgentModeContactMessage {
  return (
    isDynamicRecord(value) &&
    isIdentifier(value.messageId) &&
    isOneOf(WA_AGENT_MODE_MESSAGE_DIRECTIONS, value.direction) &&
    isBoundedString(value.text, WA_AGENT_MODE_LIMITS.body) &&
    isTimestamp(value.sentAt) &&
    isNullable(value.status, (status): status is WaAgentModeJobStatus => isOneOf(WA_AGENT_MODE_JOB_STATUSES, status)) &&
    isNullableLabel(value.authorName, WA_AGENT_MODE_LIMITS.name)
  );
}

export function isWaAgentModeContactMessageList(value: unknown): value is WaAgentModeContactMessage[] {
  return isList(value, WA_AGENT_MODE_LIMITS.messages, isWaAgentModeContactMessage);
}
