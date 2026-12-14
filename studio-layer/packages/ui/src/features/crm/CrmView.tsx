import type { CrmCustomer } from "@openbot/contracts/ipc";
import {
  buttonVariants,
  CreditCard,
  DropdownMenu,
  IconButton,
  MessageCircle,
  Plug,
  Plus,
  SlidingTabs,
  UsersRound,
} from "@openbot/ui";
import { FileSearch } from "@openbot/ui/features/files/FileList";
import { useText } from "@openbot/ui/text";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { WaContactDetail } from "../whatsapp-agent-mode/WaContactDetail";
import { WhatsAppCrmBoard } from "../whatsapp-agent-mode/WhatsAppCrmBoard";
import type { WaContact } from "../whatsapp-agent-mode/wa-model";
import { CrmCustomerPanel } from "./CrmCustomerPanel";
import { CrmCustomers } from "./CrmCustomers";
import { CrmDialog } from "./CrmDialog";
import { CrmPayments } from "./CrmPayments";
import { ReviewButton, ReviewPanel } from "./CrmReview";
import { CRM_TABS, type CrmTab, payState } from "./crm-model";
import { type CrmForm, type CrmViewModel, type CrmViewProps, createCrmView } from "./crm-state";

const TAB_ICON = {
  customers: UsersRound,
  payments: CreditCard,
  whatsapp: MessageCircle,
} satisfies Record<CrmTab, typeof UsersRound>;
const TAB_KEY = {
  customers: "crm.tab.customers",
  payments: "crm.tab.payments",
  whatsapp: "crm.tab.whatsapp",
} as const satisfies Record<CrmTab, string>;

function isTab(value: string): value is CrmTab {
  return CRM_TABS.some((tab) => tab === value);
}

