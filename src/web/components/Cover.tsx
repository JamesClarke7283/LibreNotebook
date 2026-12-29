import type { JSX } from "@solidjs/web";
import { createSignal, Show } from "solid-js";
import { errorText } from "../lib/api.ts";
import { ErrorText, Field, Spinner } from "./Form.tsx";
import { ThemeButton } from "./Header.tsx";

/** The pages you see before you're in: a form on the label of a book. */
export function Cover(props: {
  title: string;
  children: JSX.Element;
  after?: JSX.Element;
}) {
  return (
    <div class="flex min-h-dvh flex-col">
      <div class="flex h-14 items-center justify-end px-3 sm:px-5">
        <ThemeButton />
      </div>
      <main class="m-auto w-full max-w-[36rem] px-3 pb-10">
        <div class="cover book-1">
          <div class="rounded-md bg-sheet px-5 py-6 sm:px-8 sm:py-7">
            <p class="mb-4 border-b border-rule pb-3 font-title text-ink-2">
              LibreNotebook
            </p>
            <h1 class="mb-4 text-2xl">{props.title}</h1>
            {props.children}
          </div>
        </div>
        <div class="mt-5 space-y-1 px-3 text-center text-ink-2">
          {props.after}
        </div>
      </main>
    </div>
  );
}

/** A form that shows its own problems and can't be sent twice. */
export function CoverForm(props: {
  action: string;
  onSubmit: () => Promise<void>;
  children: JSX.Element;
}) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy()) return;
    setBusy(true);
    setError(null);
    try {
      await props.onSubmit();
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  }
  return (
    <form class="space-y-4" onSubmit={submit}>
      {props.children}
      <ErrorText message={error()} />
      <button type="submit" class="btn btn-pen w-full" disabled={busy()}>
        <Show when={busy()} fallback={props.action}>
          <Spinner label={props.action} />
        </Show>
      </button>
    </form>
  );
}

export const MIN_PASSWORD = 8;

export function TextField(props: {
  label: string;
  hint?: JSX.Element;
  type?: "text" | "email" | "password" | "url" | "number";
  autocomplete?: string;
  value: string;
  onInput: (value: string) => void;
  /** Done typing: the field was left after a change. */
  onChange?: () => void;
  required?: boolean;
  minlength?: number;
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <Field label={props.label} hint={props.hint}>
      {({ id, hintId }) => (
        <input
          id={id}
          aria-describedby={props.hint ? hintId : undefined}
          class="field"
          type={props.type ?? "text"}
          autocomplete={(props.autocomplete ?? "off") as "off"}
          spellcheck={false}
          required={props.required}
          minlength={props.minlength}
          placeholder={props.placeholder}
          disabled={props.disabled}
          value={props.value}
          onInput={(e) => props.onInput(e.currentTarget.value)}
          onChange={() => props.onChange?.()}
        />
      )}
    </Field>
  );
}
