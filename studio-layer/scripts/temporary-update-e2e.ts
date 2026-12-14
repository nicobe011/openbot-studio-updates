import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { parseDeepLink } from "../src/main/deep-link-router";
import {
  parseTemporaryUpdateManifest,
  sha256File,
  TemporaryUpdateError,
  TemporaryUpdateService,
} from "../src/main/temporary-update";

const OUT = resolve(import.meta.dirname, "../.openbot-build/temporary-update-e2e");

let assertCount = 0;
function check(condition: unknown, message: string): void {
  assertCount += 1;
  assert.ok(condition, message);
}
function equal(actual: unknown, expected: unknown, message: string): void {
  assertCount += 1;
  assert.equal(actual, expected, message);
}

const packageJson = JSON.parse(await readFile(resolve(import.meta.dirname, "../package.json"), "utf8")) as {
  studioBuild?: number;
};
const builderConfig = await readFile(resolve(import.meta.dirname, "../electron-builder.yml"), "utf8");
check(
  typeof packageJson.studioBuild === "number" && builderConfig.includes(`+studio.${packageJson.studioBuild}-`),
  "electron-builder artifactName must carry the same studio build as package.json studioBuild",
);

const installerBytes = randomBytes(256 * 1024);
const installerSha256 = createHash("sha256").update(installerBytes).digest("hex");
const root = await mkdtemp(join(tmpdir(), "openbot-studio-temporary-update-"));
const manifests = new Map<string, unknown>();

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  if (url.pathname === "/installer.exe") {
    response.writeHead(200, { "content-type": "application/octet-stream" });
    response.end(installerBytes);
    return;
  }
  const manifest = manifests.get(url.pathname);
  if (manifest !== undefined) {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(manifest));
    return;
  }
  response.writeHead(404);
  response.end("not found");
});
await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
const address = server.address();
if (!address || typeof address === "string") throw new Error("Test server did not bind.");
const base = `http://127.0.0.1:${address.port}`;

interface ManifestFixture {
  version: string;
  build?: number;
  installerUrl: string;
  sha256?: string;
  size?: number;
  notes: string;
}

function manifestFor(version: string, overrides: Partial<ManifestFixture> = {}): ManifestFixture {
  return {
    version,
    installerUrl: `${base}/installer.exe`,
    sha256: installerSha256,
    size: installerBytes.byteLength,
    notes: "Test notes",
    ...overrides,
  };
}

