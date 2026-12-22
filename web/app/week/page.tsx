import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "@/components/plan-list";
import { Shell } from "@/components/shell";
import { requireUser } from "@/lib/firebase";
import { getProfile } from "@/lib/store";
import { aboutTime } from "@/lib/time";
import { requestTime } from "@/lib/view";
import { loadWeek } from "@/lib/week-data";

export const metadata: Metadata = { title: "This week" };

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The last seven days: the same summary the weekly notification links to, any day of the week. */
export default async function Week() {
  const { uid } = await requireUser("/week");
  const profile = await getProfile(uid);
  const now = requestTime();
  const w = await loadWeek(uid, profile, now);
  const range = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: profile.timezone });

  return (
    <Shell>
      <p className="pt-4 text-[15px] text-muted">{range.format(new Date(w.since))} – {range.format(now)}</p>
      <h1 className="mt-1 text-4xl font-semibold tracking-tight">
        {w.moved.length ? `You worked on ${count(w.moved.length, "project")}.` : "A quiet week."}
      </h1>
      {(w.steps > 0 || w.minutes >= 5) && (
        <p className="mt-3 text-lg text-muted">{[w.steps ? `${count(w.steps, "step")} done` : "", w.minutes >= 5 ? `${aboutTime(w.minutes)} of work` : ""].filter(Boolean).join(" · ")}</p>
      )}

      {w.suggestion && (
        <section className="mt-8 rounded-xl border border-line bg-surface p-5">
          <h2 className="text-[15px] font-medium text-muted">For the week ahead</h2>
          <p className="mt-1 text-xl font-semibold"><Link className="link" href={`/projects/${w.suggestion.id}`}>{w.suggestion.name}</Link></p>
          <p className="mt-1">Next: {w.suggestion.next_step}</p>
        </section>
      )}

      {w.moved.length > 0 && (
        <section className="mt-10">
          <h2 className="text-xl font-semibold">What moved</h2>
          <ul className="mt-2 divide-y divide-line">
            {w.moved.map((m) => (
              <li key={m.id} className="py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <Link href={`/projects/${m.id}`} className="link font-medium">{m.name}</Link>
                  <span className="text-[15px] text-muted">
                    {[m.steps.length ? count(m.steps.length, "step") : "", m.sessions ? count(m.sessions, "day") + " of work" : "", m.minutes >= 5 ? aboutTime(m.minutes) : ""].filter(Boolean).join(" · ") || "Worked on"}
                  </span>
                </div>
                {m.steps.length > 0 && (
                  <ul className="mt-2 grid gap-1 text-[15px]">
                    {m.steps.slice(0, 8).map((s) => <li key={s} className="grid grid-cols-[1rem_1fr] gap-2.5"><Check done small /><span className="min-w-0 break-words">{s}</span></li>)}
                    {m.steps.length > 8 && <li className="pl-6.5 text-muted">and {m.steps.length - 8} more</li>}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {w.quiet.length > 0 && (
        <section className="mt-10">
          <h2 className="text-xl font-semibold">Gone quiet</h2>
          <ul className="mt-2 divide-y divide-line">
            {w.quiet.map((q) => (
              <li key={q.id} className="flex items-baseline justify-between gap-4 py-3">
                <Link href={`/projects/${q.id}`} className="link">{q.name}</Link>
                <span className="text-[15px] text-muted">{count(q.days, "day")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Shell>
  );
}
