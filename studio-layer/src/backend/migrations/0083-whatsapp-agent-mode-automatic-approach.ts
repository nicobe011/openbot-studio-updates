import type { DatabaseSync } from "node:sqlite";
import type { OpenBotMigration } from "./migration";

function tableExists(db: DatabaseSync, name: string): boolean {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  return row !== undefined;
}

function enableAutomaticApproach(db: DatabaseSync): void {
  if (!tableExists(db, "wa_connection_agents")) return;
  db.exec("UPDATE wa_connection_agents SET allow_proactive = 1 WHERE mode IN ('automatic', 'assisted')");
}

export const migration: OpenBotMigration = {
  version: 83,
  name: "whatsapp-agent-mode-automatic-approach",
  up: enableAutomaticApproach,
};
