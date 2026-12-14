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

function addProspectsAndOptOutSuppression(db: DatabaseSync): void {
  if (!tableExists(db, "wa_contacts")) return;
  if (!columnExists(db, "wa_contacts", "prospect")) {
    db.exec("ALTER TABLE wa_contacts ADD COLUMN prospect INTEGER NOT NULL DEFAULT 0 CHECK(prospect IN (0, 1))");
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS wa_contacts_visible
      ON wa_contacts(connection_id, prospect, updated_at DESC);
    CREATE TABLE IF NOT EXISTS wa_opt_out_suppressions (
      connection_id TEXT NOT NULL,
      phone TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('opted_out', 'denied', 'blocked')),
      opted_out_at TEXT,
      source TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY(connection_id, phone)
    );
  `);
}

export const migration: OpenBotMigration = {
  version: 81,
  name: "whatsapp-agent-mode-prospects-opt-out-suppression",
  up: addProspectsAndOptOutSuppression,
};
