// The Studio: things made out of a notebook's sources.
//
// Most kinds are written by the model in one go (see lib/studio.ts), and
// audio and video are then recorded if there's a speech server. That runs
// in the background; the browser polls the item until it's ready.
//
// Infographics take a back and forth with the browser. One is a Mermaid diagram the model draws, looks at and
// improves, up to MAX_ITERATIONS times:
//
//   start     creates the item and a job, draws the first version
//   refine    takes a PNG of the current version (or the render error)
//             and asks for a better one
//   finalise  stops early and keeps the current version
//
// Each step answers 202 and runs in the background. The browser polls the
// item: `inFlight` going false means there is a new version to render.

import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  deriveTitle,
  generateInitialMermaid,
  type InfographicParams,
  refineMermaid,
} from "../../lib/infographic.ts";
import {
  createJob,
  deleteJob,
  type InfographicJob,
  readJob,
  writeJob,
} from "../../lib/jobs.ts";
import { errorMessage, getLogger } from "../../lib/logger.ts";
import { isFullyConfigured } from "../../lib/settings-guard.ts";
import {
  type AudioType,
  joinAudio,
  soundSeconds,
  speak,
} from "../../lib/speech.ts";
import {
  addStudioItem,
  deleteStudioItem,
  getSettings,
  getSpeech,
  getStudioItem,
  interrupted,
  listStudioItems,
  studioAudioPath,
  updateStudioItem,
} from "../../lib/storage.ts";
import { type WrittenKind, write } from "../../lib/studio.ts";
import type {
  AppSettings,
  ReportFormat,
  SpeechConfig,
  StudioContent,
  StudioItem,
  StudioOptions,
} from "../../lib/types.ts";
import { FRAME, isFrame, makeVideo, NoFfmpeg } from "../../lib/video.ts";
import { type Ctx, HttpError, noContent, readJson, str } from "../http.ts";
import { requireNotebook } from "./notebooks.ts";

const log = getLogger("studio");

const MAX_ITERATIONS = 7;
/** An item nobody has touched for this long lost its driver: the tab was
 *  closed or the server restarted. Every step refreshes `updatedAt`. */
const STALE_MS = 10 * 60 * 1000;

export async function list({ params: { id } }: Ctx): Promise<Response> {
  await requireNotebook(id);
  const items = await listStudioItems(id);
  const now = Date.now();
  const out = await Promise.all(
    items.map(async (item) => {
      const age = now - Date.parse(item.updatedAt);
      if (item.status !== "generating" || age <= STALE_MS) return item;
      return (
        (await updateStudioItem(
          id,
          item.id,
          interrupted(item, "This stopped before it finished."),
        )) ?? item
      );
    }),
  );
  return Response.json(out);
}

export async function get({ params }: Ctx): Promise<Response> {
  const item = await getStudioItem(params.id, params.sid);
  if (!item) throw new HttpError(404, "Studio item not found");
  return Response.json(item);
}

export async function remove({ params }: Ctx): Promise<Response> {
  await requireNotebook(params.id);
  working.get(params.sid)?.abort();
  const item = await getStudioItem(params.id, params.sid);
  if (item?.jobId) await deleteJob(params.id, item.jobId);
  await deleteStudioItem(params.id, params.sid);
  return noContent();
}

// ---------------------------------------------------------------- options

async function requireSettings(): Promise<AppSettings> {
  const settings = await getSettings();
  if (!settings || !isFullyConfigured(settings)) {
    throw new HttpError(412, "Set up a model first");
  }
  return settings;
}

function oneOf<T extends string>(value: unknown, options: readonly T[]): T {
  const found = options.find((x) => x === value);
  if (!found) throw new HttpError(400, "Invalid options");
  return found;
}

const KINDS: Record<WrittenKind, string> = {
  audio: "New audio",
  video: "New video",
  slides: "New slides",
  mindmap: "New mind map",
  report: "New report",
  flashcards: "New flashcards",
  quiz: "New quiz",
  table: "New table",
};
const FORMATS: ReportFormat[] = ["briefing", "guide", "faq", "article"];

function parseOptions(
  kind: WrittenKind,
  o: Record<string, unknown>,
): StudioOptions {
  return {
    language: str(o.language).slice(0, 60) || "English",
    length: oneOf(o.length ?? "standard", ["short", "standard", "long"]),
    description: str(o.description).slice(0, 4_000),
    ...(kind === "report" && {
      format: oneOf(o.format ?? "briefing", FORMATS),
    }),
  };
}

// ---------------------------------------------------------------- written

/** Items being written or recorded right now, to be able to stop them. */
const working = new Map<string, AbortController>();

