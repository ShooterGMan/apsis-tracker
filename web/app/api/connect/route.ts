import { z } from "zod";
import { appUrl } from "@/lib/env";
import { allow, clientIp, tooMany } from "@/lib/limits";
import { startPairing } from "@/lib/tokens";

const Body = z.object({ name: z.string().trim().min(1).max(60), account: z.string().regex(/^[0-9a-f]{16}$/).nullish() });

/** Step 1 of connecting a computer: hand the command a secret, and a short code for the user to approve. */
export async function POST(request: Request) {
  const ip = clientIp(request);
  if (!(await allow("pairing", ip))) return tooMany();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "A name is needed" }, { status: 400 });
  const { secret, code } = await startPairing(body.data.name, ip, body.data.account ?? null);
  return Response.json({ secret, code, url: `${appUrl()}/connect?code=${code}` });
}
