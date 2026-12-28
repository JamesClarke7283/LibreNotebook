import { describe, expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  isLoopbackHost,
  saveStoredConfig,
  serverConfig,
  serverLocks,
} from "../../src/lib/server-config.ts";
import { cleanEnvironment } from "../env.ts";

const { dir } = cleanEnvironment();

test("out of the box: this computer only, no accounts", () => {
  expect(serverConfig()).toMatchObject({
    serverMode: false,
    host: "127.0.0.1",
    port: 5173,
    accounts: false,
    signup: "approval",
  });
});

test("server mode from Settings: every address, with accounts", () => {
  saveStoredConfig({ serverMode: true });
  expect(serverConfig()).toMatchObject({
    serverMode: true,
    host: "0.0.0.0",
    accounts: true,
    signup: "approval",
  });
  expect(serverLocks().serverMode).toBe(false);
});

test("the environment wins and locks the setting", () => {
  saveStoredConfig({ serverMode: true, port: 9000, signup: "open" });
  process.env.SERVER_MODE = "0";
  process.env.PORT = "7000";
  process.env.SIGNUP_POLICY = "invite";
  expect(serverConfig()).toMatchObject({
    serverMode: false,
    port: 7000,
    signup: "invite",
  });
  expect(serverLocks()).toMatchObject({
    serverMode: true,
    port: true,
    signup: true,
    publicUrl: false,
  });
});

test("HOST decides whether it's a server, unless told otherwise", () => {
  process.env.HOST = "0.0.0.0";
  expect(serverConfig().serverMode).toBe(true);
  process.env.HOST = "127.0.0.1";
  expect(serverConfig().serverMode).toBe(false);
});

test("a .env can't put a sign-in page into the desktop window", () => {
  process.env.LIBRENOTEBOOK_WINDOW = "1";
  process.env.MULTI_USER = "1";
  process.env.SERVER_MODE = "1";
  process.env.PORT = "6000";
  expect(serverConfig()).toMatchObject({
    serverMode: false,
    accounts: false,
    port: 6000,
  });
  // Turned on in Settings, it still works there.
  saveStoredConfig({ serverMode: true });
  expect(serverConfig()).toMatchObject({ serverMode: true, accounts: true });
});

test("a damaged file is an error, not a server without accounts", async () => {
  await writeFile(join(dir(), "server.json"), "{ oops");
  expect(() => serverConfig()).toThrow("Could not read");
});

describe("isLoopbackHost", () => {
  test.each(["localhost", "127.0.0.1", "127.1.2.3", "::1", "[::1]"])(
    "%s is",
    (host) => expect(isLoopbackHost(host)).toBe(true),
  );
  test.each(["0.0.0.0", "192.168.1.2", "127.evil.com", "::"])(
    "%s isn't",
    (host) => expect(isLoopbackHost(host)).toBe(false),
  );
});
