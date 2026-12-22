---
name: track
description: Start tracking this project in Apsis Tracker. Use when the user asks to track this project, set up Apsis, or create APSIS.md.
---

# Track this project in Apsis Tracker

1. If `APSIS.md` already exists in the project root, the project is already tracked, so skip step 3. Keep its top block and bring its Goal, Plan and Next up to date, filling in any that are empty.
2. Work out what the project is. Read `PLAN.md`, `TODO.md`, `ROADMAP.md` and the README if they exist, then look at the code enough to tell what is finished and what isn't.
3. Call the `register_project` tool of the Apsis Tracker MCP server with a short, human-friendly name and the output of `git remote get-url origin` (leave it out if there isn't one, and remove any username or token from it).
4. Write `APSIS.md` in the project root in the format the tool returns, keeping the first block exactly as given.
   - **Goal:** one sentence on what "done" looks like.
   - **Plan:** 5 to 15 checkboxes, one line each. Tick what already works. Break any item bigger than a session or two into indented sub-step checkboxes under it, so progress shows as the smaller steps get done.
   - **Next:** the single most useful next step, in one short sentence. This line appears in reminders, so it should make sense weeks later.
   - **Log:** newest first, one line per session that changed something: `- YYYY-MM-DD · <tool> · <what changed, in plain words>`. Start it with a line for this session. Keep the newest 20 lines; Apsis keeps the full history.
   - **Links:** only if the project is deployed: `- Live: https://…`, plus any other useful links. Apsis checks that the live address answers.
   - Leave out secrets and anything the user wouldn't want stored outside this computer, because the file is sent to Apsis Tracker.
5. From then on, keep the file current as you work: tick steps when they're done, update Next, and add a Log line at the end of each session that changed something.
6. Show the user the goal and next step, and ask whether they look right.

If the tool isn't available, tell the user to run the connect command from Apsis Tracker's Settings page. Don't invent a project id.
