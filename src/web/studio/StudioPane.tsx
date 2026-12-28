import { createSignal, For, Match, Show, Switch, untrack } from "solid-js";
import type { StudioItem, StudioItemKind } from "../../lib/types.ts";
import { Spinner } from "../components/Form.tsx";
import { MoreIcon, RetryIcon, TrashIcon } from "../components/Icons.tsx";
import { Menu, type MenuItem } from "../components/Menu.tsx";
import { errorText } from "../lib/api.ts";
import { getLogger } from "../lib/logger.ts";
import { PaneHeader } from "../notebook/PaneHeader.tsx";
import { useNotebook } from "../notebook/use.ts";
import { KINDS, kindOf } from "./kinds.tsx";
import { NewInfographic } from "./NewInfographic.tsx";
import { NewItem } from "./NewItem.tsx";

const log = getLogger("studio");

/** The right side of the desk: things to make, things made, and a note. */
export function StudioPane(props: {
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const nb = useNotebook();
  const [making, setMaking] = createSignal<StudioItemKind | null>(null);
  const hasSource = () => nb.sources.some((s) => s.status === "ready");
  return (
    <section class="flex h-full flex-col" aria-label="Studio">
      <PaneHeader
        title="Studio"
        side="right"
        open={props.open}
        setOpen={props.setOpen}
      />
      <div
        class={[
          "flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 pt-1 pb-4 sm:px-5 lg:px-3 lg:pb-3",
          { "lg:hidden": !props.open },
        ]}
      >
        <div>
          <ul class="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-1.5">
            <For each={KINDS}>
              {(kind) => (
                <li>
                  <button
                    type="button"
                    class="tile"
                    disabled={!hasSource()}
                    onClick={() => setMaking(kind.id)}
                  >
                    <kind.icon class="size-6" />
                    {kind.label}
                  </button>
                </li>
              )}
            </For>
          </ul>
          <Show when={!hasSource()}>
            <p class="mt-2 text-sm text-ink-2">
              Add a source, and the Studio can make these out of it.
            </p>
          </Show>
        </div>
        <Show when={nb.items.length}>
          <ul
            aria-label="Made in the Studio"
            class="max-h-[34%] min-h-24 shrink-0 space-y-0.5 overflow-y-auto border-t border-rule pt-3"
          >
            <For each={nb.items} keyed={(i) => i.id}>
              {(item) => (
                <ItemRow
                  item={item()}
                  onDrawAgain={() => setMaking("infographic")}
                />
              )}
            </For>
          </ul>
        </Show>
        <Note />
      </div>
      <Show when={making()} keyed>
        {(kind) =>
          kind === "infographic" ? (
            <NewInfographic onClose={() => setMaking(null)} />
          ) : (
            <NewItem kind={kind} onClose={() => setMaking(null)} />
          )
        }
      </Show>
    </section>
  );
}

function ItemRow(props: { item: StudioItem; onDrawAgain: () => void }) {
  const nb = useNotebook();
  const [error, setError] = createSignal<string | null>(null);
  const kind = untrack(() => kindOf(props.item.kind));
  const attempt = (what: Promise<unknown>) => {
    setError(null);
    void what.catch((err) => {
      log.warn("studio item", { error: errorText(err) });
      setError(errorText(err));
    });
  };
  const progress = () => {
    const { step, kind: k, mermaid, iteration, title } = props.item;
    if (step) return `${title}: ${step.toLowerCase()}`;
    if (k !== "infographic") return `Writing ${kind.a}`;
    return mermaid
      ? `Improving version ${iteration ?? 1}`
      : "Drawing the first version";
  };
  const again = () =>
    props.item.kind === "infographic"
      ? props.onDrawAgain()
      : attempt(nb.retryItem(props.item));
  const actions = (): MenuItem[] => [
    ...(props.item.status === "failed"
      ? [{ label: "Try again", icon: () => <RetryIcon />, onSelect: again }]
      : []),
    {
      label: props.item.status === "generating" ? "Stop" : "Delete",
      icon: () => <TrashIcon />,
      danger: true,
      onSelect: () => attempt(nb.removeItem(props.item.id)),
    },
  ];
  return (
    <li class="flex flex-wrap items-start rounded-md hover:bg-desk-2">
      <Switch>
        <Match when={props.item.status === "ready"}>
          <button
            type="button"
            class="flex min-w-0 flex-1 items-start gap-2.5 rounded-md px-2 py-2 text-left"
            onClick={() => nb.setOpenItem(props.item.id)}
          >
            <kind.icon class="mt-0.5 text-ink-2" />
            <span class="line-clamp-2 min-w-0 wrap-anywhere">
              <span class="sr-only">{kind.label}: </span>
              {props.item.title}
            </span>
          </button>
        </Match>
        <Match when={props.item.status === "generating"}>
          <div class="min-w-0 flex-1 px-2 py-2" role="status">
            <Spinner label={progress()} />
            <Show
              when={props.item.kind === "infographic" && props.item.mermaid}
            >
              <button
                type="button"
                class="link mt-1 block text-sm"
                onClick={() => attempt(nb.keepInfographic(props.item))}
              >
                Keep this version
              </button>
            </Show>
          </div>
        </Match>
        <Match when={props.item.status === "failed"}>
          <div class="min-w-0 flex-1 px-2 py-2">
            <p class="line-clamp-4 text-danger wrap-anywhere">
              <span class="sr-only">{kind.label}: </span>
              {props.item.error ?? "This couldn't be made."}
            </p>
            <button type="button" class="link mt-1 text-sm" onClick={again}>
              Try again
            </button>
          </div>
        </Match>
      </Switch>
      <Menu
        label={`Options for ${props.item.title}`}
        trigger={<MoreIcon />}
        items={actions()}
      />
      <Show when={error()}>
        <p role="alert" class="w-full px-2 pb-2 text-sm text-danger">
          {error()}
        </p>
      </Show>
    </li>
  );
}

function Note() {
  const nb = useNotebook();
  const status = () => {
    const s = nb.noteStatus();
    if (typeof s === "object") return `Not saved. ${s.error}`;
    return s === "saving" ? "Saving" : nb.note() ? "Saved" : "";
  };
  return (
    <div class="flex min-h-48 flex-1 flex-col">
      <div class="mb-1.5 flex items-baseline justify-between gap-3">
        <h2 class="text-lg">Note</h2>
        <span
          role="status"
          class={[
            "text-sm",
            typeof nb.noteStatus() === "object" ? "text-danger" : "text-ink-2",
          ]}
        >
          {status()}
        </span>
      </div>
      <textarea
        class="ruled w-full flex-1 resize-none rounded-md bg-sheet"
        aria-label="Your note"
        placeholder="Write here, or save an answer to it."
        value={nb.note()}
        onInput={(e) => nb.writeNote(e.currentTarget.value)}
      />
    </div>
  );
}
