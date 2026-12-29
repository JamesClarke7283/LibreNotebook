// Turning text into speech with a speech server.
//
// Two kinds are supported. "openai" is any server that speaks OpenAI's
// speech API (POST /audio/speech), which is what most self-hosted ones do:
// Kokoro-FastAPI, LocalAI, Speaches, openedai-speech and so on.
// "elevenlabs" is ElevenLabs' own API.
//
// Without a speech server the browser reads things out itself, so nothing
// here is needed for that.

import { getLogger } from "./logger.ts";
import type { SpeechConfig } from "./types.ts";

const log = getLogger("speech");

/** Most servers take 4096 characters at once; stay clear of that. */
const MAX_CHARS = 3500;
const TIMEOUT_MS = 3 * 60 * 1000;

export type AudioType = "mp3" | "wav";
/** What to ask for, best first. Small servers often only do WAV, and a few
 *  models only raw samples. */
const FORMATS = ["mp3", "wav", "pcm"] as const;
type Format = (typeof FORMATS)[number];
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export const SPEECH_DEFAULTS = {
  elevenlabsUrl: "https://api.elevenlabs.io",
  elevenlabsModel: "eleven_multilingual_v2",
  voices: ["alloy", "nova"] as [string, string],
};

/** OpenAI has no endpoint that lists its built-in voices. */
const OPENAI_VOICES = [
  "alloy",
  "ash",
  "ballad",
  "cedar",
  "coral",
  "echo",
  "fable",
  "marin",
  "nova",
  "onyx",
  "sage",
  "shimmer",
  "verse",
];

function headers(cfg: Pick<SpeechConfig, "service" | "apiKey">) {
  const out: Record<string, string> = { "Content-Type": "application/json" };
  if (!cfg.apiKey) return out;
  if (cfg.service === "elevenlabs") out["xi-api-key"] = cfg.apiKey;
  else out.Authorization = `Bearer ${cfg.apiKey}`;
  return out;
}

/** What the server said was wrong, in one line. */
async function problem(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  if (res.status === 401 || res.status === 403) {
    return "The speech server refused the API key.";
  }
  let detail = text;
  try {
    const json = JSON.parse(text);
    const found = json.error?.message ?? json.detail?.message ?? json.detail;
    detail = typeof found === "string" ? found : JSON.stringify(found ?? json);
  } catch {}
  detail = detail.replace(/\s+/g, " ").trim().slice(0, 300);
  return `The speech server answered ${res.status}${detail ? `: ${detail}` : "."}`;
}

/** Which of the two this really is, or null if there's no sound in it that
 *  a browser could play. Servers may ignore the format asked for, and some
 *  answer an error with status 200. Raw samples often start with ff ff, which
 *  looks a lot like an MP3, so this checks for whole frames. */
export function audioType(data: Uint8Array): AudioType | null {
  if (String.fromCharCode(...data.subarray(0, 4)) === "RIFF") {
    return wavChunks(data).sound.length ? "wav" : null;
  }
  const at = afterTag(data);
  const first = mp3FrameLength(data, at);
  if (!first) return null;
  const next = at + first;
  return next >= data.length || mp3FrameLength(data, next) ? "mp3" : null;
}

/** The samples per second of raw 16-bit sound, or null if it isn't that. */
function rawRate(contentType: string | null): number | null {
  if (!/^audio\/(pcm|l16|x-raw)\b/i.test(contentType ?? "")) return null;
  return Number(contentType?.match(/rate=(\d+)/i)?.[1]) || 24_000;
}

