import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { actionToken, readActionToken } from "@/lib/actions-token";
import { apsisTemplate, liveLink, parseApsisMd } from "@/lib/apsis-md";
import { checkableUrl, checkSite, isPublicAddress } from "@/lib/site-check";
import { validSignature } from "@/lib/github";
import { isPushEndpoint } from "@/lib/notify";
import { chooseReminder, DAY, DEFAULT_PREFS, dueReminder, localTime, MAX_REMINDERS, paceAllows, prefsOf, reminderText, sessionAt, type NudgeProject, type ReminderPrefs } from "@/lib/nudges";
import { weekMessage, weekSummary } from "@/lib/week";
import { candidates, todaysPick } from "@/lib/today";
import { sharedText } from "@/lib/share";
import { normaliseRepo } from "@/lib/repo";
import { resumePrompt } from "@/lib/resume";
import { aboutTime, sumSince } from "@/lib/time";
import { scopeCreep, scopeLine } from "@/lib/scope";
import { commitTools, mergeTools, toolId, toolsByRecent } from "@/lib/tools";
import { progress, readyToLetGo } from "@/lib/view";

import type { Project } from "@/lib/types";

const ID = "3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b";

describe("parseApsisMd", () => {
  it("reads the documented format", () => {
    expect(parseApsisMd(`---\napsis: ${ID}\nname: Convene\n---\n## Goal\nShip it.\n## Plan\n- [x] Auth\n- [ ] Invite flow\n## Next\nFinish the template.\n`))
      .toEqual({ id: ID, name: "Convene", goal: "Ship it.", next: "Finish the template.", items: [{ text: "Auth", done: true }, { text: "Invite flow", done: false }], log: [], ideas: [], links: [] });
  });
  it("reads sub-steps and the session log", () => {
    const p = parseApsisMd(`---\napsis: ${ID}\n---\n## Plan\n- [x] Auth\n- [ ] Invites\n    - [x] Email\n\t- [ ] Accept page\n- [ ] Billing\n## Session log\n- 2026-12-21 · Claude Code · Added the invite email\n- 2026-12-20: Fixed login\n- 2026-12-19 14:05 | Antigravity | Set up · tests\n- someday · nope\n`)!;
    expect(p.items).toEqual([
      { text: "Auth", done: true },
      { text: "Invites", done: false, steps: [{ text: "Email", done: true }, { text: "Accept page", done: false }] },
      { text: "Billing", done: false },
    ]);
    expect(p.log).toEqual([
      { date: "2026-12-21", tool: "Claude Code", text: "Added the invite email" },
      { date: "2026-12-20", tool: null, text: "Fixed login" },
      { date: "2026-12-19", tool: "Antigravity", text: "Set up · tests" },
    ]);
    expect(progress(p.items)).toEqual({ done: 2, total: 4 });
  });
  it("reads links and picks the live one", () => {
    const p = parseApsisMd(`---\napsis: ${ID}\n---\n## Links\n- Docs: https://docs.x.com\n- [Production site](https://x.com/app)\n- <https://bare.x.com>\n- Notes: ftp://nope\n`)!;
    expect(p.links).toEqual([{ label: "Docs", url: "https://docs.x.com" }, { label: "Production site", url: "https://x.com/app" }, { label: null, url: "https://bare.x.com" }]);
    expect(liveLink(p.links)?.url).toBe("https://x.com/app");
    expect(liveLink([{ label: "Docs", url: "https://d.com" }])?.url).toBe("https://d.com");
    expect(liveLink([])).toBeNull();
  });
  it("reads ideas", () => {
    expect(parseApsisMd(`---\napsis: ${ID}\n---\n## Someday / ideas\n- Dark mode\n- [ ] Export\nnot a bullet\n## Next\nGo\n`)?.ideas).toEqual(["Dark mode", "Export"]);
  });
  it("accepts CRLF, a BOM, quotes, comments, other bullets and renamed headings", () => {
    const p = parseApsisMd(`\uFEFF---\r\napsis: "${ID.toUpperCase()}"\r\nname: 'A: B'\r\n---\r\n# App\r\n## Plan (v2)\r\n### Core\r\n* [X] One\r\n  1. [ ] Two\r\n- plain\r\n<!-- - [ ] hidden -->\r\n## Next step:\r\nGo\r\n`);
    expect(p).toMatchObject({ id: ID, name: "A: B", goal: null, next: "Go", items: [{ text: "One", done: true, steps: [{ text: "Two", done: false }] }] });
  });
  it.each(["", "# hi", "---\nname: x\n---", "---\napsis: nope\n---", `apsis: ${ID}`])("rejects %j", (s) => expect(parseApsisMd(s)).toBeNull());
  it("can read its own template", () => {
    const p = parseApsisMd(apsisTemplate({ id: ID, name: "X" }))!;
    expect(p.items).toHaveLength(2);
    expect(p.items[1].steps).toHaveLength(2);
    expect(p.log).toHaveLength(1);
  });
});

