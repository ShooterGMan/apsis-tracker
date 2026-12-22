import { z } from "zod";
import { getProject, removeIdeas } from "@/lib/store";
import { bearer } from "@/lib/tokens";

/** When a session starts the plugin asks for waiting ideas and any blocker. It writes the ideas into APSIS.md, then confirms with POST. */
export async function GET(request: Request) {
  const uid = await bearer(request);
  if (uid instanceof Response) return uid;
  const id = z.uuid().safeParse(new URL(request.url).searchParams.get("project"));
  if (!id.success) return Response.json({ error: "Invalid project" }, { status: 400 });
  const p = await getProject(uid, id.data);
  if (!p) return Response.json({ error: "No such project in this account" }, { status: 404 });
  return Response.json({ ideas: (p.inbox ?? []).map(({ id, text }) => ({ id, text })), blocked_on: p.blocked_on ?? null });
}

const Delivered = z.object({ project: z.uuid(), delivered: z.array(z.uuid()).max(50) });

export async function POST(request: Request) {
  const uid = await bearer(request);
  if (uid instanceof Response) return uid;
  const parsed = Delivered.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  if (!(await removeIdeas(uid, parsed.data.project, parsed.data.delivered))) return Response.json({ error: "No such project in this account" }, { status: 404 });
  return Response.json({ ok: true });
}
