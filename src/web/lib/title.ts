import { createEffect } from "solid-js";

/** Name of the page in the browser's tab. */
export function pageTitle(title: () => string): void {
  createEffect(title, (t) => {
    document.title = t ? `${t} – LibreNotebook` : "LibreNotebook";
  });
}
