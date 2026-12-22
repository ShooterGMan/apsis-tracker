import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { fillAll, mergeReply } from "../../plugins/connect/fill.mjs";
import { setUpCodex, setUpCopilot } from "../../plugins/connect/setup.mjs";
import { enrich, findProjects, gitHistory, needsPlan, parsePicks, readmeGoal, refreshTracked, track } from "../../plugins/connect/projects.mjs";

const ID = "3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b";
const put = (file: string, text = "") => { mkdirSync(join(file, ".."), { recursive: true }); writeFileSync(file, text); };

it("understands picks", () => {
  expect(parsePicks("1 3-5, 2", 6)).toEqual([0, 1, 2, 3, 4]);
  expect(parsePicks("all", 3)).toEqual([0, 1, 2]);
  expect(parsePicks("  ", 3)).toEqual([]);
  for (const bad of ["0", "4", "2-9", "3-1", "x", "1;2"]) expect(parsePicks(bad, 3)).toBeNull();
});

it("finds used projects and their neighbours, and nothing else", async () => {
  const home = mkdtempSync(join(tmpdir(), "apsis-home-")).replace(/Temp|tmp/g, (m) => m); // temp folders are skipped, so use a real-looking one
  const base = join(__dirname, "../node_modules/.apsis-test", home.slice(-6));
  const h = join(base, "home");
  for (const f of ["code/my-app/package.json", "code/other_site/index.html", "code/notes/readme.txt", "code/node_modules/x/package.json", "code/my-app/sub/package.json", "package.json"]) put(join(h, f), "{}");
  put(join(h, ".claude.json"), JSON.stringify({ projects: { [join(h, "code/my-app")]: {}, [h]: {}, [join(h, "gone")]: {} } }));
  expect((await findProjects(join(h, "code/my-app/sub"), h)).map((p) => p.name).sort()).toEqual(["My App", "Other Site"]);
});

it("notes which coding tools each project was opened in", async () => {
  const base = join(__dirname, "../node_modules/.apsis-test", `tools-${Date.now()}`);
  const h = join(base, "home");
  for (const f of ["code/a/package.json", "code/b/package.json", "code/c/package.json", "code/a/web/package.json"]) put(join(h, f), "{}");
  put(join(h, "code/b/APSIS.md"), `---\napsis: ${ID}\n---\n`);
  put(join(h, ".claude.json"), JSON.stringify({ projects: { [join(h, "code/a/web")]: {} } })); // a folder inside the project counts
  put(join(h, ".codex/config.toml"), `model = "x"\n\n[projects.'${join(h, "code/b").toLowerCase()}']\ntrust_level = "trusted"\n\n[projects."${join(h, "code/a").replaceAll("\\", "\\\\")}"]\ntrust_level = "trusted"\n`);
  const editor = process.platform === "win32" ? join(h, "AppData/Roaming") : process.platform === "darwin" ? join(h, "Library/Application Support") : join(h, ".config");
  put(join(editor, "Antigravity IDE/User/globalStorage/storage.json"), JSON.stringify({ backupWorkspaces: { folders: [{ folderUri: pathToFileURL(join(h, "code/b")).href }, { folderUri: "vscode-remote://x/y" }] } }));
  const found = Object.fromEntries((await findProjects(join(h, "code"), h)).map((p) => [p.name, p.tools]));
  expect(found).toEqual({ A: ["claude-code", "codex"], B: ["antigravity", "codex"], C: [] });

  const sent: [string, object][] = [];
  await refreshTracked(await findProjects(join(h, "code"), h), async (path: string, body: object) => { sent.push([path, body]); return {}; });
  expect(sent).toEqual([
    ["/api/projects", { id: ID, name: "B", last_activity_at: expect.any(String) }],
    ["/api/ingest", { project: ID, source: "connect", active: false, seen_in: [{ tool: "antigravity", at: expect.any(String) }, { tool: "codex", at: expect.any(String) }] }],
  ]);
});

it("adds a starter file once, importing existing tasks", async () => {
  const dir = mkdtempSync(join(tmpdir(), "apsis-"));
  execFileSync("git", ["-C", dir, "init", "-q"]);
  execFileSync("git", ["-C", dir, "remote", "add", "origin", "https://me:secret@github.com/me/app.git"]);
  put(join(dir, "TODO.md"), "# Todo\n- [x] One\n- [ ] Two\n- plain\n");
  const calls: { id?: string; repo_url: string }[] = [], synced: string[] = [];
  const post = async (path: string, body: { id?: string; repo_url: string; apsis_md?: string }) => {
    if (path === "/api/ingest") { synced.push(body.apsis_md!); return {}; }
    calls.push(body); return { id: ID, name: "App" };
  };
  const project = { dir, name: "App", worked: new Date() };
  await track(project, post);
  const file = readFileSync(join(dir, "APSIS.md"), "utf8");
  expect(file).toContain(`apsis: ${ID}`);
  expect(file).toContain("- [x] One\n- [ ] Two\n");
  expect(calls[0].repo_url).toBe("https://github.com/me/app.git");
  await track(project, post);
  expect(calls[1].id).toBe(ID);
  expect(readFileSync(join(dir, "APSIS.md"), "utf8")).toBe(file);
  expect(synced).toEqual([file, file]); // sent straight away, so it shows up before the next session
});

