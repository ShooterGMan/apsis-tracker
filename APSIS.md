---
apsis: 20e2dc90-2087-469e-b9eb-f8a9d21592d0
name: Apsis Tracker
---
## Goal
A simple, beautiful tracker that shows every vibe-coded project in one place and nudges me when one goes quiet.

## Plan
- [x] Google sign-in
- [x] Home, project and settings screens with the orbit view
- [x] Claude Code plugin that reports work and keeps the plan in sync
- [x] One-command connect with browser approval and a project picker
- [x] MCP tools to register, list and update projects
- [x] Live on Firebase with an hourly reminder job
- [x] Make progress visible
  - [x] Session log and sub-steps in APSIS.md, shown as a timeline and progress chart
  - [x] Resume button that copies a ready-made prompt
  - [x] Ideas inbox from the phone, synced into APSIS.md
  - [x] Blockers that change the reminder wording
  - [x] Scope-creep warning
  - [x] Live links and build status
  - [x] Time spent per project
  - [x] "Let it go" prompt for long-quiet projects
  - [x] Public progress page
- [x] Show which coding tool each project was worked on with
  - [x] Tool badges, a filter on home, and tools in the MCP project list
  - [x] Codex and Copilot CLI hooks installed by the connect command
  - [x] Tools found from each tool's project list and from GitHub commits
- [x] Reminders that fit when you code
  - [x] Welcome screens asking your hours, days, pace and weekly summary day
  - [x] One project per reminder, at a random moment in your hours, with short varied wording
  - [x] Per-project reminder settings: quiet days, repeat, time of day, off
  - [x] Weekly summary notification and a This week page
- [x] Date projects by Antigravity sessions too
- [x] Android app (APK), downloadable from Settings
- [x] Always show project names on the orbit
- [x] Today's pick on the home page
- [x] Share links and text to a project's ideas from the phone's share sheet (Android app 1.1.0)
- [ ] Connect GitHub repositories in Settings and check a push shows up
- [ ] Install the Android app on a phone and get a real reminder
- [ ] Trust the Apsis hooks in Codex and check a Codex session reports work
- [ ] Test the Antigravity plugin in a live session
- [x] Open sign-up to other people
  - [x] Rate limits, pairing network warning, revoked-session check, project cap
  - [x] Download my data, delete my account, privacy page, security headers
- [x] Pictures in a project's ideas, from the share sheet or an upload
- [x] Android home screen widget with today's pick (Android app 1.2.0)
- [x] Publish the code as a public GitHub repo, with the APK in its releases
- [ ] Check other people can sign in with Google on the live site

## Links
- Live: https://apsis--studio-2354583548-7a89f.asia-southeast1.hosted.app
- Code: https://github.com/ShooterGMan/apsis-tracker
- Android app: https://github.com/ShooterGMan/apsis-tracker/releases/latest

## Next
Sign in on the live site from a second Google account to check sign-up works for others, then set up the widget on your phone.

## Log
- 2026-12-22 · Claude Code · The connect command moves a computer to the account it was copied from, and can fill empty plans with Claude Code, Codex or Antigravity
- 2026-12-22 · Claude Code · Gave the GitHub page a visual README with screenshots of demo projects, a social preview image and topics; developer docs moved to docs/DEVELOPMENT.md
- 2026-12-22 · Claude Code · Published the code as open source (MIT) on GitHub with a clean history, and released the Android app 1.2.0 there
- 2026-12-22 · Claude Code · Opened sign-up to everyone with rate limits, data download, account deletion, a privacy page and security headers; added pictures to ideas and an Android home screen widget (app 1.2.0)
- 2026-12-22 · Claude Code · Added today's pick on the home page and sharing links or text to a project's ideas from the phone; Android app 1.1.0
- 2026-12-22 · Claude Code · Registered the GitHub App and deployed its keys; the setup script now ignores a reloaded finish page
- 2026-12-21 · Claude Code · Reminders now come one project at a time, at random moments in your coding hours, with a weekly summary, welcome screens and per-project settings; added the Android app, Antigravity session dates, a GitHub App setup script, and always-visible names on the orbit
- 2026-12-21 · Claude Code · Last-worked dates now count uncommitted work, other branches and real Claude Code and Codex sessions; fixed the flaky test start on Windows
- 2026-12-21 · Claude Code · Each project now shows which coding tools worked on it, with a filter on home; Codex and Copilot CLI connect too
- 2026-12-21 · Claude Code · Added optional public progress pages with revocable links
- 2026-12-21 · Claude Code · Added time-spent estimates and a keep-or-let-go prompt for long-quiet projects
- 2026-12-21 · Claude Code · Added a Links section with a safe hourly live-site check, and GitHub Actions build status
- 2026-12-21 · Claude Code · Added blockers (page, reminders, MCP set_blocker) and a scope-creep check on the plan
- 2026-12-21 · Claude Code · Added the Resume button and an ideas inbox that the plugin writes into APSIS.md at session start
- 2026-12-21 · Claude Code · Added the session log and sub-steps: the project page now shows a sessions timeline and a progress chart
- 2026-12-21 · Claude Code · Stopped Dark Reader repainting the site; wrote this plan
