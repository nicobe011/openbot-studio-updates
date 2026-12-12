import { join, resolve } from "node:path";

export const STUDIO_APP_NAME = "OpenBot Studio";
export const STUDIO_USER_DATA_FOLDER = "OpenBot Studio WhatsApp";
export const LEGACY_STUDIO_USER_DATA_FOLDER = "OpenBot Studio";
export const ORIGINAL_USER_DATA_FOLDER = "OpenBot";

export interface UserDataDirectoryInput {
  appDataPath: string;
  commandLineUserDataDirectory: string;
  isPackaged: boolean;
  developmentUserDataFolder: string;
}

export function resolveUserDataDirectory(input: UserDataDirectoryInput): string {
  const override = input.commandLineUserDataDirectory.trim();
  if (override) return resolve(override);
  if (input.isPackaged) return join(input.appDataPath, STUDIO_USER_DATA_FOLDER);
  return join(input.appDataPath, input.developmentUserDataFolder);
}

export function isPinnedStudioUserDataDirectory(input: {
  appDataPath: string;
  userDataPath: string;
  commandLineUserDataDirectory: string;
  isPackaged: boolean;
}): boolean {
  if (!input.isPackaged) return false;
  if (input.commandLineUserDataDirectory.trim()) return false;
  const pinned = resolve(join(input.appDataPath, STUDIO_USER_DATA_FOLDER));
  const original = resolve(join(input.appDataPath, ORIGINAL_USER_DATA_FOLDER));
  const legacyStudio = resolve(join(input.appDataPath, LEGACY_STUDIO_USER_DATA_FOLDER));
  const resolved = resolve(input.userDataPath);
  return resolved === pinned && resolved !== original && resolved !== legacyStudio;
}

interface UserDataApp {
  isPackaged: boolean;
  commandLine: { getSwitchValue(switchName: string): string };
  getPath(name: "appData"): string;
  setPath(name: "userData", path: string): void;
  setName(name: string): void;
}

export function pinPackagedUserDataDirectory(app: UserDataApp): string | null {
  app.setName(STUDIO_APP_NAME);
  if (!app.isPackaged) return null;
  if (app.commandLine.getSwitchValue("user-data-dir").trim()) return null;
  const userDataPath = join(app.getPath("appData"), STUDIO_USER_DATA_FOLDER);
  app.setPath("userData", userDataPath);
  return userDataPath;
}
