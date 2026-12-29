// Opens a finished Studio item. Each kind has its own viewer; the frame
// around it, with what you can do with the item, is the same.

import type { JSX } from "@solidjs/web";
import { createSignal, For, Match, Show, Switch, untrack } from "solid-js";
import type { Slide, StudioContent, StudioItem } from "../../lib/types.ts";
import { Confirm } from "../components/Confirm.tsx";
import { Dialog } from "../components/Dialog.tsx";
import { ErrorText, Spinner } from "../components/Form.tsx";
import {
  CopyIcon,
  DownloadIcon,
  NoteIcon,
  PrintIcon,
  TrashIcon,
} from "../components/Icons.tsx";
import { Markdown } from "../components/Markdown.tsx";
import { MermaidView } from "../components/MermaidView.tsx";
import { errorText, request } from "../lib/api.ts";
import { copyText } from "../lib/clipboard.ts";
import { plural } from "../lib/format.ts";
import {
  downloadBlob,
  renderMermaid,
  safeFilenameStem,
  svgToPng,
} from "../lib/mermaid.ts";
import { boot } from "../lib/session.ts";
import { theme } from "../lib/theme.ts";
import { useNotebook } from "../notebook/use.ts";
import { slidesHtml, toCsv, toMarkdown, toTsv } from "./export.ts";
import { Flashcards } from "./Flashcards.tsx";
import { slidePictures } from "./frames.ts";
import { kindOf } from "./kinds.tsx";
import { AudioPlayer, VideoPlayer } from "./Players.tsx";
import { Quiz } from "./Quiz.tsx";
import { coverColour, Slides } from "./Slides.tsx";

/** A narrowing helper: the content, if it's of this kind. */
function as<K extends StudioContent["kind"]>(item: StudioItem, kind: K) {
  return item.content?.kind === kind
    ? (item.content as Extract<StudioContent, { kind: K }>)
    : undefined;
}

interface Action {
  label: string;
  /** Shown while it's busy, if that takes a while. */
  doing?: string;
  /** Shown for a moment once it worked. */
  done?: string;
  icon: () => JSX.Element;
  run: () => unknown;
}

const WIDE = "w-[min(72rem,calc(100vw-1.5rem))]!";
const MEDIUM = "w-[min(48rem,calc(100vw-1.5rem))]!";

