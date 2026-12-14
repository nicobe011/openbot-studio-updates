import type {
  WaAgentModeActivity,
  WaAgentModeActivityInput,
  WaAgentModeAddMemoryInput,
  WaAgentModeApproveJobInput,
  WaAgentModeCampaign,
  WaAgentModeCampaignStats,
  WaAgentModeCampaignStatsInput,
  WaAgentModeCampaignsInput,
  WaAgentModeCancelJobInput,
  WaAgentModeConnectionAgent,
  WaAgentModeConnectionAgentInput,
  WaAgentModeConnectionAgentsInput,
  WaAgentModeContact,
  WaAgentModeContactInput,
  WaAgentModeContactMessage,
  WaAgentModeContactsInput,
  WaAgentModeCreateCampaignInput,
  WaAgentModeCreateCampaignResult,
  WaAgentModeCreatePipelineInput,
  WaAgentModeCreateStageInput,
  WaAgentModeDeleteContactsInput,
  WaAgentModeDeleteContactsResult,
  WaAgentModeEnqueueSendInput,
  WaAgentModeImportContactsCsvInput,
  WaAgentModeImportContactsCsvResult,
  WaAgentModeJobsInput,
  WaAgentModeMemoriesInput,
  WaAgentModeMemory,
  WaAgentModeMessagesInput,
  WaAgentModeMoveContactToStageInput,
  WaAgentModeOverview,
  WaAgentModeOverviewInput,
  WaAgentModePipelineStage,
  WaAgentModePipelineWithStages,
  WaAgentModeRecordConsentInput,
  WaAgentModeRenameStageInput,
  WaAgentModeReorderStagesInput,
  WaAgentModeSendJob,
  WaAgentModeSetCampaignStatusInput,
  WaAgentModeUpdateContactInput,
} from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { createOpenBotLogger } from "@openbot/logging";
import type { WaAgentModeStore } from "../backend/whatsapp-agent-mode/wa-store";
import { WaAgentModeError } from "../backend/whatsapp-agent-mode/wa-types";

const logger = createOpenBotLogger("whatsapp-agent-mode");

export interface WaAgentModeOperations {
  overview(input: WaAgentModeOverviewInput): WaAgentModeOverview;
  listConnectionAgents(input: WaAgentModeConnectionAgentsInput): WaAgentModeConnectionAgent[];
  upsertConnectionAgent(input: WaAgentModeConnectionAgentInput): WaAgentModeConnectionAgent;
  listContacts(input: WaAgentModeContactsInput): WaAgentModeContact[];
  upsertContact(input: WaAgentModeContactInput): WaAgentModeContact;
  updateContact(input: WaAgentModeUpdateContactInput): WaAgentModeContact;
  deleteContacts(input: WaAgentModeDeleteContactsInput): WaAgentModeDeleteContactsResult;
  recordConsent(input: WaAgentModeRecordConsentInput): WaAgentModeContact;
  listMemories(input: WaAgentModeMemoriesInput): WaAgentModeMemory[];
  addMemory(input: WaAgentModeAddMemoryInput): WaAgentModeMemory;
  listJobs(input: WaAgentModeJobsInput): WaAgentModeSendJob[];
  enqueueSend(input: WaAgentModeEnqueueSendInput): WaAgentModeSendJob;
  approveJob(input: WaAgentModeApproveJobInput): WaAgentModeSendJob;
  cancelJob(input: WaAgentModeCancelJobInput): WaAgentModeSendJob;
  listPipelines(): WaAgentModePipelineWithStages[];
  createPipeline(input: WaAgentModeCreatePipelineInput): WaAgentModePipelineWithStages;
  createStage(input: WaAgentModeCreateStageInput): WaAgentModePipelineStage;
  renameStage(input: WaAgentModeRenameStageInput): WaAgentModePipelineStage;
  reorderStages(input: WaAgentModeReorderStagesInput): WaAgentModePipelineStage[];
  moveContactToStage(input: WaAgentModeMoveContactToStageInput): WaAgentModeContact;
  listCampaigns(input: WaAgentModeCampaignsInput): WaAgentModeCampaign[];
  createCampaign(input: WaAgentModeCreateCampaignInput): WaAgentModeCreateCampaignResult;
  setCampaignStatus(input: WaAgentModeSetCampaignStatusInput): WaAgentModeCampaign;
  campaignStats(input: WaAgentModeCampaignStatsInput): WaAgentModeCampaignStats;
  importContactsCsv(input: WaAgentModeImportContactsCsvInput): WaAgentModeImportContactsCsvResult;
  listActivity(input: WaAgentModeActivityInput): WaAgentModeActivity[];
  listMessages(input: WaAgentModeMessagesInput): WaAgentModeContactMessage[];
  exportCrm(): WhatsAppCrmExport;
}

