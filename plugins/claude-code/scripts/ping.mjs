// Apsis Tracker hook. Usage: node ping.mjs <start|stop> <claude-code|antigravity|codex|copilot>
// Does nothing unless the project has an APSIS.md. Never sends code, prompts or transcripts,
// and never fails a coding session: every error is swallowed and noted in ~/.apsis/last-run.json.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [, , mode, source = "claude-code"] = process.argv;
const TOOL = { "claude-code": "Claude Code", antigravity: "Antigravity", codex: "Codex", copilot: "Copilot" }[source] ?? source;
/** Tools whose Stop hook can ask the agent to carry on, and that say when it already has (stop_hook_active). */
const CAN_REMIND = new Set(["claude-code", "codex"]);
const UPKEEP = "This project is tracked in Apsis Tracker through APSIS.md in the project root. Its owner relies on that file to see progress and get reminders, so it is kept accurate as work happens: when a step is finished its Plan checkbox is ticked; newly agreed work is added as a checkbox, and an item bigger than a session or two is broken into indented sub-step checkboxes under it; Next holds the single most useful next step in one short sentence; and at the end of a session that changed something, one line is added at the top of the Log section in the form \"- YYYY-MM-DD · <tool> · <what changed, in plain words>\", keeping the newest 20 lines; once the project is deployed, a Links section lists its live address as \"- Live: https://…\", plus any other useful links such as a staging site or docs. The block at the top of the file stays unchanged. Code, secrets and prompts never go in the file.".replace("<tool>", TOOL);
const LOG_REMINDER = `Before finishing: this session changed the project but APSIS.md wasn't updated. Tick any Plan steps that are now done, add or break down steps if the plan changed, update Next, and add one line at the top of the Log section: "- ${new Date().toLocaleDateString("sv")} · ${TOOL} · <what changed, in plain words>". Keep the top block unchanged, then finish as before.`;
const HOME = process.env.APSIS_HOME || join(homedir(), ".apsis");
const sha = (s) => createHash("sha256").update(s).digest("hex");
const readJson = (file) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } };
const save = (file, value) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(value)); };

function findRoot(start) {
  for (let dir = start; dir; dir = dirname(dir)) {
    if (existsSync(join(dir, "APSIS.md"))) return dir;
    if (dir === dirname(dir) || dir === homedir()) return null;
  }
  return null;
}

function git(root, ...args) {
  try {
    return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", timeout: 4000, maxBuffer: 32e6, stdio: ["ignore", "pipe", "ignore"], windowsHide: true }).trim();
  } catch { return null; }
}

/** Changes whenever a commit lands or a file is edited, added or removed. Null outside git. */
function fingerprint(root, head) {
  const files = git(root, "ls-files", "-m", "-o", "--exclude-standard", "-z");
  if (files === null) return null;
  const stamps = files.split("\0").filter(Boolean).slice(0, 5000).map((f) => {
    try { return `${f}:${statSync(join(root, f)).mtimeMs}`; } catch { return `${f}:gone`; }
  });
  return sha(`${head}\n${stamps.join("\n")}`);
}

function credentials() {
  const config = readJson(join(HOME, "config.json")) ?? {};
  const token = process.env.CLAUDE_PLUGIN_OPTION_API_TOKEN || config.token;
  const url = (process.env.CLAUDE_PLUGIN_OPTION_SERVER_URL || config.url)?.replace(/\/$/, "");
  if (!token || !url) throw new Error("No API token or server URL set");
  return { token, url, headers: { "content-type": "application/json", authorization: `Bearer ${token}` } };
}

