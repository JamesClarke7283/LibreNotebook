import type { JSX } from "@solidjs/web";
import {
  createMemo,
  createSignal,
  createStore,
  createUniqueId,
  For,
  Loading,
  refresh,
  Show,
  untrack,
} from "solid-js";
import type {
  ProviderKind,
  PublicLlmConfig,
  PublicProviderConfig,
  SettingsView,
} from "../../lib/types.ts";
import { Confirm } from "../components/Confirm.tsx";
import { TextField } from "../components/Cover.tsx";
import {
  Checkbox,
  Choice,
  ErrorText,
  Field,
  Spinner,
} from "../components/Form.tsx";
import { errorText, getJson, send } from "../lib/api.ts";
import { plural } from "../lib/format.ts";

type Kind = "llm" | "embedding";

const PROVIDERS = [
  { value: "ollama", label: "Ollama" },
  { value: "openai", label: "OpenAI or compatible" },
] as const;

const PRESETS: Record<
  ProviderKind,
  { baseUrl: string; llm: string; embedding: string }
> = {
  openai: {
    baseUrl: "https://api.openai.com/v1",
    llm: "gpt-4o-mini",
    embedding: "text-embedding-3-small",
  },
  ollama: {
    baseUrl: "http://localhost:11434",
    llm: "llama3.1",
    embedding: "nomic-embed-text",
  },
};

interface Half {
  provider: ProviderKind;
  baseUrl: string;
  /** What was typed; blank keeps the saved key. */
  apiKey: string;
  removeKey: boolean;
  model: string;
}
interface Draft {
  llm: Half & {
    hasVision: boolean;
    numCtx: "auto" | "custom";
    context: string;
  };
  embedding: Half;
  /** The searching model is on the answering model's server. */
  sameServer: boolean;
}

function half(kind: Kind, saved: PublicProviderConfig | null): Half {
  const provider = saved?.provider ?? "ollama";
  return {
    provider,
    baseUrl: saved?.baseUrl ?? PRESETS[provider].baseUrl,
    apiKey: "",
    removeKey: false,
    model: saved?.model ?? PRESETS[provider][kind],
  };
}

function toDraft(view: SettingsView): Draft {
  const llm: PublicLlmConfig | null = view.llm;
  const custom = typeof llm?.numCtx === "number";
  return {
    llm: {
      ...half("llm", llm),
      hasVision: llm?.hasVision ?? false,
      numCtx: custom ? "custom" : "auto",
      context: custom ? String(llm?.numCtx) : "8192",
    },
    embedding: half("embedding", view.embedding),
    sameServer:
      !view.locks.embedding &&
      (!view.embedding ||
        (view.embedding.provider === llm?.provider &&
          view.embedding.baseUrl === llm.baseUrl)),
  };
}

