import { cookies } from "next/headers";
import { appUrl } from "@/lib/env";
import { allow, clientIp, tooMany } from "@/lib/limits";
import { auth, SESSION, SESSION_MS } from "@/lib/firebase";
import { userRef } from "@/lib/store";
import type { Profile } from "@/lib/types";

const validZone = (zone: unknown): zone is string => {
  try { new Intl.DateTimeFormat("en", { timeZone: String(zone) }); return typeof zone === "string"; } catch { return false; }
};

/** Swaps a Google sign-in for our own session cookie. */
export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(appUrl()).origin) return new Response(null, { status: 403 });
  if (!(await allow("signIn", clientIp(request)))) return tooMany();
  const { idToken, timezone } = await request.json().catch(() => ({}));
  const user = await auth.verifyIdToken(String(idToken)).catch(() => null);
  if (!user?.email || !user.email_verified) return Response.json({ error: "Sign-in didn’t finish. Try again." }, { status: 401 });

  // While Apsis is private, only listed addresses can come in. Empty means open to everyone.
  const allowed = (process.env.ALLOWED_EMAILS ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (allowed.length && !allowed.includes(user.email.toLowerCase()))
    return Response.json({ error: "Apsis is private for now, and this account isn’t on the list." }, { status: 403 });

  const fresh: Profile = { email: user.email, timezone: validZone(timezone) ? timezone : "UTC", push: [], has_push: false, onboarded_at: null };
  await userRef(user.uid).create(fresh).catch((e) => { if (e.code !== 6) throw e; }); // 6: already exists

  (await cookies()).set(SESSION, await auth.createSessionCookie(idToken, { expiresIn: SESSION_MS }), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && appUrl().startsWith("https"), maxAge: SESSION_MS / 1000, path: "/",
  });
  return Response.json({ ok: true });
}
