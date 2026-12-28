import { createSignal, Show } from "solid-js";
import type { SessionUser } from "../../lib/types.ts";
import { MIN_PASSWORD, TextField } from "../components/Cover.tsx";
import { ErrorText } from "../components/Form.tsx";
import { signOut } from "../components/Header.tsx";
import { errorText, send } from "../lib/api.ts";
import { reloadSession } from "../lib/session.ts";

export function AccountSettings(props: { user: SessionUser }) {
  const [name, setName] = createSignal(() => props.user.name);
  const [current, setCurrent] = createSignal("");
  const [next, setNext] = createSignal("");
  const [saved, setSaved] = createSignal<"name" | "password" | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  async function attempt(
    e: SubmitEvent,
    what: "name" | "password",
    action: () => Promise<unknown>,
  ) {
    e.preventDefault();
    setSaved(null);
    setError(null);
    try {
      await action();
      setSaved(what);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div class="space-y-8">
      <p>
        Signed in as {props.user.email}
        {props.user.role === "admin" ? ", an admin." : "."}{" "}
        <button type="button" class="link" onClick={() => void signOut()}>
          Sign out
        </button>
      </p>
      <form
        class="flex flex-wrap items-end gap-2"
        onSubmit={(e) =>
          attempt(e, "name", async () => {
            await send("POST", "/api/auth/update-user", { name: name() });
            await reloadSession();
          })
        }
      >
        <div class="min-w-56 flex-1">
          <TextField
            label="Name"
            autocomplete="name"
            required
            value={name()}
            onInput={setName}
          />
        </div>
        <button type="submit" class="btn">
          {saved() === "name" ? "Saved" : "Save name"}
        </button>
      </form>
      <form
        class="space-y-4"
        onSubmit={(e) =>
          attempt(e, "password", async () => {
            await send("POST", "/api/auth/change-password", {
              currentPassword: current(),
              newPassword: next(),
              revokeOtherSessions: true,
            });
            setCurrent("");
            setNext("");
          })
        }
      >
        <h3 class="text-lg">Change password</h3>
        <TextField
          label="Current password"
          type="password"
          autocomplete="current-password"
          required
          value={current()}
          onInput={setCurrent}
        />
        <TextField
          label="New password"
          type="password"
          autocomplete="new-password"
          hint={`At least ${MIN_PASSWORD} characters. Your other devices are signed out.`}
          minlength={MIN_PASSWORD}
          required
          value={next()}
          onInput={setNext}
        />
        <button type="submit" class="btn">
          Change password
        </button>
        <Show when={saved() === "password"}>
          <p role="status" class="text-ok">
            Password changed.
          </p>
        </Show>
      </form>
      <ErrorText message={error()} />
    </div>
  );
}
