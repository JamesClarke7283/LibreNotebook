import { useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, Match, Show, Switch } from "solid-js";
import {
  Cover,
  CoverForm,
  MIN_PASSWORD,
  TextField,
} from "../components/Cover.tsx";
import { getJson, send } from "../lib/api.ts";
import { boot, reloadSession } from "../lib/session.ts";
import { pageTitle } from "../lib/title.ts";

export default function SignUp() {
  const [search] = useSearchParams();
  const invite = () => String(search.invite ?? "");
  const inviteValid = createMemo(async () => {
    if (!invite()) return false;
    const path = `/api/invites/${encodeURIComponent(invite())}`;
    return (await getJson<{ valid: boolean }>(path)).valid;
  });
  const [waiting, setWaiting] = createSignal(false);

  const first = () => boot()?.needsSetup ?? false;
  const direct = () => first() || inviteValid() || boot()?.signup === "open";
  const title = () => {
    if (waiting()) return "Waiting for an admin";
    if (first()) return "Create the admin account";
    return direct() ? "Create your account" : "Ask to join";
  };
  pageTitle(title);

  return (
    <Cover
      title={title()}
      after={
        <Show when={!first()}>
          <p>
            Have an account?{" "}
            <a class="link" href="/signin">
              Sign in
            </a>
          </p>
        </Show>
      }
    >
      <Switch
        fallback={
          <SignUpForm
            invite={inviteValid() ? invite() : ""}
            action={direct() ? "Create account" : "Send request"}
            onWaiting={() => setWaiting(true)}
          >
            <Switch>
              <Match when={first()}>
                <p>
                  Yours is the first account here, so you're the admin.{" "}
                  {boot()?.signup === "open"
                    ? "After this, anyone who can reach this page can sign up. You can change that in Settings."
                    : "After this, nobody else gets in without your approval or an invite from you."}
                </p>
              </Match>
              <Match when={invite() && !inviteValid()}>
                <p>
                  This invite was used or has expired. You can still ask to
                  join; an admin decides.
                </p>
              </Match>
              <Match when={!direct()}>
                <p>
                  An admin has to approve your account before you can use it.
                </p>
              </Match>
            </Switch>
          </SignUpForm>
        }
      >
        <Match when={waiting()}>
          <p>
            Your request is with the admins. Once one of them approves it, sign
            in with the email and password you just chose.
          </p>
        </Match>
        <Match when={!direct() && boot()?.signup === "invite"}>
          <p>
            {invite()
              ? "This invite was used or has expired. Ask an admin for a new one."
              : "You need an invite link to create an account here. Ask an admin for one."}
          </p>
        </Match>
      </Switch>
    </Cover>
  );
}

function SignUpForm(props: {
  invite: string;
  action: string;
  onWaiting: () => void;
  children: JSX.Element;
}) {
  const [name, setName] = createSignal("");
  const [email, setEmail] = createSignal("");
  const [password, setPassword] = createSignal("");

  async function signUp() {
    const { status } = await send<{ status: "active" | "pending" }>(
      "POST",
      "/api/account/sign-up",
      {
        name: name(),
        email: email(),
        password: password(),
        invite: props.invite || undefined,
      },
    );
    if (status === "pending") props.onWaiting();
    else await reloadSession();
  }

  return (
    <CoverForm action={props.action} onSubmit={signUp}>
      {props.children}
      <TextField
        label="Name"
        autocomplete="name"
        required
        value={name()}
        onInput={setName}
      />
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
        autocomplete="new-password"
        hint={`At least ${MIN_PASSWORD} characters.`}
        minlength={MIN_PASSWORD}
        required
        value={password()}
        onInput={setPassword}
      />
    </CoverForm>
  );
}
