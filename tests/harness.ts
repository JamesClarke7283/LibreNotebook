// Boots a real server on a free port with its own empty data directory,
// and a stand-in for an OpenAI-compatible model server.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const MAIN = join(import.meta.dir, "../src/server/main.ts");

export async function freePort(): Promise<number> {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = probe;
  await probe.stop(true);
  return port!;
}

export interface TestServer {
  url: string;
  port: number;
  dataDir: string;
  /** Stop answering, until restart(). */
  pause(): Promise<void>;
  /** Restart on the same data, optionally with different variables. */
  restart(env?: Record<string, string>): Promise<void>;
  stop(): Promise<void>;
}

export async function startServer(
  env: Record<string, string> = {},
  prepare?: (dataDir: string) => Promise<void>,
): Promise<TestServer> {
  const dataDir = await mkdtemp(join(tmpdir(), "ln-test-"));
  await prepare?.(dataDir);
  // PORT: "" means the port comes from the prepared server.json.
  const port: number =
    env.PORT === ""
      ? (await Bun.file(join(dataDir, "server.json")).json()).port
      : await freePort();
  const url = `http://127.0.0.1:${port}`;
  let child: Bun.Subprocess | null = null;

  const boot = async (extra: Record<string, string>) => {
    child = Bun.spawn([process.execPath, MAIN], {
      // Away from the checkout, so a developer's .env stays out of it.
      cwd: dataDir,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: dataDir,
        LOG_FILE: "0",
        LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? "CRITICAL",
        LIBRENOTEBOOK_DATA_DIR: dataDir,
        PORT: String(port),
        ...extra,
      },
      stdout: "inherit",
      stderr: "inherit",
    });
    await waitFor(
      () =>
        fetch(`${url}/api/health`).then(
          (r) => r.ok,
          () => false,
        ),
      "the server to start",
    );
  };
  const kill = async () => {
    child?.kill("SIGKILL");
    await child?.exited;
  };

  await boot(env);
  return {
    url,
    port,
    dataDir,
    pause: kill,
    async restart(next = env) {
      await kill();
      await boot(next);
    },
    async stop() {
      await kill();
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}

export async function waitFor<T>(
  check: () => Promise<T> | T,
  what: string,
  timeoutMs = 15_000,
): Promise<NonNullable<T>> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await Bun.sleep(50);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

// ---------------------------------------------------------------- requests

export const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});

/** A browser-like client that remembers cookies. */
export function client(base: string) {
  const jar = new Map<string, string>();
  return async (path: string, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers);
    if (jar.size > 0) {
      headers.set("cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
    }
    headers.set("origin", base);
    const res = await fetch(base + path, { ...init, headers });
    for (const line of res.headers.getSetCookie()) {
      const [, name, value] = line.match(/^([^=]+)=([^;]*)/) ?? [];
      if (!name) continue;
      if (value && !/max-age=0/i.test(line)) jar.set(name, value);
      else jar.delete(name);
    }
    return res;
  };
}

// ---------------------------------------------------------------- models

export interface MockModels {
  url: string;
  /** Bodies of every chat request, newest last. */
  chats: Array<{ messages: Array<{ role: string; content: unknown }> }>;
  /** Authorization headers seen. */
  keys: Array<string | null>;
  /** Bodies of every speech request, newest last. */
  speeches: Array<{ input: string; voice: string; response_format: string }>;
  /** What it says; change it to make it say something else. */
  says: typeof SAYS;
  /** Speech models with voices of their own, listed like OpenRouter does. */
  catalog: Record<string, string[]> | null;
  /** Make the speech server answer with this status. */
  speechStatus: number;
  /** Pause between words, in milliseconds. */
  pace: number;
  settings: { llm: object; embedding: object };
  speech: { service: string; model: string; baseUrl: string; voices: string[] };
  stop(): Promise<void>;
}

export const MOCK_ANSWER =
  'Cats sleep a lot. The source says "cats sleep for most of the day" [1].';

/** Words hashed into a small vector: similar texts end up close. */
function embed(text: string): number[] {
  const v = new Array(64).fill(0);
  for (const w of text.toLowerCase().match(/\w+/g) ?? []) {
    v[Number(Bun.hash(w) % 64n)] += 1;
  }
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}

