import { createSignal, For, Show } from "solid-js";
import { Dialog } from "../components/Dialog.tsx";
import { Choice, ErrorText, Field, Spinner } from "../components/Form.tsx";
import { errorText } from "../lib/api.ts";
import { language } from "../lib/languages.ts";
import type { InfographicOptions } from "../notebook/state.ts";
import { useNotebook } from "../notebook/use.ts";
import { LanguageField } from "./NewItem.tsx";

const STYLES = [
  "Auto-select",
  "Sketch note",
  "Kawaii",
  "Professional",
  "Scientific",
  "Anime",
  "Retro",
  "Minimal",
];
const same = <T extends string>(...values: T[]) =>
  values.map((value) => ({ value, label: value }));

export function NewInfographic(props: { onClose: () => void }) {
  const nb = useNotebook();
  const [style, setStyle] = createSignal("Auto-select");
  const [orientation, setOrientation] =
    createSignal<InfographicOptions["orientation"]>("Landscape");
  const [detail, setDetail] =
    createSignal<InfographicOptions["detail"]>("Standard");
  const [description, setDescription] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  async function start(e: SubmitEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await nb.makeInfographic({
        language: language(),
        style: style(),
        orientation: orientation(),
        detail: detail(),
        description: description(),
      });
      props.onClose();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Dialog title="Draw an infographic" onClose={props.onClose}>
      <form class="space-y-5 px-5 py-4" onSubmit={start}>
        <Field
          label="What should it show?"
          hint="Leave this empty for an overview of all your sources."
        >
          {({ id, hintId }) => (
            <textarea
              id={id}
              aria-describedby={hintId}
              class="field min-h-20 resize-y"
              maxlength={2000}
              value={description()}
              onInput={(e) => setDescription(e.currentTarget.value)}
            />
          )}
        </Field>
        <div class="grid gap-5 sm:grid-cols-2">
          <Field label="Style">
            {({ id }) => (
              <select
                id={id}
                class="field"
                onChange={(e) => setStyle(e.currentTarget.value)}
              >
                <For each={STYLES}>
                  {(s) => <option selected={s === style()}>{s}</option>}
                </For>
              </select>
            )}
          </Field>
          <LanguageField />
        </div>
        <Choice
          label="Shape"
          value={orientation()}
          options={same("Landscape", "Portrait", "Square")}
          onChange={setOrientation}
        />
        <Choice
          label="Detail"
          value={detail()}
          options={same("Concise", "Standard", "Detailed")}
          onChange={setDetail}
        />
        <p class="text-sm text-ink-2">
          The model draws a first version, looks at it and improves it a few
          times. Keep this notebook open until it's done.
        </p>
        <ErrorText message={error()} />
        <div class="flex justify-end gap-2">
          <button type="button" class="btn" onClick={() => props.onClose()}>
            Cancel
          </button>
          <button type="submit" class="btn btn-pen" disabled={busy()}>
            <Show when={busy()} fallback="Draw it">
              <Spinner label="Starting" />
            </Show>
          </button>
        </div>
      </form>
    </Dialog>
  );
}
