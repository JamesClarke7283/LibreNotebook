// Which addresses this server answers on, and which requests it trusts.

import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { isPrivateAddress } from "../lib/net-guard.ts";
import { isLoopbackHost, serverConfig } from "../lib/server-config.ts";
import { HttpError } from "./http.ts";

/** Addresses other devices on the network can use. */
export function lanUrls(port = serverConfig().port): string[] {
  const urls: string[] = [];
  // A container only knows its address inside Docker.
  if (existsSync("/.dockerenv")) return urls;
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    // Container bridges aren't reachable from other devices.
    if (/^(docker|br-|veth|virbr)/.test(name)) continue;
    for (const a of addresses ?? []) {
      if (
        a.family === "IPv4" &&
        !a.internal &&
        !a.address.startsWith("169.254.")
      ) {
        urls.push(`http://${a.address}:${port}`);
      }
    }
  }
  return urls;
}

/** The address to put in links that leave the app (mail, invites). Never
 *  derived from a request: a forged Host header would end up in a password
 *  reset mail. */
export function publicOrigin(): string {
  const { publicUrl, serverMode, port } = serverConfig();
  if (publicUrl) return new URL(publicUrl).origin;
  return (serverMode && lanUrls(port)[0]) || `http://localhost:${port}`;
}

/** The address for a link an admin asked for and is about to send someone:
 *  the one they're using themselves, unless it only works on this computer.
 *  Their request has been through assertTrusted(). */
export function linkOrigin(req: Request): string {
  const origin = req.headers.get("origin");
  if (serverConfig().publicUrl || !hostOf(origin)) return publicOrigin();
  const { hostname, origin: own } = new URL(origin!);
  return (isLoopbackHost(hostname) && lanUrls()[0]) || own;
}

/** Did the request come straight from this computer? A reverse proxy also
 *  connects from here, but says so in its headers. */
export function isLocalRequest(req: Request, clientIp: string): boolean {
  if (req.headers.has("x-forwarded-for") || req.headers.has("forwarded")) {
    return false;
  }
  return isLoopbackHost(clientIp.replace(/^::ffff:/, ""));
}

/** The visitor's address, for rate limits. Only a proxy on this machine or
 *  network is believed about who it's forwarding for. */
export function visitorIp(req: Request, clientIp: string): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",").at(-1);
  return forwarded && isPrivateAddress(clientIp) ? forwarded.trim() : clientIp;
}

function hostOf(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).host;
  } catch {
    return null;
  }
}

/**
 * Refuse requests a hostile website could have made.
 *
 * - Listening on loopback only: the Host must be a loopback name, or the
 *   configured public address. Otherwise a website could point its own
 *   domain at 127.0.0.1 and read notebooks (DNS rebinding).
 * - Anything that changes state must come from our own pages.
 */
export function assertTrusted(req: Request, url: URL): void {
  const { host, publicUrl } = serverConfig();
  const ownHosts = [
    url.host,
    req.headers.get("x-forwarded-host"),
    hostOf(publicUrl),
  ];
  if (
    isLoopbackHost(host) &&
    !isLoopbackHost(url.hostname) &&
    url.host !== hostOf(publicUrl)
  ) {
    throw new HttpError(
      403,
      `This server doesn't answer to "${url.host}". If it's behind a reverse ` +
        `proxy, set PUBLIC_URL to the address people use.`,
    );
  }
  if (req.method === "GET" || req.method === "HEAD") return;
  const site = req.headers.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return;
  const origin = req.headers.get("origin");
  // No Origin and no Sec-Fetch-Site: not a browser (curl, scripts).
  if (!origin && !site) return;
  // "null" (a sandboxed frame) has no host, and neither may match another
  // host that's missing.
  const from = hostOf(origin);
  if (from && ownHosts.includes(from)) return;
  throw new HttpError(403, "This request came from another website.");
}
