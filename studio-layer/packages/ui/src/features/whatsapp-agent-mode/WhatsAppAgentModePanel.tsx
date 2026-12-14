import {
  Button,
  Field,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  SettingsSection,
  SwitchField,
} from "@openbot/ui";
import { createEffect, createSignal, createStore, For, Show, untrack } from "solid-js";
import { useText } from "../../text";
import { AgentAvatar } from "../agents/AgentAvatar";
import { AgentSearchSelect, type AgentSearchSelectAgent, agentOf } from "../agents/AgentSearchSelect";
import {
  WA_MODES,
  type WaConnectionAgent,
  type WaConnectionAgentInput,
  type WaConnectionOption,
  type WaMode,
} from "./wa-model";
import { WA_LIMITS, WaSelect } from "./wa-parts";

/**
 * Send-window fields are being added to the store/contract in parallel
 * (wa_connection_agents.send_window_*). They are optional here so the form
 * tolerates both shapes: the window section only appears when the loaded
 * owner actually carries the fields, and only then are they sent on save.
 * Mask convention from the store: bit 0 = Sunday ... bit 6 = Saturday.
 */
export interface WaSendWindowFields {
  sendWindowStartMinutes: number | null;
  sendWindowEndMinutes: number | null;
  sendWindowDaysMask: number | null;
  sendWindowTimeZone: string | null;
}

export type WaOwnerWithWindow = WaConnectionAgent & Partial<WaSendWindowFields>;
export type WaModeFormInput = WaConnectionAgentInput & Partial<WaSendWindowFields>;

export interface WhatsAppAgentModeSetupProps {
  agents: readonly AgentSearchSelectAgent[];
  connections: readonly WaConnectionOption[];
  owners: readonly WaOwnerWithWindow[];
  /** False while owners are still loading or failed: absence of an owner is not proof yet. */
  ownersReady?: boolean | undefined;
  busy: boolean;
  loadError?: string | null | undefined;
  onRetry?: (() => void) | undefined;
  onSave: (input: WaModeFormInput) => Promise<boolean>;
  onCreateSpecialist?:
    | ((connectionId: string, replaceNonSpecialist: boolean) => Promise<{ agentId: string } | { error: string }>)
    | undefined;
}

const DAY_KEYS = [
  "connector.whatsappAgentMode.day.sun",
  "connector.whatsappAgentMode.day.mon",
  "connector.whatsappAgentMode.day.tue",
  "connector.whatsappAgentMode.day.wed",
  "connector.whatsappAgentMode.day.thu",
  "connector.whatsappAgentMode.day.fri",
  "connector.whatsappAgentMode.day.sat",
] as const;

const MODE_KEY = {
  automatic: "connector.whatsappAgentMode.mode.automatic",
  assisted: "connector.whatsappAgentMode.mode.assisted",
  manual: "connector.whatsappAgentMode.mode.manual",
} as const;

interface ModeForm {
  connectionId: string;
  agentId: string;
  mode: WaMode;
  typingMin: string;
  typingMax: string;
  intervalMinMinutes: string;
  intervalMaxMinutes: string;
  aiTiming: boolean;
  allowProactive: boolean;
  maxMessagesPerDay: string;
  noDailyLimit: boolean;
  windowEnabled: boolean;
  windowStart: string;
  windowEnd: string;
  windowDaysMask: number;
  windowTimeZone: string;
}

const DEFAULT_FORM: ModeForm = {
  connectionId: "",
  agentId: "",
  mode: "automatic",
  typingMin: "25",
  typingMax: "40",
  intervalMinMinutes: "2",
  intervalMaxMinutes: "10",
  aiTiming: true,
  allowProactive: true,
  maxMessagesPerDay: "50",
  noDailyLimit: false,
  windowEnabled: false,
  windowStart: "08:00",
  windowEnd: "18:00",
  windowDaysMask: 0b0111110,
  windowTimeZone: "America/Sao_Paulo",
};

function minutesToTime(minutes: number | null | undefined, fallback: string): string {
  if (minutes === null || minutes === undefined) return fallback;
  const clamped = Math.min(1439, Math.max(0, minutes));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

function timeToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/u.exec(value);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes >= 0 && minutes <= 1439 ? minutes : null;
}