/**
 * Orientative Portuguese messages for every stable wa_* error code. The IPC
 * boundary only carries the error message (the `code` property is lost), so
 * the service rewrites the message here and keeps the code as a `[code]`
 * suffix for support/debug. The UI maps the same codes via i18n
 * (wa-errors.ts); this layer guarantees PT even for remote/team clients.
 * No user data or secret is interpolated into these messages.
 */
export const WA_ERROR_MESSAGES_PT: Record<string, string> = {
  contact_missing: "Este contato não existe mais. Atualize o quadro e tente de novo.",
  contact_out_of_scope: "Este contato é de outro agente ou conexão, então não pode ser alterado aqui.",
  connection_out_of_scope: "Esta conexão está fora do escopo do agente. Confira qual agente é dono do número.",
  campaign_out_of_scope: "Esta campanha é de outro agente ou conexão.",
  connection_required: "Escolha primeiro um número de WhatsApp vinculado.",
  no_agent_mode_connection:
    "Nenhum número está sob controle de agente ainda. Vincule um número e entregue a um agente primeiro.",
  connection_not_in_agent_mode: "Este número não está sob controle de agente. Ative o modo agente nele primeiro.",
  connection_owned_by_other_agent: "Este número já é de outro agente. Troque o agente responsável primeiro.",
  connection_not_legacy_whatsapp:
    "O controle por agente precisa de um número de WhatsApp vinculado. Vincule um número e depois entregue a um agente.",
  consent_required:
    "Mensagem proativa sem autorização. Ligue 'Abordar contatos novos automaticamente' nas configurações da conexão ou registre a autorização do dono (whatsapp_record_consent ou botão na ficha).",
  manual_mode: "Modo manual: o agente não deve enviar para este contato. Mude o modo para permitir o envio.",
  agent_cannot_loosen_brake:
    "O agente não pode afrouxar o freio (modo manual, pausa ou transferência). Só o humano libera o contato na tela do CRM.",
  contact_opted_out:
    "Este contato está em opt-out, então nenhuma mensagem foi criada ou enfileirada. Se foi engano, só o humano libera: CRM → aba WhatsApp → cartão do contato → Marcar opt-in na ficha.",
  contact_blocked: "Este contato está bloqueado, então nada pode ser enviado para ele.",
  contact_sending:
    "Não exclui agora: um contato do lote tem uma mensagem sendo enviada neste momento. Espere o envio terminar e exclua de novo; nenhum contato foi excluído.",
  contact_prospect:
    "Este número ainda é só um candidato de lista/pesquisa, fora do CRM visível. Etapa só depois da primeira mensagem real ou de a pessoa escrever.",
  invalid_delete_contacts: "Selecione de 1 a 1000 contatos para excluir e tente de novo.",
  contact_paused: "O agente está pausado para este contato. Retome antes de enviar.",
  contact_not_sendable: "O estado atual do contato não permite mais enviar. Confira opt-out, bloqueio e pausa.",
  invalid_phone: "Número de telefone inválido. Use DDI + DDD + número, só dígitos.",
  proactive_disabled: "Abordar contatos novos está desligado para este número. Ligue 'Abordar contatos novos automaticamente' nas configurações da conexão.",
  daily_limit: "O limite diário de mensagens deste número foi atingido. Tente amanhã ou aumente o limite.",
  invalid_typing_range: "O tempo de digitação precisa ficar entre 25 e 40 segundos.",
  invalid_interval_range: "O intervalo entre mensagens precisa ficar entre 2 e 10 minutos.",
  job_missing: "Esta mensagem da fila não existe mais. Atualize o contato.",
  job_not_awaiting_approval: "Esta mensagem não está mais aguardando aprovação, então não pode ser aprovada agora.",
  pipeline_missing: "Este funil não existe mais. Atualize o quadro.",
  stage_missing: "Esta etapa não existe mais. Atualize o quadro.",
  invalid_stage_order: "A ordem precisa listar cada etapa do funil uma única vez.",
  invalid_stage_name: "Dê um nome para a nova etapa do funil.",
  too_many_stages: "Este funil já atingiu o limite de etapas. Renomeie ou reutilize uma etapa existente.",
  idempotency_key_out_of_scope:
    "Esta chave de envio já foi usada em outro escopo. Gere uma chave nova para este envio.",
  campaign_missing: "Esta campanha não existe mais. Atualize o quadro.",
  invalid_campaign_transition: "Esta campanha não pode ir para esse status a partir do status atual.",
  campaign_approval_required:
    "Começar uma campanha precisa de aprovação humana no OpenBot Studio: CRM → aba WhatsApp → Campanhas → aprovar o início. Nunca no aplicativo do WhatsApp ou no celular.",
  empty_import: "O arquivo de importação está vazio. Escolha um CSV com contatos.",
  missing_phone_column: "O CSV precisa de uma coluna de telefone (phone, telefone, numero ou whatsapp).",
  followup_in_past: "A data do follow-up precisa ser no futuro.",
  cross_connection_pending:
    "Este contato já tem uma conversa ou envio pendente em outro número. Aguarde terminar antes de abordar por este.",
  invalid_send_window: "A janela de horário está inválida. Confira os horários e o fuso (ex.: America/Sao_Paulo).",
  invalid_send_target: "Destino de envio inválido. Confira o contato e o número antes de tentar de novo.",
  invalid_stage_target: "Etapa inválida para este contato. Escolha uma etapa do funil dele.",
  csv_too_large: "O CSV passou do limite de tamanho. Divida em arquivos menores e importe de novo.",
  invalid_arguments: "Algum campo está inválido ou passou do limite. Confira os valores e tente de novo.",
  place_not_allowed: "Este contato não está liberado para envio neste número.",
  place_read_only: "Este contato está somente leitura neste número.",
  no_account: "Este número não tem conta de WhatsApp. Confira o telefone do contato.",
  whatsapp_connection_gone: "A conexão de WhatsApp não existe mais ou está desativada.",
  whatsapp_connection_not_running: "A conexão de WhatsApp não está ativa agora.",
  whatsapp_connection_refused: "O WhatsApp recusou a mensagem; ela não foi entregue.",
  whatsapp_post_unconfirmed: "O WhatsApp não confirmou o envio; confira a conversa antes de reenviar.",
  post_failed_unknown: "Não foi possível confirmar o envio. Confira a conversa antes de reenviar.",
};

