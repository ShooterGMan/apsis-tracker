import { userFromBearer } from "@/lib/tokens";

/** Lets the connect command check that a saved token still works before reusing it. */
export async function GET(request: Request) {
  return (await userFromBearer(request)) ? Response.json({ ok: true }) : Response.json({ error: "Unknown or revoked token" }, { status: 401 });
}
