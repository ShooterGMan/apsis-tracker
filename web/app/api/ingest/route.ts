import { z } from "zod";
import { normaliseRepo } from "@/lib/repo";
import { addTime, applyPing, commitEvent, getProfile, getProject, planFor, updateProject } from "@/lib/store";
import { bearer } from "@/lib/tokens";
import { PING_SOURCES, TOOLS, toolInfo } from "@/lib/tools";

const Ping = z.object({
  project: z.uuid(),
  source: z.enum([...PING_SOURCES, "connect"]),
  active: z.boolean(),
  repo: z.string().max(500).nullish(),
  commits: z.array(z.object({ sha: z.string().regex(/^[0-9a-f]{40,64}$/), title: z.string().max(500), at: z.iso.datetime({ offset: true }) })).max(20).default([]),
  apsis_md: z.string().max(64_000).optional(),
  /** From the connect command: tools whose project lists include this folder, with when it was last worked on. */
  seen_in: z.array(z.object({ tool: z.enum(TOOLS.map((t) => t.id) as [string, ...string[]]), at: z.iso.datetime({ offset: true }) })).max(8).default([]),
});

export async function POST(request: Request) {
  const userId = await bearer(request);
  if (userId instanceof Response) return userId;
  if (Number(request.headers.get("content-length") ?? 0) > 300_000) return Response.json({ error: "Too large" }, { status: 413 });

  const parsed = Ping.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid ping" }, { status: 400 });
  const { project, source, commits, apsis_md, seen_in } = parsed.data;
  const active = parsed.data.active && source !== "connect"; // the connect command only sends drafts

  const now = new Date().toISOString();
  const events = commits.map(commitEvent);
  // One "worked in" entry per tool per day; later turns just move its time forward.
  if (active) events.push({ source, summary: `Worked in ${toolInfo(source).label}`, occurred_at: now, key: `${source}:${now.slice(0, 10)}` });

  if (!(await applyPing(userId, project, events, planFor(project, apsis_md), now, seen_in.map((s) => [s.tool, s.at]))))
    return Response.json({ error: "No such project in this account" }, { status: 404 });

  if (active) await addTime(userId, project, new Date(now), (await getProfile(userId)).timezone);

  const repo = normaliseRepo(parsed.data.repo);
  if (repo && !(await getProject(userId, project))?.repo_url) await updateProject(userId, project, { repo_url: repo });
  return Response.json({ ok: true });
}
