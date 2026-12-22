#!/usr/bin/env node
// Connects this computer to Apsis Tracker. Usage: npx -y <app>/connect.tgz <app> [account]
// account: a short code for the account whose Settings the command was copied from (older commands leave it out).
import { execSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { availableFillers, FILLERS, fillAll } from "./fill.mjs";
import { setUpCodex, setUpCopilot } from "./setup.mjs";
import { findProjects, needsPlan, parsePicks, sync, refreshTracked, track } from "./projects.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const apsis = join(homedir(), ".apsis");
const stop = (message) => { console.error(`\n${message}`); process.exit(1); };

let app;
try { app = new URL(process.argv[2]).origin; } catch { stop("Copy the whole command from Apsis, including the address at the end."); }
const account = /^[0-9a-f]{16}$/.test(process.argv[3] ?? "") ? process.argv[3] : null;

let token;
async function post(path, body) {
  const res = await fetch(app + path, {
    method: "POST", signal: AbortSignal.timeout(15000), body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
  });
  if (!res.ok) throw new Error(`Apsis answered ${res.status}`);
  return res.json();
}

function openBrowser(url) {
  const [cmd, args] = process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  if (!process.env.APSIS_NO_BROWSER) spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

async function pair() {
  const { secret, code, url } = await post("/api/connect", { name: hostname().slice(0, 60) || "My computer", account });
  console.log(`\nApprove this computer in your browser, signed in to the account you copied this command from. The code should be ${code}\nIf nothing opens, go to ${url}\n`);
  openBrowser(url);
  for (;;) {
    await new Promise((r) => setTimeout(r, 2000));
    const answer = await post("/api/connect/poll", { secret }).catch(() => ({ status: "waiting" }));
    if (answer.status === "ready") return answer.token;
    if (answer.status === "expired") stop("The code expired. Run the command again.");
  }
}

/**
 * A token saved by an earlier run, if it's for this Apsis and still works, with the account it belongs to.
 * Running the command again then just updates the plugins, unless it was copied from a different account.
 */
async function savedToken() {
  try {
    const saved = JSON.parse(readFileSync(join(apsis, "config.json"), "utf8"));
    if (saved.url !== app || !saved.token) return null;
    const res = await fetch(`${app}/api/token`, { headers: { authorization: `Bearer ${saved.token}` }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    const info = await res.json().catch(() => ({}));
    return { token: saved.token, account: info.account ?? null, email: info.email ?? null };
  } catch { return null; }
}

/** Disconnects the old account, so its Settings stop listing this computer. */
async function revoke(old) {
  await fetch(`${app}/api/token`, { method: "DELETE", headers: { authorization: `Bearer ${old}` }, signal: AbortSignal.timeout(15000) }).catch(() => {});
}

/** The claude command is a script on Windows, so it has to run through the shell. */
const claude = (args) => execSync(`claude ${args}`, { stdio: "pipe", encoding: "utf8", timeout: 120000, windowsHide: true });

function setUpClaudeCode() {
  try { claude("--version"); } catch { return null; }
  const market = join(apsis, "claude-code");
  rmSync(market, { recursive: true, force: true });
  cpSync(here("./market"), market, { recursive: true });
  // Start clean so running this again updates both the plugin and its token.
  for (const old of ["plugin uninstall apsis@apsis-tracker", "plugin marketplace remove apsis-tracker"]) try { claude(old); } catch {}
  claude(`plugin marketplace add "${market}"`);
  claude(`plugin install apsis@apsis-tracker --config "api_token=${token}" --config "server_url=${app}"`);
  return "Claude Code";
}

function setUpAntigravity() {
  const gemini = join(homedir(), ".gemini");
  if (!["antigravity", "antigravity-ide", "antigravity-cli"].some((d) => existsSync(join(gemini, d)))) return null;
  const target = join(gemini, "config", "plugins", "apsis");
  rmSync(target, { recursive: true, force: true });
  cpSync(here("./antigravity"), target, { recursive: true });
  writeFileSync(join(target, "mcp_config.json"), JSON.stringify({ mcpServers: { tracker: { serverUrl: `${app}/api/mcp`, headers: { Authorization: `Bearer ${token}` } } } }, null, 2), { mode: 0o600 });
  return "Antigravity";
}

const LABELS = { "claude-code": "Claude", antigravity: "Antigravity", codex: "Codex", cursor: "Cursor" };
const list = (items, and = "and") => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${and} ${items.at(-1)}`);
const ago = (d) => { const n = Math.floor((Date.now() - d) / 864e5); return n < 1 ? "today" : n === 1 ? "1 day ago" : `${n} days ago`; };

/** Asks which projects to track, writes their first drafts, then offers to have a coding tool fill in any empty plans. */
async function pickProjects() {
  if (!process.stdin.isTTY) return; // nobody to answer, e.g. when run from a script
  const projects = await findProjects();
  if (!projects.length) return console.log("\nNo projects found yet. Open one in your coding tool and ask it to track the project with Apsis.");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let closed = false;
  rl.on("close", () => { closed = true; });
  const ask = async (q) => (closed ? "" : rl.question(q).catch(() => ""));

  const width = Math.min(32, Math.max(...projects.map((p) => p.name.length)));
  const used = (p) => p.tools.map((t) => LABELS[t]).join(", ") || "-";
  const toolWidth = Math.min(28, Math.max(5, ...projects.map((p) => used(p).length)));
  console.log("\nWhich projects should Apsis track?\n");
  console.log(`     ${"Project".padEnd(width)}  ${"Last worked".padEnd(13)}  ${"Used in".padEnd(toolWidth)}  `);
  projects.forEach((p, i) => console.log(`${String(i + 1).padStart(3)}  ${p.name.slice(0, width).padEnd(width)}  ${ago(p.worked).padEnd(13)}  ${used(p).slice(0, toolWidth).padEnd(toolWidth)}  ${p.tracked ? "tracked  " : "         "}${p.dir}`));
  console.log("\nThis adds one small file, APSIS.md, to each project you pick, with a first draft from its README, task lists and git history.");
  let picks = null;
  while (picks === null) picks = parsePicks(await ask("Type numbers like 1 3 5-8, or all. Press Enter to skip: "), projects.length) ?? (console.log("Use the numbers from the list."), null);

  let added = 0;
  for (const i of picks) {
    try { await track(projects[i], post); added++; } catch (e) { console.log(`Couldn't add ${projects[i].name}: ${e.message}`); }
  }
  if (added) console.log(`\nTracking ${added} ${added === 1 ? "project" : "projects"}.`);

  const file = (p) => join(p.dir, "APSIS.md");
  const empty = projects.filter((p) => existsSync(file(p)) && needsPlan(readFileSync(file(p), "utf8")));
  if (!empty.length) return rl.close();
  const later = "Each fills in the next time you open it in your coding tool.";
  const fillers = availableFillers();
  if (!fillers.length) {
    rl.close();
    return console.log(`\n${empty.length} tracked ${empty.length === 1 ? "project still has" : "projects still have"} no plan. ${later}`);
  }
  console.log(`\n${empty.length} tracked ${empty.length === 1 ? "project has" : "projects have"} no plan yet: ${empty.map((p) => p.name).join(", ")}.`);
  console.log("A coding tool can fill them in now. It reads each project and can only change its APSIS.md: no other files, no commands.");
  let tool;
  if (fillers.length === 1) {
    const f = FILLERS[fillers[0]];
    const answer = (await ask(`Fill in ${empty.length === 1 ? "it" : "them"} now with ${f.label}, using ${f.account}, about a minute each? [Y/n] `)).trim().toLowerCase();
    if (!answer || answer.startsWith("y")) tool = fillers[0];
  } else {
    console.log("");
    fillers.forEach((id, i) => console.log(`  ${i + 1}  ${FILLERS[id].label} (uses ${FILLERS[id].account})`));
    console.log(`  ${fillers.length + 1}  Skip for now`);
    for (;;) {
      const answer = (await ask(`Fill in ${empty.length === 1 ? "it" : "them"} with which tool, about a minute each? [1] `)).trim();
      const n = answer ? Number(answer) : 1;
      if (Number.isInteger(n) && n >= 1 && n <= fillers.length + 1) { tool = fillers[n - 1]; break; }
      console.log(`Type a number from 1 to ${fillers.length + 1}.`);
    }
  }
  rl.close();
  if (!tool) return console.log(`Skipped. ${later}`);

  console.log("");
  let filled = 0;
  await fillAll(empty, async (p, r) => {
    if (!r.ok) return console.log(`  ✗ ${p.name}: ${r.error}`);
    filled++;
    console.log(`  ✓ ${p.name}: ${r.goal}`);
    const id = readFileSync(file(p), "utf8").match(/^\s*apsis:\s*["']?([0-9a-f-]{36})/im)?.[1];
    if (id) await sync(id, file(p), post, p);
  }, { tool });
  console.log(`\nFilled in ${filled} of ${empty.length}.${filled < empty.length ? " The rest fill in the next time you open them in your coding tool." : ""}`);
}

try {
  const saved = await savedToken();
  if (saved && account && saved.account && saved.account !== account) {
    console.log(`\nThis computer is connected to the Apsis account ${saved.email ?? "of someone else"}. Moving it to the account you copied this command from.`);
    token = await pair();
    await revoke(saved.token);
  } else if (saved) {
    token = saved.token;
    console.log(`\nThis computer is already connected${saved.email ? ` to ${saved.email}` : ""}. Updating the plugins.`);
  } else token = await pair();
  mkdirSync(apsis, { recursive: true });
  writeFileSync(join(apsis, "config.json"), JSON.stringify({ token, url: app }, null, 2), { mode: 0o600 });
  const tools = [];
  for (const [name, setUp] of [["Claude Code", setUpClaudeCode], ["Antigravity", setUpAntigravity], ["Codex", () => setUpCodex(app, token)], ["Copilot CLI", () => setUpCopilot(app, token)]]) {
    try { const ok = setUp(); if (ok) tools.push(ok); }
    catch (e) { console.log(`Couldn't set up ${name}: ${String(e.stderr || e.message).replaceAll(token, "***").trim()}`); }
  }
  console.log(tools.length ? `Connected ${list(tools)}.` : "Connected, but I didn't find Claude Code, Antigravity, Codex or Copilot CLI on this computer.");
  // Projects already tracked get their last-worked date and the tools they were found in.
  await refreshTracked(await findProjects(), post);
  await pickProjects();
  console.log(`\nAll set. Restart ${list(tools, "or") || "your coding tool"}, then see your projects at ${app}`);
  if (tools.includes("Codex")) console.log("In Codex, type /hooks once and trust the two Apsis hooks: Codex skips new hooks until you do.");
} catch (e) {
  stop(e.cause || e.name === "TimeoutError" ? `Couldn't reach Apsis at ${app}. Check your connection and try again.` : e.message);
}
