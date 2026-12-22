import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "./env";
import { DAY } from "./nudges";

export type NudgeAction = "snooze" | "pause";
const sign = (body: string) => createHmac("sha256", env("ACTION_SECRET")).update(body).digest("base64url");

/** Lets a notification button act on one project without a sign-in. Can only snooze or pause. */
export function actionToken(uid: string, projectId: string, action: NudgeAction, now = Date.now()) {
  const body = `${uid}.${projectId}.${action}.${now + 30 * DAY}`;
  return `${body}.${sign(body)}`;
}

export function readActionToken(token: string, now = Date.now()) {
  const [uid, projectId, action, expires, signature = ""] = token.split(".");
  const expected = Buffer.from(sign(`${uid}.${projectId}.${action}.${expires}`));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  if (Number(expires) < now || (action !== "snooze" && action !== "pause")) return null;
  return { uid, projectId, action: action as NudgeAction };
}
