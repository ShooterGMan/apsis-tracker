import type { Metadata } from "next";
import Link from "next/link";
import { approveComputer } from "@/app/actions";
import { Mark } from "@/components/shell";
import { requireUser } from "@/lib/firebase";
import { headers } from "next/headers";
import { clientIp } from "@/lib/limits";
import { pairingInfo } from "@/lib/tokens";

export const metadata: Metadata = { title: "Connect a computer" };

export default async function Connect({ searchParams }: PageProps<"/connect">) {
  const { code: raw, done } = await searchParams;
  const code = typeof raw === "string" && /^[A-Z]{4}-[A-Z]{4}$/.test(raw) ? raw : null;
  await requireUser(code ? `/connect?code=${code}` : "/connect");
  const info = code && !done ? await pairingInfo(code, clientIp(await headers())) : null;
  const name = info?.name;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-start justify-center px-5 py-12">
      <Mark className="size-14" />
      {done ? (
        <>
          <h1 className="mt-6 text-4xl font-semibold tracking-tight">Approved</h1>
          <p className="mt-3 text-lg text-muted">Go back to your terminal to choose which projects to track.</p>
          <Link href="/" className="btn mt-8">See your projects</Link>
        </>
      ) : name ? (
        <>
          <h1 className="mt-6 text-4xl font-semibold tracking-tight break-words">Connect {name}?</h1>
          <p className="mt-3 text-lg text-muted">Check that your terminal shows this code:</p>
          <p className="mt-4 font-display text-4xl font-semibold tracking-wider">{code}</p>
          {!info!.sameNetwork && (
            <div role="alert" className="mt-6 rounded-lg border border-danger p-4 text-[15px]">
              <p className="font-semibold text-danger">This request came from a different network than the one you’re on.</p>
              <p className="mt-1">That’s expected if your computer and phone use different connections. If someone sent you this link, don’t approve: they would get access to your projects.</p>
            </div>
          )}
          <form action={approveComputer.bind(null, code!)} className="mt-8 w-full"><button className="btn btn-primary w-full">Approve</button></form>
          <p className="mt-4 text-[15px] text-muted">Only approve if you just ran the connect command yourself, on your own computer. That computer will be able to see and update your projects in Apsis. Never approve a link someone else sent you.</p>
        </>
      ) : (
        <>
          <h1 className="mt-6 text-4xl font-semibold tracking-tight">That code has expired</h1>
          <p className="mt-3 text-lg text-muted">Run the connect command again to get a new one.</p>
          <Link href="/settings" className="btn mt-8">Open Settings</Link>
        </>
      )}
    </main>
  );
}
