import { useNavigate } from "@solidjs/router";
import { createMemo, createSignal, For, refresh, Show } from "solid-js";
import type { Notebook } from "../../lib/types.ts";
import { Confirm } from "../components/Confirm.tsx";
import { Dialog } from "../components/Dialog.tsx";
import { ErrorText, Field } from "../components/Form.tsx";
import { Footer, Header } from "../components/Header.tsx";
import {
  CheckIcon,
  DownIcon,
  MoreIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
} from "../components/Icons.tsx";
import { Menu } from "../components/Menu.tsx";
import { ReindexBanner } from "../components/ReindexBanner.tsx";
import { errorText, getJson, send } from "../lib/api.ts";
import { pick, plural, shortDate } from "../lib/format.ts";
import { pageTitle } from "../lib/title.ts";

const SORTS = {
  recent: "Last changed",
  oldest: "Oldest first",
  az: "Title A to Z",
  za: "Title Z to A",
} as const;
type Sort = keyof typeof SORTS;

function savedSort(): Sort {
  const v = localStorage.getItem("shelfSort");
  return v && v in SORTS ? (v as Sort) : "recent";
}

const compare: Record<Sort, (a: Notebook, b: Notebook) => number> = {
  recent: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  oldest: (a, b) => a.createdAt.localeCompare(b.createdAt),
  az: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }),
  za: (a, b) => b.title.localeCompare(a.title, undefined, { numeric: true }),
};

export default function Shelf() {
  pageTitle(() => "Notebooks");
  const navigate = useNavigate();
  const notebooks = createMemo(() => getJson<Notebook[]>("/api/notebooks"));
  const [query, setQuery] = createSignal("");
  const [sort, setSort] = createSignal<Sort>(savedSort());
  const [renaming, setRenaming] = createSignal<Notebook | null>(null);
  const [deleting, setDeleting] = createSignal<Notebook | null>(null);
  const [creating, setCreating] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const shown = createMemo(() => {
    const q = query().trim().toLowerCase();
    return notebooks()
      .filter((n) => n.title.toLowerCase().includes(q))
      .sort(compare[sort()]);
  });

  async function create() {
    setCreating(true);
    setError(null);
    try {
      const nb = await send<Notebook>("POST", "/api/notebooks", {});
      navigate(`/notebooks/${nb.id}`);
    } catch (err) {
      setError(errorText(err));
      setCreating(false);
    }
  }

  return (
    <div class="flex min-h-dvh flex-col">
      <Header />
      <ReindexBanner />
      <main class="mx-auto w-full max-w-6xl px-4 pt-6 pb-12 sm:px-8 sm:pt-10">
        <div class="mb-8 flex flex-wrap items-center gap-x-6 gap-y-4">
          <h1 class="mr-auto text-3xl sm:text-4xl">Your notebooks</h1>
          <Show when={notebooks().length > 1}>
            <div class="flex w-full items-center gap-2 sm:w-auto">
              <label class="relative flex-1 sm:w-56">
                <span class="sr-only">Search notebooks</span>
                <SearchIcon class="pointer-events-none absolute top-2.5 left-3 text-ink-2" />
                <input
                  type="search"
                  class="field pl-10"
                  placeholder="Search"
                  value={query()}
                  onInput={(e) => setQuery(e.currentTarget.value)}
                />
              </label>
              <Menu
                label={`Sort by: ${SORTS[sort()]}`}
                triggerClass="btn"
                trigger={
                  <>
                    <span class="hidden sm:inline">{SORTS[sort()]}</span>
                    <span class="sm:hidden">Sort</span>
                    <DownIcon />
                  </>
                }
                items={(Object.keys(SORTS) as Sort[]).map((key) => ({
                  label: SORTS[key],
                  selected: sort() === key,
                  icon: () => (
                    <CheckIcon class={sort() === key ? "" : "invisible"} />
                  ),
                  onSelect: () => {
                    localStorage.setItem("shelfSort", key);
                    setSort(key);
                  },
                }))}
              />
            </div>
          </Show>
        </div>
        <ErrorText message={error()} class="mb-4" />

        <ul class="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))]">
          <Show when={!query().trim()}>
            <li class="aspect-3/4">
              <button
                type="button"
                class="flex h-full w-full flex-col items-center justify-center gap-3 rounded-[0.2rem_0.6rem_0.6rem_0.2rem] border-2 border-dashed border-field font-semibold text-ink-2 hover:border-pen hover:text-pen"
                disabled={creating()}
                onClick={create}
              >
                <PlusIcon class="h-8 w-8" />
                New notebook
              </button>
            </li>
          </Show>
          <For each={shown()} keyed={(n) => n.id}>
            {(nb) => (
              <Book
                notebook={nb()}
                onRename={() => setRenaming(nb())}
                onDelete={() => setDeleting(nb())}
              />
            )}
          </For>
        </ul>
        <Show when={query().trim() && shown().length === 0}>
          <p class="text-ink-2">
            No notebook is called “{query().trim()}”.{" "}
            <button type="button" class="link" onClick={() => setQuery("")}>
              Show all
            </button>
          </p>
        </Show>
        <Show when={notebooks().length === 0}>
          <p class="mt-8 max-w-prose text-ink-2">
            Start a notebook for one subject, put your documents, web pages and
            videos in it, and ask it questions. Every answer shows which passage
            it came from.
          </p>
        </Show>
      </main>
      <Footer />

      <Show when={renaming()}>
        {(nb) => (
          <Rename
            notebook={nb()}
            onClose={() => setRenaming(null)}
            onDone={() => refresh(notebooks)}
          />
        )}
      </Show>
      <Show when={deleting()}>
        {(nb) => (
          <Confirm
            title={`Delete “${nb().title}”?`}
            action="Delete notebook"
            danger
            onClose={() => setDeleting(null)}
            onConfirm={async () => {
              await send("DELETE", `/api/notebooks/${nb().id}`);
              refresh(notebooks);
            }}
          >
            <p>
              Its {plural(nb().sourceCount, "source")}, conversation, note and
              Studio items go with it. This can't be undone.
            </p>
          </Confirm>
        )}
      </Show>
    </div>
  );
}

