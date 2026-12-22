"use client";
import { useActionState } from "react";
import { addIdea } from "@/app/actions";

export function IdeaForm({ projectId }: { projectId: string }) {
  const [state, action, pending] = useActionState(addIdea.bind(null, projectId), {});
  return (
    <form action={action} className="mt-3 grid gap-2">
      <label htmlFor="idea" className="sr-only">New idea</label>
      <div className="flex gap-2.5">
        {/* A new key after each save clears the field. */}
        <input id="idea" key={state.at ?? 0} name="idea" defaultValue={state.text} maxLength={500} required placeholder="An idea for this project" autoComplete="off" className="field" />
        <button className="btn shrink-0" disabled={pending}>Add</button>
      </div>
      {state.error && <p role="alert" className="text-[15px] text-danger">{state.error}</p>}
    </form>
  );
}
