import {
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  onSettled,
  Show,
} from "solid-js";
import type { Citation, NotebookSource } from "../../lib/types.ts";
import { Dialog } from "../components/Dialog.tsx";
import { Spinner } from "../components/Form.tsx";
import { errorText, getJson } from "../lib/api.ts";
import { plural } from "../lib/format.ts";
import { mark, markIn, type Segment } from "../lib/highlight.ts";
import { useNotebook } from "./use.ts";

/** A source's full text, opened at the passage that was cited. */
export function SourceDrawer(props: { sourceId: string; citation?: Citation }) {
  const nb = useNotebook();
  const item = () => nb.sources.find((s) => s.id === props.sourceId);
  return (
    <Dialog
      drawer
      title={item()?.name ?? props.citation?.sourceName ?? "Source"}
      description={
        <Show when={item()?.url}>
          {(url) => (
            <a
              class="link text-sm wrap-anywhere"
              href={url()}
              target="_blank"
              rel="noopener noreferrer"
            >
              {url()}
            </a>
          )}
        </Show>
      }
      onClose={() => nb.setOpenSource(null)}
    >
      <div
        class="px-5 py-4"
        style={{ "--hl": `var(--hl-${nb.colourOf(props.sourceId)})` }}
      >
        <Show
          when={item()}
          fallback={
            <>
              <p class="mb-4 text-ink-2">
                This source was deleted. This is the passage the answer used:
              </p>
              <Text
                segments={mark(
                  props.citation?.content ?? "",
                  props.citation?.ranges,
                )}
              />
            </>
          }
        >
          <Errored
            fallback={(err) => (
              <p role="alert" class="text-danger">
                {errorText(err())}
              </p>
            )}
          >
            <Loading
              fallback={
                <p class="text-ink-2">
                  <Spinner label="Opening" />
                </p>
              }
            >
              <Content sourceId={props.sourceId} citation={props.citation} />
            </Loading>
          </Errored>
        </Show>
      </div>
    </Dialog>
  );
}

function Content(props: { sourceId: string; citation?: Citation }) {
  const nb = useNotebook();
  const base = () => `${nb.base}/sources/${props.sourceId}`;
  const source = createMemo(() => getJson<NotebookSource>(base()));
  const segments = createMemo(() => {
    const { content } = source();
    const { citation } = props;
    if (!citation) return [{ text: content, mark: "none" } satisfies Segment];
    return markIn(content, citation.content, citation.ranges);
  });
  return (
    <>
      <Show when={source().images?.length}>
        <Images source={source()} base={base()} />
      </Show>
      <Show when={!source().content}>
        <p class="text-ink-2">
          {source().status === "failed"
            ? (source().error ?? "This couldn't be read.")
            : "This is still being read."}
        </p>
      </Show>
      <Show
        when={segments()}
        fallback={
          <>
            <p class="mb-4 text-ink-2">
              This source changed since the answer was written. The answer used
              this passage:
            </p>
            <Text
              segments={mark(
                props.citation?.content ?? "",
                props.citation?.ranges,
              )}
            />
          </>
        }
      >
        {(s) => <Text segments={s()} />}
      </Show>
    </>
  );
}

function Images(props: { source: NotebookSource; base: string }) {
  const [all, setAll] = createSignal(false);
  const images = () => props.source.images ?? [];
  return (
    <section class="mb-6" aria-label="Pictures in this source">
      <ul class="flex flex-wrap gap-2">
        <For each={all() ? images() : images().slice(0, 4)}>
          {(img) => (
            <li>
              <a
                href={`${props.base}/images/${img.filename}`}
                target="_blank"
                rel="noopener"
                title={img.alt || `Page ${img.page}`}
              >
                <img
                  class="h-24 rounded border border-rule bg-plate object-contain"
                  src={`${props.base}/images/${img.filename}`}
                  alt={img.alt || `Picture on page ${img.page}`}
                  width={img.width}
                  height={img.height}
                  style={{ width: "auto", "max-width": "12rem" }}
                  loading="lazy"
                />
              </a>
            </li>
          )}
        </For>
      </ul>
      <Show when={images().length > 4 && !all()}>
        <button type="button" class="link mt-2" onClick={() => setAll(true)}>
          Show all {plural(images().length, "picture")}
        </button>
      </Show>
    </section>
  );
}

function Text(props: { segments: Segment[] }) {
  let root!: HTMLDivElement;
  onSettled(() => {
    root
      .querySelector("mark.marked, mark")
      ?.scrollIntoView({ block: "center" });
  });
  return (
    <div
      ref={(el) => {
        root = el;
      }}
      class="leading-relaxed whitespace-pre-wrap wrap-anywhere"
    >
      <For each={props.segments}>
        {(s) =>
          s.mark === "none" ? (
            s.text
          ) : (
            <mark class={s.mark === "strong" ? "marked" : "marked-soft"}>
              {s.text}
            </mark>
          )
        }
      </For>
    </div>
  );
}
