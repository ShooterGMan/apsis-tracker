import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { liveLink, parseApsisMd, type Plan } from "./apsis-md";
import { db } from "./firebase";
import type { ActivityEvent, Idea, Installation, PlanItem, Profile, Project } from "./types";
import { localTime, prefsOf } from "./nudges";
import { mergeTools, PING_SOURCES, toolId } from "./tools";
import { leaves, progress } from "./view";

/*
 * All project data lives under users/{uid}, and every function here takes the uid,
 * so one person's request has no path to another person's data.
 */
export const userRef = (uid: string) => db.doc(`users/${uid}`);
const projectsRef = (uid: string) => userRef(uid).collection("projects");
const NOT_FOUND = 5;

export async function getProfile(uid: string) {
  return (await userRef(uid).get()).data() as Profile;
}

export async function listProjects(uid: string) {
  const all = (await projectsRef(uid).get()).docs.map((d) => d.data() as Project);
  // Projects from before tools were recorded get them once, from their history.
  await Promise.all(all.filter((p) => !p.tools).map(async (p) => {
    p.tools = mergeTools({}, toolSightings(await listEvents(uid, p.id, 300)));
    await projectsRef(uid).doc(p.id).update({ tools: p.tools }).catch(() => {});
  }));
  return all.sort((a, b) => a.last_activity_at.localeCompare(b.last_activity_at));
}

export async function getProject(uid: string, id: string) {
  return (await projectsRef(uid).doc(id).get()).data() as Project | undefined;
}

export async function listEvents(uid: string, id: string, limit = 150) {
  const found = await projectsRef(uid).doc(id).collection("events").orderBy("occurred_at", "desc").limit(limit).get();
  return found.docs.map((d) => d.data() as ActivityEvent);
}

/** Returns false if the user has no such project. */
export async function updateProject(uid: string, id: string, patch: Partial<Project>) {
  try {
    await projectsRef(uid).doc(id).update(patch);
    return true;
  } catch (e) {
    if ((e as { code?: number }).code === NOT_FOUND) return false;
    throw e;
  }
}

export async function deleteProject(uid: string, id: string) {
  await setShare(uid, id, false);
  await db.recursiveDelete(projectsRef(uid).doc(id));
}

// Public progress pages. The link is the only key, so it's long and random, and turning sharing off deletes it.

const shares = db.collection("shares");
type Share = { uid: string; project_id: string; created_at: string };

/** Turns sharing on with a fresh link (replacing any old one), or off. */
export async function setShare(uid: string, id: string, on: boolean) {
  const ref = projectsRef(uid).doc(id);
  return db.runTransaction(async (tx) => {
    const p = (await tx.get(ref)).data() as Project | undefined;
    if (!p) return null;
    if (p.share_id) tx.delete(shares.doc(p.share_id));
    const share_id = on ? randomBytes(16).toString("base64url") : null;
    if (share_id) tx.create(shares.doc(share_id), { uid, project_id: id, created_at: new Date().toISOString() } satisfies Share);
    tx.update(ref, { share_id });
    return share_id;
  });
}

/** What a public page may show. Ideas, blockers, the repository, commits, time and the next step stay private. */
export async function getShared(shareId: string) {
  if (!/^[\w-]{22}$/.test(shareId)) return null;
  const share = (await shares.doc(shareId).get()).data() as Share | undefined;
  if (!share) return null;
  const [p, profile, events] = await Promise.all([getProject(share.uid, share.project_id), getProfile(share.uid), listEvents(share.uid, share.project_id)]);
  if (!p || p.share_id !== shareId) return null;
  return {
    name: p.name, goal: p.goal, status: p.status, items: p.items, live_url: p.live_url ?? null, last_activity_at: p.last_activity_at,
    timezone: profile.timezone,
    events: events.filter((e) => e.source === "log" || e.source === "plan").map(({ source, summary, occurred_at, key, tool, ticked, progress }) =>
      ({ source, summary, occurred_at, key, tool: tool ?? null, ticked: ticked ?? [], progress: progress ?? null })),
  };
}

