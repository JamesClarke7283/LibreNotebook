import {
  createMemo,
  createSignal,
  createStore,
  Errored,
  For,
  Loading,
  refresh,
  Show,
  untrack,
} from "solid-js";
import type { ServerView } from "../../lib/types.ts";
import { MIN_PASSWORD, TextField } from "../components/Cover.tsx";
import { Checkbox, Choice, ErrorText, Spinner } from "../components/Form.tsx";
import { errorText, getJson, send } from "../lib/api.ts";
import { canInstall, install, isInstalled } from "../lib/pwa.ts";
import { boot, reloadSession } from "../lib/session.ts";

export function ServerSettings() {
  const view = createMemo(() => getJson<ServerView>("/api/server"));
  return (
    <Errored fallback={(err) => <p>{errorText(err())}</p>}>
      <Loading fallback={<Spinner label="Loading" />}>
        <Show when={view()} keyed>
          {(v) => <Form view={v} onSaved={() => refresh(view)} />}
        </Show>
      </Loading>
    </Errored>
  );
}

const SIGNUP = [
  {
    value: "approval",
    label: "Anyone can ask, an admin decides",
    hint: "New accounts can't do anything until you let them in.",
  },
  {
    value: "invite",
    label: "Only with an invite link",
    hint: "The sign-up page is closed to everyone else.",
  },
  {
    value: "open",
    label: "Anyone who can reach it",
    hint: "Everyone who signs up can use your models right away.",
  },
] as const;

function Form(props: { view: ServerView; onSaved: () => void }) {
  const view = untrack(() => props.view);
  const [draft, setDraft] = createStore({
    serverMode: view.serverMode,
    // Turning server mode on without accounts lets everyone on the network
    // in, so it takes a deliberate choice.
    accounts: view.serverMode ? view.accounts : true,
    port: String(view.port),
    signup: view.signup,
    publicUrl: view.publicUrl ?? "",
    name: "",
    email: "",
    password: "",
  });
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [saved, setSaved] = createSignal(false);
  const set = (patch: Partial<typeof draft>) => {
    setSaved(false);
    setDraft((d) => {
      Object.assign(d, patch);
    });
  };
  const needsAdmin = () =>
    draft.serverMode && draft.accounts && !view.hasAccounts;

  async function save(e: SubmitEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { port } = await send<{ port: number }>("POST", "/api/server", {
        serverMode: draft.serverMode,
        accounts: draft.accounts,
        port: Number(draft.port),
        signup: draft.signup,
        publicUrl: draft.publicUrl,
        admin: needsAdmin()
          ? { name: draft.name, email: draft.email, password: draft.password }
          : undefined,
      });
      await comeBack(port);
      setSaved(true);
      props.onSaved();
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  }

  /** The server starts listening again right after it answered. */
  async function comeBack(port: number) {
    await new Promise((r) => setTimeout(r, 600));
    // Only follow it if we're connected directly, not through a proxy.
    if (port !== view.port && location.port === String(view.port)) {
      const url = new URL(location.href);
      url.port = String(port);
      url.hash = "server";
      location.href = url.href;
      return new Promise<void>(() => {});
    }
    for (let i = 0; i < 10; i++) {
      if (await reloadSession()) return;
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  const locked = (key: keyof ServerView["locks"]) =>
    view.locks[key] ? "Set by an environment variable." : undefined;

  return (
    <form class="space-y-6" onSubmit={save}>
      <Checkbox
        label="Server mode"
        hint={
          locked("serverMode") ??
          "Lets your phone and other computers use this LibreNotebook in their browser, for as long as it's running here."
        }
        disabled={view.locks.serverMode}
        checked={draft.serverMode}
        onChange={(serverMode) => set({ serverMode })}
      />
      <Show when={draft.serverMode}>
        <Show when={view.serverMode && view.urls.length}>
          <div>
            <p class="mb-1 font-semibold">Open it at</p>
            <ul>
              <For each={view.urls}>
                {(url) => (
                  <li>
                    <a class="link wrap-anywhere" href={url}>
                      {url}
                    </a>
                  </li>
                )}
              </For>
            </ul>
          </div>
        </Show>
        <Install />
        <Checkbox
          label="Everyone has their own account"
          hint={
            locked("accounts") ??
            "Each person has their own notebooks. Without accounts, anyone who can reach this address can read and change everything."
          }
          disabled={view.locks.accounts}
          checked={draft.accounts}
          onChange={(accounts) => set({ accounts })}
        />
        <Show when={needsAdmin()}>
          <fieldset class="space-y-4 rounded-md border border-field p-5">
            <legend class="px-2 font-semibold">Your admin account</legend>
            <p>
              You'll sign in with this from now on. The notebooks you have here
              become yours.
            </p>
            <TextField
              label="Name"
              autocomplete="name"
              required
              value={draft.name}
              onInput={(name) => set({ name })}
            />
            <TextField
              label="Email"
              type="email"
              autocomplete="username"
              required
              value={draft.email}
              onInput={(email) => set({ email })}
            />
            <TextField
              label="Password"
              type="password"
              autocomplete="new-password"
              hint={`At least ${MIN_PASSWORD} characters.`}
              minlength={MIN_PASSWORD}
              required
              value={draft.password}
              onInput={(password) => set({ password })}
            />
          </fieldset>
        </Show>
        <Show when={draft.accounts}>
          <Choice
            stacked
            label="Who can get an account?"
            disabled={view.locks.signup}
            value={draft.signup}
            options={SIGNUP}
            onChange={(signup) => set({ signup })}
          />
        </Show>
        <div class="max-w-40">
          <TextField
            label="Port"
            type="number"
            required
            disabled={view.locks.port}
            hint={locked("port")}
            value={draft.port}
            onInput={(port) => set({ port })}
          />
        </div>
        <TextField
          label="Public address (optional)"
          type="url"
          disabled={view.locks.publicUrl}
          placeholder="https://notes.example.com"
          hint={
            locked("publicUrl") ??
            "If you reach it through a domain or reverse proxy. Used in invite links and emails."
          }
          value={draft.publicUrl}
          onInput={(publicUrl) => set({ publicUrl })}
        />
      </Show>
      <ErrorText message={error()} />
      <div class="flex items-center gap-4">
        <button type="submit" class="btn btn-pen" disabled={busy()}>
          <Show when={busy()} fallback="Save server settings">
            <Spinner label="Saving" />
          </Show>
        </button>
        <Show when={saved()}>
          <span role="status" class="text-ok">
            Saved
          </span>
        </Show>
      </div>
    </form>
  );
}

/** Installing works from any device, but only over a secure connection. */
function Install() {
  return (
    <Show when={boot()?.serverMode && !isInstalled()}>
      <div>
        <p class="mb-1 font-semibold">Install it as an app</p>
        <Show
          when={canInstall()}
          fallback={
            <p class="text-ink-2">
              {window.isSecureContext
                ? "Use “Install app” or “Add to Home Screen” in your browser's menu."
                : "Browsers only install apps from an https:// address. Put LibreNotebook behind a reverse proxy with a certificate, and enter that address below."}
            </p>
          }
        >
          <button type="button" class="btn" onClick={() => void install()}>
            Install LibreNotebook
          </button>
        </Show>
      </div>
    </Show>
  );
}
