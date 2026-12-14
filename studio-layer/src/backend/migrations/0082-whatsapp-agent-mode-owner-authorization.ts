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

function addOwnerAuthorization(db: DatabaseSync): void {
  if (!tableExists(db, "wa_contacts")) return;
  if (!columnExists(db, "wa_contacts", "owner_authorized_at")) {
    db.exec("ALTER TABLE wa_contacts ADD COLUMN owner_authorized_at TEXT");
  }
  if (!columnExists(db, "wa_contacts", "owner_authorization_source")) {
    db.exec("ALTER TABLE wa_contacts ADD COLUMN owner_authorization_source TEXT");
  }
  if (!tableExists(db, "wa_consent_events")) return;
  const definition = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'wa_consent_events'")
    .get() as { sql: string } | undefined;
  if (definition?.sql.includes("owner_authorization")) return;
  db.exec(`
    CREATE TABLE wa_consent_events_next (
      event_id TEXT PRIMARY KEY,
      contact_id TEXT NOT NULL REFERENCES wa_contacts(contact_id) ON DELETE CASCADE,
      connection_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('opt_in', 'opt_out', 'block', 'unblock', 'owner_authorization', 'owner_authorization_revoked')),
      source TEXT NOT NULL,
      detail TEXT,
      created_at TEXT NOT NULL
    );
    INSERT INTO wa_consent_events_next (event_id, contact_id, connection_id, agent_id, kind, source, detail, created_at)
      SELECT event_id, contact_id, connection_id, agent_id, kind, source, detail, created_at FROM wa_consent_events;
    DROP TABLE wa_consent_events;
    ALTER TABLE wa_consent_events_next RENAME TO wa_consent_events;
    CREATE INDEX IF NOT EXISTS wa_consent_events_contact ON wa_consent_events(contact_id, created_at DESC);
  `);
}

export const migration: OpenBotMigration = {
  version: 82,
  name: "whatsapp-agent-mode-owner-authorization",
  up: addOwnerAuthorization,
};
