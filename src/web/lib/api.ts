// Talking to the server.

/** A failed request. `message` is what the server said, written for people. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const OFFLINE = "Can't reach LibreNotebook. Check that it's still running.";
const OUTDATED =
  "LibreNotebook was updated, but it's still running the old version. Restart it, then try again.";

let onSignedOut = () => {};
/** Called when a request finds out the session has ended. */
export function handleSignedOut(fn: () => void): void {
  onSignedOut = fn;
}

export async function request(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, OFFLINE);
  }
  if (res.ok) return res;
  const text = await res.text();
  if (res.status === 401 && !path.startsWith("/api/auth/")) onSignedOut();
  throw new ApiError(res.status, readable(text, res.status));
}

/** Better Auth answers errors as JSON, everything else as plain text. */
function readable(text: string, status: number): string {
  try {
    const { message } = JSON.parse(text) as { message?: string };
    if (message) return message;
  } catch {
    // Plain text.
  }
  // Only an address the server doesn't have is answered like this. The page is
  // read from disk, so after an update it can be newer than the server.
  if (
    (status === 404 && text === "Not found") ||
    (status === 405 && text === "Method not allowed")
  ) {
    return OUTDATED;
  }
  if (status === 429) return "Too many attempts. Wait a moment and try again.";
  const isPage = text.trimStart().startsWith("<");
  return (!isPage && text) || `The server answered with an error (${status}).`;
}

export async function getJson<T>(path: string): Promise<T> {
  return (await (await request(path)).json()) as T;
}

export async function send<T = unknown>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await request(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
