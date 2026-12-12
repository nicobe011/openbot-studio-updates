import { execFileSync } from "node:child_process";
const TAR = process.platform === "win32" ? `${process.env.SystemRoot ?? "C:\\Windows"}\\System32\\tar.exe` : "tar";
import type { CUA_DRIVER_TARGETS } from "./cua-driver-lock";

type CuaDriverArchive = (typeof CUA_DRIVER_TARGETS)[keyof typeof CUA_DRIVER_TARGETS]["archive"];

export function extractCuaDriverArchive(archive: string, destination: string, kind: CuaDriverArchive): void {
  if (kind !== "zip") {
    execFileSync(TAR, ["-xzf", archive, "-C", destination, "--no-same-owner"], { stdio: "inherit" });
    return;
  }
  if (process.platform === "win32") {
    execFileSync(TAR, ["-xf", archive, "-C", destination], { stdio: "inherit" });
    return;
  }
  execFileSync("unzip", ["-q", "-o", archive, "-d", destination], { stdio: "inherit" });
}
