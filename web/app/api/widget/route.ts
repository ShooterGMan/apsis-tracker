import { widgetOwner, widgetSummary } from "@/lib/widgets";

/** Read by the Android home screen widget, about every 30 minutes. */
export async function GET(request: Request) {
  const uid = await widgetOwner(request);
  if (uid instanceof Response) return uid;
  return Response.json(await widgetSummary(uid), { headers: { "cache-control": "private, no-store" } });
}
