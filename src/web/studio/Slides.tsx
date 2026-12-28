import type { JSX } from "@solidjs/web";
import { createSignal, For, onSettled, Show, untrack } from "solid-js";
import type { Slide } from "../../lib/types.ts";
import { BackIcon, FullscreenIcon, NextIcon } from "../components/Icons.tsx";
import { pick } from "../lib/format.ts";
import type { NotebookState } from "../notebook/state.ts";
import { useNotebook } from "../notebook/use.ts";
import { fit } from "./export.ts";

const coverOf = (nb: NotebookState) =>
  nb.notebook.cover ?? pick(nb.notebook.id, 6) + 1;

/** The colour of this notebook's cover, for files that leave the app. */
export function coverColour(nb: NotebookState): string {
  const probe = document.createElement("i");
  probe.className = `book-${coverOf(nb)}`;
  document.body.append(probe);
  const colour = getComputedStyle(probe).getPropertyValue("--cover").trim();
  probe.remove();
  return colour || "#27508f";
}

/** A slide on screen, bound in the colour of the notebook it came from.
 *  Always light, like paper: it's what others will see too. */
export function Stage(props: {
  slide: Slide;
  children?: JSX.Element;
  class?: string;
  ref?: (el: HTMLDivElement) => void;
}) {
  const nb = useNotebook();
  return (
    <div
      ref={(el) => props.ref?.(el)}
      class={["stage", `book-${coverOf(nb)}`, props.class]}
    >
      <div class="stage-slide" aria-live="polite">
        <h3>{props.slide.title}</h3>
        <ul style={{ "--fit": String(fit(props.slide)) }}>
          <For each={props.slide.points}>{(p) => <li>{p}</li>}</For>
        </ul>
      </div>
      {props.children}
    </div>
  );
}

export function StageButtons(props: {
  at: number;
  count: number;
  go: (n: number) => void;
  stage: () => HTMLElement | undefined;
}) {
  // Left and right, wherever the focus is in this dialog.
  onSettled(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if ((e.target as HTMLElement).matches("input, select, textarea")) return;
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!step) return;
      e.preventDefault();
      props.go(props.at + step);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });
  return (
    <>
      <button
        type="button"
        class="icon-btn"
        aria-label="Previous slide"
        disabled={props.at === 0}
        onClick={() => props.go(props.at - 1)}
      >
        <BackIcon />
      </button>
      <span class="min-w-14 text-center text-ink-2 tabular-nums">
        {props.at + 1} of {props.count}
      </span>
      <button
        type="button"
        class="icon-btn"
        aria-label="Next slide"
        disabled={props.at === props.count - 1}
        onClick={() => props.go(props.at + 1)}
      >
        <NextIcon />
      </button>
      <Show when={document.fullscreenEnabled}>
        <button
          type="button"
          class="icon-btn"
          aria-label="Full screen"
          onClick={() =>
            document.fullscreenElement
              ? void document.exitFullscreen()
              : void props.stage()?.requestFullscreen()
          }
        >
          <FullscreenIcon />
        </button>
      </Show>
    </>
  );
}

export function Slides(props: { slides: Slide[] }) {
  const slides = untrack(() => props.slides);
  const [at, setAt] = createSignal(0);
  let stage: HTMLDivElement | undefined;
  const go = (n: number) => setAt(Math.max(0, Math.min(slides.length - 1, n)));
  return (
    <>
      <Stage
        slide={slides[at()]}
        ref={(el) => {
          stage = el;
        }}
      />
      <div class="mt-3 flex items-center justify-center gap-1">
        <StageButtons
          at={at()}
          count={slides.length}
          go={go}
          stage={() => stage}
        />
      </div>
      <Show when={slides[at()].narration}>
        <div class="mt-3 border-t border-rule pt-3">
          <h3 class="mb-1">Speaker notes</h3>
          <p class="max-w-[42rem] text-ink-2">{slides[at()].narration}</p>
        </div>
      </Show>
    </>
  );
}
