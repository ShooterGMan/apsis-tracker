// The weekly summary: what moved in the last seven days, what went quiet, and one suggestion for the week ahead.
import { DAY, daysSince } from "./nudges";
import { aboutTime } from "./time";
import { PING_SOURCES } from "./tools";
import type { ActivityEvent, Project } from "./types";

export type WeekProject = Pick<Project, "id" | "name" | "status" | "last_activity_at" | "nudge_after_days" | "snoozed_until" | "next_step">;
export type Moved = { id: string; name: string; steps: string[]; sessions: number; minutes: number };
export type Week = {
  since: string; moved: Moved[]; quiet: { id: string; name: string; days: number }[];
  steps: number; minutes: number; suggestion: { id: string; name: string; next_step: string } | null;
};

const PING = new Set<string>(PING_SOURCES);

/** events and minutes are keyed by project id: its events (any order) and its minutes of work in the last seven days. */
export function weekSummary(projects: WeekProject[], events: Record<string, ActivityEvent[]>, minutes: Record<string, number>, now: Date): Week {
  const since = new Date(now.getTime() - 7 * DAY).toISOString();
  const moved: Moved[] = projects.flatMap((p) => {
    const recent = (events[p.id] ?? []).filter((e) => e.occurred_at >= since && e.occurred_at <= now.toISOString());
    const steps = [...new Set(recent.flatMap((e) => e.ticked ?? []))];
    const sessions = new Set(recent.filter((e) => PING.has(e.source) || e.source === "manual").map((e) => e.occurred_at.slice(0, 10))).size;
    const m = minutes[p.id] ?? 0;
    const worked = p.last_activity_at >= since;
    return worked || steps.length || m ? [{ id: p.id, name: p.name, steps, sessions, minutes: m }] : [];
  }).sort((a, b) => b.steps.length - a.steps.length || b.minutes - a.minutes || b.sessions - a.sessions);

  const quiet = projects
    .filter((p) => p.status === "active" && daysSince(p.last_activity_at, now) >= p.nudge_after_days && !(p.snoozed_until && p.snoozed_until > now.toISOString()))
    .map((p) => ({ id: p.id, name: p.name, days: daysSince(p.last_activity_at, now), ratio: (now.getTime() - Date.parse(p.last_activity_at)) / (p.nudge_after_days * DAY), next_step: p.next_step }))
    .sort((a, b) => b.ratio - a.ratio);

  // Something that's slipped but not for so long that it's probably abandoned, with a concrete next step.
  const pick = quiet.find((q) => q.next_step && q.ratio < 4) ?? quiet.find((q) => q.next_step);
  return {
    since, moved, quiet: quiet.map(({ id, name, days }) => ({ id, name, days })),
    steps: moved.reduce((n, m) => n + m.steps.length, 0), minutes: moved.reduce((n, m) => n + m.minutes, 0),
    suggestion: pick ? { id: pick.id, name: pick.name, next_step: pick.next_step!.split("\n")[0] } : null,
  };
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The notification: two short lines at most. Null when there's nothing worth saying. */
export function weekMessage(w: Week): { title: string; body: string } | null {
  if (!w.moved.length && !w.quiet.length) return null;
  const parts = w.moved.length
    ? [`Worked on ${count(w.moved.length, "project")}`, w.steps ? `${count(w.steps, "step")} done` : "", w.minutes >= 5 ? aboutTime(w.minutes) : ""].filter(Boolean).join(" · ") + "."
    : "A quiet week.";
  const top = w.moved[0]?.steps.length ? ` Most progress: ${w.moved[0].name}.` : "";
  const next = w.suggestion ? ` This week, maybe ${w.suggestion.name}?` : "";
  return { title: "Your week in Apsis", body: `${parts}${top}${next}` };
}
