import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, For, Show } from "solid-js";

export interface MenuItem {
  label: string;
  icon?: () => JSX.Element;
  danger?: boolean;
  /** For menus where one entry is the current choice. */
  selected?: boolean;
  onSelect: () => void;
}

/** A button that opens a short list of actions. */
export function Menu(props: {
  label: string;
  /** What the button shows; `label` is read out instead if it's an icon. */
  trigger: JSX.Element;
  triggerClass?: string;
  align?: "left" | "right";
  up?: boolean;
  items: MenuItem[];
}) {
  const [open, setOpen] = createSignal(false);
  let root!: HTMLDivElement;
  let button!: HTMLButtonElement;

  createEffect(open, (isOpen) => {
    if (!isOpen) return;
    root.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
    const outside = (e: Event) => {
      if (!root.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  });

  function onKeyDown(e: KeyboardEvent) {
    if (!open()) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      button.focus();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const items = [...root.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items.at((at + step) % items.length)?.focus();
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: keys are for the menu inside
    <div
      class="relative"
      ref={(el) => {
        root = el;
      }}
      onKeyDown={onKeyDown}
    >
      <button
        type="button"
        ref={(el) => {
          button = el;
        }}
        class={props.triggerClass ?? "icon-btn"}
        aria-label={props.label}
        aria-haspopup="menu"
        aria-expanded={open() ? "true" : "false"}
        onClick={() => setOpen((o) => !o)}
      >
        {props.trigger}
      </button>
      <Show when={open()}>
        <div
          role="menu"
          aria-label={props.label}
          class={[
            "menu",
            props.align === "left" ? "left-0" : "right-0",
            props.up ? "bottom-full mb-1" : "top-full mt-1",
          ]}
        >
          <For each={props.items}>
            {(item) => (
              // biome-ignore lint/a11y/useAriaPropsSupportedByRole: only set together with role="menuitemradio"
              <button
                type="button"
                role={
                  item.selected === undefined ? "menuitem" : "menuitemradio"
                }
                aria-checked={
                  item.selected === undefined
                    ? undefined
                    : item.selected
                      ? "true"
                      : "false"
                }
                class={{
                  "text-danger": item.danger ?? false,
                  "font-semibold": item.selected ?? false,
                }}
                onClick={() => {
                  setOpen(false);
                  button.focus();
                  item.onSelect();
                }}
              >
                {item.icon?.()}
                {item.label}
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
