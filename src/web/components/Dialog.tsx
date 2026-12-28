import type { JSX } from "@solidjs/web";
import { createUniqueId, onSettled } from "solid-js";
import { CloseIcon } from "./Icons.tsx";

/**
 * A modal on the browser's own <dialog>: focus stays inside, Escape closes,
 * focus goes back to where it was. Render it while it should be open.
 */
export function Dialog(props: {
  title: string;
  /** Shown under the title. */
  description?: JSX.Element;
  onClose: () => void;
  children: JSX.Element;
  /** Slide in from the side at full height instead of the middle. */
  drawer?: boolean;
  class?: string;
}) {
  let dialog!: HTMLDialogElement;
  const titleId = createUniqueId();
  onSettled(() => {
    dialog.showModal();
    // Disposing the component removes the element without a close event.
    return () => dialog.close();
  });
  return (
    <dialog
      ref={(el) => {
        dialog = el;
      }}
      aria-labelledby={titleId}
      class={[
        "bg-sheet shadow-raised",
        props.drawer
          ? "drawer"
          : "max-h-[min(90dvh,52rem)] w-[min(34rem,calc(100vw-1.5rem))] rounded-lg",
        props.class,
      ]}
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
      // The dialog has no padding of its own, so a press that lands on it
      // rather than on its contents was on the backdrop.
      onPointerDown={(e) => {
        if (e.target === dialog) props.onClose();
      }}
    >
      <div class="flex h-full max-h-[inherit] flex-col">
        <header class="flex items-start gap-3 border-b border-rule py-3 pr-3 pl-5">
          <div class="min-w-0 flex-1 pt-1">
            <h2 id={titleId} class="text-lg wrap-anywhere">
              {props.title}
            </h2>
            {props.description}
          </div>
          <button
            type="button"
            class="icon-btn"
            aria-label="Close"
            onClick={() => props.onClose()}
          >
            <CloseIcon />
          </button>
        </header>
        <div class="min-h-0 flex-1 overflow-y-auto">{props.children}</div>
      </div>
    </dialog>
  );
}
