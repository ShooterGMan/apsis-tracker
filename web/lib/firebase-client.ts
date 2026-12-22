import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";

export type ClientConfig = { options: Record<string, string>; emulator: string | null };

export function clientAuth({ options, emulator }: ClientConfig): Auth {
  const existing = getApps()[0];
  const auth = getAuth(existing ?? initializeApp(options));
  if (!existing && emulator) connectAuthEmulator(auth, `http://${emulator}`, { disableWarnings: true });
  return auth;
}
