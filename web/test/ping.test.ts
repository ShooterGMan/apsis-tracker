import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const SCRIPT = join(__dirname, "../../plugins/shared/ping.mjs");
const ID = "3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b";
type Ping = { active: boolean; repo: string; commits: { title: string }[]; apsis_md?: string };
const got: Ping[] = [];
const acks: { delivered: string[] }[] = [];
let status = 200, url = "", waiting: { id: string; text: string }[] = [], blocked: string | null = null;
const server = http.createServer((req, res) => {
  let b = "";
  req.on("data", (d) => (b += d)).on("end", () => {
    if (req.url?.startsWith("/api/ideas")) {
      if (req.method === "POST") { acks.push(JSON.parse(b)); waiting = []; }
      return res.end(JSON.stringify({ ideas: waiting, blocked_on: blocked }));
    }
    if (status === 200) got.push(JSON.parse(b));
    res.statusCode = status; res.end("{}");
  });
});
beforeAll(() => new Promise<void>((r) => { server.listen(0, "127.0.0.1", () => { url = `http://127.0.0.1:${(server.address() as { port: number }).port}`; r(); }); }));
afterAll(() => { server.close(); });

function setup(git = true) {
  const dir = mkdtempSync(join(tmpdir(), "apsis-"));
  const root = join(dir, "proj");
  mkdirSync(join(root, "sub"), { recursive: true });
  const sh = (...a: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { stdio: "ignore" });
  if (git) { sh("init", "-q"); sh("remote", "add", "origin", "https://user:secret@github.com/me/app.git"); }
  const track = () => writeFileSync(join(root, "APSIS.md"), `---\napsis: ${ID}\nname: X\n---\n## Plan\n- [ ] a\n`);
  const run = (mode: string, input: object = { cwd: join(root, "sub") }, source = "claude-code", to = url) =>
    new Promise<{ code: number | null; out: string; sent: Ping[] }>((resolve) => {
      const before = got.length;
      const c = spawn("node", [SCRIPT, mode, source], { env: { ...process.env, APSIS_HOME: join(dir, "home"), CLAUDE_PROJECT_DIR: "", CLAUDE_PLUGIN_OPTION_API_TOKEN: "t", CLAUDE_PLUGIN_OPTION_SERVER_URL: to } });
      let out = "";
      c.stdout.on("data", (d) => (out += d));
      c.on("close", (code) => resolve({ code, out, sent: got.slice(before) }));
      c.stdin.end(JSON.stringify(input));
    });
  return { dir, root, sh, track, run };
}

it("sends nothing for an untracked folder", async () => {
  const t = setup();
  expect(await t.run("start")).toEqual({ code: 0, out: "", sent: [] });
  expect(await t.run("send")).toEqual({ code: 0, out: "", sent: [] });
});

it("counts real changes but not chat", async () => {
  const t = setup();
  t.track(); t.sh("add", "."); t.sh("commit", "-qm", "init");
  expect((await t.run("start")).out).toContain("APSIS.md");

  const first = await t.run("send");
  expect(first.sent).toHaveLength(1); // plan sync only
  expect(first.sent[0]).toMatchObject({ active: false, commits: [], repo: "https://github.com/me/app.git" });
  expect(first.sent[0].apsis_md).toContain(ID);
  expect((await t.run("send")).sent).toHaveLength(0);

  writeFileSync(join(t.root, "sub", "a.js"), "1");
  const edit = await t.run("send");
  expect(edit.sent[0].active).toBe(true);
  expect(edit.sent[0].apsis_md).toBeUndefined();
  expect((await t.run("send")).sent).toHaveLength(0);

  t.sh("add", "."); t.sh("commit", "-qm", "Add a");
  expect((await t.run("send")).sent[0]).toMatchObject({ active: true, commits: [{ title: "Add a" }] });
});

it("retries after a failure and never breaks the session", async () => {
  const t = setup(); t.track();
  expect((await t.run("send", undefined, "claude-code", "http://127.0.0.1:1")).code).toBe(0);
  expect(JSON.parse(readFileSync(join(t.dir, "home", "last-run.json"), "utf8")).ok).toBe(false);
  status = 500;
  expect((await t.run("send")).code).toBe(0);
  status = 200;
  expect((await t.run("send")).sent).toHaveLength(1);
});

it("counts every turn without git, and speaks Antigravity's format", async () => {
  const t = setup(false); t.track();
  const input = { workspacePaths: [t.root], cwd: "" };
  expect(JSON.parse((await t.run("start", input, "antigravity")).out).injectSteps).toHaveLength(1);
  for (let i = 0; i < 2; i++) {
    const r = await t.run("send", input, "antigravity");
    expect(r.out.trim()).toBe("{}");
    expect(r.sent[0].active).toBe(true);
  }
});

