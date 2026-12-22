import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FieldValue } from "firebase-admin/firestore";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { actionToken } from "@/lib/actions-token";
import { DAY } from "@/lib/nudges";
import type { Project } from "@/lib/types";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

// Needs `npm run emulators` and `npm run start:test`. See README.
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error("Integration tests only run against the local emulators");
const { auth, db } = await import("@/lib/firebase");
const store = await import("@/lib/store");
const APP = process.env.APP_URL!;

type User = { uid: string; token: string; cookie: string };
// Rate limits count per network. A fresh address each run keeps earlier runs' counts out of this one.
const octet = () => Math.floor(Math.random() * 250) + 1;
const RUN_IP = `10.${octet()}.${octet()}.${octet()}`;
const via = (ip: string) => ({ "x-forwarded-for": `${ip}, 35.191.0.1` });
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(APP + path, { method: "POST", headers: { "content-type": "application/json", ...via(RUN_IP), ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });

async function idTokenFor(email: string, verified = true) {
  const { uid } = await auth.createUser({ email, emailVerified: verified });
  const res = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: await auth.createCustomToken(uid), returnSecureToken: true }) });
  return { uid, idToken: (await res.json()).idToken as string };
}
const signIn = (idToken: string, origin = APP) => post("/api/session", { idToken, timezone: "Asia/Kolkata" }, { origin });

/** Signs in and connects a computer the way a person would, through the approve step's own function. */
async function makeUser(): Promise<User> {
  const { uid, idToken } = await idTokenFor(`t-${randomUUID()}@example.com`);
  const cookie = (await signIn(idToken)).headers.get("set-cookie")!.split(";")[0];
  const { approvePairing } = await import("@/lib/tokens");
  const pairing = await (await post("/api/connect", { name: "Test PC" })).json();
  expect(await approvePairing(uid, pairing.code)).toBe(true);
  const { token } = await (await post("/api/connect/poll", { secret: pairing.secret })).json();
  await store.userRef(uid).update({ onboarded_at: new Date().toISOString() });
  return { uid, token, cookie };
}

const ago = (d: number) => new Date(Date.now() - d * DAY).toISOString();
const ping = (token: string, project: string, extra = {}) => post("/api/ingest", { project, source: "claude-code", active: true, ...extra }, { authorization: `Bearer ${token}` });
async function newProject(u: User, patch: Partial<Project> = {}) {
  const p = await store.registerProject(u.uid, { name: `P ${randomUUID()}` });
  if (Object.keys(patch).length) await store.updateProject(u.uid, p.id, patch);
  return p;
}
const read = async (u: User, id: string) => (await store.getProject(u.uid, id))!;
const md = (id: string) => `---\napsis: ${id}\nname: Renamed\n---\n## Goal\nG\n## Plan\n- [x] a\n- [ ] b\n## Next\nN\n`;
async function mcp(token: string, name: string, args: object) {
  const res = await post("/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream" });
  return { status: res.status, result: res.ok ? (await res.json()).result : null };
}

let a: User, b: User;
beforeAll(async () => { [a, b] = await Promise.all([makeUser(), makeUser()]); });
afterAll(async () => { for (const u of [a, b]) if (u) { await auth.deleteUser(u.uid); await db.recursiveDelete(store.userRef(u.uid)); } });

describe("today's pick and sharing", () => {
  it("suggests a project on home, and opens the share page with what was shared, also after signing in", async () => {
    const u = await makeUser();
    const p = await newProject(u, { last_activity_at: ago(5), next_step: "Write the landing page" });
    const home = await (await fetch(APP, { headers: { cookie: u.cookie } })).text();
    expect(home).toContain("Today’s pick");
    expect(home).toContain(`/projects/${p.id}`);
    const share = await (await fetch(`${APP}/share?title=T&text=${encodeURIComponent("Look at this")}&url=${encodeURIComponent("https://x.dev")}`, { headers: { cookie: u.cookie } })).text();
    expect(share).toContain("T — Look at this https://x.dev");
    expect(share).toContain(p.id);
    const out = await fetch(`${APP}/share?text=hello`, { redirect: "manual" });
    expect(decodeURIComponent(out.headers.get("location") ?? "")).toContain("/share?text=hello");
    await db.recursiveDelete(store.userRef(u.uid));
  });
});

describe("sign-in", () => {
  it("accepts a verified Google identity from our own pages only", async () => {
    const { uid, idToken } = await idTokenFor(`t-${randomUUID()}@example.com`);
    expect((await signIn(idToken, "https://evil.example")).status).toBe(403);
    expect((await signIn("nonsense")).status).toBe(401);
    const ok = await signIn(idToken);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toMatch(/__session=.+HttpOnly/i);
    expect(await store.getProfile(uid)).toMatchObject({ timezone: "Asia/Kolkata", onboarded_at: null });
    const cookie = ok.headers.get("set-cookie")!.split(";")[0];
    expect((await fetch(APP, { headers: { cookie }, redirect: "manual" })).headers.get("location")).toMatch(/\/welcome$/);
    expect(await (await fetch(`${APP}/welcome`, { headers: { cookie } })).text()).toContain("When do you usually code?");
    await store.userRef(uid).update({ "reminders.start": 7, onboarded_at: new Date().toISOString() });
    await signIn(idToken); // signing in again must not reset settings
    expect((await store.getProfile(uid)).reminders?.start).toBe(7);
    expect((await fetch(APP, { headers: { cookie }, redirect: "manual" })).status).toBe(200);
    expect((await signIn((await idTokenFor(`t-${randomUUID()}@example.com`, false)).idToken)).status).toBe(401);
  });
  it("sends strangers to sign in", async () => {
    for (const path of ["/", "/settings", "/week", "/welcome", "/share?text=hi", `/projects/${randomUUID()}`, "/connect?code=BBBB-BBBB"]) {
      const res = await fetch(APP + path, { redirect: "manual" });
      expect(res.status, path).toBe(307);
      expect(res.headers.get("location")).toMatch(/^\/login/);
    }
  });
});

