"use client";
import { useEffect, useState } from "react";

type State = "checking" | "on" | "off" | "blocked" | "install" | "unsupported";

async function detect(): Promise<State> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    // iPhone and iPad only offer push to apps added to the Home Screen.
    const ios = /iPhone|iPad/.test(navigator.userAgent) || (navigator.userAgent.includes("Mac") && navigator.maxTouchPoints > 1);
    return ios ? "install" : "unsupported";
  }
  await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  if (Notification.permission === "denied") return "blocked";
  return (await (await navigator.serviceWorker.ready).pushManager.getSubscription()) ? "on" : "off";
}

const send = (method: string, body: unknown) =>
  fetch("/api/push", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export function PushToggle({ vapidKey }: { vapidKey: string }) {
  const [state, setState] = useState<State>("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => { detect().then(setState, () => setState("unsupported")); }, []);

  async function toggle() {
    setBusy(true);
    setError(false);
    try {
      const { pushManager } = await navigator.serviceWorker.ready;
      const existing = await pushManager.getSubscription();
      if (state === "on") {
        if (existing) { await send("DELETE", { endpoint: existing.endpoint }); await existing.unsubscribe(); }
        setState("off");
      } else if ((await Notification.requestPermission()) !== "granted") {
        setState(Notification.permission === "denied" ? "blocked" : "off");
      } else {
        const sub = existing ?? (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKey }));
        if (!(await send("POST", sub)).ok) { await sub.unsubscribe(); throw new Error(); }
        setState("on");
      }
    } catch { setError(true); }
    setBusy(false);
  }

  const note = "max-w-[55ch] text-[15px] text-muted";
  return (
    <div className="mt-6" aria-live="polite">
      {(state === "on" || state === "off") && <button className="btn" onClick={toggle} disabled={busy}>{state === "on" ? "Turn off notifications on this device" : "Turn on notifications on this device"}</button>}
      {state === "install" && <p className={note}>To get notifications on iPhone or iPad, tap Share, choose Add to Home Screen, then open Apsis from there and come back to this page.</p>}
      {state === "blocked" && <p className={note}>Notifications are blocked for this site. Allow them in your browser settings, then reload.</p>}
      {state === "unsupported" && <p className={note}>This browser doesn’t support notifications. Open Apsis on your phone or in another browser to turn them on.</p>}
      {error && <p role="alert" className="mt-2 text-[15px] text-danger">That didn’t work. Try again.</p>}
    </div>
  );
}
