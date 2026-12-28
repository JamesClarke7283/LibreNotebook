// Notebooks, their overview, and their note.

import {
  createNotebook,
  deleteNotebook,
  getNote,
  getNotebook,
  listMessages,
  listNotebooks,
  listSources,
  listStudioItems,
  saveNote,
  updateNotebook,
} from "../../lib/storage.ts";
import { startSummary, summaryInFlight } from "../../lib/summary.ts";
import type { Notebook, NotebookBundle } from "../../lib/types.ts";
import { dropStore } from "../../lib/vectorstore.ts";
import { type Ctx, HttpError, noContent, readJson, str } from "../http.ts";
import { toListItem } from "./sources.ts";

const MAX_TITLE = 200;
const MAX_NOTE = 1_000_000;

export async function requireNotebook(id: string): Promise<Notebook> {
  const nb = await getNotebook(id);
  if (!nb) throw new HttpError(404, "Notebook not found");
  return nb;
}

export async function list(): Promise<Response> {
  return Response.json(await listNotebooks());
}

export async function create({ req }: Ctx): Promise<Response> {
  const text = await req.text();
  let title = "";
  try {
    title = str((JSON.parse(text || "{}") as { title?: unknown }).title);
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
  const nb = await createNotebook(
    title.slice(0, MAX_TITLE) || "Untitled notebook",
  );
  return Response.json(nb, { status: 201 });
}

export async function get({ params }: Ctx): Promise<Response> {
  return Response.json(await requireNotebook(params.id));
}

/** Everything the notebook page needs in one request. Opening a notebook
 *  that has sources but no overview starts writing one. */
export async function bundle({ params: { id } }: Ctx): Promise<Response> {
  await requireNotebook(id);
  const [sources, messages, studioItems, note] = await Promise.all([
    listSources(id),
    listMessages(id),
    listStudioItems(id),
    getNote(id),
  ]);
  await autoSummary(
    id,
    sources.some((s) => s.status === "ready"),
  );
  const out: NotebookBundle = {
    notebook: await requireNotebook(id),
    sources: sources.map(toListItem),
    messages,
    studioItems,
    note,
  };
  return Response.json(out);
}

async function autoSummary(id: string, hasReadySource: boolean): Promise<void> {
  const nb = await requireNotebook(id);
  const orphaned = nb.summaryStatus === "generating" && !summaryInFlight(nb);
  const wanted =
    hasReadySource && !nb.summary && (nb.summaryStatus ?? "idle") === "idle";
  if (orphaned || wanted) await startSummary(id);
}

export async function rename({ req, params }: Ctx): Promise<Response> {
  const body = await readJson(req);
  if (typeof body.title !== "string") {
    throw new HttpError(400, "Title must be a string");
  }
  const title = body.title.trim();
  if (!title) throw new HttpError(400, "Title cannot be empty");
  const updated = await updateNotebook(params.id, {
    title: title.slice(0, MAX_TITLE),
  });
  if (!updated) throw new HttpError(404, "Notebook not found");
  return Response.json(updated);
}

export async function remove({ params }: Ctx): Promise<Response> {
  await requireNotebook(params.id);
  await dropStore(params.id);
  await deleteNotebook(params.id);
  return noContent();
}

// ---------------------------------------------------------------- overview

export async function getSummary({ params: { id } }: Ctx): Promise<Response> {
  const sources = await listSources(id);
  await autoSummary(
    id,
    sources.some((s) => s.status === "ready"),
  );
  const nb = await requireNotebook(id);
  return Response.json({
    summary: nb.summary ?? null,
    suggestedQuestions: nb.suggestedQuestions ?? [],
    summaryGeneratedAt: nb.summaryGeneratedAt ?? null,
    summaryStatus: nb.summaryStatus ?? "idle",
    summaryError: nb.summaryError ?? null,
  });
}

export async function postSummary({ params: { id } }: Ctx): Promise<Response> {
  await requireNotebook(id);
  const started = await startSummary(id);
  return started
    ? Response.json({ ok: true }, { status: 202 })
    : Response.json({ ok: true, alreadyGenerating: true });
}

// ---------------------------------------------------------------- note

export async function putNote({ req, params }: Ctx): Promise<Response> {
  await requireNotebook(params.id);
  const { text } = await readJson(req);
  if (typeof text !== "string") {
    throw new HttpError(400, "Text must be a string");
  }
  if (text.length > MAX_NOTE) throw new HttpError(413, "This note is too long");
  await saveNote(params.id, text);
  return noContent();
}
