// Form pieces shared by settings and sign-in.

import type { JSX } from "@solidjs/web";
import { createUniqueId, For, Show } from "solid-js";

/** A label, its control, and help text, wired together for screen readers. */
export function Field(props: {
  label: string;
  hint?: JSX.Element;
  children: (ids: { id: string; hintId: string }) => JSX.Element;
}) {
  const id = createUniqueId();
  const hintId = `${id}-hint`;
  return (
    <div>
      <label for={id} class="mb-1 block font-semibold">
        {props.label}
      </label>
      {props.children({ id, hintId })}
      <Show when={props.hint}>
        <p id={hintId} class="mt-1 text-sm text-ink-2">
          {props.hint}
        </p>
      </Show>
    </div>
  );
}

/** A row of choices where one is always selected. */
export function Choice<T extends string>(props: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; hint?: string }>;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Stack them, each with its explanation. */
  stacked?: boolean;
}) {
  const name = createUniqueId();
  return (
    <fieldset disabled={props.disabled}>
      <legend class="mb-1.5 font-semibold">{props.label}</legend>
      <div
        class={
          props.stacked
            ? "space-y-1"
            : "inline-flex flex-wrap rounded-md border border-field bg-sheet p-0.5"
        }
      >
        <For each={props.options}>
          {(o) => (
            <label
              class={
                props.stacked
                  ? "flex items-start gap-3 rounded-md py-1.5"
                  : [
                      "rounded-[0.25rem] px-3 py-1 has-focus-visible:outline-2 has-focus-visible:outline-pen",
                      props.value === o.value
                        ? "bg-pen-soft font-semibold text-pen"
                        : "text-ink-2 hover:text-ink",
                    ]
              }
            >
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={props.value === o.value}
                onChange={() => props.onChange(o.value)}
                class={
                  props.stacked ? "mt-1 size-4 shrink-0 accent-pen" : "sr-only"
                }
              />
              <span>
                <span class={{ "font-semibold": props.stacked ?? false }}>
                  {o.label}
                </span>
                <Show when={props.stacked && o.hint}>
                  <span class="block text-sm text-ink-2">{o.hint}</span>
                </Show>
              </span>
            </label>
          )}
        </For>
      </div>
    </fieldset>
  );
}

export function Checkbox(props: {
  label: string;
  hint?: JSX.Element;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label class="flex items-start gap-3">
      <input
        type="checkbox"
        class="mt-1 size-4 shrink-0 accent-pen"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.currentTarget.checked)}
      />
      <span>
        <span class="font-semibold">{props.label}</span>
        <Show when={props.hint}>
          <span class="block text-sm text-ink-2">{props.hint}</span>
        </Show>
      </span>
    </label>
  );
}

/** Announced as soon as it appears. */
export function ErrorText(props: { message: string | null; class?: string }) {
  return (
    <Show when={props.message}>
      <p role="alert" class={["text-danger wrap-anywhere", props.class]}>
        {props.message}
      </p>
    </Show>
  );
}

export function Spinner(props: { label?: string }) {
  return (
    <span class="inline-flex items-center gap-2">
      <span class="spinner" aria-hidden="true" />
      {props.label}
    </span>
  );
}
