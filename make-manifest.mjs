import { readdirSync, statSync, writeFileSync, readFileSync, createReadStream } from "node:fs";
import { createHash } from "node:crypto";
const files = readdirSync("app/dist").filter(f => /^OpenBot-Studio-.*-x64-Setup\.exe$/.test(f));
if (!files.length) { console.error("instalador nao encontrado em app/dist"); process.exit(1); }
const name = files[0];
const path = `app/dist/${name}`;
const size = statSync(path).size;
const hash = createHash("sha256");
await new Promise((res, rej) => { const s = createReadStream(path); s.on("data", d => hash.update(d)); s.on("end", res); s.on("error", rej); });
const pkg = JSON.parse(readFileSync("app/package.json", "utf8"));
const manifest = { version: pkg.version, build: pkg.studioBuild, installerUrl: `https://github.com/nicobe011/openbot-studio-updates/releases/latest/download/${name}`, sha256: hash.digest("hex"), size, notes: `OpenBot Studio ${pkg.version}+studio.${pkg.studioBuild} — atualização automática pelo GitHub.` };
writeFileSync("update-manifest.json", JSON.stringify(manifest, null, 2));
writeFileSync("release-tag.txt", `studio.${pkg.studioBuild}`);
writeFileSync("installer-path.txt", path);
writeFileSync("release-title.txt", `OpenBot Studio ${pkg.version}+studio.${pkg.studioBuild}`);
