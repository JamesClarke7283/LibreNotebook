// How this copy is shared: the Settings → Server page.

import { getLogger } from "../../lib/logger.ts";
import { getUserRole } from "../../lib/request-context.ts";
import {
  isWindowMode,
  multiUserEnabled,
  type SignupPolicy,
  type StoredServerConfig,
  saveStoredConfig,
  serverConfig,
  serverLocks,
} from "../../lib/server-config.ts";
import type { ServerView } from "../../lib/types.ts";
import { createAccount, hasAccounts, reloadAuth, signIn } from "../accounts.ts";
import { type Ctx, HttpError, readJson, str } from "../http.ts";
import { applyListener, assertPortFree } from "../listener.ts";
import { isLocalRequest, lanUrls } from "../origin.ts";

const log = getLogger("server");

/** With accounts, the admin decides. Without, whoever is sitting at the
 *  computer: someone else on the network must not be able to. */
function assertMayManage({ req, clientIp }: Ctx): void {
  if (multiUserEnabled()) {
    if (getUserRole() === "admin") return;
    throw new HttpError(403, "Only an admin can change this.");
  }
  if (isLocalRequest(req, clientIp)) return;
  throw new HttpError(
    403,
    "Open LibreNotebook on the computer it runs on to change this.",
  );
}

export async function get(ctx: Ctx): Promise<Response> {
  assertMayManage(ctx);
  const { serverMode, port, accounts, signup, publicUrl } = serverConfig();
  const urls = serverMode ? lanUrls(port) : [];
  if (publicUrl) urls.unshift(publicUrl);
  const view: ServerView = {
    serverMode,
    port,
    accounts,
    signup,
    publicUrl,
    locks: serverLocks(),
    urls,
    hasAccounts: await hasAccounts(),
    windowMode: isWindowMode(),
  };
  return Response.json(view);
}

/**
 * Any of { serverMode, port, accounts, signup, publicUrl }, plus
 * `admin: { name, email, password }` when turning accounts on for the first
 * time. The admin account is created before anyone else can connect, so
 * nobody can get there first.
 */
export async function post(ctx: Ctx): Promise<Response> {
  assertMayManage(ctx);
  const body = await readJson(ctx.req);
  const locks = serverLocks();
  const patch: StoredServerConfig = {};

  for (const key of ["serverMode", "accounts"] as const) {
    if (typeof body[key] === "boolean" && !locks[key]) patch[key] = body[key];
  }
  if (body.port !== undefined && !locks.port) {
    const port = Number(body.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      throw new HttpError(400, "Choose a port between 1024 and 65535.");
    }
    patch.port = port;
  }
  if (typeof body.signup === "string" && !locks.signup) {
    if (!["approval", "invite", "open"].includes(body.signup)) {
      throw new HttpError(400, "Unknown sign-up rule");
    }
    patch.signup = body.signup as SignupPolicy;
  }
  if (typeof body.publicUrl === "string" && !locks.publicUrl) {
    patch.publicUrl = parsePublicUrl(body.publicUrl);
  }

  const before = serverConfig();
  const serverMode = patch.serverMode ?? before.serverMode;
  const accounts = locks.accounts
    ? before.accounts
    : serverMode && (patch.accounts ?? (before.accounts || !before.serverMode));
  if (!locks.accounts) patch.accounts = accounts;
  if (patch.port && patch.port !== before.port)
    await assertPortFree(patch.port);

  let headers: Headers | undefined;
  if (accounts && !(await hasAccounts())) {
    const admin = (body.admin ?? {}) as Record<string, unknown>;
    const email = str(admin.email).toLowerCase();
    const password = typeof admin.password === "string" ? admin.password : "";
    await createAccount({ name: str(admin.name), email, password });
    headers = await signIn(ctx.req, email, password);
  }

  saveStoredConfig(patch);
  reloadAuth();
  const after = serverConfig();
  log.info("server settings changed", {
    serverMode: after.serverMode,
    port: after.port,
    accounts: after.accounts,
    signup: after.signup,
  });
  // Answer first; the listener restarts right after.
  applyListener();
  return Response.json(
    {
      ok: true,
      port: after.port,
      needsSignIn: after.accounts && !before.accounts && !headers,
    },
    { headers },
  );
}

function parsePublicUrl(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  const url = URL.parse(value);
  if (!url || !/^https?:$/.test(url.protocol)) {
    throw new HttpError(
      400,
      "Enter a full address, like https://notes.example.com.",
    );
  }
  return url.origin;
}
