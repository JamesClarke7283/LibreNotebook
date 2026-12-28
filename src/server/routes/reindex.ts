// Re-embed every source from its saved text. Needed after the embedding
// model changes: vectors from two models can't be compared.
//
//   POST → 202 { reindexing }                       sources queued
//   GET  → { active, current, total, pendingCount } progress for this user

import { runIngest } from "../../lib/ingest.ts";
import { errorMessage, getLogger } from "../../lib/logger.ts";
import { dataDir } from "../../lib/paths.ts";
import { forEachUser } from "../../lib/recovery.ts";
import { multiUserEnabled } from "../../lib/server-config.ts";
import {
  getOwnSettings,
  getSettings,
  listNotebooks,
  listSources,
  updateSource,
} from "../../lib/storage.ts";
import type { NotebookSource } from "../../lib/types.ts";
import { dropAllStores } from "../../lib/vectorstore.ts";
import { HttpError } from "../http.ts";
import { canEditShared } from "./settings.ts";

const log = getLogger("reindex");

/** Latest run per data directory. An older run stops when it sees a newer
 *  one, so changing the model twice doesn't mix vectors. */
const runs = new Map<string, symbol>();

async function allSources(): Promise<NotebookSource[]> {
  const perNotebook = await Promise.all(
    (await listNotebooks()).map((nb) => listSources(nb.id)),
  );
  // Sources without text failed before they could be read; there is
  // nothing to index.
  return perNotebook.flat().filter((s) => s.content);
}

async function reindexCurrentUser(): Promise<number> {
  const key = dataDir();
  const run = Symbol(key);
  runs.set(key, run);
  const sources = await allSources();
  await dropAllStores();
  for (const s of sources) {
    await updateSource(s.notebookId, s.id, {
      status: "pending",
      progress: { current: 0, total: 0 },
      error: undefined,
    });
  }
  // One at a time, so a local embedding server isn't swamped.
  void (async () => {
    for (const s of sources) {
      if (runs.get(key) !== run) return;
      await runIngest(s);
    }
    if (runs.get(key) === run) runs.delete(key);
  })().catch((err) => log.warn("stopped", { error: errorMessage(err) }));
  return sources.length;
}

export async function post(): Promise<Response> {
  if (!(await getSettings())) throw new HttpError(412, "Set up a model first");
  let reindexing = await reindexCurrentUser();
  if (multiUserEnabled() && canEditShared()) {
    // Everyone who uses the shared model is affected, not just the admin.
    const mine = dataDir();
    await forEachUser(async () => {
      if (dataDir() === mine || (await getOwnSettings())) return;
      reindexing += await reindexCurrentUser();
    });
  }
  return Response.json({ reindexing }, { status: 202 });
}

export async function get(): Promise<Response> {
  const pending = (await allSources()).filter((s) => s.status === "pending");
  const active = runs.has(dataDir());
  return Response.json({
    active,
    current: pending.reduce((n, s) => n + (s.progress?.current ?? 0), 0),
    total: pending.reduce((n, s) => n + (s.progress?.total ?? 0), 0),
    pendingCount: active ? pending.length : 0,
  });
}
