// AsyncLocalStorage-backed request context.
//
// When accounts are on, the server resolves the signed-in user and runs
// the rest of the request inside `withUser()`. Storage helpers
// (paths.ts → dataDir()) read the id from here, so file paths are scoped
// to the right person without threading an id through every call. Work
// started during a request (ingest, summaries) inherits the context.

import { AsyncLocalStorage } from "node:async_hooks";

export type Role = "admin" | "member";

interface RequestContext {
  userId: string | null;
  role: Role | null;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function getUserId(): string | null {
  return storage.getStore()?.userId ?? null;
}

export function getUserRole(): Role | null {
  return storage.getStore()?.role ?? null;
}

export function withUser<T>(
  userId: string | null,
  fn: () => T,
  role: Role | null = null,
): T {
  return storage.run({ userId, role }, fn);
}
