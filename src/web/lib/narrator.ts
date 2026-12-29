// Reads something out, part by part: the recording if there is one,
// otherwise one of the browser's own voices.

import { createSignal } from "solid-js";
import { errorText, request } from "./api.ts";

export interface Part {
  text: string;
  speaker: 0 | 1;
}

/** Plays one part. Resolves when it's over, never when it was stopped. */
interface Voice {
  say(n: number, rate: number): Promise<void>;
  stop(): void;
  setRate(rate: number): void;
}

export type Narrator = ReturnType<typeof createNarrator>;

export function createNarrator(options: {
  parts: Part[];
  language: string;
  /** Address of the recording of a part; missing if there's none. */
  recording?: (n: number) => string;
  /** Before a part that has nothing to say, how long to show it. */
  silence?: number;
}) {
  const { parts } = options;
  const [at, setAt] = createSignal(0);
  const [playing, setPlaying] = createSignal(false);
  const [rate, setRateSignal] = createSignal(1);
  const [problem, setProblem] = createSignal<string | null>(null);

  const voice = options.recording
    ? recordedVoice(options.recording, parts.length)
    : browserVoice(parts, options.language);
  /** Goes up with every start and stop, so an old run knows it's over. */
  let run = 0;
  // The signals follow these; they only update a moment later.
  let active = false;
  let position = 0;
  let speed = 1;
  const setActive = (on: boolean) => {
    active = on;
    setPlaying(on);
  };

  async function play(): Promise<void> {
    const mine = ++run;
    setProblem(null);
    setActive(true);
    try {
      for (let n = position; n < parts.length; n++) {
        position = n;
        setAt(n);
        if (parts[n].text.trim()) await voice.say(n, speed);
        else await new Promise((r) => setTimeout(r, options.silence ?? 2000));
        if (mine !== run) return;
      }
      position = 0; // Pressing play at the end starts over.
    } catch (err) {
      if (mine !== run) return;
      setProblem(errorText(err));
    }
    setActive(false);
  }

  function pause(): void {
    run++;
    voice.stop();
    setActive(false);
  }

  function go(n: number): void {
    const wasPlaying = active;
    if (wasPlaying) pause();
    position = Math.max(0, Math.min(parts.length - 1, n));
    setAt(position);
    if (wasPlaying) void play();
  }

  function setRate(next: number): void {
    speed = next;
    setRateSignal(next);
    voice.setRate(next);
  }

  return {
    parts,
    at,
    playing,
    rate,
    problem,
    play: () => void play(),
    pause,
    toggle: () => (active ? pause() : void play()),
    go,
    setRate,
    /** Call when it leaves the screen. */
    dispose() {
      run++;
      voice.stop();
    },
  };
}

/** Why a sound didn't play. Browsers word this for developers. */
export function playError(err: unknown): string {
  const name =
    err instanceof Error || err instanceof DOMException ? err.name : "";
  if (name === "NotSupportedError") {
    return "Your browser can't play what the speech server sent. Try again, or choose another voice or model.";
  }
  if (name === "NotAllowedError") {
    return "Your browser blocked the sound. Press play again.";
  }
  return errorText(err);
}

// ---------------------------------------------------------------- recorded

function recordedVoice(url: (n: number) => string, count: number): Voice {
  const player = new Audio();
  const files = new Map<number, Promise<string>>();
  let paused = -1;

  /** From memory: Safari won't play from a server without range requests,
   *  and the next part should follow without a gap. */
  const load = (n: number): Promise<string> => {
    let file = files.get(n);
    if (!file) {
      file = request(url(n))
        .then((r) => r.blob())
        .then((b) => URL.createObjectURL(b));
      file.catch(() => files.delete(n));
      files.set(n, file);
    }
    return file;
  };

  let current = -1;
  let wanted = 0;
  return {
    async say(n, rate) {
      const mine = ++wanted;
      const src = await load(n);
      if (mine !== wanted) return;
      if (n + 1 < count) load(n + 1).catch(() => {});
      if (paused !== n) player.src = src;
      paused = -1;
      current = n;
      player.playbackRate = rate;
      await new Promise<void>((resolve, reject) => {
        player.onended = () => resolve();
        player.onerror = () =>
          reject(new Error("This recording can't be played."));
        player.play().catch((err) => {
          // Stopped before it began; not a problem.
          if (err?.name !== "AbortError") reject(new Error(playError(err)));
        });
      });
    },
    stop() {
      wanted++;
      player.pause();
      paused = player.ended ? -1 : current;
    },
    setRate(rate) {
      player.playbackRate = rate;
    },
  };
}

// ---------------------------------------------------------------- browser

const NO_VOICES =
  "This browser has no voices to read this out with. You can read along yourself, or add a speech server in Settings.";

/** Chrome goes quiet in the middle of anything much longer than this. */
const CHUNK = 200;

/** Whole sentences where possible, joined up to about CHUNK characters. */
export function sentences(text: string, max = CHUNK): string[] {
  const out: string[] = [];
  const pieces = text.match(/[^.!?。！？]+[.!?。！？]*\s*/g) ?? [text];
  for (const piece of pieces) {
    const last = out.length - 1;
    if (last >= 0 && out[last].length + piece.length <= max) out[last] += piece;
    else out.push(piece);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

async function voices(): Promise<SpeechSynthesisVoice[]> {
  const now = speechSynthesis.getVoices();
  if (now.length) return now;
  // They load in the background the first time.
  return await new Promise((resolve) => {
    const done = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener("voiceschanged", done, { once: true });
    setTimeout(done, 1500);
  });
}

function browserVoice(parts: Part[], language: string): Voice {
  let wanted = 0;
  return {
    async say(n, rate) {
      const mine = ++wanted;
      if (!("speechSynthesis" in window)) throw new Error(NO_VOICES);
      const all = await voices();
      if (mine !== wanted) return;
      const fits = all.filter((v) => v.lang.toLowerCase().startsWith(language));
      if (!fits.length) {
        throw new Error(
          all.length
            ? "This browser has no voice for this language. You can add a speech server in Settings."
            : NO_VOICES,
        );
      }
      const { text, speaker } = parts[n];
      const other = fits.find((v) => v.name !== fits[0].name);
      for (const chunk of sentences(text)) {
        const u = new SpeechSynthesisUtterance(chunk);
        u.voice = speaker === 1 && other ? other : fits[0];
        u.lang = u.voice.lang;
        u.rate = rate;
        // With only one voice, at least tell the two people apart.
        if (speaker === 1 && !other) u.pitch = 1.3;
        await new Promise<void>((resolve, reject) => {
          u.onend = () => resolve();
          u.onerror = (e) => {
            if (mine !== wanted) return; // Cancelled by stop().
            reject(new Error(`This browser couldn't read it out: ${e.error}`));
          };
          speechSynthesis.speak(u);
        });
        if (mine !== wanted) return;
      }
    },
    stop() {
      wanted++;
      if ("speechSynthesis" in window) speechSynthesis.cancel();
    },
    // Takes effect with the next part; browsers can't change it halfway.
    setRate() {},
  };
}
