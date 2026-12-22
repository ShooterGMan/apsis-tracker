import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { env } from "@/lib/env";
import { githubReady, verifyInstallation } from "@/lib/github";
import { requireUser } from "@/lib/firebase";
import { saveInstallation } from "@/lib/store";

const COOKIE = "gh_state";

/** Without an installation_id this starts the install; GitHub then sends the user back here. */
export async function GET(request: Request) {
  const user = await requireUser("/settings");
  if (!githubReady()) redirect("/settings?github=unavailable");
  const params = new URL(request.url).searchParams;
  const jar = await cookies();
  const installationId = Number(params.get("installation_id"));

  if (!installationId) {
    const state = crypto.randomUUID();
    jar.set(COOKIE, state, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 1800, path: "/api/github" });
    redirect(`https://github.com/apps/${env("GITHUB_APP_SLUG")}/installations/new?state=${state}`);
  }

  const state = jar.get(COOKIE)?.value;
  jar.delete({ name: COOKIE, path: "/api/github" });
  const code = params.get("code");
  const verified = state && state === params.get("state") && code ? await verifyInstallation(code, installationId) : null;
  if (!verified) redirect("/settings?github=failed");
  await saveInstallation({ installation_id: installationId, uid: user.uid, ...verified });
  redirect("/settings?github=connected");
}
