// Unit tests for src/lib/infographic.ts pure helpers.

import { expect, test } from "bun:test";
import {
  deriveTitle,
  extractDoneVerdict,
  extractMermaid,
} from "../../src/lib/infographic.ts";

test("extractMermaid: pulls a fenced ```mermaid block", () => {
  const reply = "Here you go:\n\n```mermaid\nflowchart TD\n  A-->B\n```\n";
  expect(extractMermaid(reply)).toBe("flowchart TD\n  A-->B");
});

test("extractMermaid: falls back to a generic fenced block", () => {
  const reply = "```\nflowchart LR\n  X-->Y\n```";
  expect(extractMermaid(reply)).toBe("flowchart LR\n  X-->Y");
});

test("extractMermaid: strips fences when no language tag", () => {
  const reply = "flowchart TD\n  Q-->R";
  expect(extractMermaid(reply)).toBe("flowchart TD\n  Q-->R");
});

test("deriveTitle: uses mindmap root when present", () => {
  const code = "mindmap\n  Root of the diagram\n    Branch A\n";
  const got = deriveTitle(code, {
    language: "English",
    orientation: "Landscape",
    style: "Auto-select",
    detail: "Standard",
    description: "",
  });
  expect(got).toBe("Root of the diagram");
});

test("deriveTitle: falls back to user description (truncated)", () => {
  const longDesc =
    "Compare B-Tree vs LSM-Tree write paths in detail with " +
    "every nuance covered to a depth of 60+ characters easily.";
  const got = deriveTitle("flowchart TD", {
    language: "English",
    orientation: "Landscape",
    style: "Auto-select",
    detail: "Standard",
    description: longDesc,
  });
  // 60 chars + "…" ellipsis
  expect(got.endsWith("…")).toBe(true);
  expect(got.length <= 61).toBe(true);
});

test("deriveTitle: uses a node label when no description", () => {
  const code = `flowchart TD
    A["Storage Engines"] --> B[Trees]
  `;
  const got = deriveTitle(code, {
    language: "English",
    orientation: "Landscape",
    style: "Auto-select",
    detail: "Standard",
    description: "",
  });
  expect(got).toBe("Storage Engines");
});

test("deriveTitle: ultimate fallback is 'Infographic'", () => {
  // No node labels in this code, no description either.
  const got = deriveTitle("graph", {
    language: "English",
    orientation: "Landscape",
    style: "Auto-select",
    detail: "Standard",
    description: "",
  });
  expect(got).toBe("Infographic");
});

test("extractDoneVerdict: the last one counts", () => {
  expect(extractDoneVerdict("Better.\nDONE: no")).toBe(false);
  expect(extractDoneVerdict("End with DONE: no.\n...\nDONE: yes")).toBe(true);
  expect(extractDoneVerdict("Looks fine to me")).toBeNull();
});
