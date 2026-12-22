"use client";
import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { finishWelcome } from "@/app/actions";
import type { ReminderPrefs } from "@/lib/nudges";
import { PushToggle } from "./push-toggle";
import { HoursFields, PaceFields, WeeklyField } from "./reminder-fields";

const noChange = () => () => {};

const STEPS = [
  { title: "When do you usually code?", text: "Reminders only arrive in these hours, so they come when you could act on them." },
  { title: "How often should Apsis nudge you?", text: "Each reminder is about one quiet project, picked at random. Nothing arrives in a batch." },
  { title: "A look back each week", text: "One short message: what moved, what went quiet, and a suggestion for the week ahead." },
  { title: "Turn on notifications", text: "Reminders arrive as notifications on this device. You can turn them on later in Settings." },
];

export function WelcomeForm({ prefs, vapidKey }: { prefs: ReminderPrefs; vapidKey: string }) {
  const [step, setStep] = useState(0);
  const [error, action, pending] = useActionState(finishWelcome, null);
  const heading = useRef<HTMLHeadingElement>(null);
  // The browser's timezone; the server can't know it, so it renders UTC until the page is running.
  const timezone = useSyncExternalStore(noChange, () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", () => "UTC");
  useEffect(() => { if (step) heading.current?.focus(); }, [step]);
  const last = step === STEPS.length - 1;

  return (
    <form action={action} className="grid gap-8">
      <div>
        <p className="text-[15px] text-muted">Step {step + 1} of {STEPS.length}</p>
        <div className="mt-2 flex gap-1.5" aria-hidden>
          {STEPS.map((_, i) => <span key={i} className={`h-1 flex-1 rounded-full ${i <= step ? "bg-near" : "bg-line"}`} />)}
        </div>
        <h1 ref={heading} tabIndex={-1} className="mt-6 text-3xl font-semibold tracking-tight outline-none sm:text-4xl">{STEPS[step].title}</h1>
        <p className="mt-2 max-w-[55ch] text-muted">{STEPS[step].text}</p>
      </div>

      {/* Every step stays in the form, hidden, so all the answers are sent at the end. */}
      <div hidden={step !== 0}><HoursFields prefs={prefs} /></div>
      <div hidden={step !== 1}><PaceFields prefs={prefs} afterNote="You can change it for any project later." /></div>
      <div hidden={step !== 2}><WeeklyField prefs={prefs} /></div>
      <div hidden={step !== 3} className="-mt-6"><PushToggle vapidKey={vapidKey} /></div>
      <input type="hidden" name="timezone" value={timezone} />

      <div className="flex flex-wrap items-center gap-3">
        {step > 0 && <button type="button" className="btn" onClick={() => setStep(step - 1)}>Back</button>}
        {/* Separate keys: reusing one button would turn Next into a submit button mid-click and send the form early. */}
        {last
          ? <button key="finish" className="btn btn-primary" disabled={pending}>Finish</button>
          : <button key="next" type="button" className="btn btn-primary" onClick={() => setStep(step + 1)}>Next</button>}
        {step === 0 && <span className="text-[15px] text-muted">Timezone: {timezone.replaceAll("_", " ")}</span>}
      </div>
      {error && <p role="alert" className="text-danger">{error}</p>}
    </form>
  );
}