describe("normaliseRepo", () => {
  it.each(["git@github.com:Me/App.git", "https://github.com/me/app", "https://x:tok@github.com/me/app.git/", "ssh://git@github.com:22/me/app", "github.com/me/app"])("%s", (s) => expect(normaliseRepo(s)).toBe("github.com/me/app"));
  it.each(["", null, "hello", "C:\\code\\app", "github.com/me"])("rejects %s", (s) => expect(normaliseRepo(s)).toBeNull());
});

describe("reminders", () => {
  const now = new Date("2026-12-17T12:00:00Z"); // a Thursday; 5:30 pm in Kolkata
  const ago = (d: number) => new Date(now.getTime() - d * DAY).toISOString();
  const p = (o: Partial<NudgeProject & { id: string }> = {}) => ({ id: "p", status: "active" as const, last_activity_at: ago(0), nudge_after_days: 7, snoozed_until: null, nudge_stage: 0, last_nudged_at: null, ...o });

  it("is due once quiet long enough, then again every so often, up to four times", () => {
    expect(dueReminder(p({ last_activity_at: ago(6.9) }), now)).toBeNull();
    expect(dueReminder(p({ last_activity_at: ago(7) }), now)).toBe(1);
    expect(dueReminder(p({ last_activity_at: ago(10), nudge_stage: 1, last_nudged_at: ago(3) }), now)).toBeNull();
    expect(dueReminder(p({ last_activity_at: ago(14), nudge_stage: 1, last_nudged_at: ago(7) }), now)).toBe(2);
    expect(dueReminder(p({ last_activity_at: ago(10), nudge_stage: 1, last_nudged_at: ago(2), remind_every_days: 2 }), now)).toBe(2);
    expect(dueReminder(p({ last_activity_at: ago(400), nudge_stage: MAX_REMINDERS, last_nudged_at: ago(100) }), now)).toBeNull();
    // A reminder from an earlier quiet spell doesn't hold back the first of a new one.
    expect(dueReminder(p({ last_activity_at: ago(8), nudge_stage: 0, last_nudged_at: ago(9) }), now)).toBe(1);
  });
  it("respects status, a snooze, and reminders turned off, and reminds once after a snooze ends", () => {
    expect(dueReminder(p({ last_activity_at: ago(30), status: "paused" }), now)).toBeNull();
    expect(dueReminder(p({ last_activity_at: ago(30), reminders_off: true }), now)).toBeNull();
    expect(dueReminder(p({ last_activity_at: ago(30), snoozed_until: ago(-1) }), now)).toBeNull();
    const ended = { last_activity_at: ago(60), nudge_stage: MAX_REMINDERS, snoozed_until: ago(1) };
    expect(dueReminder(p({ ...ended, last_nudged_at: ago(8) }), now)).toBe(MAX_REMINDERS);
    expect(dueReminder(p({ ...ended, last_nudged_at: ago(0.5) }), now)).toBeNull();
  });
  it("uses the local day and time", () => {
    const late = new Date("2026-12-17T20:30:00Z");
    expect(localTime("Asia/Kolkata", late)).toEqual({ date: "2026-12-18", hour: 2, minute: 0, weekday: 5 });
    expect(localTime("America/New_York", late)).toEqual({ date: "2026-12-17", hour: 15, minute: 30, weekday: 4 });
    expect(localTime("Not/AZone", late)).toEqual({ date: "2026-12-17", hour: 20, minute: 30, weekday: 4 });
  });

  const prefs = (o: Partial<ReminderPrefs> = {}): ReminderPrefs => ({ ...DEFAULT_PREFS, ...o });
  it("only reaches people in their hours, on their days, including windows past midnight", () => {
    expect(sessionAt(prefs({ start: 9, end: 21 }), "Asia/Kolkata", now)).toMatchObject({ date: "2026-12-17", minutesLeft: 210 });
    expect(sessionAt(prefs({ start: 9, end: 17 }), "Asia/Kolkata", now)).toBeNull();
    expect(sessionAt(prefs({ days: [0, 6] }), "Asia/Kolkata", now)).toBeNull();
    // 2 am Friday in Kolkata belongs to Thursday's late-night session.
    const night = sessionAt(prefs({ start: 20, end: 3, days: [4] }), "Asia/Kolkata", new Date("2026-12-17T20:30:00Z"));
    expect(night).toMatchObject({ date: "2026-12-17", weekday: 4, minutesLeft: 60 });
    expect(sessionAt(prefs({ start: 0, end: 0 }), "UTC", now)).toMatchObject({ minutesLeft: 720 });
    expect(prefsOf({ nudge_hour: 7 })).toMatchObject({ start: 7, end: 21, pace: "steady" });
  });
  it("keeps to the pace", () => {
    const s = { date: "2026-12-17" };
    expect(paceAllows(prefs(), { sent_on: { date: "2026-12-17", count: 1 } }, s, now)).toBe(false);
    expect(paceAllows(prefs(), { sent_on: { date: "2026-12-16", count: 1 }, last_sent_at: ago(0.6) }, s, now)).toBe(true);
    expect(paceAllows(prefs({ pace: "gentle" }), { sent_on: { date: "2026-12-16", count: 1 }, last_sent_at: ago(1) }, s, now)).toBe(false);
    expect(paceAllows(prefs({ pace: "persistent" }), { sent_on: { date: "2026-12-17", count: 2 }, last_sent_at: ago(0.2) }, s, now)).toBe(true);
    expect(paceAllows(prefs({ pace: "persistent" }), { sent_on: { date: "2026-12-17", count: 2 }, last_sent_at: ago(0.1) }, s, now)).toBe(false);
  });
  it("spreads the chance over the rest of the day and picks one project, favouring the longest quiet", () => {
    const tz = "Asia/Kolkata", quiet = [p({ id: "a", last_activity_at: ago(8) }), p({ id: "b", last_activity_at: ago(40) })];
    // 3.5 hours left: 14 runs, so a 1 in 14 chance now.
    expect(chooseReminder(quiet, prefs(), {}, tz, now, () => 0.08)).toBeNull();
    expect(chooseReminder(quiet, prefs(), {}, tz, now, () => 0.07)).not.toBeNull();
    // The last run of the day (5:45 pm, with hours until 6) always sends.
    const last = new Date("2026-12-17T12:15:00Z");
    expect(chooseReminder(quiet, prefs({ end: 18 }), {}, tz, last, () => 0.99)?.project.id).toBe("b");
    const picks = [0.1, 0.5].map((r) => { let i = 0; return chooseReminder(quiet, prefs({ end: 18 }), {}, tz, last, () => (i++ ? r : 0))?.project.id; });
    expect(picks).toEqual(["a", "b"]); // weights 8/7 and 40/7
    expect(chooseReminder([p({ last_activity_at: ago(2) })], prefs({ end: 18 }), {}, tz, last, () => 0)).toBeNull();
  });
  it("waits for a project's time of day", () => {
    const morning = p({ last_activity_at: ago(9), remind_slot: "morning" as const });
    expect(chooseReminder([morning], prefs(), {}, "Asia/Kolkata", now, () => 0)).toBeNull();
    expect(chooseReminder([morning], prefs(), {}, "UTC", new Date("2026-12-17T10:00:00Z"), () => 0)).not.toBeNull();
    // Only the morning hours left in the day count, so the last morning run always sends.
    expect(chooseReminder([morning], prefs(), {}, "UTC", new Date("2026-12-17T11:45:00Z"), () => 0.99)).not.toBeNull();
  });
  it("writes a short message, and asks about a blocker or pausing instead", () => {
    const base = { name: "Convene", next_step: "Finish invites\nand more", last_activity_at: ago(12) };
    expect(reminderText(base, 1, now, () => 0)).toEqual({ title: "Convene", body: "12 days quiet. Next: Finish invites" });
    expect(reminderText(base, 1, now, () => 0.3).body).toBe("Next up: Finish invites");
    expect(reminderText({ ...base, next_step: "x".repeat(200) }, 1, now, () => 0).body.length).toBeLessThan(100);
    expect(reminderText({ ...base, next_step: null }, 2, now, () => 0).body).toBe("Quiet for 12 days. Open it to set a next step.");
    expect(reminderText(base, MAX_REMINDERS, now).body).toBe("Quiet for 12 days. Still on it, or time to pause it?");
    const blocked = { ...base, blocked_on: "Stripe approval", blocked_since: ago(9) };
    expect(reminderText(blocked, 1, now).body).toBe("Still waiting on Stripe approval? It’s been 9 days.");
    expect(reminderText(blocked, MAX_REMINDERS, now).body).toBe("Waiting on Stripe approval for 9 days. Still blocked, or time to pause it?");
  });
});

