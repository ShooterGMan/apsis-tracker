import "server-only";
import { auth, db } from "./firebase";
import { listEvents, listProjects, listTime, userRef } from "./store";
import type { Profile } from "./types";

// Everything Apsis keeps about a person lives under users/{uid}, plus a few top-level collections keyed by uid.
const BY_UID = ["tokens", "installations", "shares", "widgets", "connects"];

/** Deletes the account and everything in it: projects, history, images (stored under each project), computers, links and the sign-in itself. */
export async function deleteAccount(uid: string) {
  for (const name of BY_UID) {
    const docs = (await db.collection(name).where("uid", "==", uid).get()).docs;
    for (let i = 0; i < docs.length; i += 400) {
      const batch = db.batch();
      docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }
  await db.recursiveDelete(userRef(uid));
  await auth.revokeRefreshTokens(uid).catch(() => {});
  await auth.deleteUser(uid).catch((e) => { if (e.code !== "auth/user-not-found") throw e; });
}

/** A copy of everything Apsis keeps about a person, as plain data. Push subscription keys and image bytes are left out; image notes are included. */
export async function exportAccount(uid: string) {
  const profile = (await userRef(uid).get()).data() as Profile;
  const { push, ...rest } = profile;
  const projects = await listProjects(uid);
  return {
    exported_at: new Date().toISOString(),
    profile: { ...rest, devices_with_notifications: push?.length ?? 0 },
    projects: await Promise.all(projects.map(async (p) => ({
      ...p, events: await listEvents(uid, p.id, 5000), time: await listTime(uid, p.id, 3650),
    }))),
  };
}
