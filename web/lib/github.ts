import "server-only";
import { createHmac, createSign, timingSafeEqual } from "node:crypto";
import { env } from "./env";

const API = "https://api.github.com";
export const githubReady = () => !!(process.env.GITHUB_APP_ID && process.env.GITHUB_APP_SLUG);

export function validSignature(body: string, header: string | null, secret: string) {
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  const given = Buffer.from(header ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function gh<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init, cache: "no-store", signal: AbortSignal.timeout(8000),
    headers: {
      accept: "application/vnd.github+json", "user-agent": "apsis-tracker",
      authorization: `Bearer ${token}`, ...init.headers,
    },
  });
  if (!res.ok) throw Object.assign(new Error(`GitHub ${res.status} on ${path}`), { status: res.status });
  return (res.headers.get("content-type")?.includes("json") ? res.json() : res.text()) as T;
}

async function installationToken(installationId: number) {
  const now = Math.floor(Date.now() / 1000);
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iat: now - 60, exp: now + 540, iss: env("GITHUB_APP_ID") })}`;
  const key = env("GITHUB_APP_PRIVATE_KEY").replace(/\\n/g, "\n");
  const jwt = `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(key, "base64url")}`;
  const { token } = await gh<{ token: string }>(`/app/installations/${installationId}/access_tokens`, jwt, { method: "POST" });
  return token;
}

export async function readApsisFile(installationId: number, fullName: string, ref: string): Promise<string | null> {
  try {
    return await gh<string>(`/repos/${fullName}/contents/APSIS.md?ref=${encodeURIComponent(ref)}`,
      await installationToken(installationId), { headers: { accept: "application/vnd.github.raw+json" } });
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

export async function installationRepos(installationId: number): Promise<string[]> {
  const { repositories } = await gh<{ repositories: { full_name: string }[] }>(
    "/installation/repositories?per_page=100", await installationToken(installationId));
  return repositories.map((r) => r.full_name.toLowerCase());
}

/** Confirms that the person finishing the install really has access to it. */
export async function verifyInstallation(code: string, installationId: number) {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST", headers: { accept: "application/json", "content-type": "application/json" }, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ client_id: env("GITHUB_APP_CLIENT_ID"), client_secret: env("GITHUB_APP_CLIENT_SECRET"), code }),
  });
  const { access_token: token } = await res.json();
  if (!token) return null;
  const [me, { installations }] = await Promise.all([
    gh<{ id: number }>("/user", token),
    gh<{ installations: { id: number; account: { id: number; login: string } }[] }>("/user/installations?per_page=100", token),
  ]);
  const found = installations.find((i) => i.id === installationId);
  if (!found) return null;
  const is_owner = found.account.id === me.id;
  const repos = is_owner ? [] : (await gh<{ repositories: { full_name: string }[] }>(
    `/user/installations/${installationId}/repositories?per_page=100`, token)).repositories.map((r) => r.full_name.toLowerCase());
  return { account_login: found.account.login, is_owner, repos };
}
