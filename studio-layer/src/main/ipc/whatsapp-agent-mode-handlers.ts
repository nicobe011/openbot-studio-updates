import {
  WHATSAPP_AGENT_MODE_CAPABILITY,
  WHATSAPP_AGENT_MODE_ROUTES,
} from "@openbot/contracts/team-protocol/whatsapp-agent-mode-v1";
import { sourceText } from "@openbot/i18n/source";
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
import type { Effect } from "effect";
import { runCauseEffect } from "../../backend/effect-boundary";
import type { ResponseDecoder } from "../remote-host-decoding";
import type { RemoteRequestInit } from "../remote-server-client";
import type { RemoteWorkflowError } from "../remote-service-effects";
import type { WaAgentModeOperations } from "../whatsapp-agent-mode-service";
import type { IpcGroupHandlers } from "./define-ipc-group";
import { scopedHandler, scopedQueryHandler } from "./scoped-handler";
import {
  parseWaAgentModeActivity,
  parseWaAgentModeAddMemory,
  parseWaAgentModeApproveJob,
  parseWaAgentModeCampaignStats,
  parseWaAgentModeCampaigns,
  parseWaAgentModeCancelJob,
  parseWaAgentModeConnectionAgent,
  parseWaAgentModeConnectionAgents,
  parseWaAgentModeContact,
  parseWaAgentModeContacts,
  parseWaAgentModeCreateCampaign,
  parseWaAgentModeCreatePipeline,
  parseWaAgentModeCreateStage,
  parseWaAgentModeDeleteContacts,
  parseWaAgentModeEnqueueSend,
  parseWaAgentModeImportContactsCsv,
  parseWaAgentModeJobs,
  parseWaAgentModeMemories,
  parseWaAgentModeMessages,
  parseWaAgentModeMoveContactToStage,
  parseWaAgentModeOverview,
  parseWaAgentModeRecordConsent,
  parseWaAgentModeRenameStage,
  parseWaAgentModeReorderStages,
  parseWaAgentModeSetCampaignStatus,
  parseWaAgentModeUpdateContact,
} from "./whatsapp-agent-mode-inputs";

interface WaAgentModeRemoteServers {
  supportsCapability(serverId: string, capability: typeof WHATSAPP_AGENT_MODE_CAPABILITY): boolean;
  request<T>(
    serverId: string,
    path: string,
    decoder: ResponseDecoder<T>,
    init?: RemoteRequestInit,
  ): Effect.Effect<T, RemoteWorkflowError>;
}

interface WaAgentModeIpcDependencies {
  whatsappAgentMode: WaAgentModeOperations;
  remoteServers: WaAgentModeRemoteServers;
}