describe("connecting a computer", () => {
  it("gives the token once, only after approval", async () => {
    const { approvePairing } = await import("@/lib/tokens");
    const p = await (await post("/api/connect", { name: "Laptop" })).json();
    const poll = async (secret: string) => (await post("/api/connect/poll", { secret })).json();
    expect(await poll(p.secret)).toEqual({ status: "waiting" });
    expect(await poll(p.code)).toEqual({ status: "expired" }); // the visible code is not enough
    const html = await (await fetch(p.url, { headers: { cookie: a.cookie } })).text();
    expect(html).toContain("Laptop");
    expect(await approvePairing(a.uid, "ZZZZ-ZZZZ")).toBe(false);
    expect(await approvePairing(a.uid, p.code)).toBe(true);
    expect(await approvePairing(b.uid, p.code)).toBe(false);
    expect(await poll(p.secret)).toMatchObject({ status: "ready", token: expect.stringMatching(/^apsis_/) });
    expect(await poll(p.secret)).toEqual({ status: "expired" });
  });
  it("expires unused codes", async () => {
    const { approvePairing } = await import("@/lib/tokens");
    const p = await (await post("/api/connect", { name: "Laptop" })).json();
    await db.doc(`connects/${store.sha256(p.secret)}`).update({ expires: new Date(Date.now() - 1) });
    expect(await approvePairing(a.uid, p.code)).toBe(false);
  });
  it("adds picked folders, keeping their last-worked date", async () => {
    const id = randomUUID(), at = ago(40);
    const add = (token: string) => post("/api/projects", { id, name: "Old App", repo_url: "git@github.com:Me/Old.git", last_activity_at: at }, { authorization: `Bearer ${token}` });
    expect(await (await add(a.token)).json()).toEqual({ id, name: "Old App" });
    await add(a.token);
    expect((await store.listProjects(a.uid)).filter((p) => p.name === "Old App")).toMatchObject([{ last_activity_at: at, repo_url: "github.com/me/old" }]);
    // Found again with newer work, e.g. sessions with nothing committed: the date moves forward, never back.
    const again = (when: string) => post("/api/projects", { id, name: "Old App", last_activity_at: when }, { authorization: `Bearer ${a.token}` });
    await again(ago(4));
    expect(Date.parse((await read(a, id)).last_activity_at)).toBeCloseTo(Date.parse(ago(4)), -4);
    await again(ago(30)); await again(new Date(Date.now() + DAY).toISOString());
    expect(Date.parse((await read(a, id)).last_activity_at)).toBeLessThan(Date.now() - 3 * DAY);
    await add(b.token); // the same file on someone else's account is a separate project
    expect((await add("apsis_wrong")).status).toBe(401);
  });
});

