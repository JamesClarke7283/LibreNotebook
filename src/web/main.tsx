import "./styles.css";
import { render } from "@solidjs/web";
import { App } from "./App.tsx";
import { getLogger } from "./lib/logger.ts";
import { reloadSession } from "./lib/session.ts";

// After an update, a page that's still open asks for files that are gone.
// Reloading gets the new ones. At most once a minute, in case that isn't it.
addEventListener("vite:preloadError", (e) => {
  const last = Number(sessionStorage.getItem("reloadedAt") ?? 0);
  if (Date.now() - last < 60_000) return;
  e.preventDefault();
  sessionStorage.setItem("reloadedAt", String(Date.now()));
  location.reload();
});

// Coming back to the tab: still signed in? Anyone waiting to join?
let checkedAt = Date.now();
document.addEventListener("visibilitychange", () => {
  if (document.hidden || Date.now() - checkedAt < 30_000) return;
  checkedAt = Date.now();
  void reloadSession();
});

void reloadSession();
const root = document.getElementById("app");
if (root) render(() => <App />, root);
else getLogger("app").error("#app is missing");
