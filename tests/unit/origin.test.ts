import { describe, expect, test } from "bun:test";
import { saveStoredConfig } from "../../src/lib/server-config.ts";
import {
  assertTrusted,
  isLocalRequest,
  lanUrls,
  linkOrigin,
  publicOrigin,
  visitorIp,
} from "../../src/server/origin.ts";
import { cleanEnvironment } from "../env.ts";

cleanEnvironment();

const request = (
  method: string,
  url: string,
  headers: Record<string, string> = {},
) => {
  const req = new Request(url, { method, headers });
  return () => assertTrusted(req, new URL(url));
};

describe("requests from other websites", () => {
  const url = "http://localhost:5173/api/notebooks";
  test("may not change anything", () => {
    const evil = { origin: "https://evil.example" };
    expect(request("POST", url, evil)).toThrow("another website");
    expect(request("DELETE", url, evil)).toThrow();
    expect(request("POST", url, { origin: "null" })).toThrow();
    expect(request("POST", url, { "sec-fetch-site": "cross-site" })).toThrow();
  });
  test("our own pages and scripts may", () => {
    expect(
      request("POST", url, { origin: "http://localhost:5173" }),
    ).not.toThrow();
    expect(request("POST", url)).not.toThrow();
  });
  test("a domain pointed at this computer doesn't even read", () => {
    expect(request("GET", "http://evil.example:5173/api/notebooks")).toThrow(
      "doesn't answer to",
    );
  });
  test("a server answers to every name, and to its proxy", () => {
    saveStoredConfig({ serverMode: true, publicUrl: "https://notes.example" });
    expect(request("GET", "http://nas:5173/")).not.toThrow();
    expect(
      request("POST", "http://nas:5173/api/x", {
        origin: "https://notes.example",
      }),
    ).not.toThrow();
  });
});

test("a proxy on this computer isn't someone at this computer", () => {
  const plain = new Request("http://x/");
  const proxied = new Request("http://x/", {
    headers: { "x-forwarded-for": "9.9.9.9" },
  });
  expect(isLocalRequest(plain, "::ffff:127.0.0.1")).toBe(true);
  expect(isLocalRequest(plain, "192.168.1.5")).toBe(false);
  expect(isLocalRequest(proxied, "127.0.0.1")).toBe(false);
  expect(visitorIp(proxied, "127.0.0.1")).toBe("9.9.9.9");
  // Not from a stranger who made it up.
  expect(visitorIp(proxied, "8.8.8.8")).toBe("8.8.8.8");
});

test("links in mails use the public address if there is one", () => {
  expect(publicOrigin()).toBe("http://localhost:5173");
  saveStoredConfig({ publicUrl: "https://notes.example/" });
  expect(publicOrigin()).toBe("https://notes.example");
});

test("an invite link uses the address the admin uses", () => {
  const from = (origin?: string) =>
    linkOrigin(
      new Request("http://x/", { headers: origin ? { origin } : undefined }),
    );
  saveStoredConfig({ serverMode: true });
  expect(from("https://nas.example:8443")).toBe("https://nas.example:8443");
  // This computer has other names for other devices, if it's on a network.
  expect(from("http://localhost:8080")).toBe(
    lanUrls()[0] ?? "http://localhost:8080",
  );
  expect(from("null")).toBe(publicOrigin());
  saveStoredConfig({ publicUrl: "https://notes.example" });
  expect(from("https://nas.example:8443")).toBe("https://notes.example");
});
