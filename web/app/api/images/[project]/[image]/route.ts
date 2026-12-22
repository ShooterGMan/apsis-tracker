import { z } from "zod";
import { currentUser } from "@/lib/firebase";
import { readImage } from "@/lib/images";

/** A picture saved with a project, shown only to the person who owns it. */
export async function GET(_: Request, { params }: RouteContext<"/api/images/[project]/[image]">) {
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401 });
  const { project, image } = await params;
  if (!z.uuid().safeParse(project).success || !z.uuid().safeParse(image).success) return new Response(null, { status: 404 });
  const found = await readImage(user.uid, project, image);
  if (!found) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(found.data), {
    headers: {
      "content-type": found.type,
      "cache-control": "private, max-age=86400, immutable",
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
}
