// Source ingestion: chunk raw text and add it to the per-notebook vector
// store. Embedding is done in small batches so the caller can report
// progress as it advances.

import { Document } from "@langchain/core/documents";
import { buildSmartSplitter, getEmbeddingContextLength } from "./chunking.ts";
import { buildEmbeddings } from "./embeddings.ts";
import { errorMessage, getLogger } from "./logger.ts";
import { getSettings, getSource, updateSource } from "./storage.ts";
import type { AppSettings, NotebookSource } from "./types.ts";
import { addDocumentsBulk } from "./vectorstore.ts";

const log = getLogger("ingest");

/** Embedding batch size. Bigger = fewer round-trips. 16 lets a typical
 *  ~50-chunk PDF complete in 3 batches; concurrency in addDocumentsBulk
 *  pipelines those round-trips so the wall-clock time is dominated by
 *  the slowest single batch, not their sum. */
const BATCH = 16;

export async function ingestSource(
  settings: AppSettings,
  source: NotebookSource,
  onProgress?: (current: number, total: number) => Promise<void> | void,
): Promise<number> {
  // Build a per-source splitter sized to the embedding model's actual
  // context window. Doing this here (not at module load) means Ollama
  // model swaps in the onboarding UI take effect on the next ingest
  // without a restart.
  const contextTokens = await getEmbeddingContextLength(settings.embedding);
  const splitter = buildSmartSplitter({ contextTokens });
  log.info("ingest start", {
    sourceId: source.id,
    sourceName: source.name,
    contentChars: source.content.length,
    embeddingModel: settings.embedding.model,
    embeddingContextTokens: contextTokens,
  });
  const splitStart = Date.now();
  const chunks = await splitter.splitText(source.content);
  log.info("ingest split done", {
    sourceId: source.id,
    chunks: chunks.length,
    elapsedMs: Date.now() - splitStart,
  });
  const docs = chunks.map(
    (chunk, idx) =>
      new Document({
        pageContent: chunk,
        metadata: {
          sourceId: source.id,
          sourceName: source.name,
          chunkIndex: idx,
        },
      }),
  );

  const total = docs.length;
  if (onProgress) await onProgress(0, total);
  if (total === 0) {
    // Mostly scanned PDFs. Saying so beats a "ready" source that can never
    // be found by a question.
    throw new Error("No readable text was found in this source.");
  }

  const embeddings = buildEmbeddings(settings.embedding);
  const embedStart = Date.now();
  const written = await addDocumentsBulk(
    source.notebookId,
    source.id,
    embeddings,
    docs,
    {
      batchSize: BATCH,
      onBatch: (batch, totalBatches, ms) =>
        log.info("ingest embed batch done", {
          sourceId: source.id,
          batch: `${batch}/${totalBatches}`,
          elapsedMs: ms,
        }),
      onProgress,
      stillWanted: async () =>
        (await getSource(source.notebookId, source.id)) !== null,
    },
  );
  log.info("ingest done", {
    sourceId: source.id,
    chunks: written,
    embedElapsedMs: Date.now() - embedStart,
  });
  return written;
}

/** Index a saved source and record how it went on the source itself.
 *  Never rejects, so callers can leave it running. */
export async function runIngest(source: NotebookSource): Promise<void> {
  const { notebookId, id } = source;
  try {
    const settings = await getSettings();
    if (!settings) throw new Error("No model is set up yet.");
    await ingestSource(settings, source, async (current, total) => {
      await updateSource(notebookId, id, { progress: { current, total } });
    });
    await updateSource(notebookId, id, { status: "ready", error: undefined });
  } catch (err) {
    const msg = errorMessage(err);
    log.warn("ingest failed", {
      sourceId: id,
      sourceName: source.name,
      error: msg,
    });
    await updateSource(notebookId, id, { status: "failed", error: msg }).catch(
      () => {},
    );
  }
}
