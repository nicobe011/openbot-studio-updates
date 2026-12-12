import type { DatabaseSync } from "node:sqlite";
import type { OpenBotMigration } from "./migration";

function tableExists(db: DatabaseSync, name: string): boolean {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  return row !== undefined;
}

function columnExists(db: DatabaseSync, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some((row) => row.name === column);
}

function addColumn(db: DatabaseSync, table: string, column: string, declaration: string): void {
  if (!columnExists(db, table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${declaration}`);
}

function hardenWhatsAppAgentMode(db: DatabaseSync): void {
  if (tableExists(db, "crm_pipelines") && !tableExists(db, "wa_pipelines")) {
    db.exec("ALTER TABLE crm_pipelines RENAME TO wa_pipelines");
  }
  if (tableExists(db, "crm_pipeline_stages") && !tableExists(db, "wa_pipeline_stages")) {
    db.exec("ALTER TABLE crm_pipeline_stages RENAME TO wa_pipeline_stages");
  }
  addColumn(
    db,
    "wa_connection_agents",
    "send_window_start_minutes",
    "INTEGER CHECK(send_window_start_minutes IS NULL OR send_window_start_minutes BETWEEN 0 AND 1439)",
  );
  addColumn(
    db,
    "wa_connection_agents",
    "send_window_end_minutes",
    "INTEGER CHECK(send_window_end_minutes IS NULL OR send_window_end_minutes BETWEEN 1 AND 1440)",
  );
  addColumn(
    db,
    "wa_connection_agents",
    "send_window_days_mask",
    "INTEGER CHECK(send_window_days_mask IS NULL OR send_window_days_mask BETWEEN 1 AND 127)",
  );
  addColumn(db, "wa_connection_agents", "send_window_time_zone", "TEXT");
  addColumn(db, "wa_contacts", "city", "TEXT");
  addColumn(db, "wa_contacts", "segment", "TEXT");
  addColumn(db, "wa_contacts", "next_activity_text", "TEXT");
  addColumn(
    db,
    "wa_send_jobs",
    "kind",
    "TEXT NOT NULL DEFAULT 'reply' CHECK(kind IN ('reply', 'proactive', 'followup', 'campaign'))",
  );
  db.exec("UPDATE wa_send_jobs SET kind = 'campaign' WHERE campaign_id IS NOT NULL AND kind = 'reply'");
  db.exec(
    "CREATE INDEX IF NOT EXISTS wa_contacts_next_activity ON wa_contacts(next_activity_at) WHERE next_activity_at IS NOT NULL",
  );
}

export const migration: OpenBotMigration = {
  version: 79,
  name: "whatsapp-agent-mode-hardening",
  up: hardenWhatsAppAgentMode,
};
