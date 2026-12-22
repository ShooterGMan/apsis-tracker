// When to remind, about which project, and what to say. Pure functions, so they're easy to test.
// A reminder is about one project, sent at a random moment inside the hours the person codes,
// as often as their chosen pace allows, so messages never arrive in a batch.

export const DAY = 86_400_000;
const HOUR = 3_600_000;
/** How often the scheduled job runs. Chances are spread over the runs left in the day. */
export const TICK_MINUTES = 15;
/** The last reminder of a quiet spell asks whether to pause the project; after it, reminders stop. */
export const MAX_REMINDERS = 4;

export type Pace = "gentle" | "steady" | "persistent";
export const PACES: Record<Pace, { label: string; hint: string; perDay: number; gapHours: number }> = {
  gentle: { label: "Gentle", hint: "One reminder every couple of days at most", perDay: 1, gapHours: 44 },
  steady: { label: "Steady", hint: "At most one a day", perDay: 1, gapHours: 12 },
  persistent: { label: "Persistent", hint: "Up to three a day, a few hours apart", perDay: 3, gapHours: 3 },
};

export type Slot = "any" | "morning" | "afternoon" | "evening";
export const SLOTS: Record<Slot, { label: string; from: number; to: number }> = {
  any: { label: "Any time in my hours", from: 0, to: 24 },
  morning: { label: "Mornings", from: 5, to: 12 },
  afternoon: { label: "Afternoons", from: 12, to: 17 },
  evening: { label: "Evenings", from: 17, to: 24 },
};

/** When the person codes and how often they want to hear from Apsis. Hours are local; end before start wraps past midnight. */
export type ReminderPrefs = {
  start: number; end: number;
  /** Days of the week reminders may come, 0 = Sunday. */
  days: number[];
  pace: Pace;
  /** Day of the week for the weekly summary, or null for none. */
  weekly_day: number | null;
  /** Quiet days before a new project's first reminder. */
  after_days: number;
};
export const DEFAULT_PREFS: ReminderPrefs = { start: 9, end: 21, days: [0, 1, 2, 3, 4, 5, 6], pace: "steady", weekly_day: 0, after_days: 7 };

/** Fills in anything missing. People who signed up before these settings existed keep the hour they picked as their start. */
export const prefsOf = (profile: { reminders?: Partial<ReminderPrefs> | null; nudge_hour?: number }): ReminderPrefs =>
  ({ ...DEFAULT_PREFS, ...(profile.nudge_hour !== undefined && { start: profile.nudge_hour }), ...profile.reminders });

export const daysSince = (iso: string, now: Date) =>
  Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / DAY));

export type LocalTime = { date: string; hour: number; minute: number; weekday: number };

/** The user's local date, time and day of the week. Falls back to UTC if the stored timezone is unknown. */
export function localTime(timezone: string, now: Date): LocalTime {
  const format = (timeZone: string) =>
    Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short",
      }).formatToParts(now).map((p) => [p.type, p.value]),
    );
  let p;
  try { p = format(timezone); } catch { p = format("UTC"); }
  return {
    date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday),
  };
}

const windowHours = (p: ReminderPrefs) => (p.end - p.start + 24) % 24 || 24;

/**
 * The coding session the moment falls in, named by the date it started on, or null outside the person's hours.
 * A window like 8 pm to 2 am belongs to the day it started, so 1 am Saturday counts as Friday.
 */
export function sessionAt(prefs: ReminderPrefs, timezone: string, now: Date) {
  const t = localTime(timezone, now);
  const into = ((t.hour - prefs.start + 24) % 24) * 60 + t.minute;
  if (into >= windowHours(prefs) * 60) return null;
  const began = into > t.hour * 60 + t.minute ? localTime(timezone, new Date(now.getTime() - (t.hour + 1) * HOUR)) : t;
  if (!prefs.days.includes(began.weekday)) return null;
  return { date: began.date, weekday: began.weekday, minutesLeft: windowHours(prefs) * 60 - into, hour: t.hour, minute: t.minute };
}

const slotOpen = (slot: Slot | undefined, hour: number) => {
  const s = SLOTS[slot ?? "any"] ?? SLOTS.any;
  return hour >= s.from && hour < s.to;
};

export type NudgeProject = {
  status: "active" | "paused" | "shipped" | "let_go";
  last_activity_at: string;
  nudge_after_days: number;
  snoozed_until: string | null;
  nudge_stage: number;
  last_nudged_at: string | null;
  /** Days between reminders while it stays quiet. Null means the same as nudge_after_days. */
  remind_every_days?: number | null;
  remind_slot?: Slot;
  reminders_off?: boolean;
};

/**
 * Which reminder of this quiet spell is due (1 to MAX_REMINDERS), or null. The first comes once it has been quiet for
 * nudge_after_days, then one every remind_every_days. A snooze that has run out earns one more.
 */
