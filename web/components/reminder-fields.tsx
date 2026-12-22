"use client";
import { useState } from "react";
import { PACES, type Pace, type ReminderPrefs } from "@/lib/nudges";

export const hourLabel = (h: number) => (h === 0 ? "midnight" : h === 12 ? "noon" : `${h % 12} ${h < 12 ? "am" : "pm"}`);
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday first
const PRESETS: { label: string; start: number; end: number }[] = [
  { label: "Mornings", start: 7, end: 12 },
  { label: "Daytime", start: 9, end: 18 },
  { label: "Evenings", start: 17, end: 23 },
  { label: "Late nights", start: 20, end: 2 },
];
const DAY_SETS = { "Every day": [0, 1, 2, 3, 4, 5, 6], Weekdays: [1, 2, 3, 4, 5], Weekends: [0, 6] };
const QUIET = [3, 5, 7, 10, 14, 21, 30];

const choice = "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-3.5 transition-colors hover:border-muted has-[:checked]:border-ink has-[:checked]:font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-far";
const label = "text-[15px] font-medium";

/** When you code: a few common hours as shortcuts, the exact hours, and which days. */
export function HoursFields({ prefs }: { prefs: ReminderPrefs }) {
  const [start, setStart] = useState(prefs.start);
  const [end, setEnd] = useState(prefs.end);
  const [days, setDays] = useState(new Set(prefs.days));
  const same = (set: number[]) => set.length === days.size && set.every((d) => days.has(d));
  const hours = Array.from({ length: 24 }, (_, h) => h);
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Common hours">
        {PRESETS.map((p) => (
          <button key={p.label} type="button" className="chip" aria-current={start === p.start && end === p.end ? "page" : undefined}
            onClick={() => { setStart(p.start); setEnd(p.end); }}>
            {p.label} <span className="text-[13px] text-muted">{hourLabel(p.start)}–{hourLabel(p.end)}</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
        <label className={`grid gap-1.5 ${label}`}>From
          <select name="start" value={start} onChange={(e) => setStart(Number(e.target.value))} className="field font-normal">
            {hours.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
          </select>
        </label>
        <label className={`grid gap-1.5 ${label}`}>Until
          <select name="end" value={end} onChange={(e) => setEnd(Number(e.target.value))} className="field font-normal">
            {hours.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
          </select>
        </label>
      </div>
      <fieldset className="grid gap-2.5">
        <legend className={`${label} mb-2.5`}>On these days</legend>
        <div className="flex flex-wrap gap-2">
          {Object.entries(DAY_SETS).map(([name, set]) => (
            <button key={name} type="button" className="chip" aria-current={same(set) ? "page" : undefined} onClick={() => setDays(new Set(set))}>{name}</button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {ORDER.map((d) => (
            <label key={d} className={`${choice} min-w-14 justify-center px-3`}>
              <input type="checkbox" name="days" value={d} checked={days.has(d)} className="sr-only"
                onChange={(e) => setDays((s) => { const n = new Set(s); if (e.target.checked) n.add(d); else n.delete(d); return n; })} />
              <span aria-hidden>{DAY_NAMES[d].slice(0, 3)}</span><span className="sr-only">{DAY_NAMES[d]}</span>
            </label>
          ))}
        </div>
        {days.size === 0 && <p role="alert" className="text-[15px] text-danger">Pick at least one day.</p>}
      </fieldset>
    </div>
  );
}

/** How persistent Apsis is, and how long a project can rest before the first reminder. */
export function PaceFields({ prefs, afterNote }: { prefs: ReminderPrefs; afterNote: string }) {
  return (
    <div className="grid gap-6">
      <fieldset className="grid gap-2">
        <legend className="sr-only">How often</legend>
        {(Object.entries(PACES) as [Pace, (typeof PACES)[Pace]][]).map(([id, p]) => (
          <label key={id} className={`${choice} py-2.5`}>
            <input type="radio" name="pace" value={id} defaultChecked={prefs.pace === id} className="accent-[var(--ink)]" />
            <span><span className="block">{p.label}</span><span className="block text-[14px] font-normal text-muted">{p.hint}</span></span>
          </label>
        ))}
      </fieldset>
      <label className={`grid max-w-sm gap-1.5 ${label}`}>Start reminding once a project has been quiet for
        <select name="after_days" defaultValue={prefs.after_days} className="field font-normal">
          {[...new Set([...QUIET, prefs.after_days])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{d} days</option>)}
        </select>
        <span className="text-[14px] font-normal text-muted">{afterNote}</span>
      </label>
    </div>
  );
}

export function WeeklyField({ prefs }: { prefs: ReminderPrefs }) {
  return (
    <label className={`grid max-w-sm gap-1.5 ${label}`}>Weekly summary
      <select name="weekly_day" defaultValue={prefs.weekly_day ?? "none"} className="field font-normal">
        <option value="none">Don’t send one</option>
        {ORDER.map((d) => <option key={d} value={d}>{DAY_NAMES[d]}s, at the start of my hours</option>)}
      </select>
    </label>
  );
}

export function TimezoneField({ timezone, zones }: { timezone: string; zones: string[] }) {
  return (
    <label className={`grid max-w-sm min-w-0 gap-1.5 ${label}`}>Timezone
      <select name="timezone" defaultValue={timezone} className="field font-normal">
        {zones.map((z) => <option key={z} value={z}>{z.replaceAll("_", " ")}</option>)}
      </select>
    </label>
  );
}
