import type { Metadata } from "next";
import { Shell } from "@/components/shell";
import { ShareForm } from "@/components/share-form";
import { requireUser } from "@/lib/firebase";
import { readShared } from "@/lib/images";
import { listProjects } from "@/lib/store";
import { sharedText } from "@/lib/share";
import { todaysPick } from "@/lib/today";
import { requestTime } from "@/lib/view";

export const metadata: Metadata = { title: "Add an idea" };

const IMAGE_PROBLEMS: Record<string, string> = {
  big: "That picture is too big. Pick one under 12 MB.",
  bad: "That file isn’t a picture Apsis can use. Try a JPEG, PNG or WebP.",
  many: "You’ve added a lot of pictures today. Try again tomorrow.",
  gone: "The shared picture has expired. Share it again.",
};

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

/** Opened from the phone's share sheet: pick a project and the shared link, text or picture becomes one of its ideas. */
export default async function Share({ searchParams }: PageProps<"/share">) {
  const q = await searchParams;
  const text = sharedText(one(q.title), one(q.text), one(q.url));
  const { uid } = await requireUser(`/share?${new URLSearchParams({ text })}`);
  const image = one(q.image) === "1" && !!(await readShared(uid));
  const problem = IMAGE_PROBLEMS[one(q.image)] ?? (one(q.image) === "1" && !image ? IMAGE_PROBLEMS.gone : null);
  const now = requestTime();
  const projects = (await listProjects(uid)).filter((p) => p.status === "active" || p.status === "paused")
    .sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at));
  const selected = todaysPick(projects, now)?.project.id ?? projects[0]?.id ?? null;

  return (
    <Shell>
      <h1 className="pt-4 text-4xl font-semibold tracking-tight">Add an idea</h1>
      {problem && <p role="alert" className="mt-3 text-danger">{problem}</p>}
      {projects.length
        ? <ShareForm text={text} image={image} projects={projects.map((p) => ({ id: p.id, name: p.name }))} selected={selected} />
        : <p className="mt-4 text-muted">Track a project first, then share ideas to it.</p>}
    </Shell>
  );
}