/** Do something about an item in the background. */
function work(
  item: StudioItem,
  job: (cancelled: AbortSignal) => Promise<Partial<StudioItem>>,
): void {
  const { notebookId, id } = item;
  const stop = new AbortController();
  working.set(id, stop);
  // A slow model can be at it for longer than STALE_MS.
  const alive = setInterval(() => {
    updateStudioItem(notebookId, id, {}).catch(() => {});
  }, 60_000);
  job(stop.signal)
    .catch((err): Partial<StudioItem> => {
      if (!stop.signal.aborted) {
        log.warn("studio item failed", {
          notebookId,
          itemId: id,
          kind: item.kind,
          error: errorMessage(err),
        });
      }
      return { status: "failed", error: errorMessage(err) };
    })
    .then(async (patch) => {
      clearInterval(alive);
      working.delete(id);
      if (stop.signal.aborted) return;
      await updateStudioItem(notebookId, id, {
        ...patch,
        step: undefined,
        inFlight: false,
      });
    })
    .catch((err) =>
      log.error("studio item not saved", { error: errorMessage(err) }),
    );
}

/** Body: { kind, language, length, description, format? } */
export async function create({ req, params }: Ctx): Promise<Response> {
  const nb = await requireNotebook(params.id);
  const settings = await requireSettings();
  const body = await readJson(req);
  const kind = oneOf(body.kind, Object.keys(KINDS) as WrittenKind[]);
  const options = parseOptions(kind, body);
  if (nb.sourceCount === 0) {
    throw new HttpError(409, "Add a source first; there's nothing to use yet.");
  }
  const item = await addStudioItem({
    notebookId: nb.id,
    kind,
    title: KINDS[kind],
    status: "generating",
    basedOnSources: nb.sourceCount,
    options,
    inFlight: true,
  });
  work(item, async (cancelled) => {
    const { title, content, mermaid } = await write(
      settings,
      nb.id,
      kind,
      options,
      cancelled,
      async (step) => {
        await updateStudioItem(nb.id, item.id, { step });
      },
    );
    const written: Partial<StudioItem> = {
      title: title.slice(0, 200) || KINDS[kind].replace("New ", "Untitled "),
      content,
      mermaid,
    };
    const speech = await getSpeech();
    if (!speech || !content || !spokenParts(content).length) {
      return { ...written, status: "ready" };
    }
    // Saved before recording: the script is worth having either way.
    await updateStudioItem(nb.id, item.id, written);
    return await recordItem(item, content, speech, cancelled);
  });
  return Response.json(item, { status: 202 });
}

// ---------------------------------------------------------------- recording

/** Everything to be said, in order. Slides without narration are silent
 *  but keep their number. */
function spokenParts(content: StudioContent): Array<{
  text: string;
  speaker: 0 | 1;
}> {
  if (content.kind === "audio") return content.lines;
  if (content.kind !== "video") return [];
  return content.slides.map((s) => ({
    text: s.narration || s.title,
    speaker: 0,
  }));
}

/** Ask again when a part fails after others worked: an hour of talk is
 *  hundreds of parts, and one hiccup shouldn't cost all of them. */
async function patiently<T>(
  tries: number,
  cancelled: AbortSignal,
  job: () => Promise<T>,
): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await job();
    } catch (err) {
      cancelled.throwIfAborted();
      if (n >= tries) throw err;
      log.info("recording a part again", { error: errorMessage(err) });
      await Bun.sleep(2000 * n);
    }
  }
}

/** Never throws for a speech server that doesn't work: the item is still
 *  good, the browser can read it out. */
async function recordItem(
  item: StudioItem,
  content: StudioContent,
  speech: SpeechConfig,
  cancelled: AbortSignal,
): Promise<Partial<StudioItem>> {
  const parts = spokenParts(content);
  let type: AudioType | undefined;
  let seconds = 0;
  try {
    for (const [n, part] of parts.entries()) {
      cancelled.throwIfAborted();
      await updateStudioItem(item.notebookId, item.id, {
        step: `Recording ${n + 1} of ${parts.length}`,
      });
      const said = await patiently(n ? 4 : 1, cancelled, () =>
        speak(speech, part.text, speech.voices[part.speaker], {
          signal: cancelled,
          prefer: type,
        }),
      );
      type ??= said.type;
      if (said.type !== type) {
        throw new Error("The speech server mixed MP3 and WAV.");
      }
      seconds += soundSeconds(said.data, type);
      // Deleting the item stops this; don't leave a file behind.
      cancelled.throwIfAborted();
      const path = studioAudioPath(item.notebookId, item.id, n, type);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(`${path}.tmp`, said.data);
      await rename(`${path}.tmp`, path);
    }
  } catch (err) {
    log.warn("recording failed", {
      itemId: item.id,
      error: errorMessage(err),
    });
    return { status: "ready", recordingError: errorMessage(err) };
  }
  return {
    status: "ready",
    recording: {
      parts: parts.length,
      type: type ?? "mp3",
      seconds: Math.round(seconds),
    },
    recordingError: undefined,
  };
}