/** Rewrites a WaAgentModeError message to PT + stable `[code]` suffix. Other errors pass through. */
export function localizeWaError(error: unknown): unknown {
  if (error instanceof WaAgentModeError) {
    const message = WA_ERROR_MESSAGES_PT[error.code];
    if (message) return new WaAgentModeError(error.code, `${message} [${error.code}]`);
    return new WaAgentModeError(error.code, `Algo deu errado nesta ação do WhatsApp. [${error.code}]`);
  }
  return error;
}

function guardWaErrors(operations: WaAgentModeOperations): WaAgentModeOperations {
  const wrapped = {} as Record<string, unknown>;
  for (const [name, operation] of Object.entries(operations)) {
    wrapped[name] = (...args: unknown[]) => {
      try {
        return (operation as (...input: unknown[]) => unknown)(...args);
      } catch (error) {
        throw localizeWaError(error);
      }
    };
  }
  return wrapped as unknown as WaAgentModeOperations;
}

/** Tables that hold WhatsApp CRM data. Baileys session/credentials live elsewhere and are never exported. */
export const WA_EXPORT_TABLES = [
  "wa_connection_agents",
  "wa_pipelines",
  "wa_pipeline_stages",
  "wa_contacts",
  "wa_contact_memories",
  "wa_consent_events",
  "wa_campaigns",
  "wa_campaign_recipients",
  "wa_send_jobs",
  "wa_activity",
  "wa_opt_out_suppressions",
] as const;

const WA_EXPORT_SECRET_COLUMN = /(token|secret|password|credential|session|api[_-]?key|idempotency)/iu;

export interface WhatsAppCrmExport {
  schemaVersion: 1;
  exportedAt: string;
  tables: Record<string, Record<string, unknown>[]>;
}

/**
 * Full WhatsApp CRM export for the app data backup (maintenance-service).
 * Allowlisted tables only; secret-looking columns are dropped defensively.
 * Tables that do not exist yet (older schema) export as empty.
 */
