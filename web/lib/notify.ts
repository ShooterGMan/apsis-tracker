import "server-only";
import { sendNotification } from "web-push";
import { actionToken } from "./actions-token";
import { env } from "./env";
import { db } from "./firebase";
import { userRef } from "./store";
import type { Profile, PushSub } from "./types";

/** tag: a notification with the same tag replaces the last one, so each project and the weekly summary get their own. */
export type PushMessage = { title: string; body: string; url: string; tag: string; projectId?: string };

/** Returns how many devices accepted the message. A message about one project gets Snooze and Pause buttons. */
export async function sendPush(uid: string, subs: PushSub[], m: PushMessage) {
  const options = {
    timeout: 8000,
    vapidDetails: { subject: env("VAPID_SUBJECT"), publicKey: env("NEXT_PUBLIC_VAPID_PUBLIC_KEY"), privateKey: env("VAPID_PRIVATE_KEY") },
  };
  const payload = JSON.stringify({
    title: m.title.slice(0, 120), body: m.body.slice(0, 300), url: m.url, tag: m.tag,
    actions: m.projectId ? { snooze: actionToken(uid, m.projectId, "snooze"), pause: actionToken(uid, m.projectId, "pause") } : null,
  });
  const sent = await Promise.all(subs.map(async (s) => {
    try {
      await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, options);
      return true;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await removeDevice(uid, s.endpoint);
      else console.error("push failed", status ?? e);
      return false;
    }
  }));
  return sent.filter(Boolean).length;
}

export const addDevice = (uid: string, sub: PushSub) => changeDevices(uid, sub.endpoint, sub);
export const removeDevice = (uid: string, endpoint: string) => changeDevices(uid, endpoint);

const changeDevices = (uid: string, endpoint: string, add?: PushSub) =>
  db.runTransaction(async (tx) => {
    const { push } = (await tx.get(userRef(uid))).data() as Profile;
    const next = push.filter((s) => s.endpoint !== endpoint).slice(-19);
    if (add) next.push(add);
    tx.update(userRef(uid), { push: next, has_push: next.length > 0 });
  });

const PUSH_HOSTS = /^(fcm\.googleapis\.com|web\.push\.apple\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)+notify\.windows\.com)$/;
/** We POST to this URL later, so only accept real browser push services. */
export function isPushEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && !url.port && PUSH_HOSTS.test(url.hostname);
  } catch { return false; }
}
