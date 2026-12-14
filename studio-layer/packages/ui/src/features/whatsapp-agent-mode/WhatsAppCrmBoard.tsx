import {
  Badge,
  Button,
  buttonVariants,
  Checkbox,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Clock3,
  ConfirmDialog,
  Dialog,
  Download,
  DropdownMenu,
  Ellipsis,
  Field,
  IconButton,
  Input,
  MessageCircle,
  Pencil,
  Plus,
  Smartphone,
  Tag,
  Textarea,
  Trash2,
  toast,
  Upload,
  UserRound,
  X,
} from "@openbot/ui";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, createStore, For, onCleanup, Show, untrack } from "solid-js";
import { useText } from "../../text";
import { AgentAvatar } from "../agents/AgentAvatar";
import { Empty } from "../crm/CrmParts";
import {
  ColumnsMenu,
  filterRows,
  moveColumn,
  orderColumns,
  placeColumn,
  Sheet,
  type SheetColumn,
  sortRows,
  visibleColumns,
} from "../crm/CrmSheet";
import type { CrmAgent, SheetRange, SheetSort } from "../crm/crm-model";
import { waErrorMessage } from "./wa-errors";
import { downloadWaContactsCsv } from "./wa-export";
import {
  WA_OPT_IN_STATUSES,
  WA_PIPELINE_KINDS,
  type WaCampaign,
  type WaConnectionAgent,
  type WaContact,
  type WaCrmProps,
  type WaImportResult,
  type WaOverview,
  type WaPipelineKind,
  type WaPipelineStage,
  type WaPipelineWithStages,
  waEffectiveMode,
} from "./wa-model";
import {
  WA_CAMPAIGN_KEY,
  WA_JOB_KEY,
  WA_LIMITS,
  WA_MODE_KEY,
  WA_OPT_IN_KEY,
  WA_PIPELINE_KIND_KEY,
  WaSelect,
  WaWaitingBadge,
  waConsentKey,
  waInitials,
  waOwnerAuthorized,
  waTooLong,
} from "./wa-parts";

type WaView = "table" | "board" | "campaigns";
type WaDialogKind = "pipeline" | "stage" | "campaign" | "import" | "contact";
type StatusFilter = "all" | (typeof WA_OPT_IN_STATUSES)[number] | "owner_authorized" | "paused" | "blocked";
const STATUS_FILTERS: StatusFilter[] = ["all", ...WA_OPT_IN_STATUSES, "owner_authorized", "paused", "blocked"];
const WA_RECIPIENT_STATUS_KEY: Record<string, import("@openbot/i18n").AppTextKey> = {
  pending: "crm.wa.campaign.recipientPending",
  skipped: "crm.wa.campaign.recipientSkipped",
  ...WA_JOB_KEY,
};
const ALL = "all";
const NONE = "none";

interface BoardData {
  overview: WaOverview | null;
  contacts: WaContact[];
  pendingByContact: Record<string, number>;
  queuedByContact: Record<string, string>;
  pipelines: WaPipelineWithStages[];
  campaigns: WaCampaign[];
  owners: WaConnectionAgent[];
  stats: Record<string, Record<string, number> | null>;
  loading: boolean;
  error: string | null;
}

export function waFormatPhone(phone: string): string {
  const digits = phone.replace(/\D/gu, "");
  if (digits.length === 13 && digits.startsWith("55"))
    return `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 9)}-${digits.slice(9)}`;
  if (digits.length === 12 && digits.startsWith("55"))
    return `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 8)}-${digits.slice(8)}`;
  return digits ? `+${digits}` : phone;
}

