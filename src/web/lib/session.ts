// What the server told us about itself and about you. One per tab.

import { createSignal } from "solid-js";
import type { Bootstrap } from "../../lib/types.ts";
import { errorText, getJson, handleSignedOut } from "./api.ts";
import { setLogLevel } from "./logger.ts";
import { syncServiceWorker } from "./pwa.ts";

const [boot, setBoot] = createSignal<Bootstrap | null>(null);
const [bootError, setBootError] = createSignal<string | null>(null);

export { boot, bootError };

/** Ask again after anything that changes the answer: signing in or out,
 *  saving models, switching server mode. Resolves with the new state,
 *  because the signal itself updates a moment later. */
export async function reloadSession(): Promise<Bootstrap | null> {
  try {
    const next = await getJson<Bootstrap>("/api/bootstrap");
    setLogLevel(next.logLevel);
    setBootError(null);
    setBoot(next);
    syncServiceWorker(next.serverMode);
    return next;
  } catch (err) {
    setBootError(errorText(err));
    return null;
  }
}

handleSignedOut(() => {
  if (boot()?.user) void reloadSession();
});