type NewProject = { name: string; repo_url?: string | null; next_step?: string | null; last_activity_at?: string; id?: string };

/** Reuses an existing project with the same id, or the same name when the repositories don't contradict each other. */
/** Keeps one account from filling the database. Far more projects than anyone tracks by hand. */
export const MAX_PROJECTS = 300;
export class ProjectLimit extends Error {
  constructor() { super(`You already track ${MAX_PROJECTS} projects. Delete one you’ve let go to add another.`); }
}

export async function registerProject(uid: string, input: NewProject): Promise<Project> {
  const repo_url = input.repo_url ?? null;
  const name = input.name.slice(0, 120);
  return db.runTransaction(async (tx) => {
    const [snap, user] = await Promise.all([tx.get(projectsRef(uid)), tx.get(userRef(uid))]);
    const mine = snap.docs.map((d) => d.data() as Project);
    const sameName = mine.filter((p) => p.name.toLowerCase() === name.toLowerCase());
    const found = mine.find((p) => p.id === input.id)
      ?? (input.id ? undefined
        : sameName.find((p) => repo_url && p.repo_url === repo_url) ?? sameName.find((p) => !p.repo_url || !repo_url));
    const now = new Date().toISOString();
    if (found) {
      const patch: Partial<Project> = {};
      if (repo_url && !found.repo_url) patch.repo_url = repo_url;
      // The connect command found newer work than Apsis knew about, e.g. sessions with nothing committed. Never moves back.
      const at = input.last_activity_at && input.last_activity_at < now ? input.last_activity_at : null;
      if (at && at > found.last_activity_at) Object.assign(patch, { last_activity_at: at, nudge_stage: 0 });
      if (Object.keys(patch).length) tx.update(projectsRef(uid).doc(found.id), patch);
      return { ...found, ...patch };
    }
    if (mine.length >= MAX_PROJECTS) throw new ProjectLimit();
    const project: Project = {
      id: input.id ?? randomUUID(), name, status: "active", goal: null, next_step: input.next_step ?? null, items: [], repo_url,
      last_activity_at: input.last_activity_at && input.last_activity_at < now ? input.last_activity_at : now,
      plan_synced_at: null, created_at: now, nudge_after_days: prefsOf((user.data() ?? {}) as Profile).after_days, snoozed_until: null, nudge_stage: 0, last_nudged_at: null,
    };
    tx.create(projectsRef(uid).doc(project.id), project);
    return project;
  });
}

const utc = (iso: string, max: string) => { const t = new Date(iso).toISOString(); return t < max ? t : max; };
/** Written by the coding AI or derived from the plan, so they describe work rather than prove it happened just now. */
const DESCRIBES_WORK = new Set(["log", "plan"]);
const clip = (items: PlanItem[]) => items.map((i) => ({
  text: i.text.slice(0, 500), done: i.done, ...(i.steps?.length && { steps: i.steps.map((s) => ({ text: s.text.slice(0, 500), done: s.done })) }),
}));

/** Session log lines and newly ticked steps, as timeline events. Keys are stable, so a repeated sync adds nothing. */
function planEvents(old: Project, plan: Plan, at: string, now: string): ActivityEvent[] {
  const events: ActivityEvent[] = plan.log.map((l) => ({
    source: "log", tool: l.tool?.slice(0, 40) ?? null, summary: l.text,
    occurred_at: utc(`${l.date}T12:00:00Z`, now), key: `log:${sha256(`${l.date}|${l.text}`).slice(0, 20)}`,
  }));
  const before = new Set(leaves(old.items).filter((s) => s.done).map((s) => s.text));
  const ticked = leaves(plan.items).filter((s) => s.done && !before.has(s.text)).map((s) => s.text.slice(0, 300));
  const was = progress(old.items), is = progress(plan.items);
  if (ticked.length || was.total !== is.total || was.done !== is.done) {
    const summary = !old.plan_synced_at ? `Plan added with ${is.total} steps`
      : ticked.length ? `Ticked ${ticked.length === 1 ? "1 step" : `${ticked.length} steps`}`
      : `Plan changed: ${is.done} of ${is.total} steps done`;
    events.push({ source: "plan", summary, occurred_at: at, key: `plan:${at}`, ticked: ticked.slice(0, 30), progress: is });
  }
  return events;
}