/** Adds lines to the Ideas section, creating it before the Log (or at the end) if it isn't there. */
function addIdeas(file, ideas) {
  const eol = file.includes("\r\n") ? "\r\n" : "\n";
  const lines = file.split(/\r?\n/);
  const heading = (re) => lines.findIndex((l) => /^#{1,2}\s/.test(l) && re.test(l));
  const add = ideas.map((i) => `- ${i.replace(/\s+/g, " ").trim()}`);
  let at = heading(/\b(ideas?|someday|later|backlog)\b/i);
  if (at >= 0) {
    let end = at + 1;
    while (end < lines.length && !/^#{1,2}\s/.test(lines[end])) end++;
    while (end > at + 1 && !lines[end - 1].trim()) end--;
    lines.splice(end, 0, ...add);
  } else {
    const log = heading(/\b(log|changelog|history|sessions)\b/i);
    if (log >= 0) lines.splice(log, 0, "## Ideas", ...add, "");
    else {
      while (lines.length && !lines.at(-1).trim()) lines.pop();
      lines.push("", "## Ideas", ...add, "");
    }
  }
  return lines.join(eol);
}

/**
 * Ideas typed in the app go into APSIS.md when a session starts. Returns the ideas added and any blocker,
 * or nothing on any problem: a session never waits more than a few seconds for this.
 */
async function fromApp(root, project) {
  const none = { ideas: [], blocked: null };
  try {
    const { url, headers } = credentials();
    const res = await fetch(`${url}/api/ideas?project=${project}`, { headers, signal: AbortSignal.timeout(3000) });
    if (!res.ok) return none;
    const { ideas = [], blocked_on: blocked = null } = await res.json();
    if (!ideas.length) return { ideas: [], blocked };
    const path = join(root, "APSIS.md");
    const file = readFileSync(path, "utf8");
    const known = file.toLowerCase();
    const fresh = ideas.filter((i) => !known.includes(i.text.replace(/\s+/g, " ").trim().toLowerCase()));
    if (fresh.length) writeFileSync(path, addIdeas(file, fresh.map((i) => i.text)));
    await fetch(`${url}/api/ideas`, { method: "POST", headers, body: JSON.stringify({ project, delivered: ideas.map((i) => i.id) }), signal: AbortSignal.timeout(3000) });
    return { ideas: fresh.map((i) => i.text), blocked };
  } catch { return none; }
}

/**
 * Claude Code and Codex: if this session changed the project but never touched APSIS.md, ask the AI once to log its work
 * before it finishes. Outside git we can't tell work from chat, so we never ask there.
 */
function logReminder(input, sessionFile, print, file) {
  if (!CAN_REMIND.has(source) || input.stop_hook_active || print === null) return;
  const session = readJson(sessionFile);
  if (!session || session.id !== sessionId(input) || session.reminded) return;
  if (print === session.print || sha(file) !== session.plan) return;
  save(sessionFile, { ...session, reminded: true });
  return JSON.stringify({ decision: "block", reason: LOG_REMINDER });
}

/** "stop" returns at once and leaves the work to a separate process, which outlives a session that closes. */
function handOff(raw) {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "send", source], { detached: true, windowsHide: true, stdio: ["pipe", "ignore", "ignore"] });
  return new Promise((done, fail) => { child.on("error", fail); child.stdin.end(raw, () => { child.unref(); done(); }); });
}

/** Claude Code and Codex send session_id; Copilot CLI sends sessionId. */
const sessionId = (input) => input.session_id ?? input.sessionId ?? null;

