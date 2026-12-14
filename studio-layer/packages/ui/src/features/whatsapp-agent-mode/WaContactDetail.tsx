import type { AppTextKey } from "@openbot/i18n";
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  IconButton,
  Input,
  SwitchField,
  Textarea,
  Trash2,
  toast,
  X,
} from "@openbot/ui";
import { createEffect, createSignal, createStore, For, onCleanup, Show, untrack } from "solid-js";
import { useText } from "../../text";
import type { CrmAgent } from "../crm/crm-model";
import { waErrorMessage, waLastErrorMessage } from "./wa-errors";
import {
  WA_MEMORY_KINDS,
  WA_MODES,
  type WaActivity,
  type WaConnectionAgent,
  type WaContact,
  type WaContactMemory,
  type WaContactMessage,
  type WaCrmProps,
  type WaMemoryKind,
  type WaMode,
  type WaSendJob,
  waEffectiveMode,
} from "./wa-model";
import {
  WA_JOB_KEY,
  WA_LIMITS,
  WA_MEMORY_KEY,
  WA_MODE_KEY,
  WaSelect,
  WaWaitingBadge,
  waConsentKey,
  waInitials,
  waOwnerAuthorized,
  waTooLong,
} from "./wa-parts";

const ACTIVITY_KIND_KEY: Record<string, AppTextKey> = {
  connection_agent_changed: "crm.wa.activity.kind.connectionAgentChanged",
  contact_created: "crm.wa.activity.kind.contactCreated",
  contact_deleted: "crm.wa.activity.kind.contactDeleted",
  consent_opt_in: "crm.wa.activity.kind.consentOptIn",
  consent_opt_out: "crm.wa.activity.kind.consentOptOut",
  consent_block: "crm.wa.activity.kind.consentBlock",
  consent_unblock: "crm.wa.activity.kind.consentUnblock",
  consent_owner_authorization: "crm.wa.activity.kind.consentOwnerAuthorization",
  consent_owner_authorization_revoked: "crm.wa.activity.kind.consentOwnerAuthorizationRevoked",
  send_queued: "crm.wa.activity.kind.sendQueued",
  send_awaiting_approval: "crm.wa.activity.kind.sendAwaitingApproval",
  send_sent: "crm.wa.activity.kind.sendSent",
  send_failed: "crm.wa.activity.kind.sendFailed",
  send_cancelled: "crm.wa.activity.kind.sendCancelled",
  send_uncertain: "crm.wa.activity.kind.sendUncertain",
  contact_stage_changed: "crm.wa.activity.kind.contactStageChanged",
  campaign_created: "crm.wa.activity.kind.campaignCreated",
  campaign_draft: "crm.wa.activity.kind.campaignDraft",
  campaign_running: "crm.wa.activity.kind.campaignRunning",
  campaign_paused: "crm.wa.activity.kind.campaignPaused",
  campaign_completed: "crm.wa.activity.kind.campaignCompleted",
  campaign_cancelled: "crm.wa.activity.kind.campaignCancelled",
  contact_transferred: "crm.wa.activity.kind.contactTransferred",
  transfer_requested: "crm.wa.activity.kind.transferRequested",
  transfer_completed: "crm.wa.activity.kind.contactTransferred",
  handoff_requested: "crm.wa.activity.kind.transferRequested",
  handoff_completed: "crm.wa.activity.kind.handoff",
  human_takeover: "crm.wa.activity.kind.contactTransferred",
  followup_scheduled: "crm.wa.activity.kind.followupScheduled",
  follow_up_scheduled: "crm.wa.activity.kind.followupScheduled",
  followup_completed: "crm.wa.activity.kind.followupCompleted",
  follow_up_completed: "crm.wa.activity.kind.followupCompleted",
  followup_cancelled: "crm.wa.activity.kind.followupCancelled",
  follow_up_cancelled: "crm.wa.activity.kind.followupCancelled",
  send_approved: "crm.wa.activity.kind.sendApproved",
  job_approved: "crm.wa.activity.kind.sendApproved",
  job_cancelled: "crm.wa.activity.kind.jobCancelled",
  contact_paused: "crm.wa.activity.kind.contactPaused",
  contact_resumed: "crm.wa.activity.kind.contactResumed",
  contact_updated: "crm.wa.activity.kind.contactUpdated",
  memory_added: "crm.wa.activity.kind.memoryAdded",
  inbound_message: "crm.wa.activity.kind.inboundMessage",
  outbound_message: "crm.wa.activity.kind.outboundMessage",
  robot_loop_paused: "crm.wa.activity.kind.autoPaused",
  bot_loop_paused: "crm.wa.activity.kind.autoPaused",
  auto_paused: "crm.wa.activity.kind.autoPaused",
};