export function whatsappCrmExport(store: WaAgentModeStore): WhatsAppCrmExport {
  const tables: WhatsAppCrmExport["tables"] = {};
  for (const table of WA_EXPORT_TABLES) {
    try {
      const rows = store.db.prepare(`SELECT * FROM ${table}`).all();
      tables[table] = rows.flatMap((row) => {
        if (!isDynamicRecord(row)) return [];
        return [Object.fromEntries(Object.entries(row).filter(([column]) => !WA_EXPORT_SECRET_COLUMN.test(column)))];
      });
    } catch {
      tables[table] = [];
    }
  }
  return { schemaVersion: 1, exportedAt: new Date().toISOString(), tables };
}

function requireLegacyConnectionId(store: WaAgentModeStore, connectionId: string): string {
  const resolved = resolveConnectionId(store, connectionId);
  try {
    const row = store.db
      .prepare(
        "SELECT connection_id AS id FROM projection_messaging_connections WHERE platform = 'whatsapp' AND connection_id = ?",
      )
      .get(resolved);
    if (isDynamicRecord(row) && typeof row.id === "string") return row.id;
  } catch {}
  throw new WaAgentModeError(
    "connection_not_legacy_whatsapp",
    "Agent control needs a linked WhatsApp number. Link a number first, then give it to an agent.",
  );
}

function resolveConnectionId(store: WaAgentModeStore, connectionId: string): string {
  try {
    const row = store.db
      .prepare(
        "SELECT connection_id AS id FROM projection_messaging_connections WHERE platform = 'whatsapp' AND workspace_id = ?",
      )
      .get(connectionId);
    return isDynamicRecord(row) && typeof row.id === "string" ? row.id : connectionId;
  } catch {
    return connectionId;
  }
}

function publicConnectionId(store: WaAgentModeStore, connectionId: string): string {
  try {
    const row = store.db
      .prepare(
        "SELECT workspace_id AS id FROM projection_messaging_connections WHERE platform = 'whatsapp' AND connection_id = ?",
      )
      .get(connectionId);
    return isDynamicRecord(row) && typeof row.id === "string" ? row.id : connectionId;
  } catch {
    return connectionId;
  }
}

function withPublicConnectionId<T extends { connectionId: string }>(store: WaAgentModeStore, value: T): T {
  return { ...value, connectionId: publicConnectionId(store, value.connectionId) };
}