it("hands the work to a process that outlives the hook", async () => {
  const t = setup(); t.track();
  const before = got.length;
  expect((await t.run("stop")).code).toBe(0);
  await vi.waitFor(() => expect(got.length).toBe(before + 1), 15_000);
  await vi.waitFor(() => expect(JSON.parse(readFileSync(join(t.dir, "home", "last-run.json"), "utf8")).ok).toBe(true), 15_000);
  expect((await t.run("send")).sent).toHaveLength(0);
});

it("asks Claude Code once to log a session that changed code without touching APSIS.md", async () => {
  const t = setup(); t.track(); t.sh("add", "."); t.sh("commit", "-qm", "init");
  const at = (extra: object = {}) => ({ cwd: t.root, session_id: "s1", ...extra });
  await t.run("start", at());
  expect((await t.run("stop", at())).out).toBe(""); // only chatted

  writeFileSync(join(t.root, "sub", "a.js"), "1");
  const first = JSON.parse((await t.run("stop", at())).out);
  expect(first.decision).toBe("block");
  expect(first.reason).toMatch(/Log section: "- \d{4}-\d{2}-\d{2} · Claude Code · /);
  expect((await t.run("stop", at({ stop_hook_active: true }))).out).toBe("");
  expect((await t.run("stop", at())).out).toBe(""); // once per session
  await t.run("start", at({ source: "resume" }));
  expect((await t.run("stop", at())).out).toBe(""); // resuming keeps the session's state

  await t.run("start", at({ session_id: "s2" }));
  writeFileSync(join(t.root, "sub", "b.js"), "2");
  writeFileSync(join(t.root, "APSIS.md"), readFileSync(join(t.root, "APSIS.md"), "utf8") + "## Log\n- 2026-12-21 · Claude Code · Added b\n");
  expect((await t.run("stop", at({ session_id: "s2" }))).out).toBe(""); // already logged

  expect((await t.run("stop", at({ session_id: "s3" }), "antigravity")).out.trim()).toBe("{}");
});

it("speaks Codex's and Copilot CLI's hook formats", async () => {
  const t = setup(); t.track(); t.sh("add", "."); t.sh("commit", "-qm", "init");
  // Codex: plain text at the start, JSON from Stop, and the same once-per-session log reminder as Claude Code.
  const codex = { cwd: t.root, session_id: "c1", hook_event_name: "Stop" };
  expect((await t.run("start", codex, "codex")).out).toContain("APSIS.md");
  expect((await t.run("stop", codex, "codex")).out.trim()).toBe("{}");
  writeFileSync(join(t.root, "sub", "c.js"), "1");
  expect(JSON.parse((await t.run("stop", codex, "codex")).out).reason).toMatch(/ · Codex · /);
  expect((await t.run("stop", { ...codex, stop_hook_active: true }, "codex")).out.trim()).toBe("{}");
  // Copilot CLI: camelCase input, context as JSON at the start, nothing from Stop.
  const copilot = { cwd: t.root, sessionId: "p1", timestamp: Date.now() };
  expect(JSON.parse((await t.run("start", copilot, "copilot")).out).additionalContext).toContain("APSIS.md");
  writeFileSync(join(t.root, "sub", "d.js"), "1");
  expect((await t.run("stop", copilot, "copilot")).out).toBe("");
});

it("writes ideas from the app into APSIS.md when a session starts, once", async () => {
  const t = setup(); t.track();
  const file = join(t.root, "APSIS.md");
  writeFileSync(file, readFileSync(file, "utf8") + "## Log\n- 2026-12-20 · Set up\n");
  waiting = [{ id: "i1", text: "Dark mode" }, { id: "i2", text: "Export  to CSV" }];
  const out = (await t.run("start")).out;
  expect(out).toContain('"Dark mode"; "Export  to CSV"');
  expect(readFileSync(file, "utf8")).toMatch(/- \[ \] a\n## Ideas\n- Dark mode\n- Export to CSV\n\n## Log\n/);
  expect(acks.at(-1)).toEqual({ project: ID, delivered: ["i1", "i2"] });

  waiting = [{ id: "i3", text: "dark MODE" }, { id: "i4", text: "Share links" }];
  expect((await t.run("start")).out).toContain('"Share links"');
  expect(readFileSync(file, "utf8").match(/^- .*$/gm)).toEqual(["- [ ] a", "- Dark mode", "- Export to CSV", "- Share links", "- 2026-12-20 · Set up"]);
  expect(acks.at(-1)!.delivered).toEqual(["i3", "i4"]);
  expect((await t.run("send")).sent[0].active).toBe(false); // delivering ideas isn't work
});

it("tells the AI about a blocker", async () => {
  const t = setup(); t.track();
  blocked = "Stripe approval";
  expect((await t.run("start")).out).toContain('blocked on "Stripe approval". If this session resolves that, clear it');
  blocked = null;
  expect((await t.run("start")).out).toContain("record it with the Apsis Tracker set_blocker tool");
});
