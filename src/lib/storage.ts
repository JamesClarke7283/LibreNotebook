// Filesystem-backed persistence: plain JSON files under dataDir(). Easy to
// back up, easy to inspect, and nothing to install.
//
// Writes go to a temporary file first and are renamed into place, so a
// crash can't leave half a file. Read-modify-write updates of one file are
// queued, so an ingest progress tick can't undo a rename that landed at the
// same moment.

import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  envEmbeddingConfig,
  envLlmConfig,
  envSpeechConfig,
} from "./env-config.ts";
import { getLogger } from "./logger.ts";
import { baseDataDir, dataDir } from "./paths.ts";
import type {
  AppSettings,
  ChatMessage,
  Notebook,
  NotebookSource,
  SpeechConfig,
  StudioItem,
} from "./types.ts";

const log = getLogger("storage");

function settingsPath(): string {
  return join(dataDir(), "settings.json");
}
function notebooksRoot(): string {
  return join(dataDir(), "notebooks");
}

export async function readJsonOrNull<T>(path: string): Promise<T | null> {
  try {
    const txt = await readFile(path, "utf8");
    return JSON.parse(txt) as T;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return null;
    throw err;
  }
}

export async function writeJson(path: string, data: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    // Some of these hold API keys: for the owner's eyes only.
    await writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    await rename(tmp, path);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

const queues = new Map<string, Promise<unknown>>();

/** Run `fn` after every earlier call with the same key has finished. */
export async function serialised<T>(
  key: string,
  fn: () => Promise<T>,
): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(fn, fn);
  queues.set(key, run);
  try {
    return await run;
  } finally {
    if (queues.get(key) === run) queues.delete(key);
  }
}

// ---------- Settings ----------

/**
 * Provider settings for the current user.
 *
 * With accounts on, everyone shares the admin's settings (kept in the base
 * directory) unless they've saved their own.
 */
export async function getSettings(): Promise<AppSettings | null> {
  const stored =
    (await getOwnSettings()) ??
    (await readJsonOrNull<AppSettings>(join(baseDataDir(), "settings.json")));
  // Env presets win over (and merge with) what the user saved on disk.
  // This way an operator who later adds an .env preset transparently
  // takes over without nuking the user's existing notebooks / vectors.
  const envLlm = envLlmConfig();
  const envEmb = envEmbeddingConfig();
  if (!envLlm && !envEmb) return stored;
  const merged: AppSettings = {
    llm: envLlm ??
      stored?.llm ?? {
        provider: "openai",
        baseUrl: "",
        model: "",
        hasVision: false,
      },
    embedding: envEmb ??
      stored?.embedding ?? {
        provider: "openai",
        baseUrl: "",
        model: "",
      },
    configuredAt: stored?.configuredAt ?? new Date().toISOString(),
  };
  return merged;
}

/** Settings saved in this user's own directory, ignoring shared ones. */
export function getOwnSettings(): Promise<AppSettings | null> {
  return readJsonOrNull<AppSettings>(settingsPath());
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await writeJson(settingsPath(), settings);
}

/** Save the settings everyone without their own falls back to. */
export async function saveSharedSettings(settings: AppSettings): Promise<void> {
  await writeJson(join(baseDataDir(), "settings.json"), settings);
}

