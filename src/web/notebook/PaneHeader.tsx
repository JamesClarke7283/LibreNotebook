import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { PanelIcon } from "../components/Icons.tsx";

/** Heading of a side pane, with the button that folds it away on big
 *  screens. Folded, only that button is left. */
export function PaneHeader(props: {
  title: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Which edge of the window the pane is on. */
  side: "left" | "right";
  children?: JSX.Element;
}) {
  return (
    <div
      class={[
        "flex h-12 shrink-0 items-center gap-1",
        props.open ? "px-3 sm:px-5 lg:px-3" : "justify-center",
      ]}
    >
      <h2 class={["flex-1 text-lg", { "lg:sr-only": !props.open }]}>
        {props.title}
      </h2>
      <Show when={props.open}>{props.children}</Show>
      <button
        type="button"
        class={[
          "icon-btn hidden lg:inline-grid",
          { "order-first": props.side === "right" },
        ]}
        aria-expanded={props.open ? "true" : "false"}
        aria-label={`${props.open ? "Fold away" : "Show"} ${props.title.toLowerCase()}`}
        onClick={() => props.setOpen(!props.open)}
      >
        <PanelIcon class={props.side === "right" ? "-scale-x-100" : ""} />
      </button>
    </div>
  );
}
