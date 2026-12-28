import { describe, expect, test } from "bun:test";
import {
  envEmbeddingConfig,
  envLlmConfig,
  envLockState,
  envSmtpConfig,
  envSpeechConfig,
} from "../../src/lib/env-config.ts";
import { cleanEnvironment } from "../env.ts";

cleanEnvironment();
const set = (env: Record<string, string>) => Object.assign(process.env, env);

describe("models", () => {
  test("nothing without an address and a model", () => {
    expect(envLlmConfig()).toBeNull();
    expect(envEmbeddingConfig()).toBeNull();
    set({ LLM_BASE_URL: "http://x", EMBEDDING_MODEL: "m" });
    expect(envLlmConfig()).toBeNull();
    expect(envEmbeddingConfig()).toBeNull();
  });

  test("a full OpenAI preset", () => {
    set({
      LLM_PROVIDER: "openai",
      LLM_BASE_URL: "https://api.openai.com/v1",
      LLM_API_KEY: "sk-test",
      LLM_MODEL: "some-model",
      LLM_HAS_VISION: "true",
    });
    expect(envLlmConfig()).toEqual({
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
      apiKey: "sk-test",
      model: "some-model",
      hasVision: true,
      numCtx: undefined,
    });
  });

  test.each([
    ["auto", "auto"],
    ["8192", 8192],
    ["not-a-number", undefined],
  ] as const)("LLM_NUM_CTX=%s", (value, expected) => {
    set({ LLM_BASE_URL: "http://x", LLM_MODEL: "m", LLM_NUM_CTX: value });
    expect(envLlmConfig()?.numCtx).toBe(expected);
  });

  test("each half locks on its own", () => {
    set({ LLM_BASE_URL: "https://x", LLM_MODEL: "m" });
    expect(envLockState()).toEqual({ llm: true, embedding: false });
  });
});

describe("speech", () => {
  test("anything OpenAI-compatible needs an address and a model", () => {
    expect(envSpeechConfig()).toBeNull();
    set({ SPEECH_BASE_URL: "http://tts:8880/v1/" });
    expect(envSpeechConfig()).toBeNull();
    set({ SPEECH_MODEL: "kokoro" });
    expect(envSpeechConfig()).toMatchObject({
      service: "openai",
      baseUrl: "http://tts:8880/v1",
      apiKey: undefined,
      model: "kokoro",
    });
  });

  test("one voice reads both parts", () => {
    set({ SPEECH_BASE_URL: "http://x", SPEECH_MODEL: "m" });
    set({ SPEECH_VOICES: "anna" });
    expect(envSpeechConfig()?.voices).toEqual(["anna", "anna"]);
    set({ SPEECH_VOICES: "anna, ben" });
    expect(envSpeechConfig()?.voices).toEqual(["anna", "ben"]);
  });

  test("ElevenLabs needs a key and a voice, nothing else", () => {
    set({ SPEECH_SERVICE: "elevenlabs", SPEECH_API_KEY: "k" });
    expect(envSpeechConfig()).toBeNull();
    set({ SPEECH_VOICES: "v1" });
    expect(envSpeechConfig()).toMatchObject({
      service: "elevenlabs",
      baseUrl: "https://api.elevenlabs.io",
      voices: ["v1", "v1"],
    });
  });
});

test("mail needs a host; the rest has defaults", () => {
  expect(envSmtpConfig()).toBeNull();
  set({ SMTP_HOST: "smtp.example.com" });
  expect(envSmtpConfig()).toMatchObject({
    host: "smtp.example.com",
    port: 587,
    secure: false,
    from: "LibreNotebook <no-reply@smtp.example.com>",
  });
  set({ SMTP_USER: "x@example.com", SMTP_PORT: "465" });
  expect(envSmtpConfig()).toMatchObject({
    secure: true,
    from: "x@example.com",
  });
});
