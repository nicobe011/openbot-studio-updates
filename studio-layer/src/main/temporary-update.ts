import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { TemporaryUpdateErrorCode, TemporaryUpdatePhase, TemporaryUpdateStatus } from "@openbot/contracts/ipc";
import { isNewerRelease, isValidSemver } from "@openbot/contracts/release-version";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { studioBuild } from "../../package.json";

export interface TemporaryUpdateManifest {
  version: string;
  build: number;
  installerUrl: string;
  sha256: string;
  size: number;
  notes: string | null;
}

export const STUDIO_UPDATE_MANIFEST_URL: string | null =
  "https://github.com/nicobe011/openbot-studio-updates/releases/latest/download/update-manifest.json";

export interface TemporaryUpdateOptions {
  userDataPath: string;
  currentVersion: string;
  currentBuild?: number;
  defaultManifestUrl?: string | null;
  openInstaller: (path: string) => Promise<string>;
  fetchImpl?: typeof fetch;
  fetchTimeoutMs?: number;
  allowHttpForTests?: boolean;
  log?: (message: string) => void;
}

const MANIFEST_FILE = "temporary-update.json";
const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_INSTALLER_BYTES = 2 * 1024 * 1024 * 1024;
const SHA256_PATTERN = /^[a-f0-9]{64}$/iu;

export class TemporaryUpdateError extends Error {
  readonly code: TemporaryUpdateErrorCode;
  constructor(code: TemporaryUpdateErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export function parseTemporaryUpdateManifest(value: unknown, allowHttp = false): TemporaryUpdateManifest {
  if (!isDynamicRecord(value)) {
    throw new TemporaryUpdateError("invalid_manifest", "Update manifest is not an object.");
  }
  const record = value;
  const version = record.version;
  const build = record.build ?? 0;
  const installerUrl = record.installerUrl;
  const sha256 = record.sha256;
  const size = record.size;
  const notes = record.notes;
  if (typeof version !== "string" || !isValidSemver(version)) {
    throw new TemporaryUpdateError("invalid_manifest", "Update manifest version is not valid SemVer.");
  }
  if (typeof build !== "number" || !Number.isSafeInteger(build) || build < 0) {
    throw new TemporaryUpdateError("invalid_manifest", "Update manifest build is not a valid build number.");
  }
  if (typeof installerUrl !== "string" || !isAllowedUrl(installerUrl, allowHttp)) {
    throw new TemporaryUpdateError("invalid_manifest", "Update manifest installerUrl must be an https URL.");
  }
  if (typeof sha256 !== "string" || !SHA256_PATTERN.test(sha256)) {
    throw new TemporaryUpdateError("invalid_manifest", "Update manifest sha256 is missing or invalid.");
  }
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0 || size > MAX_INSTALLER_BYTES) {
    throw new TemporaryUpdateError("invalid_manifest", "Update manifest size is missing or invalid.");
  }
  if (notes !== undefined && notes !== null && typeof notes !== "string") {
    throw new TemporaryUpdateError("invalid_manifest", "Update manifest notes must be text.");
  }
  return {
    version,
    build,
    installerUrl,
    sha256: sha256.toLowerCase(),
    size,
    notes: typeof notes === "string" && notes.trim() ? notes.slice(0, 2000) : null,
  };
}

export function studioVersionLabel(version: string, build: number): string {
  return build > 0 ? `${version}+studio.${build}` : version;
}

export function isNewerStudioRelease(
  manifest: Pick<TemporaryUpdateManifest, "version" | "build">,
  currentVersion: string,
  currentBuild: number,
): boolean {
  if (isNewerRelease(manifest.version, currentVersion)) return true;
  return manifest.version === currentVersion && manifest.build > currentBuild;
}

export function isAllowedUrl(value: string, allowHttp = false): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol === "https:") return true;
  return allowHttp && url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost");
}

export async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

export class TemporaryUpdateService extends EventEmitter {
  readonly #options: TemporaryUpdateOptions;
  #status: TemporaryUpdateStatus;
  #manifest: TemporaryUpdateManifest | null = null;
  #installerPath: string | null = null;
  #busy = false;

