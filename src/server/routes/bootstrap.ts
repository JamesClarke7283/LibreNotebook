// The first thing the app asks for: who are you, and what's set up?

import { emailEnabled } from "../../lib/email.ts";
import { logLevel } from "../../lib/logger.ts";
import { getUserId } from "../../lib/request-context.ts";
import { serverConfig } from "../../lib/server-config.ts";
import { isFullyConfigured } from "../../lib/settings-guard.ts";
import { getSettings, getSpeech } from "../../lib/storage.ts";
import type { Bootstrap } from "../../lib/types.ts";
import { getVersion } from "../../lib/version.ts";
import { getPerson, hasAccounts, pendingCount } from "../accounts.ts";

export async function get(): Promise<Response> {
  const { serverMode, accounts, signup } = serverConfig();
  const uid = accounts ? getUserId() : null;
  const person = uid ? await getPerson(uid) : null;
  const out: Bootstrap = {
    version: getVersion(),
    logLevel: logLevel(),
    configured:
      (!accounts || person !== null) && isFullyConfigured(await getSettings()),
    serverMode,
    accounts,
    signup,
    needsSetup: accounts && !(await hasAccounts()),
    emailEnabled: emailEnabled(),
    speech: (!accounts || person !== null) && (await getSpeech()) !== null,
    user: person && {
      id: person.id,
      name: person.name,
      email: person.email,
      role: person.role,
    },
    pendingPeople: person?.role === "admin" ? await pendingCount() : 0,
  };
  return Response.json(out, { headers: { "Cache-Control": "no-store" } });
}
