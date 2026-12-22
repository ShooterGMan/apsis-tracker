import "server-only";
import { createHmac, randomBytes, randomInt } from "node:crypto";
import { env } from "./env";
import { auth, db } from "./firebase";
import { allow, tooMany } from "./limits";
import { sha256 } from "./store";

// Computers: each holds a token that can report activity and use the MCP server. Only its hash is stored.

const tokens = db.collection("tokens");
export type Computer = { id: string; name: string; last_used_at: string | null };

async function createToken(uid: string, name: string) {
  const token = `apsis_${randomBytes(32).toString("base64url")}`;
  await tokens.doc(sha256(token)).set({ uid, name, last_used_at: null, created_at: new Date().toISOString() });
  return token;
}

export async function listComputers(uid: string): Promise<Computer[]> {
  const found = (await tokens.where("uid", "==", uid).get()).docs;
  return found.sort((a, b) => a.data().created_at.localeCompare(b.data().created_at))
    .map((d) => ({ id: d.id, name: d.data().name, last_used_at: d.data().last_used_at }));
}

export async function removeComputer(uid: string, id: string) {
  const doc = await tokens.doc(id).get();
  if (doc.data()?.uid === uid) await doc.ref.delete();
}

/**
 * A short code for an account, put in the connect command copied from its Settings, so the command can tell which
 * account it's meant for. Keyed with a server secret, so it can't be worked out from a user id, and reveals nothing.
 */
export const accountHint = (uid: string) => createHmac("sha256", env("ACTION_SECRET")).update(`account:${uid}`).digest("hex").slice(0, 16);

/** "s…@gmail.com": enough for the owner to recognise their account in a terminal, without printing the address. */
export async function maskedEmail(uid: string) {
  const email = (await auth.getUser(uid).catch(() => null))?.email ?? "";
  const [name, domain] = email.split("@");
  return name && domain ? `${name[0]}…@${domain}` : "another account";
}

/** Removes the computer whose token this is. Used when the connect command moves a computer to another account. */
export async function revokeToken(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer (apsis_[\w-]+)$/)?.[1];
  if (token) await tokens.doc(sha256(token)).delete();
}

export async function userFromBearer(request: Request): Promise<string | null> {
  const token = request.headers.get("authorization")?.match(/^Bearer (apsis_[\w-]+)$/)?.[1];
  if (!token) return null;
  const doc = await tokens.doc(sha256(token)).get();
  if (!doc.exists) return null;
  const today = new Date().toISOString();
  if (doc.data()!.last_used_at?.slice(0, 10) !== today.slice(0, 10)) await doc.ref.update({ last_used_at: today }).catch(() => {});
  return doc.data()!.uid;
}

/** The token's owner; or the response to send: 401 for an unknown token, 429 when this computer is sending too much. */
export async function bearer(request: Request): Promise<string | Response> {
  const uid = await userFromBearer(request);
  if (!uid) return Response.json({ error: "Unknown or revoked token" }, { status: 401 });
  if (!(await allow("report", request.headers.get("authorization")!))) return tooMany();
  return uid;
}

/*
 * Connecting a computer: the command asks for a pairing, the signed-in user approves its short code
 * in the browser, and the command then collects its token exactly once.
 */

const connects = db.collection("connects");
const LETTERS = "BCDFGHJKLMNPQRSTVWXZ"; // no vowels or lookalikes
const LIFETIME = 10 * 60_000;
/** network: a hash of the address the request came from, to warn when someone approves from elsewhere. */
/** account: the hint from the command, when it was copied from an account's Settings. Only that account may approve. */
type Pairing = { code: string; name: string; uid: string | null; expires: FirebaseFirestore.Timestamp; network?: string; created_at?: string; account?: string | null };
const live = (p: Pairing | undefined): p is Pairing => !!p && p.expires.toMillis() > Date.now();

export async function startPairing(name: string, ip: string, account: string | null = null) {
  const secret = randomBytes(32).toString("base64url");
  const raw = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
  const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
  await connects.doc(sha256(secret)).set({ code, name, uid: null, expires: new Date(Date.now() + LIFETIME), network: sha256(`net:${ip}`), created_at: new Date().toISOString(), account });
  return { secret, code };
}

async function findPairing(code: string) {
  const doc = (await connects.where("code", "==", code.toUpperCase()).limit(1).get()).docs[0];
  return doc && live(doc.data() as Pairing) && !doc.data().uid ? doc : null;
}

/** What the approval page shows: the computer's name, when it asked, and whether it asked from the same network. */
export async function pairingInfo(code: string, ip: string, uid: string) {
  const p = (await findPairing(code))?.data() as Pairing | undefined;
  if (!p) return null;
  return { name: p.name, created_at: p.created_at ?? null, sameNetwork: p.network === sha256(`net:${ip}`), rightAccount: !p.account || p.account === accountHint(uid) };
}

export async function approvePairing(uid: string, code: string) {
  const doc = await findPairing(code);
  if (!doc) return false;
  return db.runTransaction(async (tx) => {
    const p = (await tx.get(doc.ref)).data() as Pairing | undefined;
    if (!live(p) || p.uid) return false;
    if (p.account && p.account !== accountHint(uid)) return false; // meant for a different account
    tx.update(doc.ref, { uid });
    return true;
  });
}

export async function collectToken(secret: string): Promise<{ status: "waiting" | "expired" } | { status: "ready"; token: string }> {
  const ref = connects.doc(sha256(secret));
  const claimed = await db.runTransaction(async (tx) => {
    const p = (await tx.get(ref)).data() as Pairing | undefined;
    if (!live(p)) return "expired" as const;
    if (!p.uid) return "waiting" as const;
    tx.delete(ref);
    return { uid: p.uid, name: p.name };
  });
  if (typeof claimed === "string") return { status: claimed };
  return { status: "ready", token: await createToken(claimed.uid, claimed.name) };
}
