import { describe, expect, test } from "bun:test";
import type { BaseMessage } from "@langchain/core/messages";
import {
  countWords,
  type Line,
  type Writer,
  writeConversation,
} from "../../src/lib/conversation.ts";

/** A model that stops early, like most: `atOnce` words however many it was
 *  asked for. */
function writer(
  atOnce: number,
  broken: (call: number) => boolean = () => false,
) {
  const prompts: string[] = [];
  const steps: string[] = [];
  let calls = 0;
  let said = 0;
  const w: Writer = {
    async ask(messages: BaseMessage[], parse) {
      prompts.push(messages.map((m) => String(m.content)).join("\n"));
      if (broken(++calls)) throw new Error("no JSON");
      return parse("");
    },
    parsePlan: () => ({
      title: "The whole",
      parts: Array.from({ length: 20 }, (_, n) => ({
        title: `Subject ${n + 1}`,
        about: "",
      })),
    }),
    parseLines: () => ({
      title: "A part",
      lines: Array.from({ length: atOnce / 25 }, (_, n): Line => {
        const text = `Sentence ${++said} ${"word ".repeat(23)}`.trim();
        return { speaker: (n % 2) as 0 | 1, text };
      }),
    }),
    sources: async (about) => `sources about ${about}`,
    rules: "The rules.",
    step: async (s) => {
      steps.push(s);
    },
    problem: () => {},
    cancelled: new AbortController().signal,
  };
  return { w, prompts, steps };
}
const words = (lines: Line[]) =>
  lines.reduce((n, l) => n + countWords(l.text), 0);

describe("a conversation is as long as asked for", () => {
  // 155 words a minute.
  test.each([
    ["short", 5, 1],
    ["standard", 25, 5],
    ["long", 60, 12],
  ] as const)("%s is %d minutes", async (length, minutes, parts) => {
    const { w, steps } = writer(250);
    const { lines } = await writeConversation(w, length);
    const got = words(lines) / 155;
    expect(got).toBeGreaterThan(minutes * 0.9);
    expect(got).toBeLessThan(minutes * 1.5);
    expect(steps.at(-1)).toBe(
      parts > 1 ? `Writing part ${parts} of ${parts}` : "Writing",
    );
  });

  test("each part knows its place and what came before", async () => {
    const { w, prompts } = writer(800);
    const { title } = await writeConversation(w, "standard");
    expect(title).toBe("The whole");
    expect(prompts).toHaveLength(1 + 5 + 1); // plan, parts, ending
    expect(prompts[1]).toContain("part 1 of 5");
    expect(prompts[1]).not.toContain("The last part ended");
    expect(prompts[2]).toContain("sources about Subject 2");
    expect(prompts[2]).toContain("The last part ended like this");
    expect(prompts.every((p) => p.includes("The rules."))).toBeTrue();
  });

  test("one bad part doesn't cost the rest; many do", async () => {
    const once = writer(800, (call) => call === 4);
    const { lines } = await writeConversation(once.w, "standard");
    expect(words(lines) / 155).toBeGreaterThan(20);
    const often = writer(800, (call) => call > 3);
    await expect(writeConversation(often.w, "standard")).rejects.toThrow();
  });

  test("it stops when there's nothing new to say", async () => {
    const { w, prompts } = writer(300);
    const same = w.parseLines("");
    w.parseLines = () => same;
    const { lines } = await writeConversation(w, "short");
    expect(lines).toHaveLength(same.lines.length);
    expect(prompts).toHaveLength(3); // the part, more, the ending
  });
});

test("words are counted without spaces too", () => {
  expect(countWords("Cats sleep, mostly.")).toBe(3);
  expect(countWords("猫は一日中寝ています。")).toBeGreaterThan(3);
});
