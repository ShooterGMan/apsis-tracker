import { exportAccount } from "@/lib/account";
import { currentUser } from "@/lib/firebase";

/** Downloads a copy of everything Apsis keeps about the signed-in person. */
export async function GET() {
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401 });
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(await exportAccount(user.uid), null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="apsis-export-${day}.json"`,
      "cache-control": "private, no-store",
    },
  });
}