describe("access", () => {
  it("keeps users apart", async () => {
    const p = await newProject(a);
    await ping(a.token, p.id, { apsis_md: md(p.id) });
    const page = (u: User) => fetch(`${APP}/projects/${p.id}`, { headers: { cookie: u.cookie } });
    expect(await (await page(a)).text()).toContain("Renamed");
    expect((await page(b)).status).toBe(404);
    expect(await (await fetch(APP, { headers: { cookie: b.cookie } })).text()).not.toContain("Renamed");
    expect((await ping(b.token, p.id)).status).toBe(404);
    expect((await mcp(b.token, "get_project", { id: p.id })).result.isError).toBe(true);
    expect((await mcp(b.token, "set_status", { id: p.id, status: "paused" })).result.isError).toBe(true);
    expect(await read(a, p.id)).toMatchObject({ name: "Renamed", status: "active" });
  });
  it("can't disconnect someone else's computer, and a disconnected one is locked out", async () => {
    const { listComputers, removeComputer } = await import("@/lib/tokens");
    const u = await makeUser(), p = await newProject(u);
    const [{ id }] = await listComputers(u.uid);
    await removeComputer(b.uid, id);
    expect((await ping(u.token, p.id)).status).toBe(200);
    await removeComputer(u.uid, id);
    expect((await ping(u.token, p.id)).status).toBe(401);
    expect((await mcp(u.token, "list_projects", {})).status).toBe(401);
    expect((await post("/api/ingest", {})).status).toBe(401);
  });
  it("closes the database to browsers", async () => {
    const res = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${process.env.GCLOUD_PROJECT}/databases/(default)/documents/users/${a.uid}`);
    expect(res.status).toBe(403);
  });
});

describe("ingest", () => {
  it("syncs the plan, revives a paused project and groups a day's work", async () => {
    const p = await newProject(a, { last_activity_at: ago(30), nudge_stage: 2, status: "paused", snoozed_until: ago(-3) });
    const commits = [{ sha: "a".repeat(40), title: "Add login", at: ago(0.1) }];
    for (let i = 0; i < 3; i++) expect((await ping(a.token, p.id, { apsis_md: md(p.id), commits, repo: "git@github.com:Me/App.git" })).status).toBe(200);
    expect(await read(a, p.id)).toMatchObject({ name: "Renamed", goal: "G", next_step: "N", status: "active", nudge_stage: 0, snoozed_until: null, repo_url: "github.com/me/app", items: [{ text: "a", done: true }, { text: "b", done: false }] });
    expect((await store.listEvents(a.uid, p.id)).map((e) => e.summary)).toEqual(["Worked in Claude Code", "Plan added with 2 steps", "Add login"]);
    expect(Date.now() - Date.parse((await read(a, p.id)).last_activity_at)).toBeLessThan(60_000);
  });
  it("ignores another project's file, older plans and malformed pings, and doesn't count a plan-only sync as work", async () => {
    const p = await newProject(a, { last_activity_at: ago(30) });
    await ping(a.token, p.id, { active: false, apsis_md: md(randomUUID()) });
    expect((await read(a, p.id)).items).toEqual([]);
    await ping(a.token, p.id, { active: false, apsis_md: md(p.id) });
    await store.applyPing(a.uid, p.id, [], { id: p.id, name: "Old", goal: null, next: null, items: [], log: [], ideas: [], links: [] }, ago(1));
    const r = await read(a, p.id);
    expect(r).toMatchObject({ name: "Renamed" });
    expect(Date.parse(r.last_activity_at)).toBeLessThan(Date.now() - 29 * DAY);
    expect((await ping(a.token, "nope")).status).toBe(400);
  });
});

it("turns plan changes and the session log into a timeline, without counting them as work", async () => {
  const p = await newProject(a, { last_activity_at: ago(30) });
  const file = (steps: string, log: string) => `---\napsis: ${p.id}\nname: Steps\n---\n## Plan\n- [x] a\n- [ ] b\n${steps}\n## Log\n${log}\n`;
  await ping(a.token, p.id, { active: false, apsis_md: file("  - [ ] b1\n  - [ ] b2", "- 2026-12-01 · Claude Code · Set up") });
  await ping(a.token, p.id, { active: false, apsis_md: file("  - [x] b1\n  - [ ] b2", "- 2026-12-02 · Antigravity · Built b1\n- 2026-12-01 · Claude Code · Set up") });
  await ping(a.token, p.id, { active: false, apsis_md: file("  - [x] b1\n  - [ ] b2", "- 2026-12-02 · Antigravity · Built b1\n- 2026-12-01 · Claude Code · Set up") });

  const r = await read(a, p.id);
  expect(r.items[1]).toEqual({ text: "b", done: false, steps: [{ text: "b1", done: true }, { text: "b2", done: false }] });
  expect(Date.parse(r.last_activity_at)).toBeLessThan(Date.now() - 29 * DAY);
  const events = await store.listEvents(a.uid, p.id);
  const plans = events.filter((e) => e.source === "plan");
  expect(plans.map((e) => [e.summary, e.progress, e.ticked])).toEqual([
    ["Ticked 1 step", { done: 2, total: 3 }, ["b › b1"]],
    ["Plan added with 3 steps", { done: 1, total: 3 }, ["a"]],
  ]);
  expect(events.filter((e) => e.source === "log").map((e) => [e.tool, e.summary, e.occurred_at.slice(0, 10)]))
    .toEqual([["Antigravity", "Built b1", "2026-12-02"], ["Claude Code", "Set up", "2026-12-01"]]);
});

it("passes ideas from the app to the plugin, and lets go of them once they're in the file", async () => {
  const p = await newProject(a);
  for (const text of ["Dark mode", "CSV export", "Share links"]) expect(await store.addIdea(a.uid, p.id, text)).toBe(true);
  const auth = { authorization: `Bearer ${a.token}` };
  const list = await (await fetch(`${APP}/api/ideas?project=${p.id}`, { headers: auth })).json();
  expect(list.ideas.map((x: { text: string }) => x.text)).toEqual(["Dark mode", "CSV export", "Share links"]);
  expect((await fetch(`${APP}/api/ideas?project=${p.id}`, { headers: { authorization: `Bearer ${b.token}` } })).status).toBe(404);

  expect((await post("/api/ideas", { project: p.id, delivered: [list.ideas[0].id] }, auth)).status).toBe(200);
  expect((await read(a, p.id)).inbox!.map((x) => x.text)).toEqual(["CSV export", "Share links"]);
  await ping(a.token, p.id, { active: false, apsis_md: `---\napsis: ${p.id}\nname: I\n---\n## Ideas\n- Dark mode\n- csv export\n` });
  const r = await read(a, p.id);
  expect(r.ideas).toEqual(["Dark mode", "csv export"]);
  expect(r.inbox!.map((x) => x.text)).toEqual(["Share links"]);
});

it("estimates time from reports of real work", async () => {
  const p = await newProject(a);
  const t0 = new Date("2026-12-20T04:00:00Z"); // 09:30 in Kolkata
  const at = (min: number) => new Date(t0.getTime() + min * 60_000);
  for (const m of [0, 10, 25, 24, 120, 125]) await store.addTime(a.uid, p.id, at(m), "Asia/Kolkata");
  // 0 alone: 5, +10, +15, late report ignored, 95-minute gap: alone 5, +5
  expect((await store.listTime(a.uid, p.id, 3650)).map((d) => [d.date, d.minutes])).toEqual([["2026-12-20", 40]]);
  await store.addTime(a.uid, p.id, new Date("2026-12-20T19:00:00Z"), "Asia/Kolkata"); // 00:30 the next local day
  expect((await store.listTime(a.uid, p.id, 3650)).map((d) => d.date)).toEqual(["2026-12-20", "2026-12-21"]);
  await ping(a.token, p.id);
  expect((await store.listTime(a.uid, p.id)).length).toBeGreaterThan(0);
});

it("brings a let-go project back when work happens on it", async () => {
  const p = await newProject(a, { status: "let_go", let_go_note: "Lost interest", let_go_at: ago(5), last_activity_at: ago(90) });
  await ping(a.token, p.id, { active: false });
  expect((await read(a, p.id)).status).toBe("let_go"); // a plan-only sync isn't work
  await ping(a.token, p.id);
  expect(await read(a, p.id)).toMatchObject({ status: "active", let_go_note: null, let_go_at: null });
});

it("shares a progress page only while it's on, and only the safe parts", async () => {
  const p = await newProject(a, { goal: "Public goal", next_step: "Secret next step", blocked_on: "Secret blocker", repo_url: "github.com/me/secret-repo", ideas: ["Secret idea"],
    items: [{ text: "Visible step", done: true }] });
  await store.applyPing(a.uid, p.id, [{ source: "commit", summary: "Secret commit", occurred_at: ago(0.1), key: "commit:" + "d".repeat(40) },
    { source: "log", summary: "Visible session note", occurred_at: ago(0.1), key: "log:x" }]);
  const page = (id: string) => fetch(`${APP}/p/${id}`);
  const first = (await store.setShare(a.uid, p.id, true))!;
  expect(first).toMatch(/^[\w-]{22}$/);
  const html = await (await page(first)).text();
  expect(html).toContain("Public goal");
  expect(html).toContain("Visible step");
  expect(html).toContain("Visible session note");
  expect(html).toMatch(/<meta name="robots" content="noindex, nofollow"/);
  for (const secret of ["Secret next step", "Secret blocker", "secret-repo", "Secret idea", "Secret commit"]) expect(html).not.toContain(secret);

  const second = (await store.setShare(a.uid, p.id, true))!;
  expect((await page(first)).status).toBe(404);
  expect((await page(second)).status).toBe(200);
  await store.setShare(a.uid, p.id, false);
  expect((await page(second)).status).toBe(404);
  expect((await page("not-a-real-share-id-xx")).status).toBe(404);
  expect(await store.setShare(b.uid, p.id, true)).toBeNull(); // not theirs
});

it("shows a draft's git history without counting it as work", async () => {
  const p = await newProject(a, { last_activity_at: ago(40) });
  const draft = `---\napsis: ${p.id}\nname: D\n---\n## Goal\nG\n## Plan\n\n## Next\n\n## Log\n- 2026-11-02 · Git · Add login; Fix typo\n- 2026-10-30 · Git · First commit\n`;
  expect((await ping(a.token, p.id, { source: "connect", active: true, apsis_md: draft })).status).toBe(200);
  const r = await read(a, p.id);
  expect(Date.parse(r.last_activity_at)).toBeLessThan(Date.now() - 39 * DAY);
  expect(await store.listTime(a.uid, p.id, 3650)).toEqual([]);
  expect((await store.listEvents(a.uid, p.id)).filter((e) => e.source === "log").map((e) => [e.tool, e.summary]))
    .toEqual([["Git", "Add login; Fix typo"], ["Git", "First commit"]]);
});

it("records which coding tools worked on a project, from pings, log lines, connect and GitHub", async () => {
  const p = await newProject(a, { last_activity_at: ago(40) });
  expect((await ping(a.token, p.id, { source: "connect", active: false, seen_in: [{ tool: "antigravity", at: ago(30) }] })).status).toBe(200);
  expect(Date.parse((await read(a, p.id)).last_activity_at)).toBeLessThan(Date.now() - 39 * DAY); // being found isn't work
  expect((await ping(a.token, p.id, { source: "connect", seen_in: [{ tool: "made-up", at: ago(1) }] })).status).toBe(400);
  expect((await ping(a.token, p.id, { source: "codex" })).status).toBe(200);
  await ping(a.token, p.id, { source: "copilot", active: false, apsis_md: `---\napsis: ${p.id}\nname: T\n---\n## Log\n- 2026-12-01 · Cursor · Tidied\n- 2026-11-01 · Git · Start\n` });
  const r = await read(a, p.id);
  expect(Object.keys(r.tools!).sort()).toEqual(["antigravity", "codex", "cursor"]); // copilot sent no work, Git isn't a tool
  expect((await store.listEvents(a.uid, p.id)).find((e) => e.source === "codex")?.summary).toBe("Worked in Codex");
  // Older projects get theirs from their history the first time the list loads.
  await db.doc(`users/${a.uid}/projects/${p.id}`).update({ tools: FieldValue.delete() });
  expect(Object.keys((await store.listProjects(a.uid)).find((x) => x.id === p.id)!.tools!).sort()).toEqual(["codex", "cursor"]);
});

it("registers devices for notifications, from real push services only", async () => {
  const call = (method: string, endpoint: string, cookie = a.cookie) => fetch(`${APP}/api/push`, { method, headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ endpoint, keys: { p256dh: "k", auth: "a" } }) });
  const good = "https://fcm.googleapis.com/fcm/send/x";
  expect((await call("POST", good, "")).status).toBe(401);
  expect((await call("POST", "https://169.254.169.254/")).status).toBe(400);
  await call("POST", good); await call("POST", good);
  expect(await store.getProfile(a.uid)).toMatchObject({ has_push: true, push: [{ endpoint: good }] });
  await call("DELETE", good);
  expect(await store.getProfile(a.uid)).toMatchObject({ has_push: false, push: [] });
});

