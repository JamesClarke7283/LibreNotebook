// Who may be where. One place decides, instead of every page.

import type { Bootstrap } from "../../lib/types.ts";

const SIGNED_OUT_PAGES = [
  "/signin",
  "/signup",
  "/forgot-password",
  "/reset-password",
];

/** Where to go instead of `path`, or null to stay. */
export function redirectFor(
  boot: Bootstrap,
  path: string,
  search: string,
): string | null {
  const signedOutPage = SIGNED_OUT_PAGES.includes(path);
  if (boot.accounts && !boot.user) {
    if (boot.needsSetup) return path === "/signup" ? null : "/signup";
    if (signedOutPage) return null;
    if (path === "/") return "/signin";
    return `/signin?next=${encodeURIComponent(path + search)}`;
  }
  const home = boot.configured ? "/notebooks" : "/onboarding";
  if (path === "/") return home;
  if (signedOutPage) {
    // A reset link works even if you're signed in here.
    if (path === "/reset-password" && boot.accounts) return null;
    return ownPath(new URLSearchParams(search).get("next")) ?? home;
  }
  if (!boot.configured && path.startsWith("/notebooks")) return "/onboarding";
  if (boot.configured && path === "/onboarding") return "/notebooks";
  return null;
}

/** `next` comes from the address bar: only ever a path on this server. */
export function ownPath(next: string | null): string | null {
  if (!next?.startsWith("/")) return null;
  const url = URL.parse(next, "http://here.invalid");
  if (url?.origin !== "http://here.invalid") return null;
  return url.pathname + url.search + url.hash;
}
