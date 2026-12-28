import { createSignal, Show } from "solid-js";
import { Cover, CoverForm, TextField } from "../components/Cover.tsx";
import { send } from "../lib/api.ts";
import { boot } from "../lib/session.ts";
import { pageTitle } from "../lib/title.ts";

export default function ForgotPassword() {
  pageTitle(() => "Reset your password");
  const [email, setEmail] = createSignal("");
  const [sent, setSent] = createSignal(false);

  async function request() {
    await send("POST", "/api/auth/request-password-reset", {
      email: email().trim(),
      redirectTo: "/reset-password",
    });
    setSent(true);
  }

  return (
    <Cover
      title="Reset your password"
      after={
        <a class="link" href="/signin">
          Back to sign in
        </a>
      }
    >
      <Show
        when={boot()?.emailEnabled}
        fallback={
          <p>
            This server can't send email. Ask an admin to reset your password.
          </p>
        }
      >
        <Show
          when={!sent()}
          fallback={
            <p>
              If {email().trim()} has an account here, a link to choose a new
              password is on its way. It works for an hour.
            </p>
          }
        >
          <CoverForm action="Email me a link" onSubmit={request}>
            <TextField
              label="Email"
              type="email"
              autocomplete="username"
              required
              value={email()}
              onInput={setEmail}
            />
          </CoverForm>
        </Show>
      </Show>
    </Cover>
  );
}
