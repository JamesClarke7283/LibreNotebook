import { createSignal, For, Show, untrack } from "solid-js";
import type { ReportFormat, StudioOptions } from "../../lib/types.ts";
import { Dialog } from "../components/Dialog.tsx";
import { Choice, ErrorText, Field, Spinner } from "../components/Form.tsx";
import { errorText } from "../lib/api.ts";
import { LANGUAGES, language, useLanguage } from "../lib/languages.ts";
import { boot } from "../lib/session.ts";
import type { WrittenKind } from "../notebook/state.ts";
import { useNotebook } from "../notebook/use.ts";
import { kindOf } from "./kinds.tsx";

const FORMATS: Array<{ value: ReportFormat; label: string; hint: string }> = [
  {
    value: "briefing",
    label: "Briefing",
    hint: "The conclusion first, then the points and the evidence.",
  },
  {
    value: "guide",
    label: "Study guide",
    hint: "The main ideas, a glossary, and questions to check yourself.",
  },
  {
    value: "faq",
    label: "Questions and answers",
    hint: "What people would ask, with short answers.",
  },
  {
    value: "article",
    label: "Article",
    hint: "For someone who hasn't read the sources.",
  },
];

export function LanguageField() {
  return (
    <Field label="Language">
      {({ id }) => (
        <select
          id={id}
          class="field"
          onChange={(e) => useLanguage(e.currentTarget.value)}
        >
          <For each={LANGUAGES}>
            {(l) => <option selected={l === language()}>{l}</option>}
          </For>
        </select>
      )}
    </Field>
  );
}

export function NewItem(props: { kind: WrittenKind; onClose: () => void }) {
  const nb = useNotebook();
  const kind = untrack(() => kindOf(props.kind));
  const [length, setLength] = createSignal<StudioOptions["length"]>("standard");
  const [format, setFormat] = createSignal<ReportFormat>("briefing");
  const [description, setDescription] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const isSpoken = kind.id === "audio" || kind.id === "video";

  async function start(e: SubmitEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await nb.makeItem(props.kind, {
        language: language(),
        length: length(),
        description: description(),
        ...(props.kind === "report" && { format: format() }),
      });
      props.onClose();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={`Make ${kind.a}`}
      description={<p class="text-ink-2">{kind.about}</p>}
      onClose={props.onClose}
    >
      <form class="space-y-5 px-5 py-4" onSubmit={start}>
        <Show when={kind.id === "report"}>
          <Choice
            stacked
            label="What kind?"
            value={format()}
            options={FORMATS}
            onChange={setFormat}
          />
        </Show>
        <Field
          label="What should it be about?"
          hint="Leave this empty to cover all your sources."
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
          <Choice
            label={kind.lengths[0].startsWith("Short") ? "Length" : "How much"}
            value={length()}
            options={[
              { value: "short", label: kind.lengths[0] },
              { value: "standard", label: kind.lengths[1] },
              { value: "long", label: kind.lengths[2] },
            ]}
            onChange={setLength}
          />
          <LanguageField />
        </div>
        <Show when={isSpoken}>
          <p class="text-sm text-ink-2">
            <Show
              when={boot()?.speech}
              fallback={
                <>
                  This browser's own voices will read it out. For better ones,
                  and a recording to keep,{" "}
                  <a class="link" href="/settings#speech">
                    set up a speech server
                  </a>
                  .
                </>
              }
            >
              Your speech server records it, which can take{" "}
              {kind.id === "audio" && length() !== "short"
                ? "as long as listening to it"
                : "a few minutes"}
              . You can close this notebook in the meantime.
            </Show>
          </p>
          <Show when={kind.id === "audio" && length() === "long"}>
            <p class="text-sm text-ink-2">
              An hour needs a lot to talk about. With only a few short sources
              it ends sooner.
            </p>
          </Show>
        </Show>
        <ErrorText message={error()} />
        <div class="flex justify-end gap-2">
          <button type="button" class="btn" onClick={() => props.onClose()}>
            Cancel
          </button>
          <button type="submit" class="btn btn-pen" disabled={busy()}>
            <Show when={busy()} fallback="Make it">
              <Spinner label="Starting" />
            </Show>
          </button>
        </div>
      </form>
    </Dialog>
  );
}
