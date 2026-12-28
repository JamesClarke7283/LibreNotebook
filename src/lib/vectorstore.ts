// Per-notebook vector store: LangChain's MemoryVectorStore, persisted as
// one JSON file per notebook. Notebooks hold thousands of chunks at most,
// so a linear scan is fast enough and there is no native module to ship.
//
// The shape of this module is deliberately tiny so swapping in
// @lancedb/lancedb later is a single-file change: callers only see
// `getStore`, `addDocumentsBulk`, `similaritySearch`, and `dropStore`.

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
// In LangChain.js v1.x, MemoryVectorStore lives in @langchain/classic.
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";
import type { Document } from "@langchain/core/documents";
import type { Embeddings } from "@langchain/core/embeddings";
import { dataDir } from "./paths.ts";
import { serialised } from "./storage.ts";

function storePath(notebookId: string): string {
  return join(dataDir(), "vectors", `${notebookId}.json`);
}

interface SerialisedVector {
  content: string;
  embedding: number[];
  metadata: Record<string, unknown>;
}

async function loadSerialised(notebookId: string): Promise<SerialisedVector[]> {
  const path = storePath(notebookId);
  try {
    const txt = await readFile(path, "utf8");
    return JSON.parse(txt) as SerialisedVector[];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

async function persist(
  notebookId: string,
  vectors: SerialisedVector[],
): Promise<void> {
  const path = storePath(notebookId);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.tmp`, JSON.stringify(vectors), "utf8");
  await rename(`${path}.tmp`, path);
}

/** Build (and pre-load) a vector store for the given notebook. */
export async function getStore(
  notebookId: string,
  embeddings: Embeddings,
): Promise<MemoryVectorStore> {
  const store = new MemoryVectorStore(embeddings);
  const saved = await loadSerialised(notebookId);
  store.memoryVectors = saved.map((v) => ({
    content: v.content,
    embedding: v.embedding,
    metadata: v.metadata,
  }));
  return store;
}

/**
 * Embed one source's `docs` in batches and add them to the notebook's
 * store. Batches run with bounded concurrency (3 in flight) so the
 * embedding API is pipelined instead of waiting on every round-trip.
 *
 * Embedding happens in a scratch store; the notebook's file is only read
 * and rewritten at the end, under its lock. Two sources ingesting at once
 * therefore both land. `stillWanted` is checked at that point so a source
 * deleted halfway through doesn't leave its chunks behind.
 */
export async function addDocumentsBulk(
  notebookId: string,
  sourceId: string,
  embeddings: Embeddings,
  docs: Document[],
  opts: {
    batchSize: number;
    concurrency?: number;
    onBatch?: (batch: number, totalBatches: number, ms: number) => void;
    onProgress?: (done: number, total: number) => Promise<void> | void;
    stillWanted?: () => Promise<boolean>;
  },
): Promise<number> {
  const scratch = new MemoryVectorStore(embeddings);
  const { batchSize } = opts;
  const totalBatches = Math.ceil(docs.length / batchSize);
  let done = 0;
  let nextBatch = 0;

  async function worker(): Promise<void> {
    while (nextBatch < totalBatches) {
      const batchIdx = nextBatch++;
      const batch = docs.slice(
        batchIdx * batchSize,
        (batchIdx + 1) * batchSize,
      );
      const t0 = Date.now();
      await scratch.addDocuments(batch);
      done += batch.length;
      opts.onBatch?.(batchIdx + 1, totalBatches, Date.now() - t0);
      await opts.onProgress?.(done, docs.length);
    }
  }
  const workers = Math.max(1, Math.min(opts.concurrency ?? 3, totalBatches));
  await Promise.all(Array.from({ length: workers }, () => worker()));

  return await serialised(storePath(notebookId), async () => {
    if (opts.stillWanted && !(await opts.stillWanted())) return 0;
    const kept = withoutSource(await loadSerialised(notebookId), sourceId);
    for (const v of scratch.memoryVectors) {
      kept.push({
        content: v.content,
        embedding: v.embedding,
        metadata: v.metadata,
      });
    }
    await persist(notebookId, kept);
    return docs.length;
  });
}

/** Run a similarity search. */
export async function similaritySearch(
  notebookId: string,
  embeddings: Embeddings,
  query: string,
  k = 4,
): Promise<Document[]> {
  const store = await getStore(notebookId, embeddings);
  if (store.memoryVectors.length === 0) return [];
  return await store.similaritySearch(query, k);
}

/** Delete a notebook's vector store on disk. */
export async function dropStore(notebookId: string): Promise<void> {
  const path = storePath(notebookId);
  await serialised(path, () => rm(path, { force: true }));
}

/** Delete every vector store of the current user. */
export async function dropAllStores(): Promise<void> {
  await rm(join(dataDir(), "vectors"), { recursive: true, force: true });
}

function withoutSource(
  vectors: SerialisedVector[],
  sourceId: string,
): SerialisedVector[] {
  return vectors.filter(
    (v) => (v.metadata as { sourceId?: string })?.sourceId !== sourceId,
  );
}

/** Drop every chunk that was indexed from a particular source. */
export async function removeSource(
  notebookId: string,
  sourceId: string,
): Promise<number> {
  return await serialised(storePath(notebookId), async () => {
    const saved = await loadSerialised(notebookId);
    const kept = withoutSource(saved, sourceId);
    if (kept.length < saved.length) await persist(notebookId, kept);
    return saved.length - kept.length;
  });
}
