import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { For, Match, Switch } from "solid-js";
import { Choice } from "../components/Form.tsx";
import { Footer, Header } from "../components/Header.tsx";
import { ReindexBanner } from "../components/ReindexBanner.tsx";
import { boot, reloadSession } from "../lib/session.ts";
import { setTheme, themeChoice } from "../lib/theme.ts";
import { pageTitle } from "../lib/title.ts";
import { AccountSettings } from "../settings/Account.tsx";
import { ModelSettings } from "../settings/Models.tsx";
import { PeopleSettings } from "../settings/People.tsx";
import { SearchIndex } from "../settings/SearchIndex.tsx";
import { ServerSettings } from "../settings/Server.tsx";
import { SpeechSettings } from "../settings/Speech.tsx";

export default function Settings() {
  pageTitle(() => "Settings");
  const location = useLocation();
  const isAdmin = () => !boot()?.accounts || boot()?.user?.role === "admin";
  const sections = () => [
    { id: "models", label: "Models" },
    ...(boot()?.configured ? [{ id: "index", label: "Search index" }] : []),
    { id: "speech", label: "Speech" },
    { id: "appearance", label: "Appearance" },
    ...(isAdmin() ? [{ id: "server", label: "Server" }] : []),
    ...(boot()?.accounts && isAdmin()
      ? [
          {
            id: "people",
            label: boot()?.pendingPeople
              ? `People (${boot()?.pendingPeople})`
              : "People",
          },
        ]
      : []),
    ...(boot()?.user ? [{ id: "account", label: "Account" }] : []),
  ];

  /** One at a time, by the address: /settings#people. */
  const shown = () => {
    const wanted = location.hash.slice(1);
    return sections().some((s) => s.id === wanted) ? wanted : "models";
  };

  return (
    <div class="flex min-h-dvh flex-col">
      <Header />
      <ReindexBanner />
      <div class="mx-auto grid w-full max-w-5xl gap-x-12 px-4 pt-6 pb-12 sm:px-8 sm:pt-10 md:grid-cols-[11rem_minmax(0,1fr)]">
        <h1 class="mb-6 text-3xl sm:text-4xl md:col-span-2">Settings</h1>
        <nav aria-label="Settings" class="mb-6 md:mb-0">
          <ul class="-mx-3 flex flex-wrap gap-1 md:sticky md:top-6 md:block md:space-y-1">
            <For each={sections()} keyed={(s) => s.id}>
              {(s) => (
                <li>
                  <a
                    href={`/settings#${s().id}`}
                    noscroll
                    aria-current={shown() === s().id ? "true" : "false"}
                    class={[
                      "inline-block rounded-md px-3 py-1.5 font-semibold md:block",
                      shown() === s().id
                        ? "bg-sheet text-ink"
                        : "text-ink-2 hover:bg-desk-2 hover:text-ink",
                    ]}
                  >
                    {s().label}
                  </a>
                </li>
              )}
            </For>
          </ul>
        </nav>
        <main class="min-w-0">
          <Switch>
            <Match when={shown() === "models"}>
              <Section title="Models">
                <ModelSettings
                  onSaved={async () => {
                    await reloadSession();
                  }}
                />
              </Section>
            </Match>
            <Match when={shown() === "index"}>
              <Section title="Search index">
                <SearchIndex />
              </Section>
            </Match>
            <Match when={shown() === "speech"}>
              <Section title="Speech">
                <SpeechSettings />
              </Section>
            </Match>
            <Match when={shown() === "appearance"}>
              <Section title="Appearance">
                <Choice
                  label="Colours"
                  value={themeChoice()}
                  options={[
                    { value: "system", label: "Same as this device" },
                    { value: "light", label: "Light" },
                    { value: "dark", label: "Dark" },
                  ]}
                  onChange={setTheme}
                />
              </Section>
            </Match>
            <Match when={shown() === "server"}>
              <Section title="Server">
                <ServerSettings />
              </Section>
            </Match>
            <Match when={shown() === "people"}>
              <Section title="People">
                <PeopleSettings />
              </Section>
            </Match>
            <Match when={shown() === "account" && boot()?.user}>
              {(user) => (
                <Section title="Account">
                  <AccountSettings user={user()} />
                </Section>
              )}
            </Match>
          </Switch>
        </main>
      </div>
      <Footer />
    </div>
  );
}

function Section(props: { title: string; children: JSX.Element }) {
  return (
    <section class="rounded-md bg-sheet px-5 py-6 sm:px-8">
      <h2 class="mb-5 text-2xl">{props.title}</h2>
      {props.children}
    </section>
  );
}