function formOf(owner: WaOwnerWithWindow): ModeForm {
  return {
    connectionId: owner.connectionId,
    agentId: owner.agentId,
    mode: owner.mode,
    typingMin: String(owner.typingMinSeconds),
    typingMax: String(owner.typingMaxSeconds),
    intervalMinMinutes: String(Math.round(owner.intervalMinSeconds / 60)),
    intervalMaxMinutes: String(Math.round(owner.intervalMaxSeconds / 60)),
    aiTiming: owner.aiTiming,
    allowProactive: owner.allowProactive,
    maxMessagesPerDay: owner.maxMessagesPerDay > 0 ? String(owner.maxMessagesPerDay) : "50",
    noDailyLimit: owner.maxMessagesPerDay === 0,
    windowEnabled: owner.sendWindowStartMinutes !== null && owner.sendWindowStartMinutes !== undefined,
    windowStart: minutesToTime(owner.sendWindowStartMinutes, DEFAULT_FORM.windowStart),
    windowEnd: minutesToTime(owner.sendWindowEndMinutes, DEFAULT_FORM.windowEnd),
    windowDaysMask: owner.sendWindowDaysMask ?? DEFAULT_FORM.windowDaysMask,
    windowTimeZone: owner.sendWindowTimeZone ?? DEFAULT_FORM.windowTimeZone,
  };
}

function numberIn(value: string, min: number, max: number): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

export function WhatsAppAgentModeSection(props: { setup: WhatsAppAgentModeSetupProps }) {
  const { t } = useText();
  const [editing, setEditing] = createSignal<WaOwnerWithWindow | null>(null);
  const connectionLabel = (connectionId: string) =>
    props.setup.connections.find((connection) => connection.connectionId === connectionId)?.label ?? connectionId;
  const connectionState = (connectionId: string) =>
    props.setup.connections.find((connection) => connection.connectionId === connectionId)?.state;
  const modeText = (mode: WaMode) => t(MODE_KEY[mode]);
  return (
    <>
      <SettingsSection title={t("connector.whatsappAgentMode.listTitle")}>
        <ItemGroup class="settings-modal-card">
          <For each={props.setup.owners} keyed={(owner) => owner.connectionId}>
            {(owner) => (
              <Item class="settings-modal-row">
                <ItemMedia>
                  <AgentAvatar agent={agentOf(props.setup.agents, owner().agentId)} />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>{connectionLabel(owner().connectionId)}</ItemTitle>
                  <ItemDescription>
                    {t("connector.whatsappAgentMode.rowNote", {
                      agent: agentOf(props.setup.agents, owner().agentId)?.name ?? owner().agentId,
                      mode: modeText(owner().mode),
                    })}
                    <Show when={connectionState(owner().connectionId) === "connected"}>
                      <> · {t("connector.whatsappAgentMode.stateConnected")}</>
                    </Show>
                  </ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={props.setup.busy}
                    aria-label={t("connector.whatsapp.rowAction", {
                      action: t("connector.whatsappAgentMode.edit"),
                      name: connectionLabel(owner().connectionId),
                    })}
                    onClick={() => setEditing({ ...owner() })}
                  >
                    {t("connector.whatsappAgentMode.edit")}
                  </Button>
                </ItemActions>
              </Item>
            )}
          </For>
        </ItemGroup>
      </SettingsSection>
      <SettingsSection
        title={t("connector.whatsappAgentMode.setupTitle")}
        description={t("connector.whatsappAgentMode.description")}
      >
        <WhatsAppAgentModeForm setup={props.setup} editing={editing()} />
      </SettingsSection>
    </>
  );
}