it("registers, lists and reads projects over MCP", async () => {
  const u = await makeUser(), args = { name: "Orbiter", repo_url: "https://github.com/me/orbiter.git" };
  const reply = async (name: string, a: object) => (await mcp(u.token, name, a)).result.content[0].text as string;
  const id = (await reply("register_project", args)).match(/apsis: (\S+)/)![1];
  expect(await reply("register_project", args)).toContain(id);
  expect(await reply("register_project", { ...args, repo_url: "https://github.com/other/orbiter" })).not.toContain(id);
  expect(JSON.parse(await reply("list_projects", {}))).toHaveLength(2);
  expect(JSON.parse(await reply("get_project", { id })).name).toBe("Orbiter");
  expect(await reply("set_blocker", { id, blocked_on: "Stripe approval" })).toBe("Marked as blocked on Stripe approval.");
  expect(JSON.parse(await reply("list_projects", {})).find((p: { id: string }) => p.id === id).blocked_on).toBe("Stripe approval");
  const start = await (await fetch(`${APP}/api/ideas?project=${id}`, { headers: { authorization: `Bearer ${u.token}` } })).json();
  expect(start).toEqual({ ideas: [], blocked_on: "Stripe approval" });
  await reply("set_blocker", { id, blocked_on: null });
  expect(await read(u, id)).toMatchObject({ blocked_on: null, blocked_since: null });
  await reply("set_status", { id, status: "shipped" });
  expect((await read(u, id)).status).toBe("shipped");
});