describe("first drafts", () => {
  const repo = () => {
    const dir = mkdtempSync(join(tmpdir(), "apsis-draft-"));
    const g = (...a: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { stdio: "ignore" });
    g("init", "-q");
    const commit = (msg: string, date: string) => { put(join(dir, `${msg.length}-${date}.txt`), msg); g("add", "."); execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", msg], { env: { ...process.env, GIT_COMMITTER_DATE: `${date}T10:00:00`, GIT_AUTHOR_DATE: `${date}T10:00:00` }, stdio: "ignore" }); };
    return { dir, commit };
  };
  const today = new Date().toISOString().slice(0, 10), yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);

  it("takes the goal from the README, skipping headings, badges and boilerplate", () => {
    const { dir } = repo();
    put(join(dir, "README.md"), "# App\n\n[![ci](x)](y)\n\n<p>logo</p>\n\nShort.\n\nA **calm** planner for [group trips](https://x.com) with friends. More text here.\n");
    expect(readmeGoal(dir)).toBe("A calm planner for group trips with friends.");
    put(join(dir, "README.md"), "# app\n\nThis project is a starting point for a Flutter application.\n");
    expect(readmeGoal(dir)).toBe("");
  });

  it("rebuilds a log from git history, one line per day", () => {
    const { dir, commit } = repo();
    commit("First thing", yesterday);
    for (const m of ["Add login", "Fix · typo", "Style page", "Ship it"]) commit(m, today);
    expect(gitHistory(dir)).toEqual([
      `- ${today} · Git · Ship it; Style page; Fix - typo; and 1 more`,
      `- ${yesterday} · Git · First thing`,
    ]);
  });

  it("fills only empty sections, and the log reads back as history", () => {
    const { dir, commit } = repo();
    commit("Add login", today);
    put(join(dir, "README.md"), "A tool that plans group trips with friends.\n");
    put(join(dir, "TODO.md"), "- [x] Login\n- [ ] Invites\n");
    const empty = `---\napsis: ${ID}\nname: X\n---\n## Goal\n\n## Plan\n\n## Next\n\n## Log\n`;
    const draft = enrich(empty, dir);
    expect(draft).toContain("## Goal\nA tool that plans group trips with friends.\n\n## Plan\n- [x] Login\n- [ ] Invites\n");
    expect(draft).toContain(`## Log\n- ${today} · Git · Add login\n`);
    expect(needsPlan(draft)).toBe(true); // no next step yet
    const mine = `---\napsis: ${ID}\nname: X\n---\n## Goal\nMine.\n## Plan\n- [ ] Mine\n## Next\nGo\n`;
    const kept = enrich(mine, dir);
    expect(kept).toContain("## Goal\nMine.\n## Plan\n- [ ] Mine\n## Next\nGo");
    expect(kept).toContain(`## Log\n- ${today} · Git · Add login`);
    expect(needsPlan(kept)).toBe(false);
  });

  it("takes only the plan sections from a read-only tool's reply", () => {
    const before = `---\napsis: ${ID}\nname: X\n---\n## Goal\n\n## Plan\n\n## Next\n\n## Ideas\n- Dark mode\n\n## Log\n- 2026-12-20 · Git · First\n`;
    const reply = "Here you go\n<<<APSIS.md\n---\napsis: changed\nname: Y\n---\n## Goal\nShip it.\n\n## Plan\n- [x] One\n- [ ] Two\n\n## Next\nDo two\n\n## Links\n- Live: https://x.dev\n\n## Log\n- forged\nAPSIS.md>>>";
    const merged = mergeReply(before, reply)!;
    expect(merged).toContain(`apsis: ${ID}\nname: X`);
    expect(merged).toContain("## Goal\nShip it.\n\n## Plan\n- [x] One\n- [ ] Two\n\n## Next\nDo two\n\n## Links\n- Live: https://x.dev");
    expect(merged).toContain("## Ideas\n- Dark mode");
    expect(merged).toContain("## Log\n- 2026-12-20 · Git · First");
    expect(merged).not.toContain("forged");
    expect(needsPlan(merged)).toBe(false);
    expect(mergeReply(before, "no markers here")).toBeNull();
    expect(mergeReply(before, "<<<APSIS.md\n## Goal\nOnly a goal\nAPSIS.md>>>")).toBeNull();
  });

  it("fills with Codex or Antigravity from their reply, and says which tool failed", async () => {
    const dirs = [0, 1].map(() => repo().dir);
    const start = `---\napsis: ${ID}\nname: X\n---\n## Goal\n\n## Plan\n\n## Next\n`;
    for (const d of dirs) put(join(d, "APSIS.md"), start);
    const runner = async (dir: string) => dirs.indexOf(dir) === 0
      ? { code: 0, out: "", err: "", reply: "<<<APSIS.md\n## Goal\nWorks.\n## Plan\n- [ ] a\n## Next\nGo\nAPSIS.md>>>" }
      : { code: 0, out: "", err: "", reply: "I couldn't read the project." };
    const results: Record<number, unknown> = {};
    await fillAll(dirs.map((dir) => ({ dir, name: dir })), async (p: { dir: string }, r: unknown) => { results[dirs.indexOf(p.dir)] = r; }, { runner, tool: "antigravity" });
    expect(results).toEqual({ 0: { ok: true, goal: "Works." }, 1: { ok: false, error: "Antigravity finished without filling in the plan" } });
    expect(readFileSync(join(dirs[1], "APSIS.md"), "utf8")).toBe(start);
  });

  it("fills with Claude, and puts the file back if the top block changes", async () => {
    const dirs = [0, 1, 2].map(() => repo().dir);
    const start = `---\napsis: ${ID}\nname: X\n---\n## Goal\n\n## Plan\n\n## Next\n`;
    for (const d of dirs) put(join(d, "APSIS.md"), start);
    const runner = async (dir: string) => {
      const i = dirs.indexOf(dir);
      if (i === 0) put(join(dir, "APSIS.md"), `${start.replace("## Goal\n", "## Goal\nDone well.\n").replace("## Plan\n", "## Plan\n- [ ] a\n")}Go\n`);
      if (i === 1) put(join(dir, "APSIS.md"), "---\napsis: something-else\n---\n## Goal\nX\n## Plan\n- [ ] a\n## Next\nGo\n");
      return { code: i === 2 ? 1 : 0, out: "", err: i === 2 ? "Not logged in" : "" };
    };
    const results: Record<number, unknown> = {};
    await fillAll(dirs.map((dir) => ({ dir, name: dir })), async (p: { dir: string }, r: unknown) => { results[dirs.indexOf(p.dir)] = r; }, { runner });
    expect(results).toEqual({
      0: { ok: true, goal: "Done well." },
      1: { ok: false, error: "Claude changed the top block of APSIS.md, so the file was put back" },
      2: { ok: false, error: "Not logged in" },
    });
    expect(readFileSync(join(dirs[1], "APSIS.md"), "utf8")).toBe(start);
  });
});

