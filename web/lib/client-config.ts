import "server-only";
import type { ClientConfig } from "./firebase-client";

/** These values are public by design; they only identify the Firebase project. */
export const clientConfig = (): ClientConfig => ({
  options: JSON.parse(process.env.WEB_CONFIG ?? `{"apiKey":"demo","authDomain":"localhost","projectId":"${process.env.GCLOUD_PROJECT}"}`),
  emulator: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? null,
});
