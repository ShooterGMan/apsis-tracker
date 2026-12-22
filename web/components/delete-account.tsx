"use client";
import { signOut } from "firebase/auth";
import { useActionState, useEffect } from "react";
import { deleteMyAccount } from "@/app/actions";
import { clientAuth, type ClientConfig } from "@/lib/firebase-client";

export function DeleteAccount({ config }: { config: ClientConfig }) {
  const [result, action, pending] = useActionState(deleteMyAccount, null);
  const deleted = result === "deleted";
  useEffect(() => {
    if (deleted) void signOut(clientAuth(config)).finally(() => window.location.replace("/login"));
  }, [deleted, config]);
  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-[15px] text-danger">Delete my account</summary>
      <form action={action} className="mt-3 max-w-md">
        <p className="text-[15px] text-muted">This removes every project, plan, idea, picture, connected computer and GitHub link, then your sign-in. It can’t be undone. Your code and APSIS.md files on your computers aren’t touched.</p>
        <label className="mt-3 block text-[15px]">
          Type <strong>delete my account</strong> to confirm
          <input name="confirm" autoComplete="off" required className="field mt-1 w-full" />
        </label>
        <button className="btn mt-3 text-danger" disabled={pending || deleted}>{pending || deleted ? "Deleting…" : "Delete everything"}</button>
        {result && !deleted && <p role="alert" className="mt-2 text-[15px] text-danger">{result}</p>}
      </form>
    </details>
  );
}
