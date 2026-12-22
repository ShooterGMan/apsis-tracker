import { z } from "zod";
import { normaliseRepo } from "@/lib/repo";
import { ProjectLimit, registerProject } from "@/lib/store";
import { bearer } from "@/lib/tokens";

const Body = z.object({
  id: z.uuid().toLowerCase().optional(), // from an APSIS.md that already exists
  name: z.string().trim().min(1).max(120),
  repo_url: z.string().max(500).nullish(),
  last_activity_at: z.iso.datetime({ offset: true }).optional(),
});

/** Used by the connect command to add the folders the user picked. */
export async function POST(request: Request) {
  const uid = await bearer(request);
  if (uid instanceof Response) return uid;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid project" }, { status: 400 });
  const { last_activity_at: at, repo_url, ...rest } = body.data;
  let p;
  try { p = await registerProject(uid, { ...rest, repo_url: normaliseRepo(repo_url), last_activity_at: at && new Date(at).toISOString() }); }
  catch (e) { if (e instanceof ProjectLimit) return Response.json({ error: e.message }, { status: 409 }); throw e; }
  return Response.json({ id: p.id, name: p.name });
}
