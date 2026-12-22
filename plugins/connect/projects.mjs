// Finds folders that look like projects, and creates a first draft of APSIS.md for the ones the user picks:
// the goal from the README, tasks already written down, and a log of past work rebuilt from git history.
import { execFileSync } from "node:child_process";
import { closeSync, copyFileSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MARKERS = [".git", "package.json", "pyproject.toml", "requirements.txt", "index.html", "pubspec.yaml", "Cargo.toml", "go.mod", "CLAUDE.md", "AGENTS.md", "APSIS.md"];
const SKIP = /^(node_modules|\.|_|\$)|(^|[\\/])(AppData|Temp|tmp)([\\/]|$)/i;
const same = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
const readJson = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return {}; } };
const git = (dir, ...args) => {
  try { return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", timeout: 4000, stdio: ["ignore", "pipe", "ignore"], windowsHide: true }).trim(); } catch { return ""; }
};
const isProject = (dir) => { try { return statSync(dir).isDirectory() && MARKERS.some((m) => existsSync(join(dir, m))); } catch { return false; } };

const mtime = (f) => { try { return statSync(f).mtimeMs; } catch { return 0; } };
/** The start of a file, without reading the rest: session logs can be many megabytes. */
function head(file, bytes = 65536) {
  try {
    const fd = openSync(file, "r"), buf = Buffer.alloc(bytes);
    try { return buf.subarray(0, readSync(fd, buf, 0, bytes, 0)).toString("utf8"); } finally { closeSync(fd); }
  } catch { return ""; }
}

/**
 * When the folder itself was last changed: the newest commit on any branch or stash, or the newest uncommitted edit.
 * APSIS.md doesn't count, since Apsis writes it. Outside git, the newest file at the top level.
 */
function lastChanged(dir) {
  if (existsSync(join(dir, ".git"))) {
    const commit = Date.parse(git(dir, "log", "--all", "-1", "--format=%cI")) || 0;
    const edits = git(dir, "ls-files", "-m", "-o", "--exclude-standard", "-z").split("\0").filter((f) => f && f !== "APSIS.md").slice(0, 2000);
    return Math.max(commit, ...edits.map((f) => mtime(join(dir, f))));
  }
  return Math.max(0, ...readdirSync(dir).filter((f) => !SKIP.test(f) && f !== "APSIS.md").map((f) => mtime(join(dir, f))));
}

/** Claude Code names a project's session folder after its path, with every other character turned into "-". */
const claudeFolder = (dir) => resolve(dir).replace(/[^a-zA-Z0-9]/g, "-").toLowerCase();

/**
 * When you last had a Claude Code session in each folder, keyed by claudeFolder. Sessions run by a script, such as
 * the connect command filling in a plan, don't count.
 */
export function claudeSessions(home = homedir()) {
  const root = join(home, ".claude", "projects"), latest = new Map();
  let folders = [];
  try { folders = readdirSync(root); } catch {}
  for (const folder of folders) {
    let files = [];
    try { files = readdirSync(join(root, folder)).filter((f) => f.endsWith(".jsonl")); } catch { continue; }
    const times = files.map((f) => [join(root, folder, f), mtime(join(root, folder, f))]).sort((a, b) => b[1] - a[1]);
    const real = times.find(([f]) => !/"entrypoint":"sdk-/.test(head(f)));
    if (real) latest.set(folder.toLowerCase(), real[1]);
  }
  return latest;
}

/** When you last had a Codex session in each folder, from its session logs of the last 120 days. Scripted runs don't count. */
export function codexSessions(home = homedir()) {
  const root = join((home === homedir() && process.env.CODEX_HOME) || join(home, ".codex"), "sessions"), latest = new Map();
  const since = Date.now() - 120 * 864e5;
  const list = (d) => { try { return readdirSync(d); } catch { return []; } };
  for (const y of list(root)) for (const m of list(join(root, y))) for (const d of list(join(root, y, m))) {
    if (Date.parse(`${y}-${m}-${d}`) < since - 864e5) continue;
    for (const f of list(join(root, y, m, d)).filter((f) => f.endsWith(".jsonl"))) {
      const file = join(root, y, m, d, f), first = head(file, 8192);
      const cwd = first.match(/"cwd":("(?:[^"\\]|\\.)*")/)?.[1];
      if (!cwd || /"source":"exec"/.test(first)) continue;
      const key = same(resolve(JSON.parse(cwd))), at = mtime(file);
      if (at > (latest.get(key) ?? 0)) latest.set(key, at);
    }
  }
  return latest;
}

/**
 * When you last wrote to Antigravity in each folder, from the conversation list it keeps for the app, the IDE and the CLI.
 * Each database is copied first, so a running Antigravity is never disturbed. Needs Node's built-in SQLite (Node 22.5+);
 * without it, Antigravity projects are dated by their files and commits as before.
 */
export async function antigravitySessions(home = homedir()) {
  const latest = new Map();
  let sqlite;
  const warn = process.emitWarning;
  process.emitWarning = (w, ...rest) => (String(w).includes("SQLite") ? undefined : warn.call(process, w, ...rest));
  try { sqlite = await import("node:sqlite"); } catch { return latest; } finally { process.emitWarning = warn; }
  for (const app of ["antigravity", "antigravity-ide", "antigravity-cli"]) {
    const db = join(home, ".gemini", app, "conversation_summaries.db");
    if (!existsSync(db)) continue;
    const tmp = mkdtempSync(join(tmpdir(), "apsis-ag-"));
    try {
      copyFileSync(db, join(tmp, "s.db"));
      if (existsSync(`${db}-wal`)) copyFileSync(`${db}-wal`, join(tmp, "s.db-wal"));
      const conn = new sqlite.DatabaseSync(join(tmp, "s.db"));
      try {
        for (const row of conn.prepare("SELECT workspace_uris AS w, last_user_input_time AS t FROM conversation_summaries").all()) {
          const at = Date.parse(String(row.t).replace(" ", "T").replace(/(\.\d{3})\d+/, "$1"));
          if (!at) continue;
          let uris = [];
          try { uris = JSON.parse(row.w); } catch {}
          for (const u of uris) {
            let dir;
            try { dir = same(resolve(fileURLToPath(u))); } catch { continue; }
            if (at > (latest.get(dir) ?? 0)) latest.set(dir, at);
          }
        }
      } finally { conn.close(); }
    } catch {} finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  return latest;
}

const nameOf = (dir) => basename(dir).replace(/[-_]+/g, " ").trim().replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase()) || basename(dir);

/** Folders Codex has opened: the [projects.'<folder>'] tables in its config.toml. */
export function codexProjects(home = homedir()) {
  let toml = "";
  try { toml = readFileSync(join((home === homedir() && process.env.CODEX_HOME) || join(home, ".codex"), "config.toml"), "utf8"); } catch { return []; }
  return [...toml.matchAll(/^\[projects\.(?:'([^'\n]+)'|"((?:[^"\\\n]|\\.)+)")\]\s*$/gm)]
    .map((m) => m[1] ?? m[2].replace(/\\(.)/g, "$1"));
}

/** Folders opened in an editor built on VS Code, such as Antigravity or Cursor, from its saved window state. */
export function editorFolders(app, home = homedir()) {
  const base = process.platform === "win32" ? join(home, "AppData", "Roaming")
    : process.platform === "darwin" ? join(home, "Library", "Application Support") : join(home, ".config");
  const state = readJson(join(base, app, "User", "globalStorage", "storage.json"));
  const uris = [...Object.keys(state.profileAssociations?.workspaces ?? {}), ...(state.backupWorkspaces?.folders ?? []).map((f) => f.folderUri)];
  return uris.flatMap((u) => { try { return u.startsWith("file:") ? [fileURLToPath(u)] : []; } catch { return []; } });
}

/** Where each coding tool keeps its list of projects it has been used in. */
export function toolProjects(home = homedir()) {
  return {
    "claude-code": Object.keys(readJson(join(home, ".claude.json")).projects ?? {}),
    antigravity: [...Object.keys(readJson(join(home, ".gemini", "projects.json")).projects ?? {}), ...editorFolders("Antigravity", home), ...editorFolders("Antigravity IDE", home)],
    codex: codexProjects(home),
    cursor: editorFolders("Cursor", home),
  };
}

const SEP = process.platform === "win32" ? "\\" : "/";
const inside = (p, dir) => same(p) === same(dir) || same(p).startsWith(same(dir) + SEP);

/**
 * Looks where coding tools have been used, in those folders' neighbours, and around the current folder.
 * Each project lists the tools that have been used in it or in a folder inside it.
 */
export async function findProjects(cwd = process.cwd(), home = homedir()) {
  const claude = claudeSessions(home), codex = codexSessions(home), antigravity = await antigravitySessions(home);
  const listed = toolProjects(home);
  listed.antigravity.push(...antigravity.keys());
  const lists = Object.entries(listed).map(([tool, dirs]) => [tool, dirs.map((p) => resolve(p))]);
  const used = lists.flatMap(([, dirs]) => dirs).filter((p) => same(p) !== same(resolve(home)) && !SKIP.test(p) && isProject(p));
  const parents = new Set([cwd, ...used.map(dirname)].map((p) => resolve(p)));
  parents.delete(resolve(home));
  // The first spelling found wins: Codex keeps folders in lower case on Windows.
  const found = new Map();
  const add = (p) => { if (!found.has(same(p))) found.set(same(p), p); };
  [cwd, ...used].filter(isProject).forEach((p) => add(resolve(p)));
  for (const parent of parents) {
    if (isProject(parent)) continue; // a project's own subfolders aren't separate projects
    let names = [];
    try { names = readdirSync(parent); } catch {}
    for (const n of names) if (!SKIP.test(n) && isProject(join(parent, n))) add(join(parent, n));
  }
  const all = [...found.values()].filter((p) => same(p) !== same(resolve(home)));
  return all
    .filter((p) => !all.some((o) => o !== p && same(p).startsWith(same(o) + SEP)))
    .map((dir) => {
      // A tool's sessions in the project or any folder inside it, using the folders that tool has listed.
      const folders = [dir, ...lists.flatMap(([, dirs]) => dirs).filter((p) => inside(p, dir))];
      const sessions = {
        "claude-code": Math.max(0, ...folders.map((f) => claude.get(claudeFolder(f)) ?? 0)),
        codex: Math.max(0, ...[...codex].filter(([cwd]) => inside(cwd, dir)).map(([, at]) => at)),
        antigravity: Math.max(0, ...[...antigravity].filter(([cwd]) => inside(cwd, dir)).map(([, at]) => at)),
      };
      const tools = [...new Set([...lists.filter(([, dirs]) => dirs.some((p) => inside(p, dir))).map(([tool]) => tool), ...Object.keys(sessions).filter((t) => sessions[t])])];
      const worked = new Date(Math.min(Date.now(), Math.max(lastChanged(dir), ...Object.values(sessions))) || Date.now());
      const seen = Object.fromEntries(tools.map((t) => [t, new Date(Math.min(Date.now(), sessions[t] || worked.getTime()))]));
      return { dir, name: nameOf(dir), worked, tracked: existsSync(join(dir, "APSIS.md")), tools, seen };
    })
    .sort((a, b) => b.worked - a.worked).slice(0, 60);
}

/** "1 3-5", "1,2" or "all" to a list of indexes. Null means it wasn't understood. */
export function parsePicks(answer, count) {
  const text = answer.trim().toLowerCase();
  if (!text) return [];
  if (text === "all") return Array.from({ length: count }, (_, i) => i);
  const picks = new Set();
  for (const part of text.split(/[\s,]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) return null;
    const from = Number(m[1]), to = Number(m[2] ?? m[1]);
    if (from < 1 || to > count || to < from) return null;
    for (let i = from; i <= to; i++) picks.add(i - 1);
  }
  return [...picks].sort((a, b) => a - b);
}

/** Checkboxes the user already keeps, so the dashboard isn't empty on day one. */
function existingTasks(dir) {
  for (const f of ["PLAN.md", "TODO.md", "ROADMAP.md"]) {
    if (!existsSync(join(dir, f))) continue;
    const tasks = readFileSync(join(dir, f), "utf8").split(/\r?\n/).map((l) => l.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.+)/)).filter(Boolean).slice(0, 30);
    if (tasks.length) return tasks.map((m) => `- [${m[1] === " " ? " " : "x"}] ${m[2].trim()}`);
  }
  return [];
}

/** The README's first real sentence: skips headings, badges, images and HTML. */
export function readmeGoal(dir) {
  const name = readdirSync(dir).find((f) => /^readme(\.md|\.markdown|\.txt)?$/i.test(f));
  if (!name) return "";
  const text = readFileSync(join(dir, name), "utf8").replace(/^---[\s\S]*?\n---\s*\n/, "").replace(/<!--[\s\S]*?-->/g, "").replace(/```[\s\S]*?```/g, "");
  for (const block of text.split(/\r?\n\s*\r?\n/)) {
    const line = block.replace(/\r?\n/g, " ").trim();
    if (!line || /^(#|<|!\[|\[!\[|[-*+|>]|\d+\.)/.test(line)) continue;
    const plain = line.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();
    if ((plain.match(/[a-z]/gi) ?? []).length < 20) continue;
    if (/create-next-app|bootstrapped with|this template|getting started|starting point for|a new flutter project|generated by|scaffold/i.test(plain)) return ""; // boilerplate says nothing about the project
    const sentence = plain.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? plain;
    if ((sentence.match(/[a-z]/gi) ?? []).length < 20) continue;
    return sentence.length > 220 ? `${sentence.slice(0, 217).trimEnd()}...` : sentence;
  }
  return "";
}

/** One log line per day of commits, newest first, for the last six months. */
export function gitHistory(dir, days = 20) {
  const out = git(dir, "log", "--no-merges", "--since=6.months", "-n", "400", "--format=%cs%x1f%s");
  const byDay = new Map();
  for (const line of out.split("\n").filter(Boolean)) {
    const [date, title = ""] = line.split("\x1f");
    const t = title.replace(/\s+[·|]\s+/g, " - ").trim();
    if (t) byDay.set(date, [...(byDay.get(date) ?? []), t]);
  }
  return [...byDay].slice(0, days).map(([date, titles]) => {
    const shown = titles.slice(0, 3).join("; ") + (titles.length > 3 ? `; and ${titles.length - 3} more` : "");
    return `- ${date} · Git · ${shown.length > 220 ? `${shown.slice(0, 217).trimEnd()}...` : shown}`;
  });
}

const sectionRe = (name) => new RegExp(`^## ${name}[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m");

/** Fills in only what's empty: a goal from the README, tasks already written down, and the git history as a log. */
export function enrich(file, dir) {
  let text = file.replace(/\r\n/g, "\n");
  const empty = (name) => !(text.match(sectionRe(name))?.[1] ?? "").trim();
  const put = (name, body, before) => {
    if (!text.match(sectionRe(name))) {
      const at = before ? text.search(new RegExp(`^## ${before}`, "m")) : -1;
      const block = `## ${name}\n${body}\n\n`;
      text = at >= 0 ? text.slice(0, at) + block + text.slice(at) : `${text.trimEnd()}\n\n${block}`;
    } else if (empty(name)) text = text.replace(sectionRe(name), (m) => `${m.split("\n")[0]}\n${body}\n\n`);
  };
  const goal = readmeGoal(dir), tasks = existingTasks(dir), history = gitHistory(dir);
  if (goal && empty("Goal")) put("Goal", goal);
  if (tasks.length && empty("Plan")) put("Plan", tasks.join("\n"));
  if (history.length && empty("Log")) put("Log", history.join("\n"));
  return `${text.trimEnd()}\n`;
}

/** True when the goal, plan or next step is still missing, so the coding AI should fill them in. */
export const needsPlan = (file) =>
  !/^## Goal\s+[^#\s]/m.test(file) || !/^\s*[-*] \[[ xX]\]/m.test(file) || !/^## Next\s+[^#\s]/m.test(file);

export async function track(project, post) {
  const file = join(project.dir, "APSIS.md");
  const existing = existsSync(file) ? readFileSync(file, "utf8") : "";
  const id = existing.match(/^\s*apsis:\s*["']?([0-9a-f-]{36})/im)?.[1];
  const repo = git(project.dir, "remote", "get-url", "origin").replace(/^([a-z+]+:\/\/)?[^@/]*@/i, "$1");
  const saved = await post("/api/projects", { id, name: project.name, repo_url: repo || null, last_activity_at: project.worked.toISOString() });
  const before = existing || `---\napsis: ${saved.id}\nname: ${saved.name}\n---\n## Goal\n\n## Plan\n\n## Next\n\n## Log\n`;
  // Only empty sections are filled in, so an existing file keeps everything it has.
  const after = enrich(before, project.dir);
  if (after !== existing.replace(/\r\n/g, "\n")) writeFileSync(file, existing.includes("\r\n") ? after.replace(/\n/g, "\r\n") : after);
  await sync(saved.id, file, post, project);
  return saved.id;
}

/** Sends the file to Apsis now, so the plan and history show up before the next coding session. */
export const sync = (id, file, post, project) =>
  post("/api/ingest", { project: id, source: "connect", active: false, apsis_md: readFileSync(file, "utf8"), seen_in: seenIn(project) }).catch(() => {});

/** The tools a project was found in, with the last session in each where known, else when the folder last changed. */
export const seenIn = (project) => (project?.tools ?? []).map((tool) => ({ tool, at: (project.seen?.[tool] ?? project.worked).toISOString() }));

/**
 * Tells Apsis, for each project already tracked, when it was last worked on and which tools it was found in,
 * without sending anything else. Apsis only ever moves a date forward.
 */
export async function refreshTracked(projects, post) {
  await Promise.all(projects.filter((p) => p.tracked).map(async (p) => {
    const id = readFileSync(join(p.dir, "APSIS.md"), "utf8").match(/^\s*apsis:\s*["']?([0-9a-f-]{36})/im)?.[1];
    if (!id) return;
    await post("/api/projects", { id, name: p.name, last_activity_at: p.worked.toISOString() }).catch(() => {});
    if (p.tools.length) await post("/api/ingest", { project: id, source: "connect", active: false, seen_in: seenIn(p) }).catch(() => {});
  }));
}