export function createWaAgentModeOperations(
  store: WaAgentModeStore,
  onConnectionConverted?: (connectionId: string) => void,
): WaAgentModeOperations {
  return guardWaErrors({
    overview: (input) => {
      const counts = store.overview(input.agentId);
      return {
        connections: counts.connections ?? 0,
        contacts: counts.contacts ?? 0,
        optedOutContacts: counts.optedOutContacts ?? 0,
        campaigns: counts.campaigns ?? 0,
        queuedJobs: counts.queuedJobs ?? 0,
        awaitingApprovalJobs: counts.awaitingApprovalJobs ?? 0,
        sentJobs: counts.sentJobs ?? 0,
        failedJobs: counts.failedJobs ?? 0,
      };
    },
    listConnectionAgents: (input) =>
      store.listConnectionAgents(input.agentId).map((item) => withPublicConnectionId(store, item)),
    upsertConnectionAgent: (input) => {
      const connectionId = requireLegacyConnectionId(store, input.connectionId);
      const owner = store.upsertConnectionAgent({ ...input, connectionId });
      try {
        store.db
          .prepare("UPDATE projection_messaging_connections SET orchestrator_agent_id = NULL WHERE connection_id = ?")
          .run(connectionId);
        store.db.prepare("DELETE FROM projection_messaging_allowed_senders WHERE connection_id = ?").run(connectionId);
        store.db.prepare("DELETE FROM projection_messaging_pings WHERE connection_id = ?").run(connectionId);
      } catch (error) {
        logger.warn(
          "[whatsapp-agent-mode] Não foi possível limpar o Orquestrador/remetentes ao entregar o número ao especialista; confira se os modos não se misturaram.",
          { connectionId, error: error instanceof Error ? error.message : String(error) },
        );
      }
      onConnectionConverted?.(connectionId);
      return withPublicConnectionId(store, owner);
    },
    listContacts: (input) =>
      store
        .listContacts({
          ...input,
          connectionId: input.connectionId ? resolveConnectionId(store, input.connectionId) : undefined,
        })
        .map((item) => withPublicConnectionId(store, item)),
    upsertContact: (input) => {
      const { ownerAuthorizationSource, ...rest } = input;
      return withPublicConnectionId(
        store,
        store.upsertContact({
          ...rest,
          connectionId: resolveConnectionId(store, input.connectionId),
          ownerAuthorization: ownerAuthorizationSource ? { source: ownerAuthorizationSource } : null,
          source: "manual_ui",
          prospect: false,
        }),
      );
    },
    updateContact: (input) =>
      withPublicConnectionId(
        store,
        store.updateContact(
          input.agentId,
          resolveConnectionId(store, input.connectionId),
          input.contactId,
          input.patch,
        ),
      ),
    deleteContacts: (input) =>
      store.deleteContacts(
        input.items.map((item) => ({ ...item, connectionId: resolveConnectionId(store, item.connectionId) })),
      ),
    recordConsent: (input) =>
      withPublicConnectionId(
        store,
        store.recordConsent({ ...input, connectionId: resolveConnectionId(store, input.connectionId) }),
      ),
    listMemories: (input) =>
      store
        .listMemories(input.agentId, resolveConnectionId(store, input.connectionId), input.contactId, input.limit)
        .map((item) => withPublicConnectionId(store, item)),
    addMemory: (input) =>
      withPublicConnectionId(
        store,
        store.addMemory({ ...input, connectionId: resolveConnectionId(store, input.connectionId) }),
      ),
    listJobs: (input) =>
      store
        .listJobs({
          ...input,
          connectionId: input.connectionId ? resolveConnectionId(store, input.connectionId) : undefined,
        })
        .map((item) => withPublicConnectionId(store, item)),
    enqueueSend: (input) =>
      withPublicConnectionId(
        store,
        store.enqueueSend({ ...input, connectionId: resolveConnectionId(store, input.connectionId) }),
      ),
    approveJob: (input) => withPublicConnectionId(store, store.approveJob(input.jobId, input.approvedBy)),
    cancelJob: (input) => withPublicConnectionId(store, store.cancelJob(input.jobId, input.reason)),
    listPipelines: () => {
      store.ensureDefaultPipeline();
      return store.listPipelines().map((pipeline) => ({ pipeline, stages: store.listStages(pipeline.pipelineId) }));
    },
    createPipeline: (input) => {
      const created = store.createPipeline({
        ...input,
        connectionId: input.connectionId ? resolveConnectionId(store, input.connectionId) : input.connectionId,
      });
      return {
        ...created,
        pipeline: created.pipeline.connectionId
          ? withPublicConnectionId(store, { ...created.pipeline, connectionId: created.pipeline.connectionId })
          : created.pipeline,
      };
    },
    createStage: (input) => store.createStage(input),
    renameStage: (input) => store.renameStage(input.stageId, input.name, input.color),
    reorderStages: (input) => store.reorderStages(input.pipelineId, input.orderedStageIds),
    moveContactToStage: (input) =>
      withPublicConnectionId(
        store,
        store.moveContactToStage(
          input.agentId,
          resolveConnectionId(store, input.connectionId),
          input.contactId,
          input.stageId,
          input.position,
        ),
      ),
    listCampaigns: (input) => store.listCampaigns(input.agentId).map((item) => withPublicConnectionId(store, item)),
    createCampaign: (input) => {
      const created = store.createCampaign({ ...input, connectionId: resolveConnectionId(store, input.connectionId) });
      return { ...created, campaign: withPublicConnectionId(store, created.campaign) };
    },
    setCampaignStatus: (input) =>
      withPublicConnectionId(store, store.setCampaignStatus(input.campaignId, input.status, input.approvedBy)),
    campaignStats: (input) => store.campaignStats(input.campaignId),
    importContactsCsv: (input) => {
      const { ownerAuthorizationSource, ...rest } = input;
      const imported = store.importContactsCsv({
        ...rest,
        connectionId: resolveConnectionId(store, input.connectionId),
        ownerAuthorization: ownerAuthorizationSource ? { source: ownerAuthorizationSource } : null,
      });
      return { ...imported, created: imported.created.map((item) => withPublicConnectionId(store, item)) };
    },
    listActivity: (input) =>
      store
        .listActivity({
          ...input,
          connectionId: input.connectionId ? resolveConnectionId(store, input.connectionId) : undefined,
        })
        .map((item) => withPublicConnectionId(store, item)),
    listMessages: (input) =>
      store.listMessages({ ...input, connectionId: resolveConnectionId(store, input.connectionId) }),
    exportCrm: () => whatsappCrmExport(store),
  });
}