/** Record an item that was made without a speech server, or again with
 *  other voices. */
export async function record({ params }: Ctx): Promise<Response> {
  await requireNotebook(params.id);
  const item = await getStudioItem(params.id, params.sid);
  if (!item?.content || !spokenParts(item.content).length) {
    throw new HttpError(404, "There's nothing to record.");
  }
  if (item.status === "generating" || working.has(item.id)) {
    throw new HttpError(409, "This is still being made.");
  }
  const speech = await getSpeech();
  if (!speech) {
    throw new HttpError(412, "Set up a speech server in Settings first.");
  }
  const { content } = item;
  const updated = await updateStudioItem(params.id, item.id, {
    status: "generating",
    inFlight: true,
    recording: undefined,
    recordingError: undefined,
    step: "Recording",
  });
  work(item, (cancelled) => recordItem(item, content, speech, cancelled));
  return Response.json(updated, { status: 202 });
}

const MIME = { mp3: "audio/mpeg", wav: "audio/wav" };

async function recordedItem(params: Record<string, string>) {
  const item = await getStudioItem(params.id, params.sid);
  if (!item?.recording) throw new HttpError(404, "There's no recording.");
  const { parts, type } = item.recording;
  const file = (n: number) =>
    Bun.file(studioAudioPath(params.id, item.id, n, type));
  const all = () =>
    Promise.all(Array.from({ length: parts }, (_, n) => file(n).bytes()));
  return { item, parts, type, file, all };
}

export async function audio({ params }: Ctx): Promise<Response> {
  const { parts, type, file } = await recordedItem(params);
  const n = Number(params.n);
  if (!Number.isInteger(n) || n < 0 || n >= parts) {
    throw new HttpError(404, "Recording not found");
  }
  return new Response(file(n), { headers: { "Content-Type": MIME[type] } });
}

export async function wholeAudio({ params }: Ctx): Promise<Response> {
  const { type, all } = await recordedItem(params);
  const whole = joinAudio(await all(), type) as Uint8Array<ArrayBuffer>;
  return new Response(whole, { headers: { "Content-Type": MIME[type] } });
}

/** An MP4 of a narrated video. The browser sends a picture of each slide, in
 *  order, as "slide": it has the fonts and knows what they look like. */
export async function video({ req, params }: Ctx): Promise<Response> {
  const { item, parts, type, all } = await recordedItem(params);
  if (item.content?.kind !== "video") {
    throw new HttpError(404, "This isn't a video.");
  }
  const form = await req.formData().catch(() => {
    throw new HttpError(400, "Expected form data");
  });
  const pictures = await Promise.all(
    form
      .getAll("slide")
      .map(async (f) => (f instanceof File ? await f.bytes() : null)),
  );
  if (pictures.length !== parts || !pictures.every((p) => p && isFrame(p))) {
    throw new HttpError(
      400,
      `Expected ${parts} PNG pictures of ${FRAME.width} by ${FRAME.height}.`,
    );
  }
  const sounds = await all();
  try {
    const mp4 = await makeVideo(
      sounds.map((sound, n) => ({
        picture: pictures[n] as Uint8Array,
        seconds: soundSeconds(sound, type),
      })),
      { data: joinAudio(sounds, type), type },
      req.signal,
    );
    return new Response(mp4, { headers: { "Content-Type": "video/mp4" } });
  } catch (err) {
    if (err instanceof NoFfmpeg) throw new HttpError(501, err.message);
    throw new HttpError(500, errorMessage(err));
  }
}

// ---------------------------------------------------------------- infographic

function parseParams(o: Record<string, unknown>): InfographicParams {
  return {
    language: str(o.language).slice(0, 60) || "English",
    orientation: oneOf(o.orientation, ["Landscape", "Portrait", "Square"]),
    style: str(o.style).slice(0, 60) || "Auto-select",
    detail: oneOf(o.detail, ["Concise", "Standard", "Detailed"]),
    description: str(o.description).slice(0, 4_000),
  };
}

