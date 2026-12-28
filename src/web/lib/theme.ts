// Light, dark, or whatever the device is set to.

import { createSignal } from "solid-js";

export type ThemeChoice = "system" | "light" | "dark";
export type Theme = "light" | "dark";

const media = matchMedia("(prefers-color-scheme: dark)");

function saved(): ThemeChoice {
  try {
    const v = localStorage.getItem("theme");
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

const resolve = (choice: ThemeChoice): Theme =>
  choice === "system" ? (media.matches ? "dark" : "light") : choice;

const [choice, setChoice] = createSignal<ThemeChoice>(saved());
const [theme, setThemeSignal] = createSignal<Theme>(resolve(saved()));

export { choice as themeChoice, theme };

function apply(next: Theme): void {
  document.documentElement.dataset.theme = next;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", next === "dark" ? "#151a23" : "#e4e9e8");
  setThemeSignal(next);
}

export function setTheme(next: ThemeChoice): void {
  try {
    if (next === "system") localStorage.removeItem("theme");
    else localStorage.setItem("theme", next);
  } catch {
    // Private mode: it still applies until the tab closes.
  }
  setChoice(next);
  apply(resolve(next));
}

media.addEventListener("change", () => apply(resolve(saved())));
apply(resolve(saved()));
