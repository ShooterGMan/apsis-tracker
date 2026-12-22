"use client";
import { useActionState } from "react";
import { shareIdea } from "@/app/actions";

export function ShareForm({ text, image, projects, selected }: { text: string; image: boolean; projects: { id: string; name: string }[]; selected: string | null }) {
  const [error, action, pending] = useActionState(shareIdea, null);
  return (
    <form action={action} className="mt-6 grid max-w-xl gap-5">
      {image && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- private, served only to its owner */}
          <img src="/api/images/shared" alt="The picture you shared" className="max-h-72 w-auto max-w-full rounded-lg border border-line object-contain" />
          <input type="hidden" name="image" value="1" />
        </>
      )}
      <label className="grid gap-1.5 font-medium">{image ? "Note (optional)" : "Idea"}
        <textarea name="idea" defaultValue={text} rows={image ? 2 : 4} maxLength={image ? 400 : 500} required={!image} className="field py-2.5 font-normal" />
      </label>
      <label className="grid gap-1.5 font-medium">Project
        <select name="project" defaultValue={selected ?? undefined} required className="field font-normal">
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending}>Add to ideas</button>
        <span className="text-[15px] text-muted">It goes into the project’s APSIS.md next time you code on it.</span>
      </div>
      {error && <p role="alert" className="text-danger">{error}</p>}
    </form>
  );
}
