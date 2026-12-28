// Where in a source does a cited passage sit?

import type { CitationRange } from "../../lib/types.ts";

export interface Segment {
  text: string;
  /** soft: the passage the model was given. strong: the sentences its
   *  answer quotes. */
  mark: "none" | "soft" | "strong";
}

/** Exact match first, then one that ignores differences in whitespace. */
export function locate(
  full: string,
  passage: string,
): { start: number; end: number } | null {
  if (!passage.trim()) return null;
  const at = full.indexOf(passage);
  if (at >= 0) return { start: at, end: at + passage.length };
  const words = passage.trim().split(/\s+/);
  const pattern = words
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("\\s+");
  const m = new RegExp(pattern).exec(full);
  return m && { start: m.index, end: m.index + m[0].length };
}

/** Cut `text` into marked and unmarked pieces. */
export function mark(
  text: string,
  ranges: CitationRange[] | undefined,
): Segment[] {
  if (!ranges?.length) return [{ text, mark: "strong" }];
  const out: Segment[] = [];
  let at = 0;
  for (const r of ranges) {
    let start = Math.max(at, Math.min(text.length, r.start));
    const end = Math.max(start, Math.min(text.length, r.end));
    // Sentences are cut with the space before them; don't mark that.
    while (start < end && /\s/.test(text[start])) start++;
    if (start > at) out.push({ text: text.slice(at, start), mark: "soft" });
    if (end > start) out.push({ text: text.slice(start, end), mark: "strong" });
    at = end;
  }
  if (at < text.length) out.push({ text: text.slice(at), mark: "soft" });
  return out;
}

/** The whole source with the passage marked, or null if it isn't in there
 *  (the source was re-read since the answer was written). */
export function markIn(
  full: string,
  passage: string,
  ranges: CitationRange[] | undefined,
): Segment[] | null {
  const at = locate(full, passage);
  if (!at) return null;
  const found = full.slice(at.start, at.end);
  // Offsets are into the passage as it was cited; they only fit an exact
  // match.
  const inner = mark(found, found === passage ? ranges : undefined);
  const plain = (text: string): Segment[] =>
    text ? [{ text, mark: "none" }] : [];
  return [
    ...plain(full.slice(0, at.start)),
    ...inner,
    ...plain(full.slice(at.end)),
  ];
}
