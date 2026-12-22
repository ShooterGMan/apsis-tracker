// Fills in APSIS.md for projects the user picked, by running a coding tool without a chat window in each one.
// Claude Code may read the project and edit only APSIS.md. Codex and Antigravity run read-only and reply with the
// new file, which is checked and written here, so none of them can change anything else. Apsis's own hooks ignore these runs.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { needsPlan } from "./projects.mjs";

const TASK = `You're filling in APSIS.md in this folder for Apsis Tracker, an app that tracks the owner's side projects.

1. Read APSIS.md. Keep the block between the --- lines at the top exactly as it is, and keep every existing line of the Log section unchanged.
2. Work out what this project is and how far along it is: read the README and any PLAN.md, TODO.md, ROADMAP.md, CLAUDE.md or AGENTS.md, then look through the code enough to tell what already works and what doesn't.
3. Write the Goal, Plan and Next sections, replacing what's there if it's empty, boilerplate or wrong:
   - Goal: one sentence on what "done" looks like for this project.
   - Plan: 5 to 15 checkboxes ("- [x] ..." for done, "- [ ] ..." for to do), one line each, ticking what already works. Break any item bigger than a session or two into indented sub-step checkboxes under it. Keep existing checkboxes that still make sense.
   - Next: the single most useful next step, in one short sentence that will still make sense weeks from now.
   - Only if the project is clearly deployed (a live address in the README, package.json "homepage" or deployment config), add a Links section with "- Live: <address>".
4. Don't add Log lines. Never put secrets, keys or code in the file.`;

export const FILL_PROMPT = `${TASK.replace("side projects.", "side projects. Don't change any other file, don't run commands, and don't call any tools other than reading files and editing APSIS.md.")}

When you're done, reply with just the goal.`;

/** For tools that run read-only: they reply with the file instead of editing it. */
export const REPLY_PROMPT = `${TASK.replace("side projects.", "side projects. Only read files: don't create or change any file and don't run commands.")}

Reply with the complete new contents of APSIS.md, starting with a line that says exactly <<<APSIS.md and ending with a line that says exactly APSIS.md>>>, and nothing after it.`;

const win = process.platform === "win32";
const env = { ...process.env, APSIS_SKIP: "1" };

/** Runs a command with the prompt on stdin, or as an argument when stdin is null. Scripts on Windows need the shell. */
function exec(cmd, args, dir, timeoutMs, stdin, shell = win) {
  return new Promise((resolve) => {
    const child = shell ? spawn(`${cmd} ${args.map((a) => `"${a}"`).join(" ")}`, { cwd: dir, shell: true, windowsHide: true, env })
      : spawn(cmd, args, { cwd: dir, windowsHide: true, env });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill(); err ||= "Took too long"; }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { err = e.message; });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, out: out.trim(), err: err.trim() }); });
    child.stdin.end(stdin ?? "");
  });
}

const runClaude = (dir, timeoutMs) =>
  exec("claude", ["-p", "--permission-mode", "dontAsk", "--strict-mcp-config", "--allowedTools", "Read", "Glob", "Grep", "Edit(./APSIS.md)", "Write(./APSIS.md)"], dir, timeoutMs, FILL_PROMPT);

