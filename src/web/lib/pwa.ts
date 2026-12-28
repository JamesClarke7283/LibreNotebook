// Installing LibreNotebook as an app. Only offered in server mode: on the
// computer it runs on, the desktop window already does that job.

import { createSignal } from "solid-js";
import { getLogger } from "./logger.ts";

const log = getLogger("pwa");

/** Chrome and Edge hand us this when the app can be installed. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const [installPrompt, setInstallPrompt] =
  createSignal<InstallPromptEvent | null>(null);

export const canInstall = () => installPrompt() !== null;

export const isInstalled = () =>
  matchMedia("(display-mode: standalone)").matches;

export async function install(): Promise<void> {
  const event = installPrompt();
  if (!event) return;
  await event.prompt();
  await event.userChoice;
  // The browser allows each event to be used once.
  setInstallPrompt(null);
}

addEventListener("beforeinstallprompt", (e) => {
  // Keep it for our own button, on the Server settings page.
  e.preventDefault();
  setInstallPrompt(e as InstallPromptEvent);
});
addEventListener("appinstalled", () => setInstallPrompt(null));

let registered: boolean | null = null;

export function syncServiceWorker(serverMode: boolean): void {
  // Browsers only offer service workers over https and on localhost.
  if (import.meta.env.DEV || !("serviceWorker" in navigator)) return;
  if (registered === serverMode) return;
  registered = serverMode;
  const { serviceWorker } = navigator;
  const done = serverMode
    ? serviceWorker.register("/sw.js").then(() => {})
    : serviceWorker
        .getRegistrations()
        .then((all) => Promise.all(all.map((r) => r.unregister())))
        .then(() => {});
  done.catch((err) => log.warn("service worker", { error: String(err) }));
}
