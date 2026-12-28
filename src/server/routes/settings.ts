// Model settings: read, save, and the probes the form uses while you fill
// it in. API keys go in but never come out; the browser only learns
// whether one is saved.

import { envLockState } from "../../lib/env-config.ts";
import { errorMessage } from "../../lib/logger.ts";
import { assertReachable, guardedFetch } from "../../lib/net-guard.ts";
import { getUserRole } from "../../lib/request-context.ts";
import { multiUserEnabled } from "../../lib/server-config.ts";
import {
  clearSettings,
  getOwnSettings,
  getSettings,
  saveSettings,
  saveSharedSettings,
} from "../../lib/storage.ts";
import type {
  LlmProviderConfig,
  ProviderConfig,
  SettingsView,
} from "../../lib/types.ts";
import { type Ctx, HttpError, noContent, readJson } from "../http.ts";

export function canEditShared(): boolean {
  return !multiUserEnabled() || getUserRole() === "admin";
}

function withoutKey<T extends ProviderConfig>(cfg: T) {
  const { apiKey, ...rest } = cfg;
  return { ...rest, hasApiKey: Boolean(apiKey) };
}

export async function getSettingsView(): Promise<Response> {
  const s = await getSettings();
  const shared = canEditShared();
  const view: SettingsView = {
    llm: s?.llm.baseUrl ? withoutKey(s.llm) : null,
    embedding: s?.embedding.baseUrl ? withoutKey(s.embedding) : null,
    locks: envLockState(),
    scope: shared || !(await getOwnSettings()) ? "shared" : "own",
    canEditShared: shared,
  };
  return Response.json(view);
}

export const trimSlash = (url: string) => url.trim().replace(/\/+$/, "");

/** The saved key for this exact server, so a blank field means "keep it".
 *  Tied to the address: otherwise typing a new address and pressing Test
 *  would send the old server's key to the new one. */
async function savedKey(
  kind: "llm" | "embedding",
  provider: string,
  baseUrl: string,
): Promise<string | undefined> {
  const stored = canEditShared() ? await getSettings() : await getOwnSettings();
  // Both models are often on one server; then either key will do.
  const other = kind === "llm" ? "embedding" : "llm";
  return [stored?.[kind], stored?.[other]].find(
    (cfg) =>
      cfg?.apiKey &&
      cfg.provider === provider &&
      trimSlash(cfg.baseUrl) === baseUrl,
  )?.apiKey;
}

async function parseServer(
  x: unknown,
  kind: "llm" | "embedding",
): Promise<Omit<ProviderConfig, "model">> {
  const o = (x ?? {}) as Record<string, unknown>;
  if (o.provider !== "openai" && o.provider !== "ollama") {
    throw new HttpError(400, "Choose a provider.");
  }
  if (typeof o.baseUrl !== "string" || !o.baseUrl.trim()) {
    throw new HttpError(400, "Enter the server's address.");
  }
  const baseUrl = trimSlash(o.baseUrl);
  const typed = typeof o.apiKey === "string" ? o.apiKey.trim() : "";
  // null = remove the saved key; blank or missing = keep it.
  const apiKey =
    o.apiKey === null
      ? undefined
      : typed || (await savedKey(kind, o.provider, baseUrl));
  return { provider: o.provider, baseUrl, apiKey };
}

async function parseProvider(
  x: unknown,
  kind: "llm" | "embedding",
): Promise<ProviderConfig> {
  const server = await parseServer(x, kind);
  const { model } = x as Record<string, unknown>;
  if (typeof model !== "string" || !model.trim()) {
    throw new HttpError(400, "Choose a model.");
  }
  try {
    await assertReachable(server.baseUrl);
  } catch (err) {
    throw new HttpError(400, errorMessage(err));
  }
  return { ...server, model: model.trim() };
}

async function parseLlm(x: unknown): Promise<LlmProviderConfig> {
  const base = await parseProvider(x, "llm");
  const { hasVision, numCtx } = x as Record<string, unknown>;
  const validCtx =
    numCtx === undefined ||
    numCtx === "auto" ||
    (typeof numCtx === "number" && Number.isInteger(numCtx) && numCtx > 0);
  if (!validCtx) {
    throw new HttpError(400, "The context size must be a whole number.");
  }
  return {
    ...base,
    hasVision: hasVision === true,
    numCtx: numCtx as LlmProviderConfig["numCtx"],
  };
}

