// The listening socket, which Settings can move while the app is running.

import { errorMessage, getLogger } from "../lib/logger.ts";
import { serverConfig } from "../lib/server-config.ts";
import { handleRequest } from "./app.ts";
import { HttpError } from "./http.ts";
import { lanUrls } from "./origin.ts";

const log = getLogger("http");

const MAX_UPLOAD_BYTES = 256 * 1024 * 1024;

let server: Bun.Server<undefined> | null = null;
let bound: { host: string; port: number } | null = null;

function bind(host: string, port: number): Bun.Server<undefined> {
  return Bun.serve({
    hostname: host,
    port,
    maxRequestBodySize: MAX_UPLOAD_BYTES,
    // A slow local model can think for minutes before the first word.
    idleTimeout: 0,
    fetch: (req, srv) =>
      handleRequest(req, srv.requestIP(req)?.address ?? "unknown"),
    error(err) {
      log.error("unhandled", { error: errorMessage(err) });
      return new Response("Something went wrong on the server.", {
        status: 500,
      });
    },
  });
}

/** Returns the port: `override` can be 0 for any free one. */
export function startListener(override?: number): number {
  const config = serverConfig();
  const { host, serverMode, accounts } = config;
  server = bind(host, override ?? config.port);
  const port = server.port ?? config.port;
  bound = { host, port };
  log.info(`listening on http://${host}:${port}`, { serverMode, accounts });
  if (serverMode) {
    for (const url of lanUrls(port)) log.info(`on your network: ${url}`);
  }
  return port;
}

/** Move to the configured address if it changed. Requests in progress,
 *  including the one that asked for this, finish on the old socket. */
export function applyListener(): void {
  const { host, port } = serverConfig();
  if (!server || !bound || (bound.host === host && bound.port === port)) return;
  const previous = bound;
  setTimeout(async () => {
    // Not awaited: it resolves only once every open request is done.
    void server?.stop();
    for (let attempt = 0; attempt < 20; attempt++) {
      try {
        startListener();
        return;
      } catch (err) {
        if (attempt === 19) {
          log.error("couldn't listen on the new address; going back", {
            host,
            port,
            error: errorMessage(err),
          });
        }
        await Bun.sleep(100);
      }
    }
    server = bind(previous.host, previous.port);
    bound = previous;
  }, 150);
}

export async function assertPortFree(port: number): Promise<void> {
  try {
    const probe = Bun.serve({
      hostname: "0.0.0.0",
      port,
      fetch: () => new Response(),
    });
    await probe.stop(true);
  } catch {
    throw new HttpError(409, `Port ${port} is already in use. Choose another.`);
  }
}

export async function stopListener(): Promise<void> {
  await server?.stop(true);
}
