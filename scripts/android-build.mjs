// Builds and signs the Android app, and puts the APK where the website offers it for download.
//   node scripts/android-build.mjs
// Needs a JDK (JAVA_HOME) and the Android SDK (ANDROID_HOME, or the default place Android Studio puts it).
// Signs with ~/.apsis/android/apsis-release.keystore, whose password is in keystore.txt next to it. Keep that folder:
// Android only accepts updates signed with the same key, and web/public/.well-known/assetlinks.json names its fingerprint.
// Bump appVersionCode and appVersionName in android/app/build.gradle before building an update.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const android = join(root, "android");
const keyDir = join(homedir(), ".apsis", "android");
const keystore = join(keyDir, "apsis-release.keystore");
const password = readFileSync(join(keyDir, "keystore.txt"), "utf8").match(/^password: (.+)$/m)?.[1]?.trim();
if (!existsSync(keystore) || !password) throw new Error(`No signing key in ${keyDir}.`);

const win = process.platform === "win32";
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT
  ?? (win ? join(process.env.LOCALAPPDATA ?? "", "Android", "Sdk") : join(homedir(), process.platform === "darwin" ? "Library/Android/sdk" : "Android/Sdk"));
const buildTools = join(sdk, "build-tools", readdirSync(join(sdk, "build-tools")).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop());
writeFileSync(join(android, "local.properties"), `sdk.dir=${sdk.replace(/\\/g, "/")}\n`);

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", shell: win, ...opts });
run(join(android, win ? "gradlew.bat" : "gradlew"), ["assembleRelease", "--no-daemon", "-q"], { cwd: android });

const version = readFileSync(join(android, "app", "build.gradle"), "utf8").match(/versionName "([^"]+)"/)?.[1] ?? "1.0.0";
const dist = join(android, "dist");
mkdirSync(dist, { recursive: true });
const aligned = join(dist, "aligned.apk"), apk = join(dist, `apsis-${version}.apk`);
run(join(buildTools, "zipalign"), ["-f", "-p", "4", join(android, "app", "build", "outputs", "apk", "release", "app-release-unsigned.apk"), aligned]);
// The password goes through an environment variable, so it never appears in a command line.
run(join(buildTools, win ? "apksigner.bat" : "apksigner"), ["sign", "--ks", keystore, "--ks-key-alias", "apsis", "--ks-pass", "env:APSIS_KS", "--key-pass", "env:APSIS_KS", "--out", apk, aligned],
  { env: { ...process.env, APSIS_KS: password } });
rmSync(aligned, { force: true });
rmSync(`${apk}.idsig`, { force: true });
copyFileSync(apk, join(root, "web", "public", "apsis.apk"));
console.log(`\nBuilt ${apk} and copied it to web/public/apsis.apk. Deploy the website to publish it.`);
