import { afterEach, describe, expect, spyOn, test } from "bun:test";
import type { Bootstrap } from "../../src/lib/types.ts";
import { getJson } from "../../src/web/lib/api.ts";
import { ownPath, redirectFor } from "../../src/web/lib/gate.ts";
import { sentences } from "../../src/web/lib/narrator.ts";
import {
  fit,
  slidesHtml,
  toCsv,
  toMarkdown,
  toTsv,
} from "../../src/web/studio/export.ts";
import { wrap } from "../../src/web/studio/frames.ts";

describe("who may be where", () => {
  const alone = { accounts: false, configured: true } as Bootstrap;
  const server = { ...alone, accounts: true, user: null } as Bootstrap;
  const member = { ...server, user: { id: "u" } } as Bootstrap;
  const cases: Array<[string, Bootstrap, string, string, string | null]> = [
    ["alone, home", alone, "/", "", "/notebooks"],
    ["alone, no sign-in", alone, "/signin", "", "/notebooks"],
    ["nothing set up", { ...alone, configured: false }, "/", "", "/onboarding"],
    ["first visit", { ...server, needsSetup: true }, "/", "", "/signup"],
    [
      "signed out",
      server,
      "/notebooks/1",
      "?a=b",
      "/signin?next=%2Fnotebooks%2F1%3Fa%3Db",
    ],
    ["an invite", server, "/signup", "?invite=x", null],
    [
      "signed in again",
      member,
      "/signin",
      "?next=/notebooks/1",
      "/notebooks/1",
    ],
    ["sent elsewhere", member, "/signin", "?next=//evil.example", "/notebooks"],
    ["allowed", member, "/notebooks/1", "", null],
  ];
  test.each(cases)("%s", (_, boot, path, search, expected) => {
    expect(redirectFor(boot, path, search)).toBe(expected);
  });

  test.each(["//evil.example", "/\\evil.example", "https://evil.example", "x"])(
    "ownPath refuses %s",
    (next) => expect(ownPath(next)).toBeNull(),
  );
});

describe("taking things elsewhere", () => {
  test("CSV: quotes, commas, and no formulas", () => {
    expect(
      toCsv([
        ['say "hi"', "a,b"],
        ["=SUM(A1)", "-5"],
        ["@x", "-cmd"],
      ]),
    ).toBe(`"say ""hi""","a,b"\r\n'=SUM(A1),-5\r\n'@x,'-cmd\r\n`);
  });
  test("pasting into a spreadsheet: a line is a row", () => {
    expect(toTsv([["a\nb", "c\td"]])).toBe("a b\tc d");
  });
  test("tables as Markdown", () => {
    expect(
      toMarkdown("T", { kind: "table", columns: ["A"], rows: [["x|y"]] }),
    ).toBe("# T\n\n| A |\n| --- |\n| x\\|y |\n");
  });
  test("slides can't bring their own HTML", () => {
    const page = slidesHtml(
      "<b>",
      [{ title: "<script>", points: ["<img>"], narration: "" }],
      "#123456",
    );
    expect(page).not.toMatch(/<script|<img|<b>/);
    expect(page).toContain("&#60;script&#62;");
  });
  test("full slides get smaller text, within reason", () => {
    const slide = (n: number) => ({
      title: "",
      points: new Array(n).fill("x".repeat(100)),
      narration: "",
    });
    expect(fit(slide(1))).toBe(1);
    expect(fit(slide(5))).toBeLessThan(1);
    expect(fit(slide(50))).toBe(0.55);
  });
});

test("reading aloud happens in whole sentences", () => {
  expect(sentences("One. Two! Three?", 10)).toEqual(["One. Two!", "Three?"]);
  expect(sentences("No full stop")).toEqual(["No full stop"]);
  expect(sentences("一。二。", 2)).toEqual(["一。", "二。"]);
  expect(sentences("...")).toBeArray();
});

describe("what a failed request says", () => {
  const answer = (text: string, status: number) =>
    spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(text, { status }),
    );
  let mocked: ReturnType<typeof answer>;
  afterEach(() => mocked.mockRestore());

  test.each([
    ["Not found", 404],
    ["Method not allowed", 405],
  ])("a server older than the page: %s", async (text, status) => {
    mocked = answer(text, status);
    await expect(getJson("/api/new")).rejects.toThrow("Restart it");
  });

  test("something that's gone keeps its own message", async () => {
    mocked = answer("Notebook not found", 404);
    await expect(getJson("/api/notebooks/1")).rejects.toThrow(
      "Notebook not found",
    );
  });
});

test("text on a slide breaks between words, or inside one that's too long", () => {
  const lines = (s: string) => wrap(s, 10, (t) => t.length);
  expect(lines("cats sleep all day")).toEqual(["cats sleep", "all day"]);
  expect(lines("a hippopotamuses b")).toEqual(["a", "hippopotam", "uses b"]);
  expect(lines("猫は一日中寝ています本当に")).toHaveLength(2);
});