export function dueReminder(p: NudgeProject, now: Date): number | null {
  if (p.status !== "active" || p.reminders_off) return null;
  const snoozed = p.snoozed_until ? Date.parse(p.snoozed_until) : null;
  if (snoozed !== null && snoozed > now.getTime()) return null;
  if (now.getTime() - Date.parse(p.last_activity_at) < p.nudge_after_days * DAY) return null;

  const last = p.last_nudged_at && p.last_nudged_at > p.last_activity_at ? Date.parse(p.last_nudged_at) : null;
  if (snoozed !== null && (last === null || snoozed > last)) return Math.min(p.nudge_stage + 1, MAX_REMINDERS);
  if (p.nudge_stage >= MAX_REMINDERS) return null;
  const every = p.remind_every_days || p.nudge_after_days;
  if (last !== null && now.getTime() - last < every * DAY - HOUR) return null; // an hour's slack, so it can land at a similar time of day
  return p.nudge_stage + 1;
}

export type SendState = { last_sent_at?: string | null; sent_on?: { date: string; count: number } | null };

/** Whether the pace allows another reminder in this session. */
export function paceAllows(prefs: ReminderPrefs, state: SendState, session: { date: string }, now: Date) {
  const pace = PACES[prefs.pace] ?? PACES.steady;
  const sent = state.sent_on?.date === session.date ? state.sent_on.count : 0;
  if (sent >= pace.perDay) return false;
  return !state.last_sent_at || now.getTime() - Date.parse(state.last_sent_at) >= pace.gapHours * HOUR;
}

/**
 * Picks at most one project to remind about now. Each run has a chance of sending, spread so that the day's
 * reminders land at random moments in the person's hours; the last run of the day always sends if one is due.
 * Projects quiet for longer, relative to their own setting, are more likely to be picked.
 */
export function chooseReminder<T extends NudgeProject>(
  projects: T[], prefs: ReminderPrefs, state: SendState, timezone: string, now: Date, random: () => number = Math.random,
): { project: T; stage: number } | null {
  const session = sessionAt(prefs, timezone, now);
  if (!session || !paceAllows(prefs, state, session, now)) return null;
  const due = projects.flatMap((project) => { const stage = dueReminder(project, now); return stage ? [{ project, stage }] : []; });
  const open = due.filter((d) => slotOpen(d.project.remind_slot, session.hour));
  if (!open.length) return null;

  // Runs left in this session when at least one due project could be reminded, counting this one.
  let runs = 0;
  for (let m = 0; m < session.minutesLeft; m += TICK_MINUTES) {
    const hour = Math.floor((session.hour * 60 + session.minute + m) / 60) % 24;
    if (due.some((d) => slotOpen(d.project.remind_slot, hour))) runs++;
  }
  const pace = PACES[prefs.pace] ?? PACES.steady;
  const left = pace.perDay - (state.sent_on?.date === session.date ? state.sent_on.count : 0);
  if (random() >= Math.min(1, left / Math.max(1, runs))) return null;

  const weight = (p: NudgeProject) => Math.min(6, Math.max(1, (now.getTime() - Date.parse(p.last_activity_at)) / (p.nudge_after_days * DAY)));
  let pick = random() * open.reduce((n, d) => n + weight(d.project), 0);
  for (const d of open) if ((pick -= weight(d.project)) < 0) return d;
  return open[open.length - 1];
}

type TextProject = { name: string; next_step: string | null; last_activity_at: string; blocked_on?: string | null; blocked_since?: string | null };

const firstLine = (s: string, max = 72) => {
  const line = s.split("\n")[0].trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** A short message about one project. The wording varies so reminders don't read like a form letter. */
export function reminderText(p: TextProject, stage: number, now: Date, random: () => number = Math.random) {
  const pickOne = (options: string[]) => options[Math.floor(random() * options.length) % options.length];
  const days = daysSince(p.last_activity_at, now);
  const last = stage >= MAX_REMINDERS;
  if (p.blocked_on) {
    const waited = plural(daysSince(p.blocked_since ?? p.last_activity_at, now), "day");
    const on = firstLine(p.blocked_on, 60);
    return { title: p.name, body: last ? `Waiting on ${on} for ${waited}. Still blocked, or time to pause it?` : `Still waiting on ${on}? It’s been ${waited}.` };
  }
  if (last) return { title: p.name, body: `Quiet for ${plural(days, "day")}. Still on it, or time to pause it?` };
  if (!p.next_step) return { title: p.name, body: pickOne([`Quiet for ${plural(days, "day")}. Open it to set a next step.`, `${plural(days, "day")} since you last worked on it.`]) };
  const next = firstLine(p.next_step);
  return {
    title: p.name,
    body: pickOne([
      `${plural(days, "day")} quiet. Next: ${next}`,
      `Next up: ${next}`,
      `Ready to pick it back up? Next: ${next}`,
      `${plural(days, "day")} since you last worked on it. Next: ${next}`,
    ]),
  };
}