function NewMenu(props: { crm: CrmViewModel }) {
  const { t } = useText();
  const items = (): { form: CrmForm; label: string }[] => [
    { form: { kind: "customer" }, label: t("crm.new.customer") },
    { form: { kind: "payment", customerId: null }, label: t("crm.new.payment") },
  ];
  return (
    <DropdownMenu.Root placement="bottom-end" gutter={4}>
      <DropdownMenu.Trigger class={buttonVariants({ size: "sm" })}>
        <Plus aria-hidden="true" />
        {t("crm.new.button")}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content>
          <For each={items()}>
            {(item) => (
              <DropdownMenu.Item onSelect={() => props.crm.openForm(item.form)}>{item.label}</DropdownMenu.Item>
            )}
          </For>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function CrmView(props: CrmViewProps) {
  const { t, format } = useText();
  const crm = createCrmView(props);
  createEffect(
    () => props.connectors?.requested() === true,
    (requested) => {
      if (!requested) return;
      props.connectors?.taken();
      crm.openForm({ kind: "source", source: null });
    },
  );
  const late = createMemo(() => crm.data().open.filter((payment) => payState(payment, crm.today()) === "late").length);
  const [waSelected, setWaSelected] = createSignal<WaContact | null>(null);
  const [waRefresh, setWaRefresh] = createSignal(0);
  const tabs = (): CrmTab[] => CRM_TABS.filter((tab) => tab !== "whatsapp" || props.whatsapp !== undefined);
  const activeTab = (): CrmTab =>
    crm.layout.tab === "whatsapp" && props.whatsapp === undefined ? "customers" : crm.layout.tab;

  const drawerOpen = () =>
    activeTab() === "whatsapp" ? waSelected() !== null : crm.selected() !== null || crm.view.agents;
  let lastKind: "customer" | "agents" = "customer";
  let lastCustomer: CrmCustomer | undefined;
  const drawerKind = createMemo(() => {
    if (crm.view.agents) lastKind = "agents";
    else if (crm.selected() !== null) lastKind = "customer";
    return lastKind;
  });
  const drawerCustomer = createMemo(() => {
    const customer = crm.customer(crm.selected());
    if (customer) lastCustomer = customer;
    else if (crm.selected() !== null) lastCustomer = undefined;
    return drawerKind() === "customer" ? lastCustomer : undefined;
  });
  const drawerCustomerId = createMemo(() => drawerCustomer()?.id);

  return (
    <SlidingTabs.Root
      class="crm-page"
      value={activeTab()}
      onChange={(value: string) => {
        if (isTab(value))
          crm.setLayout((draft) => {
            draft.tab = value;
          });
      }}
    >
      <header class="crm-top">
        <h1 class="sr-only">{t("crm.page.title")}</h1>
        <SlidingTabs.List aria-label={t("crm.tabs.label")}>
          <For each={tabs()}>
            {(tab) => {
              const Icon = TAB_ICON[tab];
              return (
                <SlidingTabs.Trigger value={tab}>
                  <Icon class="crm-tab-icon" aria-hidden="true" />
                  {t(TAB_KEY[tab])}
                  <Show when={tab === "payments" && late() > 0}>
                    <span class="crm-tab-count" data-late="">
                      {format.number(late())}
                    </span>
                  </Show>
                </SlidingTabs.Trigger>
              );
            }}
          </For>
        </SlidingTabs.List>
        <div class="crm-top-tools">
          <FileSearch
            class="crm-search"
            label={t("crm.search")}
            value={crm.view.query}
            onChange={(query) =>
              crm.setView((draft) => {
                draft.query = query;
              })
            }
          />
          <IconButton
            variant="ghost"
            label={t("crm.connectors.title")}
            onClick={() => crm.openForm({ kind: "source", source: null })}
          >
            <Plug aria-hidden="true" />
          </IconButton>
          <ReviewButton crm={crm} />
          <NewMenu crm={crm} />
        </div>
      </header>
      <div class="crm-body">
        <SlidingTabs.ContentSlot class="crm-views">
          <SlidingTabs.Content value="customers" class="crm-view">
            <CrmCustomers crm={crm} />
          </SlidingTabs.Content>
          <SlidingTabs.Content value="payments" class="crm-view">
            <CrmPayments crm={crm} />
          </SlidingTabs.Content>
          <Show when={props.whatsapp}>
            {(whatsapp) => (
              <SlidingTabs.Content value="whatsapp" class="crm-view">
                <WhatsAppCrmBoard
                  whatsapp={whatsapp()}
                  agents={props.agents}
                  selectedId={waSelected()?.contactId ?? null}
                  onSelect={setWaSelected}
                  refreshKey={waRefresh()}
                />
              </SlidingTabs.Content>
            )}
          </Show>
        </SlidingTabs.ContentSlot>
        <div class="crm-drawer" data-open={drawerOpen() ? "" : undefined} inert={drawerOpen() ? undefined : true}>
          <Show when={drawerCustomerId()} keyed>
            {(id) => (
              <Show when={drawerCustomer()?.id === id ? drawerCustomer() : undefined}>
                {(customer) => <CrmCustomerPanel crm={crm} customer={customer()} />}
              </Show>
            )}
          </Show>
          <Show when={drawerKind() === "agents" && activeTab() !== "whatsapp"}>
            <ReviewPanel crm={crm} />
          </Show>
          <Show when={activeTab() === "whatsapp" && props.whatsapp && waSelected() ? waSelected() : null} keyed>
            {(contact) => (
              <Show when={props.whatsapp}>
                {(whatsapp) => (
                  <WaContactDetail
                    whatsapp={whatsapp()}
                    agents={props.agents}
                    contact={contact}
                    onClose={() => setWaSelected(null)}
                    onChanged={(next) => {
                      setWaSelected(next);
                      setWaRefresh((value) => value + 1);
                    }}
                    onDeleted={() => {
                      setWaSelected(null);
                      setWaRefresh((value) => value + 1);
                    }}
                  />
                )}
              </Show>
            )}
          </Show>
        </div>
      </div>
      <Show when={crm.view.form} keyed>
        {(form) => <CrmDialog crm={crm} form={form} />}
      </Show>
    </SlidingTabs.Root>
  );
}
