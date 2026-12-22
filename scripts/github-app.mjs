// Registers Apsis Tracker's GitHub App on your GitHub account, then stores its keys as Firebase App Hosting secrets.
//   node scripts/github-app.mjs
// It opens GitHub with everything filled in; you only click "Create GitHub App". Nothing secret is printed.
// Afterwards, deploy (cd web && firebase deploy --only apphosting) and use Settings → Connect GitHub in the app.
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const yamlFile = join(root, "web", "apphosting.yaml");
const yaml = readFileSync(yamlFile, "utf8");
const appUrl = process.argv[2] ?? yaml.match(/variable: APP_URL, value: "([^"]+)"/)?.[1];
const project = JSON.parse(readFileSync(join(root, ".firebaserc"), "utf8")).projects.default;
const backend = "apsis";
if (!appUrl || !project) throw new Error("Couldn't find the app's address or Firebase project.");

const state = randomUUID();
let finished = false; // GitHub's code works once; a reload of the finish page must not undo a success
const firebase = (...args) => execFileSync("firebase", [...args, "--project", project], { stdio: ["ignore", "ignore", "inherit"], shell: process.platform === "win32" });
const escape = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const page = (body) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(`<!doctype html><meta charset="utf-8"><title>Apsis Tracker</title><body style="font:16px system-ui;max-width:40rem;margin:4rem auto;padding:0 1rem">${body}`); };

  if (url.pathname === "/") {
    const { port } = server.address();
    const manifest = {
      name: `Apsis Tracker ${randomBytes(2).toString("hex")}`, // must be unique on GitHub; you can rename it on the next page
      url: appUrl, public: false,
      hook_attributes: { url: `${appUrl}/api/github`, active: true },
      redirect_url: `http://127.0.0.1:${port}/done`,
      callback_urls: [`${appUrl}/api/github/setup`], setup_url: `${appUrl}/api/github/setup`, setup_on_update: true,
      request_oauth_on_install: true,
      default_permissions: { contents: "read", metadata: "read", actions: "read" },
      default_events: ["push", "workflow_run"],
    };
    return page(`<p>Opening GitHub…</p><form id="f" method="post" action="https://github.com/settings/apps/new?state=${state}">
      <input type="hidden" name="manifest" value="${escape(JSON.stringify(manifest))}"><button>Continue to GitHub</button></form>
      <script>document.getElementById("f").submit()</script>`);
  }

  if (url.pathname === "/done") {
    if (finished) return page("<p>Already done. You can close this tab.</p>");
    if (url.searchParams.get("state") !== state || !url.searchParams.get("code")) return page("<p>That link didn't come from this script. Run it again.</p>");
    try {
      const r = await fetch(`https://api.github.com/app-manifests/${encodeURIComponent(url.searchParams.get("code"))}/conversions`, {
        method: "POST", headers: { accept: "application/vnd.github+json", "user-agent": "apsis-tracker-setup" },
      });
      if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
      const app = await r.json();
      finished = true;
      const secrets = { GITHUB_APP_CLIENT_SECRET: app.client_secret, GITHUB_APP_PRIVATE_KEY: app.pem, GITHUB_WEBHOOK_SECRET: app.webhook_secret };
      // Run from an empty folder so the CLI doesn't edit apphosting.yaml itself; this script does that below.
      const dir = mkdtempSync(join(tmpdir(), "apsis-gh-"));
      try {
        for (const [name, value] of Object.entries(secrets)) {
          const file = join(dir, name);
          writeFileSync(file, value, { mode: 0o600 });
          execFileSync("firebase", ["apphosting:secrets:set", name, "--data-file", `"${file}"`, "--force", "--project", project],
            { cwd: dir, stdio: ["ignore", "ignore", "inherit"], shell: process.platform === "win32" });
        }
        firebase("apphosting:secrets:grantaccess", Object.keys(secrets).join(","), "--backend", backend);
      } finally { rmSync(dir, { recursive: true, force: true }); }

      const lines = [
        `  - { variable: GITHUB_APP_ID, value: "${app.id}" }`,
        `  - { variable: GITHUB_APP_SLUG, value: "${app.slug}" }`,
        `  - { variable: GITHUB_APP_CLIENT_ID, value: "${app.client_id}" }`,
        ...Object.keys(secrets).map((n) => `  - { variable: ${n}, secret: ${n} }`),
      ];
      const kept = readFileSync(yamlFile, "utf8").split("\n").filter((l) => !/variable: GITHUB_/.test(l));
      writeFileSync(yamlFile, `${kept.join("\n").trimEnd()}\n${lines.join("\n")}\n`);
      page(`<h1>GitHub App created</h1><p><b>${escape(app.name)}</b> is registered and its keys are stored in Firebase. You can close this tab.</p>`);
      console.log(`\nGitHub App "${app.name}" created (${app.html_url}). Keys stored as App Hosting secrets; web/apphosting.yaml updated.`);
      console.log("Next: deploy, then open Settings in Apsis and choose Connect GitHub.");
    } catch (e) {
      page(`<p>Something went wrong: ${escape(String(e.message ?? e))}. Run the script again.</p>`);
      console.error(e.message ?? e);
      process.exitCode = 1;
    }
    server.close();
  }
});

server.listen(0, "127.0.0.1", () => {
  const start = `http://127.0.0.1:${server.address().port}/`;
  console.log(`Opening ${start} in your browser. If nothing opens, open it yourself.`);
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", start]] : [process.platform === "darwin" ? "open" : "xdg-open", [start]];
  try { execFileSync(cmd, args, { stdio: "ignore" }); } catch {}
});
setTimeout(() => { console.error("Gave up after 15 minutes."); process.exit(1); }, 15 * 60_000).unref();
