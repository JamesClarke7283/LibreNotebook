import {
  createMemo,
  createSignal,
  For,
  Loading,
  refresh,
  Show,
} from "solid-js";
import { Confirm } from "../components/Confirm.tsx";
import { ErrorText, Field, Spinner } from "../components/Form.tsx";
import { MoreIcon } from "../components/Icons.tsx";
import { Menu } from "../components/Menu.tsx";
import { errorText, getJson, send } from "../lib/api.ts";
import { copyText } from "../lib/clipboard.ts";
import { shortDate } from "../lib/format.ts";
import { boot, reloadSession } from "../lib/session.ts";

interface Person {
  id: string;
  name: string;
  email: string;
  role: "admin" | "member";
  status: "active" | "pending";
  createdAt: string;
}
interface Invite {
  id: string;
  note: string;
  createdAt: string;
  expiresAt: string;
}

/** Shown once: the server only keeps a fingerprint of it. */
interface Secret {
  about: string;
  value: string;
}

export function PeopleSettings() {
  const data = createMemo(() =>
    getJson<{ people: Person[]; invites: Invite[] }>("/api/people"),
  );
  const [error, setError] = createSignal<string | null>(null);
  const [removing, setRemoving] = createSignal<Person | null>(null);
  const [secret, setSecret] = createSignal<Secret | null>(null);
  const waiting = () => data().people.filter((p) => p.status === "pending");
  const active = () => data().people.filter((p) => p.status === "active");

  async function act(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      refresh(data);
      // The number on the settings button.
      await reloadSession();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <Loading fallback={<Spinner label="Loading" />}>
      <div class="space-y-8">
        <ErrorText message={error()} />
        <Show when={waiting().length}>
          <div>
            <h3 class="mb-2 text-lg">Waiting for you</h3>
            <ul class="divide-y divide-rule border-y border-rule">
              <For each={waiting()} keyed={(p) => p.id}>
                {(p) => (
                  <li class="flex flex-wrap items-center gap-2 py-3">
                    <PersonName person={p()} />
                    <button
                      type="button"
                      class="btn btn-pen"
                      onClick={() =>
                        act(() => send("POST", `/api/people/${p().id}/approve`))
                      }
                    >
                      Let in
                    </button>
                    <button
                      type="button"
                      class="btn"
                      onClick={() =>
                        act(() => send("DELETE", `/api/people/${p().id}`))
                      }
                    >
                      Turn down
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </div>
        </Show>
        <Show when={secret()}>
          {(s) => <SecretBox secret={s()} onClose={() => setSecret(null)} />}
        </Show>
        <div>
          <h3 class="mb-2 text-lg">Accounts</h3>
          <ul class="divide-y divide-rule border-y border-rule">
            <For each={active()} keyed={(p) => p.id}>
              {(p) => (
                <li class="flex items-center gap-2 py-2">
                  <PersonName person={p()} />
                  <Show
                    when={p().id !== boot()?.user?.id}
                    fallback={<span class="text-ink-2">You</span>}
                  >
                    <Menu
                      label={`Options for ${p().name}`}
                      trigger={<MoreIcon />}
                      items={[
                        {
                          label:
                            p().role === "admin"
                              ? "Make a member"
                              : "Make an admin",
                          onSelect: () =>
                            void act(() =>
                              send("PATCH", `/api/people/${p().id}`, {
                                role: p().role === "admin" ? "member" : "admin",
                              }),
                            ),
                        },
                        {
                          label: "Reset password",
                          onSelect: () =>
                            void act(async () => {
                              const { password } = await send<{
                                password: string;
                              }>("POST", `/api/people/${p().id}/password`);
                              setSecret({
                                about: `New password for ${p().name}. Their old one no longer works.`,
                                value: password,
                              });
                            }),
                        },
                        {
                          label: "Remove",
                          danger: true,
                          onSelect: () => setRemoving(p()),
                        },
                      ]}
                    />
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </div>
        <Invites
          invites={data().invites}
          onCreated={(link) => {
            setSecret({
              about: isLocal(link)
                ? "Invite link. It works once, for 7 days, and only on this computer. Enter a public address under Server to invite people elsewhere."
                : "Invite link. It works once, for 7 days.",
              value: link,
            });
            refresh(data);
          }}
          onRevoke={(id) => act(() => send("DELETE", `/api/invites/${id}`))}
        />
      </div>
      <Show when={removing()}>
        {(p) => (
          <Confirm
            title={`Remove ${p().name}?`}
            action="Remove account"
            danger
            onClose={() => setRemoving(null)}
            onConfirm={() => act(() => send("DELETE", `/api/people/${p().id}`))}
          >
            <p>
              They're signed out everywhere, and their notebooks are deleted.
              This can't be undone.
            </p>
          </Confirm>
        )}
      </Show>
    </Loading>
  );
}

const isLocal = (link: string) =>
  /^(localhost|127\..*|\[::1\])$/.test(new URL(link).hostname);

function PersonName(props: { person: Person }) {
  return (
    <div class="min-w-0 flex-1 basis-48">
      <p class="font-semibold wrap-anywhere">
        {props.person.name}
        <Show when={props.person.role === "admin"}>
          <span class="font-normal text-ink-2"> (admin)</span>
        </Show>
      </p>
      <p class="text-sm text-ink-2 wrap-anywhere">{props.person.email}</p>
    </div>
  );
}

function SecretBox(props: { secret: Secret; onClose: () => void }) {
  const [copied, setCopied] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  return (
    <div role="status" class="rounded-md bg-pen-soft p-4">
      <p class="mb-2">{props.secret.about} It's only shown now.</p>
      <div class="flex flex-wrap gap-2">
        <input
          class="field min-w-56 flex-1"
          readonly
          aria-label={props.secret.about}
          value={props.secret.value}
          onFocus={(e) => e.currentTarget.select()}
        />
        <button
          type="button"
          class="btn btn-pen"
          onClick={() =>
            copyText(props.secret.value).then(
              () => setCopied(true),
              (err) => setError(errorText(err)),
            )
          }
        >
          {copied() ? "Copied" : "Copy"}
        </button>
        <button type="button" class="btn" onClick={() => props.onClose()}>
          Done
        </button>
      </div>
      <ErrorText message={error()} class="mt-2" />
    </div>
  );
}

function Invites(props: {
  invites: Invite[];
  onCreated: (link: string) => void;
  onRevoke: (id: string) => void;
}) {
  const [note, setNote] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);

  async function create(e: SubmitEvent) {
    e.preventDefault();
    try {
      setError(null);
      const { link } = await send<{ link: string }>("POST", "/api/invites", {
        note: note(),
      });
      setNote("");
      props.onCreated(link);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div>
      <h3 class="mb-2 text-lg">Invite someone</h3>
      <p class="mb-3">
        Whoever opens the link can create an account without waiting for you.
      </p>
      <form class="flex flex-wrap items-end gap-2" onSubmit={create}>
        <div class="min-w-56 flex-1">
          <Field label="Who is it for? (optional)">
            {({ id }) => (
              <input
                id={id}
                class="field"
                maxlength={100}
                value={note()}
                onInput={(e) => setNote(e.currentTarget.value)}
              />
            )}
          </Field>
        </div>
        <button type="submit" class="btn">
          Create invite link
        </button>
      </form>
      <ErrorText message={error()} class="mt-2" />
      <Show when={props.invites.length}>
        <ul class="mt-4 divide-y divide-rule border-y border-rule">
          <For each={props.invites} keyed={(i) => i.id}>
            {(i) => (
              <li class="flex items-center gap-3 py-2">
                <span class="min-w-0 flex-1 wrap-anywhere">
                  {i().note || "Unnamed invite"}
                  <span class="block text-sm text-ink-2">
                    Works until {shortDate(i().expiresAt)}
                  </span>
                </span>
                <button
                  type="button"
                  class="link"
                  onClick={() => props.onRevoke(i().id)}
                >
                  Cancel invite
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}
