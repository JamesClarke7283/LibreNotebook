import { createRouter, useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import {
  createEffect,
  createMemo,
  createSignal,
  Errored,
  Loading,
  lazy,
  Show,
} from "solid-js";
import { Spinner } from "./components/Form.tsx";
import { Logo } from "./components/Logo.tsx";
import { errorText } from "./lib/api.ts";
import { redirectFor } from "./lib/gate.ts";
import { boot, bootError, reloadSession } from "./lib/session.ts";

const Router = createRouter({
  routes: [
    { path: "/", component: () => null },
    { path: "/notebooks", component: lazy(() => import("./pages/Shelf.tsx")) },
    {
      path: "/notebooks/:id",
      component: lazy(() => import("./pages/Notebook.tsx")),
    },
    {
      path: "/onboarding",
      component: lazy(() => import("./pages/Onboarding.tsx")),
    },
    {
      path: "/settings",
      component: lazy(() => import("./pages/Settings.tsx")),
    },
    { path: "/signin", component: lazy(() => import("./pages/SignIn.tsx")) },
    { path: "/signup", component: lazy(() => import("./pages/SignUp.tsx")) },
    {
      path: "/forgot-password",
      component: lazy(() => import("./pages/ForgotPassword.tsx")),
    },
    {
      path: "/reset-password",
      component: lazy(() => import("./pages/ResetPassword.tsx")),
    },
    { path: "*404", component: lazy(() => import("./pages/NotFound.tsx")) },
  ],
});

export function App() {
  return <Router>{(props) => <Gate>{props.children}</Gate>}</Router>;
}

function Gate(props: { children: JSX.Element }) {
  const navigate = useNavigate();
  const location = useLocation();
  const elsewhere = createMemo(() => {
    const b = boot();
    return b && redirectFor(b, location.pathname, location.search);
  });
  createEffect(elsewhere, (to) => {
    if (to) navigate(to, { replace: true });
  });
  return (
    <Show
      when={boot()}
      fallback={
        <Show when={bootError()} fallback={<Opening />}>
          {(message) => <Unreachable message={message()} />}
        </Show>
      }
    >
      <Show when={!elsewhere()} fallback={<Opening />}>
        <Errored
          fallback={(err, reset) => (
            <Unreachable message={errorText(err())} onRetry={reset} />
          )}
        >
          <Loading fallback={<Opening />}>{props.children}</Loading>
        </Errored>
      </Show>
    </Show>
  );
}

function Opening() {
  return (
    <div class="grid min-h-dvh place-items-center text-ink-2" role="status">
      <Spinner label="Opening" />
    </div>
  );
}

function Unreachable(props: { message: string; onRetry?: () => void }) {
  const [busy, setBusy] = createSignal(false);
  async function retry() {
    setBusy(true);
    await reloadSession();
    setBusy(false);
    props.onRetry?.();
  }
  return (
    <main class="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-4 px-6">
      <Logo class="h-14 w-14" />
      <h1 class="text-2xl">Can't open this</h1>
      <p role="alert">{props.message}</p>
      <button
        type="button"
        class="btn btn-pen"
        disabled={busy()}
        onClick={retry}
      >
        Try again
      </button>
    </main>
  );
}
