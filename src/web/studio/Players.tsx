import { createEffect, For, onCleanup, Show, untrack } from "solid-js";
import type { Slide } from "../../lib/types.ts";
import { ErrorText } from "../components/Form.tsx";
import { PauseIcon, PlayIcon } from "../components/Icons.tsx";
import { languageCode } from "../lib/languages.ts";
import { createNarrator, type Narrator } from "../lib/narrator.ts";
import { Stage, StageButtons } from "./Slides.tsx";

const RATES = [0.8, 1, 1.25, 1.5, 2];

function PlayButton(props: { narrator: Narrator }) {
  return (
    <button
      type="button"
      class="btn btn-pen size-12 rounded-full! p-0!"
      aria-label={props.narrator.playing() ? "Pause" : "Play"}
      onClick={() => props.narrator.toggle()}
    >
      <Show when={props.narrator.playing()} fallback={<PlayIcon />}>
        <PauseIcon />
      </Show>
    </button>
  );
}

function Speed(props: { narrator: Narrator }) {
  return (
    <label class="flex items-center gap-2 text-ink-2">
      Speed
      <select
        class="field w-auto!"
        onChange={(e) => props.narrator.setRate(Number(e.currentTarget.value))}
      >
        <For each={RATES}>
          {(r) => (
            <option value={r} selected={r === props.narrator.rate()}>
              {r}×
            </option>
          )}
        </For>
      </select>
    </label>
  );
}

/** The conversation as a transcript that follows along. */
export function AudioPlayer(props: {
  lines: Array<{ speaker: 0 | 1; text: string }>;
  language: string;
  recording?: (n: number) => string;
}) {
  const narrator = untrack(() =>
    createNarrator({
      parts: props.lines,
      language: languageCode(props.language),
      recording: props.recording,
    }),
  );
  onCleanup(() => narrator.dispose());

  let list!: HTMLOListElement;
  createEffect(narrator.at, (n) => {
    // Only the transcript itself; scrollIntoView would move the dialog too.
    const line = list.children[n] as HTMLElement | undefined;
    if (!line) return;
    const top = line.offsetTop - list.offsetTop;
    list.scrollTo({
      top: top - list.clientHeight / 2 + line.clientHeight / 2,
      behavior: "smooth",
    });
  });

  return (
    <>
      <div class="mb-4 flex flex-wrap items-center gap-4">
        <PlayButton narrator={narrator} />
        <input
          type="range"
          class="min-w-32 flex-1 accent-pen"
          aria-label="Position"
          aria-valuetext={`Part ${narrator.at() + 1} of ${narrator.parts.length}`}
          min="0"
          max={narrator.parts.length - 1}
          value={narrator.at()}
          onInput={(e) => narrator.go(Number(e.currentTarget.value))}
        />
        <Speed narrator={narrator} />
      </div>
      <ErrorText message={narrator.problem()} class="mb-4" />
      <ol
        class="max-h-[46dvh] space-y-1 overflow-y-auto rounded-md border border-rule p-2"
        aria-label="Transcript"
        ref={(el) => {
          list = el;
        }}
      >
        <For each={narrator.parts}>
          {(line, i) => (
            <li>
              <button
                type="button"
                class={[
                  "flex w-full gap-3 rounded-md px-3 py-2 text-left",
                  narrator.at() === i()
                    ? "bg-pen-soft"
                    : "text-ink-2 hover:bg-desk hover:text-ink",
                ]}
                aria-current={narrator.at() === i() ? "true" : undefined}
                onClick={() => {
                  narrator.go(i());
                  if (!narrator.playing()) narrator.play();
                }}
              >
                <span class="w-12 shrink-0 font-semibold">
                  {line.speaker ? "Guest" : "Host"}
                </span>
                <span class="wrap-anywhere">{line.text}</span>
              </button>
            </li>
          )}
        </For>
      </ol>
    </>
  );
}

/** Slides that turn themselves while a voice explains them. */
export function VideoPlayer(props: {
  slides: Slide[];
  language: string;
  recording?: (n: number) => string;
}) {
  const slides = untrack(() => props.slides);
  const narrator = untrack(() =>
    createNarrator({
      // What's said has to match what's recorded; see spokenParts() on the
      // server.
      parts: slides.map((s) => ({ text: s.narration || s.title, speaker: 0 })),
      language: languageCode(props.language),
      recording: props.recording,
    }),
  );
  onCleanup(() => narrator.dispose());
  let stage: HTMLDivElement | undefined;

  return (
    <>
      <Stage
        class="[--around:26rem]"
        slide={slides[narrator.at()]}
        ref={(el) => {
          stage = el;
        }}
      >
        <p class="stage-caption">{slides[narrator.at()].narration}</p>
      </Stage>
      <div class="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
        <PlayButton narrator={narrator} />
        <StageButtons
          at={narrator.at()}
          count={slides.length}
          go={narrator.go}
          stage={() => stage}
        />
        <Speed narrator={narrator} />
      </div>
      <ErrorText message={narrator.problem()} class="mt-3 text-center" />
    </>
  );
}
