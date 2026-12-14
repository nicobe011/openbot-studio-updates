import {
  isWaAgentModeActivityList,
  isWaAgentModeCampaign,
  isWaAgentModeCampaignList,
  isWaAgentModeCampaignStats,
  isWaAgentModeConnectionAgent,
  isWaAgentModeConnectionAgentList,
  isWaAgentModeContact,
  isWaAgentModeContactList,
  isWaAgentModeContactMessageList,
  isWaAgentModeCreateCampaignResult,
  isWaAgentModeDeleteContactsResult,
  isWaAgentModeImportContactsCsvResult,
  isWaAgentModeMemory,
  isWaAgentModeMemoryList,
  isWaAgentModeOverview,
  isWaAgentModePipelineStage,
  isWaAgentModePipelineStageList,
  isWaAgentModePipelineWithStages,
  isWaAgentModePipelineWithStagesList,
  isWaAgentModeSendJob,
  isWaAgentModeSendJobList,
} from "@openbot/contracts/ipc";
import { guardedDecoder } from "@openbot/contracts/ipc-decoding";

export const decodeRemoteWaAgentModeOverview = guardedDecoder(
  isWaAgentModeOverview,
  "remote WhatsApp Agent Mode Overview response",
);
export const decodeRemoteWaAgentModeConnectionAgentList = guardedDecoder(
  isWaAgentModeConnectionAgentList,
  "remote WhatsApp Agent Mode ConnectionAgentList response",
);
export const decodeRemoteWaAgentModeConnectionAgent = guardedDecoder(
  isWaAgentModeConnectionAgent,
  "remote WhatsApp Agent Mode ConnectionAgent response",
);
export const decodeRemoteWaAgentModeContactList = guardedDecoder(
  isWaAgentModeContactList,
  "remote WhatsApp Agent Mode ContactList response",
);
export const decodeRemoteWaAgentModeContact = guardedDecoder(
  isWaAgentModeContact,
  "remote WhatsApp Agent Mode Contact response",
);
export const decodeRemoteWaAgentModeDeleteContactsResult = guardedDecoder(
  isWaAgentModeDeleteContactsResult,
  "remote WhatsApp Agent Mode DeleteContactsResult response",
);
export const decodeRemoteWaAgentModeMemoryList = guardedDecoder(
  isWaAgentModeMemoryList,
  "remote WhatsApp Agent Mode MemoryList response",
);
export const decodeRemoteWaAgentModeMemory = guardedDecoder(
  isWaAgentModeMemory,
  "remote WhatsApp Agent Mode Memory response",
);
export const decodeRemoteWaAgentModeSendJobList = guardedDecoder(
  isWaAgentModeSendJobList,
  "remote WhatsApp Agent Mode SendJobList response",
);
export const decodeRemoteWaAgentModeSendJob = guardedDecoder(
  isWaAgentModeSendJob,
  "remote WhatsApp Agent Mode SendJob response",
);
export const decodeRemoteWaAgentModePipelineWithStagesList = guardedDecoder(
  isWaAgentModePipelineWithStagesList,
  "remote WhatsApp Agent Mode PipelineWithStagesList response",
);
export const decodeRemoteWaAgentModePipelineWithStages = guardedDecoder(
  isWaAgentModePipelineWithStages,
  "remote WhatsApp Agent Mode PipelineWithStages response",
);
export const decodeRemoteWaAgentModePipelineStage = guardedDecoder(
  isWaAgentModePipelineStage,
  "remote WhatsApp Agent Mode PipelineStage response",
);
export const decodeRemoteWaAgentModePipelineStageList = guardedDecoder(
  isWaAgentModePipelineStageList,
  "remote WhatsApp Agent Mode PipelineStageList response",
);
export const decodeRemoteWaAgentModeCampaignList = guardedDecoder(
  isWaAgentModeCampaignList,
  "remote WhatsApp Agent Mode CampaignList response",
);
export const decodeRemoteWaAgentModeCreateCampaignResult = guardedDecoder(
  isWaAgentModeCreateCampaignResult,
  "remote WhatsApp Agent Mode CreateCampaignResult response",
);
export const decodeRemoteWaAgentModeCampaign = guardedDecoder(
  isWaAgentModeCampaign,
  "remote WhatsApp Agent Mode Campaign response",
);
export const decodeRemoteWaAgentModeCampaignStats = guardedDecoder(
  isWaAgentModeCampaignStats,
  "remote WhatsApp Agent Mode CampaignStats response",
);
export const decodeRemoteWaAgentModeImportContactsCsvResult = guardedDecoder(
  isWaAgentModeImportContactsCsvResult,
  "remote WhatsApp Agent Mode ImportContactsCsvResult response",
);
export const decodeRemoteWaAgentModeActivityList = guardedDecoder(
  isWaAgentModeActivityList,
  "remote WhatsApp Agent Mode ActivityList response",
);
export const decodeRemoteWaAgentModeContactMessageList = guardedDecoder(
  isWaAgentModeContactMessageList,
  "remote WhatsApp Agent Mode ContactMessageList response",
);
