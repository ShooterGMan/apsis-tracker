import "server-only";
import { DAY, localTime } from "./nudges";
import { listEvents, listProjects, listTime } from "./store";
import type { Profile } from "./types";
import { weekSummary } from "./week";

/** The last seven days for one person, from their projects, events and time. */
export async function loadWeek(uid: string, profile: Pick<Profile, "timezone">, now: Date) {
  const projects = (await listProjects(uid)).filter((p) => p.status !== "let_go");
  const [events, time] = await Promise.all([
    Promise.all(projects.map((p) => listEvents(uid, p.id, 100))),
    Promise.all(projects.map((p) => listTime(uid, p.id, 8))),
  ]);
  const since = localTime(profile.timezone, new Date(now.getTime() - 7 * DAY)).date;
  return weekSummary(projects,
    Object.fromEntries(projects.map((p, i) => [p.id, events[i]])),
    Object.fromEntries(projects.map((p, i) => [p.id, time[i].filter((d) => d.date > since).reduce((n, d) => n + d.minutes, 0)])),
    now);
}
