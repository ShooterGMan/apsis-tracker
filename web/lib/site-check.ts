import "server-only";
import { lookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";

/*
 * Checks whether a project's live site answers. The URL comes from a user's APSIS.md, so it is treated as
 * hostile: only http(s) on the default ports, and every address is checked when the connection is made
 * (not before), so a hostname can't resolve to something public for the check and private for the request.
 */

const PRIVATE = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96], ["2001:db8::", 32]] as const) PRIVATE.addSubnet(net, bits, "ipv6");

export function isPublicAddress(address: string) {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  if (mapped) return isPublicAddress(mapped);
  const family = isIP(address);
  return family !== 0 && !PRIVATE.check(address, family === 4 ? "ipv4" : "ipv6");
}

/** A URL worth trying: http(s), default port, a real hostname. */
export function checkableUrl(raw: string): URL | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (!["http:", "https:"].includes(url.protocol) || url.port || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host.endsWith(".internal") || host.endsWith(".local") || host.endsWith(".localhost")) return null;
  if (isIP(host.replace(/^\[|\]$/g, "")) && !isPublicAddress(host.replace(/^\[|\]$/g, ""))) return null;
  return url;
}

const safeLookup: typeof lookup = ((hostname: string, options: object, callback: (...args: unknown[]) => void) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    const ok = addresses.filter((a) => isPublicAddress(a.address));
    if (!ok.length || ok.length !== addresses.length) return callback(Object.assign(new Error("Private address"), { code: "EPRIVATE" }));
    return (options as { all?: boolean }).all ? callback(null, ok) : callback(null, ok[0].address, ok[0].family);
  });
}) as typeof lookup;

function request(url: URL, timeout: number) {
  return new Promise<{ status: number; location?: string }>((resolve, reject) => {
    const req = (url.protocol === "https:" ? https : http).request(url, {
      method: "GET", lookup: safeLookup, timeout,
      headers: { "user-agent": "ApsisTracker-SiteCheck/1.0", accept: "text/html,*/*" },
    }, (res) => {
      resolve({ status: res.statusCode ?? 0, location: res.headers.location });
      res.destroy(); // the status is all we need
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("Timed out"), { code: "ETIMEDOUT" })));
    req.on("error", reject);
    req.end();
  });
}

export type SiteCheck = { ok: boolean; status: number | null; error: string | null; at: string };

export async function checkSite(raw: string, timeout = 6000): Promise<SiteCheck> {
  const at = new Date().toISOString();
  let url = checkableUrl(raw);
  if (!url) return { ok: false, status: null, error: "Not a public web address", at };
  try {
    for (let hops = 0; hops <= 3; hops++) {
      const { status, location } = await request(url, timeout);
      if (status >= 300 && status < 400 && location) {
        const next = checkableUrl(new URL(location, url).href);
        if (!next) return { ok: false, status, error: "Redirects somewhere we won't follow", at };
        url = next;
        continue;
      }
      return { ok: status >= 200 && status < 400, status, error: null, at };
    }
    return { ok: false, status: null, error: "Too many redirects", at };
  } catch (e) {
    const code = (e as { code?: string }).code;
    const error = code === "EPRIVATE" ? "Not a public web address" : code === "ENOTFOUND" ? "Address not found"
      : code === "ETIMEDOUT" ? "No answer in 6 seconds" : "Couldn't connect";
    return { ok: false, status: null, error, at };
  }
}
