import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { changeProject, deleteProject, letGo, logWork, removeIdea, removePicture, setBlocker, shareProject } from "@/app/actions";
import { CopyCommand } from "@/components/copy-command";
import { appUrl } from "@/lib/env";
import { IdeaForm } from "@/components/idea-form";
import { ProgressChart } from "@/components/progress-chart";
import { ResumeButton } from "@/components/resume-button";
import { ToolTags } from "@/components/tool-tags";
import { Shell } from "@/components/shell";
import { isUuid } from "@/lib/apsis-md";
import { requireUser } from "@/lib/firebase";
import { resumePrompt } from "@/lib/resume";
import { scopeCreep, scopeLine } from "@/lib/scope";
import { getProfile, getProject, listEvents, listTime, toolSightings } from "@/lib/store";
import { mergeTools } from "@/lib/tools";
import { aboutTime, sumSince } from "@/lib/time";
import { localTime, MAX_REMINDERS, SLOTS } from "@/lib/nudges";
import { Check, PlanList, ProgressBar } from "@/components/plan-list";
import type { ActivityEvent } from "@/lib/types";
import { drift, isSnoozed, progress, quietFor, readyToLetGo, requestTime, temperature } from "@/lib/view";

const host = (url: string) => { try { return new URL(url).host.replace(/^www\./, ""); } catch { return url; } };
const ago = (iso: string, now: Date) => {
  const h = Math.floor((now.getTime() - Date.parse(iso)) / 3_600_000);
  return h < 1 ? "just now" : h < 24 ? `${h}h ago` : quietFor(iso, now) + " ago";
};

