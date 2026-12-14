import {
  isWaAgentModeActivityInput,
  isWaAgentModeAddMemoryInput,
  isWaAgentModeApproveJobInput,
  isWaAgentModeCampaignStatsInput,
  isWaAgentModeCampaignsInput,
  isWaAgentModeCancelJobInput,
  isWaAgentModeConnectionAgentInput,
  isWaAgentModeConnectionAgentsInput,
  isWaAgentModeContactInput,
  isWaAgentModeContactsInput,
  isWaAgentModeCreateCampaignInput,
  isWaAgentModeCreatePipelineInput,
  isWaAgentModeCreateStageInput,
  isWaAgentModeDeleteContactsInput,
  isWaAgentModeEnqueueSendInput,
  isWaAgentModeImportContactsCsvInput,
  isWaAgentModeJobsInput,
  isWaAgentModeMemoriesInput,
  isWaAgentModeMessagesInput,
  isWaAgentModeMoveContactToStageInput,
  isWaAgentModeOverviewInput,
  isWaAgentModeRecordConsentInput,
  isWaAgentModeRenameStageInput,
  isWaAgentModeReorderStagesInput,
  isWaAgentModeSetCampaignStatusInput,
  isWaAgentModeUpdateContactInput,
  type WaAgentModeActivityInput,
  type WaAgentModeAddMemoryInput,
  type WaAgentModeApproveJobInput,
  type WaAgentModeCampaignStatsInput,
  type WaAgentModeCampaignsInput,
  type WaAgentModeCancelJobInput,
  type WaAgentModeConnectionAgentInput,
  type WaAgentModeConnectionAgentsInput,
  type WaAgentModeContactInput,
  type WaAgentModeContactsInput,
  type WaAgentModeCreateCampaignInput,
  type WaAgentModeCreatePipelineInput,
  type WaAgentModeCreateStageInput,
  type WaAgentModeDeleteContactsInput,
  type WaAgentModeEnqueueSendInput,
  type WaAgentModeImportContactsCsvInput,
  type WaAgentModeJobsInput,
  type WaAgentModeMemoriesInput,
  type WaAgentModeMessagesInput,
  type WaAgentModeMoveContactToStageInput,
  type WaAgentModeOverviewInput,
  type WaAgentModeRecordConsentInput,
  type WaAgentModeRenameStageInput,
  type WaAgentModeReorderStagesInput,
  type WaAgentModeSetCampaignStatusInput,
  type WaAgentModeUpdateContactInput,
} from "@openbot/contracts/ipc";

function parse<T>(guard: (value: unknown) => value is T, label: string): (value: unknown) => T {
  return (value) => {
    if (!guard(value)) throw new Error(`Invalid WhatsApp Agent Mode ${label} request.`);
    return value;
  };
}

export const parseWaAgentModeOverview = parse<WaAgentModeOverviewInput>(isWaAgentModeOverviewInput, "overview");
export const parseWaAgentModeConnectionAgents = parse<WaAgentModeConnectionAgentsInput>(
  isWaAgentModeConnectionAgentsInput,
  "connection agents",
);
export const parseWaAgentModeConnectionAgent = parse<WaAgentModeConnectionAgentInput>(
  isWaAgentModeConnectionAgentInput,
  "connection agent",
);
export const parseWaAgentModeContacts = parse<WaAgentModeContactsInput>(isWaAgentModeContactsInput, "contacts");
export const parseWaAgentModeContact = parse<WaAgentModeContactInput>(isWaAgentModeContactInput, "contact");
export const parseWaAgentModeUpdateContact = parse<WaAgentModeUpdateContactInput>(
  isWaAgentModeUpdateContactInput,
  "update contact",
);
export const parseWaAgentModeDeleteContacts = parse<WaAgentModeDeleteContactsInput>(
  isWaAgentModeDeleteContactsInput,
  "delete contacts",
);
export const parseWaAgentModeRecordConsent = parse<WaAgentModeRecordConsentInput>(
  isWaAgentModeRecordConsentInput,
  "record consent",
);
export const parseWaAgentModeMemories = parse<WaAgentModeMemoriesInput>(isWaAgentModeMemoriesInput, "memories");
export const parseWaAgentModeAddMemory = parse<WaAgentModeAddMemoryInput>(isWaAgentModeAddMemoryInput, "add memory");
export const parseWaAgentModeJobs = parse<WaAgentModeJobsInput>(isWaAgentModeJobsInput, "jobs");
export const parseWaAgentModeEnqueueSend = parse<WaAgentModeEnqueueSendInput>(
  isWaAgentModeEnqueueSendInput,
  "enqueue send",
);
export const parseWaAgentModeApproveJob = parse<WaAgentModeApproveJobInput>(
  isWaAgentModeApproveJobInput,
  "approve job",
);
export const parseWaAgentModeCancelJob = parse<WaAgentModeCancelJobInput>(isWaAgentModeCancelJobInput, "cancel job");
export const parseWaAgentModeCreatePipeline = parse<WaAgentModeCreatePipelineInput>(
  isWaAgentModeCreatePipelineInput,
  "create pipeline",
);
export const parseWaAgentModeCreateStage = parse<WaAgentModeCreateStageInput>(
  isWaAgentModeCreateStageInput,
  "create stage",
);
export const parseWaAgentModeMessages = parse<WaAgentModeMessagesInput>(isWaAgentModeMessagesInput, "messages");
export const parseWaAgentModeRenameStage = parse<WaAgentModeRenameStageInput>(
  isWaAgentModeRenameStageInput,
  "rename stage",
);
export const parseWaAgentModeReorderStages = parse<WaAgentModeReorderStagesInput>(
  isWaAgentModeReorderStagesInput,
  "reorder stages",
);
export const parseWaAgentModeMoveContactToStage = parse<WaAgentModeMoveContactToStageInput>(
  isWaAgentModeMoveContactToStageInput,
  "move contact to stage",
);
export const parseWaAgentModeCampaigns = parse<WaAgentModeCampaignsInput>(isWaAgentModeCampaignsInput, "campaigns");
export const parseWaAgentModeCreateCampaign = parse<WaAgentModeCreateCampaignInput>(
  isWaAgentModeCreateCampaignInput,
  "create campaign",
);
export const parseWaAgentModeSetCampaignStatus = parse<WaAgentModeSetCampaignStatusInput>(
  isWaAgentModeSetCampaignStatusInput,
  "set campaign status",
);
export const parseWaAgentModeCampaignStats = parse<WaAgentModeCampaignStatsInput>(
  isWaAgentModeCampaignStatsInput,
  "campaign stats",
);
export const parseWaAgentModeImportContactsCsv = parse<WaAgentModeImportContactsCsvInput>(
  isWaAgentModeImportContactsCsvInput,
  "import contacts",
);
export const parseWaAgentModeActivity = parse<WaAgentModeActivityInput>(isWaAgentModeActivityInput, "activity");