export async function postSettings({ req }: Ctx): Promise<Response> {
  const body = await readJson(req);
  const locks = envLockState();
  const current = await getSettings();
  // Locked halves come from the environment whatever the client sends.
  const next = {
    llm: locks.llm ? current!.llm : await parseLlm(body.llm),
    embedding: locks.embedding
      ? current!.embedding
      : await parseProvider(body.embedding, "embedding"),
    configuredAt: new Date().toISOString(),
  };
  if (canEditShared()) {
    await saveSharedSettings(next);
    // An admin whose data isn't in the base directory may have settings
    // from before they were shared; those would keep winning.
    if (multiUserEnabled() && (await getOwnSettings())) {
      const own = await getOwnSettings();
      if (own?.configuredAt !== next.configuredAt) await clearSettings();
    }
  } else {
    await saveSettings(next);
  }
  return Response.json({ ok: true });
}

/** Back to the server's shared settings. */
export async function deleteSettings(): Promise<Response> {
  if (canEditShared()) {
    throw new HttpError(409, "These are the shared settings.");
  }
  await clearSettings();
  return noContent();
}

// ---------------------------------------------------------------- probes

/** These two always answer 200 with { ok }, so the form can show the
 *  problem next to the field. */
export function probeFailure(err: unknown, baseUrl: string): Response {
  const msg = errorMessage(err);
  const error = /ECONNREFUSED|Unable to connect|ConnectionRefused/i.test(msg)
    ? `Nothing is answering at ${baseUrl}. Is the server running?`
    : /timed? ?out/i.test(msg)
      ? `${baseUrl} took too long to answer.`
      : msg;
  return Response.json({ ok: false, error });
}

async function fetchJson(
  url: string,
  apiKey: string | undefined,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  const res = await guardedFetch(url, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(apiKey && { Authorization: `Bearer ${apiKey}` }),
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(
      res.status === 401 || res.status === 403
        ? "The server refused the API key."
        : `The server answered ${res.status} ${res.statusText}.`,
    );
  }
  return (await res.json()) as Record<string, unknown>;
}

/** Body: { kind, provider, baseUrl, apiKey? } → { ok, models } */
export async function testConnection({ req }: Ctx): Promise<Response> {
  const body = await readJson(req);
  const kind = body.kind === "embedding" ? "embedding" : "llm";
  const { provider, baseUrl, apiKey } = await parseServer(body, kind);
  try {
    let names: unknown[];
    if (provider === "ollama") {
      const json = await fetchJson(`${baseUrl}/api/tags`, apiKey);
      names = ((json.models ?? []) as Array<{ name?: string }>).map(
        (m) => m.name,
      );
    } else {
      const json = await fetchJson(`${baseUrl}/models`, apiKey);
      names = ((json.data ?? []) as Array<{ id?: string }>).map((m) => m.id);
    }
    const models = names.filter((n) => typeof n === "string").sort();
    return Response.json({ ok: true, models });
  } catch (err) {
    return probeFailure(err, baseUrl);
  }
}

/** Body: { provider, baseUrl, apiKey?, model }
 *  → { ok, visionAuto, hasVision, contextLength } */
export async function probeModel({ req }: Ctx): Promise<Response> {
  const body = await readJson(req);
  const { provider, baseUrl, apiKey } = await parseServer(body, "llm");
  if (typeof body.model !== "string" || !body.model.trim()) {
    throw new HttpError(400, "Choose a model.");
  }
  if (provider === "openai") {
    // No standard way to ask; the user ticks the box.
    return Response.json({
      ok: true,
      visionAuto: false,
      hasVision: null,
      contextLength: null,
    });
  }
  try {
    const json = (await fetchJson(`${baseUrl}/api/show`, apiKey, {
      method: "POST",
      body: JSON.stringify({ model: body.model.trim() }),
    })) as {
      capabilities?: string[];
      details?: { families?: string[] };
      model_info?: Record<string, unknown>;
    };
    const caps = (json.capabilities ?? []).map((c) => c.toLowerCase());
    // Older Ollama builds list a CLIP family instead of a capability.
    const families = (json.details?.families ?? []).map((f) => f.toLowerCase());
    const context = Object.entries(json.model_info ?? {}).find(
      ([k, v]) => k.endsWith(".context_length") && typeof v === "number",
    );
    return Response.json({
      ok: true,
      visionAuto: true,
      hasVision:
        caps.includes("vision") ||
        families.includes("clip") ||
        families.includes("mllama"),
      contextLength: context?.[1] ?? null,
    });
  } catch (err) {
    return probeFailure(err, baseUrl);
  }
}
