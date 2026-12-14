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

export const decodeWaAgentModeOverview = guardedDecoder(isWaAgentModeOverview, "WhatsApp Agent Mode Overview response");
export const decodeWaAgentModeConnectionAgentList = guardedDecoder(
  isWaAgentModeConnectionAgentList,
  "WhatsApp Agent Mode ConnectionAgentList response",
);
export const decodeWaAgentModeConnectionAgent = guardedDecoder(
  isWaAgentModeConnectionAgent,
  "WhatsApp Agent Mode ConnectionAgent response",
);
export const decodeWaAgentModeContactList = guardedDecoder(
  isWaAgentModeContactList,
  "WhatsApp Agent Mode ContactList response",
);
export const decodeWaAgentModeContact = guardedDecoder(isWaAgentModeContact, "WhatsApp Agent Mode Contact response");
export const decodeWaAgentModeDeleteContactsResult = guardedDecoder(
  isWaAgentModeDeleteContactsResult,
  "WhatsApp Agent Mode DeleteContactsResult response",
);
export const decodeWaAgentModeMemoryList = guardedDecoder(
  isWaAgentModeMemoryList,
  "WhatsApp Agent Mode MemoryList response",
);
export const decodeWaAgentModeMemory = guardedDecoder(isWaAgentModeMemory, "WhatsApp Agent Mode Memory response");
export const decodeWaAgentModeSendJobList = guardedDecoder(
  isWaAgentModeSendJobList,
  "WhatsApp Agent Mode SendJobList response",
);
export const decodeWaAgentModeSendJob = guardedDecoder(isWaAgentModeSendJob, "WhatsApp Agent Mode SendJob response");
export const decodeWaAgentModePipelineWithStagesList = guardedDecoder(
  isWaAgentModePipelineWithStagesList,
  "WhatsApp Agent Mode PipelineWithStagesList response",
);
export const decodeWaAgentModePipelineWithStages = guardedDecoder(
  isWaAgentModePipelineWithStages,
  "WhatsApp Agent Mode PipelineWithStages response",
);
export const decodeWaAgentModePipelineStage = guardedDecoder(
  isWaAgentModePipelineStage,
  "WhatsApp Agent Mode PipelineStage response",
);
export const decodeWaAgentModePipelineStageList = guardedDecoder(
  isWaAgentModePipelineStageList,
  "WhatsApp Agent Mode PipelineStageList response",
);
export const decodeWaAgentModeCampaignList = guardedDecoder(
  isWaAgentModeCampaignList,
  "WhatsApp Agent Mode CampaignList response",
);
export const decodeWaAgentModeCreateCampaignResult = guardedDecoder(
  isWaAgentModeCreateCampaignResult,
  "WhatsApp Agent Mode CreateCampaignResult response",
);
export const decodeWaAgentModeCampaign = guardedDecoder(isWaAgentModeCampaign, "WhatsApp Agent Mode Campaign response");
export const decodeWaAgentModeCampaignStats = guardedDecoder(
  isWaAgentModeCampaignStats,
  "WhatsApp Agent Mode CampaignStats response",
);
export const decodeWaAgentModeImportContactsCsvResult = guardedDecoder(
  isWaAgentModeImportContactsCsvResult,
  "WhatsApp Agent Mode ImportContactsCsvResult response",
);
export const decodeWaAgentModeActivityList = guardedDecoder(
  isWaAgentModeActivityList,
  "WhatsApp Agent Mode ActivityList response",
);
export const decodeWaAgentModeContactMessageList = guardedDecoder(
  isWaAgentModeContactMessageList,
  "WhatsApp Agent Mode ContactMessageList response",
);
