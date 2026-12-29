// Everything the Studio makes, with and without a speech server.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type {
  Bootstrap,
  Notebook,
  SpeechView,
  StudioItem,
  StudioItemKind,
} from "../../src/lib/types.ts";
import {
  json,
  type MockModels,
  png,
  startMockModels,
  startServer,
  type TestServer,
  waitFor,
} from "../harness.ts";

let server: TestServer;
let models: MockModels;
let nb = "";

const api = (path: string, init?: RequestInit) =>
  fetch(server.url + path, init);
const studio = (path = "", init?: RequestInit) =>
  api(`/api/notebooks/${nb}/studio${path}`, init);

beforeAll(async () => {
  models = await startMockModels();
  server = await startServer();
  await api("/api/settings", json("POST", models.settings));
  const res = await api("/api/notebooks", json("POST", { title: "Cats" }));
  nb = ((await res.json()) as Notebook).id;
});
afterAll(async () => {
  await server?.stop();
  await models?.stop();
});

const OPTIONS = { language: "English", length: "short", description: "" };

async function done(sid: string): Promise<StudioItem> {
  return await waitFor(async () => {
    const item = (await (await studio(`/${sid}`)).json()) as StudioItem;
    return item.status === "generating" ? null : item;
  }, "the item to be made");
}

async function make(
  kind: StudioItemKind,
  options: object = {},
): Promise<StudioItem> {
  const res = await studio("", json("POST", { kind, ...OPTIONS, ...options }));
  expect(res.status).toBe(202);
  return await done(((await res.json()) as StudioItem).id);
}

test("nothing can be made without a source", async () => {
  const res = await studio("", json("POST", { kind: "quiz", ...OPTIONS }));
  expect(res.status).toBe(409);
});

describe("with a source", () => {
  beforeAll(async () => {
    await api(
      `/api/notebooks/${nb}/sources`,
      json("POST", {
        kind: "text",
        name: "Cat facts",
        content: "Cats sleep for most of the day. They hunt at dusk.",
      }),
    );
  });

  test("a report, in the language and about the thing asked for", async () => {
    const item = await make("report", {
      format: "faq",
      language: "Dutch",
      description: "Naps only",
    });
    expect(item).toMatchObject({
      status: "ready",
      title: "How cats rest",
      options: { format: "faq", language: "Dutch" },
      content: { kind: "report" },
    });
    const prompt = String(models.chats.at(-1)?.messages[0].content);
    expect(prompt).toContain("frequently asked questions");
    expect(prompt).toContain("Write everything in Dutch.");
    expect(prompt).toContain("Naps only");
  });

  test("flashcards, a quiz, slides, a mind map and a table", async () => {
    const cards = await make("flashcards");
    expect(cards.content).toMatchObject({
      cards: [{ front: "How long do cats sleep?" }, {}],
    });
    const quiz = await make("quiz");
    if (quiz.content?.kind !== "quiz") throw new Error("not a quiz");
    const q = quiz.content.questions[0];
    expect(q.options).toHaveLength(4);
    expect(q.options[q.answer]).toBe("Most of the day");
    expect((await make("slides")).content).toMatchObject({
      slides: [{ title: "Most of the day" }, {}],
    });
    expect((await make("mindmap")).mermaid).toStartWith("mindmap\n");
    expect((await make("table")).content).toMatchObject({
      columns: ["Time", "Activity"],
      rows: [
        ["Noon", "Sleeping"],
        ["Dusk", "Hunting, mostly"],
      ],
    });
  });

  test("a model that can't get it right is asked twice, then fails", async () => {
    const before = models.chats.length;
    const good = models.says.quiz;
    models.says.quiz = "I'd rather not.";
    const item = await make("quiz");
    models.says.quiz = good;
    expect(item.status).toBe("failed");
    expect(item.error).toContain("twice");
    expect(models.chats.length - before).toBe(2);
    // What was asked for is kept, so it can be tried again.
    expect(item.options).toMatchObject({ length: "short" });
  });

  test("unknown kinds and lengths are refused", async () => {
    for (const body of [
      { kind: "poem", ...OPTIONS },
      { kind: "infographic", ...OPTIONS },
      { kind: "quiz", ...OPTIONS, length: "endless" },
    ]) {
      expect((await studio("", json("POST", body))).status).toBe(400);
    }
  });

  test("without a speech server audio is a script for the browser", async () => {
    const item = await make("audio");
    expect(item.recording).toBeUndefined();
    expect(item.content).toMatchObject({
      lines: [{ speaker: 0 }, { speaker: 1 }, { speaker: 0 }],
    });
    expect((await studio(`/${item.id}/audio/0`)).status).toBe(404);
    const again = await studio(`/${item.id}/record`, json("POST"));
    expect(again.status).toBe(412);
  });
});

