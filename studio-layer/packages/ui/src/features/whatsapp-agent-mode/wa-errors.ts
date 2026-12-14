import type { AppTextKey } from "@openbot/i18n";

/**
 * Stable error codes from the WhatsApp Agent Mode layer (wa-store,
 * whatsapp-agent-tools, dispatcher job reasons). The UI maps each code to an
 * orientative message; the code itself stays visible for support/debug.
 * Unknown free-text errors are never shown raw (they can carry English
 * internals or secrets) — only the fallback plus a snake_case code if present.
 */
export const WA_ERROR_KEY: Record<string, AppTextKey> = {
  contact_missing: "crm.wa.error.contactMissing",
  contact_sending: "crm.wa.error.contactSending",
  contact_prospect: "crm.wa.error.contactProspect",
  invalid_delete_contacts: "crm.wa.error.invalidDeleteContacts",
  contact_out_of_scope: "crm.wa.error.contactOutOfScope",
  connection_out_of_scope: "crm.wa.error.connectionOutOfScope",
  campaign_out_of_scope: "crm.wa.error.campaignOutOfScope",
  connection_required: "crm.wa.error.connectionRequired",
  no_agent_mode_connection: "crm.wa.error.noAgentModeConnection",
  connection_not_in_agent_mode: "crm.wa.error.connectionNotInAgentMode",
  connection_owned_by_other_agent: "crm.wa.error.connectionOwnedByOtherAgent",
  connection_not_legacy_whatsapp: "crm.wa.error.connectionNotLegacyWhatsapp",
  consent_required: "crm.wa.error.consentRequired",
  manual_mode: "crm.wa.error.manualMode",
  contact_opted_out: "crm.wa.error.contactOptedOut",
  opt_out: "crm.wa.error.contactOptedOut",
  contact_blocked: "crm.wa.error.contactBlocked",
  blocked: "crm.wa.error.contactBlocked",
  contact_paused: "crm.wa.error.contactPaused",
  contact_not_sendable: "crm.wa.error.contactNotSendable",
  approval_blocked_by_contact_state: "crm.wa.error.contactNotSendable",
  invalid_phone: "crm.wa.error.invalidPhone",
  proactive_disabled: "crm.wa.error.proactiveDisabled",
  daily_limit: "crm.wa.error.dailyLimit",
  invalid_typing_range: "crm.wa.error.invalidTypingRange",
  invalid_interval_range: "crm.wa.error.invalidIntervalRange",
  job_missing: "crm.wa.error.jobMissing",
  job_not_awaiting_approval: "crm.wa.error.jobNotAwaitingApproval",
  pipeline_missing: "crm.wa.error.pipelineMissing",
  stage_missing: "crm.wa.error.stageMissing",
  invalid_stage_order: "crm.wa.error.invalidStageOrder",
  campaign_missing: "crm.wa.error.campaignMissing",
  invalid_campaign_transition: "crm.wa.error.invalidCampaignTransition",
  campaign_approval_required: "crm.wa.error.campaignApprovalRequired",
  empty_import: "crm.wa.error.emptyImport",
  missing_phone_column: "crm.wa.error.missingPhoneColumn",
  followup_in_past: "crm.wa.error.followupInPast",
  cancelled_by_user: "crm.wa.error.cancelledByUser",
  campaign_paused: "crm.wa.error.campaignPaused",
  campaign_cancelled: "crm.wa.error.campaignCancelled",
  send_blocked_at_dispatch: "crm.wa.error.sendBlockedAtDispatch",
  interrupted_before_confirmation: "crm.wa.error.interruptedBeforeConfirmation",
  cross_connection_pending: "crm.wa.error.crossConnectionPending",
  invalid_send_window: "crm.wa.error.invalidSendWindow",
  invalid_send_target: "crm.wa.error.invalidSendTarget",
  invalid_stage_target: "crm.wa.error.invalidStageTarget",
  whatsapp_connection_gone: "crm.wa.error.connectionGone",
  "whatsapp_connection_not-running": "crm.wa.error.connectionNotRunning",
  whatsapp_connection_refused: "crm.wa.error.connectionRefused",
  whatsapp_connection_unknown: "crm.wa.error.connectionUnknown",
  whatsapp_post_unconfirmed: "crm.wa.error.postUnconfirmed",
  post_failed_unknown: "crm.wa.error.postFailedUnknown",
  place_not_allowed: "crm.wa.error.placeNotAllowed",
  agent_cannot_loosen_brake: "crm.wa.error.agentCannotLoosenBrake",
  invalid_stage_name: "crm.wa.error.invalidStageName",
  too_many_stages: "crm.wa.error.tooManyStages",
  idempotency_key_out_of_scope: "crm.wa.error.idempotencyOutOfScope",
};

const CODE_SUFFIX = /\[([a-z][a-z0-9_]*)\]\s*$/u;
const BARE_CODE = /^[a-z][a-z0-9_]*$/u;

function rawText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return "";
}

/** Extracts a stable wa_* error code from an IPC error, job lastError, or reason string. */
export function waErrorCode(error: unknown): string | null {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && BARE_CODE.test(code)) return code;
  }
  const text = rawText(error).trim();
  const suffix = CODE_SUFFIX.exec(text);
  if (suffix?.[1]) return suffix[1];
  if (BARE_CODE.test(text)) return text;
  // Electron IPC wraps handler errors; a known code may appear anywhere.
  for (const code of Object.keys(WA_ERROR_KEY)) {
    if (text.includes(code)) return code;
  }
  return null;
}

type Translate = (key: AppTextKey, values?: Record<string, string | number>) => string;

/**
 * Orientative localized message for a wa_* error. Falls back to the caller's
 * generic message; appends the stable code when one is known.
 */
const INVALID_REQUEST = /Invalid WhatsApp Agent Mode\b[^.]*\brequest\./u;

export function waErrorMessage(t: Translate, error: unknown, fallback: string): string {
  if (INVALID_REQUEST.test(rawText(error))) return t("crm.wa.error.invalidRequest");
  const code = waErrorCode(error);
  const key = code ? WA_ERROR_KEY[code] : undefined;
  const message = key ? t(key) : fallback;
  return code ? `${message} [${code}]` : message;
}

/** Job `lastError` / activity detail error: same mapping, never raw free text. */
export function waLastErrorMessage(t: Translate, lastError: string | null): string | null {
  if (!lastError) return null;
  return waErrorMessage(t, lastError, t("crm.wa.error.unknown"));
}