describe("weekly summary", () => {
  const now = new Date("2026-12-20T03:30:00Z");
  const ago = (d: number) => new Date(now.getTime() - d * DAY).toISOString();
  const proj = (id: string, name: string, days: number, next: string | null = null) =>
    ({ id, name, status: "active" as const, last_activity_at: ago(days), nudge_after_days: 7, snoozed_until: null, next_step: next });
  const ev = (days: number, o: object) => ({ key: String(Math.random()), summary: "", occurred_at: ago(days), source: "claude-code", ...o });
  const projects = [proj("a", "Asterion", 1), proj("b", "Bloom", 3), proj("c", "Convene", 12, "Build the accept page"), proj("d", "Drift", 60, "Rethink it"), proj("e", "Ebb", 20)];
  const events = {
    a: [ev(1, {}), ev(2, { source: "plan", ticked: ["Login", "Signup"] }), ev(10, { source: "plan", ticked: ["Old"] })],
    b: [ev(3, {})],
  };

  it("sums what moved and lists what went quiet, most overdue first", () => {
    const w = weekSummary(projects, events, { a: 130, b: 20 }, now);
    expect(w.moved.map((m) => [m.name, m.steps.length, m.sessions, m.minutes])).toEqual([["Asterion", 2, 1, 130], ["Bloom", 0, 1, 20]]);
    expect(w.quiet.map((q) => q.name)).toEqual(["Drift", "Ebb", "Convene"]);
    expect(w).toMatchObject({ steps: 2, minutes: 150, suggestion: { id: "c", next_step: "Build the accept page" } });
    expect(weekMessage(w)).toEqual({ title: "Your week in Apsis", body: "Worked on 2 projects · 2 steps done · about 2.5 hours. Most progress: Asterion. This week, maybe Convene?" });
  });
  it("still says something in a quiet week, and nothing when there's nothing", () => {
    expect(weekMessage(weekSummary([proj("c", "Convene", 12, "Ship")], {}, {}, now))?.body).toBe("A quiet week. This week, maybe Convene?");
    expect(weekMessage(weekSummary([proj("a", "A", 2)].map((p) => ({ ...p, last_activity_at: ago(9), nudge_after_days: 30 })), {}, {}, now))).toBeNull();
  });
});

