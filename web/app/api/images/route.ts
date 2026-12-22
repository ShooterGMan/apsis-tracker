import { z } from "zod";
import { currentUser } from "@/lib/firebase";
import { MAX_UPLOAD, saveImageIdea } from "@/lib/images";
import { allow } from "@/lib/limits";

/** The project page's picture form. Works without JavaScript, so it answers with a redirect back to the page. */
export async function POST(request: Request) {
  const back = (path: string) => new Response(null, { status: 303, headers: { location: path } });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin && origin !== process.env.APP_URL) return new Response(null, { status: 403 });
  const user = await currentUser();
  if (!user) return back("/login");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_UPLOAD + 100_000) return new Response("That picture is too big. Pick one under 12 MB.", { status: 413 });
  const form = await request.formData().catch(() => null);
  const project = z.uuid().safeParse(form?.get("project"));
  if (!form || !project.success) return new Response(null, { status: 400 });
  const page = `/projects/${project.data}`;
  const file = form.get("image");
  if (!(file instanceof File) || !file.size) return back(`${page}?image=missing#ideas`);
  if (file.size > MAX_UPLOAD) return back(`${page}?image=big#ideas`);
  if (!(await allow("upload", user.uid))) return back(`${page}?image=many#ideas`);
  const saved = await saveImageIdea(user.uid, project.data, String(form.get("note") ?? ""), Buffer.from(await file.arrayBuffer()));
  return back(saved.ok ? `${page}?image=added#image-${saved.id}` : `${page}?image=bad#ideas`);
}
