"use client";
import { useActionState } from "react";
import { addProject } from "@/app/actions";

export function AddProject() {
  const [state, action, pending] = useActionState(addProject, {});
  return (
    <details className="mt-10">
      <summary className="link inline-flex min-h-11 list-none items-center text-[15px] font-medium">Add a project by hand</summary>
      <form action={action} className="mt-3 grid max-w-md gap-4">
        <label className="grid gap-1.5 text-[15px] font-medium">Name<input name="name" defaultValue={state.name} required maxLength={120} className="field font-normal" /></label>
        <label className="grid gap-1.5 text-[15px] font-medium">Next step (optional)<input name="next_step" defaultValue={state.next_step} maxLength={300} className="field font-normal" /></label>
        <label className="grid gap-1.5 text-[15px] font-medium">Repository (optional)<input name="repo_url" defaultValue={state.repo} maxLength={300} placeholder="github.com/you/project" className="field font-normal" /></label>
        {state.error && <p role="alert" className="text-[15px] text-danger">{state.error}</p>}
        <button className="btn btn-primary justify-self-start" disabled={pending}>Add project</button>
      </form>
    </details>
  );
}
