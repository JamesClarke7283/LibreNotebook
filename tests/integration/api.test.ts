// The notebook API without accounts, against mock models.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type {
  ChatEvent,
  Notebook,
  NotebookBundle,
  NotebookSource,
  SourceListItem,
  StudioItem,
} from "../../src/lib/types.ts";
import {
  json,
  MOCK_ANSWER,
  type MockModels,
  startMockModels,
  startServer,
  type TestServer,
  waitFor,
} from "../harness.ts";

let server: TestServer;
let models: MockModels;

beforeAll(async () => {
  models = await startMockModels();
  server = await startServer();
});
afterAll(async () => {
  await server?.stop();
  await models?.stop();
});

const api = (path: string, init?: RequestInit) =>
  fetch(server.url + path, init);
const get = async <T>(path: string) => (await (await api(path)).json()) as T;

async function newNotebook(title = "Cats"): Promise<string> {
  const res = await api("/api/notebooks", json("POST", { title }));
  return ((await res.json()) as Notebook).id;
}

async function ready(nb: string, sid: string): Promise<SourceListItem> {
  return await waitFor(async () => {
    const list = await get<SourceListItem[]>(`/api/notebooks/${nb}/sources`);
    const s = list.find((x) => x.id === sid);
    return s && s.status !== "pending" ? s : null;
  }, "the source to be indexed");
}

async function addText(nb: string, content: string): Promise<string> {
  const res = await api(
    `/api/notebooks/${nb}/sources`,
    json("POST", { kind: "text", name: "Cat facts", content }),
  );
  expect(res.status).toBe(202);
  return ((await res.json()) as SourceListItem).id;
}

async function ask(nb: string, body: object): Promise<ChatEvent[]> {
  const res = await api(`/api/notebooks/${nb}/chat`, json("POST", body));
  expect(res.status).toBe(200);
  return (await res.text())
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as ChatEvent);
}

describe("before a model is set up", () => {
  test("adding a source and asking are refused with 412", async () => {
    const nb = await newNotebook();
    const add = await api(
      `/api/notebooks/${nb}/sources`,
      json("POST", { kind: "text", content: "x" }),
    );
    expect(add.status).toBe(412);
    const chat = await api(
      `/api/notebooks/${nb}/chat`,
      json("POST", { message: "hi" }),
    );
    expect(chat.status).toBe(412);
  });
});

describe("settings", () => {
  test("test-connection lists models, and explains a dead server", async () => {
    const ok = await api(
      "/api/test-connection",
      json("POST", { provider: "openai", baseUrl: `${models.url}/` }),
    );
    expect(await ok.json()).toEqual({
      ok: true,
      models: ["mock-chat", "mock-embed", "mock-tts"],
    });
    const dead = await api(
      "/api/test-connection",
      json("POST", { provider: "ollama", baseUrl: "http://127.0.0.1:1" }),
    );
    expect(dead.status).toBe(200);
    expect(await dead.json()).toEqual({
      ok: false,
      error:
        "Nothing is answering at http://127.0.0.1:1. Is the server running?",
    });
  });

  test("a saved API key is never sent back, and a blank one keeps it", async () => {
    const save = await api("/api/settings", json("POST", models.settings));
    expect(save.status).toBe(200);
    const raw = await (await api("/api/settings")).text();
    expect(raw).not.toContain("sk-mock");
    expect(JSON.parse(raw).llm.hasApiKey).toBe(true);
    expect(JSON.parse(raw).embedding.hasApiKey).toBe(false);

    const { apiKey: _, ...llm } = models.settings.llm as { apiKey: string };
    await api("/api/settings", json("POST", { ...models.settings, llm }));
    const again = await get<{ llm: { hasApiKey: boolean } }>("/api/settings");
    expect(again.llm.hasApiKey).toBe(true);
  });

  test("the saved key only goes to the server it was saved for", async () => {
    const other = await startMockModels();
    await api(
      "/api/test-connection",
      json("POST", { kind: "llm", provider: "openai", baseUrl: other.url }),
    );
    expect(other.keys).toEqual([null]);
    models.keys.length = 0;
    await api(
      "/api/test-connection",
      json("POST", { kind: "llm", provider: "openai", baseUrl: models.url }),
    );
    expect(models.keys).toEqual(["Bearer sk-mock"]);
    await other.stop();
  });

  test("an incomplete provider is refused", async () => {
    const res = await api(
      "/api/settings",
      json("POST", { ...models.settings, llm: { provider: "openai" } }),
    );
    expect(res.status).toBe(400);
  });
});

