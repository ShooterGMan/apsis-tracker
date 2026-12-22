import { allow, clientIp, tooMany } from "@/lib/limits";
import { collectToken } from "@/lib/tokens";

/** Step 2: the command waits here until the user approves, then receives its token once. */
export async function POST(request: Request) {
  if (!(await allow("poll", clientIp(request)))) return tooMany();
  const { secret } = await request.json().catch(() => ({}));
  if (typeof secret !== "string") return Response.json({ status: "expired" });
  return Response.json(await collectToken(secret));
}
