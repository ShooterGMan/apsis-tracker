import { currentUser } from "@/lib/firebase";
import { readShared } from "@/lib/images";

/** The picture waiting on the share page, shown only to the person who shared it. */
export async function GET() {
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401 });
  const found = await readShared(user.uid);
  if (!found) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(found.data), {
    headers: { "content-type": found.type, "cache-control": "private, no-store", "content-security-policy": "default-src 'none'; sandbox", "x-content-type-options": "nosniff" },
  });
}
