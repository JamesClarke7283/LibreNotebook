// Everything one open notebook knows and does. Created by NotebookPage,
// shared with its panels through context.

import {
  createContext,
  createSignal,
  createStore,
  onSettled,
  reconcile,
} from "solid-js";
import type {
  ChatEvent,
  ChatMessage,
  Citation,
  Notebook,
  NotebookBundle,
  SourceListItem,
  StudioItem,
  StudioOptions,
} from "../../lib/types.ts";
import { ApiError, errorText, getJson, request, send } from "../lib/api.ts";
import { getLogger } from "../lib/logger.ts";
import { renderMermaid, svgToPng } from "../lib/mermaid.ts";

const log = getLogger("notebook");

/** Everything but infographics, which are made differently. */
export type WrittenKind = Exclude<StudioItem["kind"], "infographic">;

export interface InfographicOptions {
  language: string;
  orientation: "Landscape" | "Portrait" | "Square";
  style: string;
  detail: "Concise" | "Standard" | "Detailed";
  description: string;
}

/** Id of the answer that's being written. */
export const DRAFT = "draft";

export type NotebookState = ReturnType<typeof createNotebookState>;
export const NotebookContext = createContext<NotebookState>();

export function createNotebookState(bundle: NotebookBundle) {
  const id = bundle.notebook.id;
  const base = `/api/notebooks/${id}`;

  const [notebook, setNotebook] = createStore<Notebook>(bundle.notebook);
  const [sources, setSources] = createStore<SourceListItem[]>(bundle.sources);
  const [messages, setMessages] = createStore<ChatMessage[]>(bundle.messages);
  const [items, setItems] = createStore<StudioItem[]>(bundle.studioItems);

  /** Which question is being answered right now. */
  const [answering, setAnswering] = createSignal<string | null>(null);
  const [chatError, setChatError] = createSignal<{
    /** null: the question itself never arrived. */
    questionId: string | null;
    message: string;
  } | null>(null);

  const [note, setNote] = createSignal(bundle.note);
  const [noteStatus, setNoteStatus] = createSignal<
    "saved" | "saving" | { error: string }
  >("saved");

  const [openSource, setOpenSource] = createSignal<{
    sourceId: string;
    citation?: Citation;
  } | null>(null);
  const [openItem, setOpenItem] = createSignal<string | null>(null);

  let alive = true;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const t = setTimeout(() => {
        timers.delete(t);
        resolve();
      }, ms);
      timers.add(t);
    });

  // ------------------------------------------------------------ sources

  let watchingSources = false;

  /** Follow sources that are being read until all of them are done. */
  async function watchSources(): Promise<void> {
    if (watchingSources) return;
    watchingSources = true;
    try {
      let busy = true;
      while (alive && busy) {
        await sleep(1200);
        if (!alive) return;
        try {
          const list = await getJson<SourceListItem[]>(`${base}/sources`);
          busy = list.some((s) => s.status === "pending");
          setSources((s) => {
            reconcile(list, "id")(s);
          });
          if (!busy && !notebook.summary) void watchSummary(true);
        } catch (err) {
          log.debug("source poll failed", { error: errorText(err) });
        }
      }
    } finally {
      watchingSources = false;
    }
  }

  async function addSource(body: BodyInit | object): Promise<void> {
    const isForm = body instanceof FormData;
    const res = await request(`${base}/sources`, {
      method: "POST",
      headers: isForm ? undefined : { "Content-Type": "application/json" },
      body: isForm ? body : JSON.stringify(body),
    });
    const added = (await res.json()) as SourceListItem;
    setSources((s) => {
      s.push(added);
    });
    void watchSources();
  }

  async function removeSource(sourceId: string): Promise<void> {
    await send("DELETE", `${base}/sources/${sourceId}`);
    setSources((s) => s.filter((x) => x.id !== sourceId));
  }

  async function retrySource(sourceId: string): Promise<void> {
    const updated = await send<SourceListItem>(
      "POST",
      `${base}/sources/${sourceId}/retry`,
    );
    setSources((s) => {
      const at = s.findIndex((x) => x.id === sourceId);
      if (at >= 0) s[at] = updated;
    });
    void watchSources();
  }

  /** Highlighter of a source: 1–6 in the order they were added, 0 if the
   *  source is gone. */
  function colourOf(sourceId: string): number {
    const at = sources.findIndex((s) => s.id === sourceId);
    return at < 0 ? 0 : (at % 6) + 1;
  }

  // ------------------------------------------------------------ overview

  let watchingSummary = false;

  async function watchSummary(expectStart = false): Promise<void> {
    if (watchingSummary) return;
    watchingSummary = true;
    try {
      while (alive) {
        const s = await getJson<
          Pick<
            Notebook,
            "summary" | "suggestedQuestions" | "summaryStatus" | "summaryError"
          >
        >(`${base}/summary`);
        setNotebook((n) => {
          Object.assign(n, s);
        });
        if (s.summaryStatus !== "generating" && !expectStart) return;
        expectStart = false;
        await sleep(2000);
      }
    } catch (err) {
      log.debug("overview poll failed", { error: errorText(err) });
    } finally {
      watchingSummary = false;
    }
  }

  async function rewriteSummary(): Promise<void> {
    await send("POST", `${base}/summary`);
    setNotebook((n) => {
      n.summaryStatus = "generating";
    });
    void watchSummary(true);
  }

  async function rename(title: string): Promise<void> {
    const updated = await send<Notebook>("PATCH", base, { title });
    setNotebook((n) => {
      n.title = updated.title;
    });
  }

  // ------------------------------------------------------------ chat

  const updateDraft = (fn: (draft: ChatMessage) => void) =>
    setMessages((all) => {
      const draft = all.find((m) => m.id === DRAFT);
      if (draft) fn(draft);
    });

  /** Ask something new, or answer an earlier question again. */
  async function ask(
    what: { message: string } | { replyToId: string },
  ): Promise<void> {
    if (answering()) return;
    let questionId = "replyToId" in what ? what.replyToId : null;
    setAnswering(questionId ?? DRAFT);
    setChatError(null);

    const startAnswer = (replyToId: string) => {
      questionId = replyToId;
      setAnswering(replyToId);
      setMessages((all) => {
        all.push({
          id: DRAFT,
          notebookId: id,
          role: "assistant",
          content: "",
          createdAt: new Date().toISOString(),
          replyToId,
        });
      });
    };

    const onEvent = (event: ChatEvent) => {
      switch (event.type) {
        case "start":
          if ("message" in what) {
            setMessages((all) => {
              all.push(event.userMessage);
            });
          }
          startAnswer(event.userMessage.id);
          break;
        case "citations":
          updateDraft((d) => {
            d.citations = event.citations;
          });
          break;
        case "token":
          updateDraft((d) => {
            d.content += event.text;
          });
          break;
        case "highlights":
          break; // The saved message in "done" has them.
        case "done":
          setMessages((all) => {
            const at = all.findIndex((m) => m.id === DRAFT);
            if (at >= 0) all[at] = event.message;
          });
          break;
        case "error":
          throw new Error(event.error);
      }
    };

    try {
      const res = await request(`${base}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(what),
      });
      let finished = false;
      for await (const event of readEvents(res)) {
        onEvent(event);
        finished ||= event.type === "done";
      }
      if (!finished) {
        throw new Error("The connection dropped before the answer was done.");
      }
    } catch (err) {
      setChatError({ questionId, message: errorText(err) });
      // Keep what arrived; the server saved it too.
      setMessages((all) => all.filter((m) => m.id !== DRAFT || m.content));
      updateDraft((d) => {
        d.id = `partial-${Date.now()}`;
      });
      if (!questionId) throw err;
    } finally {
      setAnswering(null);
    }
  }

  // ------------------------------------------------------------ note

  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  let unsavedNote: string | null = null;

  async function flushNote(): Promise<void> {
    clearTimeout(noteTimer);
    if (unsavedNote === null) return;
    const text = unsavedNote;
    unsavedNote = null;
    try {
      // keepalive: this also runs while the page is being closed.
      await request(`${base}/note`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        keepalive: text.length < 30_000,
      });
      if (unsavedNote === null) setNoteStatus("saved");
    } catch (err) {
      unsavedNote ??= text;
      setNoteStatus({ error: errorText(err) });
    }
  }

  function writeNote(text: string): void {
    setNote(text);
    setNoteStatus("saving");
    unsavedNote = text;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(flushNote, 700);
  }

  function addToNote(text: string): void {
    const before = (unsavedNote ?? note()).trimEnd();
    writeNote(before ? `${before}\n\n${text}\n` : `${text}\n`);
  }

  // ------------------------------------------------------------ studio

  const putItem = (item: StudioItem) =>
    setItems((all) => {
      const at = all.findIndex((x) => x.id === item.id);
      if (at >= 0) reconcile(item, "id")(all[at]);
      else all.unshift(item);
    });

  const driving = new Set<string>();

  /** Showing something the moment it's done is nice, unless you've
   *  started doing something else. */
  const isBusyElsewhere = () =>
    document.querySelector("dialog[open]") !== null ||
    document.activeElement?.matches("textarea, input") === true;

  /**
   * See an item through until it's ready. For an infographic the model
   * needs to look at what it drew, and only a browser can draw it, so each
   * new version is rendered here and sent back for the next round.
   */
  async function drive(itemId: string, openWhenDone: boolean): Promise<void> {
    if (driving.has(itemId)) return;
    driving.add(itemId);
    let seen = 0;
    try {
      while (alive) {
        const item = await getJson<StudioItem>(`${base}/studio/${itemId}`);
        putItem(item);
        if (item.status !== "generating") {
          if (item.status === "ready" && openWhenDone && !isBusyElsewhere())
            setOpenItem(item.id);
          return;
        }
        const version = item.iteration ?? 0;
        if (!item.inFlight && version > seen && item.mermaid && item.jobId) {
          seen = version;
          await requestRefinement(item.jobId, item.mermaid);
        }
        await sleep(1000);
      }
    } catch (err) {
      // 404: deleted while it was being made.
      if (err instanceof ApiError && err.status === 404) return;
      log.warn("lost track of a studio item", { error: errorText(err) });
    } finally {
      driving.delete(itemId);
    }
  }

  async function requestRefinement(
    jobId: string,
    mermaid: string,
  ): Promise<void> {
    const form = new FormData();
    form.set("jobId", jobId);
    try {
      const svg = await renderMermaid(mermaid, "light");
      form.set("image", await svgToPng(svg, "light"), "version.png");
    } catch (err) {
      // The model gets to read what was wrong with its syntax instead.
      form.set("renderError", errorText(err));
    }
    try {
      await request(`${base}/studio/infographic/refine`, {
        method: "POST",
        body: form,
      });
    } catch (err) {
      // 409/404: another tab got there first, or it just finished.
      if (err instanceof ApiError && (err.status === 409 || err.status === 404))
        return;
      throw err;
    }
  }

  async function makeItem(
    kind: WrittenKind,
    options: StudioOptions,
  ): Promise<void> {
    const item = await send<StudioItem>("POST", `${base}/studio`, {
      kind,
      ...options,
    });
    putItem(item);
    void drive(item.id, true);
  }

  /** Make the same thing again, in place of the one that failed. */
  async function retryItem(item: StudioItem): Promise<void> {
    if (item.kind === "infographic" || !item.options) return;
    await makeItem(item.kind, item.options);
    await removeItem(item.id);
  }

  /** Have the speech server read out something that already exists. */
  async function recordItem(itemId: string): Promise<void> {
    putItem(await send<StudioItem>("POST", `${base}/studio/${itemId}/record`));
    void drive(itemId, false);
  }

  async function makeInfographic(options: InfographicOptions): Promise<void> {
    const { studioItemId } = await send<{ studioItemId: string }>(
      "POST",
      `${base}/studio/infographic/start`,
      options,
    );
    void drive(studioItemId, true);
  }

  /** Stop improving and keep the version we have. */
  async function keepInfographic(item: StudioItem): Promise<void> {
    await send("POST", `${base}/studio/infographic/finalise`, {
      jobId: item.jobId,
    });
    putItem(await getJson<StudioItem>(`${base}/studio/${item.id}`));
  }

  async function removeItem(itemId: string): Promise<void> {
    await send("DELETE", `${base}/studio/${itemId}`);
    setItems((all) => all.filter((x) => x.id !== itemId));
  }

  // ------------------------------------------------------------ lifecycle

  onSettled(() => {
    // Pick up whatever was still going when the page was last closed.
    if (bundle.sources.some((s) => s.status === "pending")) void watchSources();
    if (bundle.notebook.summaryStatus === "generating") void watchSummary();
    for (const item of bundle.studioItems) {
      if (item.status === "generating") void drive(item.id, false);
    }
    const saveNow = () => void flushNote();
    addEventListener("pagehide", saveNow);
    return () => {
      alive = false;
      for (const t of timers) clearTimeout(t);
      removeEventListener("pagehide", saveNow);
      saveNow();
    };
  });

  return {
    id,
    base,
    notebook,
    sources,
    messages,
    items,
    answering,
    chatError,
    note,
    noteStatus,
    openSource,
    setOpenSource,
    openItem,
    setOpenItem,
    addSource,
    removeSource,
    retrySource,
    colourOf,
    rewriteSummary,
    rename,
    ask,
    writeNote,
    addToNote,
    makeItem,
    retryItem,
    recordItem,
    makeInfographic,
    keepInfographic,
    removeItem,
  };
}

/** Newline-delimited JSON, as it arrives. */
async function* readEvents(res: Response): AsyncGenerator<ChatEvent> {
  if (!res.body) return;
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim()) yield JSON.parse(line) as ChatEvent;
    }
  }
}
