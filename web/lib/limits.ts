import "server-only";
import { db } from "./firebase";
import { sha256 } from "./store";

// Rate limits, so one person, computer or network can't flood the database or run up costs.
// A fixed window per key, counted in Firestore so it holds across server instances. Keys are hashed.

const limits = db.collection("limits");

export const LIMITS = {
  pairing: { max: 20, seconds: 3600 },        // starting to connect a computer, per network
  poll: { max: 900, seconds: 3600 },          // the connect command waiting for approval, per network
  signIn: { max: 30, seconds: 3600 },         // per network
  report: { max: 1500, seconds: 3600 },       // hooks, MCP and the plugin's calls, per computer
  upload: { max: 60, seconds: 86_400 },       // image ideas, per person
  widget: { max: 240, seconds: 3600 },        // the home screen widget refreshing, per phone
} as const;

/** True if this call is allowed, counting it. Fails open if the counter itself can't be reached. */
export async function allow(kind: keyof typeof LIMITS, key: string, now = Date.now()) {
  const { max, seconds } = LIMITS[kind];
  const ref = limits.doc(sha256(`${kind}:${key}`));
  try {
    return await db.runTransaction(async (tx) => {
      const doc = (await tx.get(ref)).data() as { count: number; expires: Date | FirebaseFirestore.Timestamp } | undefined;
      const ends = doc ? ("toMillis" in doc.expires ? doc.expires.toMillis() : doc.expires.getTime()) : 0;
      if (!doc || ends <= now) { tx.set(ref, { count: 1, expires: new Date(now + seconds * 1000) }); return true; }
      if (doc.count >= max) return false;
      tx.update(ref, { count: doc.count + 1 });
      return true;
    });
  } catch (e) {
    console.error("rate limit unavailable", e);
    return true;
  }
}

/**
 * The caller's network address. On Google's load balancer the last entry of X-Forwarded-For is the balancer
 * and the one before it is the client; anything earlier was sent by the client and can't be trusted.
 */
export function clientIp(request: Request | Pick<Headers, "get">) {
  const headers = request instanceof Request ? request.headers : request;
  const hops = (headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return hops.length >= 2 ? hops[hops.length - 2] : hops[0] ?? "unknown";
}

export const tooMany = () => Response.json({ error: "Too many requests. Try again later." }, { status: 429, headers: { "retry-after": "600" } });

/** Removes counters and pairings that have run out. Called by the scheduled job. */
export async function sweepExpired(now = new Date()) {
  let removed = 0;
  for (const name of ["limits", "connects"]) {
    const old = await db.collection(name).where("expires", "<", now).limit(400).get();
    const batch = db.batch();
    old.docs.forEach((d) => batch.delete(d.ref));
    if (old.size) await batch.commit();
    removed += old.size;
  }
  return removed;
}