async function requestSpeech(
  cfg: SpeechConfig,
  text: string,
  voice: string,
  format: Format,
  signal: AbortSignal,
  doFetch: Fetch,
): Promise<Response> {
  if (cfg.service === "elevenlabs") {
    return await doFetch(
      `${cfg.baseUrl}/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: headers(cfg),
        body: JSON.stringify({ text, model_id: cfg.model }),
        signal,
      },
    );
  }
  return await doFetch(`${cfg.baseUrl}/audio/speech`, {
    method: "POST",
    headers: headers(cfg),
    body: JSON.stringify({
      model: cfg.model,
      input: text,
      voice,
      response_format: format,
    }),
    signal,
  });
}

/** Say something. `prefer` keeps the parts of one recording alike. */
export async function speak(
  cfg: SpeechConfig,
  text: string,
  voice: string,
  opts: { signal?: AbortSignal; fetch?: Fetch; prefer?: AudioType } = {},
): Promise<{ data: Uint8Array<ArrayBuffer>; type: AudioType }> {
  const doFetch: Fetch = opts.fetch ?? ((url, init) => fetch(url, init));
  const input = text.slice(0, MAX_CHARS);
  let format: Format = opts.prefer ?? "mp3";
  /** Whether there's another format to ask for. */
  const nextFormat = (): boolean => {
    const next = FORMATS[FORMATS.indexOf(format) + 1];
    if (!next || cfg.service !== "openai") return false;
    format = next;
    return true;
  };
  for (let attempt = 0; ; attempt++) {
    const signal = AbortSignal.any([
      ...(opts.signal ? [opts.signal] : []),
      AbortSignal.timeout(TIMEOUT_MS),
    ]);
    const res = await requestSpeech(cfg, input, voice, format, signal, doFetch);
    if (res.ok) {
      const data = new Uint8Array(await res.arrayBuffer());
      const sent = res.headers.get("content-type");
      const type = audioType(data);
      const rate = type ? null : rawRate(sent);
      if (rate && data.length > 1) {
        return { data: toWav(data, rate), type: "wav" };
      }
      if (!type) {
        log.warn("speech server sent nothing playable", {
          asked: format,
          type: sent,
          bytes: data.length,
          start: Buffer.from(data.subarray(0, 16)).toString("hex"),
        });
        if (nextFormat()) continue;
        throw new Error(
          "The speech server didn't send sound that can be played. If it was still loading the model, try again in a moment.",
        );
      }
      return { data, type };
    }
    const busy = res.status === 429 || res.status >= 500;
    const message = await problem(res);
    if (!busy && /format|mp3|wav/i.test(message) && nextFormat()) continue;
    if (!busy || attempt >= 2) throw new Error(message);
    log.info("speech server is busy, trying again", { status: res.status });
    await Bun.sleep(1500 * (attempt + 1));
    opts.signal?.throwIfAborted();
  }
}

export interface Voice {
  id: string;
  name: string;
}

export interface Offer {
  models: string[];
  voices: Voice[];
  /** For servers where every model has voices of its own. */
  voicesByModel?: Record<string, Voice[]>;
}

/** What the server offers. Lists are empty when it doesn't say; plenty of
 *  compatible servers only have the speech endpoint itself. */
export async function explore(
  cfg: Pick<SpeechConfig, "service" | "baseUrl" | "apiKey">,
  doFetch: Fetch,
): Promise<Offer> {
  const get = async (path: string): Promise<unknown> => {
    const res = await doFetch(`${cfg.baseUrl}${path}`, {
      headers: headers(cfg),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error(await problem(res));
    }
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  };

  if (cfg.service === "elevenlabs") {
    const [models, voices] = await Promise.all([
      get("/v1/models"),
      get("/v2/voices?page_size=100"),
    ]);
    return {
      models: entries(models)
        .filter((m) => m.can_do_text_to_speech !== false)
        .map((m) => String(m.model_id ?? ""))
        .filter(Boolean),
      voices: toVoices(voices),
    };
  }
  const [models, voices, catalog] = await Promise.all([
    get("/models"),
    get("/audio/voices"),
    // Only OpenRouter has this one, so what others make of it doesn't matter.
    get("/audio/speech/models").catch(() => null),
  ]);
  const byModel = toCatalog(catalog);
  if (byModel) {
    return {
      models: Object.keys(byModel).sort(),
      voices: [],
      voicesByModel: byModel,
    };
  }
  const found = toVoices(voices);
  const isOpenAI = new URL(cfg.baseUrl).hostname === "api.openai.com";
  const ids = entries(models)
    .map((m) => String(m.id ?? ""))
    .filter(Boolean);
  // A server for everything lists its chat models as well.
  const speechy = ids.filter((m) =>
    /tts|speech|voice|kokoro|piper|orpheus|bark|xtts/i.test(m),
  );
  return {
    models: (speechy.length ? speechy : ids).sort(),
    voices:
      found.length || !isOpenAI
        ? found
        : OPENAI_VOICES.map((id) => ({ id, name: id })),
  };
}

type Entry = Record<string, unknown>;

/** The list in an answer, bare or under a well-known name. */
function entries(json: unknown): Entry[] {
  const o = (json ?? {}) as Entry;
  const found = [json, o.data, o.voices, o.models].find(Array.isArray) ?? [];
  return (found as unknown[]).map((x) =>
    typeof x === "string" ? { id: x } : ((x ?? {}) as Entry),
  );
}

export function toVoices(json: unknown): Voice[] {
  return entries(json)
    .map((v) => {
      const id = String(v.voice_id ?? v.id ?? v.name ?? "");
      return { id, name: String(v.name ?? id) };
    })
    .filter((v) => v.id)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** OpenRouter's list of speech models, each with its voices. */
export function toCatalog(json: unknown): Record<string, Voice[]> | null {
  const out: Record<string, Voice[]> = {};
  for (const model of entries(json)) {
    const kinds = model.output_modalities;
    if (!model.id || !Array.isArray(kinds)) continue;
    const params = kinds.find((k) => k?.type === "speech")
      ?.supported_parameters as
      | Record<string, { values?: unknown }>
      | undefined;
    if (!params) continue;
    out[String(model.id)] = toVoices(params.voice?.values);
  }
  return Object.keys(out).length ? out : null;
}

// ---------------------------------------------------------------- joining

/** One file out of the parts of a recording. */
export function joinAudio(parts: Uint8Array[], type: AudioType): Uint8Array {
  return type === "wav" ? joinWav(parts) : concat(parts.map(mp3Frames));
}

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const BITRATES = {
  // Layer III, kbit/s by index: MPEG 1, then MPEG 2 and 2.5.
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const RATES = [44100, 48000, 32000];

/** Where the sound starts, after the title and such. */
function afterTag(data: Uint8Array): number {
  if (String.fromCharCode(...data.subarray(0, 3)) !== "ID3") return 0;
  const size = data
    .subarray(6, 10)
    .reduce((n, byte) => (n << 7) | (byte & 0x7f), 0);
  return 10 + size;
}

/** How long the MP3 frame that starts here is; 0 if none does. */
function mp3FrameLength(data: Uint8Array, at: number): number {
  const [a, b, c] = data.subarray(at, at + 3);
  if (a !== 0xff || (b & 0xe0) !== 0xe0) return 0;
  const version = (b >> 3) & 3; // 3: MPEG 1, 2: MPEG 2, 0: MPEG 2.5
  const layer3 = ((b >> 1) & 3) === 1;
  if (version === 1 || !layer3) return 0;
  const mpeg1 = version === 3;
  const bitrate = BITRATES[mpeg1 ? 1 : 2][c >> 4];
  const rate = RATES[(c >> 2) & 3] / (mpeg1 ? 1 : version === 2 ? 2 : 4);
  if (!bitrate || !rate) return 0;
  return (
    Math.floor(((mpeg1 ? 144_000 : 72_000) * bitrate) / rate) + ((c >> 1) & 1)
  );
}

/** How long it takes to play. */
export function soundSeconds(data: Uint8Array, type: AudioType): number {
  if (type === "wav") {
    const { fmt, sound } = wavChunks(data);
    if (fmt.length < 12) return 0;
    const view = new DataView(fmt.buffer, fmt.byteOffset, fmt.byteLength);
    return sound.length / view.getUint32(8, true);
  }
  const frames = mp3Frames(data);
  let seconds = 0;
  let at = 0;
  for (;;) {
    const length = mp3FrameLength(frames, at);
    if (!length) return seconds;
    const version = (frames[at + 1] >> 3) & 3;
    const rate =
      RATES[(frames[at + 2] >> 2) & 3] / (version === 3 ? 1 : version ? 2 : 4);
    seconds += (version === 3 ? 1152 : 576) / rate;
    at += length;
  }
}

/** An MP3 without its tag and without the frame that states its length;
 *  players would take the first part's length for the whole. */
export function mp3Frames(data: Uint8Array): Uint8Array {
  const at = afterTag(data);
  const length = mp3FrameLength(data, at);
  const frame = String.fromCharCode(
    ...data.subarray(at, at + Math.min(length, 200)),
  );
  return data.subarray(/Xing|Info|VBRI/.test(frame) ? at + length : at);
}

/** The "fmt " and "data" chunks of a WAV file. */
function wavChunks(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let fmt: Uint8Array = new Uint8Array();
  let sound: Uint8Array = new Uint8Array();
  let at = 12;
  while (at + 8 <= data.length) {
    const name = String.fromCharCode(...data.subarray(at, at + 4));
    // Streaming servers put a nonsense length on the last chunk;
    // subarray() stops at the end.
    const size = view.getUint32(at + 4, true);
    const body = data.subarray(at + 8, at + 8 + size);
    if (name === "fmt ") fmt = body;
    if (name === "data") {
      // Or none at all.
      sound = size ? body : data.subarray(at + 8);
      break;
    }
    at += 8 + size + (size % 2);
  }
  return { fmt, sound };
}

function joinWav(parts: Uint8Array[]): Uint8Array {
  const chunks = parts.map(wavChunks);
  return wavFile(chunks[0].fmt, concat(chunks.map((c) => c.sound)));
}

/** Raw samples, 16 bits and one channel, as a file. */
function toWav(sound: Uint8Array, rate: number): Uint8Array<ArrayBuffer> {
  const fmt = new Uint8Array(16);
  const view = new DataView(fmt.buffer);
  view.setUint16(0, 1, true); // PCM
  view.setUint16(2, 1, true); // channels
  view.setUint32(4, rate, true);
  view.setUint32(8, rate * 2, true);
  view.setUint16(12, 2, true);
  view.setUint16(14, 16, true);
  return wavFile(fmt, sound.subarray(0, sound.length & ~1));
}

function wavFile(fmt: Uint8Array, sound: Uint8Array): Uint8Array<ArrayBuffer> {
  const head = new Uint8Array(20 + fmt.length + 8);
  const view = new DataView(head.buffer);
  const write = (at: number, s: string) =>
    [...s].forEach((c, i) => {
      head[at + i] = c.charCodeAt(0);
    });
  write(0, "RIFF");
  view.setUint32(4, head.length - 8 + sound.length, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, fmt.length, true);
  head.set(fmt, 20);
  write(20 + fmt.length, "data");
  view.setUint32(24 + fmt.length, sound.length, true);
  return concat([head, sound]);
}