describe("today's pick", () => {
  const now = new Date("2026-12-22T09:00:00Z");
  const ago = (d: number) => new Date(now.getTime() - d * DAY).toISOString();
  const steps = (total: number, done: number) => Array.from({ length: total }, (_, i) => ({ text: `s${i}`, done: i < done }));
  const proj = (name: string, days: number, o: object = {}) => ({
    id: name, name, status: "active", goal: null, next_step: `Next for ${name}`, items: steps(10, 3), repo_url: null,
    last_activity_at: ago(days), plan_synced_at: null, created_at: ago(100), nudge_after_days: 7, snoozed_until: null, nudge_stage: 0, last_nudged_at: null, ...o,
  }) as Project;

  it("favours a project about to drift or nearly done, and skips what can't be picked", () => {
    const list = [
      proj("Fresh", 0.2), proj("Slipping", 6), proj("Ancient", 60), proj("Nearly", 2, { items: steps(10, 9) }),
      proj("Blocked", 6, { blocked_on: "Stripe" }), proj("Snoozed", 6, { snoozed_until: ago(-2) }), proj("Paused", 6, { status: "paused" }), proj("NoNext", 6, { next_step: null }),
    ];
    expect(candidates(list, now).map((p) => p.name)).toEqual(["Slipping", "Nearly", "Fresh"]);
    expect(todaysPick(list, now)).toMatchObject({ project: { name: "Slipping" }, reason: "Quiet for 6 days. Pick it up before it drifts.", count: 3 });
    expect(todaysPick(list, now, 1)?.reason).toBe("Almost there: 1 step left.");
    expect(todaysPick(list, now, 2)?.reason).toBe("You were on it today. Keep the momentum.");
    expect(todaysPick(list, now, 3)?.project.name).toBe("Slipping"); // wraps around
    expect(todaysPick([proj("Blocked", 6, { blocked_on: "x" })], now)).toBeNull();
  });
});

