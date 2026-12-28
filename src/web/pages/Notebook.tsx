import { useParams } from "@solidjs/router";
import {
  createMemo,
  createSignal,
  Match,
  Show,
  Switch,
  untrack,
} from "solid-js";
import type { NotebookBundle } from "../../lib/types.ts";
import { Header } from "../components/Header.tsx";
import {
  ChatIcon,
  PencilIcon,
  StudioIcon,
  TextIcon,
} from "../components/Icons.tsx";
import { ReindexBanner } from "../components/ReindexBanner.tsx";
import { ApiError, errorText, getJson } from "../lib/api.ts";
import { plural } from "../lib/format.ts";
import { pageTitle } from "../lib/title.ts";
import { Conversation } from "../notebook/Conversation.tsx";
import { SourceDrawer } from "../notebook/SourceDrawer.tsx";
import { SourcesPane } from "../notebook/SourcesPane.tsx";
import {
  createNotebookState,
  NotebookContext,
  type NotebookState,
} from "../notebook/state.ts";
import { ItemViewer } from "../studio/ItemViewer.tsx";
import { StudioPane } from "../studio/StudioPane.tsx";
import NotFound from "./NotFound.tsx";

export default function NotebookPage() {
  const params = useParams();
  // A bundle per id: opening another notebook starts from scratch.
  const loaded = createMemo(async () => {
    const id = params.id ?? "";
    try {
      return await getJson<NotebookBundle>(
        `/api/notebooks/${encodeURIComponent(id)}/bundle`,
      );
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.status === 404 || err.status === 400)
      ) {
        return null;
      }
      throw err;
    }
  });
  return (
    <Show
      when={loaded()}
      keyed
      fallback={
        <NotFound message="This notebook was deleted, or it belongs to someone else." />
      }
    >
      {(bundle) => <Desk bundle={bundle} />}
    </Show>
  );
}

type Tab = "sources" | "chat" | "studio";

/** Remembered per browser: people have different screens. */
function savedFlag(key: string) {
  const [open, setOpen] = createSignal(localStorage.getItem(key) !== "closed");
  return [
    open,
    (next: boolean) => {
      localStorage.setItem(key, next ? "open" : "closed");
      setOpen(next);
    },
  ] as const;
}

function Desk(props: { bundle: NotebookBundle }) {
  // The bundle is what we start from; it never changes (see `keyed` above).
  const bundle = untrack(() => props.bundle);
  const state = createNotebookState(bundle);
  pageTitle(() => state.notebook.title);
  const [tab, setTab] = createSignal<Tab>(
    bundle.sources.length ? "chat" : "sources",
  );
  const [sourcesOpen, setSourcesOpen] = savedFlag("sourcesPane");
  const [studioOpen, setStudioOpen] = savedFlag("studioPane");

  return (
    <NotebookContext value={state}>
      <div class="flex h-dvh flex-col">
        <Header>
          <Title state={state} />
        </Header>
        <ReindexBanner />
        <div
          class="grid min-h-0 flex-1 lg:grid-cols-[var(--left)_minmax(0,1fr)_var(--right)] lg:gap-1"
          style={{
            "--left": sourcesOpen() ? "clamp(13rem, 19vw, 19rem)" : "3rem",
            "--right": studioOpen() ? "clamp(15rem, 23vw, 23rem)" : "3rem",
          }}
        >
          <div
            class={[
              "min-h-0 min-w-0 lg:block",
              tab() === "sources" ? "block" : "hidden",
            ]}
          >
            <SourcesPane open={sourcesOpen()} setOpen={setSourcesOpen} />
          </div>
          <div
            class={[
              "min-h-0 min-w-0 lg:block lg:pb-3",
              tab() === "chat" ? "block" : "hidden",
            ]}
          >
            <Conversation />
          </div>
          <div
            class={[
              "min-h-0 min-w-0 lg:block",
              tab() === "studio" ? "block" : "hidden",
            ]}
          >
            <StudioPane open={studioOpen()} setOpen={setStudioOpen} />
          </div>
        </div>
        <Tabs
          tab={tab()}
          setTab={setTab}
          sources={plural(state.sources.length, "source")}
        />
      </div>
      <Show when={state.openSource()} keyed>
        {(open) => <SourceDrawer {...open} />}
      </Show>
      <Show when={state.openItem()} keyed>
        {(id) => (
          <Show when={state.items.find((i) => i.id === id)}>
            {(item) => <ItemViewer item={item()} />}
          </Show>
        )}
      </Show>
    </NotebookContext>
  );
}

/** Small screens show one part at a time. */
function Tabs(props: { tab: Tab; setTab: (t: Tab) => void; sources: string }) {
  const tab = (id: Tab, label: () => string) => (
    <button
      type="button"
      aria-current={props.tab === id ? "page" : undefined}
      class={[
        "flex flex-1 flex-col items-center gap-0.5 pt-2 pb-1.5 text-sm",
        props.tab === id ? "font-semibold text-pen" : "text-ink-2",
      ]}
      onClick={() => props.setTab(id)}
    >
      <Switch>
        <Match when={id === "sources"}>
          <TextIcon />
        </Match>
        <Match when={id === "chat"}>
          <ChatIcon />
        </Match>
        <Match when={id === "studio"}>
          <StudioIcon />
        </Match>
      </Switch>
      {label()}
    </button>
  );
  return (
    <nav
      aria-label="Parts of this notebook"
      class="flex border-t border-rule bg-desk pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {tab("sources", () => props.sources)}
      {tab("chat", () => "Questions")}
      {tab("studio", () => "Studio")}
    </nav>
  );
}

function Title(props: { state: NotebookState }) {
  const [draft, setDraft] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  async function save() {
    const title = draft()?.trim();
    setDraft(null);
    if (!title || title === props.state.notebook.title) return;
    try {
      setError(null);
      await props.state.rename(title);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div class="min-w-0">
      <Show
        when={draft() !== null}
        fallback={
          <h1 class="flex min-w-0">
            <button
              type="button"
              class="group flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-desk-2"
              title="Rename"
              onClick={() => setDraft(props.state.notebook.title)}
            >
              <span class="truncate text-lg">{props.state.notebook.title}</span>
              <PencilIcon class="text-ink-2 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
            </button>
          </h1>
        }
      >
        <input
          class="field max-w-xl font-title text-lg font-semibold"
          aria-label="Title of the notebook"
          maxlength={200}
          ref={(el) => {
            requestAnimationFrame(() => {
              el.focus();
              el.select();
            });
          }}
          value={draft() ?? ""}
          onInput={(e) => setDraft(e.currentTarget.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setDraft(null);
          }}
        />
      </Show>
      <Show when={error()}>
        <p role="alert" class="truncate px-2 text-sm text-danger">
          {error()}
        </p>
      </Show>
    </div>
  );
}
