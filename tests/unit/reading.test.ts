// Conversations, citations and marked passages.

import { describe, expect, test } from "bun:test";
import { extractCitationRanges } from "../../src/lib/rag.ts";
import type { ChatMessage } from "../../src/lib/types.ts";
import { groupMessages } from "../../src/web/lib/groups.ts";
import { locate, mark, markIn } from "../../src/web/lib/highlight.ts";

const message = (
  id: string,
  role: ChatMessage["role"],
  replyToId?: string,
): ChatMessage => ({
  id,
  role,
  replyToId,
  notebookId: "n",
  content: id,
  createdAt: "",
});

describe("groupMessages", () => {
  const ids = (messages: ChatMessage[]) =>
    groupMessages(messages).map((e) => [
      e.question?.id ?? null,
      ...e.answers.map((a) => a.id),
    ]);

  test("a second answer joins its question, wherever it is", () => {
    expect(
      ids([
        message("q1", "user"),
        message("a1", "assistant", "q1"),
        message("q2", "user"),
        message("a2", "assistant", "q2"),
        message("a1b", "assistant", "q1"),
      ]),
    ).toEqual([
      ["q1", "a1", "a1b"],
      ["q2", "a2"],
    ]);
  });
  test("old conversations go by position", () => {
    expect(ids([message("q1", "user"), message("a1", "assistant")])).toEqual([
      ["q1", "a1"],
    ]);
  });
  test("an answer without a question is still shown", () => {
    expect(ids([message("a", "assistant")])).toEqual([[null, "a"]]);
  });
});

describe("finding a passage", () => {
  test("exactly, or with other line breaks", () => {
    expect(locate("one two three", "two")).toEqual({ start: 4, end: 7 });
    expect(locate("one two\n  three", "two three")).toEqual({
      start: 4,
      end: 15,
    });
    expect(locate("a (b) c", "(b)  c")).toEqual({ start: 2, end: 7 });
    expect(locate("one", "four")).toBeNull();
    expect(locate("one", " ")).toBeNull();
  });

  test("marks the quoted sentences strongly, the rest softly", () => {
    const text = "First. Second. Third.";
    expect(mark(text, [{ start: 6, end: 14 }])).toEqual([
      { text: "First. ", mark: "soft" },
      { text: "Second.", mark: "strong" },
      { text: " Third.", mark: "soft" },
    ]);
    expect(mark(text, [])).toEqual([{ text, mark: "strong" }]);
  });

  test("no text is lost or doubled, even with nonsense offsets", () => {
    const full = "Before. A passage here. After.";
    const parts = markIn(full, "A passage here.", [
      { start: 4, end: 9 },
      { start: 2, end: 6 },
      { start: 10, end: 999 },
    ]);
    expect(parts?.map((p) => p.text).join("")).toBe(full);
    expect(markIn(full, "Not in there", [])).toBeNull();
  });
});

test("extractCitationRanges finds the sentences an answer quotes", () => {
  const chunk =
    "Dogs bark at night. Cats sleep for most of the day. Birds sing early.";
  const ranges = extractCitationRanges(
    chunk,
    'It says "cats sleep for most of the day".',
  );
  expect(ranges.map((r) => chunk.slice(r.start, r.end).trim())).toEqual([
    "Cats sleep for most of the day.",
  ]);
  expect(extractCitationRanges(chunk, "Something else entirely.")).toEqual([]);
});
