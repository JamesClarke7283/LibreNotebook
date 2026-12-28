// Languages the Studio can be asked to write in, and which one you used
// last. The model gets the name; the browser's voices need the code.

import { createSignal } from "solid-js";

const CODES: Record<string, string> = {
  English: "en",
  Español: "es",
  Français: "fr",
  Deutsch: "de",
  Italiano: "it",
  Português: "pt",
  Nederlands: "nl",
  Polski: "pl",
  Svenska: "sv",
  Türkçe: "tr",
  Русский: "ru",
  Українська: "uk",
  العربية: "ar",
  हिन्दी: "hi",
  中文: "zh",
  日本語: "ja",
  한국어: "ko",
};

export const LANGUAGES = Object.keys(CODES);
export const languageCode = (name: string) => CODES[name] ?? "en";

const KEY = "studioLanguage";

function initial(): string {
  const saved = localStorage.getItem(KEY);
  if (saved && saved in CODES) return saved;
  const device = navigator.language.slice(0, 2);
  return LANGUAGES.find((l) => CODES[l] === device) ?? "English";
}

const [language, setLanguage] = createSignal(initial());

export { language };

export function useLanguage(name: string): void {
  localStorage.setItem(KEY, name);
  setLanguage(name);
}
