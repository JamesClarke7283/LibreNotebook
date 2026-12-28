// Small helpers shared by the route handlers.

export interface Ctx {
  req: Request;
  url: URL;
  params: Record<string, string>;
  /** Address of the connected client. */
  clientIp: string;
}

export type Handler = (ctx: Ctx) => Response | Promise<Response>;

/** Thrown by handlers; the app turns it into a plain-text response. The
 *  UI shows the message as it is, so write it for the reader. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "Expected a JSON object");
  }
  return body as Record<string, unknown>;
}

export function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export const noContent = () => new Response(null, { status: 204 });
