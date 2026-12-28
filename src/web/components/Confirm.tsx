import type { JSX } from "@solidjs/web";
import { createSignal } from "solid-js";
import { errorText } from "../lib/api.ts";
import { Dialog } from "./Dialog.tsx";
import { ErrorText, Spinner } from "./Form.tsx";

/** Asks before something that can't be undone. The button repeats what
 *  will happen, and problems are shown here instead of getting lost. */
export function Confirm(props: {
  title: string;
  children: JSX.Element;
  action: string;
  danger?: boolean;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
}) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await props.onConfirm();
      props.onClose();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }
  return (
    <Dialog title={props.title} onClose={props.onClose}>
      <div class="space-y-3 px-5 py-4">
        {props.children}
        <ErrorText message={error()} />
      </div>
      <div class="flex flex-wrap justify-end gap-2 px-5 pb-5">
        <button type="button" class="btn" onClick={() => props.onClose()}>
          Cancel
        </button>
        <button
          type="button"
          class={["btn", props.danger ? "btn-danger" : "btn-pen"]}
          disabled={busy()}
          onClick={confirm}
        >
          {busy() ? <Spinner label={props.action} /> : props.action}
        </button>
      </div>
    </Dialog>
  );
}
