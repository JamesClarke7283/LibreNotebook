// Outbound requests made on a user's behalf (webpages, model servers).
//
// On someone's own computer any address is fair game: a model server on
// localhost is the normal case. Once other people have accounts, the
// server would let them reach machines only it can see, so members are
// limited to public addresses. Admins are not.

import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { getUserRole } from "./request-context.ts";
import { multiUserEnabled } from "./server-config.ts";

const MAX_REDIRECTS = 5;

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const) {
  blocked.addSubnet(net, bits, "ipv4");
}
for (const [net, bits] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blocked.addSubnet(net, bits, "ipv6");
}

export function isPrivateAddress(ip: string): boolean {
  const addr = ip.replace(/^\[|\]$/g, "").toLowerCase();
  const kind = isIP(addr);
  if (kind === 4) return blocked.check(addr, "ipv4");
  if (kind !== 6) return false;
  // IPv4-mapped and NAT64 addresses carry a v4 address in the low 32 bits.
  // URL normalises ::ffff:127.0.0.1 to ::ffff:7f00:1, so handle both forms.
  const mapped = addr.match(/^(?:::ffff:|64:ff9b::)(.+)$/)?.[1];
  if (mapped) {
    if (isIP(mapped) === 4) return blocked.check(mapped, "ipv4");
    const [hi = "0", lo = "0"] = mapped.split(":");
    const n = Number.parseInt(hi, 16) * 65536 + Number.parseInt(lo, 16);
    const v4 = [24, 16, 8, 0].map((s) => (n >>> s) & 255).join(".");
    return blocked.check(v4, "ipv4");
  }
  return blocked.check(addr, "ipv6");
}

/** Throws unless the current user may have the server contact `raw`. */
export async function assertReachable(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("That isn't a valid web address.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http and https addresses are supported.");
  }
  if (!multiUserEnabled() || getUserRole() === "admin") return url;

  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host)
    ? [host]
    : (await lookup(host, { all: true })).map((a) => a.address);
  if (addresses.some(isPrivateAddress)) {
    throw new Error(
      "Only an admin can use addresses on this server's own network.",
    );
  }
  return url;
}

/** fetch() that re-checks every redirect target. */
export async function guardedFetch(
  raw: string,
  init: RequestInit = {},
): Promise<Response> {
  let target = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = await assertReachable(target);
    const res = await fetch(url, { ...init, redirect: "manual" });
    const location = res.headers.get("location");
    if (res.status < 300 || res.status > 399 || !location) return res;
    await res.body?.cancel();
    target = new URL(location, url).href;
  }
  throw new Error("Too many redirects.");
}