it("sets up Codex and Copilot CLI hooks and MCP, keeping their other settings, and can run again", () => {
  const h = mkdtempSync(join(tmpdir(), "apsis-tools-"));
  const codex = join(h, ".codex"), copilot = join(h, ".copilot"), apsis = join(h, ".apsis");
  expect(setUpCodex("https://a.app", "T1", codex, apsis)).toBeNull(); // not installed
  put(join(codex, "config.toml"), 'model = "x"\n\n[projects.\'c:\\dev\\a\']\ntrust_level = "trusted"\n');
  put(join(codex, "hooks.json"), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "mine" }] }] } }));
  put(join(copilot, "mcp-config.json"), JSON.stringify({ mcpServers: { other: { command: "x" } } }));
  for (const token of ["T1", "T2"]) { expect(setUpCodex("https://a.app", token, codex, apsis)).toBe("Codex"); expect(setUpCopilot("https://a.app", token, copilot, apsis)).toBe("Copilot CLI"); }

  const hooks = JSON.parse(readFileSync(join(codex, "hooks.json"), "utf8")).hooks;
  expect(hooks.Stop.map((g: { hooks: { command: string }[] }) => g.hooks[0].command)).toEqual(["mine", expect.stringMatching(/^node ".+\/\.apsis\/bin\/ping\.mjs" stop codex$/)]);
  expect(hooks.SessionStart).toHaveLength(1);
  const toml = readFileSync(join(codex, "config.toml"), "utf8");
  expect(toml.match(/mcp_servers\.apsis_tracker/g)).toHaveLength(1);
  expect(toml).toContain('trust_level = "trusted"');
  expect(toml).toContain('"Bearer T2"');
  expect(readFileSync(join(codex, "skills/apsis-track/SKILL.md"), "utf8")).toMatch(/^---\nname: apsis-track\n/);
  expect(readFileSync(join(apsis, "bin/ping.mjs"), "utf8")).toContain("Apsis Tracker hook");

  const mcp = JSON.parse(readFileSync(join(copilot, "mcp-config.json"), "utf8")).mcpServers;
  expect(Object.keys(mcp)).toEqual(["other", "apsis-tracker"]);
  expect(mcp["apsis-tracker"]).toMatchObject({ type: "http", url: "https://a.app/api/mcp", headers: { Authorization: "Bearer T2" } });
  expect(JSON.parse(readFileSync(join(copilot, "hooks/apsis.json"), "utf8"))).toMatchObject({ version: 1, hooks: { sessionStart: [{ timeoutSec: 15 }], agentStop: [{ powershell: expect.stringContaining("stop copilot") }] } });

  put(join(codex, "hooks.json"), "{ broken");
  expect(() => setUpCodex("https://a.app", "T3", codex, apsis)).toThrow(/isn't valid JSON/);
  expect(readFileSync(join(codex, "hooks.json"), "utf8")).toBe("{ broken");
});

