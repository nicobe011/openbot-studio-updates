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

function allowUnlimitedDailyLimit(db: DatabaseSync): void {
  if (!tableExists(db, "wa_connection_agents")) return;
  const windowColumns = [
    "send_window_start_minutes",
    "send_window_end_minutes",
    "send_window_days_mask",
    "send_window_time_zone",
  ].filter((column) => columnExists(db, "wa_connection_agents", column));
  const baseColumns = [
    "connection_id",
    "agent_id",
    "mode",
    "typing_min_seconds",
    "typing_max_seconds",
    "interval_min_seconds",
    "interval_max_seconds",
    "ai_timing",
    "allow_proactive",
    "max_messages_per_day",
    "created_at",
    "updated_at",
  ];
  const columns = [...baseColumns, ...windowColumns];
  db.exec(`
    CREATE TABLE wa_connection_agents_next (
      connection_id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL,
      mode TEXT NOT NULL CHECK(mode IN ('automatic', 'assisted', 'manual')),
      typing_min_seconds INTEGER NOT NULL CHECK(typing_min_seconds BETWEEN 1 AND 300),
      typing_max_seconds INTEGER NOT NULL CHECK(typing_max_seconds BETWEEN 1 AND 300),
      interval_min_seconds INTEGER NOT NULL CHECK(interval_min_seconds BETWEEN 0 AND 86400),
      interval_max_seconds INTEGER NOT NULL CHECK(interval_max_seconds BETWEEN 0 AND 86400),
      ai_timing INTEGER NOT NULL CHECK(ai_timing IN (0, 1)),
      allow_proactive INTEGER NOT NULL CHECK(allow_proactive IN (0, 1)),
      max_messages_per_day INTEGER NOT NULL CHECK(max_messages_per_day BETWEEN 0 AND 100000),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      send_window_start_minutes INTEGER CHECK(send_window_start_minutes IS NULL OR send_window_start_minutes BETWEEN 0 AND 1439),
      send_window_end_minutes INTEGER CHECK(send_window_end_minutes IS NULL OR send_window_end_minutes BETWEEN 1 AND 1440),
      send_window_days_mask INTEGER CHECK(send_window_days_mask IS NULL OR send_window_days_mask BETWEEN 1 AND 127),
      send_window_time_zone TEXT
    );
    INSERT INTO wa_connection_agents_next (${columns.join(", ")})
      SELECT ${columns.join(", ")} FROM wa_connection_agents;
    DROP TABLE wa_connection_agents;
    ALTER TABLE wa_connection_agents_next RENAME TO wa_connection_agents;
    CREATE INDEX IF NOT EXISTS wa_connection_agents_agent ON wa_connection_agents(agent_id);
  `);
}

export const migration: OpenBotMigration = {
  version: 80,
  name: "whatsapp-agent-mode-unlimited-daily",
  up: allowUnlimitedDailyLimit,
};
