// The speech server that records the Studio's audio and video. Optional:
// without one the browser reads things out.

import {
  createMemo,
  createSignal,
  createStore,
  For,
  Loading,
  onCleanup,
  refresh,
  Show,
  untrack,
} from "solid-js";
import type { SpeechConfig, SpeechView } from "../../lib/types.ts";
import { TextField } from "../components/Cover.tsx";
import {
  Checkbox,
  Choice,
  ErrorText,
  Field,
  Spinner,
} from "../components/Form.tsx";
import { PlayIcon } from "../components/Icons.tsx";
import { errorText, getJson, request, send } from "../lib/api.ts";
import { plural } from "../lib/format.ts";
import { reloadSession } from "../lib/session.ts";

type Service = SpeechConfig["service"];

const PRESETS: Record<
  Service,
  { baseUrl: string; model: string; voices: [string, string] }
> = {
  // Kokoro-FastAPI, the easiest one to run yourself.
  openai: {
    baseUrl: "http://localhost:8880/v1",
    model: "kokoro",
    voices: ["af_bella", "am_michael"],
  },
  elevenlabs: {
    baseUrl: "https://api.elevenlabs.io",
    model: "eleven_multilingual_v2",
    voices: ["", ""],
  },
};

interface Draft {
  service: Service;
  baseUrl: string;
  apiKey: string;
  removeKey: boolean;
  model: string;
  first: string;
  second: string;
}

interface Offer {
  ok: boolean;
  error?: string;
  models?: string[];
  voices?: Array<{ id: string; name: string }>;
}

const trimmed = (url: string) => url.trim().replace(/\/+$/, "");

export function SpeechSettings() {
  const view = createMemo(() => getJson<SpeechView>("/api/speech"));
  /** Filling in the form although nothing is saved yet. */
  const [adding, setAdding] = createSignal(false);
  const [saved, setSaved] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  async function changed(isSaved: boolean) {
    setAdding(false);
    setSaved(isSaved);
    refresh(view);
    await reloadSession();
  }

  async function remove() {
    setError(null);
    try {
      await send("DELETE", "/api/speech");
      await changed(false);
    } catch (err) {
      setError(errorText(err));
    }
  }

  const isMine = () => view().canEditShared || view().scope === "own";

  return (
    <Loading fallback={<Spinner label="Loading" />}>
      <p class="mb-6 max-w-[38rem] text-ink-2">
        The Studio can turn your sources into audio and narrated video. A speech
        server records those, so they sound better and can be downloaded.
        Without one, your browser reads them out with its own voices.
      </p>
      <Show
        when={(view().speech && isMine()) || adding()}
        fallback={
          <div class="space-y-3">
            <p>
              {view().speech
                ? `You're using the speech server an admin set up, with the model ${view().speech?.model}.`
                : "There's no speech server yet, so the browser's voices are used."}
            </p>
            <button type="button" class="btn" onClick={() => setAdding(true)}>
              {view().speech ? "Use my own instead" : "Set up a speech server"}
            </button>
          </div>
        }
      >
        {/* A new form for new settings, so it never mixes old and new. */}
        <Show when={view()} keyed>
          {(v) => (
            <Form
              view={isMine() ? v : { ...v, speech: null }}
              saved={saved()}
              onEdit={() => setSaved(false)}
              onSaved={() => changed(true)}
            />
          )}
        </Show>
        <Show when={view().speech && isMine() && !view().locked}>
          <div class="mt-8 border-t border-rule pt-5">
            <button type="button" class="btn" onClick={remove}>
              {view().canEditShared
                ? "Stop using this server"
                : "Use the shared one"}
            </button>
            <p class="mt-2 text-sm text-ink-2">
              Recordings you've already made are kept.
            </p>
          </div>
        </Show>
      </Show>
      <ErrorText message={error()} class="mt-4" />
    </Loading>
  );
}

