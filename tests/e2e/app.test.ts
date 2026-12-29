// One person on their own computer: setting up, reading, asking, making.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser } from "puppeteer-core";
import {
  client,
  json,
  type MockModels,
  startMockModels,
  startServer,
  type TestServer,
  waitFor,
} from "../harness.ts";
import { launch, type Visitor, visit } from "./browser.ts";

let browser: Browser;
let models: MockModels;
beforeAll(async () => {
  [browser, models] = await Promise.all([launch(), startMockModels()]);
});
afterAll(async () => {
  await browser?.close();
  await models?.stop();
});

const TEXT =
  "Dogs bark at night. Cats sleep for most of the day. Birds sing early.";

describe("from an empty install to an answer", () => {
  let server: TestServer;
  let v: Visitor;
  beforeAll(async () => {
    server = await startServer();
    v = await visit(browser, server.url);
  });
  afterAll(async () => {
    await v?.close();
    await server?.stop();
  });

  test("the first start asks for models", async () => {
    await v.goto("/");
    await v.at("/onboarding");
    await v.tick("OpenAI or compatible");
    await v.fill("Address", models.speech.baseUrl);
    await v.fill("API key", "sk-mock");
    await v.press("Test connection");
    await v.see("Connected. It has 3 models");
    await v.page.select("select", "mock-chat");
    // The second "Model" is the one that searches, on the same server.
    const search = (
      await v.page.$$("xpath/.//label[normalize-space(.)='Model']")
    )[1];
    await search.click();
    await v.page.keyboard.down("Control");
    await v.page.keyboard.press("a");
    await v.page.keyboard.up("Control");
    await v.page.keyboard.type("mock-embed");
    await v.press("Save and start");
    await v.at("/notebooks");
  });

  test("a notebook, a source, a question, an answer that shows its source", async () => {
    await v.press("New notebook");
    await waitFor(() => /^\/notebooks\/.+/.test(v.path()), "the new notebook");
    await v.see("Start with something to read");
    await v.press("Paste text");
    await v.fill("Name", "Animal notes");
    await v.fill("Text", TEXT);
    await v.page.click("dialog[open] button[type=submit]");
    await v.see("how cats rest");
    await v.press("How long do cats sleep?");
    await v.see("Answer again");
    expect(await v.sees("Cats sleep a lot.")).toBe(true);
    // The number opens the source, with the quoted sentence marked.
    await v.press("Passage 1, from Animal notes");
    await v.page.waitForFunction(() =>
      [...document.querySelectorAll(".marked")].some(
        (m) => m.textContent === "Cats sleep for most of the day.",
      ),
    );
    await v.page.keyboard.press("Escape");
  });

  test("another answer to the same question", async () => {
    await v.press("Answer again");
    await v.see("Answer 2 of 2");
    await v.press("Previous answer");
    await v.see("Answer 1 of 2");
  });

  test("it's all there after a reload", async () => {
    await v.page.reload({ waitUntil: "networkidle0" });
    await v.see("Animal notes");
    await v.see("Answer 2 of 2");
  });

  test("dark or light, and it's remembered", async () => {
    const paper = () =>
      v.page.evaluate(
        () => getComputedStyle(document.documentElement).backgroundColor,
      );
    await v.goto("/settings#appearance");
    const light = await paper();
    await v.tick("Dark");
    await waitFor(async () => (await paper()) !== light, "a dark page");
    const dark = await paper();
    await v.page.reload({ waitUntil: "networkidle0" });
    expect(await paper()).toBe(dark);
    await v.tick("Light");
    await waitFor(async () => (await paper()) === light, "a light page");
  });

  test("saving the models says so", async () => {
    await v.goto("/settings#models");
    await v.press("Save models");
    await v.see("Saved\n");
  });

  test("nothing went wrong along the way", () => {
    expect(v.problems).toEqual([]);
  });
});

