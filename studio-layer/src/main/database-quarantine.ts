import { existsSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isPinnedStudioUserDataDirectory } from "./user-data-directory";

export interface DatabaseQuarantineInput {
  appDataPath: string;
  userDataPath: string;
  commandLineUserDataDirectory: string;
  isPackaged: boolean;
  supportedSchemaVersion: number;
  now?: Date;
  log?: (message: string) => void;
}

export interface DatabaseQuarantineResult {
  action: "none" | "quarantined" | "skipped";
  reason: string;
  userDataPath: string;
  databasePath: string;
  schemaVersion: number | null;
  supportedSchemaVersion: number;
  quarantinePath: string | null;
}

export function readDatabaseSchemaVersionAt(databasePath: string): number | null {
  if (!existsSync(databasePath)) return 0;
  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'").get();
    if (!table) return null;
    const version = db.prepare("SELECT MAX(version) AS version FROM schema_migrations").get()?.version;
    return typeof version === "number" && Number.isInteger(version) ? version : null;
  } finally {
    db.close();
  }
}

function quarantineStamp(now: Date): string {
  return now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

function freeQuarantineBase(databasePath: string, stamp: string): string {
  const base = `${databasePath}.quarantine-${stamp}`;
  if (!existsSync(base) && !existsSync(`${base}-wal`) && !existsSync(`${base}-shm`)) return base;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!existsSync(candidate) && !existsSync(`${candidate}-wal`) && !existsSync(`${candidate}-shm`)) {
      return candidate;
    }
  }
}

export function quarantineNewerStudioDatabase(input: DatabaseQuarantineInput): DatabaseQuarantineResult {
  const databasePath = join(input.userDataPath, "openbot.db");
  const base = {
    userDataPath: input.userDataPath,
    databasePath,
    supportedSchemaVersion: input.supportedSchemaVersion,
    quarantinePath: null,
  };
  let schemaVersion: number | null = null;
  try {
    schemaVersion = readDatabaseSchemaVersionAt(databasePath);
  } catch {
    schemaVersion = null;
  }
  const diagnostic =
    `Studio startup data check: userData=${input.userDataPath} database=${databasePath} ` +
    `schemaFound=${schemaVersion ?? "unknown"} schemaSupported=${input.supportedSchemaVersion}`;
  if (schemaVersion === null || schemaVersion <= input.supportedSchemaVersion) {
    input.log?.(`${diagnostic} action=none`);
    return { ...base, action: "none", reason: "database schema is supported or unknown", schemaVersion };
  }
  if (
    !isPinnedStudioUserDataDirectory({
      appDataPath: input.appDataPath,
      userDataPath: input.userDataPath,
      commandLineUserDataDirectory: input.commandLineUserDataDirectory,
      isPackaged: input.isPackaged,
    })
  ) {
    input.log?.(`${diagnostic} action=skipped reason=userData is not the pinned Studio folder`);
    return {
      ...base,
      action: "skipped",
      reason: "userData is not the pinned Studio folder",
      schemaVersion,
    };
  }
  const now = input.now ?? new Date();
  const quarantinePath = freeQuarantineBase(databasePath, quarantineStamp(now));
  const moved: Array<[string, string]> = [];
  try {
    for (const suffix of ["-wal", "-shm", ""]) {
      const source = `${databasePath}${suffix}`;
      if (!existsSync(source)) continue;
      const target = `${quarantinePath}${suffix}`;
      renameSync(source, target);
      moved.push([source, target]);
    }
    if (!moved.some(([source]) => source === databasePath)) {
      throw new Error("database file disappeared before quarantine");
    }
    writeFileSync(
      `${quarantinePath}.json`,
      `${JSON.stringify(
        {
          quarantinedAt: now.toISOString(),
          userDataPath: input.userDataPath,
          databasePath,
          quarantinePath,
          schemaVersion,
          supportedSchemaVersion: input.supportedSchemaVersion,
          files: moved.map(([, target]) => target),
        },
        null,
        2,
      )}\n`,
      { mode: 0o600 },
    );
  } catch (error) {
    for (const [source, target] of moved.reverse()) {
      try {
        if (existsSync(target) && !existsSync(source)) renameSync(target, source);
      } catch {}
    }
    const message = error instanceof Error ? error.message : String(error);
    input.log?.(`${diagnostic} action=skipped reason=quarantine failed: ${message}`);
    return { ...base, action: "skipped", reason: `quarantine failed: ${message}`, schemaVersion };
  }
  input.log?.(`${diagnostic} action=quarantined quarantinePath=${quarantinePath}`);
  return {
    ...base,
    action: "quarantined",
    reason: "database schema is newer than this Studio version supports",
    schemaVersion,
    quarantinePath,
  };
}
