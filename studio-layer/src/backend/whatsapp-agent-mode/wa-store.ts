import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { WA_AGENT_MODE_LIMITS } from "@openbot/contracts/ipc";
import { type DynamicRecord, isNumber, isString } from "@openbot/contracts/runtime-values";
import { databaseRow, databaseRows } from "../database/database-rows";
import { withTransaction } from "../database/sqlite-transaction";
import { whatsAppNumberForms } from "../messaging/whatsapp/whatsapp-senders";
import {
  WA_INTERVAL_MAX_LIMIT_SECONDS,
  WA_INTERVAL_MIN_LIMIT_SECONDS,
  WA_TYPING_MAX_LIMIT_SECONDS,
  WA_TYPING_MIN_LIMIT_SECONDS,
  type WaActivity,
  WaAgentModeError,
  type WaCampaign,
  type WaCampaignStatus,
  type WaConnectionAgent,
  type WaConnectionAgentInput,
  type WaContact,
  type WaContactInput,
  type WaContactMemory,
  type WaContactMessage,
  type WaDeleteContactItem,
  type WaDeleteContactsResult,
  type WaFollowupWake,
  type WaMemoryKind,
  type WaOperationMode,
  type WaOptInStatus,
  type WaOwnerAuthorization,
  type WaPipeline,
  type WaPipelineStage,
  type WaSendJob,
  type WaSendJobKind,
  waCanApproach,
  waEffectiveMode,
  waOwnerAuthorized,
} from "./wa-types";

export interface WaStoreOptions {
  db: DatabaseSync;
  now?: () => Date;
  random?: () => number;
}

const OPT_OUT_PATTERNS: readonly RegExp[] = [
  /^\s*(stop|sair|descadastrar|unsubscribe|opt[\s-]?out)\s*[.!]*\s*$/i,
  /\b(para|pare|chega)\s+de\s+(me\s+)?(mandar|enviar|chamar|mensagem|mensagens)\b/i,
  /\b(remove|remova|tira|tire|retira|retire|exclui|exclua|apaga|apague)\s+(o\s+)?(meu\s+)?(n[uú]mero|contato|cadastro)\b/i,
  /\bme\s+(remove|remova|tira|tire|retira|retire|exclui|exclua)\b(\s+(da|de|dessa|desta)\s+(lista|base|cadastro))?/i,
  /\bn[aã]o\s+me\s+(chama|chame|manda|mande|envia|envie|procura|procure)\s+mais\b/i,
  /\bn[aã]o\s+quero\s+(mais\s+)?(receber|mensagem|mensagens|contato|ser\s+contatad[oa])\b/i,
  /\b(quero|pode|favor|por\s+favor|please)\s+(parar\s+de\s+receber|sair\s+da\s+lista|me\s+remover|me\s+descadastrar)\b/i,
  /\b(descadastra|descadastre|cancela|cancele)\s+(meu\s+)?(n[uú]mero|cadastro)\b/i,
  /\bstop\s+(messaging|texting|sending)\b/i,
  /\bn[aã]o\s+(me\s+)?(mande|envie|chame)(\s+mais)?\b/i,
];

const OPT_OUT_FALSE_POSITIVE =
  /\b(cancelar|cancela|cancele)\s+(o\s+|meu\s+|a\s+|minha\s+)?(pedido|compra|assinatura|reserva|plano|contrato)\b|\bn[aã]o\s+quero\s+(mais\s+)?(esse|essa|este|esta|aquele|aquela|o\s+de|a\s+de|o\s+plano|a\s+assinatura)\b/i;

/** Real Brazilian area codes (DDD). 20, 23, 25, 26, 29, 30, … do not exist. */
const BRAZIL_AREA_CODES: ReadonlySet<string> = new Set([
  "11",
  "12",
  "13",
  "14",
  "15",
  "16",
  "17",
  "18",
  "19",
  "21",
  "22",
  "24",
  "27",
  "28",
  "31",
  "32",
  "33",
  "34",
  "35",
  "37",
  "38",
  "41",
  "42",
  "43",
  "44",
  "45",
  "46",
  "47",
  "48",
  "49",
  "51",
  "53",
  "54",
  "55",
  "61",
  "62",
  "63",
  "64",
  "65",
  "66",
  "67",
  "68",
  "69",
  "71",
  "73",
  "74",
  "75",
  "77",
  "79",
  "81",
  "82",
  "83",
  "84",
  "85",
  "86",
  "87",
  "88",
  "89",
  "91",
  "92",
  "93",
  "94",
  "95",
  "96",
  "97",
  "98",
  "99",
]);

function isBrazilAreaCode(area: string): boolean {
  return BRAZIL_AREA_CODES.has(area);
}

/** Truncates to the contract limit, marking the cut with an ellipsis. */
export function truncateWaText(value: string, maximum: number): string {
  return value.length <= maximum ? value : `${value.slice(0, Math.max(0, maximum - 1))}…`;
}

function cleanLabel(value: string | null | undefined, maximum: number): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed ? truncateWaText(trimmed, maximum) : null;
}

function cleanTags(tags: readonly string[] | undefined): string[] {
  if (!tags) return [];
  const cleaned: string[] = [];
  for (const tag of tags) {
    const value = cleanLabel(tag, WA_AGENT_MODE_LIMITS.tag);
    if (value && !cleaned.includes(value)) cleaned.push(value);
    if (cleaned.length >= WA_AGENT_MODE_LIMITS.tags) break;
  }
  return cleaned;
}

/** True for a Brazilian landline (DDD + 8 digits starting 2–5): likely no WhatsApp. */
export function isBrazilLandline(phone: string): boolean {
  return /^55\d{2}[2-5]\d{7}$/.test(phone);
}

function isBrazilLocalNumber(local: string): boolean {
  if (local.length === 9) return local.startsWith("9");
  if (local.length === 8) return /^[2-9]/.test(local);
  return false;
}

export function normalizePhone(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (/^0[1-9]\d{9,10}$/.test(digits) && isBrazilAreaCode(digits.slice(1, 3)) && isBrazilLocalNumber(digits.slice(3))) {
    digits = `55${digits.slice(1)}`;
  } else if ((digits.length === 10 || digits.length === 11) && isBrazilLocalNumber(digits.slice(2))) {
    if (!isBrazilAreaCode(digits.slice(0, 2))) {
      throw new WaAgentModeError(
        "invalid_phone",
        `DDD inválido no número "${value}": esse DDD não existe no Brasil. Confira o DDD e o número, por exemplo +55 11 99999-0030.`,
      );
    }
    digits = `55${digits}`;
  }
  if (digits.length < 10 || digits.length > 15) {
    throw new WaAgentModeError(
      "invalid_phone",
      `Número de telefone inválido: "${value}". Use DDD + número, por exemplo +55 11 99999-0030, ou o formato internacional completo com código do país.`,
    );
  }
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    const area = digits.slice(2, 4);
    const local = digits.slice(4);
    if (!isBrazilAreaCode(area) || !isBrazilLocalNumber(local)) {
      throw new WaAgentModeError(
        "invalid_phone",
        `Número de telefone inválido: "${value}". Confira o DDD e o número, por exemplo +55 11 99999-0030 (celular com nono dígito) ou +55 11 3456-7890 (fixo).`,
      );
    }
  }
  const forms = whatsAppNumberForms(digits);
  return forms.reduce((longest, form) => (form.length > longest.length ? form : longest), digits);
}

export function isOptOutText(text: string): boolean {
  const trimmed = text.trim();
  if (OPT_OUT_FALSE_POSITIVE.test(trimmed)) return false;
  return OPT_OUT_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function nextSendWindowStart(owner: WaConnectionAgent, fromMs: number): number {
  const start = owner.sendWindowStartMinutes;
  const end = owner.sendWindowEndMinutes;
  if (start === null || end === null || start === end) return fromMs;
  const timeZone = owner.sendWindowTimeZone ?? "America/Sao_Paulo";
  const mask = owner.sendWindowDaysMask ?? 127;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const local = (ms: number): { day: number; minutes: number } => {
    const fields = Object.fromEntries(parts.formatToParts(new Date(ms)).map((part) => [part.type, part.value]));
    return {
      day: weekdays[fields.weekday ?? "Sun"] ?? 0,
      minutes: Number(fields.hour ?? 0) * 60 + Number(fields.minute ?? 0),
    };
  };
  const inside = (ms: number): boolean => {
    const { day, minutes } = local(ms);
    if (start < end) return (mask & (1 << day)) !== 0 && minutes >= start && minutes < end;
    if (minutes >= start) return (mask & (1 << day)) !== 0;
    if (minutes < end) return (mask & (1 << ((day + 6) % 7))) !== 0;
    return false;
  };
  if (inside(fromMs)) return fromMs;
  let candidate = Math.ceil(fromMs / 60_000) * 60_000;
  for (let step = 0; step < 8 * 24 * 60; step += 1) {
    if (inside(candidate)) return candidate;
    candidate += 60_000;
  }
  return fromMs;
}

function timeZoneOffsetMs(timeZone: string, atMs: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(atMs));
  const field = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    field("year"),
    field("month") - 1,
    field("day"),
    field("hour"),
    field("minute"),
    field("second"),
  );
  return asUtc - Math.floor(atMs / 1000) * 1000;
}

function localMidnightMs(timeZone: string, year: number, month: number, day: number): number {
  const guess = Date.UTC(year, month - 1, day);
  let midnight = guess - timeZoneOffsetMs(timeZone, guess);
  midnight = guess - timeZoneOffsetMs(timeZone, midnight);
  return midnight;
}

/**
 * Start (and next start) of the daily-cap day for a connection: the send
 * window time zone when configured, else the system local zone. The cap
 * used to reset at UTC midnight, which cut the Brazilian evening in half.
 */
export function waDayBounds(
  owner: Pick<WaConnectionAgent, "sendWindowTimeZone"> | null,
  nowMs: number,
): { startMs: number; nextStartMs: number; timeZone: string } {
  const timeZone = owner?.sendWindowTimeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(nowMs));
    const field = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
    const startMs = localMidnightMs(timeZone, field("year"), field("month"), field("day"));
    const next = new Date(Date.UTC(field("year"), field("month") - 1, field("day") + 1));
    const nextStartMs = localMidnightMs(timeZone, next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
    return { startMs, nextStartMs, timeZone };
  } catch {
    const start = new Date(nowMs);
    start.setUTCHours(0, 0, 0, 0);
    return { startMs: start.getTime(), nextStartMs: start.getTime() + 86_400_000, timeZone: "UTC" };
  }
}

/** Detects the delimiter from the header line: comma, semicolon (Excel BR) or tab. */
export function detectCsvDelimiter(csv: string): string {
  const header = csv.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? "";
  let quoted = false;
  const counts = new Map<string, number>([
    [",", 0],
    [";", 0],
    ["\t", 0],
  ]);
  for (const char of header) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && counts.has(char)) counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  let best = ",";
  for (const [delimiter, count] of counts) if (count > (counts.get(best) ?? 0)) best = delimiter;
  return best;
}

export function parseCsvRows(csv: string, delimiter = detectCsvDelimiter(csv)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const text = csv.replace(/^\uFEFF/, "");
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? "";
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell.trim());
      cell = "";
      if (row.some((value) => value.length > 0)) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell.trim());
  if (row.some((value) => value.length > 0)) rows.push(row);
  return rows;
}

