// Accounts, for when more than one person uses this server.
//
// Better Auth handles passwords, sessions and cookies on top of a SQLite
// file (<data dir>/auth.sqlite). Who gets in is decided here:
//
//   - The first account is the admin.
//   - After that, an invite link gets you in straight away. Without one you
//     can ask, and an admin accepts or declines (SignupPolicy "approval"),
//     or you're refused ("invite"). "open" lets anyone in.
//
// Better Auth's own sign-up endpoint is switched off so there is exactly
// one way to create an account: createAccount().

import { Database } from "bun:sqlite";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { getMigrations } from "better-auth/db/migration";
import { sendEmail } from "../lib/email.ts";
import { errorMessage, getLogger } from "../lib/logger.ts";
import { baseDataDir, userDataDir } from "../lib/paths.ts";
import type { Role } from "../lib/request-context.ts";
import { saveStoredConfig, serverConfig } from "../lib/server-config.ts";
import { serialised } from "../lib/storage.ts";
import { HttpError } from "./http.ts";
import { publicOrigin } from "./origin.ts";

const log = getLogger("accounts");

export type AccountStatus = "active" | "pending";

export interface Person {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: AccountStatus;
  createdAt: string;
}

export interface Invite {
  id: string;
  note: string;
  createdAt: string;
  expiresAt: string;
}

/** Header the server sets (and strips from clients) so rate limits apply
 *  per visitor. */
export const CLIENT_IP_HEADER = "x-librenotebook-client-ip";

const INVITE_DAYS = 7;
export const MIN_PASSWORD = 8;

// ---------------------------------------------------------------- setup

function authSecret(): string {
  const fromEnv = process.env.BETTER_AUTH_SECRET?.trim();
  if (fromEnv) return fromEnv;
  const path = join(baseDataDir(), "auth-secret");
  if (existsSync(path)) return readFileSync(path, "utf8").trim();
  const secret = randomBytes(32).toString("hex");
  writeFileSync(path, secret, { mode: 0o600 });
  return secret;
}

