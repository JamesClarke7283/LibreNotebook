// Boot-time recovery for work orphaned by the previous server lifetime.
//
//   - A source stuck on "pending" is indexed again from its saved text, or
//     marked failed if the text never got extracted.
//   - An overview stuck on "generating" is written again.
//   - A Studio item stuck on "generating" keeps what it has, or is marked
//     failed; "Try again" makes it from scratch.
//
// With accounts on this runs once per person, in their own context.

import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { runIngest } from "./ingest.ts";
import { errorMessage, getLogger } from "./logger.ts";
import { baseDataDir } from "./paths.ts";
import { withUser } from "./request-context.ts";
import { multiUserEnabled, serverConfig } from "./server-config.ts";
import {
  interrupted,
  listNotebooks,
  listSources,
  listStudioItems,
  updateNotebook,
  updateSource,
  updateStudioItem,
} from "./storage.ts";
import { startSummary } from "./summary.ts";

const log = getLogger("recovery");

/** Run `fn` once per person who has data on this server. */
export async function forEachUser(fn: () => Promise<void>): Promise<void> {
  if (!multiUserEnabled()) return await fn();
  const ids: string[] = await readdir(join(baseDataDir(), "users")).catch(
    () => [],
  );
  const { ownerId } = serverConfig();
  if (ownerId) ids.push(ownerId);
  for (const id of new Set(ids)) {
    if (id !== "anon") await withUser(id, fn);
  }
}

export async function recoverStuckJobs(): Promise<void> {
  try {
    await forEachUser(recoverCurrentUser);
  } catch (err) {
    log.warn("recovery failed", { error: errorMessage(err) });
  }
}

async function recoverCurrentUser(): Promise<void> {
  for (const nb of await listNotebooks()) {
    for (const source of await listSources(nb.id)) {
      if (source.status !== "pending") continue;
      if (source.content) {
        log.info("indexing an interrupted source again", {
          sourceId: source.id,
        });
        await runIngest(source);
      } else {
        await updateSource(nb.id, source.id, {
          status: "failed",
          error: "The server restarted before this finished. Add it again.",
        });
      }
    }

    if (nb.summaryStatus === "generating") {
      await updateNotebook(nb.id, { summaryStatus: "idle" });
      await startSummary(nb.id);
    }

    for (const item of await listStudioItems(nb.id)) {
      if (item.status !== "generating") continue;
      await updateStudioItem(
        nb.id,
        item.id,
        interrupted(item, "The server restarted before this finished."),
      );
    }
  }
}
