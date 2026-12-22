import { parseApsisMd } from "@/lib/apsis-md";
import { env } from "@/lib/env";
import { readApsisFile, validSignature } from "@/lib/github";
import { commitTools } from "@/lib/tools";
import { applyPing, commitEvent, installationUsers, projectsForRepo, removeInstallation, updateProject } from "@/lib/store";

type Push = {
  ref: string; after: string; deleted: boolean;
  installation?: { id: number };
  repository: { full_name: string; default_branch: string };
  commits: { id: string; message: string; timestamp: string; added: string[]; modified: string[]; author?: { name?: string; email?: string; username?: string } }[];
  head_commit: { timestamp: string } | null;
};

type WorkflowRun = {
  installation?: { id: number };
  repository: { full_name: string; default_branch: string };
  workflow_run: { name: string; head_branch: string; conclusion: string | null; html_url: string; updated_at: string };
};

/** Keeps the latest finished GitHub Actions run on the default branch. Needs the App's "Actions: read" permission. */
async function recordBuild({ installation, repository, workflow_run: run }: WorkflowRun) {
  if (!installation || run.head_branch !== repository.default_branch || !run.conclusion || ["skipped", "cancelled", "neutral"].includes(run.conclusion))
    return { ok: true, matched: 0 };
  const fullName = repository.full_name.toLowerCase();
  const links = (await installationUsers(installation.id)).filter((i) => i.is_owner || i.repos.includes(fullName));
  let matched = 0;
  for (const { uid } of links)
    for (const p of await projectsForRepo(uid, `github.com/${fullName}`)) {
      if (p.build && p.build.at >= run.updated_at) continue;
      await updateProject(uid, p.id, { build: {
        ok: run.conclusion === "success", conclusion: run.conclusion, name: run.name.slice(0, 100),
        url: run.html_url.startsWith("https://github.com/") ? run.html_url : `https://github.com/${fullName}/actions`, at: run.updated_at,
      } });
      matched++;
    }
  return { ok: true, matched };
}

export async function POST(request: Request) {
  const body = await request.text();
  if (!validSignature(body, request.headers.get("x-hub-signature-256"), env("GITHUB_WEBHOOK_SECRET")))
    return Response.json({ error: "Bad signature" }, { status: 401 });

  const event = request.headers.get("x-github-event");
  const payload = JSON.parse(body);

  if (event === "installation" && payload.action === "deleted")
    for (const i of await installationUsers(payload.installation.id)) await removeInstallation(i.uid, i.installation_id);
  if (event === "workflow_run" && payload.action === "completed") return Response.json(await recordBuild(payload));
  if (event !== "push") return Response.json({ ok: true });

  const push = payload as Push;
  if (push.deleted || !push.installation || !push.commits.length) return Response.json({ ok: true, matched: 0 });
  const fullName = push.repository.full_name.toLowerCase();

  const links = (await installationUsers(push.installation.id)).filter((i) => i.is_owner || i.repos.includes(fullName));
  const projects = (await Promise.all(links.map(async ({ uid }) =>
    (await projectsForRepo(uid, `github.com/${fullName}`)).map((p) => ({ uid, ...p }))))).flat();

  const events = push.commits.slice(-50).map((c) => commitEvent({ sha: c.id, title: c.message, at: c.timestamp }));
  const touched = push.commits.some((c) => [...c.added, ...c.modified].includes("APSIS.md"));
  const onDefault = push.ref === `refs/heads/${push.repository.default_branch}`;
  let plan = null;
  if (onDefault && projects.length && (touched || projects.some((p) => !p.plan_synced_at))) {
    // The activity still counts if the file can't be fetched.
    const file = await readApsisFile(push.installation.id, push.repository.full_name, push.after)
      .catch((e) => { console.error("APSIS.md fetch failed", e); return null; });
    plan = file ? parseApsisMd(file) : null;
  }
  // Commits from Copilot's cloud agent, or marked as co-written by a coding AI, show which tool did the work.
  const seen = push.commits.slice(-50).flatMap((c) => commitTools(c.message, c.author).map((t): [string, string] => [t, c.timestamp]));
  for (const p of projects)
    await applyPing(p.uid, p.id, events, plan?.id === p.id ? plan : null, push.head_commit?.timestamp, seen);
  return Response.json({ ok: true, matched: projects.length });
}