const SAYS = {
  overview: [
    "These notes describe **how cats rest**. They cover daily sleep and naps.",
    "",
    "Suggested questions:",
    "Q: How long do cats sleep?",
    "Q: Why do cats nap?",
    "Q: When are cats most active?",
  ].join("\n"),
  diagram: "```mermaid\nflowchart LR\n  A[Cats] --> B[Sleep]\n```",
  better:
    "```mermaid\nflowchart LR\n  A[Cats] --> B[Sleep all day]\n```\nDONE: yes",
  answer: MOCK_ANSWER,
  report:
    "# How cats rest\n\nCats sleep for **most of the day** (Cats).\n\n- Naps are short\n- Dusk is busy\n",
  audio: JSON.stringify({
    title: "Why cats nap",
    lines: [
      { speaker: 1, text: "Cats sleep for most of the day." },
      { speaker: 2, text: "Why is that?" },
      { speaker: 1, text: "Hunting takes short bursts of energy." },
    ],
  }),
  plan: JSON.stringify({
    title: "All about cats",
    parts: [
      { title: "Sleep", about: "How long and when." },
      { title: "Hunting", about: "Dusk and dawn." },
    ],
  }),
  slides: JSON.stringify({
    title: "Cats at rest",
    slides: [
      {
        title: "Most of the day",
        points: ["Sleep comes in naps", "Naps are short"],
        narration: "Cats sleep for most of the day.",
      },
      {
        title: "Busy at dusk",
        points: ["Dawn and dusk are for hunting"],
        narration: "They wake up when the light fades.",
      },
    ],
  }),
  mindmap: JSON.stringify({
    title: "Cats",
    children: [
      { title: "Sleep", children: [{ title: "Naps" }, { title: "Nights" }] },
      { title: "Hunting", children: [{ title: "Dawn" }, { title: "Dusk" }] },
    ],
  }),
  flashcards: `Here you go:\n\`\`\`json\n${JSON.stringify({
    title: "Cat facts",
    cards: [
      { front: "How long do cats sleep?", back: "Most of the day." },
      { front: "When do cats hunt?", back: "At dawn and dusk." },
    ],
  })}\n\`\`\``,
  quiz: JSON.stringify({
    title: "Cat quiz",
    questions: [
      {
        question: "How long do cats sleep?",
        answer: "Most of the day",
        wrong: ["One hour", "Never", "Only at night"],
        explanation: "The source says so.",
      },
      {
        question: "When do cats hunt?",
        answer: "At dawn and dusk",
        wrong: ["At noon", "At midnight", "On Sundays"],
        explanation: "That's when prey is out.",
      },
    ],
  }),
  table: JSON.stringify({
    title: "Cats by hour",
    columns: ["Time", "Activity"],
    rows: [
      ["Noon", "Sleeping"],
      ["Dusk", "Hunting, mostly"],
    ],
  }),
};

/** What each kind of Studio prompt says and no other does. */
const STUDIO_PROMPTS = [
  [/^Plan a conversation/, "plan"],
  [/^Write the script of a conversation/, "audio"],
  [/^Write a (narrated presentation|slide deck)/, "slides"],
  [/^Draw up a mind map/, "mindmap"],
  [/^Write \d+ flashcards/, "flashcards"],
  [/^Write \d+ multiple choice/, "quiz"],
  [/^Put the facts/, "table"],
  [/in Markdown\. Start with a level 1 heading/, "report"],
] as const;

/** A picture of one grey, as PNG. */
export function png(width: number, height: number): Uint8Array<ArrayBuffer> {
  const chunk = (name: string, data: Uint8Array) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(name, 4, "latin1");
    out.set(data, 8);
    out.writeUInt32BE(
      Bun.hash.crc32(out.subarray(4, 8 + data.length)),
      8 + data.length,
    );
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8; // bits, and greyscale
  return new Uint8Array(
    Buffer.concat([
      Buffer.from("89504e470d0a1a0a", "hex"),
      chunk("IHDR", head),
      chunk("IDAT", deflateSync(Buffer.alloc((width + 1) * height))),
      chunk("IEND", new Uint8Array()),
    ]),
  );
}

/** A quarter of a second of a quiet tone, as WAV. */
export function tone(seconds = 0.25): Uint8Array<ArrayBuffer> {
  const rate = 8000;
  const samples = Math.round(rate * seconds);
  const out = Buffer.alloc(44 + samples * 2);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + samples * 2, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    out.writeInt16LE(Math.sin(i / 3) * 2000, 44 + i * 2);
  }
  return new Uint8Array(out);
}

