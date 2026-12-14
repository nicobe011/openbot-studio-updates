import {
  WHATSAPP_AGENT_MODE_CAPABILITY,
  WHATSAPP_AGENT_MODE_ROUTES,
} from "@openbot/contracts/team-protocol/whatsapp-agent-mode-v1";
import { sourceText } from "@openbot/i18n/source";
import { WaAgentModeError } from "../../backend/whatsapp-agent-mode/wa-types";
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
} from "../ipc/whatsapp-agent-mode-inputs";
import type { WaAgentModeOperations } from "../whatsapp-agent-mode-service";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson, requireAdmin, WEBRTC_FRAME_BODY_BUDGET } from "./request-helpers";

const PATHS: ReadonlySet<string> = new Set(Object.values(WHATSAPP_AGENT_MODE_ROUTES));

function parse<A>(decode: (value: unknown) => A, body: unknown): A {
  try {
    return decode(body);
  } catch (error) {
    throw new HttpError(400, error instanceof Error ? error.message : "Invalid WhatsApp Agent Mode request.");
  }
}

function run<A>(operation: () => A): A {
  try {
    return operation();
  } catch (error) {
    if (error instanceof WaAgentModeError) {
      const missing = error.code.endsWith("_missing") || error.code === "contact_out_of_scope";
      throw new HttpError(missing ? 404 : 400, error.message);
    }
    throw error;
  }
}

function fitted<A>(value: A): A {
  if (Buffer.byteLength(JSON.stringify(value)) > WEBRTC_FRAME_BODY_BUDGET)
    throw new HttpError(413, sourceText("error.messaging.whatsappAgentModeTooLargeToSend"));
  return value;
}

export async function routeWhatsappAgentMode(
  context: TeamApiRequestContext,
  whatsappAgentMode: WaAgentModeOperations | undefined,
): Promise<RouteOutcome> {
  const { method, url, capabilities, member, request, json } = context;
  const path = url.pathname;
  if (method !== "POST" || !PATHS.has(path)) return "unmatched";
  if (!whatsappAgentMode || !capabilities.has(WHATSAPP_AGENT_MODE_CAPABILITY))
    throw new HttpError(400, sourceText("error.messaging.whatsappAgentModeServerTooOld"));
  requireAdmin(member);
  const body = await readJson(request);
  switch (path) {
    case WHATSAPP_AGENT_MODE_ROUTES.overview:
      return json(
        200,
        run(() => whatsappAgentMode.overview(parse(parseWaAgentModeOverview, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.listConnectionAgents:
      return json(
        200,
        fitted(run(() => whatsappAgentMode.listConnectionAgents(parse(parseWaAgentModeConnectionAgents, body)))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.upsertConnectionAgent:
      return json(
        200,
        run(() => whatsappAgentMode.upsertConnectionAgent(parse(parseWaAgentModeConnectionAgent, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.listContacts:
      return json(200, fitted(run(() => whatsappAgentMode.listContacts(parse(parseWaAgentModeContacts, body)))));
    case WHATSAPP_AGENT_MODE_ROUTES.upsertContact:
      return json(
        200,
        run(() => whatsappAgentMode.upsertContact(parse(parseWaAgentModeContact, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.updateContact:
      return json(
        200,
        run(() => whatsappAgentMode.updateContact(parse(parseWaAgentModeUpdateContact, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.deleteContacts:
      return json(
        200,
        run(() => whatsappAgentMode.deleteContacts(parse(parseWaAgentModeDeleteContacts, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.recordConsent:
      return json(
        200,
        run(() => whatsappAgentMode.recordConsent(parse(parseWaAgentModeRecordConsent, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.listMemories:
      return json(200, fitted(run(() => whatsappAgentMode.listMemories(parse(parseWaAgentModeMemories, body)))));
    case WHATSAPP_AGENT_MODE_ROUTES.addMemory:
      return json(
        200,
        run(() => whatsappAgentMode.addMemory(parse(parseWaAgentModeAddMemory, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.listJobs:
      return json(200, fitted(run(() => whatsappAgentMode.listJobs(parse(parseWaAgentModeJobs, body)))));
    case WHATSAPP_AGENT_MODE_ROUTES.enqueueSend:
      return json(
        200,
        run(() => whatsappAgentMode.enqueueSend(parse(parseWaAgentModeEnqueueSend, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.approveJob:
      return json(
        200,
        run(() => whatsappAgentMode.approveJob(parse(parseWaAgentModeApproveJob, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.cancelJob:
      return json(
        200,
        run(() => whatsappAgentMode.cancelJob(parse(parseWaAgentModeCancelJob, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.listPipelines:
      return json(200, fitted(run(() => whatsappAgentMode.listPipelines())));
    case WHATSAPP_AGENT_MODE_ROUTES.createPipeline:
      return json(
        200,
        run(() => whatsappAgentMode.createPipeline(parse(parseWaAgentModeCreatePipeline, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.createStage:
      return json(
        200,
        run(() => whatsappAgentMode.createStage(parse(parseWaAgentModeCreateStage, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.renameStage:
      return json(
        200,
        run(() => whatsappAgentMode.renameStage(parse(parseWaAgentModeRenameStage, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.reorderStages:
      return json(
        200,
        run(() => whatsappAgentMode.reorderStages(parse(parseWaAgentModeReorderStages, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.moveContactToStage:
      return json(
        200,
        run(() => whatsappAgentMode.moveContactToStage(parse(parseWaAgentModeMoveContactToStage, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.listCampaigns:
      return json(200, fitted(run(() => whatsappAgentMode.listCampaigns(parse(parseWaAgentModeCampaigns, body)))));
    case WHATSAPP_AGENT_MODE_ROUTES.createCampaign:
      return json(
        200,
        fitted(run(() => whatsappAgentMode.createCampaign(parse(parseWaAgentModeCreateCampaign, body)))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.setCampaignStatus:
      return json(
        200,
        run(() => whatsappAgentMode.setCampaignStatus(parse(parseWaAgentModeSetCampaignStatus, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.campaignStats:
      return json(
        200,
        run(() => whatsappAgentMode.campaignStats(parse(parseWaAgentModeCampaignStats, body))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.importContactsCsv:
      return json(
        200,
        fitted(run(() => whatsappAgentMode.importContactsCsv(parse(parseWaAgentModeImportContactsCsv, body)))),
      );
    case WHATSAPP_AGENT_MODE_ROUTES.listActivity:
      return json(200, fitted(run(() => whatsappAgentMode.listActivity(parse(parseWaAgentModeActivity, body)))));
    case WHATSAPP_AGENT_MODE_ROUTES.listMessages:
      return json(200, fitted(run(() => whatsappAgentMode.listMessages(parse(parseWaAgentModeMessages, body)))));
  }
  return "unmatched";
}