/** Run one step detached; a failure ends up on the item. */
function runStep(
  notebookId: string,
  itemId: string,
  step: () => Promise<void>,
): void {
  step().catch(async (err) => {
    log.warn("infographic step failed", {
      notebookId,
      itemId,
      error: errorMessage(err),
    });
    await updateStudioItem(notebookId, itemId, {
      status: "failed",
      error: errorMessage(err),
      inFlight: false,
    }).catch(() => {});
  });
}

export async function start({ req, params }: Ctx): Promise<Response> {
  const notebookId = params.id;
  const nb = await requireNotebook(notebookId);
  const settings = await requireSettings();
  const options = parseParams(await readJson(req));

  const job = await createJob({
    notebookId,
    studioItemId: "",
    params: options,
    history: [],
  });
  const item = await addStudioItem({
    notebookId,
    kind: "infographic",
    title: "New infographic",
    status: "generating",
    basedOnSources: nb.sourceCount,
    iteration: 0,
    jobId: job.id,
    inFlight: true,
    modelDoneVerdict: null,
  });
  job.studioItemId = item.id;
  await writeJob(job);

  runStep(notebookId, item.id, async () => {
    const mermaid = await generateInitialMermaid(settings, notebookId, options);
    // Deleting the item deletes the job: nothing left to update.
    if (!(await readJob(notebookId, job.id))) return;
    job.history.push({ iter: 1, mermaid });
    await writeJob(job);
    await updateStudioItem(notebookId, item.id, {
      iteration: 1,
      mermaid,
      inFlight: false,
    });
  });

  return Response.json(
    { jobId: job.id, studioItemId: item.id, iteration: 0 },
    { status: 202 },
  );
}

export async function refine({ req, params }: Ctx): Promise<Response> {
  const notebookId = params.id;
  const settings = await requireSettings();
  const form = await req.formData().catch(() => {
    throw new HttpError(400, "Expected form data");
  });
  const jobId = checkedJobId(form.get("jobId"));
  const image = form.get("image");
  const renderError = str(form.get("renderError")).slice(0, 800) || null;
  const imageDataUrl =
    image instanceof File
      ? `data:image/png;base64,${Buffer.from(await image.arrayBuffer()).toString("base64")}`
      : null;

  const job = await readJob(notebookId, jobId);
  if (!job) throw new HttpError(404, "Job not found");
  const last = job.history.at(-1);
  if (!last) throw new HttpError(409, "The first version isn't ready yet");
  const item = await getStudioItem(notebookId, job.studioItemId);
  if (!item) throw new HttpError(404, "Studio item not found");
  if (item.status !== "generating" || item.inFlight) {
    throw new HttpError(409, "This can't be refined right now");
  }
  await updateStudioItem(notebookId, item.id, { inFlight: true });

  runStep(notebookId, item.id, async () => {
    const result = await refineMermaid(
      settings,
      job.params,
      last.mermaid,
      imageDataUrl,
      renderError,
    );
    // Deleted or finalised in the meantime.
    if (!(await readJob(notebookId, jobId))) return;
    job.history.push({ iter: job.history.length + 1, mermaid: result.mermaid });
    await writeJob(job);
    const done = result.done === true || job.history.length >= MAX_ITERATIONS;
    await updateStudioItem(notebookId, item.id, {
      iteration: job.history.length,
      mermaid: result.mermaid,
      modelDoneVerdict: result.done,
      inFlight: false,
      ...(done && {
        status: "ready",
        title: deriveTitle(result.mermaid, job.params),
      }),
    });
    if (done) await deleteJob(notebookId, jobId);
  });

  return Response.json(
    {
      jobId,
      studioItemId: item.id,
      iteration: job.history.length + 1,
      maxIterations: MAX_ITERATIONS,
    },
    { status: 202 },
  );
}

function checkedJobId(value: unknown): string {
  const id = str(value);
  if (!/^[\w-]+$/.test(id)) throw new HttpError(400, "Missing jobId");
  return id;
}

/** Idempotent: refine finishes the item itself when the model is happy, so
 *  the job may already be gone. */
export async function finalise({ req, params }: Ctx): Promise<Response> {
  const jobId = checkedJobId((await readJson(req)).jobId);
  const job: InfographicJob | null = await readJob(params.id, jobId);
  if (!job) return Response.json({ ok: true, alreadyFinalised: true });
  const last = job.history.at(-1);
  if (!last) throw new HttpError(409, "The first version isn't ready yet");
  await deleteJob(params.id, jobId);
  const studioItem = await updateStudioItem(params.id, job.studioItemId, {
    status: "ready",
    mermaid: last.mermaid,
    title: deriveTitle(last.mermaid, job.params),
    inFlight: false,
  });
  return Response.json({ ok: true, studioItem });
}
