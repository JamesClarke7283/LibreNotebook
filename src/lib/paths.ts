// Which directory a request's data lives in.

import { cp, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { baseDataDir } from "./base-dir.ts";
import { getLogger } from "./logger.ts";
import { getUserId } from "./request-context.ts";
import { multiUserEnabled, readStoredConfig } from "./server-config.ts";

export { baseDataDir } from "./base-dir.ts";

const log = getLogger("paths");

let migrated = false;

/** The data directory of one account. */
export function userDataDir(userId: string): string {
  // The first account on a machine takes over the notebooks that were
  // already there, so its data stays in the base directory. That also
  // means turning accounts off again brings the owner's notebooks back.
  if (userId === readStoredConfig().ownerId) return baseDataDir();
  return join(baseDataDir(), "users", userId);
}

/**
 * Per-request data directory.
 *
 * - Accounts off: baseDataDir().
 * - Accounts on, signed in: that person's directory.
 * - Accounts on, nobody signed in: <base>/users/anon, an empty place. The
 *   server refuses such requests before they touch storage.
 */
export function dataDir(): string {
  if (!multiUserEnabled()) return baseDataDir();
  return userDataDir(getUserId() ?? "anon");
}

/**
 * One-shot migration: very old versions kept everything in `./.data/`.
 * If that directory exists and the real data directory has no notebooks
 * or settings yet, move its contents over.
 */
export async function migrateLegacyDataDir(): Promise<void> {
  if (migrated) return;
  migrated = true;
  const target = baseDataDir();
  const legacy = join(process.cwd(), ".data");
  if (!(await isDirectory(legacy))) return;
  if (
    (await exists(join(target, "notebooks"))) ||
    (await exists(join(target, "settings.json")))
  ) {
    log.debug("legacy .data exists but the data dir is in use; leaving it", {
      legacy,
      target,
    });
    return;
  }
  await mkdir(target, { recursive: true });
  for (const name of await readdir(legacy)) {
    const from = join(legacy, name);
    const to = join(target, name);
    if (await exists(to)) continue;
    try {
      await rename(from, to);
    } catch (err) {
      // Different filesystem (Docker bind mounts): copy, then remove.
      if ((err as NodeJS.ErrnoException).code !== "EXDEV") throw err;
      await cp(from, to, { recursive: true });
      await rm(from, { recursive: true });
    }
  }
  log.info("moved ./.data to the data dir", { from: legacy, to: target });
}

async function exists(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null)) !== null;
}

async function isDirectory(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isDirectory() ?? false;
}
