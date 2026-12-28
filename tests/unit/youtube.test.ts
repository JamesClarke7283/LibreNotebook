import { describe, expect, test } from "bun:test";
import { isYouTubeUrl, parseVtt, pickTrack } from "../../src/lib/youtube.ts";

test.each([
  "https://www.youtube.com/watch?v=YE7VzlLtp-4",
  "https://youtube.com/watch?v=abc",
  "https://m.youtube.com/watch?v=abc",
  "https://music.youtube.com/watch?v=abc",
  "https://youtu.be/abc",
])("%s is YouTube", (url) => expect(isYouTubeUrl(url)).toBe(true));

test.each([
  "https://example.com/watch?v=abc",
  "https://youtube.com.evil.example/watch?v=abc",
  "ftp://youtube.com/watch?v=abc",
  "not-a-url",
  "",
])("%s isn't", (url) => expect(isYouTubeUrl(url)).toBe(false));

test("captions become plain text", () => {
  const vtt = `WEBVTT
Kind: captions
Language: en

1
00:00:00.000 --> 00:00:02.000 align:start
All right<00:00:01.000><c> so</c>

00:00:02.000 --> 00:00:04.000
All right so
here &amp; now it&#39;s
`;
  expect(parseVtt(vtt)).toBe("All right so here & now it's");
});

describe("which captions", () => {
  const tracks = (...langs: string[]) =>
    Object.fromEntries(langs.map((l) => [l, []]));

  test("English by a person before anything else", () => {
    expect(
      pickTrack(tracks("de", "en-GB"), tracks("en-orig", "en", "en-ar")),
    ).toEqual({ lang: "en-GB", automatic: false });
  });
  test("then the English YouTube heard", () => {
    expect(pickTrack(tracks("de"), tracks("ar", "en", "en-orig"))).toEqual({
      lang: "en-orig",
      automatic: true,
    });
  });
  test("otherwise the language of the video, not a translation", () => {
    expect(pickTrack({}, tracks("ar", "en", "fr-orig", "fr"))).toEqual({
      lang: "fr-orig",
      automatic: true,
    });
    expect(pickTrack(tracks("live_chat", "de"), {})).toEqual({
      lang: "de",
      automatic: false,
    });
  });
  test("maybe none", () => {
    expect(pickTrack(undefined, undefined)).toBeNull();
    expect(pickTrack(tracks("live_chat"), {})).toBeNull();
  });
});
