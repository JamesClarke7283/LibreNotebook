// Every request comes through here: trust checks, who's asking, routing.

import { errorMessage, getLogger } from "../lib/logger.ts";
import { withUser } from "../lib/request-context.ts";
import { multiUserEnabled } from "../lib/server-config.ts";
import {
  authErrorResponse,
  authHandler,
  CLIENT_IP_HEADER,
  getSessionPerson,
} from "./accounts.ts";
import { serveAsset } from "./assets.ts";
import { type Ctx, type Handler, HttpError } from "./http.ts";
import { assertTrusted, visitorIp } from "./origin.ts";
import * as bootstrap from "./routes/bootstrap.ts";
import * as chat from "./routes/chat.ts";
import * as notebooks from "./routes/notebooks.ts";
import * as people from "./routes/people.ts";
import * as reindex from "./routes/reindex.ts";
import * as server from "./routes/server.ts";
import * as settings from "./routes/settings.ts";
import * as sources from "./routes/sources.ts";
import * as speech from "./routes/speech.ts";
import * as studio from "./routes/studio.ts";

const log = getLogger("http");

interface Route {
  method: string;
  parts: string[];
  handler: Handler;
  anonymous: boolean;
}

function route(spec: string, handler: Handler, anonymous = false): Route {
  const [method, path] = spec.split(" ");
  return { method, parts: path.split("/"), handler, anonymous };
}

const NB = "/api/notebooks/:id";

const routes: Route[] = [
  // Usable without signing in.
  route("GET /api/bootstrap", bootstrap.get, true),
  route(
    "GET /api/health",
    () => Response.json({ ok: true, app: "librenotebook" }),
    true,
  ),
  route("POST /api/account/sign-up", people.signUp, true),
  route("GET /api/invites/:token", people.checkInvite, true),

  route("GET /api/settings", settings.getSettingsView),
  route("POST /api/settings", settings.postSettings),
  route("DELETE /api/settings", settings.deleteSettings),
  route("POST /api/test-connection", settings.testConnection),
  route("POST /api/probe-model", settings.probeModel),
  route("GET /api/speech", speech.get),
  route("POST /api/speech", speech.post),
  route("DELETE /api/speech", speech.remove),
  route("POST /api/speech/test", speech.test),
  route("POST /api/speech/sample", speech.sample),
  route("GET /api/embeddings/reindex", reindex.get),
  route("POST /api/embeddings/reindex", reindex.post),

  route("GET /api/server", server.get),
  route("POST /api/server", server.post),
  route("GET /api/people", people.list),
  route("POST /api/people/:uid/approve", people.approve),
  route("PATCH /api/people/:uid", people.setRole),
  route("DELETE /api/people/:uid", people.remove),
  route("POST /api/people/:uid/password", people.resetPassword),
  route("POST /api/invites", people.createInvite),
  route("DELETE /api/invites/:iid", people.revokeInvite),

  route("GET /api/notebooks", notebooks.list),
  route("POST /api/notebooks", notebooks.create),
  route(`GET ${NB}`, notebooks.get),
  route(`PATCH ${NB}`, notebooks.rename),
  route(`DELETE ${NB}`, notebooks.remove),
  route(`GET ${NB}/bundle`, notebooks.bundle),
  route(`GET ${NB}/summary`, notebooks.getSummary),
  route(`POST ${NB}/summary`, notebooks.postSummary),
  route(`PUT ${NB}/note`, notebooks.putNote),
  route(`POST ${NB}/chat`, chat.post),
  route(`GET ${NB}/sources`, sources.list),
  route(`POST ${NB}/sources`, sources.add),
  route(`GET ${NB}/sources/:sid`, sources.get),
  route(`DELETE ${NB}/sources/:sid`, sources.remove),
  route(`POST ${NB}/sources/:sid/retry`, sources.retry),
  route(`GET ${NB}/sources/:sid/images/:name`, sources.image),
  route(`GET ${NB}/studio`, studio.list),
  route(`POST ${NB}/studio`, studio.create),
  route(`POST ${NB}/studio/infographic/start`, studio.start),
  route(`POST ${NB}/studio/infographic/refine`, studio.refine),
  route(`POST ${NB}/studio/infographic/finalise`, studio.finalise),
  route(`GET ${NB}/studio/:sid`, studio.get),
  route(`DELETE ${NB}/studio/:sid`, studio.remove),
  route(`POST ${NB}/studio/:sid/record`, studio.record),
  route(`GET ${NB}/studio/:sid/audio`, studio.wholeAudio),
  route(`GET ${NB}/studio/:sid/audio/:n`, studio.audio),
  route(`POST ${NB}/studio/:sid/video`, studio.video),
];