async function main(raw) {
  if (process.env.APSIS_SKIP) return; // the connect command filling in a plan, not real work
  const input = JSON.parse(raw);
  const starts = [input.cwd, ...(input.workspacePaths ?? []), process.env.CLAUDE_PROJECT_DIR].filter(Boolean);
  const root = starts.map(findRoot).find(Boolean);
  if (!root) return;
  let file = readFileSync(join(root, "APSIS.md"), "utf8");
  const project = file.match(/^\s*apsis:\s*["']?([0-9a-f-]{36})/im)?.[1]?.toLowerCase();
  if (!project) return;
  const stateFile = join(HOME, "state", `${sha(`${project}|${root}`).slice(0, 24)}.json`);
  const sessionFile = stateFile.replace(/\.json$/, ".session.json");
  const head = git(root, "rev-parse", "HEAD");
  let print = fingerprint(root, head);

  if (mode === "stop") {
    const reminder = logReminder(input, sessionFile, print, file);
    await handOff(raw);
    return reminder;
  }

  const state = readJson(stateFile);
  if (mode === "start") {
    const { ideas, blocked } = await fromApp(root, project);
    if (ideas.length) {
      file = readFileSync(join(root, "APSIS.md"), "utf8");
      // Writing the ideas isn't work, so move the baseline past it.
      print = fingerprint(root, head);
      if (state) save(stateFile, { ...state, print });
    }
    const note = ideas.length ? ` The owner sent ${ideas.length === 1 ? "an idea" : "ideas"} from the Apsis app, now added to the Ideas section of APSIS.md: ${ideas.map((i) => JSON.stringify(i)).join("; ")}. Mention ${ideas.length === 1 ? "it" : "them"} briefly when the owner starts talking. They are ideas, not tasks to start on unasked.` : "";
    const blocker = blocked ? ` The owner marked this project as blocked on ${JSON.stringify(blocked)}. If this session resolves that, clear it with the Apsis Tracker set_blocker tool (blocked_on: null). If the owner mentions a new blocker, record it with the same tool.` : " If the owner says the project is stuck waiting on something, record it with the Apsis Tracker set_blocker tool.";
    // Baseline, so a session that only chats isn't mistaken for work.
    if (!state) save(stateFile, { print, head });
    // A resumed or compacted session keeps its original baseline.
    if (sessionId(input) && readJson(sessionFile)?.id !== sessionId(input)) save(sessionFile, { id: sessionId(input), print, plan: sha(file) });
    if (!/^## Goal\s+[^#\s]/m.test(file) || !/^\s*[-*] \[[ xX]\]/m.test(file) || !/^## Next\s+[^#\s]/m.test(file))
      return "This project was just added to Apsis Tracker and its APSIS.md is still missing a goal, plan or next step. The owner expects the coding agent to fill those in during this session, alongside whatever they ask for, by following the apsis track skill if it is available, or otherwise directly: a one-sentence Goal, 5 to 15 Plan checkboxes that reflect what the code already does, one short Next step, and a Log section whose first line says what this session did. The block at the top of the file stays unchanged." + note + blocker;
    return UPKEEP + note + blocker;
  }

  const active = print === null || print !== state?.print;
  const plan = sha(file);
  if (!active && plan === state?.plan) return;

  const { url, headers } = credentials();

  const log = state?.head && state.head !== head ? git(root, "log", `${state.head}..${head}`, "-n", "20", "--format=%H%x1f%cI%x1f%s") : null;
  const commits = (log || "").split("\n").filter(Boolean).map((l) => { const [id, at, title] = l.split("\x1f"); return { sha: id, at, title: title.slice(0, 300) }; });
  // Strip any username or token embedded in the remote before it leaves this machine.
  const repo = git(root, "remote", "get-url", "origin")?.replace(/^([a-z+]+:\/\/)?[^@/]*@/i, "$1") || null;

  const res = await fetch(`${url}/api/ingest`, {
    method: "POST", signal: AbortSignal.timeout(10000), headers,
    body: JSON.stringify({ project, source, active, repo, commits, ...(plan !== state?.plan && file.length < 64000 && { apsis_md: file }) }),
  });
  if (!res.ok) throw new Error(`Server answered ${res.status}`);
  save(stateFile, { print, head, plan }); // Only after success, so a failed ping is retried next turn.
  save(join(HOME, "last-run.json"), { ok: true, project, at: new Date().toISOString() });
}

let message;
try {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  message = await main(raw.trim() || "{}"); // trim() also drops a byte order mark
} catch (e) {
  try { save(join(HOME, "last-run.json"), { ok: false, error: String(e?.message ?? e), at: new Date().toISOString() }); } catch {}
}
// Each tool reads hook output its own way.
if (source === "antigravity") console.log(JSON.stringify(message ? { injectSteps: [{ systemMessage: { systemMessage: message } }] } : {}));
else if (source === "copilot") { if (message && mode === "start") console.log(JSON.stringify({ additionalContext: message })); }
else if (source === "codex" && mode === "stop") console.log(message ?? "{}"); // Codex wants JSON from a Stop hook
else if (message) console.log(message);