/** Which tools these events show working on the project, and when: plugin pings and the tool named in each log line. */
export function toolSightings(events: ActivityEvent[]): [string, string][] {
  return events.flatMap((e): [string, string][] => {
    const id = (PING_SOURCES as readonly string[]).includes(e.source) ? e.source : e.source === "log" ? toolId(e.tool) : null;
    return id ? [[id, e.occurred_at]] : [];
  });
}

/**
 * Records activity and, if it's newer, the plan. Repeating the same call changes nothing.
 * seen: tools known to have been used on it, e.g. from the connect command finding it in Codex's project list.
 */
export async function applyPing(uid: string, id: string, events: ActivityEvent[], plan?: Plan | null, planAt = new Date().toISOString(), seen: [string, string][] = []) {
  const ref = projectsRef(uid).doc(id);
  return db.runTransaction(async (tx) => {
    const p = (await tx.get(ref)).data() as Project | undefined;
    if (!p) return false;
    const now = new Date().toISOString();
    const at = utc(planAt, now);
    const newPlan = plan && (!p.plan_synced_at || at > p.plan_synced_at) ? plan : null;
    const all = [...events, ...(newPlan ? planEvents(p, newPlan, at, now) : [])];
    const byKey = new Map(all.map((e) => [e.key, { ...e, summary: e.summary.slice(0, 300), occurred_at: utc(e.occurred_at, now) }]));
    const refs = [...byKey.keys()].map((k) => ref.collection("events").doc(k));
    const known = refs.length ? await tx.getAll(...refs) : [];

    for (const doc of known) {
      const event = byKey.get(doc.id)!;
      if (!doc.exists || doc.data()!.occurred_at < event.occurred_at) tx.set(doc.ref, event);
    }
    const patch: Partial<Project> = {};
    const latest = [...byKey.values()].filter((e) => !DESCRIBES_WORK.has(e.source)).map((e) => e.occurred_at).sort().at(-1);
    if (latest && latest > p.last_activity_at) {
      Object.assign(patch, { last_activity_at: latest, nudge_stage: 0, snoozed_until: null });
      // Working on a paused or let-go project brings it back.
      if (p.status === "paused" || p.status === "let_go") Object.assign(patch, { status: "active", let_go_note: null, let_go_at: null });
    }
    if (newPlan) {
      Object.assign(patch, {
        name: newPlan.name.slice(0, 120) || p.name, goal: newPlan.goal?.slice(0, 2000) ?? null, next_step: newPlan.next?.slice(0, 2000) ?? null,
        items: clip(newPlan.items), ideas: newPlan.ideas.map((i) => i.slice(0, 500)), plan_synced_at: at,
        links: newPlan.links.map((l) => ({ label: l.label, url: l.url.slice(0, 500) })),
        live_url: liveLink(newPlan.links)?.url.slice(0, 500) ?? null,
      });
      // A new address hasn't been checked yet.
      if ((liveLink(newPlan.links)?.url.slice(0, 500) ?? null) !== (p.live_url ?? null)) patch.live_check = null;
      // An idea that has reached the file is no longer waiting.
      const inFile = new Set(newPlan.ideas.map((i) => i.trim().toLowerCase()));
      if (p.inbox?.some((i) => inFile.has(i.text.trim().toLowerCase())))
        patch.inbox = p.inbox.filter((i) => !inFile.has(i.text.trim().toLowerCase()));
    }
    const sightings = [...toolSightings([...byKey.values()]), ...seen.map(([t, when]): [string, string] => [t, utc(when, now)])];
    const tools = mergeTools(p.tools, sightings);
    if (!p.tools || JSON.stringify(tools) !== JSON.stringify(p.tools)) patch.tools = tools;
    if (Object.keys(patch).length) tx.update(ref, patch);
    return true;
  });
}

