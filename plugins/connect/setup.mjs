// Sets up coding tools that take plain hook commands instead of a plugin: Codex and GitHub Copilot CLI.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
/** Next to this file in the package; in plugins/shared while developing. */
const asset = (name) => (existsSync(here(`./${name}`)) ? here(`./${name}`) : here(`../shared/${name}`));

/** The shared hook script and skill, for tools that take plain hook commands rather than a plugin. */
function installScript(apsis) {
  const bin = join(apsis, "bin");
  mkdirSync(bin, { recursive: true });
  cpSync(asset("ping.mjs"), join(bin, "ping.mjs"));
  return join(bin, "ping.mjs").replaceAll("\\", "/"); // forward slashes work in every shell
}
/** A JSON settings file, or an empty one if there isn't one yet. One that can't be read is left alone rather than replaced. */
function readSettings(file) {
  if (!existsSync(file)) return {};
  try { return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")); } catch { throw new Error(`${file} isn't valid JSON, so I left it alone. Fix it and run this again.`); }
}
const ours = (entry) => JSON.stringify(entry).includes(".apsis/bin/ping.mjs");

/** Codex: hooks in hooks.json, the track skill, and the MCP server in config.toml. Codex asks you to trust new hooks once. */
export function setUpCodex(app, token, dir = process.env.CODEX_HOME || join(homedir(), ".codex"), apsis = join(homedir(), ".apsis")) {
  if (!existsSync(dir)) return null;
  const ping = installScript(apsis);
  const hooksFile = join(dir, "hooks.json");
  const config = readSettings(hooksFile);
  config.hooks ??= {};
  for (const [event, mode] of [["SessionStart", "start"], ["Stop", "stop"]]) {
    const others = (config.hooks[event] ?? []).filter((group) => !ours(group));
    config.hooks[event] = [...others, { hooks: [{ type: "command", command: `node "${ping}" ${mode} codex`, timeout: 15, statusMessage: mode === "start" ? "Checking Apsis" : undefined }] }];
  }
  writeFileSync(hooksFile, JSON.stringify(config, null, 2));

  const skill = join(dir, "skills", "apsis-track");
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, "SKILL.md"), readFileSync(asset("SKILL.md"), "utf8").replace(/^name: track$/m, "name: apsis-track"));

  const tomlFile = join(dir, "config.toml");
  const toml = existsSync(tomlFile) ? readFileSync(tomlFile, "utf8") : "";
  const block = `# >>> Apsis Tracker, added by its connect command\n[mcp_servers.apsis_tracker]\nurl = ${JSON.stringify(`${app}/api/mcp`)}\nhttp_headers = { "Authorization" = ${JSON.stringify(`Bearer ${token}`)} }\n# <<< Apsis Tracker\n`;
  const rest = toml.replace(/# >>> Apsis Tracker[\s\S]*?# <<< Apsis Tracker\r?\n?/, "").trimEnd();
  writeFileSync(tomlFile, `${rest ? `${rest}\n\n` : ""}${block}`, { mode: 0o600 });
  return "Codex";
}

/** GitHub Copilot CLI: a hooks file and the MCP server in its config folder. */
export function setUpCopilot(app, token, dir = process.env.COPILOT_HOME || join(homedir(), ".copilot"), apsis = join(homedir(), ".apsis")) {
  if (!existsSync(dir)) return null;
  const ping = installScript(apsis);
  const hook = (mode) => ({ type: "command", bash: `node "${ping}" ${mode} copilot`, powershell: `node "${ping}" ${mode} copilot`, timeoutSec: 15 });
  mkdirSync(join(dir, "hooks"), { recursive: true });
  writeFileSync(join(dir, "hooks", "apsis.json"), JSON.stringify({ version: 1, hooks: { sessionStart: [hook("start")], agentStop: [hook("stop")] } }, null, 2));
  const mcpFile = join(dir, "mcp-config.json");
  const mcp = readSettings(mcpFile);
  mcp.mcpServers = { ...mcp.mcpServers, "apsis-tracker": { type: "http", url: `${app}/api/mcp`, headers: { Authorization: `Bearer ${token}` }, tools: ["*"] } };
  writeFileSync(mcpFile, JSON.stringify(mcp, null, 2), { mode: 0o600 });
  return "Copilot CLI";
}