it("records GitHub pushes once, only for people with access to the repo", async () => {
  const full = `acme/${randomUUID()}`, row = { repo_url: `github.com/${full}`, last_activity_at: ago(20), plan_synced_at: ago(1) };
  const [mine, theirs] = [await newProject(a, row), await newProject(b, row)];
  const installation_id = Math.floor(Math.random() * 1e9);
  await store.saveInstallation({ installation_id, uid: a.uid, account_login: "acme", is_owner: false, repos: [full] });
  await store.saveInstallation({ installation_id, uid: b.uid, account_login: "acme", is_owner: false, repos: ["acme/else"] });
  const body = JSON.stringify({ ref: "refs/heads/feature", after: "c".repeat(40), deleted: false, installation: { id: installation_id }, repository: { full_name: full, default_branch: "main" },
    commits: [{ id: "c".repeat(40), message: "Fix it\n\nCo-authored-by: Claude Opus 5.5 <noreply@anthropic.com>", timestamp: ago(0.5), added: [], modified: [] }], head_commit: { timestamp: ago(0.5) } });
  const hook = (s?: string) => post("/api/github", body, { "x-github-event": "push", "x-hub-signature-256": s ?? `sha256=${createHmac("sha256", process.env.GITHUB_WEBHOOK_SECRET!).update(body).digest("hex")}` });
  expect((await hook("sha256=bad")).status).toBe(401);
  expect(await (await hook()).json()).toEqual({ ok: true, matched: 1 });
  expect((await hook()).status).toBe(200);
  expect(await store.listEvents(a.uid, mine.id)).toMatchObject([{ summary: "Fix it" }]);
  expect(await store.listEvents(b.uid, theirs.id)).toEqual([]);
  expect(Object.keys((await read(a, mine.id)).tools!)).toEqual(["claude-code"]);

  const run = (conclusion: string, updated_at: string, head_branch = "main") => {
    const b = JSON.stringify({ action: "completed", installation: { id: installation_id }, repository: { full_name: full, default_branch: "main" },
      workflow_run: { name: "CI", head_branch, conclusion, html_url: `https://github.com/${full}/actions/runs/1`, updated_at } });
    return post("/api/github", b, { "x-github-event": "workflow_run", "x-hub-signature-256": `sha256=${createHmac("sha256", process.env.GITHUB_WEBHOOK_SECRET!).update(b).digest("hex")}` });
  };
  expect(await (await run("failure", ago(0.2))).json()).toEqual({ ok: true, matched: 1 });
  expect(await (await run("success", ago(0.3))).json()).toEqual({ ok: true, matched: 0 }); // older run arrives late
  expect(await (await run("success", ago(0.1), "feature")).json()).toEqual({ ok: true, matched: 0 });
  expect((await read(a, mine.id)).build).toMatchObject({ ok: false, conclusion: "failure", name: "CI" });
  expect((await read(b, theirs.id)).build).toBeUndefined();
});

