import type { ChatMessage, Citation } from "../../lib/types.ts";
import { splitCitations } from "../components/Markdown.tsx";

export interface CitedSource {
  sourceId: string;
  name: string;
  citations: Citation[];
}

/** The passages an answer refers to, by source, in reading order. The
 *  model is given more than it uses; the rest isn't listed. */
export function citedSources(answer: ChatMessage): CitedSource[] {
  const out = new Map<string, CitedSource>();
  const numbers = new Set(
    splitCitations(answer.content).filter((p) => typeof p === "number"),
  );
  for (const n of numbers) {
    const citation = answer.citations?.find((c) => c.index === n);
    if (!citation) continue;
    const source = out.get(citation.sourceId);
    if (source) source.citations.push(citation);
    else {
      out.set(citation.sourceId, {
        sourceId: citation.sourceId,
        name: citation.sourceName,
        citations: [citation],
      });
    }
  }
  return [...out.values()];
}

/** An answer to take elsewhere: the numbers keep their meaning. */
export function answerAsText(answer: ChatMessage): string {
  const sources = citedSources(answer).map(
    (s) => `${s.citations.map((c) => `[${c.index}]`).join("")} ${s.name}`,
  );
  return [answer.content.trim(), sources.join("\n")]
    .filter(Boolean)
    .join("\n\n");
}