export async function clearSettings(): Promise<void> {
  try {
    await rm(settingsPath());
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
}

// ---------- Notebooks ----------

function notebookDir(id: string): string {
  return join(notebooksRoot(), id);
}
function notebookFile(id: string): string {
  return join(notebookDir(id), "notebook.json");
}

export async function listNotebooks(): Promise<Notebook[]> {
  let ids: string[] = [];
  try {
    ids = await readdir(notebooksRoot());
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const out: Notebook[] = [];
  for (const id of ids) {
    const nb = await readJsonOrNull<Notebook>(notebookFile(id));
    if (nb) out.push(nb);
  }
  out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return out;
}

export function getNotebook(id: string): Promise<Notebook | null> {
  return readJsonOrNull<Notebook>(notebookFile(id));
}

const COVERS = 6;

export async function createNotebook(
  title = "Untitled notebook",
): Promise<Notebook> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  // The colour the shelf has least of, so neighbours are easy to tell apart.
  const used = new Array(COVERS).fill(0);
  for (const { cover } of await listNotebooks()) if (cover) used[cover - 1]++;
  const nb: Notebook = {
    id,
    title,
    createdAt: now,
    updatedAt: now,
    cover: used.indexOf(Math.min(...used)) + 1,
    sourceCount: 0,
  };
  await writeJson(notebookFile(id), nb);
  return nb;
}

export async function updateNotebook(
  id: string,
  patch: Partial<
    Pick<
      Notebook,
      | "title"
      | "sourceCount"
      | "summary"
      | "suggestedQuestions"
      | "summaryGeneratedAt"
      | "summaryStartedAt"
      | "summaryStatus"
      | "summaryError"
    >
  >,
): Promise<Notebook | null> {
  const path = notebookFile(id);
  return await serialised(path, async () => {
    const existing = await readJsonOrNull<Notebook>(path);
    if (!existing) return null;
    const updated: Notebook = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    await writeJson(path, updated);
    return updated;
  });
}

/** Recount from disk rather than add or subtract, so it can't drift. */
async function refreshSourceCount(notebookId: string): Promise<void> {
  const files = await readdir(sourcesDir(notebookId)).catch(() => []);
  await updateNotebook(notebookId, {
    sourceCount: files.filter((f) => f.endsWith(".json")).length,
  });
}

export async function deleteNotebook(id: string): Promise<void> {
  try {
    await rm(notebookDir(id), { recursive: true, force: true });
    log.info("notebook deleted", { id });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
}

// ---------- Sources ----------

function sourcesDir(notebookId: string): string {
  return join(notebookDir(notebookId), "sources");
}

export async function listSources(
  notebookId: string,
): Promise<NotebookSource[]> {
  let files: string[] = [];
  try {
    files = await readdir(sourcesDir(notebookId));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const out: NotebookSource[] = [];
  for (const f of files) {
    if (!f.endsWith(".json")) continue;
    const s = await readJsonOrNull<NotebookSource>(
      join(sourcesDir(notebookId), f),
    );
    if (s) out.push(s);
  }
  out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return out;
}

export function getSource(
  notebookId: string,
  sourceId: string,
): Promise<NotebookSource | null> {
  return readJsonOrNull<NotebookSource>(
    join(sourcesDir(notebookId), `${sourceId}.json`),
  );
}

export async function addSource(
  source: Omit<NotebookSource, "id" | "createdAt">,
): Promise<NotebookSource> {
  const id = crypto.randomUUID();
  const created: NotebookSource = {
    ...source,
    id,
    createdAt: new Date().toISOString(),
  };
  await writeJson(join(sourcesDir(source.notebookId), `${id}.json`), created);
  await refreshSourceCount(source.notebookId);
  return created;
}

/**
 * Patch a source in place (status transitions, error messages, etc).
 * Returns the updated record or null if the source no longer exists.
 */
export async function updateSource(
  notebookId: string,
  sourceId: string,
  patch: Partial<NotebookSource>,
): Promise<NotebookSource | null> {
  const path = join(sourcesDir(notebookId), `${sourceId}.json`);
  return await serialised(path, async () => {
    const existing = await readJsonOrNull<NotebookSource>(path);
    if (!existing) return null;
    const merged = { ...existing, ...patch, id: existing.id };
    await writeJson(path, merged);
    return merged;
  });
}

export async function deleteSource(
  notebookId: string,
  sourceId: string,
): Promise<void> {
  const path = join(sourcesDir(notebookId), `${sourceId}.json`);
  await serialised(path, () => rm(path, { force: true }));
  // Drop any extracted images for this source.
  try {
    await rm(join(notebookDir(notebookId), "images", sourceId), {
      recursive: true,
      force: true,
    });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  await refreshSourceCount(notebookId);
}

export function imagesDir(notebookId: string, sourceId: string): string {
  return join(notebookDir(notebookId), "images", sourceId);
}

// ---------- Messages ----------

function messagesFile(notebookId: string): string {
  return join(notebookDir(notebookId), "messages.json");
}

export async function listMessages(notebookId: string): Promise<ChatMessage[]> {
  return (await readJsonOrNull<ChatMessage[]>(messagesFile(notebookId))) ?? [];
}

export async function addMessage(
  message: Omit<ChatMessage, "id" | "createdAt">,
): Promise<ChatMessage> {
  const stored: ChatMessage = {
    ...message,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  const path = messagesFile(message.notebookId);
  await serialised(path, async () => {
    // Deleting a notebook mid-answer must not bring its folder back.
    if (!(await getNotebook(message.notebookId))) return;
    const existing = (await readJsonOrNull<ChatMessage[]>(path)) ?? [];
    await writeJson(path, [...existing, stored]);
  });
  return stored;
}

// ---------- Note ----------

/** Each notebook has one free-form note, kept as Markdown text. */
export async function getNote(notebookId: string): Promise<string> {
  try {
    return await readFile(join(notebookDir(notebookId), "note.md"), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw err;
  }
}

export async function saveNote(
  notebookId: string,
  text: string,
): Promise<void> {
  const path = join(notebookDir(notebookId), "note.md");
  await serialised(path, async () => {
    await writeFile(`${path}.tmp`, text, "utf8");
    await rename(`${path}.tmp`, path);
  });
}

// ---------- Speech ----------

const speechPath = (dir: string) => join(dir, "speech.json");

/** The speech server in use: from the environment, this user's own, or
 *  the one everybody shares. null: the browser's voices. */
export async function getSpeech(): Promise<SpeechConfig | null> {
  return (
    envSpeechConfig() ??
    (await getOwnSpeech()) ??
    (await readJsonOrNull<SpeechConfig>(speechPath(baseDataDir())))
  );
}

export function getOwnSpeech(): Promise<SpeechConfig | null> {
  return readJsonOrNull<SpeechConfig>(speechPath(dataDir()));
}

/** null goes back to the shared one, or to the browser's voices. */
export async function saveSpeech(
  config: SpeechConfig | null,
  scope: "shared" | "own",
): Promise<void> {
  const own = speechPath(dataDir());
  const path = scope === "shared" ? speechPath(baseDataDir()) : own;
  if (config) await writeJson(path, config);
  else await rm(path, { force: true });
  // An admin's own one from before would keep winning.
  if (path !== own) await rm(own, { force: true });
}

// ---------- Studio items ----------

function studioDir(notebookId: string): string {
  return join(notebookDir(notebookId), "studio");
}

export async function listStudioItems(
  notebookId: string,
): Promise<StudioItem[]> {
  let files: string[] = [];
  try {
    files = await readdir(studioDir(notebookId));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const out: StudioItem[] = [];
  for (const f of files) {
    if (!f.endsWith(".json")) continue;
    const it = await readJsonOrNull<StudioItem>(join(studioDir(notebookId), f));
    if (it) out.push(it);
  }
  // Newest first.
  out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return out;
}

export function getStudioItem(
  notebookId: string,
  id: string,
): Promise<StudioItem | null> {
  return readJsonOrNull<StudioItem>(join(studioDir(notebookId), `${id}.json`));
}

export async function addStudioItem(
  item: Omit<StudioItem, "id" | "createdAt" | "updatedAt">,
): Promise<StudioItem> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const stored: StudioItem = { ...item, id, createdAt: now, updatedAt: now };
  await writeJson(join(studioDir(item.notebookId), `${id}.json`), stored);
  return stored;
}

export async function updateStudioItem(
  notebookId: string,
  id: string,
  patch: Partial<StudioItem>,
): Promise<StudioItem | null> {
  const path = join(studioDir(notebookId), `${id}.json`);
  return await serialised(path, async () => {
    const existing = await readJsonOrNull<StudioItem>(path);
    if (!existing) return null;
    const merged: StudioItem = {
      ...existing,
      ...patch,
      id: existing.id,
      updatedAt: new Date().toISOString(),
    };
    await writeJson(path, merged);
    return merged;
  });
}

export async function deleteStudioItem(
  notebookId: string,
  id: string,
): Promise<void> {
  const dir = studioDir(notebookId);
  await rm(join(dir, `${id}.json`), { force: true });
  const files = await readdir(dir).catch(() => []);
  for (const f of files) {
    if (f.startsWith(`${id}-`)) await rm(join(dir, f), { force: true });
  }
}

/** What to do with an item nothing is working on any more. One that has
 *  something to show is kept; the rest failed. */
export function interrupted(item: StudioItem, error: string) {
  const patch: Partial<StudioItem> = { inFlight: false, step: undefined };
  if (item.content) {
    return { ...patch, status: "ready" as const, recordingError: error };
  }
  if (item.kind === "infographic" && item.mermaid) {
    return { ...patch, status: "ready" as const, title: "Infographic" };
  }
  return { ...patch, status: "failed" as const, error };
}

/** Where part `n` of an item's recording is kept. */
export function studioAudioPath(
  notebookId: string,
  id: string,
  n: number,
  type: "mp3" | "wav",
): string {
  return join(studioDir(notebookId), `${id}-${n}.${type}`);
}
