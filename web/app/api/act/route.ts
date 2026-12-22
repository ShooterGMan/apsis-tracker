import { readActionToken } from "@/lib/actions-token";
import { DAY } from "@/lib/nudges";
import { updateProject } from "@/lib/store";

/** Called by the service worker when a notification button is tapped. */
export async function POST(request: Request) {
  const { token } = await request.json().catch(() => ({}));
  const act = typeof token === "string" ? readActionToken(token) : null;
  const done = act && (await updateProject(act.uid, act.projectId,
    act.action === "pause" ? { status: "paused" } : { snoozed_until: new Date(Date.now() + 7 * DAY).toISOString() }));
  return done ? Response.json({ ok: true }) : Response.json({ error: "Expired" }, { status: 400 });
}