function WaDialog(props: {
  title: string;
  submit: string;
  valid: boolean;
  busy: boolean;
  onSubmit: () => void;
  onClose: () => void;
  children: JSX.Element;
}) {
  const { t } = useText();
  return (
    <Dialog.Root open onOpenChange={(open: boolean) => !open && props.onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay class="ui-confirm-dialog-overlay">
          <Dialog.Content as="section" class="ui-confirm-dialog crm-form wa-dialog">
            <form
              class="crm-form-body"
              onSubmit={(event) => {
                event.preventDefault();
                if (props.valid && !props.busy) props.onSubmit();
              }}
            >
              <Dialog.Title class="crm-form-title">{props.title}</Dialog.Title>
              <div class="wa-form">{props.children}</div>
              <div class="crm-form-actions">
                <Button type="button" variant="ghost" onClick={props.onClose}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" loading={props.busy} disabled={!props.valid}>
                  {props.submit}
                </Button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function WhatsAppCrmBoard(props: {
  whatsapp: WaCrmProps;
  agents: readonly CrmAgent[];
  selectedId: string | null;
  onSelect: (contact: WaContact | null) => void;
  refreshKey: number;
}) {
  const { t, format } = useText();
  const actions = () => props.whatsapp.actions;
  const [data, setData] = createStore<BoardData>({
    overview: null,
    contacts: [],
    pendingByContact: {},
    queuedByContact: {},
    pipelines: [],
    campaigns: [],
    owners: [],
    stats: {},
    loading: true,
    error: null,
  });
  const [filters, setFilters] = createStore<{
    connectionId: string;
    agentId: string;
    pipelineId: string;
    status: StatusFilter;
    query: string;
  }>({
    connectionId: ALL,
    agentId: ALL,
    pipelineId: "",
    status: "all",
    query: "",
  });
  const [view, setView] = createSignal<WaView>("table");
  const [sheet, setSheet] = createStore<{
    sort: SheetSort | null;
    hidden: string[];
    order: string[];
    widths: Record<string, number>;
    find: Record<string, string>;
    range: Record<string, SheetRange>;
  }>({ sort: null, hidden: [], order: [], widths: {}, find: {}, range: {} });
  const [dialog, setDialog] = createSignal<WaDialogKind | null>(null);
  const [picked, setPicked] = createSignal<string[]>([]);
  const [confirmDelete, setConfirmDelete] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [dragOver, setDragOver] = createSignal<string | null>(null);
  const [renaming, setRenaming] = createStore({ stageId: "", name: "" });
  let dragContactId = "";
  let loadRun = 0;

  const load = async () => {
    const current = ++loadRun;
    const [overview, contacts, pipelines, campaigns, owners, pending, queued] = await Promise.allSettled([
      actions().overview(),
      actions().listContacts({ limit: 1000 }),
      actions().listPipelines(),
      actions().listCampaigns(),
      actions().listConnectionAgents(),
      actions().listJobs({ status: "awaiting_approval", limit: 1000 }),
      actions().listJobs({ status: "queued", limit: 1000 }),
    ]);
    const campaignRows = campaigns.status === "fulfilled" ? campaigns.value : data.campaigns;
    const statsEntries = await Promise.all(
      campaignRows.map(async (campaign) => {
        try {
          return [campaign.campaignId, await actions().campaignStats(campaign.campaignId)] as const;
        } catch {
          return [campaign.campaignId, null] as const;
        }
      }),
    );
    if (current !== loadRun) return;
    const failure = [overview, contacts, pipelines, campaigns, owners, pending].find(
      (result) => result.status === "rejected",
    );
    setData((draft) => {
      if (overview.status === "fulfilled") draft.overview = overview.value;
      if (contacts.status === "fulfilled") draft.contacts = contacts.value;
      if (pipelines.status === "fulfilled") draft.pipelines = pipelines.value;
      if (campaigns.status === "fulfilled") draft.campaigns = campaigns.value;
      if (owners.status === "fulfilled") draft.owners = owners.value;
      if (pending.status === "fulfilled") {
        const counts: Record<string, number> = {};
        for (const job of pending.value) counts[job.contactId] = (counts[job.contactId] ?? 0) + 1;
        draft.pendingByContact = counts;
      }
      if (queued.status === "fulfilled") {
        const earliest: Record<string, string> = {};
        for (const job of queued.value) {
          const current = earliest[job.contactId];
          if (!current || job.notBefore < current) earliest[job.contactId] = job.notBefore;
        }
        draft.queuedByContact = earliest;
      }
      draft.stats = Object.fromEntries(statsEntries);
      draft.loading = false;
      draft.error = failure?.status === "rejected" ? waErrorMessage(t, failure.reason, t("crm.wa.loadFailed")) : null;
    });
    if (contacts.status === "fulfilled") {
      const alive = new Set(contacts.value.map((contact) => contact.contactId));
      setPicked((current) => current.filter((contactId) => alive.has(contactId)));
    }
    const pipelineRows = pipelines.status === "fulfilled" ? pipelines.value : data.pipelines;
    if (!untrack(() => filters.pipelineId) && pipelineRows[0])
      setFilters((draft) => {
        draft.pipelineId = pipelineRows[0]?.pipeline.pipelineId ?? "";
      });
  };

  createEffect(
    () => props.refreshKey,
    () => {
      void load();
    },
  );

  const pollTimer = setInterval(() => {
    if (document.hidden || busy() || dialog() !== null || confirmDelete()) return;
    void load();
  }, 12_000);
  onCleanup(() => clearInterval(pollTimer));

  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    if (busy()) return false;
    setBusy(true);
    try {
      await action();
      await load();
      return true;
    } catch (error) {
      toast.error(waErrorMessage(t, error, t("crm.wa.actionFailed")));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const pickedContacts = () => data.contacts.filter((contact) => picked().includes(contact.contactId));
  const deletePicked = async () => {
    const targets = pickedContacts();
    if (targets.length === 0 || busy()) return;
    setBusy(true);
    try {
      const result = await actions().deleteContacts(targets);
      setConfirmDelete(false);
      setPicked((current) => current.filter((contactId) => !result.contactIds.includes(contactId)));
      if (props.selectedId && result.contactIds.includes(props.selectedId)) props.onSelect(null);
      toast.success(t("crm.wa.contact.deleted", { count: result.deleted }));
      await load();
    } catch (error) {
      toast.error(waErrorMessage(t, error, t("crm.wa.actionFailed")));
    } finally {
      setBusy(false);
    }
  };

  const agentName = (agentId: string) => props.agents.find((agent) => agent.id === agentId)?.name ?? agentId;
  const connectionLabel = (connectionId: string) =>
    props.whatsapp.connections.find((connection) => connection.connectionId === connectionId)?.label ?? connectionId;
  const pipeline = createMemo(
    () => data.pipelines.find((entry) => entry.pipeline.pipelineId === filters.pipelineId) ?? data.pipelines[0],
  );
  const stages = createMemo(() => [...(pipeline()?.stages ?? [])].sort((a, b) => a.position - b.position));

  const visible = createMemo(() => {
    const query = filters.query.trim().toLowerCase();
    return data.contacts.filter((contact) => {
      if (filters.connectionId !== ALL && contact.connectionId !== filters.connectionId) return false;
      if (filters.agentId !== ALL && contact.agentId !== filters.agentId) return false;
      if (filters.status === "owner_authorized" && !waOwnerAuthorized(contact)) return false;
      if (filters.status === "paused" && !contact.paused) return false;
      if (filters.status === "blocked" && !contact.blocked) return false;
      if (
        filters.status !== "all" &&
        filters.status !== "paused" &&
        filters.status !== "blocked" &&
        filters.status !== "owner_authorized" &&
        contact.optInStatus !== filters.status
      )
        return false;
      if (query) {
        const haystack = [
          contact.name,
          contact.company,
          contact.city,
          contact.segment,
          contact.phone,
          contact.email,
          ...contact.tags,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  });

  const inPipeline = (contact: WaContact) => {
    const current = pipeline();
    if (!current) return true;
    return contact.pipelineId === null || contact.pipelineId === current.pipeline.pipelineId;
  };
  const columnContacts = (stageId: string | null) =>
    visible()
      .filter((contact) => (pipeline() ? inPipeline(contact) : true))
      .filter((contact) =>
        stageId === null
          ? contact.stageId === null || !stages().some((stage) => stage.stageId === contact.stageId)
          : contact.stageId === stageId,
      )
      .sort((a, b) => a.stagePosition - b.stagePosition);

  const move = (contact: WaContact, stage: WaPipelineStage) =>
    void run(() => actions().moveContactToStage(contact, stage.stageId, columnContacts(stage.stageId).length));

  const reorder = (stage: WaPipelineStage, direction: -1 | 1) => {
    const current = pipeline();
    if (!current) return;
    const ordered = stages().map((entry) => entry.stageId);
    const index = ordered.indexOf(stage.stageId);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= ordered.length) return;
    const swapped = [...ordered];
    const held = swapped[index] ?? "";
    swapped[index] = swapped[next] ?? "";
    swapped[next] = held;
    void run(() => actions().reorderStages(current.pipeline.pipelineId, swapped));
  };

  const metrics = (): Array<{ label: string; value: number }> => {
    const overview = data.overview;
    if (!overview) return [];
    return [
      { label: t("crm.wa.metric.connections"), value: overview.connections },
      { label: t("crm.wa.metric.contacts"), value: overview.contacts },
      { label: t("crm.wa.metric.optedOut"), value: overview.optedOutContacts },
      { label: t("crm.wa.metric.campaigns"), value: overview.campaigns },
      { label: t("crm.wa.metric.queued"), value: overview.queuedJobs },
      { label: t("crm.wa.metric.awaitingApproval"), value: overview.awaitingApprovalJobs },
      { label: t("crm.wa.metric.sent"), value: overview.sentJobs },
      { label: t("crm.wa.metric.failed"), value: overview.failedJobs },
    ];
  };

  const stageName = (contact: WaContact) =>
    data.pipelines.flatMap((entry) => entry.stages).find((stage) => stage.stageId === contact.stageId)?.name ??
    t("crm.wa.board.noStage");
  const ownerOf = (contact: WaContact) => data.owners.find((entry) => entry.connectionId === contact.connectionId);
  const effectiveModeOf = (contact: WaContact) => {
    const owner = ownerOf(contact);
    return owner ? waEffectiveMode(owner.mode, contact.modeOverride) : null;
  };
  const optBadge = (contact: WaContact) => {
    const owner = ownerOf(contact);
    const connectionAuthorized = owner?.mode === "automatic" && owner.allowProactive;
    return (
      <Badge
        variant={
          contact.optInStatus === "granted" || waOwnerAuthorized(contact) || connectionAuthorized
            ? "secondary"
            : "outline"
        }
      >
        {t(waConsentKey(contact, owner))}
      </Badge>
    );
  };
  const modeBadge = (contact: WaContact) => {
    const mode = effectiveModeOf(contact);
    return (
      <Badge variant={mode === "manual" ? "destructive" : "outline"}>
        {mode ? t(WA_MODE_KEY[mode]) : t("crm.wa.mode.unknown")}
      </Badge>
    );
  };
  const statusOf = (contact: WaContact): { label: string; variant: "secondary" | "outline" | "destructive" } => {
    if (contact.blocked) return { label: t("crm.wa.contact.blocked"), variant: "destructive" };
    if (contact.optInStatus === "opted_out") return { label: t("crm.wa.optIn.optedOut"), variant: "destructive" };
    if (contact.optInStatus === "denied") return { label: t("crm.wa.status.notAuthorized"), variant: "destructive" };
    if (contact.paused) return { label: t("crm.wa.contact.paused"), variant: "outline" };
    if (!contact.lastMessageAt) return { label: t("crm.wa.status.new"), variant: "secondary" };
    return { label: t("crm.wa.status.inConversation"), variant: "secondary" };
  };
  const tableColumns = (): SheetColumn<WaContact>[] => [
    {
      id: "contact",
      label: t("crm.wa.table.contact"),
      icon: MessageCircle,
      width: 240,
      sort: { kind: "text", value: (contact) => contact.name ?? contact.phone },
      cell: (contact) => (
        <span class="crm-sheet-name">
          <span class="wa-avatar wa-avatar-sm" aria-hidden="true">
            {waInitials(contact.name, contact.phone)}
          </span>
          <span class="wa-sheet-contact">
            <Button variant="ghost" class="crm-sheet-open" onClick={() => props.onSelect(contact)}>
              {contact.name ?? waFormatPhone(contact.phone)}
            </Button>
            <Show when={contact.name}>
              <span class="wa-sheet-phone">{waFormatPhone(contact.phone)}</span>
            </Show>
          </span>
        </span>
      ),
      text: (contact) => `${contact.name ?? ""} ${contact.phone}`,
      total: (rows) => ({ label: t("crm.total.count"), lines: [format.number(rows.length)] }),
    },
    {
      id: "stage",
      label: t("crm.wa.table.stage"),
      icon: Tag,
      width: 150,
      sort: { kind: "text", value: (contact) => stageName(contact) },
      cell: (contact) => stageName(contact),
      text: (contact) => stageName(contact),
    },
    {
      id: "agent",
      label: t("crm.wa.field.agent"),
      icon: UserRound,
      width: 200,
      sort: { kind: "text", value: (contact) => agentName(contact.agentId) },
      cell: (contact) => (
        <span class="crm-owner">
          <Show
            when={props.agents.find((agent) => agent.id === contact.agentId)}
            keyed
            fallback={
              <span class="crm-owner-none" aria-hidden="true">
                <UserRound />
              </span>
            }
          >
            {(agent) => <AgentAvatar agent={agent} class="crm-avatar-sm" motion="hover" />}
          </Show>
          <span>{agentName(contact.agentId)}</span>
        </span>
      ),
      text: (contact) => agentName(contact.agentId),
    },
    {
      id: "number",
      label: t("crm.wa.table.number"),
      icon: Smartphone,
      width: 190,
      sort: { kind: "text", value: (contact) => contact.connectionId },
      cell: (contact) => (
        <span class="wa-sheet-contact">
          <span class="wa-sheet-phone wa-sheet-own">{waFormatPhone(contact.connectionId)}</span>
          <Show when={connectionLabel(contact.connectionId) !== contact.connectionId}>
            <span class="wa-sheet-phone">{connectionLabel(contact.connectionId)}</span>
          </Show>
        </span>
      ),
      text: (contact) => `${waFormatPhone(contact.connectionId)} ${connectionLabel(contact.connectionId)}`,
    },
    {
      id: "status",
      label: t("crm.column.status"),
      icon: CircleDot,
      width: 240,
      sort: { kind: "text", value: (contact) => statusOf(contact).label },
      cell: (contact) => (
        <span class="wa-badges">
          <Badge variant={statusOf(contact).variant}>{statusOf(contact).label}</Badge>
          {optBadge(contact)}
          {modeBadge(contact)}
          <Show when={(data.pendingByContact[contact.contactId] ?? 0) > 0}>
            <Badge variant="destructive">
              {t("crm.wa.job.awaitingApproval")}: {format.number(data.pendingByContact[contact.contactId] ?? 0)}
            </Badge>
          </Show>
          <Show when={data.queuedByContact[contact.contactId]}>
            {(notBefore) => <WaWaitingBadge notBefore={notBefore()} />}
          </Show>
        </span>
      ),
      text: (contact) => statusOf(contact).label,
    },
    {
      id: "lastActivity",
      label: t("crm.wa.table.lastActivity"),
      icon: Clock3,
      width: 170,
      sort: { kind: "date", value: (contact) => contact.lastMessageAt ?? "" },
      cell: (contact) =>
        contact.lastMessageAt
          ? format.date(new Date(contact.lastMessageAt), { dateStyle: "medium", timeStyle: "short" })
          : t("crm.wa.never"),
      text: (contact) => contact.lastMessageAt ?? "",
      filter: "none",
    },
  ];
  const contactTable = () => {
    const columns = tableColumns();
    const ordered = orderColumns(columns, sheet.order);
    const shown = visibleColumns(ordered, sheet.hidden);
    const rows = sortRows(filterRows(visible(), shown, sheet.find, sheet.range), ordered, sheet.sort);
    return (
      <div class="crm-sheet-view wa-sheet-view">
        <div class="crm-bar crm-sheet-view-bar">
          <span class="crm-filter-total">{t("crm.wa.table.count", { count: rows.length })}</span>
          <Show when={picked().length > 0}>
            <span class="crm-filter-total" role="status">
              {t("crm.wa.table.selected", { count: picked().length })}
            </span>
            <Button
              type="button"
              size="sm"
              variant="destructive-ghost"
              disabled={busy()}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 aria-hidden="true" />
              {t("crm.wa.table.deleteSelected")}
            </Button>
            <IconButton
              variant="ghost"
              size="icon-sm"
              label={t("crm.wa.table.clearSelection")}
              disabled={busy()}
              onClick={() => setPicked([])}
            >
              <X aria-hidden="true" />
            </IconButton>
          </Show>
          <div class="crm-sheet-view-tools">
            <ColumnsMenu
              columns={ordered}
              hidden={sheet.hidden}
              moved={sheet.order.length > 0}
              onChange={(hidden) =>
                setSheet((draft) => {
                  draft.hidden = hidden;
                })
              }
              onReset={() =>
                setSheet((draft) => {
                  draft.order = [];
                })
              }
            />
          </div>
        </div>
        <Sheet
          label={t("crm.wa.view.table")}
          columns={shown}
          rows={rows}
          rowId={(contact) => contact.contactId}
          sort={sheet.sort}
          widths={sheet.widths}
          onSort={(sort) =>
            setSheet((draft) => {
              draft.sort = sort;
            })
          }
          onHide={(id) =>
            setSheet((draft) => {
              draft.hidden = [...draft.hidden, id];
            })
          }
          onMove={(id, step) =>
            setSheet((draft) => {
              draft.order = moveColumn(
                ordered.map((column) => column.id),
                shown.map((column) => column.id),
                id,
                step,
              );
            })
          }
          onPlace={(id, target, after) =>
            setSheet((draft) => {
              draft.order = placeColumn(
                ordered.map((column) => column.id),
                id,
                target,
                after,
              );
            })
          }
          onWidth={(id, width) =>
            setSheet((draft) => {
              if (width === null) delete draft.widths[id];
              else draft.widths[id] = width;
            })
          }
          find={sheet.find}
          range={sheet.range}
          onFind={(id, text) =>
            setSheet((draft) => {
              if (text === "") delete draft.find[id];
              else draft.find[id] = text;
            })
          }
          onRange={(id, range) =>
            setSheet((draft) => {
              if (range === null) delete draft.range[id];
              else draft.range[id] = range;
            })
          }
          onClearFilters={() =>
            setSheet((draft) => {
              draft.find = {};
              draft.range = {};
            })
          }
          empty={<Empty title={t("crm.wa.table.none")} />}
          onOpen={(id) => {
            const contact = data.contacts.find((entry) => entry.contactId === id);
            if (contact) props.onSelect(contact);
          }}
          current={(contact) => contact.contactId === props.selectedId}
          pick={{
            ids: picked(),
            label: (contact) => contact.name ?? waFormatPhone(contact.phone),
            onChange: setPicked,
          }}
          isPrivate={() => false}
          onPrivate={() => undefined}
        />
      </div>
    );
  };

  const contactCard = (contact: WaContact) => (
    <article
      class="wa-card"
      data-selected={props.selectedId === contact.contactId ? "" : undefined}
      draggable="true"
      onDragStart={(event) => {
        dragContactId = contact.contactId;
        event.dataTransfer?.setData("text/plain", contact.contactId);
      }}
      onDragEnd={() => setDragOver(null)}
    >
      <button type="button" class="wa-card-main" onClick={() => props.onSelect(contact)}>
        <span class="wa-card-head">
          <span class="wa-avatar" aria-hidden="true">
            {waInitials(contact.name, contact.phone)}
          </span>
          <span class="wa-card-title">{contact.name ?? contact.phone}</span>
        </span>
        <span class="wa-muted">{waFormatPhone(contact.phone)}</span>
        <Show when={contact.company}>{(company) => <span class="wa-muted">{company()}</span>}</Show>
        <Show when={contact.city || contact.segment}>
          <span class="wa-muted">{[contact.city, contact.segment].filter(Boolean).join(" · ")}</span>
        </Show>
        <span class="crm-owner">
          <Show when={props.agents.find((agent) => agent.id === contact.agentId)} keyed>
            {(agent) => <AgentAvatar agent={agent} class="crm-avatar-sm" motion="hover" />}
          </Show>
          <span>
            {agentName(contact.agentId)} · {waFormatPhone(contact.connectionId)}
          </span>
        </span>
        <span class="wa-muted">
          {t("crm.wa.card.lastActivity", {
            time: contact.lastMessageAt
              ? format.date(new Date(contact.lastMessageAt), { dateStyle: "medium", timeStyle: "short" })
              : t("crm.wa.never"),
          })}
        </span>
        <Show when={contact.nextActivityAt}>
          {(next) => (
            <span class="wa-muted">
              {t("crm.wa.field.nextActivity")}:{" "}
              {format.date(new Date(next()), { dateStyle: "medium", timeStyle: "short" })}
            </span>
          )}
        </Show>
        <span class="wa-badges">
          <Badge variant={statusOf(contact).variant}>{statusOf(contact).label}</Badge>
          {optBadge(contact)}
          {modeBadge(contact)}
          <Show when={contact.paused}>
            <Badge variant="outline">{t("crm.wa.contact.paused")}</Badge>
          </Show>
          <Show when={contact.blocked}>
            <Badge variant="destructive">{t("crm.wa.contact.blocked")}</Badge>
          </Show>
          <Show when={(data.pendingByContact[contact.contactId] ?? 0) > 0}>
            <Badge variant="destructive">
              {t("crm.wa.job.awaitingApproval")}: {format.number(data.pendingByContact[contact.contactId] ?? 0)}
            </Badge>
          </Show>
          <Show when={data.queuedByContact[contact.contactId]}>
            {(notBefore) => <WaWaitingBadge notBefore={notBefore()} />}
          </Show>
          <For each={contact.tags}>{(tag) => <Badge variant="outline">{tag}</Badge>}</For>
        </span>
      </button>
      <Show when={stages().length > 0}>
        <DropdownMenu.Root placement="bottom-end" gutter={4}>
          <DropdownMenu.Trigger
            class={buttonVariants({ variant: "ghost", size: "icon-xs" })}
            aria-label={t("crm.wa.card.move", { name: contact.name ?? contact.phone })}
          >
            <Ellipsis aria-hidden="true" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content>
              <For each={stages()}>
                {(stage) => (
                  <DropdownMenu.Item disabled={contact.stageId === stage.stageId} onSelect={() => move(contact, stage)}>
                    {stage.name}
                  </DropdownMenu.Item>
                )}
              </For>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </Show>
    </article>
  );

  const column = (stage: WaPipelineStage | null) => {
    const stageId = stage?.stageId ?? null;
    const cards = () => columnContacts(stageId);
    return (
      <section
        class="wa-column"
        data-drag-over={stage && dragOver() === stage.stageId ? "" : undefined}
        aria-label={stage?.name ?? t("crm.wa.board.noStage")}
        onDragOver={(event) => {
          if (!stage) return;
          event.preventDefault();
          setDragOver(stage.stageId);
        }}
        onDragLeave={() => {
          if (stage && dragOver() === stage.stageId) setDragOver(null);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragOver(null);
          if (!stage) return;
          const contactId = event.dataTransfer?.getData("text/plain") || dragContactId;
          const contact = data.contacts.find((entry) => entry.contactId === contactId);
          if (contact && contact.stageId !== stage.stageId) move(contact, stage);
        }}
      >
        <header class="wa-column-head">
          <Show
            when={stage && renaming.stageId === stage.stageId}
            fallback={
              <>
                <h3>{stage?.name ?? t("crm.wa.board.noStage")}</h3>
                <span class="crm-tab-count">{format.number(cards().length)}</span>
                <Show when={stage}>
                  {(current) => (
                    <span class="wa-column-tools">
                      <IconButton
                        variant="ghost"
                        size="icon-xs"
                        label={t("crm.wa.stage.moveLeft", { name: current().name })}
                        disabled={busy() || stages()[0]?.stageId === current().stageId}
                        onClick={() => reorder(current(), -1)}
                      >
                        <ChevronLeft aria-hidden="true" />
                      </IconButton>
                      <IconButton
                        variant="ghost"
                        size="icon-xs"
                        label={t("crm.wa.stage.moveRight", { name: current().name })}
                        disabled={busy() || stages()[stages().length - 1]?.stageId === current().stageId}
                        onClick={() => reorder(current(), 1)}
                      >
                        <ChevronRight aria-hidden="true" />
                      </IconButton>
                      <IconButton
                        variant="ghost"
                        size="icon-xs"
                        label={t("crm.wa.stage.rename", { name: current().name })}
                        disabled={busy()}
                        onClick={() =>
                          setRenaming((draft) => {
                            draft.stageId = current().stageId;
                            draft.name = current().name;
                          })
                        }
                      >
                        <Pencil aria-hidden="true" />
                      </IconButton>
                    </span>
                  )}
                </Show>
              </>
            }
          >
            <form
              class="wa-rename"
              onSubmit={(event) => {
                event.preventDefault();
                const name = renaming.name.trim();
                if (!stage || !name) return;
                void run(() => actions().renameStage(stage.stageId, name)).then((ok) => {
                  if (ok)
                    setRenaming((draft) => {
                      draft.stageId = "";
                      draft.name = "";
                    });
                });
              }}
            >
              <Input
                aria-label={t("crm.wa.stage.name")}
                maxlength={WA_LIMITS.name}
                value={renaming.name}
                onValueChange={(value) =>
                  setRenaming((draft) => {
                    draft.name = value;
                  })
                }
              />
              <Button
                type="submit"
                size="sm"
                disabled={busy() || renaming.name.trim() === "" || renaming.name.trim().length > WA_LIMITS.name}
              >
                {t("crm.wa.save")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  setRenaming((draft) => {
                    draft.stageId = "";
                    draft.name = "";
                  })
                }
              >
                {t("common.cancel")}
              </Button>
            </form>
          </Show>
        </header>
        <div class="wa-column-cards">
          <For each={cards()}>{(contact) => contactCard(contact)}</For>
          <Show when={cards().length === 0}>
            <p class="wa-muted wa-column-empty">{t("crm.wa.board.emptyColumn")}</p>
          </Show>
        </div>
      </section>
    );
  };

  return (
    <div class="wa-board-page">
      <Show when={data.error}>
        {(message) => (
          <div class="wa-error-row" role="alert">
            <span>{message()}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
              {t("crm.wa.retry")}
            </Button>
          </div>
        )}
      </Show>
      <Show when={data.contacts.length >= 1000}>
        <p class="wa-muted" role="status">
          {data.overview && data.overview.contacts > data.contacts.length
            ? t("crm.wa.board.showingLimit", { shown: data.contacts.length, total: data.overview.contacts })
            : t("crm.wa.board.limitReached", { shown: data.contacts.length })}
        </p>
      </Show>
      <Show when={metrics().length > 0}>
        <div class="wa-metrics">
          <For each={metrics()}>
            {(metric) => (
              <div class="crm-glance-cell">
                <span class="crm-glance-label">{metric.label}</span>
                <span class="crm-glance-value">{format.number(metric.value)}</span>
              </div>
            )}
          </For>
        </div>
      </Show>
      <div class="wa-toolbar">
        <div class="wa-view-switch">
          <Button
            type="button"
            size="sm"
            variant={view() === "table" ? "default" : "outline"}
            aria-pressed={view() === "table" ? "true" : "false"}
            onClick={() => setView("table")}
          >
            {t("crm.wa.view.table")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={view() === "board" ? "default" : "outline"}
            aria-pressed={view() === "board" ? "true" : "false"}
            onClick={() => setView("board")}
          >
            {t("crm.wa.view.board")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={view() === "campaigns" ? "default" : "outline"}
            aria-pressed={view() === "campaigns" ? "true" : "false"}
            onClick={() => setView("campaigns")}
          >
            {t("crm.wa.view.campaigns")}
          </Button>
        </div>
        <Field label={t("crm.search")}>
          <Input
            type="search"
            value={filters.query}
            onValueChange={(value) =>
              setFilters((draft) => {
                draft.query = value;
              })
            }
          />
        </Field>
        <WaSelect
          label={t("crm.wa.filter.connection")}
          options={[ALL, ...props.whatsapp.connections.map((connection) => connection.connectionId)]}
          value={filters.connectionId}
          text={(value) => (value === ALL ? t("crm.wa.filter.all") : connectionLabel(value))}
          onChange={(value) =>
            setFilters((draft) => {
              draft.connectionId = value;
            })
          }
        />
        <WaSelect
          label={t("crm.wa.filter.agent")}
          options={[ALL, ...props.agents.map((agent) => agent.id)]}
          value={filters.agentId}
          text={(value) => (value === ALL ? t("crm.wa.filter.all") : agentName(value))}
          onChange={(value) =>
            setFilters((draft) => {
              draft.agentId = value;
            })
          }
        />
        <Show when={data.pipelines.length > 0}>
          <WaSelect
            label={t("crm.wa.filter.pipeline")}
            options={data.pipelines.map((entry) => entry.pipeline.pipelineId)}
            value={pipeline()?.pipeline.pipelineId ?? ""}
            text={(value) =>
              data.pipelines.find((entry) => entry.pipeline.pipelineId === value)?.pipeline.name ?? value
            }
            onChange={(value) =>
              setFilters((draft) => {
                draft.pipelineId = value;
              })
            }
          />
        </Show>
        <WaSelect
          label={t("crm.wa.filter.status")}
          options={STATUS_FILTERS}
          value={filters.status}
          text={(value) =>
            value === "all"
              ? t("crm.wa.filter.all")
              : value === "paused"
                ? t("crm.wa.contact.paused")
                : value === "blocked"
                  ? t("crm.wa.contact.blocked")
                  : value === "owner_authorized"
                    ? t("crm.wa.optIn.ownerAuthorized")
                    : t(WA_OPT_IN_KEY[value])
          }
          onChange={(value) =>
            setFilters((draft) => {
              draft.status = value;
            })
          }
        />
        <div class="wa-toolbar-actions">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={data.contacts.length === 0}
            title={t("crm.wa.board.exportCsvNote")}
            onClick={() => downloadWaContactsCsv(data.contacts)}
          >
            <Download aria-hidden="true" />
            {t("crm.wa.board.exportCsv")}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setDialog("pipeline")}>
            <Plus aria-hidden="true" />
            {t("crm.wa.pipeline.create")}
          </Button>
          <Show when={pipeline()}>
            <Button type="button" size="sm" variant="outline" onClick={() => setDialog("stage")}>
              <Plus aria-hidden="true" />
              {t("crm.wa.stage.create")}
            </Button>
          </Show>
          <Button type="button" size="sm" variant="outline" onClick={() => setDialog("import")}>
            <Upload aria-hidden="true" />
            {t("crm.wa.import.button")}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setDialog("contact")}>
            <Plus aria-hidden="true" />
            {t("crm.wa.contact.create")}
          </Button>
          <Button type="button" size="sm" onClick={() => setDialog("campaign")}>
            <Plus aria-hidden="true" />
            {t("crm.wa.campaign.create")}
          </Button>
        </div>
      </div>

      <Show when={data.loading}>
        <p class="wa-muted wa-loading">{t("crm.customer.loading")}</p>
      </Show>
      <Show when={!data.loading && view() === "table"}>{contactTable()}</Show>
      <Show when={!data.loading && view() === "board"}>
        <Show
          when={pipeline()}
          fallback={
            <>
              <div class="crm-empty">
                <h2>{t("crm.wa.board.noPipeline")}</h2>
                <p>{t("crm.wa.board.noPipelineBody")}</p>
                <Button type="button" size="sm" onClick={() => setDialog("pipeline")}>
                  {t("crm.wa.pipeline.create")}
                </Button>
              </div>
              <Show when={visible().length > 0}>
                <div class="wa-board">{column(null)}</div>
              </Show>
            </>
          }
        >
          <p class="wa-muted wa-board-help">{t("crm.wa.board.howItWorks")}</p>
          <div class="wa-board">
            <Show when={columnContacts(null).length > 0}>{column(null)}</Show>
            <For each={stages()}>{(stage) => column(stage)}</For>
          </div>
        </Show>
      </Show>
      <Show when={!data.loading && view() === "campaigns"}>
        <CampaignList
          campaigns={data.campaigns}
          stats={data.stats}
          busy={busy()}
          agentName={agentName}
          connectionLabel={connectionLabel}
          onStatus={(campaign, status) => void run(() => actions().setCampaignStatus(campaign.campaignId, status))}
          onRetry={() => void load()}
        />
      </Show>

      <Show when={dialog() === "pipeline"}>
        <PipelineDialog
          busy={busy()}
          onClose={() => setDialog(null)}
          onCreate={async (name, kind) => {
            const ok = await run(async () => {
              const created = await actions().createPipeline({ name, kind });
              setFilters((draft) => {
                draft.pipelineId = created.pipeline.pipelineId;
              });
            });
            if (ok) setDialog(null);
          }}
        />
      </Show>
      <Show when={dialog() === "stage" && pipeline()}>
        {(current) => (
          <StageDialog
            stages={stages()}
            busy={busy()}
            onClose={() => setDialog(null)}
            onCreate={async (name, position) => {
              const ok = await run(() => actions().createStage(current().pipeline.pipelineId, name, position));
              if (ok) setDialog(null);
            }}
          />
        )}
      </Show>
      <Show when={dialog() === "contact"}>
        <ContactDialog
          whatsapp={props.whatsapp}
          agents={props.agents}
          owners={data.owners}
          pipelines={data.pipelines}
          boardPipelineId={pipeline()?.pipeline.pipelineId ?? null}
          defaultConnectionId={filters.connectionId === ALL ? null : filters.connectionId}
          busy={busy()}
          onClose={() => setDialog(null)}
          onCreate={async (input) => {
            const ok = await run(() => actions().upsertContact(input));
            if (ok) setDialog(null);
          }}
        />
      </Show>
      <Show when={dialog() === "import"}>
        <ImportDialog
          whatsapp={props.whatsapp}
          agents={props.agents}
          owners={data.owners}
          pipelines={data.pipelines}
          boardPipelineId={pipeline()?.pipeline.pipelineId ?? null}
          defaultConnectionId={filters.connectionId === ALL ? null : filters.connectionId}
          busy={busy()}
          onClose={() => setDialog(null)}
          onImport={async (input) => {
            let result: WaImportResult | null = null;
            const ok = await run(async () => {
              result = await actions().importContactsCsv(input);
            });
            return ok ? result : null;
          }}
        />
      </Show>
      <ConfirmDialog
        open={confirmDelete()}
        tone="destructive"
        title={t("crm.wa.table.deleteTitle", { count: picked().length })}
        description={t("crm.wa.table.deleteBody")}
        confirmLabel={t("crm.wa.contact.deleteConfirm")}
        pending={busy()}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={deletePicked}
      />
      <Show when={dialog() === "campaign"}>
        <CampaignDialog
          whatsapp={props.whatsapp}
          agents={props.agents}
          owners={data.owners}
          contacts={data.contacts}
          pipelines={data.pipelines}
          boardPipelineId={pipeline()?.pipeline.pipelineId ?? null}
          defaultConnectionId={filters.connectionId === ALL ? null : filters.connectionId}
          busy={busy()}
          onClose={() => setDialog(null)}
          onCreate={async (input) => {
            let note = "";
            const ok = await run(async () => {
              const result = await actions().createCampaign(input);
              note = t("crm.wa.campaign.createdNote", {
                added: result.added,
                skipped: result.skipped.length,
              });
            });
            if (ok) {
              toast.success(note);
              setDialog(null);
              setView("campaigns");
            }
          }}
        />
      </Show>
    </div>
  );
}

function CampaignList(props: {
  campaigns: WaCampaign[];
  stats: Record<string, Record<string, number> | null>;
  busy: boolean;
  agentName: (agentId: string) => string;
  connectionLabel: (connectionId: string) => string;
  onStatus: (campaign: WaCampaign, status: WaCampaign["status"]) => void;
  onRetry: () => void;
}) {
  const { t, format } = useText();
  return (
    <div class="wa-campaigns">
      <Show when={props.campaigns.length === 0}>
        <div class="crm-empty">
          <h2>{t("crm.wa.campaign.none")}</h2>
        </div>
      </Show>
      <ul class="crm-cards">
        <For each={props.campaigns}>
          {(campaign) => {
            const stats = () => props.stats[campaign.campaignId] ?? null;
            const entries = () => Object.entries(stats() ?? {}).filter(([key]) => key !== "total");
            return (
              <li class="crm-card">
                <div class="crm-card-head">
                  <h3 class="crm-card-title">{campaign.name}</h3>
                  <Badge variant="secondary">{t(WA_CAMPAIGN_KEY[campaign.status])}</Badge>
                </div>
                <p class="wa-muted" dir="auto">
                  {campaign.objective}
                </p>
                <p class="wa-muted">
                  {props.agentName(campaign.agentId)} · {props.connectionLabel(campaign.connectionId)}
                </p>
                <Show
                  when={stats()}
                  fallback={
                    <p class="wa-error" role="alert">
                      {t("crm.wa.campaign.statsUnavailable")}{" "}
                      <Button type="button" size="sm" variant="outline" onClick={props.onRetry}>
                        {t("crm.wa.retry")}
                      </Button>
                    </p>
                  }
                >
                  {(current) => (
                    <p class="wa-muted">
                      {t("crm.wa.campaign.statsTotal", { count: current().total ?? 0 })}
                      <For each={entries()}>
                        {([key, value]) => (
                          <>
                            {" · "}
                            {WA_RECIPIENT_STATUS_KEY[key] ? t(WA_RECIPIENT_STATUS_KEY[key]) : key}:{" "}
                            {format.number(value)}
                          </>
                        )}
                      </For>
                    </p>
                  )}
                </Show>
                <div class="crm-card-actions">
                  <Show when={campaign.status === "draft"}>
                    <Button
                      type="button"
                      size="sm"
                      disabled={props.busy}
                      onClick={() => props.onStatus(campaign, "running")}
                    >
                      {t("crm.wa.campaign.approveStart")}
                    </Button>
                  </Show>
                  <Show when={campaign.status === "running"}>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={props.busy}
                      onClick={() => props.onStatus(campaign, "paused")}
                    >
                      {t("crm.wa.campaign.pause")}
                    </Button>
                  </Show>
                  <Show when={campaign.status === "paused"}>
                    <Button
                      type="button"
                      size="sm"
                      disabled={props.busy}
                      onClick={() => props.onStatus(campaign, "running")}
                    >
                      {t("crm.wa.campaign.resume")}
                    </Button>
                  </Show>
                  <Show
                    when={campaign.status === "draft" || campaign.status === "running" || campaign.status === "paused"}
                  >
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive-ghost"
                      disabled={props.busy}
                      onClick={() => props.onStatus(campaign, "cancelled")}
                    >
                      {t("crm.wa.campaign.cancel")}
                    </Button>
                  </Show>
                </div>
              </li>
            );
          }}
        </For>
      </ul>
    </div>
  );
}

function PipelineDialog(props: {
  busy: boolean;
  onClose: () => void;
  onCreate: (name: string, kind: WaPipelineKind) => Promise<void>;
}) {
  const { t } = useText();
  const [form, setForm] = createStore<{ name: string; kind: WaPipelineKind }>({ name: "", kind: "sales" });
  return (
    <WaDialog
      title={t("crm.wa.pipeline.createTitle")}
      submit={t("crm.wa.pipeline.create")}
      valid={form.name.trim() !== "" && form.name.trim().length <= WA_LIMITS.name}
      busy={props.busy}
      onClose={props.onClose}
      onSubmit={() => void props.onCreate(form.name.trim(), form.kind)}
    >
      <Field
        label={t("crm.wa.pipeline.name")}
        error={waTooLong(t, t("crm.wa.pipeline.name"), form.name.trim(), WA_LIMITS.name)}
      >
        <Input
          maxlength={WA_LIMITS.name}
          value={form.name}
          onValueChange={(value) =>
            setForm((draft) => {
              draft.name = value;
            })
          }
        />
      </Field>
      <WaSelect
        label={t("crm.wa.pipeline.kind")}
        options={WA_PIPELINE_KINDS}
        value={form.kind}
        text={(kind) => t(WA_PIPELINE_KIND_KEY[kind])}
        onChange={(kind) =>
          setForm((draft) => {
            draft.kind = kind;
          })
        }
      />
    </WaDialog>
  );
}

function StageDialog(props: {
  stages: readonly WaPipelineStage[];
  busy: boolean;
  onClose: () => void;
  onCreate: (name: string, position: number) => Promise<void>;
}) {
  const { t } = useText();
  const [form, setForm] = createStore({ name: "", position: String(props.stages.length) });
  const positionLabel = (value: string) => {
    const index = Number(value);
    if (index <= 0) return t("crm.wa.stage.positionStart");
    const after = props.stages[index - 1];
    return after ? t("crm.wa.stage.positionAfter", { name: after.name }) : t("crm.wa.stage.positionEnd");
  };
  return (
    <WaDialog
      title={t("crm.wa.stage.createTitle")}
      submit={t("crm.wa.stage.create")}
      valid={form.name.trim() !== "" && form.name.trim().length <= WA_LIMITS.name}
      busy={props.busy}
      onClose={props.onClose}
      onSubmit={() => void props.onCreate(form.name.trim(), Number(form.position))}
    >
      <Field
        label={t("crm.wa.stage.name")}
        error={waTooLong(t, t("crm.wa.stage.name"), form.name.trim(), WA_LIMITS.name)}
      >
        <Input
          maxlength={WA_LIMITS.name}
          value={form.name}
          onValueChange={(value) =>
            setForm((draft) => {
              draft.name = value;
            })
          }
        />
      </Field>
      <WaSelect
        label={t("crm.wa.stage.position")}
        options={Array.from({ length: props.stages.length + 1 }, (_, index) => String(index))}
        value={form.position}
        text={positionLabel}
        onChange={(value) =>
          setForm((draft) => {
            draft.position = value;
          })
        }
      />
    </WaDialog>
  );
}

function ownerAgentId(owners: readonly WaConnectionAgent[], connectionId: string): string {
  return owners.find((owner) => owner.connectionId === connectionId)?.agentId ?? "";
}

function defaultConnectionId(
  connections: WaCrmProps["connections"],
  owners: readonly WaConnectionAgent[],
  preferred: string | null,
): string {
  if (preferred && connections.some((connection) => connection.connectionId === preferred)) return preferred;
  const owned = connections.find((connection) => ownerAgentId(owners, connection.connectionId) !== "");
  return owned?.connectionId ?? connections[0]?.connectionId ?? "";
}

function pipelineCoherent(entry: WaPipelineWithStages, connectionId: string, agentId: string): boolean {
  const { pipeline } = entry;
  return (
    (pipeline.connectionId === null || pipeline.connectionId === connectionId) &&
    (pipeline.agentId === null || (agentId !== "" && pipeline.agentId === agentId))
  );
}

function coherentPipelineId(
  pipelines: readonly WaPipelineWithStages[],
  preferredId: string | null,
  connectionId: string,
  agentId: string,
): string {
  const preferred = pipelines.find((entry) => entry.pipeline.pipelineId === preferredId);
  if (preferred && pipelineCoherent(preferred, connectionId, agentId)) return preferred.pipeline.pipelineId;
  return pipelines.find((entry) => pipelineCoherent(entry, connectionId, agentId))?.pipeline.pipelineId ?? NONE;
}

interface WaDialogScopeProps {
  whatsapp: WaCrmProps;
  agents: readonly CrmAgent[];
  owners: readonly WaConnectionAgent[];
  pipelines: readonly WaPipelineWithStages[];
  boardPipelineId: string | null;
  defaultConnectionId: string | null;
  busy: boolean;
  onClose: () => void;
}

function initialScope(props: WaDialogScopeProps): { connectionId: string; agentId: string; pipelineId: string } {
  const connectionId = defaultConnectionId(props.whatsapp.connections, props.owners, props.defaultConnectionId);
  const agentId = ownerAgentId(props.owners, connectionId);
  return {
    connectionId,
    agentId,
    pipelineId: coherentPipelineId(props.pipelines, props.boardPipelineId, connectionId, agentId),
  };
}

function ConnectionAgentFields(props: {
  whatsapp: WaCrmProps;
  agents: readonly CrmAgent[];
  connectionId: string;
  agentId: string;
  onConnection: (connectionId: string) => void;
}) {
  const { t } = useText();
  return (
    <>
      <WaSelect
        label={t("crm.wa.filter.connection")}
        options={props.whatsapp.connections.map((connection) => connection.connectionId)}
        value={props.connectionId}
        text={(value) =>
          props.whatsapp.connections.find((connection) => connection.connectionId === value)?.label ?? value
        }
        onChange={props.onConnection}
      />
      <Field label={t("crm.wa.filter.agent")}>
        <Show
          when={props.agentId}
          fallback={
            <Show when={props.connectionId}>
              <p class="wa-error" role="alert">
                {t("crm.wa.dialog.noOwner")}
              </p>
            </Show>
          }
        >
          <span class="crm-static">
            {props.agents.find((agent) => agent.id === props.agentId)?.name ?? props.agentId}
          </span>
        </Show>
      </Field>
    </>
  );
}

function PipelineField(props: {
  pipelines: readonly WaPipelineWithStages[];
  pipelineId: string;
  connectionId: string;
  agentId: string;
  onChange: (pipelineId: string) => void;
}) {
  const { t } = useText();
  const options = () =>
    props.pipelines
      .filter((entry) => pipelineCoherent(entry, props.connectionId, props.agentId))
      .map((entry) => entry.pipeline.pipelineId);
  return (
    <Show when={options().length > 0}>
      <WaSelect
        label={t("crm.wa.filter.pipeline")}
        options={[NONE, ...options()]}
        value={props.pipelineId}
        text={(value) =>
          value === NONE
            ? t("crm.wa.pipeline.none")
            : (props.pipelines.find((entry) => entry.pipeline.pipelineId === value)?.pipeline.name ?? value)
        }
        onChange={props.onChange}
      />
    </Show>
  );
}

function StageField(props: {
  stages: readonly WaPipelineStage[];
  stageId: string;
  onChange: (stageId: string) => void;
}) {
  const { t } = useText();
  return (
    <Show when={props.stages.length > 0}>
      <WaSelect
        label={t("crm.wa.field.stage")}
        options={[NONE, ...props.stages.map((stage) => stage.stageId)]}
        value={props.stageId}
        text={(value) =>
          value === NONE
            ? t("crm.wa.board.noStage")
            : (props.stages.find((stage) => stage.stageId === value)?.name ?? value)
        }
        onChange={props.onChange}
      />
    </Show>
  );
}

function scopeOnConnection(
  props: WaDialogScopeProps,
  currentPipelineId: string,
  connectionId: string,
): { connectionId: string; agentId: string; pipelineId: string } {
  const agentId = ownerAgentId(props.owners, connectionId);
  const current = props.pipelines.find((entry) => entry.pipeline.pipelineId === currentPipelineId);
  const pipelineId =
    current && pipelineCoherent(current, connectionId, agentId)
      ? currentPipelineId
      : coherentPipelineId(props.pipelines, props.boardPipelineId, connectionId, agentId);
  return { connectionId, agentId, pipelineId };
}

function firstStageId(pipelines: readonly WaPipelineWithStages[], pipelineId: string): string {
  const entry = pipelines.find((candidate) => candidate.pipeline.pipelineId === pipelineId);
  const stages = [...(entry?.stages ?? [])].sort((a, b) => a.position - b.position);
  return stages[0]?.stageId ?? NONE;
}

function ContactDialog(
  props: WaDialogScopeProps & {
    onCreate: (input: Parameters<WaCrmProps["actions"]["upsertContact"]>[0]) => Promise<void>;
  },
) {
  const { t } = useText();
  const scope = untrack(() => initialScope(props));
  const [form, setForm] = createStore({
    ...scope,
    phone: "",
    name: "",
    company: "",
    city: "",
    segment: "",
    optInSource: "",
    ownerAuthorized: false,
    stageId: firstStageId(
      untrack(() => props.pipelines),
      scope.pipelineId,
    ),
  });
  const stages = () =>
    [...(props.pipelines.find((entry) => entry.pipeline.pipelineId === form.pipelineId)?.stages ?? [])].sort(
      (a, b) => a.position - b.position,
    );
  const tooLong = (label: string, value: string, limit: number) => waTooLong(t, label, value.trim(), limit);
  const valid = () =>
    form.connectionId !== "" &&
    form.agentId !== "" &&
    form.phone.trim() !== "" &&
    form.phone.trim().length <= WA_LIMITS.phone &&
    form.name.trim().length <= WA_LIMITS.name &&
    form.company.trim().length <= WA_LIMITS.name &&
    form.city.trim().length <= WA_LIMITS.name &&
    form.segment.trim().length <= WA_LIMITS.name &&
    form.optInSource.trim().length <= WA_LIMITS.source;
  return (
    <WaDialog
      title={t("crm.wa.contact.createTitle")}
      submit={t("crm.wa.contact.create")}
      valid={valid()}
      busy={props.busy}
      onClose={props.onClose}
      onSubmit={() =>
        void props.onCreate({
          connectionId: form.connectionId,
          agentId: form.agentId,
          phone: form.phone.trim(),
          name: form.name.trim() || null,
          company: form.company.trim() || null,
          city: form.city.trim() || null,
          segment: form.segment.trim() || null,
          pipelineId: form.pipelineId === NONE ? null : form.pipelineId,
          stageId: form.stageId === NONE ? null : form.stageId,
          optInStatus: form.optInSource.trim() ? "granted" : "unknown",
          optInSource: form.optInSource.trim() || null,
          ownerAuthorizationSource: form.ownerAuthorized ? "owner_approval" : null,
        })
      }
    >
      <ConnectionAgentFields
        whatsapp={props.whatsapp}
        agents={props.agents}
        connectionId={form.connectionId}
        agentId={form.agentId}
        onConnection={(value) =>
          setForm((draft) => {
            Object.assign(draft, scopeOnConnection(props, draft.pipelineId, value));
            draft.stageId = firstStageId(props.pipelines, draft.pipelineId);
          })
        }
      />
      <Field label={t("crm.field.phone")} required error={tooLong(t("crm.field.phone"), form.phone, WA_LIMITS.phone)}>
        <Input
          type="tel"
          maxlength={WA_LIMITS.phone}
          value={form.phone}
          onValueChange={(value) =>
            setForm((draft) => {
              draft.phone = value;
            })
          }
        />
      </Field>
      <Field label={t("crm.field.name")} error={tooLong(t("crm.field.name"), form.name, WA_LIMITS.name)}>
        <Input
          maxlength={WA_LIMITS.name}
          value={form.name}
          onValueChange={(value) =>
            setForm((draft) => {
              draft.name = value;
            })
          }
        />
      </Field>
      <Field label={t("crm.wa.field.company")} error={tooLong(t("crm.wa.field.company"), form.company, WA_LIMITS.name)}>
        <Input
          maxlength={WA_LIMITS.name}
          value={form.company}
          onValueChange={(value) =>
            setForm((draft) => {
              draft.company = value;
            })
          }
        />
      </Field>
      <Field label={t("crm.wa.field.city")} error={tooLong(t("crm.wa.field.city"), form.city, WA_LIMITS.name)}>
        <Input
          maxlength={WA_LIMITS.name}
          value={form.city}
          onValueChange={(value) =>
            setForm((draft) => {
              draft.city = value;
            })
          }
        />
      </Field>
      <Field label={t("crm.wa.field.segment")} error={tooLong(t("crm.wa.field.segment"), form.segment, WA_LIMITS.name)}>
        <Input
          maxlength={WA_LIMITS.name}
          value={form.segment}
          onValueChange={(value) =>
            setForm((draft) => {
              draft.segment = value;
            })
          }
        />
      </Field>
      <Field
        label={t("crm.wa.field.optInSource")}
        error={tooLong(t("crm.wa.field.optInSource"), form.optInSource, WA_LIMITS.source)}
      >
        <Input
          maxlength={WA_LIMITS.source}
          value={form.optInSource}
          onValueChange={(value) =>
            setForm((draft) => {
              draft.optInSource = value;
            })
          }
        />
      </Field>
      <label class="wa-pick-row" for="wa-contact-owner-authorized">
        <Checkbox
          id="wa-contact-owner-authorized"
          checked={form.ownerAuthorized}
          onChange={(event) =>
            setForm((draft) => {
              draft.ownerAuthorized = event.currentTarget.checked;
            })
          }
        />
        <span>{t("crm.wa.contact.ownerAuthorize")}</span>
      </label>
      <PipelineField
        pipelines={props.pipelines}
        pipelineId={form.pipelineId}
        connectionId={form.connectionId}
        agentId={form.agentId}
        onChange={(value) =>
          setForm((draft) => {
            draft.pipelineId = value;
            draft.stageId = firstStageId(props.pipelines, value);
          })
        }
      />
      <StageField
        stages={stages()}
        stageId={form.stageId}
        onChange={(value) =>
          setForm((draft) => {
            draft.stageId = value;
          })
        }
      />
    </WaDialog>
  );
}

function ImportDialog(
  props: WaDialogScopeProps & {
    onImport: (input: Parameters<WaCrmProps["actions"]["importContactsCsv"]>[0]) => Promise<WaImportResult | null>;
  },
) {
  const { t } = useText();
  const scope = untrack(() => initialScope(props));
  const [form, setForm] = createStore({
    ...scope,
    csv: "",
    optInSource: "",
    ownerAuthorized: false,
    stageId: firstStageId(
      untrack(() => props.pipelines),
      scope.pipelineId,
    ),
  });
  const [result, setResult] = createSignal<WaImportResult | null>(null);
  const [fileError, setFileError] = createSignal<string | null>(null);
  const stages = () =>
    [...(props.pipelines.find((entry) => entry.pipeline.pipelineId === form.pipelineId)?.stages ?? [])].sort(
      (a, b) => a.position - b.position,
    );
  const csvTooLarge = () => form.csv.length > WA_LIMITS.csv;
  const valid = () =>
    form.connectionId !== "" &&
    form.agentId !== "" &&
    form.csv.trim() !== "" &&
    !csvTooLarge() &&
    fileError() === null &&
    form.optInSource.trim().length <= WA_LIMITS.source;
  const readFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > WA_LIMITS.csv) {
      setFileError(t("crm.wa.import.tooLarge", { limit: WA_LIMITS.csv }));
      return;
    }
    const text = await file.text();
    if (text.length > WA_LIMITS.csv) {
      setFileError(t("crm.wa.import.tooLarge", { limit: WA_LIMITS.csv }));
      return;
    }
    setFileError(null);
    setForm((draft) => {
      draft.csv = text;
    });
  };
  return (
    <WaDialog
      title={t("crm.wa.import.title")}
      submit={t("crm.wa.import.submit")}
      valid={valid()}
      busy={props.busy}
      onClose={props.onClose}
      onSubmit={() =>
        void props
          .onImport({
            connectionId: form.connectionId,
            agentId: form.agentId,
            csv: form.csv,
            optInSource: form.optInSource.trim() || null,
            ownerAuthorizationSource: form.ownerAuthorized ? "approved_list" : null,
            pipelineId: form.pipelineId === NONE ? null : form.pipelineId,
            stageId: form.stageId === NONE ? null : form.stageId,
          })
          .then((next) => {
            if (next) setResult(next);
          })
      }
    >
      <ConnectionAgentFields
        whatsapp={props.whatsapp}
        agents={props.agents}
        connectionId={form.connectionId}
        agentId={form.agentId}
        onConnection={(value) =>
          setForm((draft) => {
            Object.assign(draft, scopeOnConnection(props, draft.pipelineId, value));
            draft.stageId = firstStageId(props.pipelines, draft.pipelineId);
          })
        }
      />
      <Field
        label={t("crm.wa.field.optInSource")}
        error={waTooLong(t, t("crm.wa.field.optInSource"), form.optInSource.trim(), WA_LIMITS.source)}
      >
        <Input
          maxlength={WA_LIMITS.source}
          value={form.optInSource}
          onValueChange={(value) =>
            setForm((draft) => {
              draft.optInSource = value;
            })
          }
        />
      </Field>
      <label class="wa-pick-row" for="wa-import-owner-authorized">
        <Checkbox
          id="wa-import-owner-authorized"
          checked={form.ownerAuthorized}
          onChange={(event) =>
            setForm((draft) => {
              draft.ownerAuthorized = event.currentTarget.checked;
            })
          }
        />
        <span>
          {t("crm.wa.import.ownerAuthorized")}
          <span class="wa-muted"> {t("crm.wa.import.ownerAuthorizedHelp")}</span>
        </span>
      </label>
      <PipelineField
        pipelines={props.pipelines}
        pipelineId={form.pipelineId}
        connectionId={form.connectionId}
        agentId={form.agentId}
        onChange={(value) =>
          setForm((draft) => {
            draft.pipelineId = value;
            draft.stageId = firstStageId(props.pipelines, value);
          })
        }
      />
      <StageField
        stages={stages()}
        stageId={form.stageId}
        onChange={(value) =>
          setForm((draft) => {
            draft.stageId = value;
          })
        }
      />
      <Field label={t("crm.wa.import.file")} error={fileError() ?? undefined}>
        <input
          type="file"
          accept=".csv,text/csv"
          aria-label={t("crm.wa.import.file")}
          onChange={(event) => void readFile(event.currentTarget.files?.[0])}
        />
      </Field>
      <Field
        label={t("crm.wa.import.csv")}
        error={csvTooLarge() ? t("crm.wa.import.tooLarge", { limit: WA_LIMITS.csv }) : undefined}
      >
        <Textarea
          class="wa-csv"
          value={form.csv}
          onValueChange={(value) => {
            setFileError(null);
            setForm((draft) => {
              draft.csv = value;
            });
          }}
        />
      </Field>
      <Show when={result()}>
        {(next) => (
          <div class="wa-import-result" role="status">
            <p>
              {t("crm.wa.import.result", {
                created: next().created,
                duplicates: next().duplicates,
                invalid: next().invalid.length,
              })}
            </p>
            <For each={next().invalid}>
              {(entry) => (
                <p class="wa-error">
                  {t("crm.wa.import.invalidLine", { line: entry.line })}{" "}
                  {waErrorMessage(t, entry.reason, t("crm.wa.error.unknown"))}
                </p>
              )}
            </For>
          </div>
        )}
      </Show>
    </WaDialog>
  );
}

function CampaignDialog(
  props: WaDialogScopeProps & {
    contacts: WaContact[];
    onCreate: (input: Parameters<WaCrmProps["actions"]["createCampaign"]>[0]) => Promise<void>;
  },
) {
  const { t } = useText();
  const scope = untrack(() => initialScope(props));
  const [form, setForm] = createStore<{
    connectionId: string;
    agentId: string;
    pipelineId: string;
    name: string;
    objective: string;
    picked: string[];
  }>({ ...scope, name: "", objective: "", picked: [] });
  const eligible = createMemo(() =>
    props.contacts.filter(
      (contact) =>
        contact.connectionId === form.connectionId &&
        contact.agentId === form.agentId &&
        form.agentId !== "" &&
        contact.optInStatus !== "opted_out" &&
        contact.optInStatus !== "denied" &&
        !contact.blocked,
    ),
  );
  const toggle = (contactId: string, checked: boolean) =>
    setForm((draft) => {
      draft.picked = checked
        ? [...new Set([...draft.picked, contactId])]
        : draft.picked.filter((entry) => entry !== contactId);
    });
  const valid = () =>
    form.connectionId !== "" &&
    form.agentId !== "" &&
    form.name.trim() !== "" &&
    form.name.trim().length <= WA_LIMITS.name &&
    form.objective.trim() !== "" &&
    form.objective.trim().length <= WA_LIMITS.objective &&
    form.picked.length > 0;
  return (
    <WaDialog
      title={t("crm.wa.campaign.createTitle")}
      submit={t("crm.wa.campaign.create")}
      valid={valid()}
      busy={props.busy}
      onClose={props.onClose}
      onSubmit={() =>
        void props.onCreate({
          connectionId: form.connectionId,
          agentId: form.agentId,
          name: form.name.trim(),
          objective: form.objective.trim(),
          pipelineId: form.pipelineId === NONE ? null : form.pipelineId,
          contactIds: [...form.picked],
        })
      }
    >
      <Field
        label={t("crm.wa.campaign.name")}
        required
        error={waTooLong(t, t("crm.wa.campaign.name"), form.name.trim(), WA_LIMITS.name)}
      >
        <Input
          maxlength={WA_LIMITS.name}
          value={form.name}
          onValueChange={(value) =>
            setForm((draft) => {
              draft.name = value;
            })
          }
        />
      </Field>
      <Field
        label={t("crm.wa.campaign.objective")}
        description={t("crm.wa.campaign.objectiveDescription")}
        required
        error={waTooLong(t, t("crm.wa.campaign.objective"), form.objective.trim(), WA_LIMITS.objective)}
      >
        <Textarea
          maxlength={WA_LIMITS.objective}
          value={form.objective}
          onValueChange={(value) =>
            setForm((draft) => {
              draft.objective = value;
            })
          }
        />
      </Field>
      <ConnectionAgentFields
        whatsapp={props.whatsapp}
        agents={props.agents}
        connectionId={form.connectionId}
        agentId={form.agentId}
        onConnection={(value) =>
          setForm((draft) => {
            Object.assign(draft, scopeOnConnection(props, draft.pipelineId, value));
            draft.picked = [];
          })
        }
      />
      <PipelineField
        pipelines={props.pipelines}
        pipelineId={form.pipelineId}
        connectionId={form.connectionId}
        agentId={form.agentId}
        onChange={(value) =>
          setForm((draft) => {
            draft.pipelineId = value;
          })
        }
      />
      <fieldset class="wa-pick-list">
        <legend>{t("crm.wa.campaign.contacts", { count: form.picked.length })}</legend>
        <Show when={eligible().length === 0}>
          <p class="wa-muted">{t("crm.wa.campaign.noEligible")}</p>
        </Show>
        <For each={eligible()}>
          {(contact) => (
            <label class="wa-pick-row" for={`wa-pick-${contact.contactId}`}>
              <Checkbox
                id={`wa-pick-${contact.contactId}`}
                checked={form.picked.includes(contact.contactId)}
                onChange={(event) => toggle(contact.contactId, event.currentTarget.checked)}
              />
              <span>{contact.name ?? contact.phone}</span>
              <span class="wa-muted">{contact.phone}</span>
            </label>
          )}
        </For>
      </fieldset>
    </WaDialog>
  );
}
