// Fills in APSIS.md for projects the user picked, by running Claude Code without a chat window in each one.
// Claude may read the project but may only edit APSIS.md, and Apsis's own hook ignores these runs.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { needsPlan } from "./projects.mjs";

export const FILL_PROMPT = `You're filling in APSIS.md in this folder for Apsis Tracker, an app that tracks the owner's side projects. Don't change any other file, don't run commands, and don't call any tools other than reading files and editing APSIS.md.

1. Read APSIS.md. Keep the block between the --- lines at the top exactly as it is, and keep every existing line of the Log section unchanged.
2. Work out what this project is and how far along it is: read the README and any PLAN.md, TODO.md, ROADMAP.md, CLAUDE.md or AGENTS.md, then look through the code enough to tell what already works and what doesn't.
3. Write the Goal, Plan and Next sections, replacing what's there if it's empty, boilerplate or wrong:
   - Goal: one sentence on what "done" looks like for this project.
   - Plan: 5 to 15 checkboxes ("- [x] ..." for done, "- [ ] ..." for to do), one line each, ticking what already works. Break any item bigger than a session or two into indented sub-step checkboxes under it. Keep existing checkboxes that still make sense.
   - Next: the single most useful next step, in one short sentence that will still make sense weeks from now.
   - Only if the project is clearly deployed (a live address in the README, package.json "homepage" or deployment config), add a Links section with "- Live: <address>".
4. Don't add Log lines. Never put secrets, keys or code in the file.

When you're done, reply with just the goal.`;

/** On Windows, claude is a script, so it runs through the shell and each argument needs quoting. */
function run(dir, timeoutMs) {
  const args = ["-p", "--permission-mode", "dontAsk", "--strict-mcp-config", "--allowedTools", "Read", "Glob", "Grep", "Edit(./APSIS.md)", "Write(./APSIS.md)"];
  const win = process.platform === "win32";
  return new Promise((resolve) => {
    const child = win
      ? spawn(`claude ${args.map((a) => `"${a}"`).join(" ")}`, { cwd: dir, shell: true, windowsHide: true, env: { ...process.env, APSIS_SKIP: "1" } })
      : spawn("claude", args, { cwd: dir, env: { ...process.env, APSIS_SKIP: "1" } });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill(); err ||= "Took too long"; }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { err = e.message; });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, out: out.trim(), err: err.trim() }); });
    child.stdin.end(FILL_PROMPT);
  });
}

/**
 * Fills each project, a few at a time. Calls report(project, result) as each finishes, where result is
 * { ok, goal } or { ok: false, error }. A project counts as filled once its APSIS.md has a goal, plan and next step.
 */
export async function fillAll(projects, report, { parallel = 3, timeoutMs = 6 * 60_000, runner = run } = {}) {
  const queue = [...projects];
  const worker = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const file = join(p.dir, "APSIS.md");
      const before = existsSync(file) ? readFileSync(file, "utf8") : "";
      const { code, out, err } = await runner(p.dir, timeoutMs);
      const after = existsSync(file) ? readFileSync(file, "utf8") : "";
      const top = (t) => t.match(/^\s*---[\s\S]*?\n---/)?.[0];
      if (top(after) !== top(before)) {
        writeFileSync(file, before); // the id ties the file to Apsis, so a changed top block is put back
        await report(p, { ok: false, error: "Claude changed the top block of APSIS.md, so the file was put back" });
      }
      else if (!needsPlan(after)) await report(p, { ok: true, goal: after.match(/^## Goal\s+(.+)/m)?.[1]?.trim() ?? out.split("\n").at(-1) });
      else await report(p, { ok: false, error: code === 0 ? "Claude finished without filling in the plan" : (err.split("\n").at(-1) || `Claude stopped (${code})`) });
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, projects.length) }, worker));
}
