import { createSignal, Show } from "solid-js";
import { ErrorText, Spinner } from "../components/Form.tsx";
import { errorText, send } from "../lib/api.ts";
import { plural } from "../lib/format.ts";

export function SearchIndex() {
  const [busy, setBusy] = createSignal(false);
  const [started, setStarted] = createSignal<number | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  async function reindex() {
    setBusy(true);
    setError(null);
    try {
      const { reindexing } = await send<{ reindexing: number }>(
        "POST",
        "/api/embeddings/reindex",
      );
      setStarted(reindexing);
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  }

  return (
    <div class="space-y-3">
      <p class="max-w-prose">
        If answers miss things you know are in your sources, index them again.
        Your sources, conversations and notes stay as they are.
      </p>
      <div class="flex flex-wrap items-center gap-4">
        <button type="button" class="btn" disabled={busy()} onClick={reindex}>
          <Show when={busy()} fallback="Index again">
            <Spinner label="Starting" />
          </Show>
        </button>
        <Show when={started() !== null}>
          <span role="status">
            {started()
              ? `Indexing ${plural(started() ?? 0, "source")} in the background.`
              : "There are no sources to index yet."}
          </span>
        </Show>
      </div>
      <ErrorText message={error()} />
    </div>
  );
}