function Form(props: {
  view: SpeechView;
  saved: boolean;
  onEdit: () => void;
  onSaved: () => Promise<void>;
}) {
  const { speech: before, locked } = untrack(() => props.view);
  const service = before?.service ?? "openai";
  const [draft, setDraft] = createStore<Draft>({
    service,
    baseUrl: before?.baseUrl ?? PRESETS[service].baseUrl,
    apiKey: "",
    removeKey: false,
    model: before?.model ?? PRESETS[service].model,
    first: before?.voices[0] ?? PRESETS[service].voices[0],
    second: before?.voices[1] ?? PRESETS[service].voices[1],
  });
  const [offer, setOffer] = createSignal<Offer | null>(null);
  const [testing, setTesting] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const change = (patch: Partial<Draft>) => {
    props.onEdit();
    setDraft((d) => {
      Object.assign(d, patch);
    });
  };
  const serverChanged = (patch: Partial<Draft>) => {
    setOffer(null);
    change(patch);
  };
  const hasKey = () =>
    before?.hasApiKey &&
    before.service === draft.service &&
    before.baseUrl === trimmed(draft.baseUrl);

  const payload = () => ({
    service: draft.service,
    baseUrl: draft.baseUrl,
    apiKey: draft.removeKey ? null : draft.apiKey,
    model: draft.model,
    voices: [draft.first, draft.second],
  });

  async function test() {
    setTesting(true);
    setOffer(null);
    try {
      const found = await send<Offer>("POST", "/api/speech/test", payload());
      setOffer(found);
      // Names that can't be right are only in the way.
      const ids = found.voices?.map((v) => v.id) ?? [];
      if (ids.length) {
        change({
          first: ids.includes(draft.first) ? draft.first : ids[0],
          second: ids.includes(draft.second)
            ? draft.second
            : (ids[1] ?? ids[0]),
        });
      }
    } catch (err) {
      setOffer({ ok: false, error: errorText(err) });
    }
    setTesting(false);
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await send("POST", "/api/speech", payload());
      await props.onSaved();
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  }

  return (
    <form class="space-y-5" onSubmit={submit}>
      <Show when={locked}>
        <p class="text-ink-2">
          Set in this server's .env file, so it can't be changed here.
        </p>
      </Show>
      <fieldset disabled={locked} class="min-w-0 space-y-5">
        <Choice
          label="Kind of server"
          value={draft.service}
          options={[
            { value: "openai", label: "OpenAI-compatible" },
            { value: "elevenlabs", label: "ElevenLabs" },
          ]}
          onChange={(next) => {
            const { voices, ...preset } = PRESETS[next];
            serverChanged({
              service: next,
              ...preset,
              first: voices[0],
              second: voices[1],
              apiKey: "",
              removeKey: false,
            });
          }}
        />
        <TextField
          label="Address"
          required
          value={draft.baseUrl}
          onInput={(baseUrl) => serverChanged({ baseUrl })}
          placeholder={PRESETS[draft.service].baseUrl}
          hint={
            draft.service === "openai" ? (
              <>
                Any server with OpenAI's speech API, such as Kokoro-FastAPI,
                Speaches or LocalAI. Usually ends in /v1. OpenAI's own speech
                models stop working on 6 January 2027.
              </>
            ) : undefined
          }
        />
        <div>
          <TextField
            label={
              draft.service === "openai"
                ? "API key (if the server needs one)"
                : "API key"
            }
            type="password"
            autocomplete="off"
            value={draft.apiKey}
            disabled={draft.removeKey}
            placeholder={hasKey() ? "Saved. Type here to replace it." : ""}
            onInput={(apiKey) => serverChanged({ apiKey })}
          />
          <Show when={hasKey() && !locked}>
            <div class="mt-2">
              <Checkbox
                label="Remove the saved key"
                checked={draft.removeKey}
                onChange={(removeKey) => serverChanged({ removeKey })}
              />
            </div>
          </Show>
        </div>
        <div>
          <button
            type="button"
            class="btn"
            disabled={testing() || !draft.baseUrl.trim()}
            onClick={test}
          >
            <Show when={testing()} fallback="Look up models and voices">
              <Spinner label="Looking" />
            </Show>
          </button>
          <Show when={offer()}>
            {(o) => (
              <p
                role="status"
                class={["mt-2", o().ok ? "text-ok" : "text-danger"]}
              >
                {!o().ok
                  ? o().error
                  : o().voices?.length
                    ? `Connected. It has ${plural(o().voices?.length ?? 0, "voice")}; choose two below.`
                    : "Connected. This server doesn't list its voices, so type their names below."}
              </p>
            )}
          </Show>
        </div>
        <Pick
          label="Model"
          value={draft.model}
          options={(offer()?.models ?? []).map((id) => ({ id, name: id }))}
          onChange={(model) => change({ model })}
        />
        <div class="grid gap-5 sm:grid-cols-2">
          <VoiceField
            label="Host and narrator"
            speaker={0}
            value={draft.first}
            voices={offer()?.voices ?? []}
            payload={payload}
            onChange={(first) => change({ first })}
          />
          <VoiceField
            label="Guest"
            speaker={1}
            value={draft.second}
            voices={offer()?.voices ?? []}
            payload={payload}
            onChange={(second) => change({ second })}
          />
        </div>
      </fieldset>
      <ErrorText message={error()} />
      <Show when={!locked}>
        <div class="flex items-center gap-4">
          <button type="submit" class="btn btn-pen" disabled={busy()}>
            <Show when={busy()} fallback="Save speech settings">
              <Spinner label="Saving" />
            </Show>
          </button>
          <Show when={props.saved}>
            <span role="status" class="text-ok">
              Saved
            </span>
          </Show>
        </div>
      </Show>
    </form>
  );
}