/** Label for an audit kind; pattern fallback covers new backend kinds without showing raw English. */
function activityKindKey(kind: string): AppTextKey {
  const known = ACTIVITY_KIND_KEY[kind];
  if (known) return known;
  if (kind.includes("transfer") || kind.includes("handoff") || kind.includes("takeover"))
    return "crm.wa.activity.kind.handoff";
  if (kind.includes("followup") || kind.includes("follow_up")) return "crm.wa.activity.kind.followupScheduled";
  if (kind.includes("approv")) return "crm.wa.activity.kind.sendApproved";
  if (kind.includes("cancel")) return "crm.wa.activity.kind.jobCancelled";
  if (kind.includes("paus")) return "crm.wa.activity.kind.contactPaused";
  if (kind.includes("resum")) return "crm.wa.activity.kind.contactResumed";
  return "crm.wa.activity.kind.unknown";
}

function isTransferKind(kind: string): boolean {
  return kind.includes("transfer") || kind.includes("handoff") || kind.includes("takeover");
}

type ModeChoice = WaMode | "inherit";
const MODE_CHOICES: ModeChoice[] = ["inherit", ...WA_MODES];

interface DetailData {
  memories: WaContactMemory[];
  jobs: WaSendJob[];
  messages: WaContactMessage[];
  activity: WaActivity[];
  loading: boolean;
}