describe("notebooks", () => {
  test("create, list, rename, delete", async () => {
    const id = await newNotebook("First");
    const list = await get<Notebook[]>("/api/notebooks");
    expect(list.some((n) => n.id === id)).toBe(true);

    const renamed = await api(
      `/api/notebooks/${id}`,
      json("PATCH", { title: "  Second " }),
    );
    expect(((await renamed.json()) as Notebook).title).toBe("Second");
    const blank = await api(
      `/api/notebooks/${id}`,
      json("PATCH", { title: "  " }),
    );
    expect(blank.status).toBe(400);

    const del = await api(`/api/notebooks/${id}`, json("DELETE"));
    expect(del.status).toBe(204);
    expect((await api(`/api/notebooks/${id}`)).status).toBe(404);
  });

  test("the note is saved with the notebook", async () => {
    const id = await newNotebook();
    const put = await api(
      `/api/notebooks/${id}/note`,
      json("PUT", { text: "Ask about naps" }),
    );
    expect(put.status).toBe(204);
    const bundle = await get<NotebookBundle>(`/api/notebooks/${id}/bundle`);
    expect(bundle.note).toBe("Ask about naps");
  });

  test("ids that aren't ids never reach the disk", async () => {
    for (const id of ["..%2F..%2Fsettings", "%2e%2e", "a%00b", "a.b"]) {
      expect((await api(`/api/notebooks/${id}`)).status).toBe(404);
    }
  });
});

describe("sources and chat", () => {
  test("text goes in, a cited answer comes out", async () => {
    const nb = await newNotebook();
    const sid = await addText(
      nb,
      "Cats sleep for most of the day. Dogs bark at the moon.",
    );
    expect((await ready(nb, sid)).status).toBe("ready");

    const events = await ask(nb, { message: "Do cats sleep?" });
    expect(events[0].type).toBe("start");
    expect(events[1].type).toBe("citations");
    const text = events.map((e) => (e.type === "token" ? e.text : "")).join("");
    expect(text).toBe(MOCK_ANSWER);
    const done = events.at(-1);
    if (done?.type !== "done") throw new Error("no done event");
    const cited = done.message.citations?.[0];
    expect(cited?.sourceId).toBe(sid);
    // The quoted sentence is what gets highlighted.
    const [range] = cited?.ranges ?? [];
    expect(cited?.content.slice(range.start, range.end)).toContain(
      "Cats sleep for most of the day",
    );

    const { messages } = await get<NotebookBundle>(
      `/api/notebooks/${nb}/bundle`,
    );
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(messages[1]).toEqual(done.message);
  });

  test("a retry adds an alternative to the same question", async () => {
    const nb = await newNotebook();
    const [first] = await ask(nb, { message: "Do cats sleep?" });
    if (first.type !== "start") throw new Error("no start event");
    models.chats.length = 0;
    await ask(nb, { replyToId: first.userMessage.id });
    // Its own earlier answer isn't part of the prompt.
    expect(models.chats[0].messages.map((m) => m.role)).toEqual([
      "system",
      "user",
    ]);
    const { messages } = await get<NotebookBundle>(
      `/api/notebooks/${nb}/bundle`,
    );
    expect(messages.map((m) => m.replyToId ?? null)).toEqual([
      null,
      first.userMessage.id,
      first.userMessage.id,
    ]);
    const missing = await api(
      `/api/notebooks/${nb}/chat`,
      json("POST", { replyToId: "nope" }),
    );
    expect(missing.status).toBe(404);
  });

  test("sources added together are all searchable", async () => {
    const nb = await newNotebook();
    const ids = await Promise.all(
      ["alpha", "beta", "gamma", "delta"].map((w) =>
        addText(nb, `${w} is a word about cats that sleep.`),
      ),
    );
    for (const id of ids) await ready(nb, id);
    const store = await Bun.file(
      join(server.dataDir, "vectors", `${nb}.json`),
    ).json();
    expect(store).toHaveLength(4);
    const { sourceCount } = await get<Notebook>(`/api/notebooks/${nb}`);
    expect(sourceCount).toBe(4);
  });

  test("deleting a source removes its text from the index", async () => {
    const nb = await newNotebook();
    const sid = await addText(nb, "Cats sleep.");
    await ready(nb, sid);
    const del = await api(
      `/api/notebooks/${nb}/sources/${sid}`,
      json("DELETE"),
    );
    expect(del.status).toBe(204);
    const store = await Bun.file(
      join(server.dataDir, "vectors", `${nb}.json`),
    ).json();
    expect(store).toHaveLength(0);
  });

  test("a PDF is read, text and images", async () => {
    const nb = await newNotebook();
    const form = new FormData();
    form.set("file", new File([await makePdf()], "cats.pdf"));
    const res = await api(`/api/notebooks/${nb}/sources`, {
      method: "POST",
      body: form,
    });
    expect(res.status).toBe(202);
    const item = await ready(nb, ((await res.json()) as SourceListItem).id);
    expect(item).toMatchObject({
      status: "ready",
      pageCount: 1,
      imageCount: 1,
    });
    const full = await get<NotebookSource>(
      `/api/notebooks/${nb}/sources/${item.id}`,
    );
    expect(full.content).toContain("Cats sleep in the sun");
    const image = await api(
      `/api/notebooks/${nb}/sources/${item.id}/images/${full.images?.[0].filename}`,
    );
    expect(image.headers.get("content-type")).toBe("image/png");
  });

  test("a webpage that can't be fetched fails with a reason, and can be retried", async () => {
    const site = Bun.serve({
      port: 0,
      fetch: () =>
        new Response(
          up
            ? `<title>Naps</title><article><p>${"Cats nap in warm places. ".repeat(20)}</p></article>`
            : "no",
          { status: up ? 200 : 500, headers: { "Content-Type": "text/html" } },
        ),
    });
    let up = false;
    const nb = await newNotebook();
    const res = await api(
      `/api/notebooks/${nb}/sources`,
      json("POST", { kind: "url", url: `http://127.0.0.1:${site.port}/` }),
    );
    const { id } = (await res.json()) as SourceListItem;
    const failed = await ready(nb, id);
    expect(failed.status).toBe("failed");
    expect(failed.error).toContain("500");
    expect(failed.canRetry).toBe(true);

    up = true;
    await api(`/api/notebooks/${nb}/sources/${id}/retry`, json("POST"));
    const again = await ready(nb, id);
    expect(again).toMatchObject({ status: "ready", name: "Naps" });
    await site.stop(true);
  });

  test("opening a notebook with sources writes an overview", async () => {
    const nb = await newNotebook();
    await ready(nb, await addText(nb, "Cats sleep for most of the day."));
    const first = await get<NotebookBundle>(`/api/notebooks/${nb}/bundle`);
    expect(first.notebook.summaryStatus).toBe("generating");
    const done = await waitFor(async () => {
      const n = await get<Notebook>(`/api/notebooks/${nb}`);
      return n.summary ? n : null;
    }, "the overview");
    expect(done.summary).toContain("**how cats rest**");
    expect(done.suggestedQuestions).toHaveLength(3);
  });

  test("changing the embedding model indexes everything again", async () => {
    const res = await api("/api/embeddings/reindex", json("POST"));
    expect(res.status).toBe(202);
    const { reindexing } = (await res.json()) as { reindexing: number };
    expect(reindexing).toBeGreaterThan(3);
    await waitFor(async () => {
      const p = await get<{ active: boolean }>("/api/embeddings/reindex");
      return !p.active;
    }, "the reindex");
  });
});

