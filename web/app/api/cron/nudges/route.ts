import { env } from "@/lib/env";
import { db } from "@/lib/firebase";
import { sendPush } from "@/lib/notify";
import { sweepExpired } from "@/lib/limits";
import { chooseReminder, paceAllows, prefsOf, reminderText, sessionAt, TICK_MINUTES } from "@/lib/nudges";
import { checkSite } from "@/lib/site-check";
import { listProjects, updateProject, userRef } from "@/lib/store";
import type { Profile } from "@/lib/types";
import { weekMessage } from "@/lib/week";
import { loadWeek } from "@/lib/week-data";

export const maxDuration = 300;

/** Tests set this to 1 so a due reminder always goes out; otherwise each run sends with a chance spread over the day. */
const random = () => (process.env.REMINDER_CHANCE === "1" ? 0 : Math.random());

/**
 * Claims a field on the user's profile before sending, so overlapping runs can't both send.
 * If no device takes the message, the claim is undone and a later run tries again.
 */
async function claimThenSend(uid: string, claim: (p: Profile) => Partial<Profile> | null, send: () => Promise<number>) {
  let before: Partial<Profile> = {};
  const claimed = await db.runTransaction(async (tx) => {
    const now = (await tx.get(userRef(uid))).data() as Profile;
    const patch = claim(now);
    if (!patch) return false;
    before = Object.fromEntries(Object.keys(patch).map((k) => [k, now[k as keyof Profile] ?? null]));
    tx.update(userRef(uid), patch);
    return true;
  });
  if (!claimed) return false;
  if (await send()) return true;
  await userRef(uid).update(before);
  return false;
}

/** At most one reminder, about one project, if the person's hours and pace allow it now. */
async function remind(uid: string, profile: Profile, now: Date) {
  const prefs = prefsOf(profile);
  const projects = await listProjects(uid);
  const pick = chooseReminder(projects, prefs, profile, profile.timezone, now, random);
  if (!pick) return false;
  const session = sessionAt(prefs, profile.timezone, now)!;
  const { project: p, stage } = pick;
  const sent = await claimThenSend(uid,
    (fresh) => paceAllows(prefs, fresh, session, now)
      ? { last_sent_at: now.toISOString(), sent_on: { date: session.date, count: (fresh.sent_on?.date === session.date ? fresh.sent_on.count : 0) + 1 } }
      : null,
    () => sendPush(uid, profile.push, { ...reminderText(p, stage, now), url: `/projects/${p.id}`, tag: `project-${p.id}`, projectId: p.id }));
  if (sent) await updateProject(uid, p.id, { nudge_stage: stage, last_nudged_at: now.toISOString() });
  return sent;
}

/** The weekly summary, once, early in the person's hours on the day they chose. */
async function weekly(uid: string, profile: Profile, now: Date) {
  const prefs = prefsOf(profile);
  const session = sessionAt(prefs, profile.timezone, now);
  if (prefs.weekly_day === null || !session || session.weekday !== prefs.weekly_day || profile.last_weekly_on === session.date) return false;
  const week = await loadWeek(uid, profile, now);
  const message = weekMessage(week);
  if (!message) {
    await userRef(uid).update({ last_weekly_on: session.date });
    return false;
  }
  return claimThenSend(uid,
    (fresh) => (fresh.last_weekly_on === session.date ? null : { last_weekly_on: session.date }),
    () => sendPush(uid, profile.push, { ...message, url: "/week", tag: "week" }));
}

const CHECK_EVERY = 6 * 3_600_000;

/** Checks each active project's live site every six hours, a few at a time. */
async function checkSites(now: Date) {
  const due: { uid: string; id: string; url: string }[] = [];
  for (const user of (await db.collection("users").limit(500).get()).docs)
    for (const p of await listProjects(user.id))
      if (p.status === "active" && p.live_url && (!p.live_check || now.getTime() - Date.parse(p.live_check.at) > CHECK_EVERY))
        due.push({ uid: user.id, id: p.id, url: p.live_url });
  const batch = due.slice(0, 60);
  for (let i = 0; i < batch.length; i += 6)
    await Promise.all(batch.slice(i, i + 6).map(async (d) => {
      try { await updateProject(d.uid, d.id, { live_check: await checkSite(d.url) }); } catch (e) { console.error("site check failed", e); }
    }));
  return batch.length;
}

/** Runs every 15 minutes. Each run sends each person at most one message: the weekly summary, or one reminder. */
export async function POST(request: Request) {
  if (request.headers.get("authorization") !== `Bearer ${env("CRON_SECRET")}`) return new Response(null, { status: 401 });
  const now = new Date();
  let reminders = 0, summaries = 0;
  for (const user of (await db.collection("users").where("has_push", "==", true).get()).docs) {
    // One person's failure shouldn't cost everyone else their reminder.
    try {
      const profile = user.data() as Profile;
      if (await weekly(user.id, profile, now)) summaries++;
      else if (await remind(user.id, profile, now)) reminders++;
    } catch (e) { console.error("reminder failed", e); }
  }
  // Once an hour, drop rate-limit counters and pairing links that have run out.
  const swept = now.getUTCMinutes() < TICK_MINUTES ? await sweepExpired().catch((e) => { console.error("sweep failed", e); return 0; }) : 0;
  return Response.json({ reminders, summaries, checked: await checkSites(now), swept });
}