// Time spent: an estimate from the plugin's reports of real changes, like a heartbeat.

const GAP_MS = 30 * 60_000, ALONE_MIN = 5, DAY_CAP_MIN = 16 * 60;
export type TimeDay = { date: string; minutes: number; last_at: string };
const timeRef = (uid: string, id: string) => projectsRef(uid).doc(id).collection("time");

/** Reports less than 30 minutes apart count as continuous work; a report on its own counts as 5 minutes. */
export async function addTime(uid: string, id: string, at: Date, timezone: string) {
  const ref = timeRef(uid, id).doc(localTime(timezone, at).date);
  await db.runTransaction(async (tx) => {
    const day = (await tx.get(ref)).data() as TimeDay | undefined;
    const gap = day ? at.getTime() - Date.parse(day.last_at) : Infinity;
    if (gap < 0) return; // an older report arriving late
    const add = gap <= GAP_MS ? gap / 60_000 : ALONE_MIN;
    tx.set(ref, { date: ref.id, minutes: Math.min(DAY_CAP_MIN, (day?.minutes ?? 0) + add), last_at: at.toISOString() });
  });
}

export async function listTime(uid: string, id: string, days = 90) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  return (await timeRef(uid, id).where("date", ">=", since).get()).docs.map((d) => d.data() as TimeDay);
}

// Ideas inbox

const MAX_INBOX = 30;

/** Returns false if there's no such project or the inbox is full. */
export async function addIdea(uid: string, id: string, text: string) {
  const ref = projectsRef(uid).doc(id);
  return db.runTransaction(async (tx) => {
    const p = (await tx.get(ref)).data() as Project | undefined;
    if (!p || (p.inbox?.length ?? 0) >= MAX_INBOX) return false;
    const idea: Idea = { id: randomUUID(), text: text.replace(/\s+/g, " ").trim().slice(0, 500), created_at: new Date().toISOString() };
    tx.update(ref, { inbox: [...(p.inbox ?? []), idea] });
    return true;
  });
}

/** Removes ideas from the inbox: when the plugin has written them to APSIS.md, or when the user takes one back. */
export async function removeIdeas(uid: string, id: string, ids: string[]) {
  const ref = projectsRef(uid).doc(id);
  return db.runTransaction(async (tx) => {
    const p = (await tx.get(ref)).data() as Project | undefined;
    if (!p) return false;
    if (p.inbox?.some((i) => ids.includes(i.id))) tx.update(ref, { inbox: p.inbox.filter((i) => !ids.includes(i.id)) });
    return true;
  });
}

export const commitEvent = (c: { sha: string; title: string; at: string }): ActivityEvent => ({
  // Same key whichever way we hear about a commit, so the hook and GitHub never double up.
  source: "commit", summary: c.title.split("\n")[0] || "Commit", occurred_at: c.at, key: `commit:${c.sha}`,
});

export const planFor = (projectId: string, file: string | undefined) => {
  const plan = file ? parseApsisMd(file) : null;
  return plan?.id === projectId ? plan : null;
};

// GitHub installations

const installs = db.collection("installations");
export const saveInstallation = (i: Installation) => installs.doc(`${i.installation_id}_${i.uid}`).set(i);
export const removeInstallation = (uid: string, id: number) => installs.doc(`${id}_${uid}`).delete();
export const userInstallations = async (uid: string) =>
  (await installs.where("uid", "==", uid).get()).docs.map((d) => d.data() as Installation);
export const installationUsers = async (id: number) =>
  (await installs.where("installation_id", "==", id).get()).docs.map((d) => d.data() as Installation);
export const projectsForRepo = async (uid: string, repo: string) =>
  (await projectsRef(uid).where("repo_url", "==", repo).get()).docs.map((d) => d.data() as Project);

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
