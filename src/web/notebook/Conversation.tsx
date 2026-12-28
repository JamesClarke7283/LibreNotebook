import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  onSettled,
  Show,
  untrack,
} from "solid-js";
import type { ChatMessage, Citation } from "../../lib/types.ts";
import { Spinner } from "../components/Form.tsx";
import {
  BackIcon,
  CheckIcon,
  CopyIcon,
  NextIcon,
  NoteIcon,
  RetryIcon,
  SendIcon,
} from "../components/Icons.tsx";
import { Markdown } from "../components/Markdown.tsx";
import { errorText } from "../lib/api.ts";
import { answerAsText, citedSources } from "../lib/citations.ts";
import { copyText } from "../lib/clipboard.ts";
import { type Exchange, groupMessages } from "../lib/groups.ts";
import { mark } from "../lib/highlight.ts";
import { AddSource, type SourceForm } from "./AddSource.tsx";
import { DRAFT } from "./state.ts";
import { useNotebook } from "./use.ts";

interface Tip {
  citation: Citation;
  at: DOMRect;
}
type ShowTip = (citation: Citation | null, at?: DOMRect) => void;

/** The page in the middle: overview, questions and answers. */
export function Conversation() {
  const nb = useNotebook();
  const exchanges = createMemo(() => groupMessages(nb.messages));
  const [tip, setTip] = createSignal<Tip | null>(null);
  const showTip: ShowTip = (citation, at) =>
    setTip(citation && at ? { citation, at } : null);

  let scroller!: HTMLDivElement;
  let content!: HTMLDivElement;
  // Follow what's being written, until you scroll away from the end.
  let atEnd = untrack(() => nb.messages.length > 0);
  onSettled(() => {
    const observer = new ResizeObserver(() => {
      if (atEnd) scroller.scrollTop = scroller.scrollHeight;
    });
    observer.observe(content);
    observer.observe(scroller);
    return () => observer.disconnect();
  });
  const follow = () => {
    atEnd = true;
    scroller.scrollTop = scroller.scrollHeight;
  };

  return (
    <main class="page flex h-full flex-col shadow-raised lg:rounded-md">
      <div
        ref={(el) => {
          scroller = el;
        }}
        class="min-h-0 flex-1 overflow-y-auto"
        onScroll={() => {
          atEnd =
            scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <
            80;
          setTip(null);
        }}
      >
        <div
          ref={(el) => {
            content = el;
          }}
          class="page-inner min-h-full pt-6 pb-10"
        >
          <Show when={nb.sources.length} fallback={<FirstSource />}>
            <Overview onAsk={follow} />
          </Show>
          <For each={exchanges()} keyed={(x) => x.id}>
            {(x) => (
              <Answers exchange={x()} showTip={showTip} onAgain={follow} />
            )}
          </For>
        </div>
      </div>
      <Show when={nb.sources.length || nb.messages.length}>
        <Composer onAsk={follow} />
      </Show>
      <Show when={tip()}>{(t) => <Passage tip={t()} />}</Show>
      <p class="sr-only" role="status">
        {nb.answering() ? "Writing an answer" : ""}
      </p>
    </main>
  );
}

/** An empty notebook: say what goes in it, right where the page starts. */
function FirstSource() {
  const [adding, setAdding] = createSignal<SourceForm | null>(null);
  return (
    <section class="max-w-xl">
      <h2 class="text-2xl">Start with something to read</h2>
      <p class="mt-3">
        Add what this notebook is about. You can then ask questions, and each
        answer marks the passages it came from.
      </p>
      <div class="mt-6 flex flex-wrap gap-2">
        <button
          type="button"
          class="btn btn-pen"
          onClick={() => setAdding("url")}
        >
          Add a web page or video
        </button>
        <button type="button" class="btn" onClick={() => setAdding("pdf")}>
          Upload PDFs
        </button>
        <button type="button" class="btn" onClick={() => setAdding("text")}>
          Paste text
        </button>
      </div>
      <Show when={adding()}>
        {(start) => (
          <AddSource start={start()} onClose={() => setAdding(null)} />
        )}
      </Show>
    </section>
  );
}