describe("sharing to Apsis", () => {
  it("joins what a share sheet sends without repeating it", () => {
    expect(sharedText("Cool lib", "Look at this", "https://x.dev")).toBe("Cool lib — Look at this https://x.dev");
    expect(sharedText("", "Look https://x.dev", "https://x.dev")).toBe("Look https://x.dev");
    expect(sharedText("Title", "Title and more", "")).toBe("Title and more");
    expect(sharedText("", "a\n\n  b", "").length).toBe(3);
    expect(sharedText("Just a title", "", "https://x.dev")).toBe("Just a title https://x.dev");
  });
});

describe("signatures", () => {
  beforeAll(() => { vi.stubEnv("ACTION_SECRET", "s"); });
  it("checks GitHub's", () => {
    const good = `sha256=${createHmac("sha256", "k").update("{}").digest("hex")}`;
    expect(validSignature("{}", good, "k")).toBe(true);
    expect(validSignature("{ }", good, "k")).toBe(false);
    expect(validSignature("{}", null, "k")).toBe(false);
  });
  it("checks notification buttons", () => {
    const t = actionToken("uid1", ID, "pause");
    expect(readActionToken(t)).toEqual({ uid: "uid1", projectId: ID, action: "pause" });
    expect(readActionToken(t.replace("pause", "snooze"))).toBeNull();
    expect(readActionToken(t.replace("uid1", "uid2"))).toBeNull();
    expect(readActionToken(t, Date.now() + 31 * DAY)).toBeNull();
    expect(readActionToken("junk")).toBeNull();
  });
  it("only accepts real push services", () => {
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/x")).toBe(true);
    expect(isPushEndpoint("https://wns2-a.notify.windows.com/w/?t=1")).toBe(true);
    for (const bad of ["http://fcm.googleapis.com/", "https://evil.com/", "https://169.254.169.254/", "https://notify.windows.com.evil.com/", "https://evilpush.services.mozilla.com/"]) expect(isPushEndpoint(bad)).toBe(false);
  });
});

describe("resumePrompt", () => {
  const base = { id: ID, name: "Convene", status: "active", goal: "Plan meetups fast.", next_step: "Build the accept page.", repo_url: null, last_activity_at: "", plan_synced_at: null, created_at: "", nudge_after_days: 7, snoozed_until: null, nudge_stage: 0, last_nudged_at: null } as const;
  const items = [{ text: "Auth", done: true }, { text: "Invites", done: false, steps: [{ text: "Email", done: true }, { text: "Accept page", done: false }] }];
  const events = [
    { source: "log", summary: "Wrote the invite email", occurred_at: "2026-12-20T12:00:00Z", key: "l1" },
    { source: "plan", summary: "Ticked 1 step", occurred_at: "2026-12-20T13:00:00Z", key: "p1", ticked: ["Invites › Email"] },
    { source: "commit", summary: "wip", occurred_at: "2026-12-20T11:00:00Z", key: "c1" },
  ];
  it("says where things stand and what's next", () => {
    const text = resumePrompt({ ...base, items }, events);
    expect(text).toContain("Let's pick up Convene where we left off.");
    expect(text).toContain("- 2026-12-20: Wrote the invite email");
    expect(text).toContain("Recently finished:\n- Invites › Email");
    expect(text).toContain("Still to do:\n- Invites › Accept page");
    expect(text).toContain("Next step: Build the accept page.");
    expect(text).not.toContain("wip");
  });
  it("asks for a next step when there isn't one", () => {
    const text = resumePrompt({ ...base, goal: null, next_step: null, items: [] }, []);
    expect(text).toContain("suggest the single most useful next step");
    expect(text).not.toContain("Goal:");
  });
});

