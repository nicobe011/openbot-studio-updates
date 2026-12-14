import type { WaAgentModeActions, WaConnectionOption } from "@openbot/ui/features/whatsapp-agent-mode/wa-model";

export function whatsappAgentModeAvailable(): boolean {
  return typeof window.openbot?.whatsappAgentMode?.overview === "function";
}

export function whatsappAgentModeActions(serverId: () => string | undefined): WaAgentModeActions {
  const api = () => window.openbot.whatsappAgentMode;
  const scoped = (contact: { agentId: string; connectionId: string; contactId: string }) => ({
    agentId: contact.agentId,
    connectionId: contact.connectionId,
    contactId: contact.contactId,
  });
  return {
    overview: () => api().overview({}, serverId()),
    listConnectionAgents: () => api().listConnectionAgents({}, serverId()),
    upsertConnectionAgent: (input) => api().upsertConnectionAgent(input, serverId()),
    listContacts: (filter) => api().listContacts(filter, serverId()),
    upsertContact: (input) => api().upsertContact(input, serverId()),
    updateContact: (contact, patch) => api().updateContact({ ...scoped(contact), patch }, serverId()),
    deleteContacts: (contacts) => api().deleteContacts({ items: contacts.map(scoped) }, serverId()),
    recordConsent: (contact, kind, source) => api().recordConsent({ ...scoped(contact), kind, source }, serverId()),
    listMemories: (contact) => api().listMemories({ ...scoped(contact), limit: 200 }, serverId()),
    addMemory: (contact, kind, content) => api().addMemory({ ...scoped(contact), kind, content }, serverId()),
    listJobs: (filter) => api().listJobs(filter, serverId()),
    enqueueSend: (contact, body, proactive) =>
      api().enqueueSend({ ...scoped(contact), body, proactive, idempotencyKey: crypto.randomUUID() }, serverId()),
    approveJob: (jobId) => api().approveJob({ jobId, approvedBy: "user" }, serverId()),
    cancelJob: (jobId) => api().cancelJob({ jobId, reason: "cancelled_by_user" }, serverId()),
    listPipelines: () => api().listPipelines(serverId()),
    createPipeline: (input) => api().createPipeline(input, serverId()),
    createStage: (pipelineId, name, position) => api().createStage({ pipelineId, name, position }, serverId()),
    renameStage: (stageId, name) => api().renameStage({ stageId, name }, serverId()),
    reorderStages: (pipelineId, orderedStageIds) => api().reorderStages({ pipelineId, orderedStageIds }, serverId()),
    moveContactToStage: (contact, stageId, position) =>
      api().moveContactToStage({ ...scoped(contact), stageId, position }, serverId()),
    listCampaigns: () => api().listCampaigns({}, serverId()),
    createCampaign: (input) => api().createCampaign(input, serverId()),
    setCampaignStatus: (campaignId, status) =>
      api().setCampaignStatus(
        status === "running" ? { campaignId, status, approvedBy: "user" } : { campaignId, status },
        serverId(),
      ),
    campaignStats: (campaignId) => api().campaignStats({ campaignId }, serverId()),
    importContactsCsv: async (input) => {
      const result = await api().importContactsCsv(input, serverId());
      return { created: result.created.length, duplicates: result.duplicates.length, invalid: result.invalid };
    },
    listActivity: (filter) => api().listActivity(filter, serverId()),
    listMessages: (contact, limit) => api().listMessages({ ...scoped(contact), limit: limit ?? 100 }, serverId()),
  };
}

export async function loadWhatsAppConnectionOptions(
  serverId: string | undefined,
  remote: boolean,
): Promise<WaConnectionOption[]> {
  const overview =
    remote && serverId
      ? await window.openbot.messaging.hostGetWhatsAppOverview(serverId)
      : await window.openbot.messaging.getWhatsAppOverview();
  // Same filter as the connector screen: the personal number (mode 1) is
  // not agent-controlled, so it never belongs in the CRM connection filter.
  return overview.connections
    .filter(
      (connection) =>
        overview.accounts.find((account) => account.workspaceId === connection.workspaceId)?.ownNumber === false,
    )
    .map((connection) => ({
      connectionId: connection.workspaceId,
      label: connection.workspaceName,
      state: connection.state,
    }));
}
