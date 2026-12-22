# Apsis Tracker

Keeps track of your vibe-coded projects and reminds you what's next when one goes quiet.

## Use Apsis

You don't need to install or set up anything except the connection to your coding tools. It's free, and all you need is a Google account.

1. Open https://apsis--studio-2354583548-7a89f.asia-southeast1.hosted.app and choose **Continue with Google**. On Android, you can install the app from [Releases](https://github.com/ShooterGMan/apsis-tracker/releases/latest) instead.
2. Answer the welcome questions about when you code and how often to be reminded.
3. In Settings, copy the connect command and run it in a terminal on each computer where you code. It links Claude Code, Antigravity, Codex and Copilot CLI, and lets you choose which projects to track.

Everything below is for developers who want to work on the code or host their own copy. MIT licensed.

## How it works

Each tracked project has an `APSIS.md` with its goal, plan and next step, kept up to date by your coding AI. A hook in Claude Code, Antigravity, Codex or GitHub Copilot CLI reports activity and sends that file when it changes. GitHub pushes can count too. Each project shows which of these tools it was worked on with, and the home page can be filtered by tool. Reminders are about one project at a time; see [Reminders](#reminders).

| Folder | Contents |
|---|---|
| `web/` | Next.js app and its APIs |
| `functions/` | The reminder trigger, every 15 minutes |
| `android/` | The Android app: a Trusted Web Activity that opens the live site full screen |
| `scripts/` | One-off setup: register the GitHub App, build the Android app |
| `plugins/` | The connect command, the Claude Code and Antigravity plugins, and the hook script it also installs for Codex and Copilot CLI |
| `firestore.rules` | Closes the database to everything except our server |

Only the project name, repository address, commit titles and `APSIS.md` are sent. If activity isn't showing up, look in `~/.apsis/last-run.json`.

After editing anything in `plugins/`, run `node plugins/build.mjs`.

## For developers

### Run locally

Needs Node 22, Java 21 and the Firebase CLI. No Firebase project is required.

```
cd web
npm install
copy .env.example .env.local     # add the random strings and notification keys
npm run local                    # http://localhost:3100
```

Google sign-in uses a local stand-in: choose "Add new account" and make one up.

### Test

```
npm test                         # rules, parser, hook, connect command
npm run emulators                # then, in a second terminal:
npm run build && npm run start:test
npm run test:integration         # in a third: sign-in, access, APIs, reminders
```

`start:test` accepts self-signed certificates so tests can stand in for a push service. Never use it for real.

### Host your own copy (optional)

Only needed if you want your own separate Apsis on your own servers. People using the site above skip this. Needs a Firebase project on the pay-as-you-go (Blaze) plan. Run these from this folder after `firebase use <project>`.

1. `firebase apps:create WEB "Apsis Tracker"`, then `firebase apps:sdkconfig WEB`.
2. In the Firebase console, turn on Google under Authentication (set the app name and your support email there; Google shows them on the sign-in screen), and create a Firestore database.
3. `firebase apphosting:backends:create --backend apsis` gives the app its address. Add that address to Authentication's authorised domains.
4. Fill in `web/apphosting.yaml`, and store each secret with `firebase apphosting:secrets:set <NAME>`.
5. Put `APP_URL=<address>` in `functions/.env`, run `npm install` in `functions/`, then `firebase deploy`.
6. Set a budget alert in Google Cloud billing.

**GitHub (optional):** run `node scripts/github-app.mjs`. It opens GitHub with the app's settings filled in; click Create GitHub App. The script stores the keys as App Hosting secrets and adds the `GITHUB_*` lines to `web/apphosting.yaml`. Deploy, then choose Connect GitHub in Settings to pick repositories. The app reads contents, and receives push and workflow-run events, so pushes count as work and the latest build shows as passing or failing.

**Android app:** `node scripts/android-build.mjs` builds and signs `android/`, and copies the APK to `web/public/apsis.apk`, which Settings offers for download. The signing key lives in `~/.apsis/android/` with its password; keep that folder, since Android only installs updates signed with the same key. `web/public/.well-known/assetlinks.json` names the key's fingerprint, which is what lets the app open without an address bar. Before building an update, raise `versionCode` and `versionName` in `android/app/build.gradle`. The widget (`ApsisWidget.java`, `WidgetSetupActivity.java`, their layout and manifest entries) and the picture share filter are hand-written, so don't run `bubblewrap update`, which regenerates the project; edit `android/` directly.

## Today's pick and sharing

A small line under the home headline suggests one project to work on today (hover or long-press the name for why). It favours a project about to drift or nearly done, and skips anything blocked, snoozed, without a next step, worked on in the last 12 hours (it counts less), or quiet so long that home is asking whether to keep it. "Something else" shows the next one.

On a phone, Apsis is in the share sheet (the installed web app and the Android app both register for it). A shared link, text or picture opens a page to pick the project, and becomes one of its ideas, which reach `APSIS.md` at the next coding session. Pictures can also be uploaded on a project's page.

Pictures are decoded and re-encoded to WebP on the server (`web/lib/images.ts`, with sharp): that removes location and camera details and refuses anything that isn't really a picture, SVG included. They are stored in Firestore under the project, which browsers can't reach, and served only to their owner by `/api/images/…`. The `APSIS.md` note links to the picture in Apsis rather than containing it.

## Home screen widget (Android)

The Android app has a widget with today's pick and how many projects are drifting. Settings → "Set up the widget on this phone" makes a read-only widget token and hands it to the app through an Android intent link that names the app's package, so no other app can catch it; the app asks before saving it. The widget reads `/api/widget` about every 30 minutes and can't see plans, ideas or anything else. Widget tokens are listed in Settings and can be removed.

## Security and privacy

- Only the server touches the database: Firestore rules deny every browser and app.
- Every request is checked against its owner. Computer tokens and widget tokens are random, stored only as hashes, and revocable; a deleted or signed-out-everywhere account loses its session at once (`verifySessionCookie(…, checkRevoked)`).
- Rate limits, counted in Firestore so they hold across instances (`web/lib/limits.ts`): starting a pairing, sign-in, hook reports per computer, uploads per person, widget refreshes. The scheduled job clears expired counters and pairings hourly.
- Pairing warns when the approval comes from a different network than the computer that asked.
- Security headers on every page: a content security policy, HSTS, no framing, and a permissions policy.
- Settings lets people download all their data (`/api/export`) and delete their account and everything in it. `/privacy` explains what's kept.
- Each account can track up to 300 projects and 30 pictures per project.

## Reminders

When someone first signs in, a few welcome screens ask when they code (hours and days), how persistent Apsis should be, and which day they want a weekly summary. Settings has the same choices.

- **Pace:** Gentle (one reminder every couple of days at most), Steady (at most one a day) or Persistent (up to three a day, at least three hours apart).
- **One project per message.** Every 15 minutes the job has a chance of sending, spread over what's left of the person's hours, so a reminder lands at a random moment rather than at a fixed time. It picks one quiet project at random; projects quiet for longer, relative to their own setting, are more likely.
- **Per project:** after how many quiet days the first reminder comes, how often it repeats while still quiet, the time of day (mornings, afternoons, evenings or any time), or no reminders at all. After four reminders without work, the last one asks whether to pause it, then they stop.
- **Weekly summary:** early in the person's hours on their chosen day: what moved, what went quiet, and one suggestion. The This week page shows the same any day.

## Which tool worked on a project

Apsis notes a tool when:

- its hook reports work (Claude Code, Antigravity, Codex, Copilot CLI);
- a Log line in `APSIS.md` names it ("- 2026-12-21 · Cursor · …");
- the connect command finds the folder in that tool's project list (Claude Code, Antigravity, Codex, Cursor);
- a pushed commit was made by Copilot's cloud agent, or has a `Co-authored-by:` trailer naming Claude, Codex, Copilot or Cursor. This is how work done in Codespaces or in the cloud shows up.

Codex runs a new hook only after you trust it: type `/hooks` in Codex once after connecting. Cursor isn't set up automatically yet; its log lines and commits still count. OmniRoute and similar gateways only route requests, so the tool behind them is what Apsis sees.

