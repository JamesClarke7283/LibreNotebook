import { expect, test } from "bun:test";
import { isFullyConfigured } from "../../src/lib/settings-guard.ts";
import type { AppSettings } from "../../src/lib/types.ts";

const settings = (llm: string, embedding: string): AppSettings => ({
  llm: {
    provider: "openai",
    baseUrl: "http://x",
    model: llm,
    hasVision: false,
  },
  embedding: { provider: "openai", baseUrl: "http://x", model: embedding },
  configuredAt: "2026-01-01",
});

test("both models have to be there", () => {
  expect(isFullyConfigured(null)).toBe(false);
  expect(isFullyConfigured(settings("a", ""))).toBe(false);
  expect(isFullyConfigured(settings(" ", "b"))).toBe(false);
  expect(isFullyConfigured(settings("a", "b"))).toBe(true);
});
