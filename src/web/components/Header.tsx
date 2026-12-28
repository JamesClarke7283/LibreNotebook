import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { send } from "../lib/api.ts";
import { plural } from "../lib/format.ts";
import { boot, reloadSession } from "../lib/session.ts";
import { setTheme, theme } from "../lib/theme.ts";
import { MoonIcon, PersonIcon, SettingsIcon, SunIcon } from "./Icons.tsx";
import { Logo } from "./Logo.tsx";
import { Menu } from "./Menu.tsx";

/** Lies straight on the desk; the pages below it are the ones with edges. */
export function Header(props: {
  /** Instead of the name of the app. */
  children?: JSX.Element;
}) {
  return (
    <header class="flex h-14 shrink-0 items-center gap-2 px-3 sm:px-5">
      <a
        href="/notebooks"
        class="flex items-center gap-2.5 rounded-md py-1 pr-1"
        aria-label="LibreNotebook, all notebooks"
      >
        <Logo class="h-8 w-8 shrink-0" />
        <Show when={!props.children}>
          <span class="font-title text-lg font-semibold">LibreNotebook</span>
        </Show>
      </a>
      <div class="min-w-0 flex-1">{props.children}</div>
      <ThemeButton />
      <a
        href={boot()?.pendingPeople ? "/settings#people" : "/settings"}
        class="icon-btn relative"
        aria-label={
          boot()?.pendingPeople
            ? `Settings, ${plural(boot()?.pendingPeople ?? 0, "request")} to join`
            : "Settings"
        }
      >
        <SettingsIcon />
        <Show when={boot()?.pendingPeople}>
          {(n) => (
            <span class="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-pen px-1 text-center text-xs leading-5 font-bold text-on-pen">
              {n()}
            </span>
          )}
        </Show>
      </a>
      <Show when={boot()?.user}>
        {(user) => <Account name={user().name} />}
      </Show>
    </header>
  );
}

export function ThemeButton() {
  return (
    <button
      type="button"
      class="icon-btn"
      aria-label={
        theme() === "dark" ? "Switch to light mode" : "Switch to dark mode"
      }
      onClick={() => setTheme(theme() === "dark" ? "light" : "dark")}
    >
      <Show when={theme() === "dark"} fallback={<MoonIcon />}>
        <SunIcon />
      </Show>
    </button>
  );
}

function Account(props: { name: string }) {
  const navigate = useNavigate();
  return (
    <Menu
      label={`Account: ${props.name}`}
      trigger={<PersonIcon />}
      items={[
        { label: "Account", onSelect: () => navigate("/settings#account") },
        { label: "Sign out", onSelect: () => void signOut() },
      ]}
    />
  );
}

export async function signOut(): Promise<void> {
  try {
    await send("POST", "/api/auth/sign-out", {});
  } finally {
    await reloadSession();
  }
}

export function Footer() {
  return (
    <footer class="mt-auto flex flex-wrap items-center gap-x-5 gap-y-1 px-5 py-4 text-sm text-ink-2">
      <span>LibreNotebook {boot()?.version}</span>
      <a
        class="underline underline-offset-2 hover:text-ink"
        href="https://github.com/JamesClarke7283/LibreNotebook"
        target="_blank"
        rel="noopener noreferrer"
      >
        Source code (AGPL-3.0)
      </a>
    </footer>
  );
}
