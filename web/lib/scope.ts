import { DAY } from "./nudges";
import type { ActivityEvent } from "./types";

export const SCOPE_WINDOW_DAYS = 21;

/**
 * Notices a plan that grows much faster than it gets done: at least 4 more steps than three weeks ago,
 * and more than twice as many added as finished. Built from the progress recorded at each plan sync.
 */
export function scopeCreep(events: ActivityEvent[], now: Date) {
  const since = new Date(now.getTime() - SCOPE_WINDOW_DAYS * DAY).toISOString();
  const syncs = events.filter((e) => e.source === "plan" && e.progress).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  if (syncs.length < 2) return null;
  const base = syncs.findLast((e) => e.occurred_at <= since) ?? syncs[0];
  const last = syncs.at(-1)!;
  const added = last.progress!.total - base.progress!.total;
  const finished = Math.max(0, last.progress!.done - base.progress!.done);
  if (added < 4 || added <= 2 * finished) return null;
  const days = Math.max(1, Math.round((now.getTime() - Date.parse(base.occurred_at > since ? base.occurred_at : since)) / DAY));
  return { added, finished, days };
}

export const scopeLine = (s: { added: number; finished: number; days: number }) =>
  `The plan grew by ${s.added} steps in the last ${s.days === 1 ? "day" : `${s.days} days`} while ${s.finished === 1 ? "1 was" : `${s.finished} were`} finished. Worth trimming it, or moving some steps to Ideas?`;