/** A list when the server told us what there is, a text field until then. */
function Pick(props: {
  label: string;
  value: string;
  options: Array<{ id: string; name: string }>;
  onChange: (value: string) => void;
}) {
  const known = () => props.options.some((o) => o.id === props.value);
  return (
    <Field label={props.label}>
      {({ id }) => (
        <Show
          when={props.options.length}
          fallback={
            <input
              id={id}
              class="field"
              required
              spellcheck={false}
              autocomplete="off"
              value={props.value}
              onInput={(e) => props.onChange(e.currentTarget.value)}
            />
          }
        >
          <select
            id={id}
            class="field"
            onChange={(e) => props.onChange(e.currentTarget.value)}
          >
            <Show when={!known()}>
              <option value={props.value} selected>
                {props.value || "Choose one"}
              </option>
            </Show>
            <For each={props.options}>
              {(o) => (
                <option value={o.id} selected={o.id === props.value}>
                  {o.name}
                </option>
              )}
            </For>
          </select>
        </Show>
      )}
    </Field>
  );
}

function VoiceField(props: {
  label: string;
  speaker: 0 | 1;
  value: string;
  voices: Array<{ id: string; name: string }>;
  payload: () => object;
  onChange: (value: string) => void;
}) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const player = new Audio();
  onCleanup(() => player.pause());

  async function sample() {
    setBusy(true);
    setError(null);
    try {
      const res = await request("/api/speech/sample", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...props.payload(), voice: props.speaker }),
      });
      if (res.headers.get("content-type")?.startsWith("application/json")) {
        throw new Error(((await res.json()) as Offer).error);
      }
      player.src = URL.createObjectURL(await res.blob());
      await player.play();
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  }

  return (
    <div>
      <Pick
        label={props.label}
        value={props.value}
        options={props.voices}
        onChange={props.onChange}
      />
      <button
        type="button"
        class="link mt-2 inline-flex items-center gap-1.5"
        disabled={busy() || !props.value}
        onClick={sample}
      >
        <Show when={busy()} fallback={<PlayIcon />}>
          <span class="spinner" />
        </Show>
        Play a sample
      </button>
      <ErrorText message={error()} class="mt-1 text-sm" />
    </div>
  );
}