describe("speech server", () => {
  test("lists what an OpenAI-compatible server offers", async () => {
    const res = await api(
      "/api/speech/test",
      json("POST", { ...models.speech, apiKey: "sk-voice" }),
    );
    expect(await res.json()).toEqual({
      ok: true,
      models: ["mock-tts"],
      voices: [
        { id: "af_bella", name: "af_bella" },
        { id: "am_michael", name: "am_michael" },
      ],
    });
    expect(models.keys.at(-1)).toBe("Bearer sk-voice");
  });

  test("is saved without ever showing the key", async () => {
    const res = await api(
      "/api/speech",
      json("POST", { ...models.speech, apiKey: "sk-voice" }),
    );
    expect(res.status).toBe(200);
    const text = await (await api("/api/speech")).text();
    expect(text).not.toContain("sk-voice");
    expect((JSON.parse(text) as SpeechView).speech?.hasApiKey).toBeTrue();
    const boot = (await (await api("/api/bootstrap")).json()) as Bootstrap;
    expect(boot.speech).toBeTrue();
  });

  test("a blank key keeps the saved one, but not for another address", async () => {
    await api("/api/speech", json("POST", models.speech));
    await api("/api/speech/test", json("POST", models.speech));
    expect(models.keys.at(-1)).toBe("Bearer sk-voice");
    const elsewhere = models.speech.baseUrl.replace("127.0.0.1", "localhost");
    await api(
      "/api/speech/test",
      json("POST", { ...models.speech, baseUrl: elsewhere }),
    );
    expect(models.keys.at(-1)).toBeNull();
  });

  test("changing the models leaves it alone", async () => {
    await api("/api/settings", json("POST", models.settings));
    const view = (await (await api("/api/speech")).json()) as SpeechView;
    expect(view.speech?.model).toBe("mock-tts");
  });

  test("plays a sample, from a server that only does WAV", async () => {
    const res = await api("/api/speech/sample", json("POST", { voice: 1 }));
    expect(res.headers.get("content-type")).toBe("audio/wav");
    expect(models.speeches.at(-1)).toMatchObject({
      voice: "am_michael",
      response_format: "wav",
    });
  });

  test("audio is recorded with both voices and downloads as one file", async () => {
    models.speeches.length = 0;
    const item = await make("audio");
    expect(item.recording).toEqual({ parts: 3, type: "wav", seconds: 1 });
    expect(item.step).toBeUndefined();
    const heard = models.speeches.filter((s) => s.response_format === "wav");
    expect(heard.map((s) => s.voice)).toEqual([
      "af_bella",
      "am_michael",
      "af_bella",
    ]);
    const part = await (await studio(`/${item.id}/audio/2`)).bytes();
    const whole = await (await studio(`/${item.id}/audio`)).bytes();
    expect(whole.length - 44).toBe(3 * (part.length - 44));
    expect((await studio(`/${item.id}/audio/3`)).status).toBe(404);

    await studio(`/${item.id}`, json("DELETE"));
    const files = await readdir(
      join(server.dataDir, "notebooks", nb, "studio"),
    );
    expect(files.filter((f) => f.startsWith(item.id))).toEqual([]);
  });

  test("long audio is planned first, then written in parts", async () => {
    const before = models.chats.length;
    const item = await make("audio", { length: "long" });
    expect(item).toMatchObject({ status: "ready", title: "All about cats" });
    const asked = models.chats
      .slice(before)
      .map((c) => String(c.messages[0].content));
    expect(asked[0]).toContain("It lasts 60 minutes and has exactly 12 parts");
    expect(asked[1]).toContain("part 1 of 2");
    expect(asked.at(-1)).toContain("part 2 of 2");
  });

  test.skipIf(!Bun.which("ffmpeg"))(
    "video narration is recorded too, and becomes an MP4",
    async () => {
      const item = await make("video");
      expect(item.recording?.parts).toBe(2);
      const send = (...pictures: Uint8Array<ArrayBuffer>[]) => {
        const body = new FormData();
        for (const p of pictures) body.append("slide", new Blob([p]), "s.png");
        return studio(`/${item.id}/video`, { method: "POST", body });
      };
      const slide = png(1920, 1080);
      const res = await send(slide, slide);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("video/mp4");
      const mp4 = Buffer.from(await res.bytes()).toString("latin1");
      expect(mp4.slice(4, 8)).toBe("ftyp");
      expect(mp4).toContain("avc1"); // H.264
      expect(mp4).toContain("mp4a"); // AAC

      // ffmpeg would open whatever it's given.
      const list = new TextEncoder().encode("#EXTM3U\nhttp://127.0.0.1/");
      for (const wrong of [[slide], [slide, png(10, 10)], [slide, list]]) {
        expect((await send(...wrong)).status).toBe(400);
      }
    },
  );

  test("a speech server that fails doesn't cost you the script", async () => {
    models.speechStatus = 404;
    const item = await make("audio");
    expect(item.status).toBe("ready");
    expect(item.recording).toBeUndefined();
    expect(item.recordingError).toContain("No such voice");

    models.speechStatus = 200;
    const res = await studio(`/${item.id}/record`, json("POST"));
    expect(res.status).toBe(202);
    const again = await done(item.id);
    expect(again.recording?.parts).toBe(3);
    expect(again.recordingError).toBeUndefined();
  });

  test("the environment can set it, and then it's locked", async () => {
    await server.restart({
      SPEECH_BASE_URL: `${models.speech.baseUrl}/`,
      SPEECH_MODEL: "from-env",
      SPEECH_VOICES: "one, two",
    });
    const view = (await (await api("/api/speech")).json()) as SpeechView;
    expect(view.locked).toBeTrue();
    expect(view.speech).toMatchObject({
      model: "from-env",
      voices: ["one", "two"],
      baseUrl: models.speech.baseUrl,
    });
    const res = await api("/api/speech", json("POST", models.speech));
    expect(res.status).toBe(409);
    await server.restart();
  });

  test("removing it goes back to the browser's voices", async () => {
    await api("/api/speech", json("DELETE"));
    const view = (await (await api("/api/speech")).json()) as SpeechView;
    expect(view.speech).toBeNull();
  });
});
