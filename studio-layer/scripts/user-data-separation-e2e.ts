import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { databaseRow, requiredNumberColumn } from "../src/backend/database/database-rows";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { LATEST_SCHEMA_VERSION } from "../src/backend/openbot-database-schema";
import { quarantineNewerStudioDatabase } from "../src/main/database-quarantine";
import {
  LEGACY_STUDIO_USER_DATA_FOLDER,
  ORIGINAL_USER_DATA_FOLDER,
  pinPackagedUserDataDirectory,
  resolveUserDataDirectory,
  STUDIO_APP_NAME,
  STUDIO_USER_DATA_FOLDER,
} from "../src/main/user-data-directory";

const OUT = resolve(import.meta.dirname, "../.openbot-build/user-data-separation-e2e");
const NEWER_SCHEMA = LATEST_SCHEMA_VERSION + 100;

let assertCount = 0;
function check(condition: unknown, message: string): void {
  assertCount += 1;
  assert.ok(condition, message);
}
function equal(actual: unknown, expected: unknown, message: string): void {
  assertCount += 1;
  assert.equal(actual, expected, message);
}

async function fingerprint(path: string): Promise<{ sha256: string; mtimeMs: number; size: number }> {
  const [bytes, info] = await Promise.all([readFile(path), stat(path)]);
  return { sha256: createHash("sha256").update(bytes).digest("hex"), mtimeMs: info.mtimeMs, size: info.size };
}

async function seedNewerDatabase(userDataPath: string): Promise<string> {
  await mkdir(userDataPath, { recursive: true });
  const databasePath = join(userDataPath, "openbot.db");
  const db = new DatabaseSync(databasePath);
  db.exec(
    "CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);" +
      `INSERT INTO schema_migrations(version, applied_at) VALUES (${NEWER_SCHEMA}, '2026-12-11T00:00:00.000Z');`,
  );
  db.close();
  await writeFile(`${databasePath}-wal`, "seeded-wal-bytes");
  await writeFile(`${databasePath}-shm`, "seeded-shm-bytes");
  return databasePath;
}

