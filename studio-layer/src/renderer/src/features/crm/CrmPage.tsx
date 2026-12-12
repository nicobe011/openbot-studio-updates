import { CRM_CAPABILITY } from "@openbot/contracts/team-protocol/crm-v1";
import { WHATSAPP_AGENT_MODE_CAPABILITY } from "@openbot/contracts/team-protocol/whatsapp-agent-mode-v1";
import { Button } from "@openbot/ui";
import type { WaConnectionOption, WaCrmProps } from "@openbot/ui/features/whatsapp-agent-mode/wa-model";
import { useText } from "@openbot/ui/text";
import { createEffect, createSignal, Show, untrack } from "solid-js";
import { useAgents } from "../agents/agents-context";
import { serverCanAdminister } from "../servers/server-capabilities";
import { useServers } from "../servers/servers-context";
import { useUsage } from "../usage/usage-context";
import {
  loadWhatsAppConnectionOptions,
  whatsappAgentModeActions,
  whatsappAgentModeAvailable,
} from "../whatsapp-agent-mode/wa-port";
import { CrmScreen } from "./CrmScreen";
import { desktopCrmHost } from "./crm-port";

export function CrmPage(props: { serverId: string }) {
  const { t } = useText();
  const { servers } = useServers();
  const { agentList } = useAgents();
  const usage = useUsage();
  const allowed = () =>
    usage.crmEnabled() === true &&
    serverCanAdminister(
      servers().find((server) => server.id === props.serverId),
      CRM_CAPABILITY,
    );
  const [connections, setConnections] = createSignal<WaConnectionOption[]>([]);
  const [connectionsFailed, setConnectionsFailed] = createSignal(false);
  const whatsappAllowed = () =>
    whatsappAgentModeAvailable() &&
    serverCanAdminister(
      servers().find((server) => server.id === props.serverId),
      WHATSAPP_AGENT_MODE_CAPABILITY,
    );
  const loadConnections = (serverId: string) => {
    const remote = untrack(() => servers().find((server) => server.id === serverId)?.kind === "remote");
    void loadWhatsAppConnectionOptions(serverId, remote)
      .then((next) => {
        if (untrack(() => props.serverId) !== serverId) return;
        setConnections(next);
        setConnectionsFailed(false);
      })
      .catch(() => {
        if (untrack(() => props.serverId) === serverId) setConnectionsFailed(true);
      });
  };
  createEffect(
    () => props.serverId,
    (serverId) => {
      if (!untrack(whatsappAllowed)) return;
      loadConnections(serverId);
    },
  );
  const whatsapp = (): WaCrmProps | undefined =>
    whatsappAllowed()
      ? { actions: whatsappAgentModeActions(() => props.serverId), connections: connections() }
      : undefined;
  return (
    <>
      <Show when={connectionsFailed() && whatsappAllowed()}>
        <div class="wa-error-row" role="alert">
          <span>{t("crm.wa.connectionsLoadFailed")}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => loadConnections(props.serverId)}>
            {t("crm.wa.retry")}
          </Button>
        </div>
      </Show>
      <Show when={allowed() ? props.serverId : null} keyed>
        {(serverId) => (
          <CrmScreen
            serverId={serverId}
            host={desktopCrmHost(serverId)}
            agents={agentList()}
            connectors={{
              requested: () => usage.crmConnectorsRequest() === serverId,
              taken: usage.takeCrmConnectorsRequest,
            }}
            whatsapp={whatsapp()}
          />
        )}
      </Show>
    </>
  );
}
