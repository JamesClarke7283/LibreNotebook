// POST a chat message. Streams NDJSON (see ChatEvent) and saves the answer.
//
//   { message }     ask something new
//   { replyToId }   answer an earlier question again. Answers that share a
//                   replyToId are alternatives; the UI pages through them.

import { errorMessage, getLogger } from "../../lib/logger.ts";
import { answerQuestion } from "../../lib/rag.ts";
import { isFullyConfigured } from "../../lib/settings-guard.ts";
import { addMessage, getSettings, listMessages } from "../../lib/storage.ts";
import type { ChatEvent, Citation } from "../../lib/types.ts";
import { type Ctx, HttpError, readJson, str } from "../http.ts";
import { requireNotebook } from "./notebooks.ts";

const log = getLogger("chat");

export async function post({ req, params }: Ctx): Promise<Response> {
  const notebookId = params.id;
  await requireNotebook(notebookId);
  const settings = await getSettings();
  if (!settings || !isFullyConfigured(settings)) {
    throw new HttpError(412, "Set up a model first");
  }
  const body = await readJson(req);
  let history = await listMessages(notebookId);
  let question = null;

  if (typeof body.replyToId === "string") {
    const at = history.findIndex(
      (m) => m.id === body.replyToId && m.role === "user",
    );
    if (at < 0) throw new HttpError(404, "That question no longer exists");
    question = history[at];
    // The model shouldn't see its earlier attempts at this question.
    history = history.slice(0, at);
  } else {
    const content = str(body.message);
    if (!content) throw new HttpError(400, "Empty message");
    question = await addMessage({ notebookId, role: "user", content });
  }

  const userMessage = question;
  const encoder = new TextEncoder();
  let open = true;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatEvent) => {
        if (open)
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      let text = "";
      let citations: Citation[] = [];
      const save = () =>
        addMessage({
          notebookId,
          role: "assistant",
          content: text,
          citations: citations.length > 0 ? citations : undefined,
          replyToId: userMessage.id,
        });
      send({ type: "start", userMessage });
      try {
        for await (const event of answerQuestion(
          settings,
          notebookId,
          history,
          userMessage.content,
        )) {
          send(event);
          if (event.type === "token") text += event.text;
          else if (event.type === "citations") citations = event.citations;
          else {
            citations = citations.map((c, i) => ({
              ...c,
              ranges: event.ranges[i]?.ranges ?? [],
            }));
          }
        }
        if (!text.trim()) throw new Error("The model sent an empty answer.");
        send({ type: "done", message: await save() });
      } catch (err) {
        log.warn("answer failed", { notebookId, error: errorMessage(err) });
        // Half an answer is still worth keeping.
        if (text.trim()) await save().catch(() => {});
        send({ type: "error", error: errorMessage(err) });
      } finally {
        if (open) controller.close();
      }
    },
    // The reader left the page. Keep going so the answer is there when they
    // come back; just stop writing to the closed stream.
    cancel() {
      open = false;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Accel-Buffering": "no",
    },
  });
}