it("reads the live address from the file and forgets an old check when it changes", async () => {
  const p = await newProject(a);
  const file = (url: string) => `---\napsis: ${p.id}\nname: L\n---\n## Links\n- Docs: https://docs.example.com\n- Live: ${url}\n`;
  await ping(a.token, p.id, { active: false, apsis_md: file("https://one.example.com") });
  expect(await read(a, p.id)).toMatchObject({ live_url: "https://one.example.com", links: [{ label: "Docs", url: "https://docs.example.com" }, { label: "Live", url: "https://one.example.com" }] });
  await store.updateProject(a.uid, p.id, { live_check: { ok: true, status: 200, error: null, at: ago(0) } });
  await ping(a.token, p.id, { active: false, apsis_md: file("https://two.example.com") });
  expect(await read(a, p.id)).toMatchObject({ live_url: "https://two.example.com", live_check: null });
});

it("sends one reminder at a time, keeps to the pace, retries after an outage, sends the weekly summary, and honours its buttons", async () => {
  // A stand-in for the browser push service.
  const dir = mkdtempSync(join(tmpdir(), "apsis-cert-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=localhost", "-keyout", "k.pem", "-out", "c.pem"], { cwd: dir, stdio: "ignore", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
  let pushes = 0, down = true;
  const service = https.createServer({ key: readFileSync(join(dir, "k.pem")), cert: readFileSync(join(dir, "c.pem")) }, (req, res) => { req.resume(); if (!down) pushes++; res.statusCode = down ? 500 : 201; res.end(); });
  await new Promise<void>((r) => { service.listen(0, "127.0.0.1", r); });
  const cron = (secret = process.env.CRON_SECRET!) => post("/api/cron/nudges", {}, { authorization: `Bearer ${secret}` });

  const u = await makeUser();
  const keys = (await import("node:crypto")).createECDH("prime256v1");
  const reminders = { start: 0, end: 0, days: [0, 1, 2, 3, 4, 5, 6], pace: "persistent", weekly_day: null, after_days: 7 };
  await store.userRef(u.uid).update({ reminders, has_push: true, push: [{ endpoint: `https://127.0.0.1:${(service.address() as { port: number }).port}/x`, p256dh: keys.generateKeys("base64url"), auth: Buffer.alloc(16, 1).toString("base64url") }] });
  const quiet = await newProject(u, { last_activity_at: ago(12.5) }), older = await newProject(u, { last_activity_at: ago(40) });
  await newProject(u);

  expect((await cron("wrong")).status).toBe(401);
  await cron();
  const stages = async () => (await Promise.all([quiet, older].map((p) => read(u, p.id)))).map((p) => p.nudge_stage);
  expect(await stages()).toEqual([0, 0]);
  expect((await store.getProfile(u.uid)).last_sent_at).toBeNull(); // the claim was undone, so the next run tries again
  down = false;
  await Promise.all([cron(), cron()]);
  await cron();
  expect(pushes).toBe(1); // one project per message, and the pace allows one every three hours
  expect((await stages()).sort()).toEqual([0, 1]);

  const { localTime } = await import("@/lib/nudges");
  await store.userRef(u.uid).update({ "reminders.weekly_day": localTime("Asia/Kolkata", new Date()).weekday });
  await cron();
  await cron();
  expect(pushes).toBe(2);
  expect((await store.getProfile(u.uid)).last_weekly_on).toBe(localTime("Asia/Kolkata", new Date()).date);

  expect((await post("/api/act", { token: actionToken(u.uid, quiet.id, "pause") })).status).toBe(200);
  expect((await read(u, quiet.id)).status).toBe("paused");
  expect((await post("/api/act", { token: "u.x.pause.9.y" })).status).toBe(400);
  service.close();
  await db.recursiveDelete(store.userRef(u.uid));
});

describe("pictures", () => {
  const sharp = (async () => (await import("sharp")).default)();
  // A real photo-like PNG carrying camera details that must not survive.
  const photo = async () => (await sharp)({ create: { width: 2400, height: 1600, channels: 3, background: "#3a6" } })
    .png().withExif({ IFD0: { Make: "SecretCam", Copyright: "Home address" } }).toBuffer();
  const upload = (u: User, project: string, file: Blob, note = "") => {
    const form = new FormData();
    form.set("project", project); form.set("note", note); form.set("image", file, "pic");
    return fetch(`${APP}/api/images`, { method: "POST", body: form, headers: { cookie: u.cookie, origin: APP }, redirect: "manual" });
  };

  it("shrinks uploads, strips their metadata, refuses non-images and shows them only to their owner", async () => {
    const p = await newProject(a);
    const res = await upload(a, p.id, new Blob([new Uint8Array(await photo())], { type: "image/png" }), "Hero layout");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toMatch(new RegExp(`/projects/${p.id}\\?image=added#image-`));
    const [img] = (await read(a, p.id)).images!;
    expect(img).toMatchObject({ text: "Hero layout", width: 1280 });
    expect((await read(a, p.id)).inbox?.at(-1)?.text).toContain(`/projects/${p.id}#image-${img.id}`);

    const url = `${APP}/api/images/${p.id}/${img.id}`;
    const mine = await fetch(url, { headers: { cookie: a.cookie } });
    expect(mine.status).toBe(200);
    expect(mine.headers.get("content-type")).toBe("image/webp");
    expect(mine.headers.get("cache-control")).toMatch(/private/);
    const bytes = Buffer.from(await mine.arrayBuffer());
    const meta = await (await sharp)(bytes).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 1280 });
    expect(meta.exif).toBeUndefined();
    expect(bytes.includes("SecretCam")).toBe(false);
    expect((await fetch(url, { headers: { cookie: b.cookie } })).status).toBe(404);
    expect((await fetch(url)).status).toBe(401);
    expect(await (await fetch(`${APP}/projects/${p.id}`, { headers: { cookie: a.cookie } })).text()).toContain(`/api/images/${p.id}/${img.id}`);

    // Someone else can't put pictures in this project, and forged files are refused.
    expect((await upload(b, p.id, new Blob([new Uint8Array(await photo())]))).headers.get("location")).toContain("image=bad");
    const svg = new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="9" height="9"/></svg>'], { type: "image/svg+xml" });
    expect((await upload(a, p.id, svg)).headers.get("location")).toContain("image=bad");
    expect((await upload(a, p.id, new Blob(["not an image"], { type: "image/png" }))).headers.get("location")).toContain("image=bad");
    const form = new FormData(); form.set("project", p.id); form.set("image", new Blob([new Uint8Array(await photo())]), "x");
    expect((await fetch(`${APP}/api/images`, { method: "POST", body: form, headers: { cookie: a.cookie, origin: "https://evil.example" }, redirect: "manual" })).status).toBe(403);
    expect((await read(a, p.id)).images).toHaveLength(1);

    const { removeImage } = await import("@/lib/images");
    await removeImage(a.uid, p.id, img.id);
    expect((await read(a, p.id)).images).toEqual([]);
    expect((await fetch(url, { headers: { cookie: a.cookie } })).status).toBe(404);
  });

  it("takes a picture from the share sheet and files it under the project picked", async () => {
    const p = await newProject(a);
    const form = new FormData();
    form.set("text", "Nice onboarding"); form.set("image", new Blob([new Uint8Array(await photo())], { type: "image/png" }), "shot.png");
    const res = await fetch(`${APP}/api/share`, { method: "POST", body: form, headers: { cookie: a.cookie }, redirect: "manual" });
    expect(res.status).toBe(303);
    const next = res.headers.get("location")!;
    expect(next).toMatch(/^\/share\?text=Nice\+onboarding&image=1$/);
    expect(await (await fetch(APP + next, { headers: { cookie: a.cookie } })).text()).toContain("/api/images/shared");
    expect((await fetch(`${APP}/api/images/shared`, { headers: { cookie: a.cookie } })).status).toBe(200);
    expect((await fetch(`${APP}/api/images/shared`, { headers: { cookie: b.cookie } })).status).toBe(404);
    const { claimShared } = await import("@/lib/images");
    expect(await claimShared(b.uid, p.id, "stolen")).toMatchObject({ ok: false });
    expect(await claimShared(a.uid, p.id, "Nice onboarding")).toMatchObject({ ok: true });
    expect((await read(a, p.id)).images?.[0].text).toBe("Nice onboarding");
    expect((await fetch(`${APP}/api/images/shared`, { headers: { cookie: a.cookie } })).status).toBe(404);
    // Signed out, what was shared survives the trip through sign-in, without the picture.
    const out = await fetch(`${APP}/api/share`, { method: "POST", body: form, redirect: "manual" });
    expect(decodeURIComponent(out.headers.get("location")!)).toContain("/login?next=/share?text=Nice+onboarding");
  });
});

