// Provider and mail presets from the environment. Bun reads `.env` from the
// working directory before any module runs, so everything here is a plain
// `process.env` lookup.
//
// When LLM_BASE_URL + LLM_MODEL (and the embedding equivalents) are set,
// /api/settings reports those fields as locked and the settings form shows
// them read-only. That's how an operator ships a preconfigured deployment
// without handing out API keys.

import { SPEECH_DEFAULTS } from "./speech.ts";
import type {
  LlmProviderConfig,
  ProviderConfig,
  ProviderKind,
  SpeechConfig,
} from "./types.ts";

function asProvider(s: string | undefined): ProviderKind | null {
  if (s === "openai" || s === "ollama") return s;
  return null;
}

/**
 * The LLM provider preset, or null when the env doesn't fully specify
 * one. Required vars: LLM_BASE_URL + LLM_MODEL. Optional vars:
 * LLM_PROVIDER (defaults to openai), LLM_API_KEY, LLM_HAS_VISION
 * (truthy → true), LLM_NUM_CTX (number or "auto").
 */
export function envLlmConfig(): LlmProviderConfig | null {
  const base = process.env.LLM_BASE_URL?.trim();
  const model = process.env.LLM_MODEL?.trim();
  if (!base || !model) return null;
  const provider =
    asProvider(process.env.LLM_PROVIDER?.trim().toLowerCase()) ?? "openai";
  const apiKey = process.env.LLM_API_KEY?.trim() || undefined;
  const hasVisionRaw = process.env.LLM_HAS_VISION?.trim().toLowerCase();
  const hasVision =
    hasVisionRaw === "1" || hasVisionRaw === "true" || hasVisionRaw === "yes";
  const numCtxRaw = process.env.LLM_NUM_CTX?.trim();
  let numCtx: "auto" | number | undefined;
  if (numCtxRaw) {
    if (numCtxRaw.toLowerCase() === "auto") numCtx = "auto";
    else if (Number.isFinite(parseInt(numCtxRaw, 10))) {
      numCtx = parseInt(numCtxRaw, 10);
    }
  }
  return { provider, baseUrl: base, model, apiKey, hasVision, numCtx };
}

/** The embedding provider preset, or null when underspecified. */
export function envEmbeddingConfig(): ProviderConfig | null {
  const base = process.env.EMBEDDING_BASE_URL?.trim();
  const model = process.env.EMBEDDING_MODEL?.trim();
  if (!base || !model) return null;
  const provider =
    asProvider(process.env.EMBEDDING_PROVIDER?.trim().toLowerCase()) ??
    "openai";
  const apiKey = process.env.EMBEDDING_API_KEY?.trim() || undefined;
  return { provider, baseUrl: base, model, apiKey };
}

/**
 * The speech server preset. For anything OpenAI-compatible that takes
 * SPEECH_BASE_URL + SPEECH_MODEL; with SPEECH_SERVICE=elevenlabs the key
 * and the voices are enough.
 */
export function envSpeechConfig(): SpeechConfig | null {
  const env = (name: string) => process.env[name]?.trim() ?? "";
  const eleven = env("SPEECH_SERVICE").toLowerCase() === "elevenlabs";
  const baseUrl =
    env("SPEECH_BASE_URL") || (eleven ? SPEECH_DEFAULTS.elevenlabsUrl : "");
  const model =
    env("SPEECH_MODEL") || (eleven ? SPEECH_DEFAULTS.elevenlabsModel : "");
  const apiKey = env("SPEECH_API_KEY") || undefined;
  const [first, second] = env("SPEECH_VOICES")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  if (!baseUrl || !model) return null;
  // ElevenLabs voices are ids from your own account; there's no default.
  if (eleven && (!apiKey || !first)) return null;
  const [host, guest] = SPEECH_DEFAULTS.voices;
  return {
    service: eleven ? "elevenlabs" : "openai",
    baseUrl: baseUrl.replace(/\/+$/, ""),
    apiKey,
    model,
    voices: first ? [first, second ?? first] : [host, guest],
  };
}

export interface EnvLockState {
  llm: boolean;
  embedding: boolean;
}

/** Whether each provider is locked by the environment. */
export function envLockState(): EnvLockState {
  return {
    llm: envLlmConfig() !== null,
    embedding: envEmbeddingConfig() !== null,
  };
}

export interface SmtpConfig {
  host: string;
  port: number;
  user?: string;
  pass?: string;
  from: string;
  secure: boolean;
}

/** SMTP for password reset / verification emails. */
export function envSmtpConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim();
  const portStr = process.env.SMTP_PORT?.trim();
  const from =
    process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim() || "";
  if (!host) return null;
  const port = portStr ? parseInt(portStr, 10) : 587;
  if (!Number.isFinite(port)) return null;
  return {
    host,
    port,
    user: process.env.SMTP_USER?.trim() || undefined,
    pass: process.env.SMTP_PASS?.trim() || undefined,
    from: from || `LibreNotebook <no-reply@${host}>`,
    secure: port === 465,
  };
}
