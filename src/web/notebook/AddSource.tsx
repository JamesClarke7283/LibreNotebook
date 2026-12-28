import { createSignal, For, Match, Show, Switch } from "solid-js";
import { Dialog } from "../components/Dialog.tsx";
import { Choice, ErrorText, Field, Spinner } from "../components/Form.tsx";
import { PdfIcon } from "../components/Icons.tsx";
import { errorText } from "../lib/api.ts";
import { useNotebook } from "./use.ts";

export type SourceForm = "url" | "pdf" | "text";

const FORMS = [
  { value: "url", label: "Web page or video" },
  { value: "pdf", label: "PDF" },
  { value: "text", label: "Text" },
] as const;

export function AddSource(props: { start?: SourceForm; onClose: () => void }) {
  const nb = useNotebook();
  const [form, setForm] = createSignal<SourceForm>(() => props.start ?? "url");
  const [url, setUrl] = createSignal("");
  const [name, setName] = createSignal("");
  const [text, setText] = createSignal("");
  const [files, setFiles] = createSignal<File[]>([]);
  const [over, setOver] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  async function add(e: SubmitEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (form() === "url") {
        const typed = url().trim();
        const address = /^[a-z]+:\/\//i.test(typed)
          ? typed
          : `https://${typed}`;
        await nb.addSource({ kind: "url", url: address });
      } else if (form() === "text") {
        await nb.addSource({ kind: "text", name: name(), content: text() });
      } else if (!(await upload())) return;
      props.onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  /** One request per file, so one bad file doesn't stop the rest. Files
   *  that didn't make it stay in the list. */
  async function upload(): Promise<boolean> {
    if (files().length === 0) {
      setError("Choose at least one PDF.");
      return false;
    }
    const failed: File[] = [];
    const reasons: string[] = [];
    for (const file of files()) {
      const body = new FormData();
      body.set("file", file);
      try {
        await nb.addSource(body);
      } catch (err) {
        failed.push(file);
        reasons.push(`${file.name}: ${errorText(err)}`);
      }
    }
    setFiles(failed);
    setError(reasons.join(" ") || null);
    return failed.length === 0;
  }

  return (
    <Dialog title="Add source" onClose={props.onClose}>
      <form class="space-y-5 px-5 py-4" onSubmit={add}>
        <Choice
          label="What is it?"
          value={form()}
          options={FORMS}
          onChange={(f) => {
            setError(null);
            setForm(f);
          }}
        />
        <Switch>
          <Match when={form() === "url"}>
            <Field
              label="Address"
              hint="For a YouTube video, its subtitles are used."
            >
              {({ id, hintId }) => (
                <input
                  id={id}
                  aria-describedby={hintId}
                  class="field"
                  inputmode="url"
                  autocomplete="off"
                  placeholder="https://"
                  required
                  value={url()}
                  onInput={(e) => setUrl(e.currentTarget.value)}
                />
              )}
            </Field>
          </Match>
          <Match when={form() === "pdf"}>
            <label
              class={[
                "flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center has-focus-visible:outline-2 has-focus-visible:outline-pen",
                over() ? "border-pen bg-pen-soft" : "border-field",
              ]}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                setFiles([...(e.dataTransfer?.files ?? [])]);
              }}
            >
              <PdfIcon class="h-8 w-8 text-ink-2" />
              <span>
                <span class="font-semibold text-pen">Choose PDFs</span> or drop
                them here
              </span>
              <input
                type="file"
                class="sr-only"
                accept="application/pdf,.pdf"
                multiple
                onChange={(e) => setFiles([...(e.currentTarget.files ?? [])])}
              />
            </label>
            <Show when={files().length}>
              <ul class="space-y-1 text-sm">
                <For each={files()}>
                  {(f) => <li class="wrap-anywhere">{f.name}</li>}
                </For>
              </ul>
            </Show>
          </Match>
          <Match when={form() === "text"}>
            <Field label="Name">
              {({ id }) => (
                <input
                  id={id}
                  class="field"
                  placeholder="Pasted text"
                  maxlength={200}
                  value={name()}
                  onInput={(e) => setName(e.currentTarget.value)}
                />
              )}
            </Field>
            <Field label="Text">
              {({ id }) => (
                <textarea
                  id={id}
                  class="field min-h-48 resize-y"
                  required
                  value={text()}
                  onInput={(e) => setText(e.currentTarget.value)}
                />
              )}
            </Field>
          </Match>
        </Switch>
        <ErrorText message={error()} />
        <div class="flex justify-end gap-2">
          <button type="button" class="btn" onClick={() => props.onClose()}>
            Cancel
          </button>
          <button type="submit" class="btn btn-pen" disabled={busy()}>
            <Show when={busy()} fallback="Add source">
              <Spinner label="Adding" />
            </Show>
          </button>
        </div>
      </form>
    </Dialog>
  );
}
