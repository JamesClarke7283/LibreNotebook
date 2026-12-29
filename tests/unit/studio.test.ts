import { describe, expect, test } from "bun:test";
import {
  findJson,
  parseWritten,
  sample,
  shareOut,
  systemPrompt,
} from "../../src/lib/studio.ts";

test("a long source doesn't push out the short ones", () => {
  expect(shareOut([10, 10], 100)).toEqual([10, 10]);
  expect(shareOut([1000, 10, 1000], 110)).toEqual([50, 10, 50]);
  expect(shareOut([], 100)).toEqual([]);
});

describe("what a model wraps its JSON in", () => {
  test.each([
    ['{"a":1}'],
    ['```json\n{"a":1}\n```'],
    ['Sure! Here you go:\n{"a":1}\nAnything else?'],
    ['<think>maybe {"a":2}?</think>{"a":1}'],
    ['{"a":1,}'],
  ])("%j", (raw) => expect(findJson(raw)).toEqual({ a: 1 }));

  test("nothing usable", () => {
    expect(() => findJson("I can't do that.")).toThrow("no JSON");
    expect(() => findJson("{a: b}")).toThrow("isn't valid");
  });
});

test("reports: the title comes from the heading, a code block goes", () => {
  expect(
    parseWritten("report", "```markdown\n# **Cats**\n\nThey sleep.\n```"),
  ).toEqual({
    title: "Cats",
    content: { kind: "report", markdown: "# **Cats**\n\nThey sleep." },
  });
  expect(() => parseWritten("report", " ")).toThrow("empty");
});

test("quizzes: the right answer is among the options, once", () => {
  const { content } = parseWritten(
    "quiz",
    JSON.stringify({
      questions: [
        { question: "Q1?", answer: "yes", wrong: ["no", "yes", "no", "maybe"] },
        { question: "Unanswerable?", answer: "x", wrong: [] },
      ],
    }),
  );
  if (content?.kind !== "quiz") throw new Error("not a quiz");
  expect(content.questions).toHaveLength(1);
  const [q] = content.questions;
  expect(q.options.toSorted()).toEqual(["maybe", "no", "yes"]);
  expect(q.options[q.answer]).toBe("yes");
});

test("audio: whoever isn't the second speaker is the first", () => {
  const { content } = parseWritten(
    "audio",
    '{"lines":[{"speaker":1,"text":"Hi"},{"speaker":"2","text":"Hello"},{"text":"So"},{"speaker":2,"text":" "}]}',
  );
  expect(content).toEqual({
    kind: "audio",
    lines: [
      { speaker: 0, text: "Hi" },
      { speaker: 1, text: "Hello" },
      { speaker: 0, text: "So" },
    ],
  });
});

test("tables: every row is as wide as the header", () => {
  const { content } = parseWritten(
    "table",
    '{"columns":["A","B"],"rows":[["1"],["1",2,"3"],[],"x"]}',
  );
  expect(content).toMatchObject({
    rows: [
      ["1", ""],
      ["1", "2"],
    ],
  });
});

test("mind maps: labels can't break out of the diagram", () => {
  const { mermaid } = parseWritten(
    "mindmap",
    '{"title":"Root","children":[{"title":"a\\"]\\nclick x","children":[{"title":"b"}]}]}',
  );
  expect(mermaid).toBe(
    'mindmap\n  n0(("Root"))\n    n1["a\'] click x"]\n      n2["b"]',
  );
});

test.each(["slides", "video", "flashcards", "quiz", "table", "audio"] as const)(
  "%s without any content is refused, so the model is asked again",
  (kind) => expect(() => parseWritten(kind, "{}")).toThrow("no usable"),
);

test("the prompt carries the options", () => {
  const prompt = systemPrompt("flashcards", {
    language: "German",
    length: "long",
    description: "only the dates",
  });
  expect(prompt).toContain("Write 30 flashcards");
  expect(prompt).toContain("Write everything in German.");
  expect(prompt).toContain("Concentrate on this: only the dates");
});

test("a long source is sampled from beginning to end", () => {
  expect(sample("short", 100)).toBe("short");
  const text = Array.from({ length: 5000 }, (_, n) => `word${n}`).join(" ");
  const part = sample(text, 6000);
  expect(part.length).toBeLessThan(6100);
  expect(part).toStartWith("word0 ");
  expect(part).toEndWith("word4999");
  expect(part).toContain("word25");
});
