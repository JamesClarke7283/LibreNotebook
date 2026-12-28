import { createSignal, For, Match, Show, Switch } from "solid-js";
import type { SourceKind, SourceListItem } from "../../lib/types.ts";
import { Confirm } from "../components/Confirm.tsx";
import { Spinner } from "../components/Form.tsx";
import {
  ExternalIcon,
  GlobeIcon,
  MoreIcon,
  PdfIcon,
  PlusIcon,
  RetryIcon,
  TextIcon,
  TrashIcon,
  VideoIcon,
} from "../components/Icons.tsx";
import { Menu } from "../components/Menu.tsx";
import { errorText } from "../lib/api.ts";
import { AddSource } from "./AddSource.tsx";
import { PaneHeader } from "./PaneHeader.tsx";
import { useNotebook } from "./use.ts";

export function SourcesPane(props: {
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const nb = useNotebook();
  const [adding, setAdding] = createSignal(false);
  const [deleting, setDeleting] = createSignal<SourceListItem | null>(null);
  return (
    <section class="flex h-full flex-col" aria-label="Sources">
      <PaneHeader
        title="Sources"
        side="left"
        open={props.open}
        setOpen={props.setOpen}
      />
      <div
        class={[
          "min-h-0 flex-1 overflow-y-auto px-3 pb-4 sm:px-5 lg:px-3",
          { "lg:hidden": !props.open },
        ]}
      >
        <button
          type="button"
          class="btn mb-3 w-full"
          onClick={() => setAdding(true)}
        >
          <PlusIcon />
          Add source
        </button>
        <ul class="space-y-0.5">
          <For each={nb.sources} keyed={(s) => s.id}>
            {(source) => (
              <SourceRow
                source={source()}
                onDelete={() => setDeleting({ ...source() })}
              />
            )}
          </For>
        </ul>
        <Show when={nb.sources.length === 0}>
          <p class="text-ink-2">
            Web pages, videos, PDFs or text you paste. Everything you ask here
            is answered from them.
          </p>
        </Show>
      </div>
      <Show when={adding()}>
        <AddSource onClose={() => setAdding(false)} />
      </Show>
      <Show when={deleting()}>
        {(source) => (
          <Confirm
            title={`Delete “${source().name}”?`}
            action="Delete source"
            danger
            onClose={() => setDeleting(null)}
            onConfirm={() => nb.removeSource(source().id)}
          >
            <p>
              New answers won't use it any more. Answers that cite it keep the
              passages they quoted.
            </p>
          </Confirm>
        )}
      </Show>
    </section>
  );
}

function SourceRow(props: { source: SourceListItem; onDelete: () => void }) {
  const nb = useNotebook();
  const [error, setError] = createSignal<string | null>(null);

  async function retry() {
    try {
      setError(null);
      await nb.retrySource(props.source.id);
    } catch (err) {
      setError(errorText(err));
    }
  }

  const progress = () => {
    const p = props.source.progress;
    if (!props.source.progress?.total || !p) return "Reading";
    return `Indexing, ${Math.round((100 * p.current) / p.total)}%`;
  };

  return (
    <li
      class="group flex items-start rounded-md hover:bg-desk-2"
      style={{ "--hl": `var(--hl-${nb.colourOf(props.source.id)})` }}
    >
      <button
        type="button"
        class="flex min-w-0 flex-1 items-start gap-2.5 rounded-md py-2 pl-2 text-left"
        onClick={() => nb.setOpenSource({ sourceId: props.source.id })}
      >
        <span
          class="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-[0.25rem] bg-(--hl) text-sm text-plate-ink"
          title={KIND[props.source.kind]}
        >
          <KindIcon kind={props.source.kind} />
        </span>
        <span class="min-w-0">
          <span class="line-clamp-2 wrap-anywhere">{props.source.name}</span>
          <Switch>
            <Match when={props.source.status === "pending"}>
              <span class="block text-sm text-ink-2">
                <Spinner label={progress()} />
              </span>
            </Match>
            <Match when={props.source.status === "failed"}>
              <span class="block text-sm text-danger wrap-anywhere">
                {props.source.error ?? "This couldn't be read."}
              </span>
            </Match>
          </Switch>
          <Show when={error()}>
            <span class="block text-sm text-danger" role="alert">
              {error()}
            </span>
          </Show>
        </span>
      </button>
      <Menu
        label={`Options for ${props.source.name}`}
        trigger={<MoreIcon />}
        items={[
          ...(props.source.url
            ? [
                {
                  label: "Open original",
                  icon: () => <ExternalIcon />,
                  onSelect: () => {
                    window.open(props.source.url, "_blank", "noopener");
                  },
                },
              ]
            : []),
          ...(props.source.status === "failed" && props.source.canRetry
            ? [
                {
                  label: "Try again",
                  icon: () => <RetryIcon />,
                  onSelect: () => void retry(),
                },
              ]
            : []),
          {
            label: "Delete",
            icon: () => <TrashIcon />,
            danger: true,
            onSelect: () => props.onDelete(),
          },
        ]}
      />
    </li>
  );
}

const KIND: Record<SourceKind, string> = {
  text: "Text",
  url: "Web page",
  pdf: "PDF",
  youtube: "Video",
};

function KindIcon(props: { kind: SourceKind }) {
  return (
    <Switch fallback={<TextIcon />}>
      <Match when={props.kind === "pdf"}>
        <PdfIcon />
      </Match>
      <Match when={props.kind === "url"}>
        <GlobeIcon />
      </Match>
      <Match when={props.kind === "youtube"}>
        <VideoIcon />
      </Match>
    </Switch>
  );
}