it("dates a project by its newest work: any branch, uncommitted edits, or a real Claude Code, Codex or Antigravity session", async () => {
  const base = join(__dirname, "../node_modules/.apsis-test", `dates-${Date.now()}`);
  const h = join(base, "home"), dir = join(h, "code", "site");
  const days = (n: number) => new Date(Date.now() - n * 864e5);
  const sh = (...a: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { stdio: "ignore", env: { ...process.env, GIT_COMMITTER_DATE: days(30).toISOString(), GIT_AUTHOR_DATE: days(30).toISOString() } });
  put(join(dir, "index.html"), "x"); sh("init", "-q"); sh("add", "."); sh("commit", "-qm", "one");
  utimesSync(join(dir, "index.html"), days(30), days(30));
  put(join(dir, "APSIS.md"), `---\napsis: ${ID}\n---\n`); // Apsis's own file doesn't count
  put(join(h, ".claude.json"), JSON.stringify({ projects: { [dir]: {} } }));
  const at = async () => (await findProjects(join(h, "code"), h))[0];
  expect(Math.round((Date.now() - (await at()).worked.getTime()) / 864e5)).toBe(30);

  const sessions = join(h, ".claude", "projects", dir.replace(/[^a-zA-Z0-9]/g, "-"));
  put(join(sessions, "a.jsonl"), '{"entrypoint":"claude-vscode"}\n'); utimesSync(join(sessions, "a.jsonl"), days(4), days(4));
  put(join(sessions, "b.jsonl"), '{"entrypoint":"sdk-cli"}\n'); // a scripted run, e.g. filling in the plan
  expect(Math.round((Date.now() - (await at()).worked.getTime()) / 864e5)).toBe(4);
  expect(Math.round((Date.now() - (await at()).seen["claude-code"].getTime()) / 864e5)).toBe(4);

  const codex = join(h, ".codex", "sessions", ...days(2).toISOString().slice(0, 10).split("-"));
  put(join(codex, "rollout-x.jsonl"), JSON.stringify({ type: "session_meta", payload: { cwd: join(dir, "src"), source: "cli" } }) + "\n");
  utimesSync(join(codex, "rollout-x.jsonl"), days(2), days(2));
  expect((await at()).tools).toEqual(["claude-code", "codex"]);
  expect(Math.round((Date.now() - (await at()).worked.getTime()) / 864e5)).toBe(2);

  const ag = join(h, ".gemini", "antigravity");
  mkdirSync(ag, { recursive: true });
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(ag, "conversation_summaries.db"));
  db.exec("CREATE TABLE conversation_summaries (conversation_id text, workspace_uris text, last_user_input_time datetime)");
  const add = db.prepare("INSERT INTO conversation_summaries VALUES (?, ?, ?)");
  add.run("a", JSON.stringify([pathToFileURL(dir).href]), days(1).toISOString().replace("T", " ").replace("Z", "1234+00:00"));
  add.run("b", JSON.stringify([pathToFileURL(join(h, "elsewhere")).href]), new Date().toISOString().replace("T", " "));
  db.close();
  expect((await at()).tools).toEqual(["claude-code", "antigravity", "codex"]);
  expect(Math.round((Date.now() - (await at()).worked.getTime()) / 864e5)).toBe(1);
  expect(Math.round((Date.now() - (await at()).seen.antigravity.getTime()) / 864e5)).toBe(1);

  put(join(dir, "draft.js"), "y"); // uncommitted, just now
  expect(Date.now() - (await at()).worked.getTime()).toBeLessThan(60_000);
});
