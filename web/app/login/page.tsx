import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GoogleSignIn } from "@/components/google-sign-in";
import { Mark } from "@/components/shell";
import { clientConfig } from "@/lib/client-config";
import { currentUser } from "@/lib/firebase";

export const metadata: Metadata = { title: "Sign in" };

export default async function Login({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  // Only ever send people to a page on this site.
  const target = typeof next === "string" && /^\/(?![/\\])/.test(next) ? next : "/";
  if (await currentUser()) redirect(target);
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-12">
      <Mark className="size-14" />
      <h1 className="mt-6 text-4xl font-semibold tracking-tight">Don’t let good projects drift away</h1>
      <p className="mt-3 text-lg text-muted">Apsis keeps track of everything you’re vibe coding and reminds you what’s next when one goes quiet.</p>
      <GoogleSignIn config={clientConfig()} next={target} />
      <p className="mt-6 text-sm text-muted">Free and open source. Apsis never sees your code or your prompts. <a href="/privacy" className="underline">Privacy</a></p>
    </main>
  );
}
