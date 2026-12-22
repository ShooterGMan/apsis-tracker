import { DAY, daysSince } from "./nudges";
import type { PlanItem, Project } from "./types";

/** Request time, read in one place so components stay pure. */
export const requestTime = () => new Date();

/** 0 = worked on just now, 1 = at the reminder point. */
export const drift = (p: Pick<Project, "last_activity_at" | "nudge_after_days">, now: Date) =>
  Math.max(0, (now.getTime() - Date.parse(p.last_activity_at)) / (p.nudge_after_days * DAY));

export function quietFor(iso: string, now: Date) {
  const d = daysSince(iso, now);
  if (d === 0) return "Today";
  if (d < 14) return d === 1 ? "1 day" : `${d} days`;
  if (d < 61) return `${Math.floor(d / 7)} weeks`;
  return d < 730 ? `${Math.floor(d / 30.4)} months` : `${Math.floor(d / 365)} years`;
}

export const isSnoozed = (p: Pick<Project, "snoozed_until">, now: Date) =>
  !!p.snoozed_until && Date.parse(p.snoozed_until) > now.getTime();

/** Warm near the centre, cool once it reaches the reminder point. */
export const temperature = (ratio: number) =>
  `color-mix(in oklab, var(--far) ${Math.round(Math.min(ratio, 1) * 100)}%, var(--near))`;

/** Every step that can be ticked: an item's sub-steps if it has any, otherwise the item itself. */
export const leaves = (items: PlanItem[]) =>
  items.flatMap((i) => (i.steps?.length ? i.steps.map((s) => ({ ...s, text: `${i.text} › ${s.text}` })) : [i]));

export function progress(items: PlanItem[]) {
  const all = leaves(items);
  return { done: all.filter((s) => s.done).length, total: all.length };
}

/** Quiet for four times its reminder period: reminders have stopped, so ask whether to keep it at all. */
export const readyToLetGo = (p: Pick<Project, "status" | "last_activity_at" | "nudge_after_days" | "snoozed_until">, now: Date) =>
  p.status === "active" && !isSnoozed(p, now) && drift(p, now) >= 4;
