import { expect, test } from "bun:test";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { withUser } from "../../src/lib/request-context.ts";
import { saveStoredConfig } from "../../src/lib/server-config.ts";
import * as s from "../../src/lib/storage.ts";
import type { AppSettings } from "../../src/lib/types.ts";
import { cleanEnvironment } from "../env.ts";

const { dir } = cleanEnvironment();

const settings = (model: string): AppSettings => ({
  llm: {
    provider: "openai",
    baseUrl: "http://x",
    model,
    apiKey: "secret",
    hasVision: false,
  },
  embedding: { provider: "openai", baseUrl: "http://x", model: "e" },
  configuredAt: "2026-01-01",
});

test("notebooks: create, list, rename, delete", async () => {
  expect(await s.listNotebooks()).toEqual([]);
  const nb = await s.createNotebook("Test");
  expect(nb).toMatchObject({ title: "Test", sourceCount: 0 });
  expect(await s.listNotebooks()).toHaveLength(1);
  expect((await s.updateNotebook(nb.id, { title: "New" }))?.title).toBe("New");
  await s.deleteNotebook(nb.id);
  expect(await s.listNotebooks()).toEqual([]);
});

test("neighbouring notebooks get different covers", async () => {
  const covers = new Set<number | undefined>();
  for (let i = 0; i < 6; i++) covers.add((await s.createNotebook()).cover);
  expect(covers.size).toBe(6);
});

test("the notebook counts its sources, also when they come at once", async () => {
  const nb = await s.createNotebook();
  const add = (name: string) =>
    s.addSource({
      notebookId: nb.id,
      name,
      kind: "text",
      content: "Hello world.",
      status: "pending",
    });
  const [first] = await Promise.all(["a", "b", "c", "d"].map(add));
  expect((await s.getNotebook(nb.id))?.sourceCount).toBe(4);
  await s.deleteSource(nb.id, first.id);
  expect((await s.getNotebook(nb.id))?.sourceCount).toBe(3);
  expect(await s.listSources(nb.id)).toHaveLength(3);
});

test("messages stay in order", async () => {
  const nb = await s.createNotebook();
  await s.addMessage({ notebookId: nb.id, role: "user", content: "Hi" });
  await s.addMessage({ notebookId: nb.id, role: "assistant", content: "Yes?" });
  const list = await s.listMessages(nb.id);
  expect(list.map((m) => m.role)).toEqual(["user", "assistant"]);
});

test("studio items: add, update, delete", async () => {
  const nb = await s.createNotebook();
  const item = await s.addStudioItem({
    notebookId: nb.id,
    kind: "report",
    title: "Report",
    status: "generating",
    basedOnSources: 5,
  });
  await s.updateStudioItem(nb.id, item.id, { status: "ready", title: "Done" });
  expect(await s.listStudioItems(nb.id)).toMatchObject([
    { id: item.id, status: "ready", title: "Done" },
  ]);
  await s.deleteStudioItem(nb.id, item.id);
  expect(await s.listStudioItems(nb.id)).toEqual([]);
});

test("the environment's model replaces the saved one", async () => {
  expect(await s.getSettings()).toBeNull();
  await s.saveSettings(settings("saved"));
  process.env.LLM_BASE_URL = "https://env.example.com/v1";
  process.env.LLM_MODEL = "env-model";
  expect(await s.getSettings()).toMatchObject({
    llm: { baseUrl: "https://env.example.com/v1", model: "env-model" },
    embedding: { model: "e" },
  });
});

test("members use the shared models until they save their own", async () => {
  saveStoredConfig({ serverMode: true, ownerId: "admin" });
  await s.saveSharedSettings(settings("shared"));
  const mine = () => withUser("m", () => s.getSettings());
  expect((await mine())?.llm.model).toBe("shared");
  await withUser("m", () => s.saveSettings(settings("own")));
  expect((await mine())?.llm.model).toBe("own");
  expect((await withUser("n", () => s.getSettings()))?.llm.model).toBe(
    "shared",
  );
});

test.if(process.platform !== "win32")(
  "files with API keys are for the owner only",
  async () => {
    await s.saveSettings(settings("m"));
    const { mode } = await stat(join(dir(), "settings.json"));
    expect(mode & 0o777).toBe(0o600);
  },
);