export function WaContactDetail(props: {
  whatsapp: WaCrmProps;
  agents: readonly CrmAgent[];
  contact: WaContact;
  onClose: () => void;
  onChanged: (contact: WaContact) => void;
  onDeleted?: (contact: WaContact) => void;
}) {
  const { t, format } = useText();
  const actions = () => props.whatsapp.actions;
  const [contact, setContact] = createSignal<WaContact>(untrack(() => props.contact));
  const [data, setData] = createStore<DetailData>({
    memories: [],
    jobs: [],
    messages: [],
    activity: [],
    loading: true,
  });
  const [busy, setBusy] = createSignal(false);
  const [owners, setOwners] = createSignal<WaConnectionAgent[]>([]);
  const [confirmDelete, setConfirmDelete] = createSignal(false);
  const [draft, setDraft] = createStore<{
    name: string;
    company: string;
    city: string;
    segment: string;
    email: string;
    summary: string;
    tags: string;
    message: string;
    proactive: boolean;
    memoryKind: WaMemoryKind;
    memory: string;
  }>({
    name: "",
    company: "",
    city: "",
    segment: "",
    email: "",
    summary: "",
    tags: "",
    message: "",
    proactive: false,
    memoryKind: "note",
    memory: "",
  });
  let run = 0;

  const syncDraft = (next: WaContact) => {
    setDraft((draft) => {
      draft.name = next.name ?? "";
      draft.company = next.company ?? "";
      draft.city = next.city ?? "";
      draft.segment = next.segment ?? "";
      draft.email = next.email ?? "";
      draft.summary = next.summary ?? "";
      draft.tags = next.tags.join(", ");
      draft.message = "";
      draft.proactive = false;
      draft.memoryKind = "note";
      draft.memory = "";
    });
  };

  const load = async (target: WaContact) => {
    const current = ++run;
    setData((draftData) => {
      draftData.loading = true;
    });
    const [memories, jobs, messages, activity] = await Promise.allSettled([
      actions().listMemories(target),
      actions().listJobs({ contactId: target.contactId, limit: 50 }),
      actions().listMessages(target, 100),
      actions().listActivity({ contactId: target.contactId, limit: 100 }),
    ]);
    if (current !== run) return;
    setData((draftData) => {
      if (memories.status === "fulfilled") draftData.memories = memories.value;
      if (jobs.status === "fulfilled") draftData.jobs = jobs.value;
      if (messages.status === "fulfilled") draftData.messages = messages.value;
      if (activity.status === "fulfilled") draftData.activity = activity.value;
      draftData.loading = false;
    });
    const failure = [memories, jobs, messages, activity].find((result) => result.status === "rejected");
    if (failure?.status === "rejected") toast.error(waErrorMessage(t, failure.reason, t("crm.wa.loadFailed")));
  };

  const refreshMode = async () => {
    try {
      const [nextOwners, contacts] = await Promise.all([
        actions().listConnectionAgents(),
        actions().listContacts({ agentId: contact().agentId, connectionId: contact().connectionId, limit: 1000 }),
      ]);
      setOwners(nextOwners);
      const fresh = contacts.find((entry) => entry.contactId === contact().contactId);
      if (fresh) setContact(fresh);
    } catch {}
  };
  const modeTimer = setInterval(() => {
    if (!document.hidden && !busy()) void refreshMode();
  }, 12_000);
  onCleanup(() => clearInterval(modeTimer));

  createEffect(
    () => props.contact.contactId,
    () => {
      const next = untrack(() => props.contact);
      setContact(next);
      syncDraft(next);
      void load(next);
      void refreshMode();
    },
  );

  const apply = async (action: () => Promise<WaContact>) => {
    if (busy()) return;
    setBusy(true);
    try {
      const next = await action();
      setContact(next);
      props.onChanged(next);
    } catch (error) {
      toast.error(waErrorMessage(t, error, t("crm.wa.actionFailed")));
    } finally {
      setBusy(false);
    }
  };

  const refresh = async (action: () => Promise<unknown>) => {
    if (busy()) return;
    setBusy(true);
    try {
      await action();
      await load(contact());
      props.onChanged(contact());
    } catch (error) {
      toast.error(waErrorMessage(t, error, t("crm.wa.actionFailed")));
    } finally {
      setBusy(false);
    }
  };

  const deleteContact = async () => {
    if (busy()) return;
    setBusy(true);
    try {
      const target = contact();
      await actions().deleteContacts([target]);
      setConfirmDelete(false);
      toast.success(t("crm.wa.contact.deleted", { count: 1 }));
      if (props.onDeleted) props.onDeleted(target);
      else props.onClose();
    } catch (error) {
      toast.error(waErrorMessage(t, error, t("crm.wa.actionFailed")));
    } finally {
      setBusy(false);
    }
  };

  const agentName = () => props.agents.find((agent) => agent.id === contact().agentId)?.name ?? contact().agentId;
  const connectionLabel = () =>
    props.whatsapp.connections.find((connection) => connection.connectionId === contact().connectionId)?.label ??
    contact().connectionId;
  const modeChoice = (): ModeChoice => contact().modeOverride ?? "inherit";
  const connectionOwner = () => owners().find((owner) => owner.connectionId === contact().connectionId);
  const connectionMode = () => connectionOwner()?.mode ?? null;
  const effectiveMode = () => {
    const mode = connectionMode();
    return mode ? waEffectiveMode(mode, contact().modeOverride) : null;
  };
  const parsedTags = () =>
    draft.tags
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
  const tagsError = () => {
    const tags = parsedTags();
    if (tags.length > WA_LIMITS.tags) return t("crm.wa.field.tooManyTags", { limit: WA_LIMITS.tags });
    const long = tags.find((tag) => tag.length > WA_LIMITS.tag);
    return long ? waTooLong(t, t("crm.wa.field.tags"), long, WA_LIMITS.tag) : undefined;
  };
  const editValid = () =>
    draft.name.trim().length <= WA_LIMITS.name &&
    draft.company.trim().length <= WA_LIMITS.name &&
    draft.city.trim().length <= WA_LIMITS.name &&
    draft.segment.trim().length <= WA_LIMITS.name &&
    draft.email.trim().length <= WA_LIMITS.text &&
    draft.summary.trim().length <= WA_LIMITS.notes &&
    tagsError() === undefined;
  const when = (value: string | null) =>
    value ? format.date(new Date(value), { dateStyle: "medium", timeStyle: "short" }) : t("crm.wa.never");

  return (
    <aside class="crm-side wa-detail" aria-label={t("crm.wa.detail.title")}>
      <div class="crm-side-head">
        <div class="wa-detail-head">
          <span class="wa-avatar" aria-hidden="true">
            {waInitials(contact().name, contact().phone)}
          </span>
          <div class="wa-detail-title">
            <h2 class="crm-side-title">{contact().name ?? contact().phone}</h2>
            <span class="wa-muted">{contact().phone}</span>
          </div>
        </div>
        <div class="wa-actions">
          <IconButton
            variant="ghost"
            label={t("crm.wa.contact.delete")}
            disabled={busy()}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 aria-hidden="true" />
          </IconButton>
          <IconButton variant="ghost" label={t("crm.panel.close")} onClick={props.onClose}>
            <X aria-hidden="true" />
          </IconButton>
        </div>
      </div>
      <div class="crm-side-body">
        <div class="wa-badges">
          <Badge
            variant={
              contact().optInStatus === "granted" ||
              waOwnerAuthorized(contact()) ||
              (connectionOwner()?.mode === "automatic" && connectionOwner()?.allowProactive)
                ? "secondary"
                : "outline"
            }
          >
            {t(waConsentKey(contact(), connectionOwner()))}
          </Badge>
          <Badge variant={effectiveMode() === "manual" ? "destructive" : "outline"}>
            {effectiveMode() ? t(WA_MODE_KEY[effectiveMode() as WaMode]) : t("crm.wa.mode.unknown")}
          </Badge>
          <Show when={contact().paused}>
            <Badge variant="outline">{t("crm.wa.contact.paused")}</Badge>
          </Show>
          <Show when={contact().blocked}>
            <Badge variant="destructive">{t("crm.wa.contact.blocked")}</Badge>
          </Show>
          <For each={contact().tags}>{(tag) => <Badge variant="outline">{tag}</Badge>}</For>
        </div>
        <Show when={contact().optInStatus === "opted_out" || contact().optInStatus === "denied"}>
          <p class="wa-warning" role="alert">
            {t("crm.wa.warning.optedOut")}
          </p>
        </Show>
        <Show when={contact().blocked}>
          <p class="wa-warning" role="alert">
            {t("crm.wa.warning.blocked")}
          </p>
        </Show>
        <Show when={contact().paused}>
          <p class="wa-warning" role="alert">
            {t("crm.wa.warning.paused")}
          </p>
        </Show>
        <Show when={contact().modeOverride === "manual"}>
          <p class="wa-warning" role="alert">
            {t("crm.wa.warning.manual")}
          </p>
        </Show>
        <Show
          when={
            contact().paused && data.activity.some((entry) => isTransferKind(entry.kind) || entry.kind.includes("loop"))
          }
        >
          <p class="wa-warning" role="alert">
            {t("crm.wa.warning.transferred")}
          </p>
        </Show>
        <dl class="crm-fields">
          <div class="crm-field">
            <dt>{t("crm.wa.field.agent")}</dt>
            <dd>
              <span class="crm-static">{agentName()}</span>
            </dd>
          </div>
          <div class="crm-field">
            <dt>{t("crm.wa.field.connection")}</dt>
            <dd>
              <span class="crm-static">{connectionLabel()}</span>
            </dd>
          </div>
          <div class="crm-field">
            <dt>{t("crm.wa.field.lastActivity")}</dt>
            <dd>
              <span class="crm-static">{when(contact().lastMessageAt)}</span>
            </dd>
          </div>
          <Show when={contact().city}>
            {(city) => (
              <div class="crm-field">
                <dt>{t("crm.wa.field.city")}</dt>
                <dd>
                  <span class="crm-static">{city()}</span>
                </dd>
              </div>
            )}
          </Show>
          <Show when={contact().segment}>
            {(segment) => (
              <div class="crm-field">
                <dt>{t("crm.wa.field.segment")}</dt>
                <dd>
                  <span class="crm-static">{segment()}</span>
                </dd>
              </div>
            )}
          </Show>
          <Show when={contact().nextActivityAt}>
            {(next) => (
              <div class="crm-field">
                <dt>{t("crm.wa.field.nextActivity")}</dt>
                <dd>
                  <span class="crm-static">{when(next())}</span>
                </dd>
              </div>
            )}
          </Show>
          <Show when={contact().optInSource}>
            {(source) => (
              <div class="crm-field">
                <dt>{t("crm.wa.field.optInSource")}</dt>
                <dd>
                  <span class="crm-static">{source()}</span>
                </dd>
              </div>
            )}
          </Show>
          <Show when={contact().ownerAuthorizationSource}>
            {(source) => (
              <div class="crm-field">
                <dt>{t("crm.wa.field.ownerAuthorizationSource")}</dt>
                <dd>
                  <span class="crm-static">{source()}</span>
                </dd>
              </div>
            )}
          </Show>
          <div class="crm-field">
            <dt>{t("crm.wa.field.connectionMode")}</dt>
            <dd>
              <span class="crm-static">
                {connectionMode() ? t(WA_MODE_KEY[connectionMode() as WaMode]) : t("crm.wa.mode.unknown")}
              </span>
            </dd>
          </div>
          <div class="crm-field">
            <dt>{t("crm.wa.field.effectiveMode")}</dt>
            <dd>
              <span class="crm-static">
                {effectiveMode() ? t(WA_MODE_KEY[effectiveMode() as WaMode]) : t("crm.wa.mode.unknown")}
              </span>
            </dd>
          </div>
        </dl>

        <section class="crm-side-section">
          <h3>{t("crm.wa.detail.controls")}</h3>
          <WaSelect
            label={t("crm.wa.field.mode")}
            options={MODE_CHOICES}
            value={modeChoice()}
            text={(value) =>
              value === "inherit"
                ? connectionMode()
                  ? t("crm.wa.mode.inheritNamed", { mode: t(WA_MODE_KEY[connectionMode() as WaMode]) })
                  : t("crm.wa.mode.inherit")
                : t(WA_MODE_KEY[value])
            }
            onChange={(value) =>
              void apply(() => actions().updateContact(contact(), { modeOverride: value === "inherit" ? null : value }))
            }
          />
          <div class="wa-actions">
            <Show
              when={contact().paused}
              fallback={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy()}
                  onClick={() => void apply(() => actions().updateContact(contact(), { paused: true }))}
                >
                  {t("crm.wa.contact.pause")}
                </Button>
              }
            >
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy()}
                onClick={() => void apply(() => actions().updateContact(contact(), { paused: false }))}
              >
                {t("crm.wa.contact.resume")}
              </Button>
            </Show>
            <Show
              when={
                !(connectionOwner()?.mode === "automatic" && connectionOwner()?.allowProactive) &&
                !waOwnerAuthorized(contact()) &&
                contact().optInStatus !== "granted" &&
                contact().optInStatus !== "opted_out" &&
                contact().optInStatus !== "denied" &&
                !contact().blocked
              }
            >
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy()}
                onClick={() =>
                  void apply(() => actions().recordConsent(contact(), "owner_authorization", "owner_approval"))
                }
              >
                {t("crm.wa.contact.ownerAuthorize")}
              </Button>
            </Show>
            <Show when={waOwnerAuthorized(contact())}>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy()}
                onClick={() =>
                  void apply(() => actions().recordConsent(contact(), "owner_authorization_revoked", "owner_approval"))
                }
              >
                {t("crm.wa.contact.ownerAuthorizationRevoke")}
              </Button>
            </Show>
            <Show when={contact().optInStatus !== "granted"}>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy()}
                onClick={() => void apply(() => actions().recordConsent(contact(), "opt_in", "crm"))}
              >
                {t("crm.wa.contact.optIn")}
              </Button>
            </Show>
            <Show when={contact().optInStatus !== "opted_out"}>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy()}
                onClick={() => void apply(() => actions().recordConsent(contact(), "opt_out", "crm"))}
              >
                {t("crm.wa.contact.optOut")}
              </Button>
            </Show>
            <Show
              when={contact().blocked}
              fallback={
                <Button
                  type="button"
                  size="sm"
                  variant="destructive-ghost"
                  disabled={busy()}
                  onClick={() => void apply(() => actions().recordConsent(contact(), "block", "crm"))}
                >
                  {t("crm.wa.contact.block")}
                </Button>
              }
            >
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy()}
                onClick={() => void apply(() => actions().recordConsent(contact(), "unblock", "crm"))}
              >
                {t("crm.wa.contact.unblock")}
              </Button>
            </Show>
          </div>
        </section>

        <section class="crm-side-section">
          <h3>{t("crm.wa.detail.edit")}</h3>
          <div class="wa-form">
            <Field
              label={t("crm.field.name")}
              error={waTooLong(t, t("crm.field.name"), draft.name.trim(), WA_LIMITS.name)}
            >
              <Input
                maxlength={WA_LIMITS.name}
                value={draft.name}
                onValueChange={(value) =>
                  setDraft((next) => {
                    next.name = value;
                  })
                }
              />
            </Field>
            <Field
              label={t("crm.wa.field.company")}
              error={waTooLong(t, t("crm.wa.field.company"), draft.company.trim(), WA_LIMITS.name)}
            >
              <Input
                maxlength={WA_LIMITS.name}
                value={draft.company}
                onValueChange={(value) =>
                  setDraft((next) => {
                    next.company = value;
                  })
                }
              />
            </Field>
            <Field
              label={t("crm.wa.field.city")}
              error={waTooLong(t, t("crm.wa.field.city"), draft.city.trim(), WA_LIMITS.name)}
            >
              <Input
                maxlength={WA_LIMITS.name}
                value={draft.city}
                onValueChange={(value) =>
                  setDraft((next) => {
                    next.city = value;
                  })
                }
              />
            </Field>
            <Field
              label={t("crm.wa.field.segment")}
              error={waTooLong(t, t("crm.wa.field.segment"), draft.segment.trim(), WA_LIMITS.name)}
            >
              <Input
                maxlength={WA_LIMITS.name}
                value={draft.segment}
                onValueChange={(value) =>
                  setDraft((next) => {
                    next.segment = value;
                  })
                }
              />
            </Field>
            <Field
              label={t("crm.wa.field.email")}
              error={waTooLong(t, t("crm.wa.field.email"), draft.email.trim(), WA_LIMITS.text)}
            >
              <Input
                type="email"
                maxlength={WA_LIMITS.text}
                value={draft.email}
                onValueChange={(value) =>
                  setDraft((next) => {
                    next.email = value;
                  })
                }
              />
            </Field>
            <Field label={t("crm.wa.field.tags")} error={tagsError()}>
              <Input
                value={draft.tags}
                onValueChange={(value) =>
                  setDraft((next) => {
                    next.tags = value;
                  })
                }
              />
            </Field>
            <Field
              label={t("crm.wa.field.summary")}
              error={waTooLong(t, t("crm.wa.field.summary"), draft.summary.trim(), WA_LIMITS.notes)}
            >
              <Textarea
                maxlength={WA_LIMITS.notes}
                value={draft.summary}
                onValueChange={(value) =>
                  setDraft((next) => {
                    next.summary = value;
                  })
                }
              />
            </Field>
            <div class="wa-actions">
              <Button
                type="button"
                size="sm"
                disabled={busy() || !editValid()}
                onClick={() =>
                  void apply(() =>
                    actions().updateContact(contact(), {
                      name: draft.name.trim() || null,
                      company: draft.company.trim() || null,
                      city: draft.city.trim() || null,
                      segment: draft.segment.trim() || null,
                      email: draft.email.trim() || null,
                      summary: draft.summary.trim() || null,
                      tags: parsedTags(),
                    }),
                  )
                }
              >
                {t("crm.wa.save")}
              </Button>
            </div>
          </div>
        </section>

        <section class="crm-side-section">
          <h3>{t("crm.wa.detail.send")}</h3>
          <div class="wa-form">
            <Field
              label={t("crm.wa.field.message")}
              error={waTooLong(t, t("crm.wa.field.message"), draft.message.trim(), WA_LIMITS.body)}
            >
              <Textarea
                maxlength={WA_LIMITS.body}
                value={draft.message}
                onValueChange={(value) =>
                  setDraft((next) => {
                    next.message = value;
                  })
                }
              />
            </Field>
            <SwitchField
              checked={draft.proactive}
              onChange={(checked) =>
                setDraft((next) => {
                  next.proactive = checked;
                })
              }
              label={t("crm.wa.field.proactive")}
            />
            <div class="wa-actions">
              <Button
                type="button"
                size="sm"
                disabled={busy() || draft.message.trim() === "" || draft.message.trim().length > WA_LIMITS.body}
                onClick={() =>
                  void refresh(async () => {
                    await actions().enqueueSend(contact(), draft.message.trim(), draft.proactive);
                    setDraft((next) => {
                      next.message = "";
                    });
                  })
                }
              >
                {t("crm.wa.send.enqueue")}
              </Button>
            </div>
          </div>
        </section>

        <section class="crm-side-section">
          <h3>{t("crm.wa.detail.conversation")}</h3>
          <p class="wa-muted">{t("crm.wa.conversation.note")}</p>
          <Show when={!data.loading && data.messages.length === 0}>
            <p class="wa-muted">{t("crm.wa.conversation.none")}</p>
          </Show>
          <ul class="crm-timeline">
            <For each={data.messages}>
              {(message) => (
                <li class="crm-entry">
                  <div class="crm-entry-body">
                    <p dir="auto">{message.text}</p>
                    <span class="crm-entry-meta">
                      {t(
                        message.direction === "inbound"
                          ? "crm.wa.conversation.inbound"
                          : "crm.wa.conversation.outbound",
                      )}
                      <Show when={message.status !== null && message.status !== "sent" ? message.status : null}>
                        {(status) => <> · {t(WA_JOB_KEY[status()])}</>}
                      </Show>{" "}
                      · {when(message.sentAt)}
                    </span>
                  </div>
                </li>
              )}
            </For>
          </ul>
        </section>

        <section class="crm-side-section">
          <h3>{t("crm.wa.detail.jobs")}</h3>
          <Show when={!data.loading && data.jobs.length === 0}>
            <p class="wa-muted">{t("crm.wa.jobs.none")}</p>
          </Show>
          <ul class="crm-cards">
            <For each={data.jobs}>
              {(job) => (
                <li class="crm-card">
                  <div class="crm-card-head">
                    <Badge variant="secondary">{t(WA_JOB_KEY[job.status])}</Badge>
                    <Show when={job.status === "queued"}>
                      <WaWaitingBadge notBefore={job.notBefore} />
                    </Show>
                    <span class="wa-muted">{when(job.notBefore)}</span>
                  </div>
                  <p class="wa-job-body" dir="auto">
                    {job.body}
                  </p>
                  <Show when={waLastErrorMessage(t, job.lastError)}>
                    {(message) => <p class="wa-error">{message()}</p>}
                  </Show>
                  <div class="crm-card-actions">
                    <Show when={job.status === "awaiting_approval"}>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy()}
                        onClick={() => void refresh(() => actions().approveJob(job.jobId))}
                      >
                        {t("crm.wa.job.approve")}
                      </Button>
                    </Show>
                    <Show when={job.status === "awaiting_approval" || job.status === "queued"}>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy()}
                        onClick={() => void refresh(() => actions().cancelJob(job.jobId))}
                      >
                        {t("crm.wa.job.cancel")}
                      </Button>
                    </Show>
                  </div>
                </li>
              )}
            </For>
          </ul>
        </section>

        <section class="crm-side-section">
          <h3>{t("crm.wa.detail.memory")}</h3>
          <Show when={!data.loading && data.memories.length === 0}>
            <p class="wa-muted">{t("crm.wa.memory.none")}</p>
          </Show>
          <ul class="crm-timeline">
            <For each={data.memories}>
              {(memory) => (
                <li class="crm-entry">
                  <div class="crm-entry-body">
                    <p dir="auto">{memory.content}</p>
                    <span class="crm-entry-meta">
                      {t(WA_MEMORY_KEY[memory.kind])} · {when(memory.createdAt)}
                    </span>
                  </div>
                </li>
              )}
            </For>
          </ul>
          <div class="wa-form">
            <WaSelect
              label={t("crm.wa.memory.kindLabel")}
              options={WA_MEMORY_KINDS}
              value={draft.memoryKind}
              text={(kind) => t(WA_MEMORY_KEY[kind])}
              onChange={(kind) =>
                setDraft((next) => {
                  next.memoryKind = kind;
                })
              }
            />
            <Field
              label={t("crm.wa.memory.content")}
              error={waTooLong(t, t("crm.wa.memory.content"), draft.memory.trim(), WA_LIMITS.notes)}
            >
              <Textarea
                maxlength={WA_LIMITS.notes}
                value={draft.memory}
                onValueChange={(value) =>
                  setDraft((next) => {
                    next.memory = value;
                  })
                }
              />
            </Field>
            <div class="wa-actions">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy() || draft.memory.trim() === "" || draft.memory.trim().length > WA_LIMITS.notes}
                onClick={() =>
                  void refresh(async () => {
                    await actions().addMemory(contact(), draft.memoryKind, draft.memory.trim());
                    setDraft((next) => {
                      next.memory = "";
                    });
                  })
                }
              >
                {t("crm.wa.memory.add")}
              </Button>
            </div>
          </div>
        </section>

        <section class="crm-side-section">
          <h3>{t("crm.wa.detail.activity")}</h3>
          <Show when={!data.loading && data.activity.length === 0}>
            <p class="wa-muted">{t("crm.wa.activity.none")}</p>
          </Show>
          <ul class="crm-timeline">
            <For each={data.activity}>
              {(entry) => {
                const detail = entry.detail ?? {};
                const notes: string[] = [];
                if (typeof detail.source === "string" && detail.source)
                  notes.push(t("crm.wa.activity.detailSource", { source: detail.source }));
                if (typeof detail.reason === "string" && detail.reason)
                  notes.push(
                    t("crm.wa.activity.detailReason", {
                      reason: waErrorMessage(t, detail.reason, detail.reason),
                    }),
                  );
                if (typeof detail.approvedBy === "string" && detail.approvedBy)
                  notes.push(t("crm.wa.activity.detailApprovedBy", { name: detail.approvedBy }));
                if (typeof detail.error === "string" && detail.error)
                  notes.push(
                    t("crm.wa.activity.detailError", {
                      error: waLastErrorMessage(t, detail.error) ?? detail.error,
                    }),
                  );
                return (
                  <li class="crm-entry">
                    <div class="crm-entry-body">
                      <p>{t(activityKindKey(entry.kind))}</p>
                      <For each={notes}>{(note) => <p class="wa-muted">{note}</p>}</For>
                      <span class="crm-entry-meta">{when(entry.createdAt)}</span>
                    </div>
                  </li>
                );
              }}
            </For>
          </ul>
        </section>
      </div>
      <ConfirmDialog
        open={confirmDelete()}
        tone="destructive"
        title={t("crm.wa.contact.deleteTitle", { name: contact().name ?? contact().phone })}
        description={
          <>
            <p>{t("crm.wa.contact.deleteBody")}</p>
            <Show
              when={contact().blocked || contact().optInStatus === "opted_out" || contact().optInStatus === "denied"}
            >
              <p>{t("crm.wa.contact.deleteBodyOptOut")}</p>
            </Show>
          </>
        }
        confirmLabel={t("crm.wa.contact.deleteConfirm")}
        pending={busy()}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={deleteContact}
      />
    </aside>
  );
}