export function renderCampaignText(template: string, contact: WaContact): string {
  const firstName = (contact.name ?? "").trim().split(/\s+/)[0] ?? "";
  return truncateWaText(
    template
      .replaceAll("{nome}", firstName || "tudo bem")
      .replaceAll("{empresa}", contact.company ?? "sua empresa")
      .replaceAll("{cidade}", contact.city ?? "sua cidade"),
    WA_AGENT_MODE_LIMITS.body,
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export interface WaTimingChoice {
  typingSeconds: number;
  intervalSeconds: number;
  reason: string;
}

export function chooseTiming(
  settings: Pick<
    WaConnectionAgent,
    "typingMinSeconds" | "typingMaxSeconds" | "intervalMinSeconds" | "intervalMaxSeconds" | "aiTiming"
  >,
  suggestion: { typingSeconds?: number; intervalSeconds?: number; reason?: string } | undefined,
  random: () => number,
): WaTimingChoice {
  const typingMin = clamp(settings.typingMinSeconds, WA_TYPING_MIN_LIMIT_SECONDS, WA_TYPING_MAX_LIMIT_SECONDS);
  const typingMax = clamp(settings.typingMaxSeconds, typingMin, WA_TYPING_MAX_LIMIT_SECONDS);
  const intervalMin = clamp(settings.intervalMinSeconds, WA_INTERVAL_MIN_LIMIT_SECONDS, WA_INTERVAL_MAX_LIMIT_SECONDS);
  const intervalMax = clamp(settings.intervalMaxSeconds, intervalMin, WA_INTERVAL_MAX_LIMIT_SECONDS);
  if (
    settings.aiTiming &&
    suggestion &&
    (suggestion.typingSeconds !== undefined || suggestion.intervalSeconds !== undefined)
  ) {
    return {
      typingSeconds: clamp(suggestion.typingSeconds ?? typingMin, typingMin, typingMax),
      intervalSeconds: clamp(suggestion.intervalSeconds ?? intervalMin, intervalMin, intervalMax),
      reason: suggestion.reason?.slice(0, 500) || "ai_timing",
    };
  }
  if (settings.aiTiming) {
    return {
      typingSeconds: typingMin + Math.floor(random() * (typingMax - typingMin + 1)),
      intervalSeconds: intervalMin + Math.floor(random() * (intervalMax - intervalMin + 1)),
      reason: "ai_timing_random_within_limits",
    };
  }
  return { typingSeconds: typingMin, intervalSeconds: intervalMin, reason: "fixed_settings" };
}

function text(row: DynamicRecord, key: string): string {
  const value = row[key];
  if (!isString(value)) throw new Error(`Invalid SQLite column ${key}.`);
  return value;
}

function nullableText(row: DynamicRecord, key: string): string | null {
  const value = row[key];
  return isString(value) ? value : null;
}

function num(row: DynamicRecord, key: string): number {
  const value = row[key];
  if (!isNumber(value)) throw new Error(`Invalid SQLite column ${key}.`);
  return value;
}

function decodeConnectionAgent(row: DynamicRecord): WaConnectionAgent {
  return {
    connectionId: text(row, "connection_id"),
    agentId: text(row, "agent_id"),
    mode: text(row, "mode") as WaOperationMode,
    typingMinSeconds: num(row, "typing_min_seconds"),
    typingMaxSeconds: num(row, "typing_max_seconds"),
    intervalMinSeconds: num(row, "interval_min_seconds"),
    intervalMaxSeconds: num(row, "interval_max_seconds"),
    aiTiming: num(row, "ai_timing") === 1,
    allowProactive: num(row, "allow_proactive") === 1,
    maxMessagesPerDay: num(row, "max_messages_per_day"),
    sendWindowStartMinutes: isNumber(row.send_window_start_minutes) ? row.send_window_start_minutes : null,
    sendWindowEndMinutes: isNumber(row.send_window_end_minutes) ? row.send_window_end_minutes : null,
    sendWindowDaysMask: isNumber(row.send_window_days_mask) ? row.send_window_days_mask : null,
    sendWindowTimeZone: nullableText(row, "send_window_time_zone"),
    createdAt: text(row, "created_at"),
    updatedAt: text(row, "updated_at"),
  };
}

function decodeContact(row: DynamicRecord): WaContact {
  let tags: string[] = [];
  try {
    const parsed: unknown = JSON.parse(text(row, "tags_json"));
    if (Array.isArray(parsed)) tags = cleanTags(parsed.filter(isString));
  } catch {
    tags = [];
  }
  return {
    contactId: text(row, "contact_id"),
    connectionId: text(row, "connection_id"),
    agentId: text(row, "agent_id"),
    phone: text(row, "phone"),
    jid: nullableText(row, "jid"),
    name: cleanLabel(nullableText(row, "name"), WA_AGENT_MODE_LIMITS.name),
    company: cleanLabel(nullableText(row, "company"), WA_AGENT_MODE_LIMITS.name),
    city: cleanLabel(nullableText(row, "city"), WA_AGENT_MODE_LIMITS.name),
    segment: cleanLabel(nullableText(row, "segment"), WA_AGENT_MODE_LIMITS.name),
    email: cleanLabel(nullableText(row, "email"), WA_AGENT_MODE_LIMITS.text),
    crmCustomerId: nullableText(row, "crm_customer_id"),
    pipelineId: nullableText(row, "pipeline_id"),
    stageId: nullableText(row, "stage_id"),
    stagePosition: num(row, "stage_position"),
    modeOverride: nullableText(row, "mode_override") as WaOperationMode | null,
    paused: num(row, "paused") === 1,
    optInStatus: text(row, "opt_in_status") as WaOptInStatus,
    optInSource: cleanLabel(nullableText(row, "opt_in_source"), WA_AGENT_MODE_LIMITS.source),
    ownerAuthorizedAt: nullableText(row, "owner_authorized_at"),
    ownerAuthorizationSource: cleanLabel(nullableText(row, "owner_authorization_source"), WA_AGENT_MODE_LIMITS.source),
    optOutAt: nullableText(row, "opt_out_at"),
    blocked: num(row, "blocked") === 1,
    tags,
    summary:
      nullableText(row, "summary") === null
        ? null
        : truncateWaText(nullableText(row, "summary") ?? "", WA_AGENT_MODE_LIMITS.notes),
    lastMessageAt: nullableText(row, "last_message_at"),
    prospect: isNumber(row.prospect) && row.prospect === 1,
    nextActivityAt: nullableText(row, "next_activity_at"),
    nextActivityText:
      nullableText(row, "next_activity_text") === null
        ? null
        : truncateWaText(nullableText(row, "next_activity_text") ?? "", WA_AGENT_MODE_LIMITS.body),
    createdAt: text(row, "created_at"),
    updatedAt: text(row, "updated_at"),
  };
}

function decodeMemory(row: DynamicRecord): WaContactMemory {
  return {
    memoryId: text(row, "memory_id"),
    contactId: text(row, "contact_id"),
    connectionId: text(row, "connection_id"),
    agentId: text(row, "agent_id"),
    kind: text(row, "kind") as WaMemoryKind,
    content: truncateWaText(text(row, "content"), WA_AGENT_MODE_LIMITS.notes),
    createdAt: text(row, "created_at"),
    updatedAt: text(row, "updated_at"),
  };
}

function decodeJob(row: DynamicRecord): WaSendJob {
  return {
    jobId: text(row, "job_id"),
    contactId: text(row, "contact_id"),
    connectionId: text(row, "connection_id"),
    agentId: text(row, "agent_id"),
    campaignId: nullableText(row, "campaign_id"),
    kind: (nullableText(row, "kind") ?? "reply") as WaSendJobKind,
    body: truncateWaText(text(row, "body"), WA_AGENT_MODE_LIMITS.body),
    status: text(row, "status") as WaSendJob["status"],
    notBefore: text(row, "not_before"),
    typingSeconds: num(row, "typing_seconds"),
    intervalSeconds: num(row, "interval_seconds"),
    timingReason: cleanLabel(nullableText(row, "timing_reason"), WA_AGENT_MODE_LIMITS.reason),
    idempotencyKey: truncateWaText(text(row, "idempotency_key"), 128),
    attempts: num(row, "attempts"),
    lastError:
      nullableText(row, "last_error") === null
        ? null
        : truncateWaText(nullableText(row, "last_error") ?? "", WA_AGENT_MODE_LIMITS.detail),
    approvedBy: cleanLabel(nullableText(row, "approved_by"), WA_AGENT_MODE_LIMITS.name),
    createdAt: text(row, "created_at"),
    updatedAt: text(row, "updated_at"),
    sentAt: nullableText(row, "sent_at"),
  };
}

function decodePipeline(row: DynamicRecord): WaPipeline {
  return {
    pipelineId: text(row, "pipeline_id"),
    name: truncateWaText(text(row, "name"), WA_AGENT_MODE_LIMITS.name),
    kind: text(row, "kind") as WaPipeline["kind"],
    agentId: nullableText(row, "agent_id"),
    connectionId: nullableText(row, "connection_id"),
    createdAt: text(row, "created_at"),
    updatedAt: text(row, "updated_at"),
  };
}

function decodeStage(row: DynamicRecord): WaPipelineStage {
  return {
    stageId: text(row, "stage_id"),
    pipelineId: text(row, "pipeline_id"),
    name: truncateWaText(text(row, "name"), WA_AGENT_MODE_LIMITS.name),
    color: truncateWaText(text(row, "color"), WA_AGENT_MODE_LIMITS.color),
    position: num(row, "position"),
    createdAt: text(row, "created_at"),
    updatedAt: text(row, "updated_at"),
  };
}

function decodeCampaign(row: DynamicRecord): WaCampaign {
  return {
    campaignId: text(row, "campaign_id"),
    connectionId: text(row, "connection_id"),
    agentId: text(row, "agent_id"),
    pipelineId: nullableText(row, "pipeline_id"),
    name: truncateWaText(text(row, "name"), WA_AGENT_MODE_LIMITS.name),
    objective: truncateWaText(text(row, "objective"), WA_AGENT_MODE_LIMITS.objective),
    status: text(row, "status") as WaCampaignStatus,
    createdAt: text(row, "created_at"),
    updatedAt: text(row, "updated_at"),
  };
}

/** Campaign skip reasons that can clear on their own and are retried by the tick. */
const TRANSIENT_CAMPAIGN_SKIP_REASONS = ["daily_limit", "cross_connection_pending"] as const;

export class WaAgentModeStore {
  readonly #db: DatabaseSync;
  readonly #now: () => Date;
  readonly #random: () => number;

  constructor(options: WaStoreOptions) {
    this.#db = options.db;
    this.#now = options.now ?? (() => new Date());
    this.#random = options.random ?? Math.random;
  }

  get db(): DatabaseSync {
    return this.#db;
  }

  #timestamp(): string {
    return this.#now().toISOString();
  }

  #activity(input: {
    connectionId: string;
    agentId: string;
    contactId?: string | null;
    campaignId?: string | null;
    kind: string;
    detail?: Record<string, string | number | boolean | null>;
  }): void {
    this.#db
      .prepare(
        `INSERT INTO wa_activity (activity_id, connection_id, agent_id, contact_id, campaign_id, kind, detail_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        input.connectionId,
        input.agentId,
        input.contactId ?? null,
        input.campaignId ?? null,
        truncateWaText(input.kind, WA_AGENT_MODE_LIMITS.name),
        JSON.stringify(
          Object.fromEntries(
            Object.entries(input.detail ?? {}).map(([key, value]) => [
              key,
              typeof value === "string" ? truncateWaText(value, WA_AGENT_MODE_LIMITS.detail) : value,
            ]),
          ),
        ),
        this.#timestamp(),
      );
  }

  #releaseAwaitingApproval(connectionId: string, contactId?: string): number {
    const owner = this.connectionAgent(connectionId);
    if (!owner || owner.mode !== "automatic") return 0;
    const rows = databaseRows(
      this.#db
        .prepare(
          `SELECT j.* FROM wa_send_jobs j JOIN wa_contacts c ON c.contact_id = j.contact_id
           WHERE j.connection_id = ? AND j.status = 'awaiting_approval'
             ${contactId ? "AND j.contact_id = ?" : ""}
             AND c.paused = 0 AND c.blocked = 0
             AND c.opt_in_status NOT IN ('opted_out', 'denied')
             AND (c.mode_override IS NULL OR c.mode_override = 'automatic')
           ORDER BY j.created_at ASC`,
        )
        .all(...(contactId ? [connectionId, contactId] : [connectionId])),
    );
    const nowMs = this.#now().getTime();
    for (const row of rows) {
      const job = decodeJob(row);
      const notBefore = new Date(
        Math.max(nowMs + job.typingSeconds * 1000, Date.parse(job.notBefore) || 0),
      ).toISOString();
      this.#db
        .prepare(
          "UPDATE wa_send_jobs SET status = 'queued', not_before = ?, updated_at = ? WHERE job_id = ? AND status = 'awaiting_approval'",
        )
        .run(notBefore, this.#timestamp(), job.jobId);
      this.#activity({
        connectionId: job.connectionId,
        agentId: job.agentId,
        contactId: job.contactId,
        campaignId: job.campaignId,
        kind: "send_queued",
        detail: { jobId: job.jobId, jobKind: job.kind, reason: "mode_changed_to_automatic" },
      });
    }
    return rows.length;
  }

  upsertConnectionAgent(input: WaConnectionAgentInput): WaConnectionAgent {
    // Omitted rhythm fields keep the saved values: swapping the responsible
    // agent must not reset the typing/interval the user configured.
    const current = this.connectionAgent(input.connectionId);
    const typingMin = input.typingMinSeconds ?? current?.typingMinSeconds ?? WA_TYPING_MIN_LIMIT_SECONDS;
    const typingMax = input.typingMaxSeconds ?? current?.typingMaxSeconds ?? WA_TYPING_MAX_LIMIT_SECONDS;
    const intervalMin = input.intervalMinSeconds ?? current?.intervalMinSeconds ?? WA_INTERVAL_MIN_LIMIT_SECONDS;
    const intervalMax = input.intervalMaxSeconds ?? current?.intervalMaxSeconds ?? WA_INTERVAL_MAX_LIMIT_SECONDS;
    if (typingMin < WA_TYPING_MIN_LIMIT_SECONDS || typingMax > WA_TYPING_MAX_LIMIT_SECONDS || typingMin > typingMax) {
      throw new WaAgentModeError("invalid_typing_range", "O tempo de digitação deve ficar entre 25 e 40 segundos.");
    }
    if (
      intervalMin < WA_INTERVAL_MIN_LIMIT_SECONDS ||
      intervalMax > WA_INTERVAL_MAX_LIMIT_SECONDS ||
      intervalMin > intervalMax
    ) {
      throw new WaAgentModeError(
        "invalid_interval_range",
        "O intervalo entre mensagens deve ficar entre 2 e 10 minutos.",
      );
    }
    const windowStart = input.sendWindowStartMinutes;
    const windowEnd = input.sendWindowEndMinutes;
    if (
      (windowStart !== undefined && windowStart !== null && (windowStart < 0 || windowStart > 1439)) ||
      (windowEnd !== undefined && windowEnd !== null && (windowEnd < 1 || windowEnd > 1440)) ||
      (input.sendWindowDaysMask !== undefined &&
        input.sendWindowDaysMask !== null &&
        (input.sendWindowDaysMask < 1 || input.sendWindowDaysMask > 127))
    ) {
      throw new WaAgentModeError(
        "invalid_send_window",
        "Janela de horário inválida: início entre 0 e 1439 minutos, fim entre 1 e 1440 minutos e máscara de dias entre 1 e 127 (bit 0 = domingo).",
      );
    }
    if (input.sendWindowTimeZone) {
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: input.sendWindowTimeZone });
      } catch {
        throw new WaAgentModeError(
          "invalid_send_window",
          `Fuso horário inválido: "${input.sendWindowTimeZone}". Use um fuso IANA, por exemplo America/Sao_Paulo.`,
        );
      }
    }
    const now = this.#timestamp();
    return withTransaction(this.#db, () => {
      const existing = this.connectionAgent(input.connectionId);
      this.#db
        .prepare(
          `INSERT INTO wa_connection_agents
             (connection_id, agent_id, mode, typing_min_seconds, typing_max_seconds, interval_min_seconds,
              interval_max_seconds, ai_timing, allow_proactive, max_messages_per_day, send_window_start_minutes,
              send_window_end_minutes, send_window_days_mask, send_window_time_zone, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(connection_id) DO UPDATE SET
             agent_id = excluded.agent_id, mode = excluded.mode,
             typing_min_seconds = excluded.typing_min_seconds, typing_max_seconds = excluded.typing_max_seconds,
             interval_min_seconds = excluded.interval_min_seconds, interval_max_seconds = excluded.interval_max_seconds,
             ai_timing = excluded.ai_timing, allow_proactive = excluded.allow_proactive,
             max_messages_per_day = excluded.max_messages_per_day,
             send_window_start_minutes = excluded.send_window_start_minutes,
             send_window_end_minutes = excluded.send_window_end_minutes,
             send_window_days_mask = excluded.send_window_days_mask,
             send_window_time_zone = excluded.send_window_time_zone,
             updated_at = excluded.updated_at`,
        )
        .run(
          input.connectionId,
          input.agentId,
          input.mode ?? existing?.mode ?? "automatic",
          typingMin,
          typingMax,
          intervalMin,
          intervalMax,
          (input.aiTiming ?? existing?.aiTiming ?? true) ? 1 : 0,
          (input.allowProactive ?? existing?.allowProactive ?? ((input.mode ?? existing?.mode ?? "automatic") === "automatic")) ? 1 : 0,
          input.maxMessagesPerDay ?? existing?.maxMessagesPerDay ?? 200,
          input.sendWindowStartMinutes !== undefined
            ? input.sendWindowStartMinutes
            : (existing?.sendWindowStartMinutes ?? null),
          input.sendWindowEndMinutes !== undefined
            ? input.sendWindowEndMinutes
            : (existing?.sendWindowEndMinutes ?? null),
          input.sendWindowDaysMask !== undefined ? input.sendWindowDaysMask : (existing?.sendWindowDaysMask ?? null),
          input.sendWindowTimeZone !== undefined ? input.sendWindowTimeZone : (existing?.sendWindowTimeZone ?? null),
          existing?.createdAt ?? now,
          now,
        );
      if (!existing || existing.agentId !== input.agentId) {
        for (const table of [
          "wa_contacts",
          "wa_contact_memories",
          "wa_send_jobs",
          "wa_campaigns",
          "wa_consent_events",
          "wa_activity",
          "wa_pipelines",
        ])
          this.#db
            .prepare(`UPDATE ${table} SET agent_id = ? WHERE connection_id = ? AND agent_id != ?`)
            .run(input.agentId, input.connectionId, input.agentId);
        this.#activity({
          connectionId: input.connectionId,
          agentId: input.agentId,
          kind: "connection_agent_changed",
          detail: { fromAgentId: existing?.agentId ?? null, toAgentId: input.agentId },
        });
      }
      const saved = this.connectionAgent(input.connectionId);
      if (!saved) throw new Error("Connection agent was not saved.");
      if (saved.mode === "automatic") this.#releaseAwaitingApproval(input.connectionId);
      return saved;
    });
  }

  connectionAgent(connectionId: string): WaConnectionAgent | null {
    const row = databaseRow(
      this.#db.prepare("SELECT * FROM wa_connection_agents WHERE connection_id = ?").get(connectionId),
    );
    return row ? decodeConnectionAgent(row) : null;
  }

  listConnectionAgents(agentId?: string): WaConnectionAgent[] {
    const rows = agentId
      ? databaseRows(
          this.#db
            .prepare("SELECT * FROM wa_connection_agents WHERE agent_id = ? ORDER BY updated_at DESC")
            .all(agentId),
        )
      : databaseRows(this.#db.prepare("SELECT * FROM wa_connection_agents ORDER BY updated_at DESC").all());
    return rows.map(decodeConnectionAgent);
  }

  #requireOwner(connectionId: string, agentId: string): WaConnectionAgent {
    const owner = this.connectionAgent(connectionId);
    if (!owner)
      throw new WaAgentModeError(
        "connection_not_in_agent_mode",
        "Esta conexão não está no modo agente do WhatsApp. Ative o terceiro modo (número controlado pelo agente) e atribua um agente especialista a ela.",
      );
    if (owner.agentId !== agentId) {
      throw new WaAgentModeError(
        "connection_owned_by_other_agent",
        "Você não é o agente responsável por esta conexão do WhatsApp. Só o agente especialista atribuído a ela pode usar estas ferramentas; entregue a lista ou o pedido a ele em vez de enviar direto.",
      );
    }
    return owner;
  }

  #suppressionFor(
    connectionId: string,
    phone: string,
  ): { kind: string; optedOutAt: string | null; source: string | null } | null {
    try {
      const forms = whatsAppNumberForms(phone);
      const row = databaseRow(
        this.#db
          .prepare(
            `SELECT kind, opted_out_at AS optedOutAt, source FROM wa_opt_out_suppressions
             WHERE connection_id = ? AND phone IN (${forms.map(() => "?").join(", ")})
             ORDER BY CASE WHEN phone = ? THEN 0 ELSE 1 END LIMIT 1`,
          )
          .get(connectionId, ...forms, phone),
      );
      if (!row) return null;
      return {
        kind: text(row, "kind"),
        optedOutAt: nullableText(row, "optedOutAt"),
        source: nullableText(row, "source"),
      };
    } catch {
      return null;
    }
  }

  #clearSuppression(connectionId: string, phone: string): void {
    try {
      const forms = whatsAppNumberForms(phone);
      this.#db
        .prepare(
          `DELETE FROM wa_opt_out_suppressions WHERE connection_id = ? AND phone IN (${forms.map(() => "?").join(", ")})`,
        )
        .run(connectionId, ...forms);
    } catch {}
  }

  #initialStage(
    agentId: string,
    connectionId: string,
    pipelineId?: string | null,
  ): { pipelineId: string; stageId: string } | null {
    const pipelines = this.listPipelines();
    const pipeline =
      (pipelineId ? pipelines.find((entry) => entry.pipelineId === pipelineId) : undefined) ??
      pipelines.find((entry) => entry.connectionId === connectionId) ??
      pipelines.find((entry) => entry.agentId === agentId) ??
      pipelines.find((entry) => entry.connectionId === null && entry.agentId === null) ??
      pipelines[0] ??
      this.ensureDefaultPipeline();
    const stage = this.listStages(pipeline.pipelineId)[0];
    return stage ? { pipelineId: pipeline.pipelineId, stageId: stage.stageId } : null;
  }

  #promoteContact(contactId: string): void {
    const contact = this.contact(contactId);
    if (!contact.prospect && contact.stageId !== null) return;
    const initial =
      contact.stageId === null ? this.#initialStage(contact.agentId, contact.connectionId, contact.pipelineId) : null;
    this.#db
      .prepare(
        `UPDATE wa_contacts SET prospect = 0,
           pipeline_id = coalesce(pipeline_id, ?), stage_id = coalesce(stage_id, ?), updated_at = ?
         WHERE contact_id = ?`,
      )
      .run(initial?.pipelineId ?? null, initial?.stageId ?? null, this.#timestamp(), contactId);
  }

  #applyOwnerAuthorization(contact: WaContact, authorization: WaOwnerAuthorization): boolean {
    if (contact.blocked || contact.optInStatus === "opted_out" || contact.optInStatus === "denied") return false;
    const source = truncateWaText(authorization.source, WA_AGENT_MODE_LIMITS.source);
    const now = this.#timestamp();
    this.#db
      .prepare(
        `INSERT INTO wa_consent_events (event_id, contact_id, connection_id, agent_id, kind, source, detail, created_at)
         VALUES (?, ?, ?, ?, 'owner_authorization', ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        contact.contactId,
        contact.connectionId,
        contact.agentId,
        source,
        authorization.detail ? truncateWaText(authorization.detail, WA_AGENT_MODE_LIMITS.detail) : null,
        now,
      );
    this.#db
      .prepare(
        "UPDATE wa_contacts SET owner_authorized_at = ?, owner_authorization_source = ?, updated_at = ? WHERE contact_id = ?",
      )
      .run(now, source, now, contact.contactId);
    this.#activity({
      connectionId: contact.connectionId,
      agentId: contact.agentId,
      contactId: contact.contactId,
      kind: "consent_owner_authorization",
      detail: { source },
    });
    return true;
  }

  upsertContact(input: WaContactInput): WaContact {
    this.#requireOwner(input.connectionId, input.agentId);
    const phone = normalizePhone(input.phone);
    input = {
      ...input,
      name: cleanLabel(input.name, WA_AGENT_MODE_LIMITS.name),
      company: cleanLabel(input.company, WA_AGENT_MODE_LIMITS.name),
      city: cleanLabel(input.city, WA_AGENT_MODE_LIMITS.name),
      segment: cleanLabel(input.segment, WA_AGENT_MODE_LIMITS.name),
      email: cleanLabel(input.email, WA_AGENT_MODE_LIMITS.text),
      optInSource: cleanLabel(input.optInSource, WA_AGENT_MODE_LIMITS.source),
      tags: input.tags === undefined ? undefined : cleanTags(input.tags),
    };
    const source = input.source ?? "ui";
    const prospect = input.prospect ?? (source === "create_tool" || source === "import");
    const now = this.#timestamp();
    return withTransaction(this.#db, () => {
      const forms = whatsAppNumberForms(phone);
      const existingRow = databaseRow(
        this.#db
          .prepare(
            `SELECT * FROM wa_contacts WHERE connection_id = ? AND phone IN (${forms.map(() => "?").join(", ")})
             ORDER BY CASE WHEN phone = ? THEN 0 ELSE 1 END LIMIT 1`,
          )
          .get(input.connectionId, ...forms, phone),
      );
      if (existingRow) {
        const existing = decodeContact(existingRow);
        const changedFields = (
          [
            ["name", input.name, existing.name],
            ["company", input.company, existing.company],
            ["city", input.city, existing.city],
            ["segment", input.segment, existing.segment],
            ["email", input.email, existing.email],
          ] as const
        )
          .filter(([, next, current]) => next !== undefined && next !== null && next !== current)
          .map(([field]) => field);
        const promote = existing.prospect && !prospect;
        const initial =
          promote && existing.stageId === null && !input.stageId
            ? this.#initialStage(input.agentId, input.connectionId, input.pipelineId ?? existing.pipelineId)
            : null;
        this.#db
          .prepare(
            `UPDATE wa_contacts SET phone = ?, jid = ?, name = ?, company = ?, city = ?, segment = ?, email = ?,
               crm_customer_id = ?, pipeline_id = ?, stage_id = ?, tags_json = ?, prospect = ?, updated_at = ?
             WHERE contact_id = ?`,
          )
          .run(
            phone,
            input.jid ?? existing.jid,
            input.name ?? existing.name,
            input.company ?? existing.company,
            input.city ?? existing.city,
            input.segment ?? existing.segment,
            input.email ?? existing.email,
            input.crmCustomerId ?? existing.crmCustomerId,
            input.pipelineId ?? existing.pipelineId ?? initial?.pipelineId ?? null,
            input.stageId ?? existing.stageId ?? initial?.stageId ?? null,
            JSON.stringify(input.tags ?? existing.tags),
            promote ? 0 : existing.prospect ? 1 : 0,
            now,
            existing.contactId,
          );
        if (changedFields.length > 0) {
          this.#activity({
            connectionId: input.connectionId,
            agentId: input.agentId,
            contactId: existing.contactId,
            kind: "contact_updated",
            detail: { fields: changedFields.join(","), source },
          });
        }
        if (input.ownerAuthorization)
          this.#applyOwnerAuthorization(this.contact(existing.contactId), input.ownerAuthorization);
        return this.contact(existing.contactId);
      }
      const suppression = this.#suppressionFor(input.connectionId, phone);
      const suppressedStatus = suppression?.kind === "denied" ? "denied" : suppression ? "opted_out" : null;
      const initial =
        !prospect && !input.stageId ? this.#initialStage(input.agentId, input.connectionId, input.pipelineId) : null;
      const contactId = randomUUID();
      this.#db
        .prepare(
          `INSERT INTO wa_contacts
             (contact_id, connection_id, agent_id, phone, jid, name, company, city, segment, email, crm_customer_id,
              pipeline_id, stage_id, opt_in_status, opt_in_source, opt_out_at, blocked, prospect, tags_json,
              created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          contactId,
          input.connectionId,
          input.agentId,
          phone,
          input.jid ?? null,
          input.name ?? null,
          input.company ?? null,
          input.city ?? null,
          input.segment ?? null,
          input.email ?? null,
          input.crmCustomerId ?? null,
          input.pipelineId ?? initial?.pipelineId ?? null,
          input.stageId ?? initial?.stageId ?? null,
          suppressedStatus ?? input.optInStatus ?? "unknown",
          suppression ? (suppression.source ?? "opt_out_suppression") : (input.optInSource ?? null),
          suppression ? (suppression.optedOutAt ?? now) : null,
          suppression?.kind === "blocked" ? 1 : 0,
          prospect ? 1 : 0,
          JSON.stringify(input.tags ?? []),
          now,
          now,
        );
      this.#activity({
        connectionId: input.connectionId,
        agentId: input.agentId,
        contactId,
        kind: "contact_created",
        detail: { phone, source, prospect, suppressed: suppression !== null },
      });
      if (input.ownerAuthorization) this.#applyOwnerAuthorization(this.contact(contactId), input.ownerAuthorization);
      return this.contact(contactId);
    });
  }

  contact(contactId: string): WaContact {
    const row = databaseRow(this.#db.prepare("SELECT * FROM wa_contacts WHERE contact_id = ?").get(contactId));
    if (!row)
      throw new WaAgentModeError(
        "contact_missing",
        "Contato não encontrado. Liste os contatos com whatsapp_list_contacts ou crie um novo com whatsapp_create_contact (phone + name).",
      );
    return decodeContact(row);
  }

  scopedContact(agentId: string, connectionId: string, contactId: string): WaContact {
    const contact = this.contact(contactId);
    if (contact.agentId !== agentId || contact.connectionId !== connectionId) {
      throw new WaAgentModeError(
        "contact_out_of_scope",
        "Este contato pertence a outra conexão ou a outro agente responsável. Você só acessa os contatos da sua conexão; peça ao especialista responsável.",
      );
    }
    return contact;
  }

  listContacts(filter: {
    agentId?: string;
    connectionId?: string;
    pipelineId?: string;
    stageId?: string;
    query?: string;
    limit?: number;
    includeProspects?: boolean;
  }): WaContact[] {
    const clauses: string[] = filter.includeProspects ? [] : ["prospect = 0"];
    const params: string[] = [];
    if (filter.agentId) {
      clauses.push("agent_id = ?");
      params.push(filter.agentId);
    }
    if (filter.connectionId) {
      clauses.push("connection_id = ?");
      params.push(filter.connectionId);
    }
    if (filter.pipelineId) {
      clauses.push("pipeline_id = ?");
      params.push(filter.pipelineId);
    }
    if (filter.stageId) {
      clauses.push("stage_id = ?");
      params.push(filter.stageId);
    }
    if (filter.query) {
      const like = `%${filter.query}%`;
      let clause = "(name LIKE ? OR company LIKE ? OR city LIKE ? OR segment LIKE ? OR phone LIKE ?";
      params.push(like, like, like, like, like);
      if (filter.query.replace(/\D/g, "").length >= 8) {
        try {
          clause += " OR phone = ?";
          params.push(normalizePhone(filter.query));
        } catch {}
      }
      clauses.push(`${clause})`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = clamp(filter.limit ?? 500, 1, 5000);
    return databaseRows(
      this.#db.prepare(`SELECT * FROM wa_contacts ${where} ORDER BY updated_at DESC LIMIT ${limit}`).all(...params),
    ).map(decodeContact);
  }

  updateContact(
    agentId: string,
    connectionId: string,
    contactId: string,
    patch: Partial<{
      name: string | null;
      company: string | null;
      city: string | null;
      segment: string | null;
      email: string | null;
      summary: string | null;
      tags: string[];
      modeOverride: WaOperationMode | null;
      paused: boolean;
      nextActivityAt: string | null;
      nextActivityText: string | null;
      crmCustomerId: string | null;
    }>,
  ): WaContact {
    const contact = this.scopedContact(agentId, connectionId, contactId);
    patch = {
      ...patch,
      ...(patch.name !== undefined ? { name: cleanLabel(patch.name, WA_AGENT_MODE_LIMITS.name) } : {}),
      ...(patch.company !== undefined ? { company: cleanLabel(patch.company, WA_AGENT_MODE_LIMITS.name) } : {}),
      ...(patch.city !== undefined ? { city: cleanLabel(patch.city, WA_AGENT_MODE_LIMITS.name) } : {}),
      ...(patch.segment !== undefined ? { segment: cleanLabel(patch.segment, WA_AGENT_MODE_LIMITS.name) } : {}),
      ...(patch.email !== undefined ? { email: cleanLabel(patch.email, WA_AGENT_MODE_LIMITS.text) } : {}),
      ...(patch.summary !== undefined && patch.summary !== null
        ? { summary: truncateWaText(patch.summary, WA_AGENT_MODE_LIMITS.notes) }
        : {}),
      ...(patch.tags !== undefined ? { tags: cleanTags(patch.tags) } : {}),
      ...(patch.nextActivityText !== undefined && patch.nextActivityText !== null
        ? { nextActivityText: truncateWaText(patch.nextActivityText, WA_AGENT_MODE_LIMITS.body) }
        : {}),
    };
    const now = this.#timestamp();
    this.#db
      .prepare(
        `UPDATE wa_contacts SET name = ?, company = ?, city = ?, segment = ?, email = ?, summary = ?, tags_json = ?,
           mode_override = ?, paused = ?, next_activity_at = ?, next_activity_text = ?, crm_customer_id = ?,
           updated_at = ? WHERE contact_id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name : contact.name,
        patch.company !== undefined ? patch.company : contact.company,
        patch.city !== undefined ? patch.city : contact.city,
        patch.segment !== undefined ? patch.segment : contact.segment,
        patch.email !== undefined ? patch.email : contact.email,
        patch.summary !== undefined ? patch.summary : contact.summary,
        JSON.stringify(patch.tags ?? contact.tags),
        patch.modeOverride !== undefined ? patch.modeOverride : contact.modeOverride,
        (patch.paused ?? contact.paused) ? 1 : 0,
        patch.nextActivityAt !== undefined ? patch.nextActivityAt : contact.nextActivityAt,
        patch.nextActivityText !== undefined ? patch.nextActivityText : contact.nextActivityText,
        patch.crmCustomerId !== undefined ? patch.crmCustomerId : contact.crmCustomerId,
        now,
        contactId,
      );
    if (patch.modeOverride !== undefined && patch.modeOverride !== "manual" && patch.paused !== true)
      this.#releaseAwaitingApproval(connectionId, contactId);
    if (patch.paused === true || patch.modeOverride === "manual") {
      this.#cancelPendingJobs(contactId, patch.modeOverride === "manual" ? "manual_mode" : "contact_paused");
      this.#db
        .prepare("UPDATE wa_contacts SET next_activity_at = NULL, next_activity_text = NULL WHERE contact_id = ?")
        .run(contactId);
    }
    const changedFields = Object.keys(patch).filter(
      (field) => field !== "nextActivityAt" && field !== "nextActivityText",
    );
    if (changedFields.length > 0) {
      this.#activity({
        connectionId,
        agentId,
        contactId,
        kind: patch.modeOverride === "manual" ? "contact_transferred_to_human" : "contact_updated",
        detail: { fields: changedFields.join(",") },
      });
    }
    return this.contact(contactId);
  }

  deleteContacts(items: WaDeleteContactItem[]): WaDeleteContactsResult {
    if (items.length === 0)
      throw new WaAgentModeError(
        "invalid_delete_contacts",
        "Nenhum contato selecionado para excluir. Selecione ao menos um contato e tente de novo.",
      );
    if (items.length > 1000)
      throw new WaAgentModeError(
        "invalid_delete_contacts",
        "Exclusão recusada: no máximo 1000 contatos por vez. Selecione menos contatos e tente de novo.",
      );
    const seen = new Set<string>();
    const unique = items.filter((item) => {
      const key = `${item.agentId}\u0000${item.connectionId}\u0000${item.contactId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return withTransaction(this.#db, () => {
      const contacts = unique.map((item) => this.scopedContact(item.agentId, item.connectionId, item.contactId));
      const sending = contacts.find((contact) => {
        const row = databaseRow(
          this.#db
            .prepare("SELECT count(*) AS total FROM wa_send_jobs WHERE contact_id = ? AND status = 'sending'")
            .get(contact.contactId),
        );
        return row !== null && num(row, "total") > 0;
      });
      if (sending)
        throw new WaAgentModeError(
          "contact_sending",
          `Não exclui agora: ${sending.name ?? sending.phone} tem uma mensagem sendo enviada neste momento. Espere o envio terminar (enviada ou falhou) e exclua de novo; nenhum contato do lote foi excluído.`,
        );
      const now = this.#timestamp();
      let cancelledJobs = 0;
      let memories = 0;
      let suppressions = 0;
      const campaignIds = new Set<string>();
      for (const contact of contacts) {
        const pending = databaseRow(
          this.#db
            .prepare(
              "SELECT count(*) AS total FROM wa_send_jobs WHERE contact_id = ? AND status IN ('awaiting_approval', 'queued')",
            )
            .get(contact.contactId),
        );
        cancelledJobs += pending ? num(pending, "total") : 0;
        const memoryRows = databaseRow(
          this.#db
            .prepare("SELECT count(*) AS total FROM wa_contact_memories WHERE contact_id = ?")
            .get(contact.contactId),
        );
        memories += memoryRows ? num(memoryRows, "total") : 0;
        for (const row of databaseRows(
          this.#db
            .prepare("SELECT DISTINCT campaign_id AS campaignId FROM wa_campaign_recipients WHERE contact_id = ?")
            .all(contact.contactId),
        ))
          campaignIds.add(text(row, "campaignId"));
        const suppressionKind = contact.blocked
          ? "blocked"
          : contact.optInStatus === "opted_out" || contact.optInStatus === "denied"
            ? contact.optInStatus
            : null;
        if (suppressionKind) {
          this.#db
            .prepare(
              `INSERT INTO wa_opt_out_suppressions (connection_id, phone, kind, opted_out_at, source, created_at)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT(connection_id, phone) DO UPDATE SET
                 kind = excluded.kind, opted_out_at = excluded.opted_out_at,
                 source = excluded.source, created_at = excluded.created_at`,
            )
            .run(
              contact.connectionId,
              contact.phone,
              suppressionKind,
              contact.optOutAt ?? now,
              contact.optInSource ?? "contact_deleted",
              now,
            );
          suppressions += 1;
        }
        this.#activity({
          connectionId: contact.connectionId,
          agentId: contact.agentId,
          contactId: contact.contactId,
          kind: "contact_deleted",
          detail: {
            phone: contact.phone,
            name: contact.name,
            prospect: contact.prospect,
            optInStatus: contact.optInStatus,
            blocked: contact.blocked,
            suppression: suppressionKind !== null,
          },
        });
      }
      for (const contact of contacts) {
        this.#db.prepare("UPDATE wa_activity SET contact_id = NULL WHERE contact_id = ?").run(contact.contactId);
        this.#db.prepare("DELETE FROM wa_campaign_recipients WHERE contact_id = ?").run(contact.contactId);
        this.#db.prepare("DELETE FROM wa_send_jobs WHERE contact_id = ?").run(contact.contactId);
        this.#db.prepare("DELETE FROM wa_consent_events WHERE contact_id = ?").run(contact.contactId);
        this.#db.prepare("DELETE FROM wa_contact_memories WHERE contact_id = ?").run(contact.contactId);
        this.#db.prepare("DELETE FROM wa_contacts WHERE contact_id = ?").run(contact.contactId);
      }
      for (const campaignId of campaignIds) this.#maybeCompleteCampaign(campaignId);
      return {
        deleted: contacts.length,
        contactIds: contacts.map((contact) => contact.contactId),
        cancelledJobs,
        memories,
        suppressions,
      };
    });
  }

  recordConsent(input: {
    agentId: string;
    connectionId: string;
    contactId: string;
    kind: "opt_in" | "opt_out" | "block" | "unblock" | "owner_authorization" | "owner_authorization_revoked";
    source: string;
    detail?: string;
  }): WaContact {
    const consentContact = this.scopedContact(input.agentId, input.connectionId, input.contactId);
    if (input.kind === "owner_authorization" && consentContact.blocked)
      throw new WaAgentModeError(
        "contact_blocked",
        "Este contato está bloqueado: autorização do dono não vence bloqueio. Só o humano desbloqueia na ficha do CRM antes de qualquer abordagem.",
      );
    if (
      input.kind === "owner_authorization" &&
      (consentContact.optInStatus === "opted_out" || consentContact.optInStatus === "denied")
    )
      throw new WaAgentModeError(
        "contact_opted_out",
        "Este contato está em opt-out: autorização do dono não vence opt-out e não foi registrada. Se foi engano, só o humano libera na ficha do CRM (Marcar opt-in).",
      );
    const now = this.#timestamp();
    return withTransaction(this.#db, () => {
      if (input.kind === "opt_in" || input.kind === "unblock")
        this.#clearSuppression(input.connectionId, consentContact.phone);
      this.#db
        .prepare(
          `INSERT INTO wa_consent_events (event_id, contact_id, connection_id, agent_id, kind, source, detail, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          randomUUID(),
          input.contactId,
          input.connectionId,
          input.agentId,
          input.kind,
          truncateWaText(input.source, WA_AGENT_MODE_LIMITS.source),
          input.detail === undefined ? null : truncateWaText(input.detail, WA_AGENT_MODE_LIMITS.detail),
          now,
        );
      if (input.kind === "opt_in") {
        this.#db
          .prepare(
            "UPDATE wa_contacts SET opt_in_status = 'granted', opt_in_source = ?, opt_out_at = NULL, updated_at = ? WHERE contact_id = ?",
          )
          .run(truncateWaText(input.source, WA_AGENT_MODE_LIMITS.source), now, input.contactId);
      } else if (input.kind === "opt_out") {
        this.#db
          .prepare(
            "UPDATE wa_contacts SET opt_in_status = 'opted_out', opt_out_at = ?, owner_authorized_at = NULL, owner_authorization_source = NULL, updated_at = ? WHERE contact_id = ?",
          )
          .run(now, now, input.contactId);
        this.#cancelPendingJobs(input.contactId, "opt_out");
      } else if (input.kind === "owner_authorization") {
        this.#db
          .prepare(
            "UPDATE wa_contacts SET owner_authorized_at = ?, owner_authorization_source = ?, updated_at = ? WHERE contact_id = ?",
          )
          .run(now, truncateWaText(input.source, WA_AGENT_MODE_LIMITS.source), now, input.contactId);
      } else if (input.kind === "owner_authorization_revoked") {
        this.#db
          .prepare(
            "UPDATE wa_contacts SET owner_authorized_at = NULL, owner_authorization_source = NULL, updated_at = ? WHERE contact_id = ?",
          )
          .run(now, input.contactId);
        for (const kind of ["proactive", "followup", "campaign"] as const)
          this.#cancelPendingJobs(input.contactId, "authorization_revoked", kind);
      } else if (input.kind === "block") {
        this.#db
          .prepare(
            "UPDATE wa_contacts SET blocked = 1, owner_authorized_at = NULL, owner_authorization_source = NULL, updated_at = ? WHERE contact_id = ?",
          )
          .run(now, input.contactId);
        this.#cancelPendingJobs(input.contactId, "blocked");
      } else {
        this.#db
          .prepare("UPDATE wa_contacts SET blocked = 0, updated_at = ? WHERE contact_id = ?")
          .run(now, input.contactId);
      }
      this.#activity({
        connectionId: input.connectionId,
        agentId: input.agentId,
        contactId: input.contactId,
        kind: `consent_${input.kind}`,
        detail: { source: input.source },
      });
      return this.contact(input.contactId);
    });
  }

  handleInboundText(input: {
    agentId: string;
    connectionId: string;
    phone: string;
    text: string;
    name?: string | null;
  }): { contact: WaContact; optedOut: boolean } {
    const contact = this.upsertContact({
      connectionId: input.connectionId,
      agentId: input.agentId,
      phone: input.phone,
      name: input.name ?? null,
      source: "inbound",
      prospect: false,
    });
    const now = this.#timestamp();
    const hadFollowup = contact.nextActivityAt !== null;
    this.#db
      .prepare(
        "UPDATE wa_contacts SET last_message_at = ?, next_activity_at = NULL, next_activity_text = NULL, updated_at = ? WHERE contact_id = ?",
      )
      .run(now, now, contact.contactId);
    this.#activity({
      connectionId: input.connectionId,
      agentId: input.agentId,
      contactId: contact.contactId,
      kind: "inbound_message",
      detail: { phone: contact.phone },
    });
    const cancelledFollowups = this.#cancelPendingJobs(contact.contactId, "contact_replied", "followup");
    if (hadFollowup || cancelledFollowups > 0) {
      this.#activity({
        connectionId: input.connectionId,
        agentId: input.agentId,
        contactId: contact.contactId,
        kind: "followup_cancelled",
        detail: { reason: "contact_replied", cancelledJobs: cancelledFollowups },
      });
    }
    if (isOptOutText(input.text)) {
      return {
        contact: this.recordConsent({
          agentId: input.agentId,
          connectionId: input.connectionId,
          contactId: contact.contactId,
          kind: "opt_out",
          source: "inbound_message",
        }),
        optedOut: true,
      };
    }
    return { contact: this.contact(contact.contactId), optedOut: false };
  }

  addMemory(input: {
    agentId: string;
    connectionId: string;
    contactId: string;
    kind: WaMemoryKind;
    content: string;
  }): WaContactMemory {
    this.scopedContact(input.agentId, input.connectionId, input.contactId);
    const now = this.#timestamp();
    const memoryId = randomUUID();
    this.#db
      .prepare(
        `INSERT INTO wa_contact_memories (memory_id, contact_id, connection_id, agent_id, kind, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        memoryId,
        input.contactId,
        input.connectionId,
        input.agentId,
        input.kind,
        truncateWaText(input.content, WA_AGENT_MODE_LIMITS.notes),
        now,
        now,
      );
    this.#activity({
      connectionId: input.connectionId,
      agentId: input.agentId,
      contactId: input.contactId,
      kind: "memory_added",
      detail: { memoryId, memoryKind: input.kind },
    });
    const row = databaseRow(this.#db.prepare("SELECT * FROM wa_contact_memories WHERE memory_id = ?").get(memoryId));
    if (!row) throw new Error("Memory was not saved.");
    return decodeMemory(row);
  }

  listMemories(agentId: string, connectionId: string, contactId: string, limit = 100): WaContactMemory[] {
    this.scopedContact(agentId, connectionId, contactId);
    return databaseRows(
      this.#db
        .prepare(
          `SELECT * FROM wa_contact_memories
           WHERE agent_id = ? AND connection_id = ? AND contact_id = ?
           ORDER BY created_at DESC LIMIT ${clamp(limit, 1, 1000)}`,
        )
        .all(agentId, connectionId, contactId),
    ).map(decodeMemory);
  }

  #cancelPendingJobs(contactId: string, reason: string, kind?: WaSendJobKind): number {
    const jobs = databaseRows(
      this.#db
        .prepare(
          `SELECT * FROM wa_send_jobs WHERE contact_id = ? AND status IN ('awaiting_approval', 'queued')
           ${kind ? "AND kind = ?" : ""}`,
        )
        .all(...(kind ? [contactId, kind] : [contactId])),
    ).map(decodeJob);
    for (const job of jobs) {
      this.#db
        .prepare("UPDATE wa_send_jobs SET status = 'cancelled', last_error = ?, updated_at = ? WHERE job_id = ?")
        .run(reason, this.#timestamp(), job.jobId);
      this.#activity({
        connectionId: job.connectionId,
        agentId: job.agentId,
        contactId,
        campaignId: job.campaignId,
        kind: "send_cancelled",
        detail: { jobId: job.jobId, jobKind: job.kind, reason },
      });
      if (job.campaignId) {
        this.#db
          .prepare(
            "UPDATE wa_campaign_recipients SET status = 'skipped', detail = ?, updated_at = ? WHERE campaign_id = ? AND contact_id = ? AND status = 'queued'",
          )
          .run(reason, this.#timestamp(), job.campaignId, contactId);
      }
    }
    return jobs.length;
  }

  recordActivity(input: {
    connectionId: string;
    agentId: string;
    contactId?: string | null;
    campaignId?: string | null;
    kind: string;
    detail?: Record<string, string | number | boolean | null>;
  }): void {
    this.#activity(input);
  }

  contactByPhone(agentId: string, connectionId: string, phone: string): WaContact | null {
    this.#requireOwner(connectionId, agentId);
    const canonical = normalizePhone(phone);
    const forms = whatsAppNumberForms(canonical);
    const row = databaseRow(
      this.#db
        .prepare(
          `SELECT * FROM wa_contacts WHERE connection_id = ? AND agent_id = ? AND phone IN (${forms.map(() => "?").join(", ")})
           ORDER BY CASE WHEN phone = ? THEN 0 ELSE 1 END LIMIT 1`,
        )
        .get(connectionId, agentId, ...forms, canonical),
    );
    return row ? decodeContact(row) : null;
  }

  crossConnectionState(
    phone: string,
    excludeConnectionId: string,
  ): { pendingJobs: number; activeConversations: number; connectionIds: string[] } {
    const canonical = normalizePhone(phone);
    const forms = whatsAppNumberForms(canonical);
    const placeholders = forms.map(() => "?").join(", ");
    const recent = new Date(this.#now().getTime() - 30 * 24 * 3600_000).toISOString();
    const rows = databaseRows(
      this.#db
        .prepare(
          `SELECT c.connection_id AS connectionId, c.last_message_at AS lastMessageAt,
                  (SELECT count(*) FROM wa_send_jobs j WHERE j.contact_id = c.contact_id
                     AND j.status IN ('awaiting_approval', 'queued', 'sending')) AS pendingJobs
           FROM wa_contacts c
           JOIN wa_connection_agents owner ON owner.connection_id = c.connection_id
           WHERE c.connection_id != ? AND c.phone IN (${placeholders})`,
        )
        .all(excludeConnectionId, ...forms),
    );
    let pendingJobs = 0;
    let activeConversations = 0;
    const connectionIds: string[] = [];
    for (const row of rows) {
      const jobs = num(row, "pendingJobs");
      pendingJobs += jobs;
      const last = nullableText(row, "lastMessageAt");
      if (last !== null && last >= recent) activeConversations += 1;
      if (jobs > 0 || (last !== null && last >= recent)) connectionIds.push(text(row, "connectionId"));
    }
    return { pendingJobs, activeConversations, connectionIds: [...new Set(connectionIds)] };
  }

  effectiveMode(owner: WaConnectionAgent, contact: WaContact): WaOperationMode {
    return waEffectiveMode(owner.mode, contact.modeOverride);
  }

  #dayStartIso(connectionId: string): string {
    const owner = this.connectionAgent(connectionId);
    return new Date(waDayBounds(owner, this.#now().getTime()).startMs).toISOString();
  }

  #dailyQueuedCount(connectionId: string, excludeJobId?: string): number {
    const dayStart = this.#dayStartIso(connectionId);
    const row = databaseRow(
      this.#db
        .prepare(
          `SELECT count(*) AS total FROM wa_send_jobs
           WHERE connection_id = ? AND status IN ('queued', 'sending', 'sent', 'uncertain')
             AND created_at >= ? AND job_id != ?`,
        )
        .get(connectionId, dayStart, excludeJobId ?? ""),
    );
    return row ? num(row, "total") : 0;
  }

  #dailySentCount(connectionId: string): number {
    const dayStart = this.#dayStartIso(connectionId);
    const row = databaseRow(
      this.#db
        .prepare(
          `SELECT count(*) AS total FROM wa_send_jobs
           WHERE connection_id = ? AND (
             (status = 'sent' AND sent_at >= ?)
             OR (status IN ('sending', 'uncertain') AND updated_at >= ?)
           )`,
        )
        .get(connectionId, dayStart, dayStart),
    );
    return row ? num(row, "total") : 0;
  }

  /**
   * Evidence that this contact wrote first (an open conversation): a recorded
   * inbound message, a last_message_at with no outbound send at/after it
   * (legacy inbound), or a past reply job. A contact that only ever received
   * proactive/campaign/follow-up sends has no inbound evidence.
   */
  #hasInboundEvidence(contact: WaContact): boolean {
    const row = databaseRow(
      this.#db
        .prepare(
          `SELECT
             EXISTS (SELECT 1 FROM wa_activity WHERE contact_id = ? AND kind = 'inbound_message') AS inbound,
             EXISTS (SELECT 1 FROM wa_send_jobs WHERE contact_id = ? AND kind = 'reply' AND status = 'sent') AS replied`,
        )
        .get(contact.contactId, contact.contactId),
    );
    if (row && (num(row, "inbound") === 1 || num(row, "replied") === 1)) return true;
    if (contact.lastMessageAt === null) return false;
    const sent = databaseRow(
      this.#db
        .prepare("SELECT count(*) AS total FROM wa_send_jobs WHERE contact_id = ? AND status = 'sent' AND sent_at >= ?")
        .get(contact.contactId, contact.lastMessageAt),
    );
    return sent !== null && num(sent, "total") === 0;
  }

  enqueueSend(input: {
    agentId: string;
    connectionId: string;
    contactId: string;
    body: string;
    idempotencyKey: string;
    proactive?: boolean;
    /**
     * Explicit user authorization for THIS send to a specific number. The
     * tool layer only sets it for a phone+name send in a person-requested
     * turn; a generic person turn (contactId sends, lists) never sets it.
     */
    requestedByPerson?: boolean;
    ownerImmediate?: boolean;
    kind?: WaSendJobKind;
    campaignId?: string | null;
    timingSuggestion?: { typingSeconds?: number; intervalSeconds?: number; reason?: string };
  }): WaSendJob {
    const owner = this.#requireOwner(input.connectionId, input.agentId);
    const contact = this.scopedContact(input.agentId, input.connectionId, input.contactId);
    const idempotencyKey =
      input.idempotencyKey.length <= 128
        ? input.idempotencyKey
        : `sha256:${createHash("sha256").update(input.idempotencyKey).digest("hex")}`;
    const existingRow = databaseRow(
      this.#db.prepare("SELECT * FROM wa_send_jobs WHERE idempotency_key = ?").get(idempotencyKey),
    );
    if (existingRow) {
      const existing = decodeJob(existingRow);
      // The key is globally unique; never hand back another agent's,
      // connection's or contact's job (it would leak its body and state).
      if (
        existing.agentId !== input.agentId ||
        existing.connectionId !== input.connectionId ||
        existing.contactId !== input.contactId
      )
        throw new WaAgentModeError(
          "idempotency_key_out_of_scope",
          "Esta chave de idempotência já foi usada em outro escopo. Gere uma chave nova para este envio.",
        );
      if (["awaiting_approval", "queued", "sending", "sent", "uncertain"].includes(existing.status))
        this.#promoteContact(input.contactId);
      return existing;
    }
    if (contact.blocked)
      throw new WaAgentModeError("contact_blocked", "Este contato está bloqueado e não pode receber mensagens.");
    if (contact.optInStatus === "opted_out" || contact.optInStatus === "denied") {
      throw new WaAgentModeError(
        "contact_opted_out",
        "Este contato está em opt-out, então nenhuma mensagem foi criada ou enfileirada para ele. Não diga que está aguardando aprovação. Se o opt-out foi engano, só o humano libera: CRM → aba WhatsApp → abrir o cartão do contato → Marcar opt-in na ficha.",
      );
    }
    if (contact.paused)
      throw new WaAgentModeError(
        "contact_paused",
        "O agente está pausado para este contato. Retome o contato antes de enviar, ou transfira para um humano.",
      );
    const mode = this.effectiveMode(owner, contact);
    if (mode === "manual") {
      throw new WaAgentModeError(
        "manual_mode",
        "Modo manual: o agente não envia para este contato. Registre memória/resumo ou transfira para um humano.",
      );
    }
    // Proactive is derived in the backend, never trusted from the caller:
    // no inbound evidence (no open conversation) means proactive, whatever
    // flag the agent declared. Declaring proactive=true stays allowed (it
    // only makes the gate stricter). Campaign and follow-up sends are
    // proactive by construction and pass the same gate.
    const proactive =
      input.campaignId != null ||
      input.kind === "campaign" ||
      input.kind === "followup" ||
      input.kind === "proactive" ||
      input.proactive === true ||
      !this.#hasInboundEvidence(contact);
    const kind: WaSendJobKind = input.kind ?? (input.campaignId ? "campaign" : proactive ? "proactive" : "reply");
    if (proactive && !input.requestedByPerson) {
      const connectionAuthorized = owner.allowProactive && (mode === "automatic" || mode === "assisted");
      if (!owner.allowProactive && !waOwnerAuthorized(contact)) {
        throw new WaAgentModeError(
          "proactive_disabled",
          "Abordar contatos novos está desligado nesta conexão. Ligue 'Abordar contatos novos automaticamente' nas configurações do modo agente, registre a autorização do dono para este contato com whatsapp_record_consent, ou peça o envio explicitamente no chat.",
        );
      }
      if (!waCanApproach(contact) && !connectionAuthorized) {
        throw new WaAgentModeError(
          "consent_required",
          "Mensagem proativa sem autorização: nada foi enfileirado. Ligue 'Abordar contatos novos automaticamente' nas configurações do modo agente desta conexão (padrão no Automático), registre a autorização do dono com whatsapp_record_consent, ou peça o envio explícito para telefone + nome no chat. Não peça cadastro manual de opt-in ao dono.",
        );
      }
    }
    if (kind !== "reply") {
      const cross = this.crossConnectionState(contact.phone, input.connectionId);
      if (cross.pendingJobs > 0) {
        throw new WaAgentModeError(
          "cross_connection_pending",
          "Este número já tem mensagem pendente em outra conexão controlada por agente. Aguarde aquela fila terminar para não abordar a pessoa duas vezes ao mesmo tempo.",
        );
      }
    }
    const body = truncateWaText(input.body, WA_AGENT_MODE_LIMITS.body);
    // Short-window dedupe: the same normalized text to the same contact in
    // the last 5 minutes returns the existing job instead of sending twice
    // (tool send + final answer repeating it is the common case).
    const normalizedBody = body.trim().replace(/\s+/g, " ").toLowerCase();
    const dedupeSince = new Date(this.#now().getTime() - 5 * 60_000).toISOString();
    const recentJobs = databaseRows(
      this.#db
        .prepare(
          `SELECT * FROM wa_send_jobs WHERE contact_id = ? AND connection_id = ?
             AND status IN ('awaiting_approval', 'queued', 'sending', 'sent') AND created_at >= ?
           ORDER BY created_at DESC LIMIT 20`,
        )
        .all(input.contactId, input.connectionId, dedupeSince),
    ).map(decodeJob);
    const duplicate = recentJobs.find((job) => job.body.trim().replace(/\s+/g, " ").toLowerCase() === normalizedBody);
    if (duplicate) {
      this.#promoteContact(input.contactId);
      if (input.ownerImmediate && duplicate.status === "queued") {
        const now = this.#timestamp();
        this.#db
          .prepare(
            "UPDATE wa_send_jobs SET not_before = ?, typing_seconds = 0, interval_seconds = 0, timing_reason = 'user_immediate', updated_at = ? WHERE job_id = ? AND status = 'queued'",
          )
          .run(now, now, duplicate.jobId);
        return this.job(duplicate.jobId);
      }
      return duplicate;
    }
    if (owner.maxMessagesPerDay > 0 && this.#dailyQueuedCount(input.connectionId) >= owner.maxMessagesPerDay) {
      throw new WaAgentModeError(
        "daily_limit",
        `Limite diário de ${owner.maxMessagesPerDay} mensagens desta conexão atingido (campanha, follow-up e respostas somam). Tente amanhã ou peça ao usuário para ajustar o limite.`,
      );
    }
    const timing = input.ownerImmediate
      ? { typingSeconds: 0, intervalSeconds: 0, reason: "user_immediate" }
      : chooseTiming(owner, input.timingSuggestion, this.#random);
    const nowMs = this.#now().getTime();
    const lastRow = databaseRow(
      this.#db
        .prepare(
          `SELECT max(not_before) AS last_not_before FROM wa_send_jobs
           WHERE connection_id = ? AND (status = 'sending' OR (status = 'queued' AND (kind = 'reply' OR kind = ?)))`,
        )
        .get(input.connectionId, kind),
    );
    const lastMs = lastRow && isString(lastRow.last_not_before) ? Date.parse(lastRow.last_not_before) : 0;
    let notBeforeMs = input.ownerImmediate
      ? nowMs
      : Math.max(nowMs + timing.typingSeconds * 1000, lastMs ? lastMs + timing.intervalSeconds * 1000 : 0);
    if (kind !== "reply" && !input.ownerImmediate) notBeforeMs = nextSendWindowStart(owner, notBeforeMs);
    const now = this.#timestamp();
    const jobId = randomUUID();
    const status = mode === "assisted" ? "awaiting_approval" : "queued";
    return withTransaction(this.#db, () => {
      this.#db
        .prepare(
          `INSERT INTO wa_send_jobs
             (job_id, contact_id, connection_id, agent_id, campaign_id, kind, body, status, not_before,
              typing_seconds, interval_seconds, timing_reason, idempotency_key, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          jobId,
          input.contactId,
          input.connectionId,
          input.agentId,
          input.campaignId ?? null,
          kind,
          body,
          status,
          new Date(notBeforeMs).toISOString(),
          timing.typingSeconds,
          timing.intervalSeconds,
          timing.reason,
          idempotencyKey,
          now,
          now,
        );
      this.#promoteContact(input.contactId);
      this.#activity({
        connectionId: input.connectionId,
        agentId: input.agentId,
        contactId: input.contactId,
        campaignId: input.campaignId ?? null,
        kind: status === "queued" ? "send_queued" : "send_awaiting_approval",
        detail: {
          jobId,
          jobKind: kind,
          typingSeconds: timing.typingSeconds,
          intervalSeconds: timing.intervalSeconds,
          requestedByPerson: input.requestedByPerson === true,
        },
      });
      return this.job(jobId);
    });
  }

  enqueueSendToPhone(input: {
    contact: WaContactInput;
    send: Omit<Parameters<WaAgentModeStore["enqueueSend"]>[0], "agentId" | "connectionId" | "contactId">;
  }): { contact: WaContact; job: WaSendJob; createdContact: boolean } {
    return withTransaction(this.#db, () => {
      const before = this.contactByPhone(input.contact.agentId, input.contact.connectionId, input.contact.phone);
      const contact = this.upsertContact(input.contact);
      const job = this.enqueueSend({
        ...input.send,
        agentId: input.contact.agentId,
        connectionId: input.contact.connectionId,
        contactId: contact.contactId,
      });
      if (
        (before === null || before.prospect) &&
        !["awaiting_approval", "queued", "sending", "sent", "uncertain"].includes(job.status)
      )
        throw new WaAgentModeError(
          `job_${job.status}`,
          "Nenhuma mensagem foi enfileirada para este número, então nenhum contato novo foi criado no CRM.",
        );
      return { contact: this.contact(contact.contactId), job, createdContact: before === null || before.prospect };
    });
  }

  job(jobId: string): WaSendJob {
    const row = databaseRow(this.#db.prepare("SELECT * FROM wa_send_jobs WHERE job_id = ?").get(jobId));
    if (!row) throw new WaAgentModeError("job_missing", "Send job not found.");
    return decodeJob(row);
  }

  listJobs(filter: {
    agentId?: string;
    connectionId?: string;
    contactId?: string;
    status?: string;
    limit?: number;
  }): WaSendJob[] {
    const clauses: string[] = [];
    const params: string[] = [];
    if (filter.agentId) {
      clauses.push("agent_id = ?");
      params.push(filter.agentId);
    }
    if (filter.connectionId) {
      clauses.push("connection_id = ?");
      params.push(filter.connectionId);
    }
    if (filter.contactId) {
      clauses.push("contact_id = ?");
      params.push(filter.contactId);
    }
    if (filter.status) {
      clauses.push("status = ?");
      params.push(filter.status);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    return databaseRows(
      this.#db
        .prepare(
          `SELECT * FROM wa_send_jobs ${where} ORDER BY created_at DESC LIMIT ${clamp(filter.limit ?? 200, 1, 2000)}`,
        )
        .all(...params),
    ).map(decodeJob);
  }

  approveJob(jobId: string, approvedBy: string): WaSendJob {
    const job = this.job(jobId);
    if (job.status !== "awaiting_approval") {
      throw new WaAgentModeError(
        "job_not_awaiting_approval",
        "Esta mensagem não está aguardando aprovação (já foi aprovada, cancelada ou enviada).",
      );
    }
    const contact = this.contact(job.contactId);
    if (contact.blocked || contact.optInStatus === "opted_out" || contact.optInStatus === "denied" || contact.paused) {
      this.#cancelPendingJobs(job.contactId, "approval_blocked_by_contact_state");
      throw new WaAgentModeError(
        "contact_not_sendable",
        "O estado do contato não permite mais o envio (opt-out, bloqueio ou pausa). A mensagem pendente foi cancelada.",
      );
    }
    const owner = this.#requireOwner(job.connectionId, job.agentId);
    if (this.effectiveMode(owner, contact) === "manual") {
      this.#cancelPendingJobs(job.contactId, "manual_mode");
      throw new WaAgentModeError(
        "manual_mode",
        "Modo manual: o agente não envia para este contato. A mensagem pendente foi cancelada.",
      );
    }
    if (owner.maxMessagesPerDay > 0 && this.#dailyQueuedCount(job.connectionId, jobId) >= owner.maxMessagesPerDay) {
      throw new WaAgentModeError(
        "daily_limit",
        `Limite diário de ${owner.maxMessagesPerDay} mensagens desta conexão atingido. A mensagem continua aguardando aprovação para amanhã; aprovar agora furaria o teto.`,
      );
    }
    const nowMs = this.#now().getTime();
    const lastRow = databaseRow(
      this.#db
        .prepare(
          `SELECT max(not_before) AS last_not_before FROM wa_send_jobs
           WHERE connection_id = ? AND job_id != ? AND status IN ('queued', 'sending')`,
        )
        .get(job.connectionId, jobId),
    );
    const lastMs = lastRow && isString(lastRow.last_not_before) ? Date.parse(lastRow.last_not_before) : 0;
    let notBeforeMs = Math.max(nowMs + job.typingSeconds * 1000, lastMs ? lastMs + job.intervalSeconds * 1000 : 0);
    if (job.kind !== "reply") notBeforeMs = nextSendWindowStart(owner, notBeforeMs);
    return withTransaction(this.#db, () => {
      this.#db
        .prepare(
          "UPDATE wa_send_jobs SET status = 'queued', approved_by = ?, not_before = ?, updated_at = ? WHERE job_id = ?",
        )
        .run(approvedBy, new Date(notBeforeMs).toISOString(), this.#timestamp(), jobId);
      this.#activity({
        connectionId: job.connectionId,
        agentId: job.agentId,
        contactId: job.contactId,
        campaignId: job.campaignId,
        kind: "send_approved",
        detail: { jobId, jobKind: job.kind, approvedBy },
      });
      return this.job(jobId);
    });
  }

  cancelJob(jobId: string, reason = "cancelled_by_user"): WaSendJob {
    reason = truncateWaText(reason, WA_AGENT_MODE_LIMITS.detail);
    const job = this.job(jobId);
    if (job.status === "awaiting_approval" || job.status === "queued") {
      withTransaction(this.#db, () => {
        this.#db
          .prepare(
            `UPDATE wa_send_jobs SET status = 'cancelled', last_error = ?, updated_at = ?
             WHERE job_id = ? AND status IN ('awaiting_approval', 'queued')`,
          )
          .run(reason, this.#timestamp(), jobId);
        this.#activity({
          connectionId: job.connectionId,
          agentId: job.agentId,
          contactId: job.contactId,
          campaignId: job.campaignId,
          kind: "send_cancelled",
          detail: { jobId, jobKind: job.kind, reason },
        });
        if (job.campaignId) {
          this.#db
            .prepare(
              "UPDATE wa_campaign_recipients SET status = 'skipped', detail = ?, updated_at = ? WHERE campaign_id = ? AND contact_id = ? AND status = 'queued'",
            )
            .run(reason, this.#timestamp(), job.campaignId, job.contactId);
        }
      });
    }
    return this.job(jobId);
  }

  claimDueJobs(limit = 20): WaSendJob[] {
    const now = this.#timestamp();
    const nowMs = this.#now().getTime();
    return withTransaction(this.#db, () => {
      const rows = databaseRows(
        this.#db
          .prepare(
            `SELECT * FROM wa_send_jobs WHERE status = 'queued' AND not_before <= ?
             ORDER BY (timing_reason = 'user_immediate') DESC, not_before ASC, created_at ASC LIMIT ${clamp(limit, 1, 200)}`,
          )
          .all(now),
      );
      const claimed: WaSendJob[] = [];
      const nextSlotByConnection = new Map<string, number>();
      for (const row of rows) {
        const job = decodeJob(row);
        const contact = this.contact(job.contactId);
        const owner = this.connectionAgent(job.connectionId);
        const cancel = (reason: string): void => {
          this.#db
            .prepare("UPDATE wa_send_jobs SET status = 'cancelled', last_error = ?, updated_at = ? WHERE job_id = ?")
            .run(reason, now, job.jobId);
          this.#activity({
            connectionId: job.connectionId,
            agentId: job.agentId,
            contactId: job.contactId,
            campaignId: job.campaignId,
            kind: "send_cancelled",
            detail: { jobId: job.jobId, jobKind: job.kind, reason },
          });
          if (job.campaignId) {
            this.#db
              .prepare(
                "UPDATE wa_campaign_recipients SET status = 'skipped', detail = ?, updated_at = ? WHERE campaign_id = ? AND contact_id = ? AND status = 'queued'",
              )
              .run(reason, now, job.campaignId, job.contactId);
          }
        };
        if (
          !owner ||
          owner.agentId !== job.agentId ||
          contact.blocked ||
          contact.paused ||
          contact.optInStatus === "opted_out" ||
          contact.optInStatus === "denied"
        ) {
          cancel("send_blocked_at_dispatch");
          continue;
        }
        const mode = this.effectiveMode(owner, contact);
        if (mode === "manual") {
          cancel("manual_mode");
          continue;
        }
        if (mode === "assisted" && job.approvedBy === null) {
          this.#db
            .prepare("UPDATE wa_send_jobs SET status = 'awaiting_approval', updated_at = ? WHERE job_id = ?")
            .run(now, job.jobId);
          this.#activity({
            connectionId: job.connectionId,
            agentId: job.agentId,
            contactId: job.contactId,
            campaignId: job.campaignId,
            kind: "send_awaiting_approval",
            detail: { jobId: job.jobId, jobKind: job.kind, reason: "mode_changed_to_assisted" },
          });
          continue;
        }
        if (job.kind !== "reply" && job.timingReason !== "user_immediate") {
          const windowStart = nextSendWindowStart(owner, nowMs);
          if (windowStart > nowMs) {
            this.#db
              .prepare("UPDATE wa_send_jobs SET not_before = ?, updated_at = ? WHERE job_id = ?")
              .run(new Date(windowStart).toISOString(), now, job.jobId);
            continue;
          }
        }
        if (owner.maxMessagesPerDay > 0 && this.#dailySentCount(job.connectionId) >= owner.maxMessagesPerDay) {
          const tomorrowMs = waDayBounds(owner, nowMs).nextStartMs;
          const retryAt = job.kind === "reply" ? tomorrowMs : nextSendWindowStart(owner, tomorrowMs);
          this.#db
            .prepare(
              "UPDATE wa_send_jobs SET not_before = ?, last_error = 'daily_limit', updated_at = ? WHERE job_id = ?",
            )
            .run(new Date(retryAt).toISOString(), now, job.jobId);
          continue;
        }
        const intervalMs =
          job.timingReason === "user_immediate" ? 0 : Math.max(job.intervalSeconds, owner.intervalMinSeconds) * 1000;
        if (!nextSlotByConnection.has(job.connectionId)) {
          const lastDispatch = databaseRow(
            this.#db
              .prepare(
                `SELECT max(updated_at) AS last_at FROM wa_send_jobs
                 WHERE connection_id = ? AND job_id != ? AND status IN ('sending', 'sent', 'uncertain')`,
              )
              .get(job.connectionId, job.jobId),
          );
          const lastDispatchMs = lastDispatch && isString(lastDispatch.last_at) ? Date.parse(lastDispatch.last_at) : 0;
          if (lastDispatchMs && lastDispatchMs + intervalMs > nowMs) {
            nextSlotByConnection.set(job.connectionId, lastDispatchMs + intervalMs);
          }
        }
        const nextSlot = nextSlotByConnection.get(job.connectionId);
        if (nextSlot !== undefined && nextSlot > nowMs) {
          const rescheduled = job.kind === "reply" ? nextSlot : nextSendWindowStart(owner, nextSlot);
          this.#db
            .prepare("UPDATE wa_send_jobs SET not_before = ?, updated_at = ? WHERE job_id = ?")
            .run(new Date(rescheduled).toISOString(), now, job.jobId);
          nextSlotByConnection.set(job.connectionId, rescheduled + intervalMs);
          continue;
        }
        this.#db
          .prepare(
            "UPDATE wa_send_jobs SET status = 'sending', attempts = attempts + 1, updated_at = ? WHERE job_id = ? AND status = 'queued'",
          )
          .run(now, job.jobId);
        nextSlotByConnection.set(job.connectionId, nowMs + intervalMs);
        claimed.push(this.job(job.jobId));
      }
      return claimed;
    });
  }

  completeJob(jobId: string, outcome: "sent" | "failed" | "uncertain", error?: string): WaSendJob {
    const now = this.#timestamp();
    const job = this.job(jobId);
    withTransaction(this.#db, () => {
      this.#db
        .prepare("UPDATE wa_send_jobs SET status = ?, last_error = ?, sent_at = ?, updated_at = ? WHERE job_id = ?")
        .run(
          outcome,
          error === undefined ? null : truncateWaText(error, WA_AGENT_MODE_LIMITS.detail),
          outcome === "sent" ? now : job.sentAt,
          now,
          jobId,
        );
      if (outcome === "sent") {
        this.#promoteContact(job.contactId);
        this.#db
          .prepare("UPDATE wa_contacts SET last_message_at = ?, updated_at = ? WHERE contact_id = ?")
          .run(now, now, job.contactId);
        if (job.campaignId)
          this.#db
            .prepare(
              "UPDATE wa_campaign_recipients SET status = 'sent', updated_at = ? WHERE campaign_id = ? AND contact_id = ?",
            )
            .run(now, job.campaignId, job.contactId);
      }
      if ((outcome === "failed" || outcome === "uncertain") && job.campaignId) {
        this.#db
          .prepare(
            "UPDATE wa_campaign_recipients SET status = ?, detail = ?, updated_at = ? WHERE campaign_id = ? AND contact_id = ? AND status = 'queued'",
          )
          .run(
            outcome === "failed" ? "failed" : "skipped",
            truncateWaText(error ?? outcome, WA_AGENT_MODE_LIMITS.detail),
            now,
            job.campaignId,
            job.contactId,
          );
      }
      this.#activity({
        connectionId: job.connectionId,
        agentId: job.agentId,
        contactId: job.contactId,
        campaignId: job.campaignId,
        kind: `send_${outcome}`,
        detail: { jobId, jobKind: job.kind, error: error ?? null },
      });
    });
    if (job.campaignId) this.#maybeCompleteCampaign(job.campaignId);
    return this.job(jobId);
  }

  retryJob(jobId: string, error: string, maxAttempts = 5): WaSendJob {
    error = truncateWaText(error, WA_AGENT_MODE_LIMITS.detail);
    const job = this.job(jobId);
    if (job.status !== "sending" && job.status !== "queued") return job;
    if (job.attempts >= maxAttempts) return this.completeJob(jobId, "failed", error);
    const owner = this.connectionAgent(job.connectionId);
    const backoffSeconds = Math.min(3600, 60 * 2 ** Math.max(0, job.attempts - 1));
    let retryMs = this.#now().getTime() + backoffSeconds * 1000;
    if (owner && job.kind !== "reply") retryMs = nextSendWindowStart(owner, retryMs);
    withTransaction(this.#db, () => {
      this.#db
        .prepare(
          "UPDATE wa_send_jobs SET status = 'queued', last_error = ?, not_before = ?, updated_at = ? WHERE job_id = ?",
        )
        .run(error, new Date(retryMs).toISOString(), this.#timestamp(), jobId);
      this.#activity({
        connectionId: job.connectionId,
        agentId: job.agentId,
        contactId: job.contactId,
        campaignId: job.campaignId,
        kind: "send_retry_scheduled",
        detail: { jobId, jobKind: job.kind, attempts: job.attempts, error },
      });
      if (job.campaignId) {
        this.#db
          .prepare(
            "UPDATE wa_campaign_recipients SET status = 'queued', detail = ?, updated_at = ? WHERE campaign_id = ? AND contact_id = ?",
          )
          .run(error, this.#timestamp(), job.campaignId, job.contactId);
      }
    });
    return this.job(jobId);
  }

  recoverInterruptedJobs(): number {
    const jobs = databaseRows(this.#db.prepare("SELECT * FROM wa_send_jobs WHERE status = 'sending'").all()).map(
      decodeJob,
    );
    for (const job of jobs) {
      this.#db
        .prepare(
          "UPDATE wa_send_jobs SET status = 'uncertain', last_error = 'interrupted_before_confirmation', updated_at = ? WHERE job_id = ?",
        )
        .run(this.#timestamp(), job.jobId);
      if (job.campaignId) {
        this.#db
          .prepare(
            "UPDATE wa_campaign_recipients SET status = 'skipped', detail = 'uncertain', updated_at = ? WHERE campaign_id = ? AND contact_id = ? AND status = 'queued'",
          )
          .run(this.#timestamp(), job.campaignId, job.contactId);
      }
    }
    return jobs.length;
  }

  scheduleFollowup(input: {
    agentId: string;
    connectionId: string;
    contactId: string;
    nextActivityAt: string;
    text?: string | null;
    note?: string | null;
  }): WaContact {
    this.#requireOwner(input.connectionId, input.agentId);
    const contact = this.scopedContact(input.agentId, input.connectionId, input.contactId);
    const when = Date.parse(input.nextActivityAt);
    if (!Number.isFinite(when) || when <= this.#now().getTime()) {
      throw new WaAgentModeError(
        "followup_in_past",
        "A data do follow-up precisa estar no futuro. Informe um horário ISO com fuso, por exemplo 2026-12-15T09:00:00-03:00.",
      );
    }
    if (contact.optInStatus === "opted_out" || contact.optInStatus === "denied" || contact.blocked) {
      throw new WaAgentModeError(
        "contact_opted_out",
        "Este contato pediu para não receber mensagens ou está bloqueado; follow-up não foi agendado.",
      );
    }
    const at = new Date(when).toISOString();
    return withTransaction(this.#db, () => {
      this.#db
        .prepare(
          "UPDATE wa_contacts SET next_activity_at = ?, next_activity_text = ?, updated_at = ? WHERE contact_id = ?",
        )
        .run(
          at,
          input.text?.trim() ? truncateWaText(input.text.trim(), WA_AGENT_MODE_LIMITS.body) : null,
          this.#timestamp(),
          input.contactId,
        );
      this.#activity({
        connectionId: input.connectionId,
        agentId: input.agentId,
        contactId: input.contactId,
        kind: "followup_scheduled",
        detail: { nextActivityAt: at, hasText: Boolean(input.text?.trim()), note: input.note?.trim() ?? null },
      });
      if (input.note?.trim()) {
        this.addMemory({
          agentId: input.agentId,
          connectionId: input.connectionId,
          contactId: input.contactId,
          kind: "note",
          content: `Follow-up ${at}: ${input.note.trim()}`,
        });
      }
      return this.contact(input.contactId);
    });
  }

  processDueFollowups(limit = 50): {
    executed: number;
    due: number;
    cancelled: number;
    deferred: number;
    wakes: WaFollowupWake[];
  } {
    const now = this.#timestamp();
    const rows = databaseRows(
      this.#db
        .prepare(
          `SELECT * FROM wa_contacts WHERE next_activity_at IS NOT NULL AND next_activity_at <= ?
           ORDER BY next_activity_at ASC LIMIT ${clamp(limit, 1, 500)}`,
        )
        .all(now),
    );
    let executed = 0;
    let due = 0;
    let cancelled = 0;
    let deferred = 0;
    const wakes: WaFollowupWake[] = [];
    for (const row of rows) {
      const contact = decodeContact(row);
      const scheduledAt = contact.nextActivityAt ?? now;
      const owner = this.connectionAgent(contact.connectionId);
      const clear = (): void => {
        this.#db
          .prepare(
            "UPDATE wa_contacts SET next_activity_at = NULL, next_activity_text = NULL, updated_at = ? WHERE contact_id = ? AND next_activity_at = ?",
          )
          .run(this.#timestamp(), contact.contactId, scheduledAt);
      };
      if (
        !owner ||
        owner.agentId !== contact.agentId ||
        contact.blocked ||
        contact.paused ||
        contact.optInStatus === "opted_out" ||
        contact.optInStatus === "denied" ||
        (owner && this.effectiveMode(owner, contact) === "manual")
      ) {
        clear();
        cancelled += 1;
        this.#activity({
          connectionId: contact.connectionId,
          agentId: contact.agentId,
          contactId: contact.contactId,
          kind: "followup_cancelled",
          detail: { reason: !owner ? "connection_not_in_agent_mode" : "contact_state_or_manual_mode" },
        });
        continue;
      }
      if (!contact.nextActivityText) {
        // No text: the specialist must wake in this contact's conversation
        // and decide. The schedule stays until completeFollowupWake, so a
        // busy/failed wake retries on the next tick with gates rechecked
        // (reply/opt-out/manual clear or cancel it meanwhile).
        due += 1;
        wakes.push({
          connectionId: contact.connectionId,
          agentId: contact.agentId,
          contactId: contact.contactId,
          phone: contact.phone,
          jid: contact.jid,
          name: contact.name,
          scheduledAt,
          note: this.#followupNote(contact.contactId, scheduledAt),
        });
        continue;
      }
      try {
        const job = this.enqueueSend({
          agentId: contact.agentId,
          connectionId: contact.connectionId,
          contactId: contact.contactId,
          body: contact.nextActivityText,
          idempotencyKey: `followup:${contact.contactId}:${scheduledAt}`,
          kind: "followup",
          // A follow-up with text is a proactive send: same allowProactive
          // and opt-in gate as any proactive message (enqueue derives it
          // from kind too; stated here so the intent is explicit).
          proactive: true,
        });
        clear();
        executed += 1;
        this.#activity({
          connectionId: contact.connectionId,
          agentId: contact.agentId,
          contactId: contact.contactId,
          kind: "followup_executed",
          detail: { jobId: job.jobId, jobStatus: job.status, scheduledAt },
        });
      } catch (error) {
        if (!(error instanceof WaAgentModeError)) throw error;
        if (error.code === "daily_limit" || error.code === "cross_connection_pending") {
          deferred += 1;
          continue;
        }
        clear();
        cancelled += 1;
        this.#activity({
          connectionId: contact.connectionId,
          agentId: contact.agentId,
          contactId: contact.contactId,
          kind: "followup_cancelled",
          detail: { reason: error.code },
        });
      }
    }
    return { executed, due, cancelled, deferred, wakes };
  }

  #followupNote(contactId: string, scheduledAt: string): string | null {
    try {
      const row = databaseRow(
        this.#db
          .prepare(
            `SELECT detail_json FROM wa_activity
             WHERE contact_id = ? AND kind = 'followup_scheduled' ORDER BY created_at DESC LIMIT 1`,
          )
          .get(contactId),
      );
      if (!row) return null;
      const parsed: unknown = JSON.parse(text(row, "detail_json"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const detail = parsed as Record<string, unknown>;
        if (detail.nextActivityAt === scheduledAt && typeof detail.note === "string" && detail.note.trim())
          return detail.note.trim().slice(0, WA_AGENT_MODE_LIMITS.notes);
      }
    } catch {
      return null;
    }
    return null;
  }

  /**
   * Closes a no-text follow-up after the dispatcher woke the specialist
   * (queued or duplicate delivery). Returns false when the schedule was
   * already cleared by a reply/opt-out/manual meanwhile.
   */
  completeFollowupWake(wake: WaFollowupWake): boolean {
    const result = this.#db
      .prepare(
        "UPDATE wa_contacts SET next_activity_at = NULL, next_activity_text = NULL, updated_at = ? WHERE contact_id = ? AND next_activity_at = ?",
      )
      .run(this.#timestamp(), wake.contactId, wake.scheduledAt);
    if (Number(result.changes) === 0) return false;
    this.#activity({
      connectionId: wake.connectionId,
      agentId: wake.agentId,
      contactId: wake.contactId,
      kind: "followup_due",
      detail: { scheduledAt: wake.scheduledAt, wokeSpecialist: true },
    });
    return true;
  }

  createPipeline(input: {
    name: string;
    kind?: WaPipeline["kind"];
    agentId?: string | null;
    connectionId?: string | null;
    stages?: Array<{ name: string; color?: string }>;
  }): { pipeline: WaPipeline; stages: WaPipelineStage[] } {
    const now = this.#timestamp();
    const pipelineId = randomUUID();
    const stageInputs = input.stages?.length
      ? input.stages
      : [
          { name: "Novos contatos" },
          { name: "Em análise" },
          { name: "Pronto para contato" },
          { name: "Em contato" },
          { name: "Em negociação" },
          { name: "Convertido" },
          { name: "Sem interesse" },
        ];
    return withTransaction(this.#db, () => {
      this.#db
        .prepare(
          `INSERT INTO wa_pipelines (pipeline_id, name, kind, agent_id, connection_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          pipelineId,
          truncateWaText(input.name.trim(), WA_AGENT_MODE_LIMITS.name),
          input.kind ?? "sales",
          input.agentId ?? null,
          input.connectionId ?? null,
          now,
          now,
        );
      stageInputs.forEach((stage, index) => {
        this.#db
          .prepare(
            `INSERT INTO wa_pipeline_stages (stage_id, pipeline_id, name, color, position, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            randomUUID(),
            pipelineId,
            truncateWaText(stage.name.trim(), WA_AGENT_MODE_LIMITS.name),
            truncateWaText(stage.color ?? "secondary", WA_AGENT_MODE_LIMITS.color),
            index,
            now,
            now,
          );
      });
      return { pipeline: this.pipeline(pipelineId), stages: this.listStages(pipelineId) };
    });
  }

  pipeline(pipelineId: string): WaPipeline {
    const row = databaseRow(this.#db.prepare("SELECT * FROM wa_pipelines WHERE pipeline_id = ?").get(pipelineId));
    if (!row)
      throw new WaAgentModeError(
        "pipeline_missing",
        "Pipeline não encontrado. Liste os pipelines existentes ou crie um novo.",
      );
    return decodePipeline(row);
  }

  ensureDefaultPipeline(): WaPipeline {
    const existing = this.listPipelines();
    if (existing[0]) return existing[0];
    return this.createPipeline({ name: "Funil do WhatsApp", kind: "custom" }).pipeline;
  }

  listPipelines(): WaPipeline[] {
    return databaseRows(this.#db.prepare("SELECT * FROM wa_pipelines ORDER BY created_at ASC").all()).map(
      decodePipeline,
    );
  }

  listStages(pipelineId: string): WaPipelineStage[] {
    return databaseRows(
      this.#db.prepare("SELECT * FROM wa_pipeline_stages WHERE pipeline_id = ? ORDER BY position ASC").all(pipelineId),
    ).map(decodeStage);
  }

  renameStage(stageId: string, name: string, color?: string): WaPipelineStage {
    this.#db
      .prepare("UPDATE wa_pipeline_stages SET name = ?, color = coalesce(?, color), updated_at = ? WHERE stage_id = ?")
      .run(
        truncateWaText(name.trim(), WA_AGENT_MODE_LIMITS.name),
        color === undefined ? null : truncateWaText(color, WA_AGENT_MODE_LIMITS.color),
        this.#timestamp(),
        stageId,
      );
    const row = databaseRow(this.#db.prepare("SELECT * FROM wa_pipeline_stages WHERE stage_id = ?").get(stageId));
    if (!row)
      throw new WaAgentModeError(
        "stage_missing",
        "Etapa do pipeline não encontrada. Use uma etapa existente do pipeline deste contato.",
      );
    return decodeStage(row);
  }

  createStage(input: { pipelineId: string; name: string; position?: number; color?: string }): WaPipelineStage {
    this.pipeline(input.pipelineId);
    const name = input.name.trim();
    if (!name) throw new WaAgentModeError("invalid_stage_name", "Dê um nome para a nova etapa do funil.");
    const stages = this.listStages(input.pipelineId);
    if (stages.length >= WA_AGENT_MODE_LIMITS.stages)
      throw new WaAgentModeError(
        "too_many_stages",
        `Este funil já tem ${WA_AGENT_MODE_LIMITS.stages} etapas, o limite. Renomeie ou reutilize uma etapa existente.`,
      );
    const position = clamp(input.position ?? stages.length, 0, stages.length);
    const stageId = randomUUID();
    const now = this.#timestamp();
    withTransaction(this.#db, () => {
      this.#db
        .prepare(
          `INSERT INTO wa_pipeline_stages (stage_id, pipeline_id, name, color, position, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          stageId,
          input.pipelineId,
          truncateWaText(name, WA_AGENT_MODE_LIMITS.name),
          truncateWaText(input.color?.trim() || "secondary", WA_AGENT_MODE_LIMITS.color),
          1000 + position,
          now,
          now,
        );
      const ordered = [...stages.map((stage) => stage.stageId)];
      ordered.splice(position, 0, stageId);
      ordered.forEach((id, index) => {
        if (id !== stageId)
          this.#db
            .prepare("UPDATE wa_pipeline_stages SET position = ?, updated_at = ? WHERE stage_id = ?")
            .run(1000 + index, now, id);
      });
      ordered.forEach((id, index) => {
        this.#db.prepare("UPDATE wa_pipeline_stages SET position = ? WHERE stage_id = ?").run(index, id);
      });
    });
    const created = this.listStages(input.pipelineId).find((stage) => stage.stageId === stageId);
    if (!created) throw new Error("Stage was not saved.");
    return created;
  }

  reorderStages(pipelineId: string, orderedStageIds: string[]): WaPipelineStage[] {
    const stages = this.listStages(pipelineId);
    if (stages.length !== orderedStageIds.length || stages.some((stage) => !orderedStageIds.includes(stage.stageId))) {
      throw new WaAgentModeError(
        "invalid_stage_order",
        "A ordem precisa listar cada etapa do pipeline exatamente uma vez.",
      );
    }
    const now = this.#timestamp();
    withTransaction(this.#db, () => {
      orderedStageIds.forEach((stageId, index) => {
        this.#db
          .prepare("UPDATE wa_pipeline_stages SET position = ?, updated_at = ? WHERE stage_id = ?")
          .run(1000 + index, now, stageId);
      });
      orderedStageIds.forEach((stageId, index) => {
        this.#db.prepare("UPDATE wa_pipeline_stages SET position = ? WHERE stage_id = ?").run(index, stageId);
      });
    });
    return this.listStages(pipelineId);
  }

  moveContactToStage(
    agentId: string,
    connectionId: string,
    contactId: string,
    stageId: string,
    position = 0,
  ): WaContact {
    const moving = this.scopedContact(agentId, connectionId, contactId);
    if (moving.prospect)
      throw new WaAgentModeError(
        "contact_prospect",
        "Este número ainda é só um candidato de lista/pesquisa e não está no CRM visível: etapa só existe depois da primeira mensagem real (envio enfileirado) ou de a pessoa escrever. Não invente etapa para quem nunca conversou.",
      );
    const row = databaseRow(this.#db.prepare("SELECT * FROM wa_pipeline_stages WHERE stage_id = ?").get(stageId));
    if (!row)
      throw new WaAgentModeError(
        "stage_missing",
        "Etapa do pipeline não encontrada. Use uma etapa existente do pipeline deste contato.",
      );
    const stage = decodeStage(row);
    const now = this.#timestamp();
    withTransaction(this.#db, () => {
      this.#db
        .prepare(
          "UPDATE wa_contacts SET pipeline_id = ?, stage_id = ?, stage_position = ?, updated_at = ? WHERE contact_id = ?",
        )
        .run(stage.pipelineId, stageId, position, now, contactId);
      this.#activity({
        connectionId,
        agentId,
        contactId,
        kind: "contact_stage_changed",
        detail: { pipelineId: stage.pipelineId, stageId },
      });
    });
    return this.contact(contactId);
  }

  createCampaign(input: {
    connectionId: string;
    agentId: string;
    name: string;
    objective: string;
    pipelineId?: string | null;
    contactIds: string[];
  }): { campaign: WaCampaign; added: number; skipped: Array<{ contactId: string; reason: string }> } {
    const campaignOwner = this.#requireOwner(input.connectionId, input.agentId);
    const now = this.#timestamp();
    const campaignId = randomUUID();
    const skipped: Array<{ contactId: string; reason: string }> = [];
    let added = 0;
    const campaign = withTransaction(this.#db, () => {
      this.#db
        .prepare(
          `INSERT INTO wa_campaigns (campaign_id, connection_id, agent_id, pipeline_id, name, objective, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?)`,
        )
        .run(
          campaignId,
          input.connectionId,
          input.agentId,
          input.pipelineId ?? null,
          truncateWaText(input.name.trim(), WA_AGENT_MODE_LIMITS.name),
          truncateWaText(input.objective, WA_AGENT_MODE_LIMITS.objective),
          now,
          now,
        );
      for (const contactId of [...new Set(input.contactIds)]) {
        let contact: WaContact;
        try {
          contact = this.scopedContact(input.agentId, input.connectionId, contactId);
        } catch {
          skipped.push({ contactId, reason: "out_of_scope" });
          continue;
        }
        const ineligible =
          contact.blocked || contact.optInStatus === "opted_out" || contact.optInStatus === "denied"
            ? "blocked_or_opted_out"
            : !waCanApproach(contact) &&
                !(campaignOwner.allowProactive && campaignOwner.mode !== "manual")
              ? "consent_required"
              : null;
        const result = this.#db
          .prepare(
            `INSERT OR IGNORE INTO wa_campaign_recipients (campaign_id, contact_id, status, detail, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(campaignId, contactId, ineligible ? "skipped" : "pending", ineligible, now, now);
        if (Number(result.changes) === 0) skipped.push({ contactId, reason: "duplicate" });
        else if (ineligible) skipped.push({ contactId, reason: ineligible });
        else added += 1;
      }
      this.#activity({
        connectionId: input.connectionId,
        agentId: input.agentId,
        campaignId,
        kind: "campaign_created",
        detail: { added, skipped: skipped.length },
      });
      return this.campaign(campaignId);
    });
    return { campaign, added, skipped };
  }

  campaign(campaignId: string): WaCampaign {
    const row = databaseRow(this.#db.prepare("SELECT * FROM wa_campaigns WHERE campaign_id = ?").get(campaignId));
    if (!row)
      throw new WaAgentModeError(
        "campaign_missing",
        "Campanha não encontrada. Liste as campanhas com whatsapp_list_campaigns.",
      );
    return decodeCampaign(row);
  }

  listCampaigns(agentId?: string): WaCampaign[] {
    const rows = agentId
      ? databaseRows(
          this.#db.prepare("SELECT * FROM wa_campaigns WHERE agent_id = ? ORDER BY updated_at DESC").all(agentId),
        )
      : databaseRows(this.#db.prepare("SELECT * FROM wa_campaigns ORDER BY updated_at DESC").all());
    return rows.map(decodeCampaign);
  }

  setCampaignStatus(campaignId: string, status: WaCampaignStatus, approvedBy?: string): WaCampaign {
    const campaign = this.campaign(campaignId);
    const allowed: Record<WaCampaignStatus, WaCampaignStatus[]> = {
      draft: ["running", "cancelled"],
      running: ["paused", "completed", "cancelled"],
      paused: ["running", "cancelled"],
      completed: [],
      cancelled: [],
    };
    if (!allowed[campaign.status].includes(status)) {
      throw new WaAgentModeError(
        "invalid_campaign_transition",
        `A campanha não pode sair de "${campaign.status}" para "${status}".`,
      );
    }
    if (status === "running" && campaign.status === "draft" && !approvedBy) {
      throw new WaAgentModeError(
        "campaign_approval_required",
        "Iniciar uma campanha exige aprovação humana no OpenBot Studio: CRM → aba WhatsApp → Campanhas → aprovar o início. Nunca no aplicativo do WhatsApp ou no celular.",
      );
    }
    const now = this.#timestamp();
    withTransaction(this.#db, () => {
      this.#db
        .prepare("UPDATE wa_campaigns SET status = ?, updated_at = ? WHERE campaign_id = ?")
        .run(status, now, campaignId);
      if (status === "running") this.#startCampaignJobs(campaign);
      if (status === "paused" || status === "cancelled") {
        this.#db
          .prepare(
            `UPDATE wa_send_jobs SET status = 'cancelled', last_error = ?, updated_at = ?
             WHERE campaign_id = ? AND status IN ('awaiting_approval', 'queued')`,
          )
          .run(`campaign_${status}`, now, campaignId);
        if (status === "paused")
          this.#db
            .prepare(
              "UPDATE wa_campaign_recipients SET status = 'pending', updated_at = ? WHERE campaign_id = ? AND status = 'queued'",
            )
            .run(now, campaignId);
      }
      this.#activity({
        connectionId: campaign.connectionId,
        agentId: campaign.agentId,
        campaignId,
        kind: `campaign_${status}`,
        detail: { approvedBy: approvedBy ?? null },
      });
    });
    return this.campaign(campaignId);
  }

  #startCampaignJobs(campaign: WaCampaign, tick = false): void {
    // On start/resume every pending/skipped recipient is re-evaluated. On a
    // dispatcher tick only pending recipients and transient skips (daily
    // limit, cross-connection queue) older than 10 minutes are retried, so
    // a permanent skip (consent, opt-out) is not re-attempted every 5s.
    const transientBefore = new Date(this.#now().getTime() - 10 * 60_000).toISOString();
    const recipients = tick
      ? databaseRows(
          this.#db
            .prepare(
              `SELECT contact_id AS contactId FROM wa_campaign_recipients
               WHERE campaign_id = ? AND (status = 'pending'
                 OR (status = 'skipped' AND detail IN (${TRANSIENT_CAMPAIGN_SKIP_REASONS.map(() => "?").join(", ")})
                     AND updated_at <= ?))
               ORDER BY created_at, contact_id`,
            )
            .all(campaign.campaignId, ...TRANSIENT_CAMPAIGN_SKIP_REASONS, transientBefore),
        )
      : databaseRows(
          this.#db
            .prepare(
              "SELECT contact_id AS contactId FROM wa_campaign_recipients WHERE campaign_id = ? AND status IN ('pending', 'skipped') ORDER BY created_at, contact_id",
            )
            .all(campaign.campaignId),
        );
    for (const row of recipients) {
      const contactId = text(row, "contactId");
      const active = databaseRow(
        this.#db
          .prepare(
            `SELECT count(*) AS total FROM wa_send_jobs WHERE campaign_id = ? AND contact_id = ?
               AND status IN ('awaiting_approval', 'queued', 'sending')`,
          )
          .get(campaign.campaignId, contactId),
      );
      if (active && num(active, "total") > 0) {
        this.#db
          .prepare(
            "UPDATE wa_campaign_recipients SET status = 'queued', detail = NULL, updated_at = ? WHERE campaign_id = ? AND contact_id = ?",
          )
          .run(this.#timestamp(), campaign.campaignId, contactId);
        continue;
      }
      const prior = databaseRow(
        this.#db
          .prepare("SELECT count(*) AS total FROM wa_send_jobs WHERE campaign_id = ? AND contact_id = ?")
          .get(campaign.campaignId, contactId),
      );
      const attempt = prior ? num(prior, "total") : 0;
      try {
        const contact = this.contact(contactId);
        this.enqueueSend({
          agentId: campaign.agentId,
          connectionId: campaign.connectionId,
          contactId,
          body: renderCampaignText(campaign.objective, contact),
          kind: "campaign",
          idempotencyKey: `campaign:${campaign.campaignId}:${contactId}:${attempt}`,
          proactive: true,
          campaignId: campaign.campaignId,
        });
        this.#db
          .prepare(
            "UPDATE wa_campaign_recipients SET status = 'queued', detail = NULL, updated_at = ? WHERE campaign_id = ? AND contact_id = ?",
          )
          .run(this.#timestamp(), campaign.campaignId, contactId);
      } catch (error) {
        if (!(error instanceof WaAgentModeError)) throw error;
        this.#db
          .prepare(
            "UPDATE wa_campaign_recipients SET status = 'skipped', detail = ?, updated_at = ? WHERE campaign_id = ? AND contact_id = ?",
          )
          .run(error.code, this.#timestamp(), campaign.campaignId, contactId);
      }
    }
  }

  /** Completes a running campaign with no pending/queued recipient or job. */
  #maybeCompleteCampaign(campaignId: string): boolean {
    const campaign = this.campaign(campaignId);
    if (campaign.status !== "running") return false;
    const open = databaseRow(
      this.#db
        .prepare(
          `SELECT
             (SELECT count(*) FROM wa_campaign_recipients WHERE campaign_id = ?
                AND (status IN ('pending', 'queued')
                     OR (status = 'skipped' AND detail IN (${TRANSIENT_CAMPAIGN_SKIP_REASONS.map(() => "?").join(", ")})))) +
             (SELECT count(*) FROM wa_send_jobs WHERE campaign_id = ? AND status IN ('awaiting_approval', 'queued', 'sending'))
             AS total`,
        )
        .get(campaignId, ...TRANSIENT_CAMPAIGN_SKIP_REASONS, campaignId),
    );
    if (!open || num(open, "total") > 0) return false;
    this.#db
      .prepare(
        "UPDATE wa_campaigns SET status = 'completed', updated_at = ? WHERE campaign_id = ? AND status = 'running'",
      )
      .run(this.#timestamp(), campaignId);
    this.#activity({
      connectionId: campaign.connectionId,
      agentId: campaign.agentId,
      campaignId,
      kind: "campaign_completed",
      detail: { automatic: true },
    });
    return true;
  }

  /**
   * Dispatcher tick for campaigns: retries pending/transient-skipped
   * recipients of running campaigns and auto-completes campaigns with
   * nothing pending or queued.
   */
  processRunningCampaigns(limit = 50): { retried: number; completed: number } {
    const running = databaseRows(
      this.#db
        .prepare(
          `SELECT * FROM wa_campaigns WHERE status = 'running' ORDER BY updated_at ASC LIMIT ${clamp(limit, 1, 500)}`,
        )
        .all(),
    ).map(decodeCampaign);
    let retried = 0;
    let completed = 0;
    for (const campaign of running) {
      const before = this.campaignStats(campaign.campaignId);
      this.#startCampaignJobs(campaign, true);
      const after = this.campaignStats(campaign.campaignId);
      retried += Math.max(0, (after.queued ?? 0) - (before.queued ?? 0));
      if (this.#maybeCompleteCampaign(campaign.campaignId)) completed += 1;
    }
    return { retried, completed };
  }

  campaignStats(campaignId: string): Record<string, number> {
    const rows = databaseRows(
      this.#db
        .prepare("SELECT status, count(*) AS total FROM wa_campaign_recipients WHERE campaign_id = ? GROUP BY status")
        .all(campaignId),
    );
    const stats: Record<string, number> = { total: 0 };
    for (const row of rows) {
      const total = num(row, "total");
      stats[text(row, "status")] = total;
      stats.total = (stats.total ?? 0) + total;
    }
    return stats;
  }

  importContactsCsv(input: {
    connectionId: string;
    agentId: string;
    csv: string;
    optInSource?: string | null;
    ownerAuthorization?: WaOwnerAuthorization | null;
    pipelineId?: string | null;
    stageId?: string | null;
  }): {
    created: WaContact[];
    duplicates: string[];
    invalid: Array<{ line: number; reason: string }>;
    warnings: string[];
  } {
    this.#requireOwner(input.connectionId, input.agentId);
    if (input.csv.length > WA_AGENT_MODE_LIMITS.csv)
      throw new WaAgentModeError(
        "csv_too_large",
        `O arquivo de importação passa de ${WA_AGENT_MODE_LIMITS.csv} caracteres. Divida a lista em arquivos menores.`,
      );
    const rows = parseCsvRows(input.csv);
    if (!rows.length)
      throw new WaAgentModeError(
        "empty_import",
        "O arquivo de importação está vazio. Envie um CSV com cabeçalho e linhas de contatos.",
      );
    const header = (rows[0] ?? []).map((cell) => cell.trim().toLowerCase());
    const column = (names: string[]): number => header.findIndex((cell) => names.includes(cell));
    const phoneIndex = column(["phone", "telefone", "numero", "número", "whatsapp", "celular"]);
    if (phoneIndex < 0)
      throw new WaAgentModeError(
        "missing_phone_column",
        "A importação precisa de uma coluna de telefone (phone, telefone ou whatsapp) no cabeçalho do CSV.",
      );
    const nameIndex = column(["name", "nome"]);
    const companyIndex = column(["company", "empresa"]);
    const cityIndex = column(["city", "cidade"]);
    const segmentIndex = column(["segment", "segmento", "ramo"]);
    const emailIndex = column(["email", "e-mail"]);
    const optInIndex = column(["opt_in", "optin", "opt-in", "consentimento", "consent", "autorizou"]);
    // Consent is never granted by free text alone: either the row carries an
    // explicit opt-in column value (sim/yes/true/1/autorizado), or the
    // importer confirms with an explicit "confirmado:"/"confirmed:" prefix
    // on optInSource. A plain source label records no consent.
    const confirmedSource = /^\s*(confirmado|confirmed)\s*[:-]\s*(.+)$/i.exec(input.optInSource ?? "");
    const explicitYes = /^(sim|yes|true|1|autorizado|autorizou|opt[_ -]?in)$/i;
    const created: WaContact[] = [];
    const duplicates: string[] = [];
    const invalid: Array<{ line: number; reason: string }> = [];
    const warnings: string[] = [];
    const seen = new Set<string>();
    const dataRows = rows.slice(1);
    if (dataRows.length > WA_AGENT_MODE_LIMITS.contacts) {
      invalid.push({ line: WA_AGENT_MODE_LIMITS.contacts + 2, reason: "too_many_rows" });
      warnings.push(
        `A importação aceita no máximo ${WA_AGENT_MODE_LIMITS.contacts} linhas por arquivo; as linhas excedentes foram ignoradas.`,
      );
    }
    dataRows.slice(0, WA_AGENT_MODE_LIMITS.contacts).forEach((cells, index) => {
      const line = index + 2;
      if (cells.some((cell) => cell.length > WA_AGENT_MODE_LIMITS.notes)) {
        invalid.push({ line, reason: "field_too_long" });
        return;
      }
      let phone: string;
      try {
        phone = normalizePhone(cells[phoneIndex] ?? "");
      } catch {
        invalid.push({ line, reason: "invalid_phone" });
        return;
      }
      if (seen.has(phone)) {
        duplicates.push(phone);
        return;
      }
      seen.add(phone);
      const existing = this.contactByPhone(input.agentId, input.connectionId, phone);
      if (existing) {
        duplicates.push(phone);
        if (input.ownerAuthorization) this.#applyOwnerAuthorization(existing, input.ownerAuthorization);
        return;
      }
      const rowOptIn = optInIndex >= 0 && explicitYes.test((cells[optInIndex] ?? "").trim());
      const granted = rowOptIn || confirmedSource !== null;
      if (isBrazilLandline(phone))
        warnings.push(`Linha ${line}: ${phone} parece telefone fixo (8 dígitos); provavelmente não tem WhatsApp.`);
      created.push(
        this.upsertContact({
          connectionId: input.connectionId,
          agentId: input.agentId,
          phone,
          name: nameIndex >= 0 ? cells[nameIndex] || null : null,
          company: companyIndex >= 0 ? cells[companyIndex] || null : null,
          city: cityIndex >= 0 ? cells[cityIndex] || null : null,
          segment: segmentIndex >= 0 ? cells[segmentIndex] || null : null,
          email: emailIndex >= 0 ? cells[emailIndex] || null : null,
          pipelineId: input.pipelineId ?? null,
          stageId: input.stageId ?? null,
          optInStatus: granted ? "granted" : "unknown",
          optInSource: granted
            ? (confirmedSource?.[2]?.trim() ??
              cleanLabel(input.optInSource, WA_AGENT_MODE_LIMITS.source) ??
              "csv_opt_in_column")
            : null,
          ownerAuthorization: input.ownerAuthorization ?? null,
          source: "csv",
          prospect: false,
        }),
      );
    });
    if (input.optInSource && !confirmedSource && optInIndex < 0)
      warnings.push(
        "A fonte de opt-in informada não confirma consentimento sozinha: os contatos entraram sem consentimento registrado. Use uma coluna opt_in com 'sim' por linha, ou confirme com o prefixo 'confirmado:' na fonte.",
      );
    this.#activity({
      connectionId: input.connectionId,
      agentId: input.agentId,
      kind: "contacts_imported",
      detail: { source: "csv", created: created.length, duplicates: duplicates.length, invalid: invalid.length },
    });
    return { created, duplicates, invalid, warnings };
  }

  importContactsList(input: {
    connectionId: string;
    agentId: string;
    contacts: Array<{
      name?: string | null;
      phone: string;
      company?: string | null;
      city?: string | null;
      segment?: string | null;
      email?: string | null;
      notes?: string | null;
    }>;
    objective?: string | null;
    authorization?: WaOwnerAuthorization | null;
    sourceAgentId?: string | null;
    sourceThreadId?: string | null;
    pipelineId?: string | null;
    stageId?: string | null;
  }): {
    created: WaContact[];
    existing: WaContact[];
    duplicates: string[];
    invalid: Array<{ index: number; phone: string; reason: string }>;
    optedOut: WaContact[];
    authorized: WaContact[];
    warnings: string[];
  } {
    this.#requireOwner(input.connectionId, input.agentId);
    const created: WaContact[] = [];
    const existing: WaContact[] = [];
    const duplicates: string[] = [];
    const invalid: Array<{ index: number; phone: string; reason: string }> = [];
    const optedOut: WaContact[] = [];
    const authorized: WaContact[] = [];
    const warnings: string[] = [];
    const seen = new Set<string>();
    input.contacts.forEach((entry, index) => {
      let phone: string;
      try {
        phone = normalizePhone(entry.phone);
      } catch {
        invalid.push({ index, phone: entry.phone, reason: "invalid_phone" });
        return;
      }
      if (seen.has(phone)) {
        duplicates.push(phone);
        return;
      }
      seen.add(phone);
      const before = this.contactByPhone(input.agentId, input.connectionId, phone);
      const contact = this.upsertContact({
        connectionId: input.connectionId,
        agentId: input.agentId,
        phone,
        name: entry.name ?? null,
        company: entry.company ?? null,
        city: entry.city ?? null,
        segment: entry.segment ?? null,
        email: entry.email ?? null,
        pipelineId: input.pipelineId ?? null,
        stageId: input.stageId ?? null,
        ownerAuthorization: input.authorization ?? null,
        source: "import",
        prospect: true,
      });
      if (before) existing.push(contact);
      else created.push(contact);
      if (contact.optInStatus === "opted_out" || contact.optInStatus === "denied" || contact.blocked) {
        optedOut.push(contact);
      } else if (input.authorization && contact.ownerAuthorizedAt !== null) {
        authorized.push(contact);
      }
      if (isBrazilLandline(phone))
        warnings.push(`${phone}: parece telefone fixo (8 dígitos); provavelmente não tem WhatsApp.`);
      const cross = this.crossConnectionState(phone, input.connectionId);
      if (cross.pendingJobs > 0 || cross.activeConversations > 0) {
        warnings.push(
          `${phone}: já existe ${cross.pendingJobs > 0 ? "mensagem pendente" : "conversa ativa"} em outra conexão controlada por agente; não aborde ao mesmo tempo.`,
        );
      }
      if (entry.notes?.trim()) {
        this.addMemory({
          agentId: input.agentId,
          connectionId: input.connectionId,
          contactId: contact.contactId,
          kind: "note",
          content: entry.notes.trim(),
        });
      }
    });
    this.#activity({
      connectionId: input.connectionId,
      agentId: input.agentId,
      kind: "contacts_list_imported",
      detail: {
        sourceAgentId: input.sourceAgentId ?? null,
        sourceThreadId: input.sourceThreadId ?? null,
        objective: input.objective?.slice(0, 200) ?? null,
        received: input.contacts.length,
        created: created.length,
        existing: existing.length,
        duplicates: duplicates.length,
        invalid: invalid.length,
        optedOut: optedOut.length,
        authorized: authorized.length,
        authorizationSource: input.authorization?.source ?? null,
      },
    });
    return { created, existing, duplicates, invalid, optedOut, authorized, warnings };
  }

  operationReport(input: {
    agentId: string;
    connectionId?: string;
    campaignId?: string;
    since?: string;
    until?: string;
  }): Record<string, unknown> {
    const since = input.since ?? "1970-01-01T00:00:00.000Z";
    const until = input.until ?? "9999-12-31T23:59:59.999Z";
    const scope = input.connectionId ? "AND connection_id = ?" : "";
    const scopeParams = input.connectionId ? [input.connectionId] : [];
    const count = (sql: string, params: Array<string | number>): number => {
      const row = databaseRow(this.#db.prepare(sql).get(...params));
      return row ? num(row, "total") : 0;
    };
    const campaignScope = input.campaignId ? "AND campaign_id = ?" : "";
    const campaignParams = input.campaignId ? [input.campaignId] : [];
    const contacted = count(
      `SELECT count(DISTINCT contact_id) AS total FROM wa_send_jobs
       WHERE agent_id = ? ${scope} ${campaignScope} AND status = 'sent' AND sent_at >= ? AND sent_at <= ?`,
      [input.agentId, ...scopeParams, ...campaignParams, since, until],
    );
    // Replied means an inbound message after a sent job. last_message_at is
    // also written on outbound sends, so it only counts as legacy inbound
    // evidence when it is strictly after every sent job of the contact.
    const replied = count(
      `SELECT count(DISTINCT c.contact_id) AS total FROM wa_contacts c
       WHERE c.agent_id = ? ${input.connectionId ? "AND c.connection_id = ?" : ""}
         AND EXISTS (SELECT 1 FROM wa_send_jobs j
                     WHERE j.contact_id = c.contact_id AND j.agent_id = ?
                       ${input.connectionId ? "AND j.connection_id = ?" : ""} ${campaignScope}
                       AND j.status = 'sent' AND j.sent_at >= ? AND j.sent_at <= ?
                       AND (EXISTS (SELECT 1 FROM wa_activity a
                                    WHERE a.contact_id = c.contact_id AND a.kind = 'inbound_message'
                                      AND a.created_at >= j.sent_at AND a.created_at <= ?)
                            OR (c.last_message_at IS NOT NULL AND c.last_message_at > j.sent_at
                                AND c.last_message_at <= ?
                                AND NOT EXISTS (SELECT 1 FROM wa_send_jobs o
                                                WHERE o.contact_id = c.contact_id AND o.status = 'sent'
                                                  AND o.sent_at >= c.last_message_at))))`,
      [input.agentId, ...scopeParams, input.agentId, ...scopeParams, ...campaignParams, since, until, until, until],
    );
    const optOuts = count(
      `SELECT count(*) AS total FROM wa_consent_events
       WHERE agent_id = ? ${scope} AND kind = 'opt_out' AND created_at >= ? AND created_at <= ?`,
      [input.agentId, ...scopeParams, since, until],
    );
    const failures = count(
      `SELECT count(*) AS total FROM wa_send_jobs
       WHERE agent_id = ? ${scope} ${campaignScope} AND status IN ('failed', 'uncertain')
         AND updated_at >= ? AND updated_at <= ?`,
      [input.agentId, ...scopeParams, ...campaignParams, since, until],
    );
    const pendingApproval = count(
      `SELECT count(*) AS total FROM wa_send_jobs
       WHERE agent_id = ? ${scope} ${campaignScope} AND status = 'awaiting_approval'`,
      [input.agentId, ...scopeParams, ...campaignParams],
    );
    const queued = count(
      `SELECT count(*) AS total FROM wa_send_jobs
       WHERE agent_id = ? ${scope} ${campaignScope} AND status IN ('queued', 'sending')`,
      [input.agentId, ...scopeParams, ...campaignParams],
    );
    const stageRows = databaseRows(
      this.#db
        .prepare(
          `SELECT coalesce(s.name, 'sem etapa') AS stage, count(*) AS total
           FROM wa_contacts c LEFT JOIN wa_pipeline_stages s ON s.stage_id = c.stage_id
           WHERE c.agent_id = ? AND c.prospect = 0 ${input.connectionId ? "AND c.connection_id = ?" : ""}
           GROUP BY stage ORDER BY total DESC`,
        )
        .all(input.agentId, ...scopeParams),
    );
    const objectionRows = databaseRows(
      this.#db
        .prepare(
          `SELECT content, created_at AS createdAt FROM wa_contact_memories
           WHERE agent_id = ? ${scope} AND kind = 'objection' AND created_at >= ? AND created_at <= ?
           ORDER BY created_at DESC LIMIT 20`,
        )
        .all(input.agentId, ...scopeParams, since, until),
    );
    const interestMemories = count(
      `SELECT count(*) AS total FROM wa_contact_memories
       WHERE agent_id = ? ${scope} AND kind IN ('interest', 'need') AND created_at >= ? AND created_at <= ?`,
      [input.agentId, ...scopeParams, since, until],
    );
    return {
      agentId: input.agentId,
      connectionId: input.connectionId ?? null,
      campaignId: input.campaignId ?? null,
      since: input.since ?? null,
      until: input.until ?? null,
      contacted,
      replied,
      interestSignals: interestMemories,
      optOuts,
      failures,
      pendingApproval,
      queued,
      byStage: Object.fromEntries(stageRows.map((row) => [text(row, "stage"), num(row, "total")])),
      objections: objectionRows.map((row) => ({
        content: text(row, "content").slice(0, 300),
        createdAt: text(row, "createdAt"),
      })),
      campaignStats: input.campaignId ? this.campaignStats(input.campaignId) : null,
    };
  }

  /**
   * Conversation of one contact, scoped to its agent/connection: persisted
   * WhatsApp history (inbound and outbound, kept 90 days by the archive)
   * merged with this contact's send jobs, so queued/awaiting messages show
   * with their status and a sent job already in history is not duplicated.
   */
  listMessages(input: {
    agentId: string;
    connectionId: string;
    contactId: string;
    limit?: number;
  }): WaContactMessage[] {
    const contact = this.scopedContact(input.agentId, input.connectionId, input.contactId);
    const limit = clamp(input.limit ?? 100, 1, 500);
    const forms = whatsAppNumberForms(contact.phone);
    const jids = [
      ...new Set([...forms.map((form) => `${form}@s.whatsapp.net`), ...(contact.jid ? [contact.jid] : [])]),
    ];
    const messages: WaContactMessage[] = [];
    try {
      const rows = databaseRows(
        this.#db
          .prepare(
            `SELECT message_id, author_id, author_name, text, sent_at FROM projection_messaging_history
             WHERE connection_id = ? AND platform_channel_id IN (${jids.map(() => "?").join(", ")})
             ORDER BY sent_at DESC, seq DESC LIMIT ${limit}`,
          )
          .all(input.connectionId, ...jids),
      );
      for (const row of rows) {
        const authorDigits = text(row, "author_id").split("@")[0]?.replace(/\D/g, "") ?? "";
        messages.push({
          messageId: text(row, "message_id"),
          direction: forms.includes(authorDigits) ? "inbound" : "outbound",
          text: truncateWaText(text(row, "text"), WA_AGENT_MODE_LIMITS.body),
          sentAt: text(row, "sent_at"),
          status: null,
          authorName: cleanLabel(nullableText(row, "author_name"), WA_AGENT_MODE_LIMITS.name),
        });
      }
    } catch {
      // History table absent (older schema): jobs below still show.
    }
    const normalize = (value: string): string => value.trim().replace(/\s+/g, " ").toLowerCase();
    for (const job of this.listJobs({ contactId: input.contactId, limit: 500 })) {
      if (job.status === "cancelled") continue;
      const at = job.sentAt ?? job.createdAt;
      const inHistory = messages.some(
        (message) =>
          message.direction === "outbound" &&
          normalize(message.text) === normalize(job.body) &&
          Math.abs(Date.parse(message.sentAt) - Date.parse(at)) <= 10 * 60_000,
      );
      if (inHistory) continue;
      messages.push({
        messageId: job.jobId,
        direction: "outbound",
        text: job.body,
        sentAt: at,
        status: job.status,
        authorName: null,
      });
    }
    return messages
      .sort((a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt) || a.messageId.localeCompare(b.messageId))
      .slice(-limit);
  }

  listActivity(filter: { agentId?: string; connectionId?: string; contactId?: string; limit?: number }): WaActivity[] {
    const clauses: string[] = [];
    const params: string[] = [];
    if (filter.agentId) {
      clauses.push("agent_id = ?");
      params.push(filter.agentId);
    }
    if (filter.connectionId) {
      clauses.push("connection_id = ?");
      params.push(filter.connectionId);
    }
    if (filter.contactId) {
      clauses.push("contact_id = ?");
      params.push(filter.contactId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    return databaseRows(
      this.#db
        .prepare(
          `SELECT * FROM wa_activity ${where} ORDER BY created_at DESC LIMIT ${clamp(filter.limit ?? 200, 1, 2000)}`,
        )
        .all(...params),
    ).map((row) => {
      let detail: Record<string, string | number | boolean | null> = {};
      try {
        const parsed: unknown = JSON.parse(text(row, "detail_json"));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
          detail = parsed as Record<string, string | number | boolean | null>;
      } catch {
        detail = {};
      }
      const kind = text(row, "kind");
      const entries = Object.entries(detail).slice(0, 32);
      return {
        activityId: text(row, "activity_id"),
        connectionId: text(row, "connection_id"),
        agentId: text(row, "agent_id"),
        contactId: nullableText(row, "contact_id"),
        campaignId: nullableText(row, "campaign_id"),
        kind: /^[a-z][a-z0-9_]{0,63}$/u.test(kind) ? kind : "unknown_activity",
        detail:
          JSON.stringify(Object.fromEntries(entries)).length <= WA_AGENT_MODE_LIMITS.notes
            ? Object.fromEntries(entries)
            : {},
        createdAt: text(row, "created_at"),
      };
    });
  }

  overview(agentId?: string): Record<string, number> {
    const scope = agentId ? "WHERE agent_id = ?" : "";
    const params = agentId ? [agentId] : [];
    const count = (table: string, extra = ""): number => {
      const row = databaseRow(
        this.#db.prepare(`SELECT count(*) AS total FROM ${table} ${scope} ${extra}`).get(...params),
      );
      return row ? num(row, "total") : 0;
    };
    return {
      connections: count("wa_connection_agents"),
      contacts: count("wa_contacts", agentId ? "AND prospect = 0" : "WHERE prospect = 0"),
      optedOutContacts: count(
        "wa_contacts",
        agentId
          ? "AND prospect = 0 AND opt_in_status = 'opted_out'"
          : "WHERE prospect = 0 AND opt_in_status = 'opted_out'",
      ),
      campaigns: count("wa_campaigns"),
      queuedJobs: count("wa_send_jobs", agentId ? "AND status = 'queued'" : "WHERE status = 'queued'"),
      awaitingApprovalJobs: count(
        "wa_send_jobs",
        agentId ? "AND status = 'awaiting_approval'" : "WHERE status = 'awaiting_approval'",
      ),
      sentJobs: count("wa_send_jobs", agentId ? "AND status = 'sent'" : "WHERE status = 'sent'"),
      failedJobs: count("wa_send_jobs", agentId ? "AND status = 'failed'" : "WHERE status = 'failed'"),
    };
  }
}

export function deleteWaAgentData(db: DatabaseSync, agentId: string): void {
  const exists = (table: string): boolean =>
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !== undefined;
  if (!exists("wa_contacts")) return;
  const run = (sql: string): void => {
    db.prepare(sql).run(agentId);
  };
  if (exists("wa_campaign_recipients")) {
    run(
      `DELETE FROM wa_campaign_recipients WHERE campaign_id IN (SELECT campaign_id FROM wa_campaigns WHERE agent_id = ?)
       OR contact_id IN (SELECT contact_id FROM wa_contacts WHERE agent_id = ?)`,
    );
  }
  if (exists("wa_send_jobs")) run("DELETE FROM wa_send_jobs WHERE agent_id = ?");
  if (exists("wa_activity")) run("DELETE FROM wa_activity WHERE agent_id = ?");
  if (exists("wa_consent_events")) run("DELETE FROM wa_consent_events WHERE agent_id = ?");
  if (exists("wa_contact_memories")) run("DELETE FROM wa_contact_memories WHERE agent_id = ?");
  if (exists("wa_campaigns")) run("DELETE FROM wa_campaigns WHERE agent_id = ?");
  run("DELETE FROM wa_contacts WHERE agent_id = ?");
  if (exists("wa_pipelines")) run("DELETE FROM wa_pipelines WHERE agent_id = ?");
  if (exists("wa_connection_agents")) run("DELETE FROM wa_connection_agents WHERE agent_id = ?");
}