try {
  manifests.set("/good.json", manifestFor("0.88.0", { build: 5 }));
  manifests.set("/older.json", manifestFor("0.88.0", { build: 3 }));
  manifests.set("/same.json", manifestFor("0.88.0", { build: 4 }));
  manifests.set("/upstream.json", manifestFor("0.89.0", { build: 1 }));
  manifests.set("/no-hash.json", manifestFor("0.88.0", { build: 5, sha256: undefined }));
  manifests.set("/bad-hash.json", manifestFor("0.88.0", { build: 5, sha256: "0".repeat(64) }));
  manifests.set(
    "/http-installer.json",
    manifestFor("0.88.0", { build: 5, installerUrl: "http://example.com/installer.exe" }),
  );

  const parsed = parseTemporaryUpdateManifest(
    manifestFor("0.88.0", { build: 5, installerUrl: "https://example.com/a.exe" }),
  );
  equal(parsed.version, "0.88.0", "manifest parses upstream version");
  equal(parsed.build, 5, "manifest parses studio build");
  equal(parsed.sha256, installerSha256, "manifest parses sha256");
  for (const [label, value] of [
    ["http installer", manifestFor("0.88.0", { installerUrl: "http://example.com/a.exe" })],
    ["missing hash", { version: "0.88.0", build: 5, installerUrl: "https://example.com/a.exe", size: 10 }],
    ["bad version", manifestFor("not-semver", { installerUrl: "https://example.com/a.exe" })],
    [
      "missing size",
      { version: "0.88.0", build: 5, installerUrl: "https://example.com/a.exe", sha256: installerSha256 },
    ],
  ] as const) {
    let rejected = false;
    try {
      parseTemporaryUpdateManifest(value);
    } catch (error) {
      rejected = error instanceof TemporaryUpdateError && error.code === "invalid_manifest";
    }
    check(rejected, `manifest rejected: ${label}`);
  }

  const deepLink = parseDeepLink(
    `openbot-studio://update?manifest=${encodeURIComponent("https://example.com/update-manifest.json")}`,
  );
  check(deepLink?.kind === "temporary-update", "deep link parses temporary update");
  equal(
    deepLink?.kind === "temporary-update" ? deepLink.manifestUrl : null,
    "https://example.com/update-manifest.json",
    "deep link carries manifest url",
  );
  equal(
    parseDeepLink("openbot-studio://update?manifest=http%3A%2F%2Fexample.com%2Fx.json"),
    null,
    "deep link rejects http manifest",
  );

  const userData = join(root, "OpenBot Studio WhatsApp");
  const opened: string[] = [];
  const service = new TemporaryUpdateService({
    userDataPath: userData,
    currentVersion: "0.88.0",
    currentBuild: 4,
    defaultManifestUrl: null,
    allowHttpForTests: true,
    openInstaller: async (path) => {
      opened.push(path);
      return "";
    },
  });
  const progressEvents: number[] = [];
  service.on("status", (status: { progress: number | null }) => {
    if (status.progress !== null) progressEvents.push(status.progress);
  });

  let status = await service.check("http://example.com/manifest.json");
  equal(status.phase, "error", "http manifest link rejected in production mode check");
  equal(status.errorCode, "invalid_manifest_url", "http manifest error code");

  status = await service.check(`${base}/missing.json`);
  equal(status.phase, "error", "expired manifest link is an honest error");
  equal(status.errorCode, "manifest_unreachable", "expired manifest error code");

  status = await service.check(`${base}/no-hash.json`);
  equal(status.errorCode, "invalid_manifest", "missing hash rejected at check");

  status = await service.check(`${base}/http-installer.json`);
  equal(status.errorCode, "invalid_manifest", "http installer rejected at check");

  status = await service.check(`${base}/older.json`);
  equal(status.phase, "up-to-date", "older studio build is not offered");
  status = await service.check(`${base}/same.json`);
  equal(status.phase, "up-to-date", "same upstream version and build is not offered");
  status = await service.check(`${base}/upstream.json`);
  equal(status.phase, "available", "newer upstream version is available");
  equal(status.availableVersion, "0.89.0+studio.1", "upstream version label reported");

  status = await service.check(`${base}/good.json`);
  equal(status.phase, "available", "newer studio build is available");
  equal(status.availableVersion, "0.88.0+studio.5", "available version label reported");
  equal(status.currentVersion, "0.88.0+studio.4", "current version label reported");

  const persisted = JSON.parse(await readFile(join(userData, "temporary-update.json"), "utf8"));
  equal(
    isDynamicRecord(persisted) ? persisted.manifestUrl : null,
    `${base}/good.json`,
    "manifest link persisted in Studio folder",
  );

  const restored = new TemporaryUpdateService({
    userDataPath: userData,
    currentVersion: "0.88.0",
    currentBuild: 4,
    defaultManifestUrl: null,
    allowHttpForTests: true,
    openInstaller: async () => "",
  });
  const restoredStatus = await restored.loadPersistedManifestUrl();
  equal(restoredStatus.manifestUrl, `${base}/good.json`, "persisted manifest link restored");

  status = await service.download();
  equal(status.phase, "ready", "download verified and ready");
  equal(status.downloadedBytes, installerBytes.byteLength, "downloaded bytes match manifest size");
  check(progressEvents.length > 0, "download progress events emitted");
  const downloadedPath = join(userData, "updates", "OpenBot-Studio-0.88.0+studio.5-x64-Setup.exe");
  check(existsSync(downloadedPath), "installer saved in Studio updates folder");
  equal(await sha256File(downloadedPath), installerSha256, "downloaded installer sha256 matches");

  status = await service.install();
  equal(status.phase, "installing", "install launches verified installer");
  equal(opened[0], downloadedPath, "installer path launched");

  const mismatchService = new TemporaryUpdateService({
    userDataPath: join(root, "mismatch"),
    currentVersion: "0.88.0",
    currentBuild: 4,
    defaultManifestUrl: null,
    allowHttpForTests: true,
    openInstaller: async () => "",
  });
  status = await mismatchService.check(`${base}/bad-hash.json`);
  equal(status.phase, "available", "bad-hash manifest still checks");
  status = await mismatchService.download();
  equal(status.errorCode, "hash_mismatch", "hash mismatch rejected at download");
  check(
    !existsSync(join(root, "mismatch", "updates", "OpenBot-Studio-0.88.0+studio.5-x64-Setup.exe")),
    "hash mismatch installer is not kept as ready",
  );
  status = await mismatchService.install();
  equal(status.errorCode, "install_failed", "install refused after hash mismatch");

  const autoService = new TemporaryUpdateService({
    userDataPath: join(root, "auto"),
    currentVersion: "0.88.0",
    currentBuild: 4,
    defaultManifestUrl: `${base}/good.json`,
    allowHttpForTests: true,
    openInstaller: async () => "",
  });
  status = await autoService.checkSavedManifest();
  equal(status.phase, "available", "saved/default manifest auto-check finds the update");
  equal(status.availableVersion, "0.88.0+studio.5", "auto-check reports the available Studio build");
  const noSourceService = new TemporaryUpdateService({
    userDataPath: join(root, "no-source"),
    currentVersion: "0.88.0",
    currentBuild: 4,
    defaultManifestUrl: null,
    allowHttpForTests: true,
    openInstaller: async () => "",
  });
  status = await noSourceService.checkSavedManifest();
  equal(status.phase, "idle", "no manifest source stays idle without error");
  equal(status.manifestUrl, null, "explicit null source embeds nothing");
  const silentService = new TemporaryUpdateService({
    userDataPath: join(root, "silent"),
    currentVersion: "0.88.0",
    currentBuild: 4,
    defaultManifestUrl: `${base}/missing.json`,
    allowHttpForTests: true,
    openInstaller: async () => "",
  });
  status = await silentService.checkSavedManifest();
  equal(status.phase, "idle", "auto-check failure is silent before the updates repo exists");
  equal(status.errorCode, null, "silent auto-check shows no error");

  const staleDir = join(root, "stale-persisted");
  await mkdir(staleDir, { recursive: true });
  await writeFile(
    join(staleDir, "temporary-update.json"),
    `${JSON.stringify({ manifestUrl: `${base}/older.json` })}\n`,
  );
  const fixedService = new TemporaryUpdateService({
    userDataPath: staleDir,
    currentVersion: "0.88.0",
    currentBuild: 4,
    defaultManifestUrl: `${base}/good.json`,
    allowHttpForTests: true,
    openInstaller: async () => "",
  });
  status = await fixedService.loadPersistedManifestUrl();
  equal(status.manifestUrl, `${base}/good.json`, "fixed manifest URL wins over a stale persisted link");
  const migrated = JSON.parse(await readFile(join(staleDir, "temporary-update.json"), "utf8"));
  equal(
    isDynamicRecord(migrated) ? migrated.manifestUrl : null,
    `${base}/good.json`,
    "stale persisted link is migrated to the fixed URL",
  );
  status = await fixedService.check(`${base}/older.json`);
  const afterManualCheck = JSON.parse(await readFile(join(staleDir, "temporary-update.json"), "utf8"));
  equal(
    isDynamicRecord(afterManualCheck) ? afterManualCheck.manifestUrl : null,
    `${base}/good.json`,
    "manual check of another link does not overwrite the fixed URL",
  );

  const slowBodyService = new TemporaryUpdateService({
    userDataPath: join(root, "slow-body"),
    currentVersion: "0.88.0",
    currentBuild: 4,
    defaultManifestUrl: null,
    allowHttpForTests: true,
    fetchTimeoutMs: 50,
    fetchImpl: (async (input: string) => {
      const url = String(input);
      if (url.endsWith("/manifest.json"))
        return new Response(JSON.stringify(manifestFor("0.88.0", { build: 5 })), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(installerBytes.subarray(0, 1024));
          await new Promise((done) => setTimeout(done, 250));
          controller.enqueue(installerBytes.subarray(1024));
          controller.close();
        },
      });
      return new Response(body, { status: 200 });
    }) as typeof fetch,
    openInstaller: async () => "",
  });
  status = await slowBodyService.check(`${base}/manifest.json`);
  equal(status.phase, "available", "slow-body manifest checks");
  status = await slowBodyService.download();
  equal(status.phase, "ready", "installer body slower than the header timeout still downloads");
  equal(status.downloadedBytes, installerBytes.byteLength, "slow body downloaded in full");

  const slowHeadersService = new TemporaryUpdateService({
    userDataPath: join(root, "slow-headers"),
    currentVersion: "0.88.0",
    currentBuild: 4,
    defaultManifestUrl: null,
    allowHttpForTests: true,
    fetchTimeoutMs: 50,
    fetchImpl: ((_input: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      })) as typeof fetch,
    openInstaller: async () => "",
  });
  status = await slowHeadersService.check(`${base}/manifest.json`);
  equal(status.phase, "error", "headers slower than the timeout still fail");

  await mkdir(OUT, { recursive: true });
  await writeFile(
    join(OUT, "report.json"),
    `${JSON.stringify({ asserts: assertCount, installerSha256, size: installerBytes.byteLength }, null, 2)}\n`,
  );
  process.stdout.write(`temporary-update-e2e: ${assertCount} asserts passed\n`);
} finally {
  server.close();
  await rm(root, { recursive: true, force: true });
}