export function whatsappAgentModeIpcHandlers({
  whatsappAgentMode,
  remoteServers,
}: WaAgentModeIpcDependencies): Pick<IpcGroupHandlers, "whatsappAgentMode"> {
  function remote<T>(serverId: string, path: string, decoder: ResponseDecoder<T>, body: unknown): Promise<T> {
    if (!remoteServers.supportsCapability(serverId, WHATSAPP_AGENT_MODE_CAPABILITY))
      throw new Error(sourceText("error.messaging.whatsappAgentModeServerTooOld"));
    return runCauseEffect(remoteServers.request(serverId, path, decoder, { method: "POST", body }));
  }
  return {
    whatsappAgentMode: {
      overview: scopedHandler(parseWaAgentModeOverview, {
        local: (input) => whatsappAgentMode.overview(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.overview, decodeRemoteWaAgentModeOverview, input),
      }),
      listConnectionAgents: scopedHandler(parseWaAgentModeConnectionAgents, {
        local: (input) => whatsappAgentMode.listConnectionAgents(input),
        remote: (input, serverId) =>
          remote(
            serverId,
            WHATSAPP_AGENT_MODE_ROUTES.listConnectionAgents,
            decodeRemoteWaAgentModeConnectionAgentList,
            input,
          ),
      }),
      upsertConnectionAgent: scopedHandler(parseWaAgentModeConnectionAgent, {
        local: (input) => whatsappAgentMode.upsertConnectionAgent(input),
        remote: (input, serverId) =>
          remote(
            serverId,
            WHATSAPP_AGENT_MODE_ROUTES.upsertConnectionAgent,
            decodeRemoteWaAgentModeConnectionAgent,
            input,
          ),
      }),
      listContacts: scopedHandler(parseWaAgentModeContacts, {
        local: (input) => whatsappAgentMode.listContacts(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.listContacts, decodeRemoteWaAgentModeContactList, input),
      }),
      upsertContact: scopedHandler(parseWaAgentModeContact, {
        local: (input) => whatsappAgentMode.upsertContact(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.upsertContact, decodeRemoteWaAgentModeContact, input),
      }),
      updateContact: scopedHandler(parseWaAgentModeUpdateContact, {
        local: (input) => whatsappAgentMode.updateContact(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.updateContact, decodeRemoteWaAgentModeContact, input),
      }),
      deleteContacts: scopedHandler(parseWaAgentModeDeleteContacts, {
        local: (input) => whatsappAgentMode.deleteContacts(input),
        remote: (input, serverId) =>
          remote(
            serverId,
            WHATSAPP_AGENT_MODE_ROUTES.deleteContacts,
            decodeRemoteWaAgentModeDeleteContactsResult,
            input,
          ),
      }),
      recordConsent: scopedHandler(parseWaAgentModeRecordConsent, {
        local: (input) => whatsappAgentMode.recordConsent(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.recordConsent, decodeRemoteWaAgentModeContact, input),
      }),
      listMemories: scopedHandler(parseWaAgentModeMemories, {
        local: (input) => whatsappAgentMode.listMemories(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.listMemories, decodeRemoteWaAgentModeMemoryList, input),
      }),
      addMemory: scopedHandler(parseWaAgentModeAddMemory, {
        local: (input) => whatsappAgentMode.addMemory(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.addMemory, decodeRemoteWaAgentModeMemory, input),
      }),
      listJobs: scopedHandler(parseWaAgentModeJobs, {
        local: (input) => whatsappAgentMode.listJobs(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.listJobs, decodeRemoteWaAgentModeSendJobList, input),
      }),
      enqueueSend: scopedHandler(parseWaAgentModeEnqueueSend, {
        local: (input) => whatsappAgentMode.enqueueSend(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.enqueueSend, decodeRemoteWaAgentModeSendJob, input),
      }),
      approveJob: scopedHandler(parseWaAgentModeApproveJob, {
        local: (input) => whatsappAgentMode.approveJob(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.approveJob, decodeRemoteWaAgentModeSendJob, input),
      }),
      cancelJob: scopedHandler(parseWaAgentModeCancelJob, {
        local: (input) => whatsappAgentMode.cancelJob(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.cancelJob, decodeRemoteWaAgentModeSendJob, input),
      }),
      listPipelines: scopedQueryHandler({
        local: () => whatsappAgentMode.listPipelines(),
        remote: (serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.listPipelines, decodeRemoteWaAgentModePipelineWithStagesList, {}),
      }),
      createPipeline: scopedHandler(parseWaAgentModeCreatePipeline, {
        local: (input) => whatsappAgentMode.createPipeline(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.createPipeline, decodeRemoteWaAgentModePipelineWithStages, input),
      }),
      createStage: scopedHandler(parseWaAgentModeCreateStage, {
        local: (input) => whatsappAgentMode.createStage(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.createStage, decodeRemoteWaAgentModePipelineStage, input),
      }),
      renameStage: scopedHandler(parseWaAgentModeRenameStage, {
        local: (input) => whatsappAgentMode.renameStage(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.renameStage, decodeRemoteWaAgentModePipelineStage, input),
      }),
      reorderStages: scopedHandler(parseWaAgentModeReorderStages, {
        local: (input) => whatsappAgentMode.reorderStages(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.reorderStages, decodeRemoteWaAgentModePipelineStageList, input),
      }),
      moveContactToStage: scopedHandler(parseWaAgentModeMoveContactToStage, {
        local: (input) => whatsappAgentMode.moveContactToStage(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.moveContactToStage, decodeRemoteWaAgentModeContact, input),
      }),
      listCampaigns: scopedHandler(parseWaAgentModeCampaigns, {
        local: (input) => whatsappAgentMode.listCampaigns(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.listCampaigns, decodeRemoteWaAgentModeCampaignList, input),
      }),
      createCampaign: scopedHandler(parseWaAgentModeCreateCampaign, {
        local: (input) => whatsappAgentMode.createCampaign(input),
        remote: (input, serverId) =>
          remote(
            serverId,
            WHATSAPP_AGENT_MODE_ROUTES.createCampaign,
            decodeRemoteWaAgentModeCreateCampaignResult,
            input,
          ),
      }),
      setCampaignStatus: scopedHandler(parseWaAgentModeSetCampaignStatus, {
        local: (input) => whatsappAgentMode.setCampaignStatus(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.setCampaignStatus, decodeRemoteWaAgentModeCampaign, input),
      }),
      campaignStats: scopedHandler(parseWaAgentModeCampaignStats, {
        local: (input) => whatsappAgentMode.campaignStats(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.campaignStats, decodeRemoteWaAgentModeCampaignStats, input),
      }),
      importContactsCsv: scopedHandler(parseWaAgentModeImportContactsCsv, {
        local: (input) => whatsappAgentMode.importContactsCsv(input),
        remote: (input, serverId) =>
          remote(
            serverId,
            WHATSAPP_AGENT_MODE_ROUTES.importContactsCsv,
            decodeRemoteWaAgentModeImportContactsCsvResult,
            input,
          ),
      }),
      listActivity: scopedHandler(parseWaAgentModeActivity, {
        local: (input) => whatsappAgentMode.listActivity(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.listActivity, decodeRemoteWaAgentModeActivityList, input),
      }),
      listMessages: scopedHandler(parseWaAgentModeMessages, {
        local: (input) => whatsappAgentMode.listMessages(input),
        remote: (input, serverId) =>
          remote(serverId, WHATSAPP_AGENT_MODE_ROUTES.listMessages, decodeRemoteWaAgentModeContactMessageList, input),
      }),
    },
  };
}