/** Codex in its read-only sandbox; its last message is the file. */
async function runCodex(dir, timeoutMs) {
  const tmp = mkdtempSync(join(tmpdir(), "apsis-fill-"));
  const last = join(tmp, "reply.md");
  try {
    const r = await exec("codex", ["exec", "--sandbox", "read-only", "--skip-git-repo-check", "--ephemeral", "-o", last, "-"], dir, timeoutMs, REPLY_PROMPT);
    const reply = existsSync(last) ? readFileSync(last, "utf8") : r.out;
    if (/refresh|log ?in|401|unauthori[sz]ed/i.test(r.err) && !reply.includes("<<<APSIS.md")) return { ...r, err: "Codex isn't signed in. Run codex login, then try again." };
    return { ...r, reply };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** Antigravity in plan mode, which can read the project but asks before changing anything, so it changes nothing. */
async function runAntigravity(dir, timeoutMs) {
  const r = await exec("agy", ["--mode", "plan", "--sandbox", "--disable-slash-commands", "-p", REPLY_PROMPT], dir, timeoutMs, null, false);
  return { ...r, reply: r.out };
}

export const FILLERS = {
  claude: { label: "Claude Code", account: "your Claude plan", check: "claude", run: runClaude },
  codex: { label: "Codex", account: "your ChatGPT plan", check: "codex", run: runCodex },
  antigravity: { label: "Antigravity", account: "your Google account", check: "agy", run: runAntigravity },
};

/** The fill tools whose command-line program is installed here. */
export function availableFillers() {
  return Object.entries(FILLERS).filter(([, f]) => {
    const r = spawnSync(f.check, ["--help"], { shell: win, windowsHide: true, timeout: 20000, stdio: "ignore" });
    return r.status === 0;
  }).map(([id]) => id);
}

const SECTIONS = ["Goal", "Plan", "Next", "Links"];
const sections = (text) => {
  const found = new Map();
  for (const m of text.matchAll(/^## (.+)\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)) found.set(m[1].trim(), m[2]);
  return found;
};

/**
 * Takes Goal, Plan, Next and Links from a tool's reply and puts them into the existing file. Everything else, the top
 * block and Log included, stays as it was, whatever the reply says. Returns null if the reply has no usable file.
 */
export function mergeReply(before, reply) {
  const body = reply?.match(/<<<APSIS\.md\s*\n([\s\S]*?)\n\s*APSIS\.md>>>/)?.[1];
  if (!body) return null;
  const fresh = sections(body);
  if (!SECTIONS.slice(0, 3).every((s) => fresh.get(s)?.trim())) return null;
  const tidy = (s) => `${s.replace(/\s+$/, "")}\n\n`;
  const top = before.match(/^\s*---[\s\S]*?\n---\n?/)?.[0] ?? "";
  const old = sections(before);
  let out = top.endsWith("\n") ? top : `${top}\n`;
  for (const name of SECTIONS) {
    const text = fresh.get(name)?.trim() ? fresh.get(name) : old.get(name);
    if (text !== undefined && (name !== "Links" || text.trim())) out += `## ${name}\n${tidy(text)}`;
  }
  for (const [name, text] of old) if (!SECTIONS.includes(name)) out += `## ${name}\n${tidy(text)}`;
  return `${out.replace(/\n+$/, "")}\n`;
}

/**
 * Fills each project, a few at a time, with the chosen tool. Calls report(project, result) as each finishes, where result
 * is { ok, goal } or { ok: false, error }. A project counts as filled once its APSIS.md has a goal, plan and next step.
 * @param {{ parallel?: number, timeoutMs?: number, tool?: string, runner?: (dir: string, timeoutMs: number) => Promise<{ code: number | null, out: string, err: string, reply?: string }> }} [options]
 */
export async function fillAll(projects, report, { parallel = 3, timeoutMs = 6 * 60_000, tool = "claude", runner = /** @type {any} */ (null) } = {}) {
  const filler = FILLERS[tool];
  const run = runner ?? filler.run;
  const name = filler.label.replace(" Code", "");
  const queue = [...projects];
  const worker = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const file = join(p.dir, "APSIS.md");
      const before = existsSync(file) ? readFileSync(file, "utf8") : "";
      const { code, out, err, reply } = await run(p.dir, timeoutMs);
      if (reply !== undefined) {
        const merged = mergeReply(before, reply);
        if (merged) writeFileSync(file, merged);
      }
      const after = existsSync(file) ? readFileSync(file, "utf8") : "";
      const top = (t) => t.match(/^\s*---[\s\S]*?\n---/)?.[0];
      if (top(after) !== top(before)) {
        writeFileSync(file, before); // the id ties the file to Apsis, so a changed top block is put back
        await report(p, { ok: false, error: `${name} changed the top block of APSIS.md, so the file was put back` });
      }
      else if (!needsPlan(after)) await report(p, { ok: true, goal: after.match(/^## Goal\s+(.+)/m)?.[1]?.trim() ?? out.split("\n").at(-1) });
      else await report(p, { ok: false, error: code === 0 ? `${name} finished without filling in the plan` : (err.split("\n").at(-1) || `${name} stopped (${code})`) });
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, projects.length) }, worker));
}
