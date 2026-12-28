// A conversation as questions with one or more answers each.

import type { ChatMessage } from "../../lib/types.ts";

export interface Exchange {
  id: string;
  /** null for an answer whose question is gone. */
  question: ChatMessage | null;
  answers: ChatMessage[];
}

/** Answers point at their question with `replyToId`. Conversations from
 *  before that existed go by position: an answer belongs to the question
 *  above it. */
export function groupMessages(messages: readonly ChatMessage[]): Exchange[] {
  const out: Exchange[] = [];
  const byId = new Map<string, Exchange>();
  for (const m of messages) {
    if (m.role === "user") {
      const exchange: Exchange = { id: m.id, question: m, answers: [] };
      out.push(exchange);
      byId.set(m.id, exchange);
      continue;
    }
    const home = (m.replyToId && byId.get(m.replyToId)) || out.at(-1);
    if (home) home.answers.push(m);
    else out.push({ id: m.id, question: null, answers: [m] });
  }
  return out;
}
