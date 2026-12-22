// Starts Vitest from "C:\..." even when the terminal is in "c:\...": with a lower-case drive letter,
// Vitest on Windows loads itself twice and fails every file with "failed to find the runner".
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const upper = (path) => path.replace(/^[a-z]:/, (d) => d.toUpperCase());
const cwd = upper(process.cwd());
const vitest = upper(fileURLToPath(new URL("../node_modules/vitest/vitest.mjs", import.meta.url)));
const { status } = spawnSync(process.execPath, [...process.execArgv, vitest, ...process.argv.slice(2)], { cwd, stdio: "inherit" });
process.exit(status ?? 1);