function buildAuth(db: Database) {
  const { publicUrl } = serverConfig();
  return betterAuth({
    appName: "LibreNotebook",
    database: db,
    baseURL: publicOrigin(),
    secret: authSecret(),
    telemetry: { enabled: false },
    logger: {
      level: "warn",
      log: (level, message) =>
        level === "error" ? log.error(message) : log.warn(message),
    },
    // The app has already compared Origin with Host by the time a request
    // gets here, so the address the visitor used is fine by definition.
    trustedOrigins: (request) => {
      const origin = request?.headers.get("origin");
      return origin ? [origin] : [];
    },
    advanced: {
      useSecureCookies: publicUrl?.startsWith("https://") ?? false,
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    rateLimit: { enabled: true, window: 60, max: 200 },
    user: {
      additionalFields: {
        role: { type: "string", defaultValue: "member", input: false },
        status: { type: "string", defaultValue: "active", input: false },
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: MIN_PASSWORD,
      revokeSessionsOnPasswordReset: true,
      // Built from the token, not from Better Auth's own URL, so the link
      // opens the app's form.
      async sendResetPassword({ user, token }) {
        await sendEmail({
          to: user.email,
          subject: "Reset your LibreNotebook password",
          text:
            `Choose a new password here:\n\n` +
            `${publicOrigin()}/reset-password?token=${encodeURIComponent(token)}\n\n` +
            `If you didn't ask for this, you can ignore it.`,
        });
      },
    },
    databaseHooks: {
      session: {
        create: {
          async before(session) {
            const row = db
              .query<{ status: string }, [string]>(
                `SELECT status FROM "user" WHERE id = ?`,
              )
              .get(session.userId);
            if (row?.status === "active") return;
            throw new APIError("FORBIDDEN", {
              code: "WAITING_FOR_APPROVAL",
              message:
                "An admin hasn't accepted your request yet. Try again later.",
            });
          },
        },
      },
    },
  });
}

type Auth = ReturnType<typeof buildAuth>;

let opened: { dir: string; db: Database; auth: Auth } | null = null;
let opening: Promise<{ db: Database; auth: Auth }> | null = null;

async function open(): Promise<{ db: Database; auth: Auth }> {
  const dir = baseDataDir();
  if (opened?.dir === dir) return opened;
  opening ??= (async () => {
    mkdirSync(dir, { recursive: true });
    const path = join(dir, "auth.sqlite");
    const db = new Database(path, { create: true });
    chmodSync(path, 0o600);
    db.run("PRAGMA journal_mode = WAL");
    db.run("PRAGMA foreign_keys = ON");
    const auth = buildAuth(db);
    const { runMigrations } = await getMigrations(auth.options);
    await runMigrations();
    db.run(`CREATE TABLE IF NOT EXISTS invite (
      id TEXT PRIMARY KEY,
      tokenHash TEXT NOT NULL UNIQUE,
      note TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      expiresAt TEXT NOT NULL
    )`);
    await importLegacyAccounts(db, dir);
    opened = { dir, db, auth };
    return opened;
  })().finally(() => {
    opening = null;
  });
  return await opening;
}

/** Rebuild after a settings change (public URL → cookie security). */
export function reloadAuth(): void {
  if (opened) opened = { ...opened, auth: buildAuth(opened.db) };
}

/** Versions up to 0.2 kept accounts in auth-db.json. Bring them over once;
 *  the oldest account becomes the admin. */
async function importLegacyAccounts(db: Database, dir: string): Promise<void> {
  const path = join(dir, "auth-db.json");
  if (!existsSync(path)) return;
  const old = JSON.parse(readFileSync(path, "utf8")) as Record<
    string,
    Array<Record<string, unknown>> | undefined
  >;
  const columns = (table: string) =>
    new Set(
      db
        .query<{ name: string }, []>(`PRAGMA table_info("${table}")`)
        .all()
        .map((c) => c.name),
    );
  db.transaction(() => {
    for (const table of ["user", "account"]) {
      const known = columns(table);
      for (const saved of old[table] ?? []) {
        const row: Record<string, unknown> =
          table === "user"
            ? { ...saved, role: "member", status: "active" }
            : saved;
        const keys = Object.keys(row).filter((k) => known.has(k));
        const values = keys.map((k) => {
          const v = row[k];
          return typeof v === "boolean" ? Number(v) : (v as string | null);
        });
        db.query(
          `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(", ")})
           VALUES (${keys.map(() => "?").join(", ")})`,
        ).run(...values);
      }
    }
    db.run(`UPDATE "user" SET role = 'admin' WHERE id =
      (SELECT id FROM "user" ORDER BY createdAt LIMIT 1)`);
  })();
  await rename(path, `${path}.imported`);
  log.info("imported accounts from auth-db.json", {
    users: old.user?.length ?? 0,
  });
}

// ---------------------------------------------------------------- sessions

export async function authHandler(req: Request): Promise<Response> {
  return (await open()).auth.handler(req);
}

export async function getSessionPerson(req: Request): Promise<Person | null> {
  if (!req.headers.has("cookie")) return null;
  const { auth } = await open();
  const session = await auth.api
    .getSession({ headers: req.headers })
    .catch(() => null);
  if (!session) return null;
  const person = await getPerson(session.user.id);
  return person?.status === "active" ? person : null;
}

/** Sign in and return the cookies to set. */
export async function signIn(
  req: Request,
  email: string,
  password: string,
): Promise<Headers> {
  const { auth } = await open();
  const { headers } = await auth.api.signInEmail({
    body: { email, password },
    headers: req.headers,
    returnHeaders: true,
  });
  const out = new Headers();
  for (const cookie of headers.getSetCookie()) {
    out.append("set-cookie", cookie);
  }
  return out;
}

// ---------------------------------------------------------------- people

const PERSON = `SELECT id, name, email, role, status, createdAt FROM "user"`;

export async function getPerson(id: string): Promise<Person | null> {
  const { db } = await open();
  return db.query<Person, [string]>(`${PERSON} WHERE id = ?`).get(id);
}

export async function listPeople(): Promise<Person[]> {
  const { db } = await open();
  return db.query<Person, []>(`${PERSON} ORDER BY createdAt`).all();
}

export async function hasAccounts(): Promise<boolean> {
  const { db } = await open();
  return db.query(`SELECT 1 FROM "user" LIMIT 1`).get() !== null;
}

export async function pendingCount(): Promise<number> {
  const { db } = await open();
  return (
    db
      .query<{ n: number }, []>(
        `SELECT count(*) AS n FROM "user" WHERE status = 'pending'`,
      )
      .get()?.n ?? 0
  );
}

export interface NewAccount {
  name: string;
  email: string;
  password: string;
  invite?: string;
}

/**
 * Create an account and decide whether it can be used right away.
 * One at a time: two people racing for the first account, or for the same
 * invite, must not both win.
 */
export function createAccount(input: NewAccount): Promise<Person> {
  return serialised("create-account", async () => {
    const name = input.name.trim();
    const email = input.email.trim().toLowerCase();
    if (!name) throw new HttpError(400, "Enter your name.");
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) {
      throw new HttpError(400, "Enter a valid email address.");
    }
    if (input.password.length < MIN_PASSWORD) {
      throw new HttpError(
        400,
        `Use a password with at least ${MIN_PASSWORD} characters.`,
      );
    }
    if (input.password.length > 128) {
      throw new HttpError(400, "Use a password with at most 128 characters.");
    }

    const { db, auth } = await open();
    const first = !(await hasAccounts());
    const invite = input.invite ? await findInvite(input.invite) : null;
    if (input.invite && !invite && !first) {
      throw new HttpError(
        403,
        "This invite link has been used or has expired. Ask for a new one.",
      );
    }
    const { signup } = serverConfig();
    if (!first && !invite && signup === "invite") {
      throw new HttpError(403, "You need an invite link to join this server.");
    }

    const ctx = await auth.$context;
    if (await ctx.internalAdapter.findUserByEmail(email)) {
      throw new HttpError(409, "There's already an account with that email.");
    }
    const hash = await ctx.password.hash(input.password);
    const status: AccountStatus =
      first || invite || signup === "open" ? "active" : "pending";
    const user = await ctx.internalAdapter.createUser(
      {
        name,
        email,
        emailVerified: false,
        role: first ? "admin" : "member",
        status,
      },
      { method: "email-password" },
    );
    await ctx.internalAdapter.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: hash,
    });
    if (invite) db.query(`DELETE FROM invite WHERE id = ?`).run(invite.id);
    // Whatever was on this machine before accounts belongs to the person
    // who set it up.
    if (first) saveStoredConfig({ ownerId: user.id });

    log.info("account created", { userId: user.id, status, first });
    if (status === "pending") void notifyAdmins(name, email);
    return (await getPerson(user.id))!;
  });
}

