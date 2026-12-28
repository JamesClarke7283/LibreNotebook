import { createEffect, createSignal, Show } from "solid-js";
import { errorText } from "../lib/api.ts";
import { renderMermaid } from "../lib/mermaid.ts";
import { theme } from "../lib/theme.ts";
import { Spinner } from "./Form.tsx";

/** Draws Mermaid code, and redraws when the code or the theme changes. */
export function MermaidView(props: { code: string; class?: string }) {
  const [state, setState] = createSignal<{ svg?: string; error?: string }>({});

  createEffect(
    () => ({ code: props.code, theme: theme() }),
    (now) => {
      let current = true;
      renderMermaid(now.code, now.theme).then(
        (svg) => current && setState({ svg }),
        (err) => current && setState({ error: errorText(err) }),
      );
      return () => {
        current = false;
      };
    },
  );

  return (
    <Show
      when={!state().error}
      fallback={
        <details class="rounded-md border border-rule p-3">
          <summary class="text-ink-2">
            This diagram has a mistake in it, so it can't be drawn.
          </summary>
          <pre class="mt-2 overflow-x-auto text-sm">{props.code}</pre>
        </details>
      }
    >
      <Show
        when={state().svg}
        fallback={
          <p class="py-4 text-ink-2">
            <Spinner label="Drawing the diagram" />
          </p>
        }
      >
        {/* Mermaid sanitises labels itself in "strict" mode, and the page's
            CSP blocks scripts either way. */}
        <div
          class={[
            "[&>svg]:mx-auto [&>svg]:h-auto [&>svg]:max-w-full",
            props.class,
          ]}
          innerHTML={state().svg}
        />
      </Show>
    </Show>
  );
}
