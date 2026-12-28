import { describe, expect, test } from "bun:test";
import { assertReachable, isPrivateAddress } from "../../src/lib/net-guard.ts";
import { type Role, withUser } from "../../src/lib/request-context.ts";
import { saveStoredConfig } from "../../src/lib/server-config.ts";
import { cleanEnvironment } from "../env.ts";

cleanEnvironment();

test.each([
  "127.0.0.1",
  "10.1.2.3",
  "172.31.0.1",
  "192.168.1.1",
  "169.254.169.254",
  "0.0.0.0",
  "::1",
  "[::1]",
  "fd00::1",
  "fe80::1",
  "::ffff:127.0.0.1",
  "::ffff:7f00:1",
  "64:ff9b::a00:1",
])("%s is private", (ip) => expect(isPrivateAddress(ip)).toBe(true));

test.each(["1.1.1.1", "172.32.0.1", "2606:4700::1111", "::ffff:101:101"])(
  "%s is public",
  (ip) => expect(isPrivateAddress(ip)).toBe(false),
);

describe("who may have the server contact what", () => {
  const as = (role: Role, url: string) =>
    withUser("u", () => assertReachable(url), role);

  test("alone on your computer: anything on the web or at home", async () => {
    await assertReachable("http://localhost:11434");
    expect(assertReachable("file:///etc/passwd")).rejects.toThrow("Only http");
    expect(assertReachable("nonsense")).rejects.toThrow("valid web address");
  });

  test("on a server: only admins reach its own network", async () => {
    saveStoredConfig({ serverMode: true });
    await as("admin", "http://127.0.0.1:11434");
    await as("member", "http://1.1.1.1/");
    for (const url of [
      "http://127.0.0.1:11434",
      "http://localhost/",
      "http://[::1]/",
      "http://2130706433/",
      "http://169.254.169.254/latest/meta-data",
    ]) {
      expect(as("member", url)).rejects.toThrow("Only an admin");
    }
  });
});
