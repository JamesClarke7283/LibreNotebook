import { createSignal, onSettled, Show } from "solid-js";
import { getJson } from "../lib/api.ts";
import { plural } from "../lib/format.ts";
import { Spinner } from "./Form.tsx";

interface Progress {
  active: boolean;
  current: number;
  total: number;
  pendingCount: number;
}

/** Shown while sources are being indexed again for another model. Until
 *  that's done, answers can miss things. */
export function ReindexBanner() {
  const [progress, setProgress] = createSignal<Progress | null>(null);
  onSettled(() => {
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    const check = async () => {
      const p = await getJson<Progress>("/api/embeddings/reindex").catch(
        () => null,
      );
      if (!alive) return;
      setProgress(p?.active ? p : null);
      if (p?.active) timer = setTimeout(check, 2000);
    };
    void check();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  });
  return (
    <Show when={progress()}>
      {(p) => (
        <p role="status" class="bg-pen-soft px-5 py-2">
          <Spinner
            label={`Indexing ${plural(p().pendingCount, "source")} again for the new model. Answers can miss things until it's done.`}
          />
        </p>
      )}
    </Show>
  );
}
