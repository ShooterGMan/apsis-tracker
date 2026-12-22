import type { Metadata } from "next";
import Link from "next/link";
import { Mark } from "@/components/shell";

export const metadata: Metadata = { title: "Privacy" };

// Public: linked from the sign-in page, so it must not need an account.
export default function Privacy() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-12 text-[17px] leading-relaxed">
      <Link href="/" aria-label="Apsis Tracker"><Mark className="size-10" /></Link>
      <h1 className="mt-6 text-4xl font-semibold tracking-tight">Privacy</h1>
      <p className="mt-3 text-muted">Apsis Tracker keeps track of your coding projects and reminds you about the quiet ones. This is everything it keeps, and what it never touches.</p>

      <h2 className="mt-10 text-2xl font-semibold">What Apsis keeps</h2>
      <ul className="mt-3 list-disc space-y-2 pl-6">
        <li>Your Google account’s email address and ID, so you can sign in. Apsis never sees your Google password.</li>
        <li>Your time zone, active hours and reminder choices.</li>
        <li>For each project you track: its name, repository address, goal, plan, next step and ideas from its APSIS.md file, the times you worked on it, the tools you used, and commit titles.</li>
        <li>Pictures you add to a project, shrunk and with location and camera details removed.</li>
        <li>For each computer you connect: the name you gave it and a scrambled copy of its key. For phones with reminders on: the address your browser gives Apsis for sending them.</li>
      </ul>

      <h2 className="mt-10 text-2xl font-semibold">What Apsis never collects</h2>
      <p className="mt-3">Your code, your prompts, your chats with coding assistants, and the contents of any file except APSIS.md. The GitHub app can read only the repositories you choose, and Apsis reads only APSIS.md and commit details from them.</p>

      <h2 className="mt-10 text-2xl font-semibold">Who can see it</h2>
      <p className="mt-3">Only you. Each request is checked against your account, and nothing can reach the database except Apsis’s own server. If you turn on a share link for a project, anyone with that link can see that project’s name, progress and plan until you turn it off. Apsis doesn’t sell data, show ads or use analytics or tracking cookies; the only cookie keeps you signed in.</p>

      <h2 className="mt-10 text-2xl font-semibold">Where it lives</h2>
      <p className="mt-3">On Google Firebase servers in Singapore (asia-southeast1). Reminders go through your browser’s push service, such as Google’s or Apple’s.</p>

      <h2 className="mt-10 text-2xl font-semibold">Your control</h2>
      <p className="mt-3">In Settings you can download everything Apsis keeps about you, disconnect any computer or GitHub, and delete your account. Deleting removes all of it at once and can’t be undone.</p>

      <h2 className="mt-10 text-2xl font-semibold">Questions</h2>
      <p className="mt-3">Apsis Tracker is open source, so you can read exactly what it does. Ask anything by opening an issue on <a href="https://github.com/ShooterGMan/apsis-tracker/issues" className="underline">its GitHub repository</a>.</p>
    </main>
  );
}
