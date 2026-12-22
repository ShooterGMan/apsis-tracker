"use client";
import { useCallback, useEffect, useState } from "react";
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type User } from "firebase/auth";
import { clientAuth, type ClientConfig } from "@/lib/firebase-client";

export function GoogleSignIn({ config, next }: { config: ClientConfig; next: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const finish = useCallback(async (user: User) => {
    const res = await fetch("/api/session", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken: await user.getIdToken(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    });
    if (res.ok) return window.location.assign(next);
    await signOut(clientAuth(config));
    throw new Error((await res.json().catch(() => ({}))).error);
  }, [config, next]);

  const attempt = useCallback(async (getUser: () => Promise<User>) => {
    setBusy(true);
    setError(null);
    try { await finish(await getUser()); } catch (e) {
      console.warn("Sign-in failed", e);
      const code = (e as { code?: string }).code ?? "";
      if (code === "auth/popup-blocked") setError("Your browser blocked the Google window. Allow pop-ups for this site and try again.");
      else if (!/popup-closed|cancelled-popup/.test(code)) setError((!code && (e as Error).message) || "Sign-in didn’t finish. Try again.");
      setBusy(false);
    }
  }, [finish]);

  // Someone whose session ran out but who is still signed in to Google here goes straight through.
  useEffect(() => {
    const stop = onAuthStateChanged(clientAuth(config), (user) => { stop(); if (user) void attempt(async () => user); });
    return stop;
  }, [attempt, config]);

  return (
    <>
      <button className="btn mt-8 w-full gap-3 text-base" disabled={busy} onClick={() => attempt(async () => (await signInWithPopup(clientAuth(config), new GoogleAuthProvider())).user)}>
        <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
        {busy ? "Signing in…" : "Continue with Google"}
      </button>
      {error && <p role="alert" className="mt-3 text-[15px] text-danger">{error}</p>}
    </>
  );
}