function Book(props: {
  notebook: Notebook;
  onRename: () => void;
  onDelete: () => void;
}) {
  return (
    <li class="relative aspect-3/4">
      <a
        href={`/notebooks/${props.notebook.id}`}
        class={[
          "book",
          `book-${props.notebook.cover ?? pick(props.notebook.id, 6) + 1}`,
        ]}
      >
        <span class="book-label">
          <strong class="line-clamp-4 min-h-[2.5em] font-title text-[0.9375rem] leading-tight font-semibold wrap-break-word hyphens-auto sm:text-base">
            {props.notebook.title}
          </strong>
          <span class="mt-2">
            {props.notebook.sourceCount
              ? plural(props.notebook.sourceCount, "source")
              : "Empty"}
          </span>
          <span>{shortDate(props.notebook.updatedAt)}</span>
        </span>
      </a>
      <div class="absolute right-1.5 bottom-1.5">
        <Menu
          label={`Options for ${props.notebook.title}`}
          trigger={<MoreIcon />}
          triggerClass="icon-btn text-plate! hover:bg-[rgb(0_0_0/0.25)]!"
          items={[
            {
              label: "Rename",
              icon: () => <PencilIcon />,
              onSelect: props.onRename,
            },
            {
              label: "Delete",
              icon: () => <TrashIcon />,
              danger: true,
              onSelect: props.onDelete,
            },
          ]}
        />
      </div>
    </li>
  );
}

function Rename(props: {
  notebook: Notebook;
  onClose: () => void;
  onDone: () => void;
}) {
  const [title, setTitle] = createSignal(() => props.notebook.title);
  const [error, setError] = createSignal<string | null>(null);
  async function save(e: SubmitEvent) {
    e.preventDefault();
    try {
      await send("PATCH", `/api/notebooks/${props.notebook.id}`, {
        title: title(),
      });
      props.onDone();
      props.onClose();
    } catch (err) {
      setError(errorText(err));
    }
  }
  return (
    <Dialog title="Rename notebook" onClose={props.onClose}>
      <form class="space-y-4 px-5 py-4" onSubmit={save}>
        <Field label="Title">
          {({ id }) => (
            <input
              id={id}
              class="field"
              maxlength={200}
              required
              value={title()}
              onInput={(e) => setTitle(e.currentTarget.value)}
              onFocus={(e) => e.currentTarget.select()}
            />
          )}
        </Field>
        <ErrorText message={error()} />
        <div class="flex justify-end gap-2">
          <button type="button" class="btn" onClick={() => props.onClose()}>
            Cancel
          </button>
          <button type="submit" class="btn btn-pen">
            Rename
          </button>
        </div>
      </form>
    </Dialog>
  );
}