  constructor(options: TemporaryUpdateOptions) {
    super();
    this.#options = options;
    this.#status = {
      phase: "idle",
      currentVersion: studioVersionLabel(options.currentVersion, options.currentBuild ?? studioBuild),
      manifestUrl: null,
      availableVersion: null,
      progress: null,
      downloadedBytes: 0,
      totalBytes: null,
      notes: null,
      message: null,
      errorCode: null,
    };
  }

  #fixedManifestUrl(): string | null {
    const fixed =
      this.#options.defaultManifestUrl === undefined ? STUDIO_UPDATE_MANIFEST_URL : this.#options.defaultManifestUrl;
    return fixed && isAllowedUrl(fixed, this.#allowHttp()) ? fixed : null;
  }

  async loadPersistedManifestUrl(): Promise<TemporaryUpdateStatus> {
    let persisted: string | null = null;
    try {
      const raw = await readFile(join(this.#options.userDataPath, MANIFEST_FILE), "utf8");
      const parsed = JSON.parse(raw);
      if (
        isDynamicRecord(parsed) &&
        typeof parsed.manifestUrl === "string" &&
        isAllowedUrl(parsed.manifestUrl, this.#allowHttp())
      ) {
        persisted = parsed.manifestUrl;
      }
    } catch {}
    const fixed = this.#fixedManifestUrl();
    if (fixed) {
      this.#set({ manifestUrl: fixed });
      if (persisted !== fixed) await this.#persistManifestUrl(fixed).catch(() => undefined);
    } else if (persisted) {
      this.#set({ manifestUrl: persisted });
    }
    return this.getStatus();
  }

  async checkSavedManifest(): Promise<TemporaryUpdateStatus> {
    await this.loadPersistedManifestUrl();
    const manifestUrl = this.#status.manifestUrl;
    if (!manifestUrl) return this.getStatus();
    return this.check(manifestUrl, { silent: true });
  }

  getStatus(): TemporaryUpdateStatus {
    return { ...this.#status };
  }

  async check(manifestUrl: string, options?: { silent?: boolean }): Promise<TemporaryUpdateStatus> {
    if (this.#busy) return this.getStatus();
    const trimmed = manifestUrl.trim();
    if (!isAllowedUrl(trimmed, this.#allowHttp())) {
      return this.#fail("invalid_manifest_url", "Manifest link must be an https URL.", trimmed || null);
    }
    this.#busy = true;
    this.#manifest = null;
    this.#installerPath = null;
    this.#set({
      phase: "checking",
      manifestUrl: trimmed,
      availableVersion: null,
      progress: null,
      downloadedBytes: 0,
      totalBytes: null,
      notes: null,
      message: null,
      errorCode: null,
    });
    try {
      await this.#persistManifestUrl(this.#fixedManifestUrl() ?? trimmed);
      const response = await this.#fetch(trimmed, this.#options.fetchTimeoutMs ?? 30_000);
      if (!response.ok) {
        throw new TemporaryUpdateError(
          "manifest_unreachable",
          `Manifest link returned HTTP ${response.status}. The temporary link may have expired.`,
        );
      }
      if (response.url && !isAllowedUrl(response.url, this.#allowHttp())) {
        throw new TemporaryUpdateError("invalid_manifest", "Manifest link redirected to a non-https URL.");
      }
      const text = await readLimitedText(response, MAX_MANIFEST_BYTES);
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new TemporaryUpdateError("invalid_manifest", "Manifest link did not return JSON.");
      }
      const manifest = parseTemporaryUpdateManifest(parsed, this.#allowHttp());
      this.#manifest = manifest;
      if (!isNewerStudioRelease(manifest, this.#options.currentVersion, this.#options.currentBuild ?? studioBuild)) {
        this.#set({
          phase: "up-to-date",
          availableVersion: studioVersionLabel(manifest.version, manifest.build),
          totalBytes: manifest.size,
          notes: manifest.notes,
          message: null,
          errorCode: null,
        });
      } else {
        this.#set({
          phase: "available",
          availableVersion: studioVersionLabel(manifest.version, manifest.build),
          totalBytes: manifest.size,
          notes: manifest.notes,
          message: null,
          errorCode: null,
        });
      }
    } catch (error) {
      const failure = asTemporaryError(error, "manifest_unreachable");
      if (options?.silent) {
        this.#set({ phase: "idle", manifestUrl: trimmed, message: null, errorCode: null });
      } else {
        this.#fail(failure.code, failure.message, trimmed);
      }
    } finally {
      this.#busy = false;
    }
    return this.getStatus();
  }

  async download(): Promise<TemporaryUpdateStatus> {
    if (this.#busy) return this.getStatus();
    const manifest = this.#manifest;
    if (!manifest || this.#status.phase !== "available") {
      return this.#fail("download_failed", "Check the manifest link before downloading.", this.#status.manifestUrl);
    }
    this.#busy = true;
    const updatesDirectory = join(this.#options.userDataPath, "updates");
    const fileName = `OpenBot-Studio-${studioVersionLabel(manifest.version, manifest.build)}-x64-Setup.exe`;
    const partPath = join(updatesDirectory, `${fileName}.part`);
    const finalPath = join(updatesDirectory, fileName);
    this.#set({ phase: "downloading", progress: 0, downloadedBytes: 0, message: null, errorCode: null });
    try {
      await mkdir(updatesDirectory, { recursive: true });
      const response = await this.#fetch(manifest.installerUrl, this.#options.fetchTimeoutMs ?? 30_000);
      if (!response.ok || !response.body) {
        throw new TemporaryUpdateError(
          "download_failed",
          `Installer link returned HTTP ${response.status}. The temporary link may have expired.`,
        );
      }
      if (response.url && !isAllowedUrl(response.url, this.#allowHttp())) {
        throw new TemporaryUpdateError("download_failed", "Installer link redirected to a non-https URL.");
      }
      let downloaded = 0;
      let lastReported = 0;
      const output = createWriteStream(partPath);
      try {
        for await (const chunk of response.body) {
          downloaded += chunk.byteLength;
          if (downloaded > manifest.size || downloaded > MAX_INSTALLER_BYTES) {
            throw new Error("Installer download is larger than the manifest size.");
          }
          const now = Date.now();
          if (now - lastReported >= 250 || downloaded === manifest.size) {
            lastReported = now;
            this.#set({
              phase: "downloading",
              downloadedBytes: downloaded,
              progress: manifest.size > 0 ? downloaded / manifest.size : null,
            });
          }
          if (!output.write(chunk)) await new Promise<void>((ready) => output.once("drain", ready));
        }
      } finally {
        output.end();
        await new Promise<void>((ready) => output.once("close", ready));
      }
      const info = await stat(partPath);
      if (info.size !== manifest.size) {
        throw new TemporaryUpdateError(
          "hash_mismatch",
          `Downloaded installer size ${info.size} does not match manifest size ${manifest.size}.`,
        );
      }
      const digest = await sha256File(partPath);
      if (digest !== manifest.sha256) {
        throw new TemporaryUpdateError("hash_mismatch", "Downloaded installer SHA-256 does not match the manifest.");
      }
      await rm(finalPath, { force: true });
      await rename(partPath, finalPath);
      this.#installerPath = finalPath;
      this.#set({
        phase: "ready",
        progress: 1,
        downloadedBytes: manifest.size,
        message: null,
        errorCode: null,
      });
    } catch (error) {
      await rm(partPath, { force: true }).catch(() => undefined);
      const failure = asTemporaryError(error, "download_failed");
      this.#fail(failure.code, failure.message, this.#status.manifestUrl, "available");
    } finally {
      this.#busy = false;
    }
    return this.getStatus();
  }

  async install(): Promise<TemporaryUpdateStatus> {
    if (this.#busy) return this.getStatus();
    const manifest = this.#manifest;
    const installerPath = this.#installerPath;
    if (!manifest || !installerPath || this.#status.phase !== "ready") {
      return this.#fail(
        "install_failed",
        "Download and verify the update before installing.",
        this.#status.manifestUrl,
      );
    }
    this.#busy = true;
    try {
      const info = await stat(installerPath);
      const digest = await sha256File(installerPath);
      if (info.size !== manifest.size || digest !== manifest.sha256) {
        throw new TemporaryUpdateError("hash_mismatch", "Installer on disk no longer matches the manifest SHA-256.");
      }
      this.#set({ phase: "installing", message: null, errorCode: null });
      const openError = await this.#options.openInstaller(installerPath);
      if (openError) throw new TemporaryUpdateError("install_failed", openError);
    } catch (error) {
      const failure = asTemporaryError(error, "install_failed");
      this.#fail(failure.code, failure.message, this.#status.manifestUrl, "ready");
    } finally {
      this.#busy = false;
    }
    return this.getStatus();
  }

  #allowHttp(): boolean {
    return this.#options.allowHttpForTests === true;
  }

  async #fetch(url: string, timeoutMs: number): Promise<Response> {
    const fetchImpl = this.#options.fetchImpl ?? fetch;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetchImpl(url, { signal: controller.signal, redirect: "follow" });
    } finally {
      clearTimeout(timer);
    }
  }

  async #persistManifestUrl(manifestUrl: string): Promise<void> {
    await mkdir(this.#options.userDataPath, { recursive: true });
    await writeFile(join(this.#options.userDataPath, MANIFEST_FILE), `${JSON.stringify({ manifestUrl }, null, 2)}\n`);
  }

  #set(patch: Partial<TemporaryUpdateStatus>): void {
    this.#status = { ...this.#status, ...patch };
    this.emit("status", this.getStatus());
  }

  #fail(
    code: TemporaryUpdateErrorCode,
    message: string,
    manifestUrl: string | null,
    recoverPhase?: TemporaryUpdatePhase,
  ): TemporaryUpdateStatus {
    this.#options.log?.(`Temporary update failed (${code}): ${message}`);
    this.#set({
      phase: recoverPhase ?? "error",
      manifestUrl,
      message,
      errorCode: code,
      progress: recoverPhase ? this.#status.progress : null,
    });
    return this.getStatus();
  }
}

function asTemporaryError(error: unknown, fallback: TemporaryUpdateErrorCode): TemporaryUpdateError {
  if (error instanceof TemporaryUpdateError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new TemporaryUpdateError(fallback, message);
}

async function readLimitedText(response: Response, limit: number): Promise<string> {
  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > limit) {
    throw new TemporaryUpdateError("invalid_manifest", "Update manifest is too large.");
  }
  return text;
}