export function ModelSettings(props: {
  onboarding?: boolean;
  onSaved?: () => Promise<void>;
}) {
  const view = createMemo(() => getJson<SettingsView>("/api/settings"));
  /** A member who wants other models than the shared ones. */
  const [own, setOwn] = createSignal(false);
  /** Kept here, because saving replaces the form. */
  const [saved, setSaved] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  async function backToShared() {
    try {
      await send("DELETE", "/api/settings");
      setOwn(false);
      refresh(view);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <Loading fallback={<Spinner label="Loading" />}>
      <Show
        when={
          view().canEditShared ||
          view().scope === "own" ||
          own() ||
          !view().llm ||
          !view().embedding
        }
        fallback={
          <div class="space-y-3">
            <p>
              You're using the models an admin set up: {view().llm?.model} for
              answers and {view().embedding?.model} for searching your sources.
            </p>
            <button type="button" class="btn" onClick={() => setOwn(true)}>
              Use my own instead
            </button>
          </div>
        }
      >
        <Show when={view().scope === "own" && !view().canEditShared}>
          <div class="mb-6 flex flex-wrap items-center gap-3">
            <p>These are your own models, not the ones an admin set up.</p>
            <button type="button" class="btn" onClick={backToShared}>
              Use the shared ones
            </button>
          </div>
        </Show>
        <ErrorText message={error()} />
        {/* A new form for new settings, so it never mixes old and new. */}
        <Show when={view()} keyed>
          {(v) => (
            <Form
              view={v}
              onboarding={props.onboarding}
              saved={saved()}
              onChange={() => setSaved(false)}
              onSaved={async () => {
                setSaved(true);
                refresh(view);
                await props.onSaved?.();
              }}
            />
          )}
        </Show>
      </Show>
    </Loading>
  );
}

function Form(props: {
  view: SettingsView;
  onboarding?: boolean;
  saved: boolean;
  onChange: () => void;
  onSaved: () => Promise<void>;
}) {
  const view = untrack(() => props.view);
  const [draft, setDraft] = createStore<Draft>(toDraft(view));
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [confirming, setConfirming] = createSignal(false);

  function change(kind: Kind, patch: Partial<Draft["llm"]>) {
    props.onChange();
    setDraft((d) => {
      Object.assign(d[kind], patch);
      if (kind === "llm" && patch.provider && d.sameServer) {
        d.embedding.model = PRESETS[patch.provider].embedding;
      }
    });
  }

  function setSameServer(same: boolean) {
    props.onChange();
    setDraft((d) => {
      d.sameServer = same;
      const { provider, baseUrl } = d.llm;
      if (d.embedding.provider !== provider) {
        d.embedding.model = PRESETS[provider].embedding;
      }
      Object.assign(d.embedding, { provider, baseUrl, apiKey: "" });
    });
  }

  const embedding = (): Half => {
    if (!draft.sameServer) return draft.embedding;
    const { provider, baseUrl, apiKey, removeKey } = draft.llm;
    const { model } = draft.embedding;
    return { provider, baseUrl, apiKey, removeKey, model };
  };

  const embeddingChanged = () => {
    const before = view.embedding;
    if (!before || view.locks.embedding) return false;
    const now = embedding();
    return (
      now.provider !== before.provider ||
      now.model.trim() !== before.model ||
      now.baseUrl.trim().replace(/\/+$/, "") !== before.baseUrl
    );
  };

  const payload = (h: Half) => ({
    provider: h.provider,
    baseUrl: h.baseUrl,
    model: h.model,
    apiKey: h.removeKey ? null : h.apiKey,
  });

  async function save() {
    const { llm } = draft;
    // Before saving: afterwards nothing is different any more.
    const reindex = embeddingChanged();
    await send("POST", "/api/settings", {
      llm: {
        ...payload(llm),
        hasVision: llm.hasVision,
        numCtx:
          llm.provider !== "ollama"
            ? undefined
            : llm.numCtx === "auto"
              ? "auto"
              : Number(llm.context),
      },
      embedding: payload(embedding()),
    });
    if (reindex) await send("POST", "/api/embeddings/reindex");
    await props.onSaved();
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    setError(null);
    if (embeddingChanged()) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    try {
      await save();
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  }

  return (
    <form class="space-y-10" onSubmit={submit}>
      <HalfForm
        kind="llm"
        title="The model that answers"
        half={draft.llm}
        saved={view.llm}
        locked={view.locks.llm}
        onChange={(p) => change("llm", p)}
      >
        <AnswerOptions llm={draft.llm} onChange={(p) => change("llm", p)} />
      </HalfForm>
      <HalfForm
        kind="embedding"
        title="The model that searches"
        about="An embedding model. It finds the passages in your sources that fit a question."
        half={embedding()}
        sameServer={view.locks.embedding ? undefined : draft.sameServer}
        setSameServer={setSameServer}
        saved={view.embedding}
        locked={view.locks.embedding}
        onChange={(p) => change("embedding", p)}
      />
      <ErrorText message={error()} />
      <Show when={!(view.locks.llm && view.locks.embedding)}>
        <div class="flex items-center gap-4">
          <button type="submit" class="btn btn-pen" disabled={busy()}>
            <Show
              when={busy()}
              fallback={props.onboarding ? "Save and start" : "Save models"}
            >
              <Spinner label="Saving" />
            </Show>
          </button>
          <Show when={props.saved && !props.onboarding}>
            <span role="status" class="text-ok">
              Saved
            </span>
          </Show>
        </div>
      </Show>
      <Show when={confirming()}>
        <Confirm
          title="Index everything again?"
          action="Save and index again"
          onClose={() => setConfirming(false)}
          onConfirm={save}
        >
          <p>
            {draft.embedding.model} can't use the index that{" "}
            {view.embedding?.model} made, so every source has to be indexed
            again. That runs in the background; until it's done, answers can
            miss things.
          </p>
        </Confirm>
      </Show>
    </form>
  );
}

interface TestResult {
  ok: boolean;
  models?: string[];
  error?: string;
}

function HalfForm(props: {
  kind: Kind;
  title: string;
  about?: string;
  half: Half;
  saved: PublicProviderConfig | null;
  locked: boolean;
  onChange: (patch: Partial<Half>) => void;
  /** undefined: there's no choice, always ask for the server. */
  sameServer?: boolean;
  setSameServer?: (same: boolean) => void;
  children?: JSX.Element;
}) {
  const [test, setTest] = createSignal<TestResult | null>(null);
  const [testing, setTesting] = createSignal(false);
  const [typing, setTyping] = createSignal(false);
  const hasKey = () =>
    props.saved?.hasApiKey &&
    props.saved.provider === props.half.provider &&
    props.saved.baseUrl === props.half.baseUrl.trim().replace(/\/+$/, "");
  const models = () => test()?.models ?? [];

  async function runTest() {
    setTesting(true);
    setTest(null);
    try {
      const { provider, baseUrl, apiKey, removeKey } = props.half;
      const result = await send<TestResult>("POST", "/api/test-connection", {
        kind: props.kind,
        provider,
        baseUrl,
        apiKey: removeKey ? null : apiKey,
      });
      setTest(result);
    } catch (err) {
      setTest({ ok: false, error: errorText(err) });
    }
    setTesting(false);
  }

  const serverChanged = (patch: Partial<Half>) => {
    setTest(null);
    props.onChange(patch);
  };

  return (
    <fieldset disabled={props.locked} class="min-w-0">
      <legend class="mb-4">
        <span class="font-title text-xl font-semibold">{props.title}</span>
        <Show when={props.about}>
          <span class="mt-1 block text-ink-2">{props.about}</span>
        </Show>
        <Show when={props.locked}>
          <span class="mt-1 block text-ink-2">
            Set in this server's .env file, so it can't be changed here.
          </span>
        </Show>
      </legend>
      <div class="space-y-4">
        <Show when={props.sameServer !== undefined}>
          <Checkbox
            label="On the same server as the model that answers"
            checked={props.sameServer ?? false}
            onChange={(same) => {
              setTest(null);
              props.setSameServer?.(same);
            }}
          />
        </Show>
        <Show when={!props.sameServer}>
          <Choice
            label="Where it runs"
            value={props.half.provider}
            options={PROVIDERS}
            onChange={(provider) =>
              serverChanged({
                provider,
                baseUrl: PRESETS[provider].baseUrl,
                model: PRESETS[provider][props.kind],
                apiKey: "",
              })
            }
          />
          <TextField
            label="Address"
            required
            value={props.half.baseUrl}
            onInput={(baseUrl) => serverChanged({ baseUrl })}
            placeholder={PRESETS[props.half.provider].baseUrl}
          />
          <div>
            <TextField
              label={
                props.half.provider === "ollama"
                  ? "API key (optional)"
                  : "API key"
              }
              type="password"
              autocomplete="off"
              value={props.half.apiKey}
              disabled={props.half.removeKey}
              placeholder={hasKey() ? "Saved. Type here to replace it." : ""}
              onInput={(apiKey) => serverChanged({ apiKey })}
            />
            <Show when={hasKey() && !props.locked}>
              <div class="mt-2">
                <Checkbox
                  label="Remove the saved key"
                  checked={props.half.removeKey}
                  onChange={(removeKey) => serverChanged({ removeKey })}
                />
              </div>
            </Show>
          </div>
        </Show>
        <Field label="Model">
          {({ id }) => (
            <div class="flex flex-wrap gap-2">
              <Show
                when={models().length && !typing()}
                fallback={
                  <input
                    id={id}
                    class="field min-w-48 flex-1"
                    required
                    spellcheck={false}
                    autocomplete="off"
                    value={props.half.model}
                    onInput={(e) =>
                      props.onChange({ model: e.currentTarget.value })
                    }
                  />
                }
              >
                <ModelSelect
                  id={id}
                  model={props.half.model}
                  models={models()}
                  onChange={(model) => props.onChange({ model })}
                  onOther={() => setTyping(true)}
                />
              </Show>
              <button
                type="button"
                class="btn"
                disabled={testing() || !props.half.baseUrl.trim()}
                onClick={runTest}
              >
                <Show when={testing()} fallback="Test connection">
                  <Spinner label="Testing" />
                </Show>
              </button>
            </div>
          )}
        </Field>
        <Show when={test()}>
          {(t) => (
            <p role="status" class={t().ok ? "text-ok" : "text-danger"}>
              {t().ok
                ? models().length
                  ? `Connected. It has ${plural(models().length, "model")}; choose one above.`
                  : "Connected, but the server has no models yet."
                : t().error}
            </p>
          )}
        </Show>
        {props.children}
      </div>
    </fieldset>
  );
}

const OTHER = "\0other";

function ModelSelect(props: {
  id: string;
  model: string;
  models: string[];
  onChange: (model: string) => void;
  onOther: () => void;
}) {
  // Ollama lists "llama3.1:latest" for what everyone calls "llama3.1".
  const current = () =>
    props.models.find(
      (m) => m === props.model || m === `${props.model}:latest`,
    );
  return (
    <select
      id={props.id}
      class="field min-w-48 flex-1"
      onChange={(e) => {
        if (e.currentTarget.value === OTHER) props.onOther();
        else props.onChange(e.currentTarget.value);
      }}
    >
      <Show when={!current()}>
        <option value={props.model} selected>
          {props.model
            ? `${props.model} (not on this server)`
            : "Choose a model"}
        </option>
      </Show>
      <For each={props.models}>
        {(m) => (
          <option value={m} selected={m === current()}>
            {m}
          </option>
        )}
      </For>
      <option value={OTHER}>Type another name</option>
    </select>
  );
}

interface Probe {
  ok: boolean;
  error?: string;
  hasVision: boolean | null;
  contextLength: number | null;
}

/** What only matters for the answering model: pictures and memory. */
function AnswerOptions(props: {
  llm: Draft["llm"];
  onChange: (patch: Partial<Draft["llm"]>) => void;
}) {
  const [probe, setProbe] = createSignal<Probe | null>(null);
  const [busy, setBusy] = createSignal(false);
  const contextId = createUniqueId();

  async function detect() {
    setBusy(true);
    try {
      const { provider, baseUrl, apiKey, model } = props.llm;
      const p = await send<Probe>("POST", "/api/probe-model", {
        provider,
        baseUrl,
        apiKey,
        model,
      });
      setProbe(p);
      if (p.ok && p.hasVision !== null) {
        props.onChange({ hasVision: p.hasVision });
      }
    } catch (err) {
      setProbe({
        ok: false,
        error: errorText(err),
        hasVision: null,
        contextLength: null,
      });
    }
    setBusy(false);
  }

  return (
    <>
      <Checkbox
        label="This model can look at pictures"
        hint="Lets it check infographics it draws."
        checked={props.llm.hasVision}
        onChange={(hasVision) => props.onChange({ hasVision })}
      />
      <Show when={props.llm.provider === "ollama"}>
        <div class="space-y-3">
          <Choice
            label="How much it reads at once"
            value={props.llm.numCtx}
            options={[
              { value: "auto", label: "As much as it can" },
              { value: "custom", label: "Limit it" },
            ]}
            onChange={(numCtx) => props.onChange({ numCtx })}
          />
          <Show when={props.llm.numCtx === "custom"}>
            <div>
              <label for={contextId} class="mb-1 block">
                Context size in tokens
              </label>
              <input
                id={contextId}
                class="field max-w-40"
                type="number"
                min="512"
                step="1"
                required
                value={props.llm.context}
                onInput={(e) =>
                  props.onChange({ context: e.currentTarget.value })
                }
              />
              <p class="mt-1 text-sm text-ink-2">
                Lower it if your computer runs out of memory.
              </p>
            </div>
          </Show>
          <div class="flex flex-wrap items-center gap-3">
            <button
              type="button"
              class="link"
              disabled={busy()}
              onClick={detect}
            >
              Ask Ollama what this model can do
            </button>
            <Show when={probe()}>
              {(p) => (
                <span role="status" class={p().ok ? "text-ok" : "text-danger"}>
                  {p().ok
                    ? [
                        p().hasVision
                          ? "It can look at pictures"
                          : "It can't look at pictures",
                        p().contextLength &&
                          `reads up to ${p().contextLength?.toLocaleString()} tokens`,
                      ]
                        .filter(Boolean)
                        .join(" and ")
                    : p().error}
                </span>
              )}
            </Show>
          </div>
        </div>
      </Show>
    </>
  );
}
