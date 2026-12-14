import { decodeTeamProtocolV2Json } from "@openbot/contracts/team-protocol/v2";
import { WHATSAPP_AGENT_MODE_ROUTES } from "@openbot/contracts/team-protocol/whatsapp-agent-mode-v1";
import type { TeamApiRequest } from "@openbot/team-client/team-api-requests";
import {
  decodeRemoteWaAgentModeActivityList,
  decodeRemoteWaAgentModeCampaign,
  decodeRemoteWaAgentModeCampaignList,
  decodeRemoteWaAgentModeCampaignStats,
  decodeRemoteWaAgentModeConnectionAgent,
  decodeRemoteWaAgentModeConnectionAgentList,
  decodeRemoteWaAgentModeContact,
  decodeRemoteWaAgentModeContactList,
  decodeRemoteWaAgentModeContactMessageList,
  decodeRemoteWaAgentModeCreateCampaignResult,
  decodeRemoteWaAgentModeDeleteContactsResult,
  decodeRemoteWaAgentModeImportContactsCsvResult,
  decodeRemoteWaAgentModeMemory,
  decodeRemoteWaAgentModeMemoryList,
  decodeRemoteWaAgentModeOverview,
  decodeRemoteWaAgentModePipelineStage,
  decodeRemoteWaAgentModePipelineStageList,
  decodeRemoteWaAgentModePipelineWithStages,
  decodeRemoteWaAgentModePipelineWithStagesList,
  decodeRemoteWaAgentModeSendJob,
  decodeRemoteWaAgentModeSendJobList,
} from "@openbot/team-client/whatsapp-agent-mode-decoding";
import type { WaAgentModeActions } from "@openbot/ui/features/whatsapp-agent-mode/wa-model";

export function webWhatsAppAgentModeActions(request: () => TeamApiRequest): WaAgentModeActions {
  const post = <T>(path: string, decode: (value: unknown) => T, body: unknown): Promise<T> =>
    request()("POST", path, decode, decodeTeamProtocolV2Json(body));
  const scoped = (contact: { agentId: string; connectionId: string; contactId: string }) => ({
    agentId: contact.agentId,
    connectionId: contact.connectionId,
    contactId: contact.contactId,
  });
  const routes = WHATSAPP_AGENT_MODE_ROUTES;
  return {
    overview: () => post(routes.overview, decodeRemoteWaAgentModeOverview, {}),
    listConnectionAgents: () => post(routes.listConnectionAgents, decodeRemoteWaAgentModeConnectionAgentList, {}),
    upsertConnectionAgent: (input) => post(routes.upsertConnectionAgent, decodeRemoteWaAgentModeConnectionAgent, input),
    listContacts: (filter) => post(routes.listContacts, decodeRemoteWaAgentModeContactList, filter),
    upsertContact: (input) => post(routes.upsertContact, decodeRemoteWaAgentModeContact, input),
    updateContact: (contact, patch) =>
      post(routes.updateContact, decodeRemoteWaAgentModeContact, { ...scoped(contact), patch }),
    deleteContacts: (contacts) =>
      post(routes.deleteContacts, decodeRemoteWaAgentModeDeleteContactsResult, { items: contacts.map(scoped) }),
    recordConsent: (contact, kind, source) =>
      post(routes.recordConsent, decodeRemoteWaAgentModeContact, { ...scoped(contact), kind, source }),
    listMemories: (contact) =>
      post(routes.listMemories, decodeRemoteWaAgentModeMemoryList, { ...scoped(contact), limit: 200 }),
    addMemory: (contact, kind, content) =>
      post(routes.addMemory, decodeRemoteWaAgentModeMemory, { ...scoped(contact), kind, content }),
    listJobs: (filter) => post(routes.listJobs, decodeRemoteWaAgentModeSendJobList, filter),
    enqueueSend: (contact, body, proactive) =>
      post(routes.enqueueSend, decodeRemoteWaAgentModeSendJob, {
        ...scoped(contact),
        body,
        proactive,
        idempotencyKey: crypto.randomUUID(),
      }),
    approveJob: (jobId) => post(routes.approveJob, decodeRemoteWaAgentModeSendJob, { jobId, approvedBy: "user" }),
    cancelJob: (jobId) =>
      post(routes.cancelJob, decodeRemoteWaAgentModeSendJob, { jobId, reason: "cancelled_by_user" }),
    listPipelines: () => post(routes.listPipelines, decodeRemoteWaAgentModePipelineWithStagesList, {}),
    createPipeline: (input) => post(routes.createPipeline, decodeRemoteWaAgentModePipelineWithStages, input),
    createStage: (pipelineId, name, position) =>
      post(routes.createStage, decodeRemoteWaAgentModePipelineStage, { pipelineId, name, position }),
    renameStage: (stageId, name) => post(routes.renameStage, decodeRemoteWaAgentModePipelineStage, { stageId, name }),
    reorderStages: (pipelineId, orderedStageIds) =>
      post(routes.reorderStages, decodeRemoteWaAgentModePipelineStageList, { pipelineId, orderedStageIds }),
    moveContactToStage: (contact, stageId, position) =>
      post(routes.moveContactToStage, decodeRemoteWaAgentModeContact, {
        ...scoped(contact),
        stageId,
        position,
      }),
    listCampaigns: () => post(routes.listCampaigns, decodeRemoteWaAgentModeCampaignList, {}),
    createCampaign: (input) => post(routes.createCampaign, decodeRemoteWaAgentModeCreateCampaignResult, input),
    setCampaignStatus: (campaignId, status) =>
      post(
        routes.setCampaignStatus,
        decodeRemoteWaAgentModeCampaign,
        status === "running" ? { campaignId, status, approvedBy: "user" } : { campaignId, status },
      ),
    campaignStats: (campaignId) => post(routes.campaignStats, decodeRemoteWaAgentModeCampaignStats, { campaignId }),
    importContactsCsv: async (input) => {
      const result = await post(routes.importContactsCsv, decodeRemoteWaAgentModeImportContactsCsvResult, input);
      return { created: result.created.length, duplicates: result.duplicates.length, invalid: result.invalid };
    },
    listActivity: (filter) => post(routes.listActivity, decodeRemoteWaAgentModeActivityList, filter),
    listMessages: (contact, limit) =>
      post(routes.listMessages, decodeRemoteWaAgentModeContactMessageList, { ...scoped(contact), limit: limit ?? 100 }),
  };
}
