// Builds web/public/connect.tgz, the package behind the connect command. Run after editing anything in plugins/.
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
for (const tool of ["claude-code", "antigravity"]) {
  for (const [from, to] of [["ping.mjs", "scripts/ping.mjs"], ["SKILL.md", "skills/track/SKILL.md"]]) {
    mkdirSync(join(here, tool, to, ".."), { recursive: true });
    copyFileSync(join(here, "shared", from), join(here, tool, to));
  }
}

const out = mkdtempSync(join(tmpdir(), "apsis-build-"));
for (const f of ["package.json", "connect.mjs", "projects.mjs", "fill.mjs", "setup.mjs"]) copyFileSync(join(here, "connect", f), join(out, f));
// Codex and Copilot CLI take plain hook commands, so the connect command installs these two itself.
for (const f of ["ping.mjs", "SKILL.md"]) copyFileSync(join(here, "shared", f), join(out, f));
mkdirSync(join(out, "market", ".claude-plugin"), { recursive: true });
copyFileSync(join(here, "connect", "marketplace.json"), join(out, "market", ".claude-plugin", "marketplace.json"));
cpSync(join(here, "claude-code"), join(out, "market", "claude-code"), { recursive: true });
cpSync(join(here, "antigravity"), join(out, "antigravity"), { recursive: true });

const hash = createHash("sha256");
for (const f of readdirSync(out, { recursive: true }).sort()) if (statSync(join(out, f)).isFile()) hash.update(f.replaceAll("\\", "/")).update(readFileSync(join(out, f)));
execSync("npm pack --silent", { cwd: out });
copyFileSync(join(out, "apsis-connect-0.1.0.tgz"), join(here, "../web/public/connect.tgz"));
// npx caches by address, so the address changes whenever the contents do.
writeFileSync(join(here, "../web/lib/connect.json"), JSON.stringify({ version: hash.digest("hex").slice(0, 8) }) + "\n");
rmSync(out, { recursive: true, force: true });
