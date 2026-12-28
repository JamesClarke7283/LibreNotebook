import { describe, expect, test } from "bun:test";
import {
  audioType,
  joinAudio,
  mp3Frames,
  toVoices,
} from "../../src/lib/speech.ts";
import { tone } from "../harness.ts";

test("recognises what a server sent back", () => {
  expect(audioType(tone())).toBe("wav");
  expect(audioType(new TextEncoder().encode("ID3\x04"))).toBe("mp3");
  expect(audioType(Uint8Array.of(0xff, 0xfb, 0x90, 0))).toBe("mp3");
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
