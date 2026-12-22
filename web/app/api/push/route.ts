import { z } from "zod";
import { currentUser } from "@/lib/firebase";
import { addDevice, isPushEndpoint, removeDevice } from "@/lib/notify";

const Sub = z.object({
  endpoint: z.string().max(1000).refine(isPushEndpoint),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401 });
  const parsed = Sub.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Unsupported push service" }, { status: 400 });
  await addDevice(user.uid, { endpoint: parsed.data.endpoint, ...parsed.data.keys });
  return Response.json({ ok: true });
}

export async function DELETE(request: Request) {
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401 });
  const { endpoint } = await request.json();
  await removeDevice(user.uid, String(endpoint));
  return Response.json({ ok: true });
}