async function notifyAdmins(name: string, email: string): Promise<void> {
  for (const p of await listPeople()) {
    if (p.role !== "admin") continue;
    await sendEmail({
      to: p.email,
      subject: "Someone wants to join your LibreNotebook",
      text:
        `${name} (${email}) asked for an account.\n\n` +
        `Accept or decline: ${publicOrigin()}/settings#people\n`,
    });
  }
}

export async function approvePerson(id: string): Promise<Person> {
  const { db } = await open();
  const person = await requirePerson(id);
  if (person.status === "active") return person;
  db.query(`UPDATE "user" SET status = 'active' WHERE id = ?`).run(id);
  void sendEmail({
    to: person.email,
    subject: "You can use LibreNotebook now",
    text: `Your request was accepted. Sign in here:\n\n${publicOrigin()}/signin\n`,
  });
  return { ...person, status: "active" };
}

export async function setRole(id: string, role: Role): Promise<Person> {
  const { db } = await open();
  const person = await requirePerson(id);
  if (person.status !== "active") {
    throw new HttpError(409, "Accept this person first.");
  }
  if (role !== "admin") await assertNotLastAdmin(person);
  db.query(`UPDATE "user" SET role = ? WHERE id = ?`).run(role, id);
  return { ...person, role };
}

/** Remove an account and everything that person saved. Also how a request
 *  is declined. */