/** Green tick or red cross with a word, so state never rests on colour alone. */
function StatusDot({ ok }: { ok: boolean | null }) {
  if (ok === null) return <span className="size-2.5 rounded-full border border-muted" aria-hidden />;
  return (
    <svg viewBox="0 0 16 16" className="size-4" role="img" aria-label={ok ? "Working" : "Failing"}>
      <circle cx="8" cy="8" r="7.5" fill={ok ? "var(--good)" : "var(--danger)"} />
      <path d={ok ? "m4.8 8.2 2.1 2.1 4.3-4.4" : "m5.5 5.5 5 5m0-5-5 5"} fill="none" stroke="var(--bg)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}


/** Events grouped by local day, newest first. */
function byDay(events: ActivityEvent[], timeZone: string) {
  const key = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const days = new Map<string, ActivityEvent[]>();
  for (const e of events) {
    const k = key.format(new Date(e.occurred_at));
    days.set(k, [...(days.get(k) ?? []), e]);
  }
  return [...days.entries()];
}

export const metadata: Metadata = { title: "Project" };

const PICTURE_NOTES: Record<string, { text: string; error?: true }> = {
  added: { text: "Picture added." },
  missing: { text: "Pick a picture first.", error: true },
  big: { text: "That picture is too big. Pick one under 12 MB.", error: true },
  bad: { text: "That file isn’t a picture Apsis can use, or this project already has 30. Try a JPEG, PNG or WebP.", error: true },
  many: { text: "You’ve added a lot of pictures today. Try again tomorrow.", error: true },
};

export default async function Project({ params, searchParams }: PageProps<"/projects/[id]">) {
  const { id } = await params;
  const query = await searchParams;
  const shared = query.idea === "added";
  const pictureNote = typeof query.image === "string" ? PICTURE_NOTES[query.image] : undefined;
  const { uid } = await requireUser(`/projects/${id}`);
  if (!isUuid(id)) notFound();
  const [p, events, profile, time] = await Promise.all([getProject(uid, id), listEvents(uid, id), getProfile(uid), listTime(uid, id)]);
  if (!p) notFound();

  const now = requestTime();
  const change = changeProject.bind(null, id);
  const { items } = p;
  // Projects from before tools were recorded: read them from the history until home fills them in.
  p.tools ??= mergeTools({}, toolSightings(events));
  const { done, total } = progress(items);
  const points = events.filter((e) => e.source === "plan" && e.progress).reverse()
    .map((e) => ({ at: e.occurred_at, done: e.progress!.done, total: e.progress!.total, ticked: e.ticked ?? [] }));
  const long = new Intl.DateTimeFormat("en", { weekday: "short", day: "numeric", month: "short", timeZone: profile.timezone });
  const day = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", timeZone: profile.timezone });
  const snoozed = isSnoozed(p, now);
  const quiet = quietFor(p.last_activity_at, now);
  const state =
    p.status === "paused" ? "Paused, no reminders"
    : p.status === "shipped" ? "Shipped"
    : p.status === "let_go" ? `Let go${p.let_go_at ? ` on ${day.format(new Date(p.let_go_at))}` : ""}`
    : snoozed ? `Snoozed until ${day.format(new Date(p.snoozed_until!))}`
    : p.blocked_on ? `Blocked on ${p.blocked_on}`
    : quiet === "Today" ? "Worked on today" : `Quiet for ${quiet}`;
  const block = setBlocker.bind(null, id);
  const creep = p.status === "active" ? scopeCreep(events, now) : null;
  const minutesOn = new Map(time.map((t) => [t.date, t.minutes]));
  const month = sumSince(time, localTime(profile.timezone, new Date(now.getTime() - 30 * 86_400_000)).date);

  return (
    <Shell>
      <p className="flex items-center gap-2.5 pt-4 text-[15px] text-muted">
        <span className="size-2.5 rounded-full" style={{ background: p.status === "active" ? temperature(drift(p, now)) : "var(--line)" }} aria-hidden />
        {state}
      </p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight break-words sm:text-5xl">{p.name}</h1>
      {p.tools && Object.keys(p.tools).length > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 text-[15px] text-muted">
          Built with <ToolTags tools={p.tools} max={8} className="text-ink" />
        </p>
      )}
      {p.goal && <p className="mt-4 max-w-[60ch] text-lg whitespace-pre-line text-muted">{p.goal}</p>}
      {(p.links?.length || p.build) ? (
        <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[15px]">
          {p.live_url && (
            <li className="flex items-center gap-2">
              <StatusDot ok={p.live_check?.ok ?? null} />
              <a className="link" href={p.live_url} rel="noreferrer nofollow" target="_blank">{host(p.live_url)}</a>
              <span className="text-muted">
                {!p.live_check ? "not checked yet" : p.live_check.ok ? `up · checked ${ago(p.live_check.at, now)}`
                  : `down: ${p.live_check.status ? `answered ${p.live_check.status}` : p.live_check.error?.toLowerCase()} · ${ago(p.live_check.at, now)}`}
              </span>
            </li>
          )}
          {p.links?.filter((l) => l.url !== p.live_url).map((l) => (
            <li key={l.url}><a className="link" href={l.url} rel="noreferrer nofollow" target="_blank">{l.label ?? host(l.url)}</a></li>
          ))}
          {p.build && (
            <li className="flex items-center gap-2">
              <StatusDot ok={p.build.ok} />
              <a className="link" href={p.build.url} rel="noreferrer nofollow" target="_blank">{p.build.name}</a>
              <span className="text-muted">{p.build.ok ? "passed" : p.build.conclusion.replace(/_/g, " ")} · {ago(p.build.at, now)}</span>
            </li>
          )}
        </ul>
      ) : null}

      {readyToLetGo(p, now) && (
        <section className="mt-8 rounded-xl border border-line p-5 sm:p-6" aria-labelledby="decide">
          <h2 id="decide" className="text-xl font-semibold">Keep it, or let it go?</h2>
          <p className="mt-1 max-w-[60ch] text-muted">
            {p.name} has been quiet for {quiet}, so reminders have stopped. Letting a project go on purpose is better than leaving it to drift. You can always bring it back.
          </p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <form action={change}><button className="btn" name="do" value="keep">Keep it, ask in a month</button></form>
            <form action={change}><button className="btn" name="do" value="paused">Pause it</button></form>
          </div>
          <form action={letGo.bind(null, id)} className="mt-4 grid max-w-md gap-1.5">
            <label htmlFor="note" className="text-[15px] font-medium">Why let it go? (optional)</label>
            <input id="note" name="note" maxLength={300} placeholder="e.g. Learned what I wanted; someone built it better" className="field" />
            <button className="btn btn-primary justify-self-start">Let it go</button>
          </form>
        </section>
      )}
      {p.status === "let_go" && (
        <section className="mt-8 rounded-xl border border-line p-5 sm:p-6">
          <h2 className="text-xl font-semibold">You let this one go</h2>
          {p.let_go_note && <p className="mt-1 max-w-[60ch] break-words text-muted">“{p.let_go_note}”</p>}
          <p className="mt-1 max-w-[60ch] text-[15px] text-muted">No reminders. Working on it in your coding tool brings it back automatically.</p>
          <form action={change} className="mt-4"><button className="btn" name="do" value="active">Bring it back</button></form>
        </section>
      )}

      <section className="mt-8 rounded-xl bg-surface p-5 sm:p-6">
        <h2 className="text-[15px] font-semibold text-muted">Next</h2>
        <p className="mt-1 max-w-[50ch] text-xl font-medium whitespace-pre-line">{p.next_step ?? "No next step written yet."}</p>
        {p.blocked_on && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3">
            <p className="min-w-0 break-words">
              <span className="text-muted">Blocked on</span> <span className="font-medium">{p.blocked_on}</span>
              {p.blocked_since && <span className="text-muted"> since {day.format(new Date(p.blocked_since))}</span>}
            </p>
            <form action={block}><input type="hidden" name="blocked_on" value="" /><button className="btn">It’s unblocked</button></form>
          </div>
        )}
        <ResumeButton prompt={resumePrompt(p, events)} />
      </section>

      <div className="mt-6 flex flex-wrap gap-2.5">
        <form action={logWork.bind(null, id)}><button className="btn">I worked on this</button></form>
        <form action={change} className="flex flex-wrap gap-2.5">
          {p.status === "active" && <button className="btn" name="do" value={snoozed ? "unsnooze" : "snooze"}>{snoozed ? "End snooze" : "Snooze 7 days"}</button>}
          {p.status === "active" && <button className="btn" name="do" value="paused">Pause</button>}
          {p.status !== "active" && p.status !== "let_go" && <button className="btn" name="do" value="active">Make active</button>}
          {p.status !== "shipped" && <button className="btn" name="do" value="shipped">Mark as shipped</button>}
        </form>
      </div>
      {!p.blocked_on && p.status === "active" && (
        <details className="mt-3">
          <summary className="link inline-flex min-h-11 list-none items-center text-[15px]">Stuck on something?</summary>
          <form action={block} className="mt-2 grid max-w-md gap-1.5">
            <label htmlFor="blocked_on" className="text-[15px] font-medium">What is it waiting on?</label>
            <div className="flex gap-2.5">
              <input id="blocked_on" name="blocked_on" required maxLength={200} placeholder="e.g. Stripe account approval" className="field" />
              <button className="btn shrink-0">Save</button>
            </div>
            <p className="text-[13px] text-muted">Reminders will ask whether it’s still blocked instead of nudging you to work on it.</p>
          </form>
        </details>
      )}

      <section className="mt-12">
        <div className="flex items-baseline justify-between">
          <h2 className="text-2xl font-semibold">Plan</h2>
          {total > 0 && <span className="text-[15px] tabular-nums text-muted">{done} of {total} steps done</span>}
        </div>
        {items.length ? (
          <>
            <ProgressBar done={done} total={total} />
            {creep && (
              <p className="mt-4 rounded-lg border border-line p-3 text-[15px]">
                <span className="font-medium">Scope check:</span> {scopeLine(creep)}
              </p>
            )}
            <PlanList items={items} />
            {points.length > 1 && <ProgressChart points={points} now={now.toISOString()} timeZone={profile.timezone} />}
            <p className="mt-5 text-[13px] text-muted">This comes from APSIS.md in the project. Edit it there, or ask your coding AI to.</p>
          </>
        ) : (
          <p className="mt-3 max-w-[60ch] text-muted">No plan yet. Open this project in Claude Code or Antigravity and ask it to track the project with Apsis. Its plan will show up here.</p>
        )}
      </section>

      <section className="mt-12" id="ideas">
        <h2 className="text-2xl font-semibold">Ideas</h2>
        {shared && <p role="status" className="mt-2 font-medium">Idea added.</p>}
        {pictureNote && <p role={pictureNote.error ? "alert" : "status"} className={`mt-2 font-medium ${pictureNote.error ? "text-danger" : ""}`}>{pictureNote.text}</p>}
        <p className="mt-1 max-w-[60ch] text-[15px] text-muted">Jot one down here, or share a link, text or screenshot to Apsis from any app on your phone. It goes into APSIS.md the next time you open this project in your coding tool.</p>
        <IdeaForm projectId={id} />
        <details className="mt-3">
          <summary className="cursor-pointer text-[15px] text-muted">Add a picture</summary>
          <form action="/api/images" method="post" encType="multipart/form-data" className="mt-2 grid max-w-xl gap-2">
            <input type="hidden" name="project" value={id} />
            <input type="file" name="image" accept="image/*" required aria-label="Picture" className="text-[15px]" />
            <input name="note" maxLength={400} placeholder="What it’s about (optional)" aria-label="Note" autoComplete="off" className="field" />
            <button className="btn w-fit">Upload</button>
            <p className="text-[13px] text-muted">Up to 12 MB. Apsis shrinks it and removes location and camera details. Only you can see it.</p>
          </form>
        </details>
        {p.images?.length ? (
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {p.images.map((img) => (
              <li key={img.id} id={`image-${img.id}`} className="min-w-0 scroll-mt-24">
                <a href={`/api/images/${id}/${img.id}`} target="_blank" rel="noopener">
                  {/* eslint-disable-next-line @next/next/no-img-element -- private, served only to its owner */}
                  <img src={`/api/images/${id}/${img.id}`} alt={img.text || "A picture saved with this project"} width={img.width} height={img.height} loading="lazy" className="aspect-[4/3] w-full rounded-lg border border-line object-cover" />
                </a>
                <div className="mt-1 flex items-start justify-between gap-2">
                  <span className="min-w-0 text-[15px] [overflow-wrap:anywhere]">{img.text}</span>
                  <form action={removePicture.bind(null, id, img.id)}><button className="link min-h-11 shrink-0 text-[13px] text-muted sm:min-h-0">Remove</button></form>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {(p.inbox?.length || p.ideas?.length) ? (
          <ul className="mt-4 grid gap-2.5">
            {p.inbox?.map((i) => (
              <li key={i.id} className="flex items-start justify-between gap-3">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {i.text}
                  <span className="block text-[13px] text-muted">Waiting for your next session</span>
                </span>
                <form action={removeIdea.bind(null, id, i.id)}><button className="link min-h-11 shrink-0 text-[15px] text-muted sm:min-h-0">Remove</button></form>
              </li>
            ))}
            {p.ideas?.map((t, k) => <li key={k} className="min-w-0 break-words">{t}</li>)}
          </ul>
        ) : null}
      </section>

      <section className="mt-12">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h2 className="text-2xl font-semibold">Sessions</h2>
          {month > 0 && <span className="text-[15px] text-muted">{aboutTime(month).replace(/^about/, "About")} in the last 30 days</span>}
        </div>
        {events.length ? (
          <ol className="mt-3 divide-y divide-line">
            {byDay(events, profile.timezone).map(([d, list]) => {
              const logs = list.filter((e) => e.source === "log");
              const ticked = list.flatMap((e) => (e.source === "plan" ? e.ticked ?? [] : []));
              const plans = list.filter((e) => e.source === "plan" && !e.ticked?.length);
              const commits = list.filter((e) => e.source === "commit");
              const worked = logs.length ? [] : list.filter((e) => ["claude-code", "antigravity", "manual"].includes(e.source));
              return (
                <li key={d} className="grid gap-x-4 gap-y-1.5 py-4 sm:grid-cols-[7rem_1fr]">
                  <p className="text-[15px] text-muted">
                    <time dateTime={d}>{long.format(new Date(list[0].occurred_at))}</time>
                    {minutesOn.has(d) && <span className="block text-[13px]">{aboutTime(minutesOn.get(d)!)}</span>}
                  </p>
                  <div className="grid min-w-0 gap-2">
                    {logs.map((e) => (
                      <p key={e.key} className="break-words">
                        {e.summary}
                        {e.tool && <span className="ml-2 text-[13px] whitespace-nowrap text-muted">{e.tool}</span>}
                      </p>
                    ))}
                    {worked.map((e) => <p key={e.key} className="break-words">{e.summary}</p>)}
                    {ticked.length > 0 && (
                      <ul className="grid gap-1 text-[15px]">
                        {ticked.map((t, k) => (
                          <li key={k} className="grid grid-cols-[1rem_1fr] gap-2.5"><Check done small /><span className="min-w-0 break-words">{t}</span></li>
                        ))}
                      </ul>
                    )}
                    {plans.map((e) => <p key={e.key} className="text-[15px] text-muted">{e.summary}</p>)}
                    {commits.length > 0 && (
                      <details className="text-[15px] text-muted">
                        <summary className="cursor-pointer">{commits.length === 1 ? "1 commit" : `${commits.length} commits`}</summary>
                        <ul className="mt-1 grid gap-0.5 pl-4">{commits.map((e) => <li key={e.key} className="break-words">{e.summary}</li>)}</ul>
                      </details>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        ) : <p className="mt-3 text-muted">Nothing recorded yet. Sessions in Claude Code or Antigravity show up here, with what each one changed.</p>}
      </section>

      <section className="mt-12 grid gap-6 border-t border-line pt-6">
        <form action={change} aria-labelledby="reminders" className="grid gap-4" key={`${p.nudge_after_days}${p.remind_every_days}${p.remind_slot}${p.reminders_off}`}>
          <input type="hidden" name="do" value="remind" />
          <h2 id="reminders" className="text-[15px] font-medium">Reminders for {p.name}</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="grid gap-1.5 text-[15px]">First, after this many quiet days
              <input name="days" type="number" min={1} max={365} required defaultValue={p.nudge_after_days} className="field" />
            </label>
            <label className="grid gap-1.5 text-[15px]">Then, while it stays quiet
              <select name="every" defaultValue={p.remind_every_days ?? ""} className="field">
                <option value="">Every {p.nudge_after_days} days</option>
                {[2, 4, 7, 14].filter((d) => d !== p.nudge_after_days).map((d) => <option key={d} value={d}>{d === 7 ? "Every week" : d === 14 ? "Every 2 weeks" : `Every ${d} days`}</option>)}
              </select>
            </label>
            <label className="grid gap-1.5 text-[15px]">Time of day
              <select name="slot" defaultValue={p.remind_slot ?? "any"} className="field">
                {Object.entries(SLOTS).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
              </select>
            </label>
          </div>
          <label className="flex min-h-11 items-center gap-2.5 text-[15px]">
            <input type="checkbox" name="off" defaultChecked={!!p.reminders_off} className="size-4 accent-[var(--ink)]" /> No reminders for this project
          </label>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button className="btn">Save reminders</button>
            <span className="text-[14px] text-muted">After {MAX_REMINDERS} reminders without any work, Apsis asks whether to pause it, then stops.</span>
          </div>
        </form>
        <section aria-labelledby="share" className="grid gap-2">
          <h2 id="share" className="text-[15px] font-medium">Public progress page</h2>
          {p.share_id ? (
            <>
              <p className="max-w-[60ch] text-[15px] text-muted">Anyone with this link can see the name, goal, plan, progress chart, session notes and live link. Ideas, blockers, the repository, commits and time stay private.</p>
              <CopyCommand text={`${appUrl()}/p/${p.share_id}`} label="Copy link" />
              <div className="flex flex-wrap gap-2.5">
                <a className="btn" href={`/p/${p.share_id}`} target="_blank">Open it</a>
                <form action={shareProject.bind(null, id, true)}><button className="btn">New link</button></form>
                <form action={shareProject.bind(null, id, false)}><button className="btn">Turn off</button></form>
              </div>
            </>
          ) : (
            <>
              <p className="max-w-[60ch] text-[15px] text-muted">Off. Turn it on to get a private link to share: it shows the plan and progress, never ideas, blockers or code.</p>
              <form action={shareProject.bind(null, id, true)}><button className="btn">Turn on</button></form>
            </>
          )}
        </section>
        {p.repo_url && (
          <p className="text-[15px] break-all text-muted">Repository: {p.repo_url.startsWith("github.com/") ? <a className="link" href={`https://${p.repo_url}`}>{p.repo_url}</a> : p.repo_url}</p>
        )}
        <details>
          <summary className="link inline-flex min-h-11 list-none items-center text-[15px]">Delete from Apsis</summary>
          <form action={deleteProject.bind(null, id)} className="mt-2">
            <p className="mb-3 max-w-[55ch] text-[15px] text-muted">This removes its plan and history here. Your code and APSIS.md stay where they are.</p>
            <button className="btn text-danger">Delete {p.name}</button>
          </form>
        </details>
      </section>
    </Shell>
  );
}
