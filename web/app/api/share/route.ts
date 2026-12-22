import { currentUser } from "@/lib/firebase";
import { MAX_UPLOAD, stashShared } from "@/lib/images";
import { allow } from "@/lib/limits";
import { sharedText } from "@/lib/share";

const field = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

/**
 * The phone's share sheet posts here (see share_target in the web manifest). Text and links go on to the share page
 * in its address; a picture waits in the account until the person picks a project for it there.
 */
export async function POST(request: Request) {
  const go = (path: string) => new Response(null, { status: 303, headers: { location: path } });
  const form = await request.formData().catch(() => null);
  if (!form) return go("/share");
  const text = sharedText(field(form, "title"), field(form, "text"), field(form, "url"));
  const user = await currentUser();
  if (!user) return go(`/login?${new URLSearchParams({ next: `/share?${new URLSearchParams({ text })}` })}`);
  const file = form.getAll("image").find((f): f is File => f instanceof File && f.size > 0);
  let image = "";
  if (file) {
    if (file.size > MAX_UPLOAD) image = "big";
    else if (!(await allow("upload", user.uid))) image = "many";
    else image = (await stashShared(user.uid, Buffer.from(await file.arrayBuffer()))) ? "1" : "bad";
  }
  return go(`/share?${new URLSearchParams({ text, ...(image && { image }) })}`);
}