export async function removePerson(id: string): Promise<void> {
  const { auth } = await open();
  const person = await requirePerson(id);
  if (id === serverConfig().ownerId) {
    throw new HttpError(
      409,
      "This account owns the notebooks that were here first, so it can't be removed.",
    );
  }
  await assertNotLastAdmin(person);
  const { internalAdapter } = await auth.$context;
  await internalAdapter.deleteUserSessions(id);
  await internalAdapter.deleteAccounts(id);
  await internalAdapter.deleteUser(id);
  await rm(userDataDir(id), { recursive: true, force: true });
  log.info("account removed", { userId: id });
}

/** Give someone a new random password, for when they've forgotten theirs
 *  and there is no email to reset it with. Signs them out everywhere. */
export async function resetPassword(id: string): Promise<string> {
  const { auth } = await open();
  await requirePerson(id);
  const password = randomBytes(9).toString("base64url");
  const ctx = await auth.$context;
  await ctx.internalAdapter.updatePassword(
    id,
    await ctx.password.hash(password),
  );
  await ctx.internalAdapter.deleteUserSessions(id);
  return password;
}

async function requirePerson(id: string): Promise<Person> {
  const person = await getPerson(id);
  if (!person) throw new HttpError(404, "That account no longer exists.");
  return person;
}

async function assertNotLastAdmin(person: Person): Promise<void> {
  if (person.role !== "admin") return;
  const admins = (await listPeople()).filter((p) => p.role === "admin");
  if (admins.length < 2) {
    throw new HttpError(409, "There has to be at least one admin.");
  }
}

// ---------------------------------------------------------------- invites

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Returns the link's token. Only a hash is stored, so it's shown once. */
export async function createInvite(
  note: string,
): Promise<{ invite: Invite; token: string }> {
  const { db } = await open();
  const token = randomBytes(24).toString("base64url");
  const now = Date.now();
  const invite: Invite = {
    id: crypto.randomUUID(),
    note: note.trim().slice(0, 120),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + INVITE_DAYS * 86_400_000).toISOString(),
  };
  db.query(
    `INSERT INTO invite (id, tokenHash, note, createdAt, expiresAt)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(
    invite.id,
    sha256(token),
    invite.note,
    invite.createdAt,
    invite.expiresAt,
  );
  return { invite, token };
}

const INVITE = `SELECT id, note, createdAt, expiresAt FROM invite`;

export async function findInvite(token: string): Promise<Invite | null> {
  const { db } = await open();
  return db
    .query<Invite, [string, string]>(
      `${INVITE} WHERE tokenHash = ? AND expiresAt > ?`,
    )
    .get(sha256(token), new Date().toISOString());
}

export async function listInvites(): Promise<Invite[]> {
  const { db } = await open();
  return db
    .query<Invite, [string]>(`${INVITE} WHERE expiresAt > ? ORDER BY createdAt`)
    .all(new Date().toISOString());
}

export async function revokeInvite(id: string): Promise<void> {
  const { db } = await open();
  db.query(`DELETE FROM invite WHERE id = ?`).run(id);
}

/** Better Auth reports problems as APIError; everything else is a bug. */
export function authErrorResponse(err: unknown): Response | null {
  if (!(err instanceof APIError)) return null;
  return new Response(errorMessage(err), { status: err.statusCode });
}