export function WhatsAppAgentModeForm(props: {
  setup: WhatsAppAgentModeSetupProps;
  fixedConnectionId?: string | undefined;
  editing?: WaOwnerWithWindow | null | undefined;
  onSaved?: (() => void) | undefined;
}) {
  const { t } = useText();
  const [form, setForm] = createStore<ModeForm>({ ...DEFAULT_FORM });
  const [saving, setSaving] = createSignal(false);
  const [saved, setSaved] = createSignal(false);
  const [touched, setTouched] = createSignal(false);
  const [creating, setCreating] = createSignal(false);
  const [specialistError, setSpecialistError] = createSignal<string | null>(null);
  const [autoEnsuredFor, setAutoEnsuredFor] = createSignal<string | null>(null);
  const [syncedForm, setSyncedForm] = createSignal<string | null>(null);
  const syncForm = (next: ModeForm) => {
    setForm((draft) => Object.assign(draft, next));
    setSyncedForm(JSON.stringify(next));
  };
  const [pickedConnectionId, setPickedConnectionId] = createSignal<string | null>(null);

  const ownerOf = (connectionId: string) => props.setup.owners.find((owner) => owner.connectionId === connectionId);
  const connectionLabel = (connectionId: string) =>
    props.setup.connections.find((connection) => connection.connectionId === connectionId)?.label ?? connectionId;

  createEffect(
    () => props.editing,
    (editing) => {
      if (!editing) return;
      setTouched(true);
      setSaved(false);
      syncForm(formOf(editing));
    },
  );

  createEffect(
    () => ({
      connections: props.setup.connections,
      owners: props.setup.owners,
      agents: props.setup.agents,
      fixed: props.fixedConnectionId,
    }),
    ({ connections, owners, fixed }) => {
      const current = untrack(() => ({ ...form }));
      const unedited = untrack(syncedForm) === JSON.stringify(current);
      const awaitingOwner = current.connectionId !== "" && current.agentId === "";
      if (untrack(touched) && !unedited && !awaitingOwner) return;
      if (awaitingOwner) {
        const owner = owners.find((entry) => entry.connectionId === current.connectionId);
        if (owner) {
          syncForm(formOf(owner));
          return;
        }
        if (untrack(touched) && !unedited) return;
      }
      if (fixed) {
        const owner = owners.find((entry) => entry.connectionId === fixed);
        // After an agent-controlled link the backend already created the
        // specialist as owner, so the form opens with it selected. With no
        // owner yet, agentId stays empty on purpose: no silent agents[0]
        // pick — the user creates the specialist or chooses explicitly.
        if (owner) syncForm(formOf(owner));
        else
          setForm((draft) => {
            draft.connectionId = fixed;
          });
        return;
      }
      const first = owners[0];
      if (first) {
        syncForm(formOf(first));
        return;
      }
      setForm((draft) => {
        if (!draft.connectionId) draft.connectionId = connections[0]?.connectionId ?? "";
      });
    },
  );

  const pickConnection = (connectionId: string) => {
    setPickedConnectionId(connectionId);
    setTouched(true);
    setSaved(false);
    const owner = ownerOf(connectionId);
    if (owner) syncForm(formOf(owner));
    else
      setForm((draft) => {
        draft.connectionId = connectionId;
        draft.agentId = "";
        draft.windowEnabled = false;
      });
  };

  const parsed = () => {
    const typingMin = numberIn(form.typingMin, 25, 40);
    const typingMax = numberIn(form.typingMax, 25, 40);
    const intervalMin = numberIn(form.intervalMinMinutes, 2, 10);
    const intervalMax = numberIn(form.intervalMaxMinutes, 2, 10);
    const daily = form.noDailyLimit ? 0 : numberIn(form.maxMessagesPerDay, 1, 100000);
    if (
      !form.connectionId ||
      !form.agentId ||
      typingMin === null ||
      typingMax === null ||
      intervalMin === null ||
      intervalMax === null ||
      daily === null ||
      typingMin > typingMax ||
      intervalMin > intervalMax
    )
      return null;
    const owner = ownerOf(form.connectionId);
    const windowSupported = owner !== undefined && owner.sendWindowStartMinutes !== undefined;
    const windowStart = timeToMinutes(form.windowStart);
    const windowEnd = timeToMinutes(form.windowEnd);
    if (
      windowSupported &&
      form.windowEnabled &&
      (windowStart === null || windowEnd === null || form.windowDaysMask < 1 || !form.windowTimeZone.trim())
    )
      return null;
    return {
      connectionId: form.connectionId,
      agentId: form.agentId,
      mode: form.mode,
      typingMinSeconds: typingMin,
      typingMaxSeconds: typingMax,
      intervalMinSeconds: intervalMin * 60,
      intervalMaxSeconds: intervalMax * 60,
      aiTiming: form.aiTiming,
      allowProactive: form.allowProactive,
      maxMessagesPerDay: daily,
      ...(windowSupported
        ? form.windowEnabled
          ? {
              sendWindowStartMinutes: windowStart,
              sendWindowEndMinutes: windowEnd === 0 ? 1440 : windowEnd,
              sendWindowDaysMask: form.windowDaysMask,
              sendWindowTimeZone: form.windowTimeZone.trim(),
            }
          : {
              sendWindowStartMinutes: null,
              sendWindowEndMinutes: null,
              sendWindowDaysMask: null,
              sendWindowTimeZone: null,
            }
        : {}),
    } satisfies WaModeFormInput;
  };
  const invalid = () => touched() && parsed() === null;

  const save = async () => {
    const input = parsed();
    if (!input || saving()) return;
    setSaving(true);
    setSaved(false);
    try {
      if (await props.setup.onSave(input)) {
        setSyncedForm(JSON.stringify({ ...form }));
        setSaved(true);
        props.onSaved?.();
      }
    } finally {
      setSaving(false);
    }
  };

  const ownerAgent = () => agentOf(props.setup.agents, ownerOf(form.connectionId)?.agentId ?? "");
  const ownerIsSpecialist = () => ownerAgent()?.avatarSeed === "whatsapp-attendant";
  const hasOwner = () => ownerOf(form.connectionId) !== undefined;

  const createSpecialist = async (replaceNonSpecialist: boolean, connectionId = form.connectionId) => {
    if (!props.setup.onCreateSpecialist || creating() || !connectionId) return;
    setCreating(true);
    setSpecialistError(null);
    try {
      const result = await props.setup.onCreateSpecialist(connectionId, replaceNonSpecialist);
      if ("agentId" in result) {
        setTouched(true);
        setSaved(false);
        setForm((draft) => {
          draft.agentId = result.agentId;
        });
      } else {
        setSpecialistError(result.error);
      }
    } finally {
      setCreating(false);
    }
  };

  // No "create specialist" button anywhere: the specialist is ensured
  // automatically when this form opens on a third-mode number (dialog or
  // agentControlled intent) or when the user picks a number here to put it
  // under agent control. A dedicated mode-2 number the user did not pick
  // is never converted just by opening Settings. Owners must be known
  // (loaded without error) before absence of an owner means anything.
  createEffect(
    () => ({
      fixed: props.fixedConnectionId,
      owners: props.setup.owners,
      ownersReady: props.setup.ownersReady,
      connections: props.setup.connections,
      selected: form.connectionId,
      picked: pickedConnectionId(),
    }),
    ({ fixed, owners, ownersReady, connections, selected, picked }) => {
      if (!props.setup.onCreateSpecialist || ownersReady === false) return;
      const target = fixed ?? selected;
      if (!target || untrack(autoEnsuredFor) === target || untrack(creating)) return;
      if (owners.some((entry) => entry.connectionId === target)) return;
      const intent =
        fixed !== undefined ||
        picked === target ||
        connections.find((connection) => connection.connectionId === target)?.agentControlled === true;
      if (!intent) return;
      setAutoEnsuredFor(target);
      setForm((draft) => {
        draft.connectionId = target;
      });
      void createSpecialist(false, target);
    },
  );

  const modeText = (mode: WaMode) => t(MODE_KEY[mode]);
  const windowSupported = () => {
    const owner = ownerOf(form.connectionId);
    return owner !== undefined && owner.sendWindowStartMinutes !== undefined;
  };
  const touch = () => {
    setTouched(true);
    setSaved(false);
  };

  return (
    <div class="wa-mode-form">
      <Show when={props.setup.loadError}>
        {(message) => (
          <div class="wa-error-row" role="alert">
            <span>{message()}</span>
            <Show when={props.setup.onRetry}>
              {(retry) => (
                <Button type="button" size="sm" variant="outline" onClick={() => retry()()}>
                  {t("common.retry")}
                </Button>
              )}
            </Show>
          </div>
        )}
      </Show>
      <Show when={!props.fixedConnectionId}>
        <Show
          when={props.setup.connections.length > 0}
          fallback={<p class="wa-muted">{t("connector.whatsappAgentMode.noConnection")}</p>}
        >
          <WaSelect
            label={t("connector.whatsappAgentMode.connectionLabel")}
            options={props.setup.connections.map((connection) => connection.connectionId)}
            value={form.connectionId}
            text={connectionLabel}
            onChange={pickConnection}
          />
        </Show>
      </Show>
      <Field label={t("connector.whatsappAgentMode.agentLabel")}>
        <AgentSearchSelect
          agents={props.setup.agents}
          agentId={form.agentId}
          label={t("connector.whatsappAgentMode.agentLabel")}
          variant="outline"
          menuClass="whatsapp-agent-picker-menu"
          onChange={(agentId) => {
            setTouched(true);
            setSaved(false);
            setForm((draft) => {
              draft.agentId = agentId;
            });
          }}
        />
      </Field>
      <Show when={creating()}>
        <p class="wa-muted">{t("connector.whatsappAgentMode.creatingSpecialist")}</p>
      </Show>
      <Show when={specialistError()}>
        {(error) => (
          <div>
            <p class="wa-muted">{t("connector.whatsappAgentMode.specialistFailed", { error: error() })}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={creating()}
              onClick={() => void createSpecialist(hasOwner() && !ownerIsSpecialist())}
            >
              {t("connector.whatsappAgentMode.retrySpecialist")}
            </Button>
          </div>
        )}
      </Show>
      <Show when={!creating() && !specialistError() && hasOwner() && ownerIsSpecialist()}>
        <p class="wa-muted">{t("connector.whatsappAgentMode.specialistReady", { agent: ownerAgent()?.name ?? "" })}</p>
      </Show>
      <Show when={!creating() && !specialistError() && hasOwner() && !ownerIsSpecialist()}>
        <div>
          <p class="wa-muted">
            {t("connector.whatsappAgentMode.specialistHandoverNote", { agent: ownerAgent()?.name ?? form.agentId })}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            loading={creating()}
            onClick={() => void createSpecialist(true)}
          >
            {t("connector.whatsappAgentMode.specialistHandover")}
          </Button>
        </div>
      </Show>
      <WaSelect
        label={t("connector.whatsappAgentMode.modeLabel")}
        options={WA_MODES}
        value={form.mode}
        text={modeText}
        onChange={(mode) => {
          setTouched(true);
          setSaved(false);
          setForm((draft) => {
            draft.mode = mode;
            if (mode === "automatic") draft.allowProactive = true;
          });
        }}
      />
      <div class="wa-mode-grid">
        <Field label={t("connector.whatsappAgentMode.typingMin")}>
          <Input
            type="number"
            min="25"
            max="40"
            value={form.typingMin}
            onValueChange={(value) => {
              setTouched(true);
              setForm((draft) => {
                draft.typingMin = value;
              });
            }}
          />
        </Field>
        <Field label={t("connector.whatsappAgentMode.typingMax")}>
          <Input
            type="number"
            min="25"
            max="40"
            value={form.typingMax}
            onValueChange={(value) => {
              setTouched(true);
              setForm((draft) => {
                draft.typingMax = value;
              });
            }}
          />
        </Field>
        <Field label={t("connector.whatsappAgentMode.intervalMin")}>
          <Input
            type="number"
            min="2"
            max="10"
            value={form.intervalMinMinutes}
            onValueChange={(value) => {
              setTouched(true);
              setForm((draft) => {
                draft.intervalMinMinutes = value;
              });
            }}
          />
        </Field>
        <Field label={t("connector.whatsappAgentMode.intervalMax")}>
          <Input
            type="number"
            min="2"
            max="10"
            value={form.intervalMaxMinutes}
            onValueChange={(value) => {
              setTouched(true);
              setForm((draft) => {
                draft.intervalMaxMinutes = value;
              });
            }}
          />
        </Field>
        <Field label={t("connector.whatsappAgentMode.dailyLimit")}>
          <Input
            type="number"
            min="1"
            disabled={form.noDailyLimit}
            value={form.maxMessagesPerDay}
            onValueChange={(value) => {
              setTouched(true);
              setForm((draft) => {
                draft.maxMessagesPerDay = value;
              });
            }}
          />
        </Field>
      </div>
      <ItemGroup class="settings-modal-card">
        <SwitchField
          class="settings-modal-row"
          checked={form.noDailyLimit}
          onChange={(checked) => {
            setTouched(true);
            setForm((draft) => {
              draft.noDailyLimit = checked;
            });
          }}
          label={t("connector.whatsappAgentMode.noDailyLimit")}
          description={t("connector.whatsappAgentMode.noDailyLimitDescription")}
        />
        <SwitchField
          class="settings-modal-row"
          checked={form.aiTiming}
          onChange={(checked) => {
            setTouched(true);
            setForm((draft) => {
              draft.aiTiming = checked;
            });
          }}
          label={t("connector.whatsappAgentMode.aiTiming")}
          description={t("connector.whatsappAgentMode.aiTimingDescription")}
        />
        <SwitchField
          class="settings-modal-row"
          checked={form.allowProactive}
          onChange={(checked) => {
            setTouched(true);
            setForm((draft) => {
              draft.allowProactive = checked;
            });
          }}
          label={t("connector.whatsappAgentMode.allowProactive")}
          description={t("connector.whatsappAgentMode.allowProactiveDescription")}
        />
      </ItemGroup>
      <Show when={windowSupported()}>
        <ItemGroup class="settings-modal-card">
          <SwitchField
            class="settings-modal-row"
            checked={form.windowEnabled}
            onChange={(checked) => {
              touch();
              setForm((draft) => {
                draft.windowEnabled = checked;
              });
            }}
            label={t("connector.whatsappAgentMode.sendWindow")}
            description={t("connector.whatsappAgentMode.sendWindowDescription")}
          />
        </ItemGroup>
        <Show when={form.windowEnabled}>
          <div class="wa-mode-grid">
            <Field label={t("connector.whatsappAgentMode.sendWindowStart")}>
              <Input
                type="time"
                value={form.windowStart}
                onValueChange={(value) => {
                  touch();
                  setForm((draft) => {
                    draft.windowStart = value;
                  });
                }}
              />
            </Field>
            <Field label={t("connector.whatsappAgentMode.sendWindowEnd")}>
              <Input
                type="time"
                value={form.windowEnd}
                onValueChange={(value) => {
                  touch();
                  setForm((draft) => {
                    draft.windowEnd = value;
                  });
                }}
              />
            </Field>
            <Field label={t("connector.whatsappAgentMode.sendWindowTimeZone")}>
              <Input
                type="text"
                maxlength={WA_LIMITS.source}
                value={form.windowTimeZone}
                onValueChange={(value) => {
                  touch();
                  setForm((draft) => {
                    draft.windowTimeZone = value;
                  });
                }}
              />
            </Field>
          </div>
          <Field label={t("connector.whatsappAgentMode.sendWindowDays")}>
            <fieldset class="wa-mode-actions" aria-label={t("connector.whatsappAgentMode.sendWindowDays")}>
              <For each={DAY_KEYS}>
                {(key, index) => {
                  const selected = () => (form.windowDaysMask & (1 << index())) !== 0;
                  return (
                    <Button
                      type="button"
                      size="sm"
                      variant={selected() ? "default" : "outline"}
                      aria-pressed={selected() ? "true" : "false"}
                      onClick={() => {
                        touch();
                        setForm((draft) => {
                          draft.windowDaysMask ^= 1 << index();
                        });
                      }}
                    >
                      {t(key)}
                    </Button>
                  );
                }}
              </For>
            </fieldset>
          </Field>
        </Show>
      </Show>
      <Show when={!windowSupported() && hasOwner()}>
        <p class="wa-muted">{t("connector.whatsappAgentMode.sendWindowNoOwner")}</p>
      </Show>
      <Show when={invalid()}>
        <p class="wa-error" role="alert">
          {t("connector.whatsappAgentMode.invalid")}
        </p>
      </Show>
      <div class="wa-mode-actions">
        <Show when={saved()}>
          <span class="wa-muted">{t("connector.whatsappAgentMode.saved")}</span>
        </Show>
        <Button
          type="button"
          size="sm"
          loading={saving()}
          disabled={props.setup.busy || parsed() === null}
          onClick={() => void save()}
        >
          {t("connector.whatsappAgentMode.save")}
        </Button>
      </div>
    </div>
  );
}