describe("your data", () => {
  it("exports everything except push keys, only to its owner", async () => {
    await newProject(a, { next_step: "Export me" });
    await store.userRef(a.uid).update({ push: [{ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "secret-p256", auth: "secret-auth" } }] });
    const res = await fetch(`${APP}/api/export`, { headers: { cookie: a.cookie } });
    expect(res.headers.get("content-disposition")).toMatch(/attachment/);
    const text = await res.text();
    expect(text).toContain("Export me");
    expect(text).not.toContain("secret-p256");
    expect(JSON.parse(text).profile.devices_with_notifications).toBe(1);
    expect((await fetch(`${APP}/api/export`)).status).toBe(401);
    await store.userRef(a.uid).update({ push: [] });
  });

  it("deletes an account completely, locking out its cookie and computers at once", async () => {
    const u = await makeUser();
    const p = await newProject(u);
    await store.addIdea(u.uid, p.id, "gone soon");
    const { saveImageIdea, readImage } = await import("@/lib/images");
    const saved = await saveImageIdea(u.uid, p.id, "", await (await (await import("sharp")).default({ create: { width: 10, height: 10, channels: 3, background: "#000" } }).png().toBuffer()));
    expect(saved.ok).toBe(true);
    const { deleteAccount } = await import("@/lib/account");
    await deleteAccount(u.uid);
    expect((await store.userRef(u.uid).get()).exists).toBe(false);
    expect(await readImage(u.uid, p.id, saved.ok ? saved.id : "")).toBeNull();
    expect((await db.collection("tokens").where("uid", "==", u.uid).get()).size).toBe(0);
    expect((await fetch(APP, { headers: { cookie: u.cookie }, redirect: "manual" })).headers.get("location")).toMatch(/^\/login/);
    expect((await ping(u.token, p.id)).status).toBe(401);
    await expect(auth.getUser(u.uid)).rejects.toThrow();
  });
});

