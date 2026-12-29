import { describe, expect, test } from "bun:test";
import {
  audioType,
  joinAudio,
  mp3Frames,
  soundSeconds,
  speak,
  toCatalog,
  toVoices,
} from "../../src/lib/speech.ts";
import type { SpeechConfig } from "../../src/lib/types.ts";
import { knownVoices, voiceName } from "../../src/web/settings/voices.ts";
import { tone } from "../harness.ts";

test("recognises what a server sent back", () => {
  expect(audioType(tone())).toBe("wav");
  expect(audioType(tone().subarray(0, 44))).toBeNull(); // no sound in it
  // Raw samples can start like an MP3, and browsers refuse them as one.
  expect(audioType(new Uint8Array(2000).fill(0xff))).toBeNull();
  expect(audioType(new TextEncoder().encode('{"error"'))).toBeNull();
});

test("WAV files join into one with the right length", () => {
  const [a, b] = [tone(0.1), tone(0.2)];
  const joined = joinAudio([a, b], "wav");
  const view = new DataView(joined.buffer, joined.byteOffset);
  expect(joined.length).toBe(a.length + b.length - 44);
  expect(view.getUint32(4, true)).toBe(joined.length - 8);
  expect(view.getUint32(40, true)).toBe(joined.length - 44);
});

describe("MP3 files", () => {
  // MPEG 1 layer III, 128 kbit/s, 44.1 kHz: 417 bytes a frame.
  const frame = (content = "") => {
    const f = new Uint8Array(417);
    f.set([0xff, 0xfb, 0x90, 0]);
    f.set(new TextEncoder().encode(content), 36);
    return f;
  };
  const tag = Uint8Array.of(0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 3, 1, 2, 3);
  const join = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));

  test("are recognised by their frames", () => {
    expect(audioType(join(tag, frame(), frame()))).toBe("mp3");
    expect(audioType(frame())).toBe("mp3");
    expect(audioType(tag)).toBeNull(); // no sound in it
    expect(audioType(join(frame(), tag))).toBeNull();
  });

  test("lose their tag and the frame that says how long they are", () => {
    // Left in, players would stop after the first part.
    expect(mp3Frames(join(tag, frame("Xing"), frame()))).toEqual(frame());
    expect(mp3Frames(join(tag, frame()))).toEqual(frame());
    expect(
      joinAudio([join(tag, frame("Info"), frame()), frame()], "mp3"),
    ).toEqual(join(frame(), frame()));
  });
});

test("voices, however a server lists them", () => {
  const two = [
    { id: "a", name: "a" },
    { id: "b", name: "b" },
  ];
  expect(toVoices({ voices: ["b", "a"] })).toEqual(two);
  expect(toVoices({ data: [{ id: "b" }, { id: "a" }] })).toEqual(two);
  expect(toVoices({ voices: [{ voice_id: "x1", name: "Rachel" }] })).toEqual([
    { id: "x1", name: "Rachel" },
  ]);
  expect(toVoices({ error: "no" })).toEqual([]);
});

test("speech models with voices of their own, as OpenRouter lists them", () => {
  const model = (id: string, formats: string[], voice: object) => ({
    id,
    output_modalities: [
      {
        type: "speech",
        supported_parameters: {
          voice,
          response_format: { type: "enum", values: formats },
        },
      },
    ],
  });
  expect(
    toCatalog({
      data: [
        model("a/kokoro", ["mp3", "pcm"], { type: "enum", values: ["b", "a"] }),
        model("a/any-voice", ["pcm", "wav"], { type: "unknown" }),
      ],
    }),
  ).toEqual({
    "a/kokoro": [
      { id: "a", name: "a" },
      { id: "b", name: "b" },
    ],
    "a/any-voice": [],
  });
  // Any other server's answer to that address.
  expect(toCatalog(null)).toBeNull();
  expect(toCatalog({ data: [{ id: "tts-1" }] })).toBeNull();
});

describe("what a server answers with", () => {
  const cfg: SpeechConfig = {
    service: "openai",
    baseUrl: "http://speech.example/v1",
    model: "m",
    voices: ["a", "b"],
  };
  type Answer = [body: Uint8Array | string, type: string, status?: number];
  /** Say something to a server that answers each format like this. */
  const say = async (answers: Record<string, Answer>) => {
    const asked: string[] = [];
    const said = speak(cfg, "Hello", "a", {
      fetch: async (_, init) => {
        const { response_format } = JSON.parse(String(init?.body));
        asked.push(response_format);
        const [body, type, status = 200] = answers[response_format];
        return new Response(body as Uint8Array<ArrayBuffer>, {
          status,
          headers: { "Content-Type": type },
        });
      },
    });
    return { asked, ...(await said) };
  };
  const raw = new Uint8Array(4800).fill(0xff);

  test("raw samples called MP3: asks for WAV instead", async () => {
    const said = await say({
      mp3: [raw, "audio/mpeg"],
      wav: [tone(), "audio/wav"],
    });
    expect(said.asked).toEqual(["mp3", "wav"]);
    expect(said.type).toBe("wav");
  });

  test("a model that only does raw samples", async () => {
    const no = (f: string): Answer => [
      `Unsupported format ${f}`,
      "text/plain",
      400,
    ];
    const said = await say({
      mp3: no("mp3"),
      wav: no("wav"),
      pcm: [raw, "audio/pcm;rate=22050;channels=1"],
    });
    expect(said.type).toBe("wav");
    expect(audioType(said.data)).toBe("wav");
    expect(new DataView(said.data.buffer).getUint32(24, true)).toBe(22050);
    expect(said.data.length).toBe(44 + raw.length);
  });

  test("no sound at all", async () => {
    const none: Answer = ["", "audio/mpeg"];
    await expect(say({ mp3: none, wav: none, pcm: none })).rejects.toThrow(
      "didn't send sound",
    );
  });
});

test("Kokoro's voices are known, and named for people", () => {
  const voices = knownVoices("hexgrad/kokoro-82m");
  expect(voices).toHaveLength(54);
  expect(new Set(voices.map(voiceName)).size).toBe(54);
  expect(voiceName({ id: "bm_george", name: "bm_george" })).toBe(
    "George, British, male",
  );
  expect(voiceName({ id: "x1", name: "Rachel" })).toBe("Rachel");
  expect(knownVoices("tts-1")).toEqual([]);
});

test("how long a sound is", () => {
  expect(soundSeconds(tone(0.5), "wav")).toBe(0.5);
  const frame = new Uint8Array(417);
  frame.set([0xff, 0xfb, 0x90, 0]);
  const second = new Uint8Array(Buffer.concat(Array(38).fill(frame)));
  expect(soundSeconds(second, "mp3")).toBeCloseTo(0.99, 2);
});
