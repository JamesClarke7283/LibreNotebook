// Sources of a notebook.
//
// Adding one answers 202 with a "pending" source straight away. Fetching,
// text extraction and indexing carry on in the background; the browser
// polls the list until the status is "ready" or "failed".
//
//   application/json   { kind: "text", name, content }
//   application/json   { kind: "url", url }   (YouTube is detected)
//   multipart/form-data  file=<.pdf>

import { join } from "node:path";
import { runIngest } from "../../lib/ingest.ts";
import { errorMessage, getLogger } from "../../lib/logger.ts";
import { isFullyConfigured } from "../../lib/settings-guard.ts";
import {
  addSource,
  deleteSource,
  getSettings,
  getSource,
  imagesDir,
  listSources,
  updateSource,
} from "../../lib/storage.ts";
import type { NotebookSource, SourceListItem } from "../../lib/types.ts";
import { removeSource as removeFromVectors } from "../../lib/vectorstore.ts";
import { extractWebpage } from "../../lib/webpage.ts";
import { extractYouTubeTranscript, isYouTubeUrl } from "../../lib/youtube.ts";
import { type Ctx, HttpError, noContent, readJson, str } from "../http.ts";
import { requireNotebook } from "./notebooks.ts";

const log = getLogger("sources");

export function toListItem(source: NotebookSource): SourceListItem {
  const { content, images, ...rest } = source;
  return {
    ...rest,
    imageCount: images?.length ?? 0,
    canRetry: Boolean(content || source.url),
  };
}

async function requireSource(ctx: Ctx): Promise<NotebookSource> {
  const source = await getSource(ctx.params.id, ctx.params.sid);
  if (!source) throw new HttpError(404, "Source not found");
  return source;
}

export async function list({ params }: Ctx): Promise<Response> {
  await requireNotebook(params.id);
  return Response.json((await listSources(params.id)).map(toListItem));
}

type Extracted = Partial<
  Pick<NotebookSource, "name" | "content" | "images" | "pageCount">
>;

/** Get the text out of a source, then index it. Runs detached. */
async function process(
  source: NotebookSource,
  extract?: () => Promise<Extracted>,
): Promise<void> {
  const { notebookId, id } = source;
  try {
    const updated = extract
      ? await updateSource(notebookId, id, await extract())
      : source;
    // null: deleted while we were fetching it.
    if (updated) await runIngest(updated);
  } catch (err) {
    log.warn("extraction failed", { sourceId: id, error: errorMessage(err) });
    await updateSource(notebookId, id, {
      status: "failed",
      error: errorMessage(err),
    }).catch(() => {});
  }
}

function urlExtractor(source: NotebookSource, url: string) {
  return async (): Promise<Extracted> => {
    if (source.kind === "youtube") {
      const video = await extractYouTubeTranscript(url);
      return { name: video.title, content: video.content };
    }
    const page = await extractWebpage(
      url,
      imagesDir(source.notebookId, source.id),
    );
    return { name: page.title, content: page.content, images: page.images };
  };
}

export async function add({ req, params }: Ctx): Promise<Response> {
  const notebookId = params.id;
  await requireNotebook(notebookId);
  if (!isFullyConfigured(await getSettings())) {
    throw new HttpError(412, "Set up a model first");
  }
  const accepted = (s: NotebookSource) =>
    Response.json(toListItem(s), { status: 202 });

  if (req.headers.get("content-type")?.startsWith("multipart/form-data")) {
    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) throw new HttpError(400, "Missing file");
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
      throw new HttpError(415, "Only PDF files can be uploaded.");
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const source = await addSource({
      notebookId,
      name: file.name,
      kind: "pdf",
      content: "",
      status: "pending",
    });
    void process(source, async () => {
      // Loaded when needed: pdf.js is big, and warns on loading that it
      // can't draw pages here, which we don't ask it to.
      const { extractPdf } = await import("../../lib/pdf.ts");
      const pdf = await extractPdf(bytes, imagesDir(notebookId, source.id));
      return {
        content: pdf.text,
        images: pdf.images,
        pageCount: pdf.pageCount,
      };
    });
    return accepted(source);
  }

  const body = await readJson(req);
  if (body.kind === "text") {
    const content = typeof body.content === "string" ? body.content : "";
    if (!content.trim()) throw new HttpError(400, "There's no text to add.");
    const source = await addSource({
      notebookId,
      name: str(body.name) || "Pasted text",
      kind: "text",
      content,
      status: "pending",
    });
    void process(source);
    return accepted(source);
  }
  if (body.kind === "url") {
    const url = str(body.url);
    if (!/^https?:\/\/[^\s/]/i.test(url) || !URL.canParse(url)) {
      throw new HttpError(
        400,
        "Enter a full web address, starting with http:// or https://.",
      );
    }
    const source = await addSource({
      notebookId,
      name: url,
      url,
      kind: isYouTubeUrl(url) ? "youtube" : "url",
      content: "",
      status: "pending",
    });
    void process(source, urlExtractor(source, url));
    return accepted(source);
  }
  throw new HttpError(400, "Unknown kind");
}

export async function get(ctx: Ctx): Promise<Response> {
  return Response.json(await requireSource(ctx));
}

export async function retry(ctx: Ctx): Promise<Response> {
  const source = await requireSource(ctx);
  if (source.status === "pending") throw new HttpError(409, "Already running");
  if (!source.content && !source.url) {
    throw new HttpError(
      409,
      "The file wasn't kept. Delete it and upload again.",
    );
  }
  const pending = await updateSource(source.notebookId, source.id, {
    status: "pending",
    error: undefined,
    progress: undefined,
  });
  if (!pending) throw new HttpError(404, "Source not found");
  void process(
    pending,
    !pending.content && pending.url
      ? urlExtractor(pending, pending.url)
      : undefined,
  );
  return Response.json(toListItem(pending), { status: 202 });
}

export async function remove(ctx: Ctx): Promise<Response> {
  const source = await requireSource(ctx);
  await deleteSource(source.notebookId, source.id);
  await removeFromVectors(source.notebookId, source.id);
  return noContent();
}

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

export async function image({ params }: Ctx): Promise<Response> {
  const { id, sid, name } = params;
  if (!/^[\w-]+\.\w+$/.test(name)) throw new HttpError(400, "Bad filename");
  const file = Bun.file(join(imagesDir(id, sid), name));
  if (!(await file.exists())) throw new HttpError(404, "Picture not found");
  return new Response(file, {
    headers: {
      // SVG from a website could run scripts on our origin; it falls
      // through to a type browsers download instead of opening.
      "Content-Type":
        IMAGE_TYPES[name.split(".").pop() ?? ""] ?? "application/octet-stream",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
