import { spawnSync } from "node:child_process";
const steps: string[][] = [
  ["bun", "scripts/prepare-voice.ts", "--runtime-only", "--target=win32-x64"],
  ["bun", "scripts/prepare-remote-desktop-runtime.ts", "win32", "x64"],
  ["bun", "run", "verify:remote-desktop-runtime", "--windows"],
  ["bun", "scripts/install-cua-driver.ts", "win32", "x64"],
  ["bun", "run", "build"],
  ["electron-builder", "--win", "nsis", "--x64", "--publish", "never"],
];
for (const step of steps) {
  console.log(`\n=== STEP: ${step.join(" ")} ===`);
  const result = spawnSync(step[0], step.slice(1), { stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) {
    console.log(`::error::dist-win falhou no passo: ${step.join(" ")} (exit ${result.status})`);
    process.exit(result.status ?? 1);
  }
}