function match(
  method: string,
  pathname: string,
): { route: Route; params: Record<string, string> } | "method" | null {
  const parts = pathname.split("/");
  let pathExists = false;
  for (const r of routes) {
    if (r.parts.length !== parts.length) continue;
    const params: Record<string, string> = {};
    const hit = r.parts.every((want, i) => {
      if (!want.startsWith(":")) return want === parts[i];
      params[want.slice(1)] = parts[i];
      // Ids become file names. Anything that isn't one of ours, such as an
      // encoded "../", never reaches storage. Only image names have a dot.
      return want === ":name"
        ? /^[\w-]+\.\w+$/.test(parts[i])
        : /^[\w-]+$/.test(parts[i]);
    });
    if (!hit) continue;
    if (r.method === method) return { route: r, params };
    pathExists = true;
  }
  return pathExists ? "method" : null;
}

async function handleApi(ctx: Ctx): Promise<Response> {
  const { req, url } = ctx;
  if (url.pathname.startsWith("/api/auth/")) {
    if (!multiUserEnabled()) throw new HttpError(404, "Accounts are off.");
    const headers = new Headers(req.headers);
    headers.set(CLIENT_IP_HEADER, visitorIp(req, ctx.clientIp));
    return await authHandler(new Request(req, { headers }));
  }

  const found = match(req.method, url.pathname);
  if (found === "method") throw new HttpError(405, "Method not allowed");
  if (!found) throw new HttpError(404, "Not found");
  ctx.params = found.params;

  if (!multiUserEnabled()) return await found.route.handler(ctx);
  const person = await getSessionPerson(req);
  if (!person && !found.route.anonymous) {
    throw new HttpError(401, "Sign in required");
  }
  return await withUser(
    person?.id ?? null,
    () => found.route.handler(ctx),
    person?.role ?? null,
  );
}

function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) {
    return new Response(err.message, { status: err.status });
  }
  const auth = authErrorResponse(err);
  if (auth) return auth;
  log.error("request failed", {
    error: errorMessage(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  return new Response("Something went wrong on the server.", { status: 500 });
}

export async function handleRequest(
  req: Request,
  clientIp: string,
): Promise<Response> {
  const t0 = performance.now();
  const url = new URL(req.url);
  const isApi = url.pathname.startsWith("/api/");
  let res: Response;
  try {
    assertTrusted(req, url);
    if (isApi) res = await handleApi({ req, url, params: {}, clientIp });
    else if (req.method === "GET" || req.method === "HEAD") {
      res = await serveAsset(req, url);
    } else throw new HttpError(405, "Method not allowed");
  } catch (err) {
    res = errorResponse(err);
  }
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "same-origin");
  if (isApi) {
    if (!res.headers.has("Cache-Control")) {
      res.headers.set("Cache-Control", "no-store");
    }
    const ms = (performance.now() - t0).toFixed(0);
    const line = `${req.method} ${url.pathname} ${res.status} ${ms}ms`;
    // The app polls; those lines would drown everything else.
    if (req.method === "GET" && res.ok) log.debug(line);
    else log.info(line);
  }
  return res;
}
