// How this copy of LibreNotebook is served.
//
// Two ways to set it, same result:
//   - Settings → Server, saved to <data dir>/server.json
//   - environment variables (Docker, systemd, .env)
//
// An environment variable always wins and locks the matching field in the
// UI, so an operator's deployment can't be reconfigured from the browser.
//
//   SERVER_MODE    1 = other devices can connect, 0 = this computer only
//   HOST           exact bind address; implies SERVER_MODE when not loopback
//   PORT           listening port
//   MULTI_USER     1 = people sign in, 0 = no accounts (default: on in
//                  server mode, off otherwise)
//   SIGNUP_POLICY  approval | invite | open
//   PUBLIC_URL     the address people type in (BETTER_AUTH_URL also works)
//
// In the desktop window ($LIBRENOTEBOOK_WINDOW=1) only PORT is read from
// the environment: a stray .env must not put a login screen in front of a
// local app. Turning on server mode in Settings still works there.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { baseDataDir } from "./base-dir.ts";

/** What happens when someone without an invite tries to sign up.
 *  approval: they wait until an admin accepts them. invite: refused.
 *  open: they get an account straight away. */
export type SignupPolicy = "approval" | "invite" | "open";

export interface StoredServerConfig {
  serverMode?: boolean;
  port?: number;
  accounts?: boolean;
  signup?: SignupPolicy;
  publicUrl?: string;
  /** The account that owns the data in the base directory, i.e. whoever
   *  created the first account on what used to be a single-user install. */
  ownerId?: string;
}

export interface ServerConfig {
  serverMode: boolean;
  host: string;
  port: number;
  accounts: boolean;
  signup: SignupPolicy;
  publicUrl: string | null;
  ownerId: string | null;
}

export type ServerLocks = Record<
  "serverMode" | "port" | "accounts" | "signup" | "publicUrl",
  boolean
>;

export const DEFAULT_PORT = 5173;

function configPath(): string {
  return join(baseDataDir(), "server.json");
}

let cache: { path: string; value: StoredServerConfig } | null = null;

export function readStoredConfig(): StoredServerConfig {
  const path = configPath();
  if (cache?.path === path) return cache.value;
  let value: StoredServerConfig = {};
  try {
    value = JSON.parse(readFileSync(path, "utf8")) as StoredServerConfig;
  } catch (err) {
    // A damaged file must not silently fall back to "no accounts".
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      throw new Error(`Could not read ${path}: ${(err as Error).message}`);
    }
  }
  cache = { path, value };
  return value;
}

export function saveStoredConfig(patch: StoredServerConfig): void {
  const path = configPath();
  const value = { ...readStoredConfig(), ...patch };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 2));
  renameSync(`${path}.tmp`, path);
  cache = { path, value };
}

export function isWindowMode(): boolean {
  return envFlag("LIBRENOTEBOOK_WINDOW") === true;
}

function envFlag(name: string): boolean | undefined {
  const v = process.env[name]?.trim().toLowerCase();
  if (!v) return undefined;
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

function envPort(): number | undefined {
  const n = Number(process.env.PORT);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : undefined;
}

function envSignup(): SignupPolicy | undefined {
  const v = process.env.SIGNUP_POLICY?.trim().toLowerCase();
  if (v === "approval" || v === "invite" || v === "open") return v;
  return undefined;
}

export function isLoopbackHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  return h === "localhost" || h === "::1" || /^127(\.\d+){3}$/.test(h);
}

function readEnv() {
  const port = envPort();
  if (isWindowMode()) return { port };
  const host = process.env.HOST?.trim() || undefined;
  return {
    host,
    port,
    serverMode:
      envFlag("SERVER_MODE") ??
      (host === undefined ? undefined : !isLoopbackHost(host)),
    accounts: envFlag("MULTI_USER"),
    signup: envSignup(),
    publicUrl:
      process.env.PUBLIC_URL?.trim() ||
      process.env.BETTER_AUTH_URL?.trim() ||
      undefined,
  };
}

export function serverConfig(): ServerConfig {
  const env: ReturnType<typeof readEnv> & {
    host?: string;
    serverMode?: boolean;
    accounts?: boolean;
    signup?: SignupPolicy;
    publicUrl?: string;
  } = readEnv();
  const stored = readStoredConfig();
  const serverMode = env.serverMode ?? stored.serverMode ?? false;
  return {
    serverMode,
    host: env.host ?? (serverMode ? "0.0.0.0" : "127.0.0.1"),
    port: env.port ?? stored.port ?? DEFAULT_PORT,
    // Sharing on a network means accounts unless someone says otherwise.
    accounts: env.accounts ?? (serverMode && (stored.accounts ?? true)),
    signup: env.signup ?? stored.signup ?? "approval",
    publicUrl: (env.publicUrl ?? stored.publicUrl)?.replace(/\/+$/, "") || null,
    ownerId: stored.ownerId ?? null,
  };
}

export function serverLocks(): ServerLocks {
  const env = readEnv() as Record<string, unknown>;
  const locked = (key: string) => env[key] !== undefined;
  return {
    serverMode: locked("serverMode"),
    port: locked("port"),
    accounts: locked("accounts"),
    signup: locked("signup"),
    publicUrl: locked("publicUrl"),
  };
}

/** Whether people sign in. */
export function multiUserEnabled(): boolean {
  return serverConfig().accounts;
}
