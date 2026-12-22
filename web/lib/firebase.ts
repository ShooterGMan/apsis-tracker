import "server-only";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

// On Firebase App Hosting the project and credentials come from the environment.
const app = getApps()[0] ?? initializeApp(process.env.FIREBASE_CONFIG ? undefined : { projectId: process.env.GCLOUD_PROJECT });
export const auth = getAuth(app);
export const db = getFirestore(app);

export const SESSION = "__session";
export const SESSION_MS = 14 * 86_400_000;

export async function currentUser() {
  const cookie = (await cookies()).get(SESSION)?.value;
  if (!cookie) return null;
  // checkRevoked: a deleted account, or one signed out everywhere, loses access at once rather than when the cookie expires.
  try { return await auth.verifySessionCookie(cookie, true); } catch { return null; }
}

export async function requireUser(next = "/") {
  const user = await currentUser();
  if (!user) redirect(next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`);
  return user;
}
