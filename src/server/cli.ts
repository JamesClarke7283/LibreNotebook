// Starting LibreNotebook: from source, or as the installed `librenotebook`.

import { parseArgs } from "node:util";
import { errorMessage, getLogger } from "../lib/logger.ts";
import { migrateLegacyDataDir } from "../lib/paths.ts";
import { recoverStuckJobs } from "../lib/recovery.ts";
import { serverConfig } from "../lib/server-config.ts";
import { getVersion } from "../lib/version.ts";
import { startListener, stopListener } from "./listener.ts";
import { openWindow } from "./window.ts";

const log = getLogger("main");

const HELP = `LibreNotebook ${getVersion()}

  librenotebook [window]   open the desktop window
  librenotebook server     run without a window, for other devices too
                           (SERVER_MODE=0 keeps it on this computer)

  --port N      listen on this port instead of the one in Settings
  --version
  --help
`;

/** configured: no window, and whatever Settings and the environment say. */
export type Mode = "window" | "server" | "configured";

export async function run(args: string[], defaultMode: Mode): Promise<void> {
  let mode: string = defaultMode;
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        port: { type: "string" },
        version: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
    if (values.help) return void console.log(HELP);
    if (values.version) return void console.log(getVersion());
    if (values.port) process.env.PORT = values.port;
    mode = positionals[0] ?? defaultMode;
    // For the Docker image; not worth a line in the help.
    if (mode === "healthcheck") process.exit((await alreadyRunning()) ? 0 : 1);
    if (!["window", "server", "configured"].includes(mode)) {
      throw new Error(`Unknown command "${mode}"`);
    }
  } catch (err) {
    console.error(`${errorMessage(err)}\n\n${HELP}`);
    process.exit(64);
  }

  if (mode === "window") process.env.LIBRENOTEBOOK_WINDOW = "1";
  if (mode === "server") process.env.SERVER_MODE ??= "1";

  process.on("unhandledRejection", (err) =>
    log.error("unhandled rejection", { error: errorMessage(err) }),
  );
  await migrateLegacyDataDir().catch((err) =>
    log.warn("moving ./.data failed", { error: errorMessage(err) }),
  );

  if (mode === "window" && (await alreadyRunning())) {
    log.info("LibreNotebook is running already; opening a window on it");
    await openWindow(`http://localhost:${serverConfig().port}`);
    return;
  }

  let port: number;
  try {
    port = listen(mode === "window");
  } catch (err) {
    log.error(`couldn't start: ${errorMessage(err)}`);
    process.exit(1);
  }
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, async () => {
      await stopListener();
      process.exit(0);
    });
  }
  void recoverStuckJobs();

  if (mode !== "window") return;
  const url = `http://localhost:${port}`;
  if (await openWindow(url)) {
    await stopListener();
    process.exit(0);
  }
  log.warn(`this build has no window; open ${url} in your browser`);
}

/** A second start, or a server that's always on: both use the same data,
 *  so there must only be one. */
async function alreadyRunning(): Promise<boolean> {
  try {
    const url = `http://127.0.0.1:${serverConfig().port}/api/health`;
    const res = await fetch(url, { signal: AbortSignal.timeout(1000) });
    const body = (await res.json()) as { app?: string };
    return body.app === "librenotebook";
  } catch {
    return false;
  }
}

function listen(anyPort: boolean): number {
  try {
    return startListener();
  } catch (err) {
    // Another program has the port. A window can use any; other devices
    // have to know where to look.
    if (!anyPort || serverConfig().serverMode || process.env.PORT) throw err;
    log.warn(`port ${serverConfig().port} is taken; using another`);
    return startListener(0);
  }
}
