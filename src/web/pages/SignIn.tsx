import { createSignal, Match, Show, Switch } from "solid-js";
import { Cover, CoverForm, TextField } from "../components/Cover.tsx";
import { send } from "../lib/api.ts";
import { boot, reloadSession } from "../lib/session.ts";
import { pageTitle } from "../lib/title.ts";

export default function SignIn() {
  pageTitle(() => "Sign in");
  const [email, setEmail] = createSignal("");
  const [password, setPassword] = createSignal("");

  async function signIn() {
    await send("POST", "/api/auth/sign-in/email", {
      email: email().trim(),
      password: password(),
    });
    // The gate moves on once it knows who you are.
    await reloadSession();
  }

  return (
    <Cover
      title="Sign in"
      after={
        <>
          <Switch>
            <Match when={boot()?.signup === "open"}>
              <p>
                New here?{" "}
                <a class="link" href="/signup">
                  Create an account
                </a>
              </p>
            </Match>
            <Match when={boot()?.signup === "approval"}>
              <p>
                No account?{" "}
                <a class="link" href="/signup">
                  Ask to join
                </a>
              </p>
            </Match>
            <Match when={boot()?.signup === "invite"}>
              <p>No account? Ask an admin for an invite link.</p>
            </Match>
          </Switch>
          <Show
            when={boot()?.emailEnabled}
            fallback={<p>Forgot your password? An admin can reset it.</p>}
          >
            <p>
              <a class="link" href="/forgot-password">
                Forgot your password?
              </a>
            </p>
          </Show>
        </>
      }
    >
      <CoverForm action="Sign in" onSubmit={signIn}>
        <TextField
          label="Email"
          type="email"
          autocomplete="username"
          required
          value={email()}
          onInput={setEmail}
        />
        <TextField
          label="Password"
          type="password"
          autocomplete="current-password"
          required
          value={password()}
          onInput={setPassword}
        />
      </CoverForm>
    </Cover>
  );
}