describe("the Studio", () => {
  let server: TestServer;
  let v: Visitor;
  let notebook: string;
  let api: ReturnType<typeof client>;
  beforeAll(async () => {
    server = await startServer();
    api = client(server.url);
    await api("/api/settings", json("POST", models.settings));
    const { id } = await (
      await api("/api/notebooks", json("POST", { title: "Cats" }))
    ).json();
    notebook = `/notebooks/${id}`;
    await api(
      `/api/notebooks/${id}/sources`,
      json("POST", { kind: "text", name: "Animal notes", content: TEXT }),
    );
    v = await visit(browser, server.url);
    await v.goto(notebook);
    await v.see("how cats rest");
  });
  afterAll(async () => {
    await v?.close();
    await server?.stop();
  });

  const make = async (kind: string, title: string) => {
    await v.press(kind);
    await v.press("Make it");
    // What was made opens by itself.
    await v.page.waitForFunction(
      (t) => document.querySelector("dialog[open]")?.textContent?.includes(t),
      {},
      title,
    );
  };

  /** What each dropdown on the page offers, by its label. */
  const lists = () =>
    v.page.$$eval("select", (all) =>
      Object.fromEntries(
        all.map((s) => [
          s.labels?.[0]?.textContent?.trim(),
          [...s.options].map((o) => o.value).filter((o) => o !== "+other"),
        ]),
      ),
    );

  test("all nine kinds are on offer", async () => {
    for (const kind of [
      "Audio",
      "Video",
      "Slides",
      "Mind map",
      "Report",
      "Flashcards",
      "Quiz",
      "Infographic",
      "Table",
    ]) {
      expect(await v.sees(kind)).toBe(true);
    }
  });

  test("flashcards turn, and count what you knew", async () => {
    await make("Flashcards", "How long do cats sleep?");
    await v.press("Turn the card");
    await v.see("Most of the day.");
    await v.press("Knew it");
    await v.press("Turn the card");
    await v.press("Not yet");
    await v.press("Close");
  });

  test("a quiz keeps score", async () => {
    await make("Quiz", "How long do cats sleep?");
    await v.press("Most of the day");
    await v.see("The source says so.");
    await v.press("Next question");
    await v.press("At noon");
    await v.press("See my score");
    await v.see("1 of 2");
    await v.press("Close");
  });

  test("a report, slides, a table and a mind map", async () => {
    await make("Report", "How cats rest");
    await v.press("Close");
    await make("Slides", "Most of the day");
    await v.press("Next slide");
    await v.see("Busy at dusk");
    await v.press("Close");
    await make("Table", "Hunting, mostly");
    await v.press("Close");
    await make("Mind map", "Cats");
    await v.page.waitForSelector(
      "dialog[open] svg .mindmap-node, dialog[open] svg .node",
    );
    await v.press("Close");
  });

  test("an infographic is drawn, checked and finished", async () => {
    await v.press("Infographic");
    await v.press("Draw it");
    await v.see("Download PNG");
    await v.press("Close");
  });

  test("a speech server from Settings records the audio", async () => {
    await v.goto("/settings#speech");
    await v.press("Set up a speech server");
    // Kokoro is filled in as the example; its voices are known beforehand.
    await v.see("Bella, American, female");
    await v.fill("Address", models.speech.baseUrl);
    // Leaving the field is enough to look things up.
    await v.page.keyboard.press("Tab");
    await v.see("It has 2 voices");
    expect(await lists()).toEqual({
      Model: ["mock-tts"],
      "Host and narrator": ["af_bella", "am_michael"],
      Guest: ["af_bella", "am_michael"],
    });
    await v.press("Save speech settings");
    await v.see("Saved\n");

    await v.goto(notebook);
    await make("Audio", "Why is that?");
    await v.press("Play");
    await v.page.waitForSelector('xpath///button[@aria-label="Pause"]');
    // To the end: three short tones.
    await v.page.waitForSelector('xpath///button[@aria-label="Play"]');
    expect(new Set(models.speeches.map((s) => s.voice))).toEqual(
      new Set(["af_bella", "am_michael"]),
    );
    await v.press("Close");
  });

  test.skipIf(!Bun.which("ffmpeg"))("a video downloads as MP4", async () => {
    await make("Video", "Most of the day");
    await v.see("Recorded by your speech server");
    const made = v.page.waitForResponse((r) => r.url().endsWith("/video"));
    await v.press("Download MP4");
    expect((await made).status()).toBe(200);
    await v.press("Close");
  });

  test("each speech model comes with its own voices", async () => {
    models.catalog = {
      "maker/mock-tts-2": ["am_michael", "bf_emma"],
      "other/sings": ["Ada", "Bo", "Cy"],
    };
    // Nothing to press: a saved server is looked up when the page opens.
    await v.goto("/settings#speech");
    await v.page.reload();
    await v.see('calls mock-tts "maker/mock-tts-2"');
    expect(await lists()).toEqual({
      Model: ["maker/mock-tts-2", "other/sings"],
      "Host and narrator": ["am_michael", "bf_emma"],
      Guest: ["am_michael", "bf_emma"],
    });
    await v.page.select("select", "other/sings");
    await v.see("This model has 3 voices");
    expect((await lists()).Guest).toEqual(["Ada", "Bo", "Cy"]);
    // A voice it has but doesn't list.
    await v.page.select("xpath/(.//select)[last()]", "+other");
    await v.fill("Guest", "Ada+Bo");
    await v.press("Save speech settings");
    await v.see("Saved\n");
    const saved = await (await api("/api/speech")).json();
    expect(saved).toMatchObject({
      speech: { model: "other/sings", voices: ["Ada", "Ada+Bo"] },
    });
    models.catalog = null;
    await v.goto(notebook);
  });

  test("on a phone, one thing at a time", async () => {
    await v.page.setViewport({ width: 390, height: 844 });
    await v.press("Studio");
    await v.see("Flashcards");
    const sideways = await v.page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    );
    expect(sideways).toBe(false);
  });

  test("nothing went wrong along the way", () => {
    expect(v.problems).toEqual([]);
  });
});

test("models from the environment can't be changed, and hide their key", async () => {
  const server = await startServer({
    LLM_BASE_URL: "http://llm.internal/v1",
    LLM_MODEL: "house-model",
    LLM_API_KEY: "sk-very-secret",
    EMBEDDING_BASE_URL: "http://llm.internal/v1",
    EMBEDDING_MODEL: "house-embed",
  });
  const v = await visit(browser, server.url);
  try {
    // Nothing left to set up.
    await v.goto("/");
    await v.at("/notebooks");
    await v.goto("/settings#models");
    await v.see("Set in this server's .env file");
    const open = await v.page.$$eval(
      "form input, form select",
      (all) => all.filter((e) => !e.matches(":disabled")).length,
    );
    expect(open).toBe(0);
    expect(await v.page.content()).not.toContain("sk-very-secret");
  } finally {
    await v.close();
    await server.stop();
  }
});
