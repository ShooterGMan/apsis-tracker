"use client";
import { useActionState } from "react";
import { saveReminders } from "@/app/actions";
import type { ReminderPrefs } from "@/lib/nudges";
import { HoursFields, PaceFields, TimezoneField, WeeklyField } from "./reminder-fields";

export function ReminderForm({ prefs, timezone, zones }: { prefs: ReminderPrefs; timezone: string; zones: string[] }) {
  const [message, action, pending] = useActionState(saveReminders, null);
  return (
    <form action={action} className="mt-5 grid gap-8">
      {/* Remount with saved values: React resets forms to their defaults after an action. */}
      <div key={JSON.stringify(prefs) + timezone} className="grid gap-8">
        <section className="grid gap-3"><h3 className="font-medium">When you code</h3><HoursFields prefs={prefs} /></section>
        <section className="grid gap-3"><h3 className="font-medium">How often</h3>
          <PaceFields prefs={prefs} afterNote="For projects you add from now on. Each project can change it on its own page." />
        </section>
        <WeeklyField prefs={prefs} />
        <TimezoneField timezone={timezone} zones={zones} />
      </div>
      <div className="flex items-center gap-4">
        <button className="btn btn-primary" disabled={pending}>Save reminders</button>
        {message && <span role="status" className="text-[15px]">{message}</span>}
      </div>
    </form>
  );
}
