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
  const result = spawnSync(step[0] ?? "bun", step.slice(1), {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === "win32",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) {
    const lines = `${result.stdout ?? ""}\n${result.stderr ?? ""}`
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    const interesting = lines.filter((line) => /error|failed|⨯|cannot|not found|enoent/i.test(line));
    const tail = [...interesting.slice(-12), ...lines.slice(-8)].join(" | ").slice(-3500);
    console.log(`::error::dist-win falhou no passo: ${step.join(" ")} (exit ${result.status}) :: ${tail}`);
    process.exit(result.status ?? 1);
  }
}