describe("infographics", () => {
  test("draw, refine with a picture, finish", async () => {
    const nb = await newNotebook();
    const start = await api(
      `/api/notebooks/${nb}/studio/infographic/start`,
      json("POST", {
        language: "English",
        orientation: "Landscape",
        style: "Auto-select",
        detail: "Concise",
        description: "",
      }),
    );
    expect(start.status).toBe(202);
    const { jobId, studioItemId } = (await start.json()) as Record<
      string,
      string
    >;
    const itemPath = `/api/notebooks/${nb}/studio/${studioItemId}`;
    const settled = (n: number) =>
      waitFor(async () => {
        const item = await get<StudioItem>(itemPath);
        return item.iteration === n && !item.inFlight ? item : null;
      }, `version ${n}`);
    expect((await settled(1)).mermaid).toContain("Sleep");

    models.chats.length = 0;
    const form = new FormData();
    form.set("jobId", jobId);
    form.set("image", new File([new Uint8Array([1, 2, 3])], "x.png"));
    const refine = await api(`/api/notebooks/${nb}/studio/infographic/refine`, {
      method: "POST",
      body: form,
    });
    expect(refine.status).toBe(202);
    const item = await settled(2);
    expect(item).toMatchObject({ status: "ready", title: "Cats" });
    expect(JSON.stringify(models.chats[0])).toContain(
      "data:image/png;base64,AQID",
    );

    // The model said it was done, so there's no job left to finish.
    const fin = await api(
      `/api/notebooks/${nb}/studio/infographic/finalise`,
      json("POST", { jobId }),
    );
    expect(await fin.json()).toEqual({ ok: true, alreadyFinalised: true });
    expect(
      await readdir(join(server.dataDir, "notebooks", nb, "jobs")),
    ).toEqual([]);
  });
});

describe("requests from other websites", () => {
  const create = (headers: Record<string, string>) =>
    api("/api/notebooks", { method: "POST", headers });

  test("can't change anything", async () => {
    expect((await create({ Origin: "https://evil.example" })).status).toBe(403);
    expect((await create({ "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect((await create({ Origin: server.url })).status).toBe(201);
  });

  test("can't read anything by pointing a domain at 127.0.0.1", async () => {
    const res = await api("/api/notebooks", {
      headers: { Host: "evil.example" },
    });
    expect(res.status).toBe(403);
    expect(await res.text()).toContain("PUBLIC_URL");
  });
});

/** One page: a line of text and a 2×2 image, uncompressed. */
async function makePdf(): Promise<Uint8Array<ArrayBuffer>> {
  const pixels = "ff0000 00ff00 0000ff ffffff>";
  const content =
    "BT /F1 24 Tf 20 100 Td (Cats sleep in the sun) Tj ET q 50 0 0 50 20 20 cm /Im1 Do Q";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Contents 4 0 R " +
      "/Resources << /Font << /F1 5 0 R >> /XObject << /Im1 6 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB " +
      `/BitsPerComponent 8 /Filter /ASCIIHexDecode /Length ${pixels.length} >>\n` +
      `stream\n${pixels}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) {
    pdf += `${String(at).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}
