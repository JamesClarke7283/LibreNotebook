import { useSearchParams } from "@solidjs/router";
import { createSignal, Show } from "solid-js";
import {
  Cover,
  CoverForm,
  MIN_PASSWORD,
  TextField,
} from "../components/Cover.tsx";
import { send } from "../lib/api.ts";
import { pageTitle } from "../lib/title.ts";

export default function ResetPassword() {
  pageTitle(() => "Choose a new password");
  const [search] = useSearchParams();
  const token = () => (search.error ? "" : String(search.token ?? ""));
  const [password, setPassword] = createSignal("");
  const [done, setDone] = createSignal(false);

  async function save() {
    await send("POST", "/api/auth/reset-password", {
      newPassword: password(),
      token: token(),
    });
    setDone(true);
  }

  return (
    <Cover
      title="Choose a new password"
      after={
        <a class="link" href="/signin">
          Go to sign in
        </a>
      }
    >
      <Show
        when={token()}
        fallback={
          <p>
            This link was used or has expired.{" "}
            <a class="link" href="/forgot-password">
              Get a new one
            </a>
          </p>
        }
      >
        <Show
          when={!done()}
          fallback={<p>Your password is changed. Sign in with the new one.</p>}
        >
          <CoverForm action="Save password" onSubmit={save}>
            <TextField
              label="New password"
              type="password"
              autocomplete="new-password"
              hint={`At least ${MIN_PASSWORD} characters.`}
              minlength={MIN_PASSWORD}
              required
              value={password()}
              onInput={setPassword}
            />
          </CoverForm>
        </Show>
      </Show>
    </Cover>
  );
}
