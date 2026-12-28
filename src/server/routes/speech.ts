// The speech server: what audio and video are recorded with.

import { envSpeechConfig } from "../../lib/env-config.ts";
import { errorMessage } from "../../lib/logger.ts";
import { assertReachable, guardedFetch } from "../../lib/net-guard.ts";
import { explore, SPEECH_DEFAULTS, speak } from "../../lib/speech.ts";
import { getOwnSpeech, getSpeech, saveSpeech } from "../../lib/storage.ts";
import type { SpeechConfig, SpeechView } from "../../lib/types.ts";
import { type Ctx, HttpError, noContent, readJson, str } from "../http.ts";
import { canEditShared, probeFailure, trimSlash } from "./settings.ts";

const SAMPLE =
  "Hello! This is what your notebooks will sound like when they're read out.";

export async function get(): Promise<Response> {
  const config = await getSpeech();
  const shared = canEditShared();
  const { apiKey, ...rest } = config ?? {};
  const view: SpeechView = {
    speech: config && {
      ...(rest as Omit<SpeechConfig, "apiKey">),
      hasApiKey: Boolean(apiKey),
    },
    locked: envSpeechConfig() !== null,
    scope: shared || !(await getOwnSpeech()) ? "shared" : "own",
    canEditShared: shared,
  };
  return Response.json(view);
}

type Server = Pick<SpeechConfig, "service" | "baseUrl" | "apiKey">;

async function parseServer(o: Record<string, unknown>): Promise<Server> {
  if (o.service !== "openai" && o.service !== "elevenlabs") {
    throw new HttpError(400, "Choose a kind of speech server.");
  }
  const baseUrl =
    trimSlash(str(o.baseUrl)) ||
    (o.service === "elevenlabs" ? SPEECH_DEFAULTS.elevenlabsUrl : "");
  if (!baseUrl) throw new HttpError(400, "Enter the server's address.");
  // Blank keeps the saved key, but only for the server it was saved for.
  const stored = canEditShared() ? await getSpeech() : await getOwnSpeech();
  const kept =
    stored?.service === o.service && stored.baseUrl === baseUrl
      ? stored.apiKey
      : undefined;
  const apiKey = o.apiKey === null ? undefined : str(o.apiKey) || kept;
  try {
    await assertReachable(baseUrl);
  } catch (err) {
    throw new HttpError(400, errorMessage(err));
  }
  return { service: o.service, baseUrl, apiKey };
}

async function parseSpeech(o: Record<string, unknown>): Promise<SpeechConfig> {
  const server = await parseServer(o);
  const model = str(o.model);
  if (!model) throw new HttpError(400, "Choose a model.");
  const [first, second] = Array.isArray(o.voices) ? o.voices.map(str) : [];
  if (!first) throw new HttpError(400, "Choose a voice.");
  return { ...server, model, voices: [first, second || first] };
}

function assertUnlocked(): void {
  if (envSpeechConfig()) {
    throw new HttpError(409, "The speech server is set by the environment.");
  }
}

export async function post({ req }: Ctx): Promise<Response> {
  assertUnlocked();
  const config = await parseSpeech(await readJson(req));
  await saveSpeech(config, canEditShared() ? "shared" : "own");
  return Response.json({ ok: true });
}

export async function remove(): Promise<Response> {
  assertUnlocked();
  await saveSpeech(null, canEditShared() ? "shared" : "own");
  return noContent();
}

/** Body: { service, baseUrl, apiKey? } → { ok, models, voices } */
export async function test({ req }: Ctx): Promise<Response> {
  const server = await parseServer(await readJson(req));
  try {
    return Response.json({
      ok: true,
      ...(await explore(server, guardedFetch)),
    });
  } catch (err) {
    return probeFailure(err, server.baseUrl);
  }
}

/** A sentence in one of the voices. Body: { voice: 0 | 1 } for the saved
 *  server, plus the form's fields to try one that isn't saved yet. */
export async function sample({ req }: Ctx): Promise<Response> {
  const body = await readJson(req);
  const typed = Boolean(body.service);
  const config = typed ? await parseSpeech(body) : await getSpeech();
  if (!config) throw new HttpError(412, "There's no speech server yet.");
  const voice = config.voices[body.voice === 1 ? 1 : 0];
  try {
    const { data, type } = await speak(config, SAMPLE, voice, {
      fetch: typed ? guardedFetch : undefined,
      signal: req.signal,
    });
    return new Response(data, {
      headers: { "Content-Type": type === "mp3" ? "audio/mpeg" : "audio/wav" },
    });
  } catch (err) {
    return probeFailure(err, config.baseUrl);
  }
}
