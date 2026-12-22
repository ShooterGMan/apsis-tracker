import "server-only";
import { randomBytes } from "node:crypto";
import { appUrl } from "./env";
import { db } from "./firebase";
import { allow, tooMany } from "./limits";
import { listProjects, sha256 } from "./store";
import { todaysPick } from "./today";
import { drift, isSnoozed, progress, quietFor } from "./view";

// Home screen widgets. Each phone gets its own token that can only read the widget's summary: unlike a computer's
// token it can't change anything or see plans. Only its hash is stored, and it can be removed in Settings.

const widgets = db.collection("widgets");
export type Widget = { id: string; name: string; last_used_at: string | null };

export async function createWidgetToken(uid: string) {
  const token = `apsisw_${randomBytes(32).toString("base64url")}`;
  const now = new Date().toISOString();
  await widgets.doc(sha256(token)).set({ uid, name: `Android widget, ${now.slice(0, 10)}`, last_used_at: null, created_at: now });
  return token;
}

export async function listWidgets(uid: string): Promise<Widget[]> {
  const found = (await widgets.where("uid", "==", uid).get()).docs;
  return found.sort((a, b) => a.data().created_at.localeCompare(b.data().created_at))
    .map((d) => ({ id: d.id, name: d.data().name, last_used_at: d.data().last_used_at }));
}

export async function removeWidget(uid: string, id: string) {
  const doc = await widgets.doc(id).get();
  if (doc.data()?.uid === uid) await doc.ref.delete();
}

/** The widget token's owner, or the response to send. */
export async function widgetOwner(request: Request): Promise<string | Response> {
  const token = request.headers.get("authorization")?.match(/^Bearer (apsisw_[\w-]+)$/)?.[1];
  const doc = token ? await widgets.doc(sha256(token)).get() : null;
  if (!doc?.exists) return Response.json({ error: "Unknown or removed widget" }, { status: 401 });
  if (!(await allow("widget", doc.id))) return tooMany();
  const now = new Date().toISOString();
  if (doc.data()!.last_used_at?.slice(0, 10) !== now.slice(0, 10)) await doc.ref.update({ last_used_at: now }).catch(() => {});
  return doc.data()!.uid as string;
}

/** What the widget shows: today's pick and how many projects are drifting. Names only, no plans or ideas. */
export async function widgetSummary(uid: string, now = new Date()) {
  const projects = await listProjects(uid);
  const active = projects.filter((p) => p.status === "active");
  const drifting = active.filter((p) => drift(p, now) >= 1 && !isSnoozed(p, now)).length;
  const pick = todaysPick(projects, now);
  const p = pick?.project;
  const { done, total } = p ? progress(p.items) : { done: 0, total: 0 };
  const quiet = p && quietFor(p.last_activity_at, now);
  const detail = p && [quiet === "Today" ? "Worked on today" : `Quiet for ${quiet}`, total ? `${done} of ${total} done` : ""].filter(Boolean).join(" · ");
  return {
    pick: p ? { id: p.id, name: p.name, detail, url: `${appUrl()}/projects/${p.id}` } : null,
    drifting, active: active.length,
    headline: !active.length ? "No projects yet" : drifting ? `${drifting} drifting` : "Everything’s in orbit",
    url: appUrl(),
  };
}