describe("scopeCreep", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  const sync = (daysAgo: number, done: number, total: number) =>
    ({ source: "plan", summary: "", key: `p${daysAgo}`, occurred_at: new Date(now.getTime() - daysAgo * DAY).toISOString(), progress: { done, total } });
  it("flags a plan growing much faster than it's done", () => {
    const s = scopeCreep([sync(40, 1, 8), sync(25, 2, 10), sync(10, 3, 14), sync(1, 3, 17)], now);
    expect(s).toEqual({ added: 7, finished: 1, days: 21 });
    expect(scopeLine(s!)).toBe("The plan grew by 7 steps in the last 21 days while 1 was finished. Worth trimming it, or moving some steps to Ideas?");
  });
  it("leaves steady or young plans alone", () => {
    expect(scopeCreep([sync(25, 2, 10), sync(1, 6, 16)], now)).toBeNull(); // 6 added, 4 done
    expect(scopeCreep([sync(25, 2, 10), sync(1, 2, 13)], now)).toBeNull(); // only 3 added
    expect(scopeCreep([sync(1, 0, 12)], now)).toBeNull();
    expect(scopeCreep([sync(5, 0, 5), sync(1, 0, 12)], now)).toEqual({ added: 7, finished: 0, days: 5 });
  });
});

describe("site check", () => {
  it("only reaches public addresses", () => {
    for (const a of ["8.8.8.8", "2606:4700::1111", "::ffff:8.8.8.8"]) expect(isPublicAddress(a)).toBe(true);
    for (const a of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "nope"]) expect(isPublicAddress(a)).toBe(false);
    for (const u of ["https://example.com", "http://x.example.com/a?b=1"]) expect(checkableUrl(u)).not.toBeNull();
    for (const u of ["ftp://x.com", "https://x.com:8443", "https://u:p@x.com", "http://localhost", "http://metadata.google.internal", "http://169.254.169.254/", "http://[::1]/", "javascript:alert(1)", "http://printer.local"]) expect(checkableUrl(u)).toBeNull();
  });
  it("refuses a name that resolves to this machine", async () => {
    expect(await checkSite("http://localhost.")).toMatchObject({ ok: false, error: "Not a public web address" });
    expect(await checkSite("http://127.0.0.1/")).toMatchObject({ ok: false, error: "Not a public web address" });
  });
});

describe("time", () => {
  it.each([[2, "about 5 min"], [23, "about 25 min"], [55, "about 1 hour"], [100, "about 1.5 hours"], [610, "about 10 hours"]])("%s minutes reads %s", (m, s) => expect(aboutTime(m)).toBe(s));
  it("adds up recent days", () => expect(sumSince([{ date: "2026-12-01", minutes: 30 }, { date: "2026-12-20", minutes: 45 }, { date: "2026-12-21", minutes: 5 }], "2026-12-20")).toBe(50));
});

describe("readyToLetGo", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  const p = (days: number, o = {}) => ({ status: "active" as const, last_activity_at: new Date(now.getTime() - days * DAY).toISOString(), nudge_after_days: 7, snoozed_until: null, ...o });
  it("asks after four reminder periods of quiet", () => {
    expect(readyToLetGo(p(27), now)).toBe(false);
    expect(readyToLetGo(p(28), now)).toBe(true);
    expect(readyToLetGo(p(60, { status: "paused" }), now)).toBe(false);
    expect(readyToLetGo(p(60, { snoozed_until: new Date(now.getTime() + DAY).toISOString() }), now)).toBe(false);
  });
});

describe("coding tools", () => {
  it("recognises tools as written in log lines and commits", () => {
    expect(["Claude Code", "claude", "Antigravity", "Gemini CLI", "OpenAI Codex", "GitHub Copilot", "Cursor"].map(toolId))
      .toEqual(["claude-code", "claude-code", "antigravity", "antigravity", "codex", "copilot", "cursor"]);
    expect(["Git", "Apsis", "", null].map(toolId)).toEqual([null, null, null, null]);
    expect(toolId("Windsurf")).toBe("Windsurf");
    expect(commitTools("Fix it\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>")).toEqual(["claude-code"]);
    expect(commitTools("Add x", { name: "copilot-swe-agent[bot]", email: "198982749+Copilot@users.noreply.github.com" })).toEqual(["copilot"]);
    expect(commitTools("Add y\n\nCo-authored-by: Sam <sam@x.dev>", { name: "Sam" })).toEqual([]);
  });

  it("keeps the latest sighting of each tool, newest first", () => {
    const tools = mergeTools({ codex: "2026-12-01T00:00:00Z" }, [["claude-code", "2026-12-10T00:00:00Z"], ["codex", "2026-11-01T00:00:00Z"]]);
    expect(tools).toEqual({ "claude-code": "2026-12-10T00:00:00Z", codex: "2026-12-01T00:00:00Z" });
    expect(toolsByRecent(tools)).toEqual(["claude-code", "codex"]);
  });
});
