import { WA_AGENT_MODE_LIMITS } from "@openbot/contracts/ipc";
import type { AppTextKey, AppTranslate } from "@openbot/i18n";
import { Badge, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@openbot/ui";
import { createSignal, createUniqueId, onCleanup } from "solid-js";
import { useText } from "../../text";
import type {
  WaCampaignStatus,
  WaContact,
  WaJobStatus,
  WaMemoryKind,
  WaMode,
  WaOptInStatus,
  WaPipelineKind,
} from "./wa-model";

export const WA_MODE_KEY = {
  automatic: "crm.wa.mode.automatic",
  assisted: "crm.wa.mode.assisted",
  manual: "crm.wa.mode.manual",
} as const satisfies Record<WaMode, AppTextKey>;

export const WA_OPT_IN_KEY = {
  unknown: "crm.wa.optIn.unknown",
  granted: "crm.wa.optIn.granted",
  denied: "crm.wa.optIn.denied",
  opted_out: "crm.wa.optIn.optedOut",
} as const satisfies Record<WaOptInStatus, AppTextKey>;

export function waConsentKey(
  contact: Pick<WaContact, "optInStatus" | "ownerAuthorizedAt">,
  connection?: { mode: WaMode; allowProactive: boolean } | null,
): AppTextKey {
  if (contact.optInStatus === "opted_out") return "crm.wa.optIn.optedOut";
  if (contact.optInStatus === "denied") return "crm.wa.optIn.denied";
  if (contact.optInStatus === "granted") return "crm.wa.optIn.granted";
  if (contact.ownerAuthorizedAt) return "crm.wa.optIn.ownerAuthorized";
  if (connection?.mode === "automatic" && connection.allowProactive) return "crm.wa.optIn.ownerAuthorized";
  return "crm.wa.optIn.unknown";
}

export function waOwnerAuthorized(contact: Pick<WaContact, "ownerAuthorizedAt">): boolean {
  return Boolean(contact.ownerAuthorizedAt);
}

export const WA_JOB_KEY = {
  awaiting_approval: "crm.wa.job.awaitingApproval",
  queued: "crm.wa.job.queued",
  sending: "crm.wa.job.sending",
  sent: "crm.wa.job.sent",
  failed: "crm.wa.job.failed",
  cancelled: "crm.wa.job.cancelled",
  uncertain: "crm.wa.job.uncertain",
} as const satisfies Record<WaJobStatus, AppTextKey>;

export const WA_CAMPAIGN_KEY = {
  draft: "crm.wa.campaign.status.draft",
  running: "crm.wa.campaign.status.running",
  paused: "crm.wa.campaign.status.paused",
  completed: "crm.wa.campaign.status.completed",
  cancelled: "crm.wa.campaign.status.cancelled",
} as const satisfies Record<WaCampaignStatus, AppTextKey>;

export const WA_MEMORY_KEY = {
  fact: "crm.wa.memory.kind.fact",
  interest: "crm.wa.memory.kind.interest",
  need: "crm.wa.memory.kind.need",
  objection: "crm.wa.memory.kind.objection",
  preference: "crm.wa.memory.kind.preference",
  note: "crm.wa.memory.kind.note",
  decision: "crm.wa.memory.kind.decision",
  summary: "crm.wa.memory.kind.summary",
} as const satisfies Record<WaMemoryKind, AppTextKey>;

export const WA_PIPELINE_KIND_KEY = {
  sales: "crm.wa.pipeline.kind.sales",
  support: "crm.wa.pipeline.kind.support",
  relationship: "crm.wa.pipeline.kind.relationship",
  custom: "crm.wa.pipeline.kind.custom",
} as const satisfies Record<WaPipelineKind, AppTextKey>;

export function waInitials(name: string | null, phone: string): string {
  const source = (name ?? "").trim();
  if (source) {
    const parts = source.split(/\s+/u).filter(Boolean);
    const first = parts[0]?.[0] ?? "";
    const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
    return (first + last).toUpperCase();
  }
  const digits = phone.replace(/\D/gu, "");
  return digits.slice(-2) || "?";
}

export function waWaitMinutes(notBefore: string, nowMs: number): number {
  return Math.ceil((Date.parse(notBefore) - nowMs) / 60_000);
}

export function WaWaitingBadge(props: { notBefore: string }) {
  const { t, format } = useText();
  const [nowMs, setNowMs] = createSignal(Date.now());
  const timer = setInterval(() => setNowMs(Date.now()), 5_000);
  onCleanup(() => clearInterval(timer));
  const label = () => {
    const minutes = waWaitMinutes(props.notBefore, nowMs());
    if (minutes <= 0) return t("crm.wa.job.waitingNow");
    if (minutes === 1) return t("crm.wa.job.waitingUnderMinute");
    return t("crm.wa.job.waitingMinutes", { minutes: format.number(minutes) });
  };
  return <Badge variant="outline">{label()}</Badge>;
}

export function WaSelect<T extends string>(props: {
  label: string;
  options: readonly T[];
  value: T;
  text: (value: T) => string;
  onChange: (value: T) => void;
  class?: string;
}) {
  const labelId = createUniqueId();
  const options = () => [...props.options];
  return (
    <div class={props.class ? `wa-field ${props.class}` : "wa-field"}>
      <span class="ui-label" id={labelId}>
        {props.label}
      </span>
      <Select<T>
        options={options()}
        value={props.value}
        onChange={(next) => {
          if (next && next !== props.value) props.onChange(next);
        }}
        itemComponent={(item) => <SelectItem item={item.item}>{props.text(item.item.rawValue)}</SelectItem>}
      >
        <SelectTrigger size="sm" class="wa-select" aria-labelledby={labelId}>
          <SelectValue<T>>{() => props.text(props.value)}</SelectValue>
        </SelectTrigger>
        <SelectContent />
      </Select>
    </div>
  );
}

export const WA_LIMITS = WA_AGENT_MODE_LIMITS;

export function waTooLong(t: AppTranslate, field: string, value: string, limit: number): string | undefined {
  return value.length > limit ? t("crm.wa.field.tooLong", { field, limit }) : undefined;
}