export function ItemViewer(props: { item: StudioItem }) {
  const nb = useNotebook();
  const item = () => props.item;
  const kind = untrack(() => kindOf(props.item.kind));
  const [error, setError] = createSignal<string | null>(null);
  const [done, setDone] = createSignal<string | null>(null);
  const [doing, setDoing] = createSignal<string | null>(null);
  const [deleting, setDeleting] = createSignal(false);

  const attempt = async (action: Action) => {
    setError(null);
    setDone(null);
    setDoing(action.doing ?? null);
    try {
      await action.run();
      if (action.done) setDone(action.done);
    } catch (err) {
      setError(errorText(err));
    }
    setDoing(null);
  };

  const save = (data: BlobPart, type: string, extension: string) =>
    downloadBlob(
      new Blob([data], { type }),
      `${safeFilenameStem(item().title)}.${extension}`,
    );

  // ------------------------------------------------------------ actions

  const markdown = () => {
    const { title, content } = item();
    return content ? toMarkdown(title, content) : "";
  };
  const toNote: Action = {
    label: "Save to note",
    done: "Saved to your note.",
    icon: () => <NoteIcon />,
    run: () => nb.addToNote(markdown().trim()),
  };
  const diagram = (format: "png" | "svg"): Action => ({
    label: `Download ${format.toUpperCase()}`,
    icon: () => <DownloadIcon />,
    run: async () => {
      const now = theme();
      const svg = await renderMermaid(item().mermaid ?? "", now);
      if (format === "svg") save(svg, "image/svg+xml", "svg");
      else save(await svgToPng(svg, now), "image/png", "png");
    },
  });
  const csv = (rows: string[][]): Action => ({
    label: "Download CSV",
    icon: () => <DownloadIcon />,
    // The mark at the start makes Excel read it as UTF-8.
    run: () => save(`\uFEFF${toCsv(rows)}`, "text/csv", "csv"),
  });
  const text = (label: string): Action => ({
    label,
    icon: () => <DownloadIcon />,
    run: () => save(markdown(), "text/markdown", "md"),
  });
  const mp4 = (slides: Slide[]): Action => ({
    label: "Download MP4",
    doing: "Making the video",
    icon: () => <DownloadIcon />,
    run: async () => {
      if (!item().recording) {
        throw new Error(
          boot()?.speech
            ? "The voice has to be recorded first. Choose “Record it with your speech server” above."
            : "A video file needs a recorded voice, and that takes a speech server. Set one up in Settings, Speech.",
        );
      }
      const form = new FormData();
      const pictures = await slidePictures(slides, coverColour(nb));
      pictures.forEach((p, n) => {
        form.append("slide", p, `${n}.png`);
      });
      const res = await request(`${nb.base}/studio/${item().id}/video`, {
        method: "POST",
        body: form,
      });
      save(await res.blob(), "video/mp4", "mp4");
    },
  });
  const copy = (value: () => string): Action => ({
    label: "Copy",
    done: "Copied.",
    icon: () => <CopyIcon />,
    run: () => copyText(value()),
  });

  const actions = (): Action[] => {
    const { content, recording, title } = item();
    switch (content?.kind) {
      case "report":
        return [copy(() => content.markdown), toNote, text("Download")];
      case "flashcards":
        return [csv(content.cards.map((c) => [c.front, c.back])), toNote];
      case "quiz":
        return [toNote];
      case "table": {
        const rows = [content.columns, ...content.rows];
        return [copy(() => toTsv(rows)), csv(rows), toNote];
      }
      case "slides":
        return [
          {
            label: "Print or save as PDF",
            icon: () => <PrintIcon />,
            run: () =>
              print(slidesHtml(title, content.slides, coverColour(nb))),
          },
          {
            label: "Download",
            icon: () => <DownloadIcon />,
            run: () =>
              save(
                slidesHtml(title, content.slides, coverColour(nb)),
                "text/html",
                "html",
              ),
          },
          toNote,
        ];
      case "audio":
      case "video":
        return [
          ...(content.kind === "video" ? [mp4(content.slides)] : []),
          ...(recording
            ? [
                {
                  label: `Download ${recording.type.toUpperCase()}`,
                  icon: () => <DownloadIcon />,
                  run: async () => {
                    const res = await request(
                      `${nb.base}/studio/${item().id}/audio`,
                    );
                    downloadBlob(
                      await res.blob(),
                      `${safeFilenameStem(title)}.${recording.type}`,
                    );
                  },
                },
              ]
            : []),
          text("Download script"),
          toNote,
        ];
      default:
        return [diagram("png"), diagram("svg")];
    }
  };

  // ------------------------------------------------------------ view

  const recordingUrl = () => {
    const { recording, id } = item();
    return recording
      ? (n: number) => `${nb.base}/studio/${id}/audio/${n}`
      : undefined;
  };
  const source = () => (item().recording ? "recorded" : "browser");
  const languageOf = () => item().options?.language ?? "English";

  return (
    <>
      <Dialog
        title={item().title}
        class={
          ["report", "flashcards", "quiz", "audio"].includes(kind.id)
            ? MEDIUM
            : WIDE
        }
        onClose={() => nb.setOpenItem(null)}
      >
        <div class="p-4 sm:p-6">
          <Switch>
            <Match when={item().mermaid}>
              {(code) => (
                <MermaidView
                  code={code()}
                  class="overflow-auto [&>svg]:max-h-[62dvh]"
                />
              )}
            </Match>
            <Match when={as(item(), "report")}>
              {(c) => (
                <article class="prose-answer mx-auto">
                  <Markdown text={withoutTitle(c().markdown, item().title)} />
                </article>
              )}
            </Match>
            <Match when={as(item(), "flashcards")?.cards} keyed>
              {(cards) => <Flashcards cards={cards} />}
            </Match>
            <Match when={as(item(), "quiz")?.questions} keyed>
              {(questions) => <Quiz questions={questions} />}
            </Match>
            <Match when={as(item(), "slides")?.slides} keyed>
              {(slides) => <Slides slides={slides} />}
            </Match>
            <Match when={as(item(), "table")}>
              {(c) => <Table columns={c().columns} rows={c().rows} />}
            </Match>
            <Match when={item().content?.kind === "audio" && item()}>
              {/* A new player once there is a recording. */}
              <Show when={source()} keyed>
                {(from) => (
                  <AudioPlayer
                    lines={as(item(), "audio")?.lines ?? []}
                    language={languageOf()}
                    recording={from === "recorded" ? recordingUrl() : undefined}
                  />
                )}
              </Show>
            </Match>
            <Match when={item().content?.kind === "video"}>
              <Show when={source()} keyed>
                {(from) => (
                  <VideoPlayer
                    slides={as(item(), "video")?.slides ?? []}
                    language={languageOf()}
                    recording={from === "recorded" ? recordingUrl() : undefined}
                  />
                )}
              </Show>
            </Match>
          </Switch>
          <Show when={kind.id === "audio" || kind.id === "video"}>
            <RecordingState item={item()} />
          </Show>
        </div>
        <div class="sticky bottom-0 border-t border-rule bg-sheet px-5 py-3">
          <ErrorText message={error()} class="pb-2" />
          <Show when={doing()}>
            {(what) => (
              <p role="status" class="pb-2">
                <Spinner label={what()} />
              </p>
            )}
          </Show>
          <Show when={done()}>
            <p role="status" class="pb-2 text-ok">
              {done()}
            </p>
          </Show>
          <div class="flex flex-wrap items-center gap-2">
            <For each={actions()} keyed={(a) => a.label}>
              {(a) => (
                <button
                  type="button"
                  class="btn"
                  disabled={doing() !== null}
                  onClick={() => attempt(a())}
                >
                  {a().icon()}
                  {a().label}
                </button>
              )}
            </For>
            <button
              type="button"
              class="icon-btn ml-auto"
              aria-label="Delete"
              onClick={() => setDeleting(true)}
            >
              <TrashIcon />
            </button>
          </div>
        </div>
      </Dialog>
      <Show when={deleting()}>
        <Confirm
          title={`Delete “${item().title}”?`}
          action="Delete"
          danger
          onClose={() => setDeleting(false)}
          onConfirm={() => nb.removeItem(item().id)}
        >
          <p>This can't be undone.</p>
        </Confirm>
      </Show>
    </>
  );
}

