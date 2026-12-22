import { accountHint, maskedEmail, revokeToken, userFromBearer } from "@/lib/tokens";

/**
 * Lets the connect command check that a saved token still works before reusing it, and which account it belongs to,
 * so a command copied from a different account's Settings moves the computer there instead.
 */
export async function GET(request: Request) {
  const uid = await userFromBearer(request);
  if (!uid) return Response.json({ error: "Unknown or revoked token" }, { status: 401 });
  return Response.json({ ok: true, account: accountHint(uid), email: await maskedEmail(uid) });
}

/** The connect command disconnects this computer from its old account before connecting it to another. */
export async function DELETE(request: Request) {
  if (!(await userFromBearer(request))) return Response.json({ error: "Unknown or revoked token" }, { status: 401 });
  await revokeToken(request);
  return new Response(null, { status: 204 });
}
