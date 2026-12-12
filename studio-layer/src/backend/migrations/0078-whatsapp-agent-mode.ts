import type { DatabaseSync } from "node:sqlite";
import type { OpenBotMigration } from "./migration";

export const V78_WHATSAPP_AGENT_MODE_SQL = `
  CREATE TABLE IF NOT EXISTS wa_connection_agents (
    connection_id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    mode TEXT NOT NULL CHECK(mode IN ('automatic', 'assisted', 'manual')),
    typing_min_seconds INTEGER NOT NULL CHECK(typing_min_seconds BETWEEN 1 AND 300),
    typing_max_seconds INTEGER NOT NULL CHECK(typing_max_seconds BETWEEN 1 AND 300),
    interval_min_seconds INTEGER NOT NULL CHECK(interval_min_seconds BETWEEN 0 AND 86400),
    interval_max_seconds INTEGER NOT NULL CHECK(interval_max_seconds BETWEEN 0 AND 86400),
    ai_timing INTEGER NOT NULL CHECK(ai_timing IN (0, 1)),
    allow_proactive INTEGER NOT NULL CHECK(allow_proactive IN (0, 1)),
    max_messages_per_day INTEGER NOT NULL CHECK(max_messages_per_day BETWEEN 1 AND 100000),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS wa_connection_agents_agent ON wa_connection_agents(agent_id);
  CREATE TABLE IF NOT EXISTS crm_pipelines (
    pipeline_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('sales', 'support', 'relationship', 'custom')),
    agent_id TEXT,
    connection_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS crm_pipeline_stages (
    stage_id TEXT PRIMARY KEY,
    pipeline_id TEXT NOT NULL REFERENCES crm_pipelines(pipeline_id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    position INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(pipeline_id, position)
  );
  CREATE TABLE IF NOT EXISTS wa_contacts (
    contact_id TEXT PRIMARY KEY,
    connection_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    phone TEXT NOT NULL,
    jid TEXT,
    name TEXT,
    company TEXT,
    email TEXT,
    crm_customer_id TEXT,
    pipeline_id TEXT REFERENCES crm_pipelines(pipeline_id) ON DELETE SET NULL,
    stage_id TEXT REFERENCES crm_pipeline_stages(stage_id) ON DELETE SET NULL,
    stage_position INTEGER NOT NULL DEFAULT 0,
    mode_override TEXT CHECK(mode_override IS NULL OR mode_override IN ('automatic', 'assisted', 'manual')),
    paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0, 1)),
    opt_in_status TEXT NOT NULL CHECK(opt_in_status IN ('unknown', 'granted', 'denied', 'opted_out')),
    opt_in_source TEXT,
    opt_out_at TEXT,
    blocked INTEGER NOT NULL DEFAULT 0 CHECK(blocked IN (0, 1)),
    tags_json TEXT NOT NULL DEFAULT '[]',
    summary TEXT,
    last_message_at TEXT,
    next_activity_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(connection_id, phone)
  );
  CREATE INDEX IF NOT EXISTS wa_contacts_agent ON wa_contacts(agent_id, connection_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS wa_contacts_stage ON wa_contacts(stage_id, stage_position);
  CREATE TABLE IF NOT EXISTS wa_contact_memories (
    memory_id TEXT PRIMARY KEY,
    contact_id TEXT NOT NULL REFERENCES wa_contacts(contact_id) ON DELETE CASCADE,
    connection_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('fact', 'interest', 'need', 'objection', 'preference', 'note', 'decision', 'summary')),
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS wa_contact_memories_scope
    ON wa_contact_memories(agent_id, connection_id, contact_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS wa_consent_events (
    event_id TEXT PRIMARY KEY,
    contact_id TEXT NOT NULL REFERENCES wa_contacts(contact_id) ON DELETE CASCADE,
    connection_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('opt_in', 'opt_out', 'block', 'unblock')),
    source TEXT NOT NULL,
    detail TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS wa_consent_events_contact ON wa_consent_events(contact_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS wa_campaigns (
    campaign_id TEXT PRIMARY KEY,
    connection_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    pipeline_id TEXT REFERENCES crm_pipelines(pipeline_id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    objective TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('draft', 'running', 'paused', 'completed', 'cancelled')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS wa_campaigns_agent ON wa_campaigns(agent_id, status, updated_at DESC);
  CREATE TABLE IF NOT EXISTS wa_campaign_recipients (
    campaign_id TEXT NOT NULL REFERENCES wa_campaigns(campaign_id) ON DELETE CASCADE,
    contact_id TEXT NOT NULL REFERENCES wa_contacts(contact_id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK(status IN ('pending', 'queued', 'sent', 'replied', 'skipped', 'failed')),
    detail TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY(campaign_id, contact_id)
  );
  CREATE TABLE IF NOT EXISTS wa_send_jobs (
    job_id TEXT PRIMARY KEY,
    contact_id TEXT NOT NULL REFERENCES wa_contacts(contact_id) ON DELETE CASCADE,
    connection_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    campaign_id TEXT REFERENCES wa_campaigns(campaign_id) ON DELETE SET NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('awaiting_approval', 'queued', 'sending', 'sent', 'failed', 'cancelled', 'uncertain')),
    not_before TEXT NOT NULL,
    typing_seconds INTEGER NOT NULL CHECK(typing_seconds BETWEEN 0 AND 300),
    interval_seconds INTEGER NOT NULL CHECK(interval_seconds BETWEEN 0 AND 86400),
    timing_reason TEXT,
    idempotency_key TEXT NOT NULL UNIQUE,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    approved_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    sent_at TEXT
  );
  CREATE INDEX IF NOT EXISTS wa_send_jobs_due ON wa_send_jobs(status, not_before);
  CREATE INDEX IF NOT EXISTS wa_send_jobs_contact ON wa_send_jobs(contact_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS wa_activity (
    activity_id TEXT PRIMARY KEY,
    connection_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    contact_id TEXT REFERENCES wa_contacts(contact_id) ON DELETE SET NULL,
    campaign_id TEXT REFERENCES wa_campaigns(campaign_id) ON DELETE SET NULL,
    kind TEXT NOT NULL,
    detail_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS wa_activity_scope ON wa_activity(agent_id, connection_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS wa_activity_contact ON wa_activity(contact_id, created_at DESC);
`;

function addWhatsAppAgentMode(db: DatabaseSync): void {
  db.exec(V78_WHATSAPP_AGENT_MODE_SQL);
}

export const migration: OpenBotMigration = {
  version: 78,
  name: "whatsapp-agent-mode",
  up: addWhatsAppAgentMode,
};
