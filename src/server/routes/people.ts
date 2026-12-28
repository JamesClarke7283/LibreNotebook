// Joining, and the admin's side of it.

import { getUserId, getUserRole } from "../../lib/request-context.ts";
import { multiUserEnabled } from "../../lib/server-config.ts";
import * as accounts from "../accounts.ts";
import { type Ctx, HttpError, noContent, readJson, str } from "../http.ts";
import { linkOrigin, visitorIp } from "../origin.ts";

// ---------------------------------------------------------------- joining

const attempts = new Map<string, number[]>();
const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = 20;

/** Hashing passwords is slow on purpose, and requests land in the admin's
 *  list, so don't let one address send an endless stream. */
function limit(ip: string): void {
  const now = Date.now();
  const recent = (attempts.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    throw new HttpError(429, "Too many attempts. Try again in an hour.");
  }
  attempts.set(ip, [...recent, now]);
  if (attempts.size > 5_000) attempts.clear();
}

/** { name, email, password, invite? } → { status: "active" | "pending" } */
export async function signUp({ req, clientIp }: Ctx): Promise<Response> {
  if (!multiUserEnabled()) throw new HttpError(404, "Accounts are off.");
  limit(visitorIp(req, clientIp));
  const body = await readJson(req);
  const email = str(body.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  const person = await accounts.createAccount({
    name: str(body.name).slice(0, 100),
    email,
    password,
    invite: str(body.invite) || undefined,
  });
  return Response.json(
    { status: person.status },
    {
      status: 201,
      headers:
        person.status === "active"
          ? await accounts.signIn(req, email, password)
          : undefined,
    },
  );
}

export async function checkInvite({ params }: Ctx): Promise<Response> {
  if (!multiUserEnabled()) throw new HttpError(404, "Accounts are off.");
  return Response.json({
    valid: (await accounts.findInvite(params.token)) !== null,
  });
}

// ---------------------------------------------------------------- admin

function requireAdmin(): void {
  if (!multiUserEnabled()) throw new HttpError(404, "Accounts are off.");
  if (getUserRole() !== "admin") {
    throw new HttpError(403, "Only an admin can do this.");
  }
}

function notYourself(id: string, message: string): void {
  if (id === getUserId()) throw new HttpError(409, message);
}

export async function list(): Promise<Response> {
  requireAdmin();
  return Response.json({
    people: await accounts.listPeople(),
    invites: await accounts.listInvites(),
  });
}

export async function approve({ params }: Ctx): Promise<Response> {
  requireAdmin();
  return Response.json(await accounts.approvePerson(params.uid));
}

export async function setRole({ req, params }: Ctx): Promise<Response> {
  requireAdmin();
  notYourself(params.uid, "Ask another admin to change your role.");
  const { role } = await readJson(req);
  if (role !== "admin" && role !== "member") {
    throw new HttpError(400, "Unknown role");
  }
  return Response.json(await accounts.setRole(params.uid, role));
}

export async function remove({ params }: Ctx): Promise<Response> {
  requireAdmin();
  notYourself(params.uid, "You can't remove your own account.");
  await accounts.removePerson(params.uid);
  return noContent();
}

export async function resetPassword({ params }: Ctx): Promise<Response> {
  requireAdmin();
  notYourself(params.uid, "Change your own password under Account.");
  return Response.json({ password: await accounts.resetPassword(params.uid) });
}

export async function createInvite({ req }: Ctx): Promise<Response> {
  requireAdmin();
  const { note } = await readJson(req);
  const { invite, token } = await accounts.createInvite(str(note));
  return Response.json(
    { invite, link: `${linkOrigin(req)}/signup?invite=${token}` },
    { status: 201 },
  );
}

export async function revokeInvite({ params }: Ctx): Promise<Response> {
  requireAdmin();
  await accounts.revokeInvite(params.iid);
  return noContent();
}
