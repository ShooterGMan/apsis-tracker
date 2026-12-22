// Today's pick: one project worth working on today, and a short reason why.
import { daysSince } from "./nudges";
import type { Project } from "./types";
import { drift, isSnoozed, progress } from "./view";

export type Pick = { project: Project; reason: string };

const HOUR = 3_600_000;

/**
 * How much a project deserves today, from 0 to 1. Highest for one that's about to drift or nearly done.
 * Long-quiet projects fade out (the home page asks whether to keep them instead), and so does anything
 * worked on in the last 12 hours, since you're already on it.
 */
export function score(p: Project, now: Date) {
  const ratio = drift(p, now);
  const slipping = ratio < 1 ? ratio : Math.max(0, 1 - (ratio - 1) / 3);
  const { done, total } = progress(p.items);
  const share = total ? done / total : 0;
  const closeToDone = share >= 0.6 ? share : share / 2;
  const s = 0.6 * slipping + 0.4 * closeToDone;
  return now.getTime() - Date.parse(p.last_activity_at) < 12 * HOUR ? s * 0.3 : s;
}

/**
 * Projects that could be today's pick, best first: active, not snoozed or blocked, with a next step, and not quiet
 * so long (four times its reminder period) that the home page is already asking whether to keep it.
 */
export function candidates(projects: Project[], now: Date) {
  return projects
    .filter((p) => p.status === "active" && !isSnoozed(p, now) && !p.blocked_on && p.next_step?.trim() && drift(p, now) < 4)
    .map((p) => ({ p, s: score(p, now) }))
    .filter(({ s }) => s > 0)
    .sort((a, b) => b.s - a.s || a.p.name.localeCompare(b.p.name))
    .map(({ p }) => p);
}

export function reason(p: Project, now: Date) {
  const days = daysSince(p.last_activity_at, now);
  const { done, total } = progress(p.items);
  const ratio = drift(p, now);
  if (total && done / total >= 0.6 && total - done <= 5) return `Almost there: ${total - done} ${total - done === 1 ? "step" : "steps"} left.`;
  if (ratio >= 1) return `Quiet for ${days} ${days === 1 ? "day" : "days"}. A short session gets it moving again.`;
  if (ratio >= 0.6) return `Quiet for ${days} ${days === 1 ? "day" : "days"}. Pick it up before it drifts.`;
  if (total && done / total >= 0.6) return `${done} of ${total} steps done.`;
  return days === 0 ? "You were on it today. Keep the momentum." : `Last worked on ${days} ${days === 1 ? "day" : "days"} ago.`;
}

/** The pick, or the skip-th one after it when you ask for something else. Wraps around. */
export function todaysPick(projects: Project[], now: Date, skip = 0): (Pick & { count: number }) | null {
  const list = candidates(projects, now);
  if (!list.length) return null;
  const project = list[((skip % list.length) + list.length) % list.length];
  return { project, reason: reason(project, now), count: list.length };
}