function playingTime(seconds: number | undefined): string {
  if (!seconds) return "";
  if (seconds < 90) return `, ${plural(seconds, "second")}`;
  return `, ${plural(Math.round(seconds / 60), "minute")}`;
}

/** Who reads this out, and how to change that. */
function RecordingState(props: { item: StudioItem }) {
  const nb = useNotebook();
  const [error, setError] = createSignal<string | null>(null);
  const record = () => {
    setError(null);
    nb.recordItem(props.item.id).catch((err) => setError(errorText(err)));
  };
  return (
    <div class="mt-5 text-sm text-ink-2">
      <Switch>
        <Match when={props.item.status === "generating"}>
          <p role="status">
            <Spinner label={props.item.step ?? "Recording"} />
          </p>
        </Match>
        <Match when={props.item.recording}>
          <p>
            Recorded by your speech server
            {playingTime(props.item.recording?.seconds)}.{" "}
            <Show when={boot()?.speech}>
              <button type="button" class="link" onClick={record}>
                Record it again
              </button>
            </Show>
          </p>
        </Match>
        <Match when={true}>
          <Show when={props.item.recordingError}>
            <p class="mb-1 text-danger wrap-anywhere">
              It couldn't be recorded. {props.item.recordingError}
            </p>
          </Show>
          <p>
            Read out by this browser's own voices.{" "}
            <Show
              when={boot()?.speech}
              fallback={
                <a class="link" href="/settings#speech">
                  Set up a speech server for better ones
                </a>
              }
            >
              <button type="button" class="link" onClick={record}>
                Record it with your speech server
              </button>
            </Show>
          </p>
        </Match>
      </Switch>
      <ErrorText message={error()} />
    </div>
  );
}

/** The dialog already shows the title. */
function withoutTitle(markdown: string, title: string): string {
  const [first, ...rest] = markdown.split("\n");
  const plain = first
    .replace(/^#+\s*/, "")
    .replace(/[*_`]/g, "")
    .trim();
  return plain === title ? rest.join("\n") : markdown;
}

function Table(props: { columns: string[]; rows: string[][] }) {
  return (
    <div class="max-h-[62dvh] overflow-auto rounded-md border border-rule">
      <table class="w-full border-collapse text-left">
        <thead class="sticky top-0 bg-desk">
          <tr>
            <For each={props.columns}>
              {(c) => (
                <th scope="col" class="px-3 py-2 align-bottom font-semibold">
                  {c}
                </th>
              )}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={props.rows}>
            {(row) => (
              <tr class="border-t border-rule">
                <For each={row}>
                  {(cell) => (
                    <td class="min-w-28 px-3 py-2 align-top wrap-anywhere">
                      {cell}
                    </td>
                  )}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  );
}

/** Print a page of its own, without leaving this one. */
function print(html: string): Promise<void> {
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0";
    frame.srcdoc = html;
    frame.onload = () => {
      const target = frame.contentWindow;
      target?.addEventListener("afterprint", () => frame.remove());
      target?.print();
      resolve();
    };
    document.body.append(frame);
  });
}