function reply(
  messages: MockModels["chats"][number]["messages"],
  says: MockModels["says"],
): string {
  const system = String(messages[0]?.content ?? "");
  if (system.includes("Suggested questions")) return says.overview;
  if (system.includes("infographic designer")) return says.diagram;
  if (system.includes("reviewing your own infographic")) return says.better;
  const studio = STUDIO_PROMPTS.find(([pattern]) => pattern.test(system));
  return says[studio?.[1] ?? "answer"];
}

export async function startMockModels(): Promise<MockModels> {
  const chats: MockModels["chats"] = [];
  const keys: MockModels["keys"] = [];
  const speeches: MockModels["speeches"] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const { pathname } = new URL(req.url);
      keys.push(req.headers.get("authorization"));
      if (pathname === "/v1/models") {
        return Response.json({
          data: [{ id: "mock-chat" }, { id: "mock-embed" }, { id: "mock-tts" }],
        });
      }
      if (pathname === "/v1/audio/speech/models" && mock.catalog) {
        return Response.json({
          data: Object.entries(mock.catalog).map(([id, values]) => ({
            id,
            output_modalities: [
              {
                type: "speech",
                supported_parameters: {
                  voice: { type: "enum", values },
                  response_format: { type: "enum", values: ["mp3", "wav"] },
                },
              },
            ],
          })),
        });
      }
      if (pathname === "/v1/audio/voices") {
        return Response.json({ voices: [{ id: "af_bella" }, "am_michael"] });
      }
      if (pathname === "/v1/audio/speech") {
        const body = (await req.json()) as MockModels["speeches"][number];
        speeches.push(body);
        if (mock.speechStatus !== 200) {
          return Response.json(
            { error: { message: "No such voice" } },
            { status: mock.speechStatus },
          );
        }
        // Like many small servers, this one only does WAV.
        if (body.response_format !== "wav") {
          return Response.json(
            { detail: "Unsupported response_format: mp3" },
            { status: 400 },
          );
        }
        await Bun.sleep(mock.pace);
        return new Response(tone());
      }
      if (pathname === "/v1/embeddings") {
        const { input, encoding_format } = (await req.json()) as {
          input: string | string[];
          encoding_format?: string;
        };
        return Response.json({
          object: "list",
          model: "mock-embed",
          data: [input].flat().map((text, index) => {
            const vector = embed(text);
            return {
              object: "embedding",
              index,
              embedding:
                encoding_format === "base64"
                  ? Buffer.from(new Float32Array(vector).buffer).toString(
                      "base64",
                    )
                  : vector,
            };
          }),
          usage: { prompt_tokens: 1, total_tokens: 1 },
        });
      }
      if (pathname === "/v1/chat/completions") {
        const body = (await req.json()) as MockModels["chats"][number];
        chats.push(body);
        const words = reply(body.messages, mock.says).split(/(?<=\s)/);
        const chunk = (delta: object, finish: string | null = null) =>
          `data: ${JSON.stringify({
            id: "c",
            object: "chat.completion.chunk",
            created: 0,
            model: "mock-chat",
            choices: [{ index: 0, delta, finish_reason: finish }],
          })}\n\n`;
        const stream = async function* () {
          yield chunk({ role: "assistant", content: "" });
          for (const w of words) {
            yield chunk({ content: w });
            await Bun.sleep(mock.pace);
          }
          yield chunk({}, "stop");
          yield "data: [DONE]\n\n";
        };
        // Bun takes a generator as a body; the DOM types don't know that.
        return new Response(stream() as unknown as ReadableStream, {
          headers: { "Content-Type": "text/event-stream" },
        });
      }
      return new Response("Not found", { status: 404 });
    },
  });
  const url = `http://127.0.0.1:${server.port}/v1`;
  const mock: MockModels = {
    url,
    chats,
    keys,
    speeches,
    catalog: null,
    speechStatus: 200,
    says: { ...SAYS },
    pace: 2,
    settings: {
      llm: {
        provider: "openai",
        baseUrl: url,
        apiKey: "sk-mock",
        model: "mock-chat",
        hasVision: true,
      },
      embedding: { provider: "openai", baseUrl: url, model: "mock-embed" },
    },
    speech: {
      service: "openai",
      baseUrl: url,
      model: "mock-tts",
      voices: ["af_bella", "am_michael"],
    },
    stop: () => server.stop(true),
  };
  return mock;
}