describe("protection", () => {
  it("sends security headers and limits how fast one network can start pairing", async () => {
    const res = await fetch(`${APP}/login`);
    expect(res.headers.get("content-security-policy")).toMatch(/frame-ancestors 'none'/);
    expect(res.headers.get("strict-transport-security")).toMatch(/max-age=\d+/);
    expect(res.headers.get("x-powered-by")).toBeNull();
    expect(await res.text()).toContain("/privacy");
    expect((await fetch(`${APP}/privacy`)).status).toBe(200);
    const ip = `10.${octet()}.${octet()}.${octet()}`;
    const codes = [];
    for (let i = 0; i < 21; i++) codes.push((await post("/api/connect", { name: "PC" }, via(ip))).status);
    expect(codes.slice(0, 20).every((c) => c === 200)).toBe(true);
    expect(codes[20]).toBe(429);
    expect((await post("/api/connect", { name: "PC" })).status).toBe(200); // other networks are unaffected
  });
});

describe("home screen widget", () => {
  it("reads only the summary, with its own token, until removed", async () => {
    const u = await makeUser();
    const p = await newProject(u, { last_activity_at: ago(5), next_step: "Secret next step" });
    const { createWidgetToken, listWidgets, removeWidget } = await import("@/lib/widgets");
    const token = await createWidgetToken(u.uid);
    const get = (t: string) => fetch(`${APP}/api/widget`, { headers: { authorization: `Bearer ${t}` } });
    const res = await get(token);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pick).toMatchObject({ id: p.id, name: p.name, url: `${APP}/projects/${p.id}` });
    expect(body.drifting).toBe(0);
    expect(JSON.stringify(body)).not.toContain("Secret next step");
    expect((await get(u.token)).status).toBe(401); // a computer's token isn't a widget's
    expect((await ping(token, p.id)).status).toBe(401); // and a widget's can't report work
    expect((await get("apsisw_nonsense")).status).toBe(401);
    const [w] = await listWidgets(u.uid);
    await removeWidget(b.uid, w.id); // someone else can't remove it
    expect((await get(token)).status).toBe(200);
    await removeWidget(u.uid, w.id);
    expect((await get(token)).status).toBe(401);
    const { deleteAccount } = await import("@/lib/account");
    await createWidgetToken(u.uid);
    await deleteAccount(u.uid);
    expect((await db.collection("widgets").where("uid", "==", u.uid).get()).size).toBe(0);
  });
});

describe("moving a computer between accounts", () => {
  it("lets only the account the command came from approve, and tells the command whose computer it is", async () => {
    const { accountHint, approvePairing } = await import("@/lib/tokens");
    expect(accountHint(a.uid)).toMatch(/^[0-9a-f]{16}$/);
    expect(accountHint(a.uid)).not.toBe(accountHint(b.uid));
    const settings = await (await fetch(`${APP}/settings`, { headers: { cookie: b.cookie } })).text();
    expect(settings).toContain(accountHint(b.uid)); // the command copied from b's Settings names b

    const p = await (await post("/api/connect", { name: "Shared PC", account: accountHint(b.uid) })).json();
    const page = await (await fetch(p.url, { headers: { cookie: a.cookie } })).text();
    expect(page).toContain("Wrong account");
    expect(page).not.toContain(">Approve<");
    expect(await approvePairing(a.uid, p.code)).toBe(false);
    expect(await (await fetch(p.url, { headers: { cookie: b.cookie } })).text()).toContain("Approve");
    expect(await approvePairing(b.uid, p.code)).toBe(true);
    const { token } = await (await post("/api/connect/poll", { secret: p.secret })).json();

    const who = await (await fetch(`${APP}/api/token`, { headers: { authorization: `Bearer ${token}` } })).json();
    expect(who).toMatchObject({ ok: true, account: accountHint(b.uid), email: expect.stringMatching(/^t…@example\.com$/) });
    expect((await fetch(`${APP}/api/token`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } })).status).toBe(204);
    expect((await fetch(`${APP}/api/token`, { headers: { authorization: `Bearer ${token}` } })).status).toBe(401);
    expect((await fetch(`${APP}/api/token`, { method: "DELETE" })).status).toBe(401);
  });
});
