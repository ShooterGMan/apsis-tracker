import type { Metadata } from "next";
import { disconnectComputer, disconnectGithub, disconnectWidget, trackRepo } from "@/app/actions";
import { CopyCommand } from "@/components/copy-command";
import { DeleteAccount } from "@/components/delete-account";
import { PushToggle } from "@/components/push-toggle";
import { ReminderForm } from "@/components/reminder-form";
import { Shell } from "@/components/shell";
import { WidgetSetup } from "@/components/widget-setup";
import { SignOut } from "@/components/sign-out";
import { clientConfig } from "@/lib/client-config";
import { connectCommand } from "@/lib/connect";
import { requireUser } from "@/lib/firebase";
import { githubReady, installationRepos } from "@/lib/github";
import { prefsOf } from "@/lib/nudges";
import { getProfile, listProjects, userInstallations } from "@/lib/store";
import { listComputers } from "@/lib/tokens";
import { listWidgets } from "@/lib/widgets";

export const metadata: Metadata = { title: "Settings" };

const GITHUB_MESSAGE: Record<string, string> = {
  connected: "GitHub is connected.",
  failed: "GitHub didn’t confirm the connection. Try connecting again.",
};

export default async function Settings({ searchParams }: PageProps<"/settings">) {
  const { github } = await searchParams;
  const { uid } = await requireUser("/settings");
  const [profile, computers, installs, projects, widgets] = await Promise.all([getProfile(uid), listComputers(uid), userInstallations(uid), listProjects(uid), listWidgets(uid)]);
  const tracked = new Set(projects.map((p) => p.repo_url));
  const repos = (await Promise.all(installs.map((i) => (i.is_owner ? installationRepos(i.installation_id).catch(() => []) : i.repos)))).flat();
  const untracked = repos.filter((r) => !tracked.has(`github.com/${r}`)).slice(0, 30);
  const date = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: profile.timezone });
  const zones = [...new Set(["UTC", profile.timezone, ...Intl.supportedValuesOf("timeZone")])];

  return (
    <Shell>
      <h1 className="pt-4 text-4xl font-semibold tracking-tight">Settings</h1>

      <section className="mt-10">
        <h2 className="text-2xl font-semibold">Coding tools</h2>
        <p className="mt-2 max-w-[60ch] text-muted">Paste this into a terminal on each computer where you code. It sets up Claude Code, Antigravity, Codex and Copilot CLI, and lets you pick projects. Run it again any time to add more.</p>
        <div className="mt-4"><CopyCommand text={connectCommand(uid)} /></div>
        {computers.length > 0 && (
          <ul className="mt-4 divide-y divide-line">
            {computers.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-4 py-2">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{c.name}</span>
                  <span className="text-[15px] text-muted">{c.last_used_at ? `Last active ${date.format(new Date(c.last_used_at))}` : "Not active yet"}</span>
                </span>
                <form action={disconnectComputer.bind(null, c.id)}><button className="btn" aria-label={`Disconnect ${c.name}`}>Disconnect</button></form>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-5 max-w-[60ch] text-[15px] text-muted">We receive the project name, repository address, commit titles and APSIS.md. Apsis never sends your code, prompts or chats.</p>
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold">GitHub</h2>
        <p className="mt-2 max-w-[60ch] text-muted">Counts pushes as activity, whichever tool you build with.</p>
        {typeof github === "string" && GITHUB_MESSAGE[github] && <p role="status" className="mt-3 font-medium">{GITHUB_MESSAGE[github]}</p>}
        {installs.map((i) => (
          <div key={i.installation_id} className="mt-3 flex items-center justify-between gap-4">
            <span className="font-medium">{i.account_login}</span>
            <form action={disconnectGithub.bind(null, i.installation_id)}><button className="btn">Disconnect</button></form>
          </div>
        ))}
        {githubReady()
          ? <a href="/api/github/setup" className="btn mt-4">{installs.length ? "Add or update repositories" : "Connect GitHub"}</a>
          : <p className="mt-3 text-[15px] text-muted">GitHub isn’t set up on this server yet.</p>}
        {untracked.length > 0 && (
          <details className="mt-4">
            <summary className="link inline-flex min-h-11 list-none items-center text-[15px]">Repositories you aren’t tracking ({untracked.length})</summary>
            <ul className="mt-2 divide-y divide-line">
              {untracked.map((r) => (
                <li key={r} className="flex items-center justify-between gap-4 py-2">
                  <span className="min-w-0 truncate">{r}</span>
                  <form action={trackRepo.bind(null, `github.com/${r}`)}><button className="btn" aria-label={`Track ${r}`}>Track</button></form>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold">Reminders</h2>
        <p className="mt-2 max-w-[60ch] text-muted">Each reminder is about one quiet project, picked at random, sent at a random moment in your hours. Projects quiet for longer come up more often.</p>
        <PushToggle vapidKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""} />
        <ReminderForm prefs={prefsOf(profile)} timezone={profile.timezone} zones={zones} />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold">Android app</h2>
        <p className="mt-2 max-w-[60ch] text-muted">Apsis as an app on your phone, with notifications. Open this page on the phone, download it, then allow your browser to install apps when Android asks.</p>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <a href="/apsis.apk" download className="btn">Download for Android</a>
          <a href="https://github.com/ShooterGMan/apsis-tracker/releases/latest" className="link text-[15px] text-muted">All versions on GitHub</a>
        </div>
        <h3 id="widget" className="mt-8 text-lg font-semibold">Home screen widget</h3>
        <p className="mt-1 max-w-[60ch] text-[15px] text-muted">Shows today’s pick and how many projects are drifting. Open this page in the Apsis app on your phone to set it up. The widget can only read that summary.</p>
        <WidgetSetup />
        {widgets.length > 0 && (
          <ul className="mt-4 divide-y divide-line">
            {widgets.map((w) => (
              <li key={w.id} className="flex items-center justify-between gap-4 py-2">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{w.name}</span>
                  <span className="text-[15px] text-muted">{w.last_used_at ? `Last updated ${date.format(new Date(w.last_used_at))}` : "Not used yet"}</span>
                </span>
                <form action={disconnectWidget.bind(null, w.id)}><button className="btn" aria-label={`Remove ${w.name}`}>Remove</button></form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold">Your data</h2>
        <p className="mt-2 text-[15px] text-muted">Only you can see your projects, unless you turn on a share link for one. Read <a href="/privacy" className="underline">what Apsis keeps and why</a>.</p>
        <a href="/api/export" className="btn mt-4">Download my data</a>
        <DeleteAccount config={clientConfig()} />
      </section>

      <section className="mt-12 border-t border-line pt-6">
        <p className="text-[15px] break-all text-muted">Signed in as {profile.email}</p>
        <div className="mt-3"><SignOut config={clientConfig()} /></div>
      </section>
    </Shell>
  );
}
