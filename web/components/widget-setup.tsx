"use client";
import { useState, useTransition } from "react";
import { newWidget } from "@/app/actions";

/**
 * The token goes to the app through an Android intent link naming the app's package, so no other app can catch it.
 * It never appears in the address bar or history.
 */
export function WidgetSetup() {
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const create = () => start(async () => {
    try {
      const token = await newWidget();
      setLink(`intent://widget-setup?${new URLSearchParams({ token })}#Intent;scheme=apsis;package=app.apsis.tracker;end`);
    } catch (e) { setError((e as Error).message || "Couldn’t set up the widget. Try again."); }
  });
  return link ? (
    <div className="mt-4">
      <a href={link} className="btn btn-primary">Finish in the Apsis app</a>
      <p className="mt-2 text-[15px] text-muted">Then long-press your home screen, choose Widgets, and add Apsis.</p>
    </div>
  ) : (
    <>
      <button className="btn mt-4" disabled={pending} onClick={create}>{pending ? "Setting up…" : "Set up the widget on this phone"}</button>
      {error && <p role="alert" className="mt-2 text-[15px] text-danger">{error}</p>}
    </>
  );
}