function Overview(props: { onAsk: () => void }) {
  const nb = useNotebook();
  const [error, setError] = createSignal<string | null>(null);
  const writing = () => nb.notebook.summaryStatus === "generating";
  const ready = () => nb.sources.some((s) => s.status === "ready");

  async function rewrite() {
    try {
      setError(null);
      await nb.rewriteSummary();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <section class="exchange pb-2" aria-label="Overview">
      <Show
        when={nb.notebook.summary}
        fallback={
          <Show
            when={writing() || !ready()}
            fallback={
              <div class="space-y-2">
                <p class="text-ink-2">
                  {nb.notebook.summaryStatus === "failed"
                    ? `The overview couldn't be written. ${nb.notebook.summaryError ?? ""}`
                    : "Your sources are ready. Ask something below."}
                </p>
                <button type="button" class="link" onClick={rewrite}>
                  Write an overview
                </button>
              </div>
            }
          >
            <p class="text-ink-2">
              {writing()
                ? "Writing an overview of your sources "
                : nb.sources.some((s) => s.status === "pending")
                  ? "Reading your sources "
                  : "None of your sources could be read. See the list of sources for why."}
              <Show
                when={
                  writing() || nb.sources.some((s) => s.status === "pending")
                }
              >
                <span class="writing" aria-hidden="true" />
              </Show>
            </p>
          </Show>
        }
      >
        <div class="prose-answer text-lg">
          <Markdown text={nb.notebook.summary ?? ""} />
        </div>
        <div class="mt-3">
          <button
            type="button"
            class="link text-sm"
            disabled={writing()}
            onClick={rewrite}
          >
            <Show when={writing()} fallback="Rewrite overview">
              <Spinner label="Rewriting" />
            </Show>
          </button>
        </div>
        <Show
          when={!nb.messages.length && nb.notebook.suggestedQuestions?.length}
        >
          <ul class="mt-6 max-w-2xl divide-y divide-rule border-y border-rule">
            <For each={nb.notebook.suggestedQuestions}>
              {(q) => (
                <li>
                  <button
                    type="button"
                    class="w-full py-2.5 text-left font-title font-medium hover:text-pen"
                    disabled={nb.answering() !== null}
                    onClick={() => {
                      void nb.ask({ message: q }).catch((err) => {
                        setError(errorText(err));
                      });
                      props.onAsk();
                    }}
                  >
                    {q}
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>
      <Show when={error()}>
        <p role="alert" class="mt-2 text-danger">
          {error()}
        </p>
      </Show>
    </section>
  );
}

function Answers(props: {
  exchange: Exchange;
  showTip: ShowTip;
  onAgain: () => void;
}) {
  const nb = useNotebook();
  /** null: whatever is newest. */
  const [chosen, setChosen] = createSignal<number | null>(null);
  const count = () => props.exchange.answers.length;
  const at = () => Math.min(chosen() ?? count() - 1, count() - 1);
  const answer = () => props.exchange.answers[at()] as ChatMessage | undefined;
  const error = () => {
    const e = nb.chatError();
    return e?.questionId === props.exchange.id ? e.message : null;
  };

  function again() {
    setChosen(null);
    void nb.ask({ replyToId: props.exchange.id }).catch(() => {});
    props.onAgain();
  }

  return (
    <section class="pt-9">
      <Show when={props.exchange.question}>
        {(q) => (
          <h2 class="mb-3 max-w-2xl text-xl whitespace-pre-wrap wrap-anywhere">
            {q().content}
          </h2>
        )}
      </Show>
      <Show when={answer()}>
        {(a) => (
          <div class="exchange">
            <Show when={a().content}>
              <div class="prose-answer">
                <Markdown
                  text={a().content}
                  streaming={a().id === DRAFT}
                  citation={(n) => (
                    <Cite number={n} answer={a()} showTip={props.showTip} />
                  )}
                />
              </div>
            </Show>
            <Show when={a().id === DRAFT}>
              <p class={{ "mt-2": a().content !== "" }}>
                <span class="writing" aria-hidden="true" />
              </p>
            </Show>
            <Margin answer={a()} />
            <Show when={a().id !== DRAFT}>
              <Actions
                answer={a()}
                at={at()}
                count={count()}
                setAt={setChosen}
                onAgain={props.exchange.question ? again : undefined}
              />
            </Show>
          </div>
        )}
      </Show>
      <Show when={error()}>
        <div class="mt-3 space-y-2">
          <p role="alert" class="text-danger wrap-anywhere">
            {error()}
          </p>
          <button type="button" class="btn" onClick={again}>
            <RetryIcon />
            Try again
          </button>
        </div>
      </Show>
    </section>
  );
}

function Cite(props: {
  number: number;
  answer: ChatMessage;
  showTip: ShowTip;
}) {
  const nb = useNotebook();
  const citation = () =>
    props.answer.citations?.find((c) => c.index === props.number);
  // A number that doesn't match a passage is the model's invention.
  return (
    <Show when={citation()}>
      {(c) => {
        const show = (e: Event) =>
          props.showTip(
            c(),
            (e.currentTarget as HTMLElement).getBoundingClientRect(),
          );
        return (
          <>
            <button
              type="button"
              class="cite"
              style={{ "--hl": `var(--hl-${nb.colourOf(c().sourceId)})` }}
              aria-label={`Passage ${props.number}, from ${c().sourceName}`}
              onPointerEnter={show}
              onPointerLeave={() => props.showTip(null)}
              onFocus={show}
              onBlur={() => props.showTip(null)}
              onClick={() => {
                props.showTip(null);
                nb.setOpenSource({ sourceId: c().sourceId, citation: c() });
              }}
            >
              {props.number}
            </button>
            {/* Word joiner: keeps the full stop after it on the same line. */}
            {"\u2060"}
          </>
        );
      }}
    </Show>
  );
}

/** The sources an answer used, each in its highlighter's colour. */
function Margin(props: { answer: ChatMessage }) {
  const nb = useNotebook();
  const cited = createMemo(() => citedSources(props.answer));
  return (
    <Show when={cited().length}>
      <aside class="in-margin" aria-label="Sources of this answer">
        <ul class="space-y-2 text-sm">
          <For each={cited()} keyed={(s) => s.sourceId}>
            {(s) => (
              <li style={{ "--hl": `var(--hl-${nb.colourOf(s().sourceId)})` }}>
                <button
                  type="button"
                  class="group text-left leading-relaxed"
                  onClick={() =>
                    nb.setOpenSource({
                      sourceId: s().sourceId,
                      citation: s().citations[0],
                    })
                  }
                >
                  <span class="line-clamp-3 wrap-anywhere">
                    <span class="marked group-hover:underline">{s().name}</span>
                  </span>
                </button>
              </li>
            )}
          </For>
        </ul>
      </aside>
    </Show>
  );
}

function Actions(props: {
  answer: ChatMessage;
  at: number;
  count: number;
  setAt: (at: number) => void;
  onAgain?: () => void;
}) {
  const nb = useNotebook();
  const [done, setDone] = createSignal<"copied" | "noted" | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  let timer: ReturnType<typeof setTimeout>;
  const confirm = (what: "copied" | "noted") => {
    setDone(what);
    clearTimeout(timer);
    timer = setTimeout(() => setDone(null), 2000);
  };
  onSettled(() => () => clearTimeout(timer));

  const button =
    "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-ink-2 hover:bg-desk hover:text-ink disabled:opacity-50";
  return (
    <div class="mt-3 -ml-2 flex flex-wrap items-center gap-x-1 text-sm">
      <Show when={props.count > 1}>
        <div class="flex items-center">
          <button
            type="button"
            class="icon-btn"
            aria-label="Previous answer"
            disabled={props.at === 0}
            onClick={() => props.setAt(props.at - 1)}
          >
            <BackIcon />
          </button>
          <span class="text-ink-2">
            Answer {props.at + 1} of {props.count}
          </span>
          <button
            type="button"
            class="icon-btn"
            aria-label="Next answer"
            disabled={props.at === props.count - 1}
            onClick={() => props.setAt(props.at + 1)}
          >
            <NextIcon />
          </button>
        </div>
      </Show>
      <Show when={props.onAgain}>
        <button
          type="button"
          class={button}
          disabled={nb.answering() !== null}
          onClick={() => props.onAgain?.()}
        >
          <RetryIcon />
          Answer again
        </button>
      </Show>
      <button
        type="button"
        class={button}
        onClick={() =>
          copyText(answerAsText(props.answer)).then(
            () => confirm("copied"),
            (err) => setError(errorText(err)),
          )
        }
      >
        <Show when={done() === "copied"} fallback={<CopyIcon />}>
          <CheckIcon />
        </Show>
        {done() === "copied" ? "Copied" : "Copy"}
      </button>
      <button
        type="button"
        class={button}
        onClick={() => {
          nb.addToNote(answerAsText(props.answer));
          confirm("noted");
        }}
      >
        <Show when={done() === "noted"} fallback={<NoteIcon />}>
          <CheckIcon />
        </Show>
        {done() === "noted" ? "Saved to note" : "Save to note"}
      </button>
      <Show when={error()}>
        <span role="alert" class="text-danger">
          {error()}
        </span>
      </Show>
    </div>
  );
}

/** What a citation points at, while you hover over it. */
function Passage(props: { tip: Tip }) {
  const nb = useNotebook();
  const WIDTH = 352;
  const place = () => {
    const { at } = props.tip;
    const left = Math.max(8, Math.min(at.left - 24, innerWidth - WIDTH - 8));
    return at.bottom + 260 < innerHeight
      ? { left: `${left}px`, top: `${at.bottom + 8}px` }
      : { left: `${left}px`, bottom: `${innerHeight - at.top + 8}px` };
  };
  /** Start near the first highlighted sentence, not at the passage's top. */
  const segments = () => {
    const { content, ranges } = props.tip.citation;
    const all = mark(content, ranges);
    const first = all.findIndex((s) => s.mark === "strong");
    return all
      .slice(Math.max(0, first - 1))
      .map((s, i) =>
        i === 0 && s.mark === "soft" && s.text.length > 90
          ? { ...s, text: `…${s.text.slice(-80)}` }
          : s,
      );
  };
  return (
    <div
      role="tooltip"
      class="pointer-events-none fixed z-40 w-88 max-w-[calc(100vw-1rem)] rounded-md border border-rule bg-sheet px-4 py-3 text-sm shadow-raised"
      style={{
        ...place(),
        "--hl": `var(--hl-${nb.colourOf(props.tip.citation.sourceId)})`,
      }}
    >
      <p class="mb-1.5 font-semibold wrap-anywhere">
        {props.tip.citation.sourceName}
      </p>
      <p class="line-clamp-7 leading-relaxed wrap-anywhere">
        <For each={segments()}>
          {(s) => (
            <span class={s.mark === "strong" ? "marked" : undefined}>
              {s.text}
            </span>
          )}
        </For>
      </p>
    </div>
  );
}

function Composer(props: { onAsk: () => void }) {
  const nb = useNotebook();
  const id = createUniqueId();
  const [text, setText] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);
  let box!: HTMLTextAreaElement;

  const ready = () => nb.sources.some((s) => s.status === "ready");
  const hint = () => {
    if (ready()) return "Ask about your sources";
    return nb.sources.some((s) => s.status === "pending")
      ? "You can ask once your sources have been read"
      : "Add a source that can be read first";
  };

  function resize() {
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight + 2, 240)}px`;
  }

  async function submit() {
    const message = text().trim();
    if (!message || !ready() || nb.answering() !== null) return;
    setError(null);
    setText("");
    box.value = "";
    resize();
    try {
      const answered = nb.ask({ message });
      props.onAsk();
      await answered;
    } catch (err) {
      // It never arrived: give the question back.
      setError(errorText(err));
      if (!text()) setText(message);
    }
  }

  return (
    <form
      class="page-inner border-t border-rule pt-3 pb-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Show when={error()}>
        <p role="alert" class="mb-2 text-danger">
          {error()}
        </p>
      </Show>
      <div class="relative max-w-2xl">
        <label for={id} class="sr-only">
          Your question
        </label>
        <textarea
          id={id}
          ref={(el) => {
            box = el;
          }}
          rows={1}
          class="field block max-h-60 min-h-12 resize-none py-2.5 pr-14"
          placeholder={hint()}
          disabled={!ready()}
          value={text()}
          onInput={(e) => {
            setText(e.currentTarget.value);
            resize();
          }}
          onKeyDown={(e) => {
            // isComposing: Enter also picks a word in an IME.
            if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
            e.preventDefault();
            void submit();
          }}
        />
        <button
          type="submit"
          class="absolute right-1.5 bottom-1.5 grid h-9 w-9 place-items-center rounded-md bg-pen text-on-pen hover:bg-pen-hover disabled:bg-field disabled:opacity-60"
          aria-label="Ask"
          disabled={!text().trim() || !ready() || nb.answering() !== null}
        >
          <SendIcon />
        </button>
      </div>
      <p class="mt-2 text-sm text-ink-2">
        Answers can be wrong. Check the passages they cite.
      </p>
    </form>
  );
}
