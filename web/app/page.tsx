import Link from "next/link";
import { AddProject } from "@/components/add-project";
import { CopyCommand } from "@/components/copy-command";
import { Orbit } from "@/components/orbit";
import { ProjectRow } from "@/components/project-row";
import { ToolTag } from "@/components/tool-tags";
import { Shell } from "@/components/shell";
import { requireUser } from "@/lib/firebase";
import { connectCommand } from "@/lib/connect";
import { getProfile, listProjects } from "@/lib/store";
import { todaysPick } from "@/lib/today";
import { redirect } from "next/navigation";
import { toolInfo, toolsByRecent } from "@/lib/tools";
import type { Project } from "@/lib/types";
import { drift, isSnoozed, readyToLetGo, requestTime } from "@/lib/view";

function headline(drifting: Project[], active: Project[]) {
  if (!active.length) return "Nothing in orbit right now.";
  if (!drifting.length) return "Everything’s in orbit.";
  if (drifting.length === 1) return `${drifting[0].name} is drifting.`;
  return `${drifting.length} projects are drifting.`;
}

/** Every tool any project was worked on with, the most used first. */
function toolCounts(projects: Project[]) {
  const counts = new Map<string, number>();
  for (const p of projects) for (const id of toolsByRecent(p.tools)) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

export default async function Home({ searchParams }: PageProps<"/">) {
  const { uid } = await requireUser();
  const [everything, profile] = await Promise.all([listProjects(uid), getProfile(uid)]);
  if (!profile.onboarded_at) redirect("/welcome");
  const tools = toolCounts(everything);
  const wanted = (await searchParams).tool;
  const tool = typeof wanted === "string" && tools.some(([id]) => id === wanted) ? wanted : null;
  const all = tool ? everything.filter((p) => p.tools?.[tool]) : everything;
  const now = requestTime();
  const active = all.filter((p) => p.status === "active");
  const drifting = active.filter((p) => drift(p, now) >= 1 && !isSnoozed(p, now));
  const longQuiet = drifting.filter((p) => readyToLetGo(p, now));
  const letGo = all.filter((p) => p.status === "let_go");
  const skip = Number((await searchParams).pick) || 0;
  const pick = todaysPick(all, now, skip);
  const another = new URLSearchParams({ ...(tool && { tool }), pick: String(skip + 1) });
  const groups = [
    { title: "Drifting", rows: drifting.filter((p) => !longQuiet.includes(p)) },
    { title: "Keep or let go?", note: "Quiet for a long time. Open one to decide: keep it, pause it, or let it go on purpose.", rows: longQuiet },
    { title: "In orbit", rows: active.filter((p) => !drifting.includes(p)).reverse() },
    { title: "Paused", rows: all.filter((p) => p.status === "paused") },
    { title: "Shipped", rows: all.filter((p) => p.status === "shipped") },
  ].filter((g) => g.rows.length);

  return (
    <Shell>
      {everything.length === 0 ? (
        <section className="max-w-lg pt-8">
          <h1 className="text-4xl font-semibold tracking-tight">Put your first project in orbit</h1>
          <p className="mt-4 text-lg text-muted">On the computer where you code, paste this into a terminal. It sets up your coding tools and lets you pick which projects to track.</p>
          <div className="mt-6"><CopyCommand text={connectCommand(uid)} /></div>
        </section>
      ) : (
        <>
          <h1 className="pt-4 text-4xl font-semibold tracking-tight sm:text-5xl">{headline(drifting, active)}</h1>
          {pick && (
            <p className="mt-3 flex flex-wrap items-baseline gap-x-3 text-[15px] text-muted">
              <span>Today’s pick: <Link className="link font-medium text-ink" href={`/projects/${pick.project.id}`} title={pick.reason}>{pick.project.name}</Link></span>
              {pick.count > 1 && <Link href={`/?${another}`} className="link inline-flex min-h-11 items-center" scroll={false}>Another</Link>}
            </p>
          )}
          {active.length > 0 && <Orbit projects={active} now={now} />}
          {tools.length > 1 && (
            <nav aria-label="Show projects by coding tool" className="mt-6 flex flex-wrap gap-2 text-[15px]">
              <Link href="/" className="chip" aria-current={!tool ? "page" : undefined}>All <span className="text-muted">{everything.length}</span></Link>
              {tools.map(([id, n]) => (
                <Link key={id} href={`/?tool=${encodeURIComponent(id)}`} className="chip" aria-current={tool === id ? "page" : undefined}
                  aria-label={`${toolInfo(id).label}: ${n} ${n === 1 ? "project" : "projects"}`}>
                  <ToolTag id={id} /> <span className="text-muted">{n}</span>
                </Link>
              ))}
            </nav>
          )}
          {groups.map((g) => (
            <section key={g.title} className="mt-8">
              <h2 className="text-xl font-semibold">{g.title}</h2>
              {"note" in g && <p className="mt-1 text-[15px] text-muted">{g.note}</p>}
              <ul className="mt-1 divide-y divide-line">{g.rows.map((p) => <ProjectRow key={p.id} p={p} now={now} />)}</ul>
            </section>
          ))}
          {letGo.length > 0 && (
            <details className="mt-8">
              <summary className="cursor-pointer text-xl font-semibold">Let go <span className="text-[15px] font-normal text-muted">({letGo.length})</span></summary>
              <ul className="mt-1 divide-y divide-line">{letGo.map((p) => <ProjectRow key={p.id} p={p} now={now} />)}</ul>
            </details>
          )}
        </>
      )}
      <AddProject />
    </Shell>
  );
}