const root = await mkdtemp(join(tmpdir(), "openbot-studio-separation-"));
try {
  const appDataPath = join(root, "AppData", "Roaming");
  const originalUserData = join(appDataPath, ORIGINAL_USER_DATA_FOLDER);
  const originalDatabasePath = await seedNewerDatabase(originalUserData);
  const originalBefore = await fingerprint(originalDatabasePath);

  const packaged = resolveUserDataDirectory({
    appDataPath,
    commandLineUserDataDirectory: "",
    isPackaged: true,
    developmentUserDataFolder: "OpenBot Studio Dev",
  });
  equal(packaged, join(appDataPath, STUDIO_USER_DATA_FOLDER), "packaged userData is the new Studio folder");
  equal(STUDIO_USER_DATA_FOLDER, "OpenBot Studio WhatsApp", "new folder name is unique to this product");
  check(packaged !== originalUserData, "packaged userData is not the original folder");
  check(
    packaged !== join(appDataPath, LEGACY_STUDIO_USER_DATA_FOLDER),
    "packaged userData is not the legacy Studio folder",
  );

  const pinned: Array<[string, string]> = [];
  const names: string[] = [];
  const pinResult = pinPackagedUserDataDirectory({
    isPackaged: true,
    commandLine: { getSwitchValue: () => "" },
    getPath: () => appDataPath,
    setPath: (name, path) => pinned.push([name, path]),
    setName: (name) => names.push(name),
  });
  equal(pinResult, packaged, "entry-point pin resolves the new Studio folder");
  assert.deepEqual(pinned, [["userData", packaged]]);
  assertCount += 1;
  assert.deepEqual(names, [STUDIO_APP_NAME]);
  assertCount += 1;
  equal(STUDIO_APP_NAME, "OpenBot Studio", "product name stays OpenBot Studio");

  const override = join(root, "explicit-user-data");
  equal(
    resolveUserDataDirectory({
      appDataPath,
      commandLineUserDataDirectory: override,
      isPackaged: true,
      developmentUserDataFolder: "OpenBot Studio Dev",
    }),
    override,
    "explicit --user-data-dir still wins",
  );
  equal(
    resolveUserDataDirectory({
      appDataPath,
      commandLineUserDataDirectory: "",
      isPackaged: false,
      developmentUserDataFolder: "OpenBot Studio Dev",
    }),
    join(appDataPath, "OpenBot Studio Dev"),
    "development folder is unchanged",
  );

  const seededDatabasePath = await seedNewerDatabase(packaged);
  const seededBefore = await fingerprint(seededDatabasePath);
  const logs: string[] = [];
  const quarantine = quarantineNewerStudioDatabase({
    appDataPath,
    userDataPath: packaged,
    commandLineUserDataDirectory: "",
    isPackaged: true,
    supportedSchemaVersion: LATEST_SCHEMA_VERSION,
    now: new Date("2026-12-11T23:05:00.000Z"),
    log: (message) => logs.push(message),
  });
  equal(quarantine.action, "quarantined", "newer database in the Studio folder is quarantined");
  equal(quarantine.schemaVersion, NEWER_SCHEMA, "quarantine reports the found schema");
  check(quarantine.quarantinePath !== null, "quarantine path is reported");
  check(!existsSync(seededDatabasePath), "incompatible database moved out of the live path");
  const quarantinedBefore = await fingerprint(quarantine.quarantinePath ?? "");
  equal(quarantinedBefore.sha256, seededBefore.sha256, "quarantined database bytes are preserved");
  equal(quarantinedBefore.size, seededBefore.size, "quarantined database size is preserved");
  check(existsSync(`${quarantine.quarantinePath}-wal`), "quarantined wal file is preserved");
  check(existsSync(`${quarantine.quarantinePath}-shm`), "quarantined shm file is preserved");
  check(existsSync(`${quarantine.quarantinePath}.json`), "quarantine marker file exists");
  check(
    logs.some(
      (line) =>
        line.includes(`userData=${packaged}`) &&
        line.includes(`database=${seededDatabasePath}`) &&
        line.includes(`schemaFound=${NEWER_SCHEMA}`) &&
        line.includes(`schemaSupported=${LATEST_SCHEMA_VERSION}`),
    ),
    "diagnostic log names userData, database path and both schema versions",
  );

  const studio = new OpenBotDatabase(packaged);
  await runCauseEffect(studio.initialize());
  const schemaRow = databaseRow(
    studio.connection.prepare("SELECT MAX(version) AS version FROM schema_migrations").get(),
  );
  check(schemaRow !== null, "Studio schema row exists");
  equal(
    requiredNumberColumn(schemaRow ?? {}, "version"),
    LATEST_SCHEMA_VERSION,
    "Studio opens its own clean database at the supported schema",
  );
  equal(studio.path, join(packaged, "openbot.db"), "Studio database lives in the new Studio folder");
  studio.close();

  const secondPass = quarantineNewerStudioDatabase({
    appDataPath,
    userDataPath: packaged,
    commandLineUserDataDirectory: "",
    isPackaged: true,
    supportedSchemaVersion: LATEST_SCHEMA_VERSION,
  });
  equal(secondPass.action, "none", "supported database is left alone on the next start");

  const overrideDatabasePath = await seedNewerDatabase(override);
  const overrideBefore = await fingerprint(overrideDatabasePath);
  const overrideResult = quarantineNewerStudioDatabase({
    appDataPath,
    userDataPath: override,
    commandLineUserDataDirectory: override,
    isPackaged: true,
    supportedSchemaVersion: LATEST_SCHEMA_VERSION,
  });
  equal(overrideResult.action, "skipped", "explicit --user-data-dir is never quarantined");
  assert.deepEqual(await fingerprint(overrideDatabasePath), overrideBefore);
  assertCount += 1;

  const originalResult = quarantineNewerStudioDatabase({
    appDataPath,
    userDataPath: originalUserData,
    commandLineUserDataDirectory: "",
    isPackaged: true,
    supportedSchemaVersion: LATEST_SCHEMA_VERSION,
  });
  equal(originalResult.action, "skipped", "the original folder is never quarantined");
  assert.deepEqual(await fingerprint(originalDatabasePath), originalBefore);
  assertCount += 1;

  await mkdir(OUT, { recursive: true });
  await writeFile(
    join(OUT, "report.json"),
    `${JSON.stringify(
      {
        passed: true,
        asserts: assertCount,
        latestSchemaVersion: LATEST_SCHEMA_VERSION,
        seededSchemaVersion: NEWER_SCHEMA,
        packagedUserDataFolder: STUDIO_USER_DATA_FOLDER,
        quarantinePreservedBytes: true,
        overrideNotQuarantined: true,
        originalDatabaseUntouched: true,
      },
      null,
      2,
    )}\n`,
  );
  process.stdout.write(`user-data-separation-e2e: ${assertCount} asserts passed\n`);
} finally {
  await rm(root, { recursive: true, force: true });
}
