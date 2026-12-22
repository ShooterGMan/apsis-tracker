import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PlanList, ProgressBar } from "@/components/plan-list";
import { ProgressChart } from "@/components/progress-chart";
import { Mark } from "@/components/shell";
import { getShared } from "@/lib/store";
import { progress, quietFor, requestTime } from "@/lib/view";

const shared = cache(getShared);

export async function generateMetadata({ params }: PageProps<"/p/[share]">): Promise<Metadata> {
  const s = await shared((await params).share);
  return { title: s ? `${s.name} progress` : "Not found", robots: { index: false, follow: false } };
}

/** A project's public progress page. Anyone with the link can see it, until the owner turns it off. */
export default async function SharedProject({ params }: PageProps<"/p/[share]">) {
  const s = await shared((await params).share);
  if (!s) notFound();
  const now = requestTime();
  const { done, total } = progress(s.items);
  const day = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", timeZone: s.timezone });
  const points = s.events.filter((e) => e.source === "plan" && e.progress).reverse()
    .map((e) => ({ at: e.occurred_at, done: e.progress!.done, total: e.progress!.total, ticked: e.ticked }));
  const logs = s.events.filter((e) => e.source === "log").slice(0, 20);
  const quiet = quietFor(s.last_activity_at, now);

  return (
    <div className="mx-auto max-w-3xl px-5 pb-20 sm:px-8">
      <main className="pt-10">
        <p className="text-[15px] text-muted">
          {s.status === "shipped" ? "Shipped" : s.status === "let_go" ? "No longer in progress" : quiet === "Today" ? "Worked on today" : `Last worked on ${quiet} ago`}
        </p>
        <h1 className="mt-2 text-4xl font-semibold tracking-tight break-words sm:text-5xl">{s.name}</h1>
        {s.goal && <p className="mt-4 max-w-[60ch] text-lg whitespace-pre-line text-muted">{s.goal}</p>}
        {s.live_url && <p className="mt-4 text-[15px]"><a className="link" href={s.live_url} rel="noreferrer nofollow">See it live</a></p>}

        {total > 0 && (
          <section className="mt-10">
            <div className="flex items-baseline justify-between">
              <h2 className="text-2xl font-semibold">Plan</h2>
              <span className="text-[15px] tabular-nums text-muted">{done} of {total} steps done</span>
            </div>
            <ProgressBar done={done} total={total} />
            <PlanList items={s.items} />
            {points.length > 1 && <ProgressChart points={points} now={now.toISOString()} timeZone={s.timezone} />}
          </section>
        )}

        {logs.length > 0 && (
          <section className="mt-12">
            <h2 className="text-2xl font-semibold">Recent work</h2>
            <ol className="mt-3 divide-y divide-line">
              {logs.map((e) => (
                <li key={e.key} className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[7rem_1fr]">
                  <time dateTime={e.occurred_at} className="text-[15px] text-muted">{day.format(new Date(e.occurred_at))}</time>
                  <p className="min-w-0 break-words">{e.summary}</p>
                </li>
              ))}
            </ol>
          </section>
        )}
      </main>
      <footer className="mt-16 flex items-center gap-2 text-[13px] text-muted">
        <Mark className="size-5" /> Progress tracked with Apsis
      </footer>
    </div>
  );
}
