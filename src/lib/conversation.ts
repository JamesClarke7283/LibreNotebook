// The script of an audio conversation, as long as was asked for.
//
// No model writes an hour of talk in one answer, and most stop early even
// when asked for five minutes. So a long one is planned in parts, each part
// is written on its own, and one that turns out too short is continued.

import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  SystemMessage,
} from "@langchain/core/messages";
import type { StudioOptions } from "./types.ts";

export interface Line {
  speaker: 0 | 1;
  text: string;
}
interface Part {
  title: string;
  about: string;
}

export const MINUTES: Record<StudioOptions["length"], number> = {
  short: 5,
  standard: 25,
  long: 60,
};
/** How fast speech servers talk, measured with Kokoro. */
const WORDS_PER_MINUTE = 155;
/** What a model can still write well in one go. */
const MINUTES_PER_PART = 5;
/** How often to ask for more before settling for what there is. */
const MAX_MORE = 4;

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

/** Also for languages that don't put spaces between words. */
export function countWords(text: string): number {
  let n = 0;
  for (const s of segmenter.segment(text)) if (s.isWordLike) n++;
  return n;
}
const wordsIn = (lines: Line[]) =>
  lines.reduce((n, l) => n + countWords(l.text), 0);

const LINES = `{"title": "...", "lines": [{"speaker": 1, "text": "..."}, {"speaker": 2, "text": "..."}]}`;

const planPrompt = (count: number, minutes: number) =>
  `Plan a conversation between two people who explain the sources to a listener. It lasts ${minutes} minutes and has exactly ${count} parts of equal length that follow on from each other. Spread what's in the sources over the parts, so each has enough of its own to talk about and none repeats another.
Answer with JSON only:
{"title": "title of the whole", "parts": [{"title": "...", "about": "What this part covers, in one or two sentences."}]}`;

function partPrompt(parts: Part[], n: number, words: number): string {
  const place =
    parts.length > 1
      ? `
This is part ${n + 1} of ${parts.length} of one long conversation. The parts are:
${parts.map((p, i) => `${i + 1}. ${p.title}: ${p.about}`).join("\n")}
Write only part ${n + 1}, and leave what the other parts are about to them.`
      : "";
  const start =
    n === 0
      ? "Start by telling the listener what this is about."
      : "Carry on from where the last part stopped: no greeting and no introduction.";
  return `Write the script of a conversation between two people who explain the sources to a listener. The first knows the material, the second asks what the listener would ask. Plain spoken language: no lists, no Markdown, no stage directions, no names of speakers in the text.${place}
${start} Don't say goodbye or sum up at the end; more follows.
Write about ${words} words, which takes ${Math.max(1, Math.round(words / WORDS_PER_MINUTE))} minutes to say. That's a lot: take the time to explain, to give the examples and details in the sources, and to ask and answer follow-up questions. Turns of 1 to 5 sentences.
Answer with JSON only:
${LINES}`;
}

const morePrompt = (have: number, missing: number) =>
  `That's ${have} words so far, and it needs about ${missing} more. Carry on right after the last line, with details, examples and questions that haven't come up yet. Don't repeat anything and don't say goodbye. Answer with only the new lines, in the same format.`;

const CLOSING = `Now bring the conversation to its end: 3 to 6 turns with what's most worth remembering, and a short goodbye to the listener. Answer with only the new lines, in the same format.`;

const said = (lines: Line[]) =>
  JSON.stringify({
    lines: lines.map((l) => ({ speaker: l.speaker + 1, text: l.text })),
  });

export interface Writer {
  /** Ask the model, and once more if the answer can't be used. */
  ask<T>(messages: BaseMessage[], parse: (answer: string) => T): Promise<T>;
  parsePlan(answer: string): { title: string; parts: Part[] };
  parseLines(answer: string): { title: string; lines: Line[] };
  /** What the sources say; about one subject if there's too much. */
  sources(about?: string): Promise<string>;
  /** What goes under every prompt. */
  rules: string;
  step(text: string): Promise<void>;
  problem(what: string, err: unknown): void;
  cancelled: AbortSignal;
}

export async function writeConversation(
  w: Writer,
  length: StudioOptions["length"],
): Promise<{ title: string; lines: Line[] }> {
  const minutes = MINUTES[length];
  const target = minutes * WORDS_PER_MINUTE;
  const count = Math.round(minutes / MINUTES_PER_PART);
  const prompt = (text: string) => new SystemMessage(`${text}\n\n${w.rules}`);

  let title = "";
  let parts: Part[] = [{ title: "", about: "" }];
  if (count > 1) {
    await w.step("Planning");
    const plan = await w.ask(
      [
        prompt(planPrompt(count, minutes)),
        new HumanMessage(`Sources:\n\n${await w.sources()}`),
      ],
      w.parsePlan,
    );
    title = plan.title;
    parts = plan.parts.slice(0, count);
  }

  const lines: Line[] = [];
  const heard = new Set<string>();
  /** Add what's new. Small models start going round in circles. */
  const add = (to: Line[], more: Line[]): number => {
    const fresh = more.filter((l) => {
      const key = l.text.toLowerCase();
      return !heard.has(key) && heard.add(key);
    });
    to.push(...fresh);
    return wordsIn(fresh);
  };

  let failed = 0;
  let messages: BaseMessage[] = [];
  for (const [n, part] of parts.entries()) {
    await w.step(
      parts.length > 1 ? `Writing part ${n + 1} of ${parts.length}` : "Writing",
    );
    // What earlier parts came short is made up for, within reason.
    const share = target / parts.length;
    const words = Math.round(
      Math.min(
        share * 1.5,
        Math.max(share / 2, (target - wordsIn(lines)) / (parts.length - n)),
      ),
    );
    const about = [part.title, part.about].filter(Boolean).join(": ");
    const before = lines.slice(-4);
    const own: Line[] = [];
    messages = [
      prompt(partPrompt(parts, n, words)),
      new HumanMessage(
        `Sources:\n\n${await w.sources(about)}${
          before.length
            ? `\n\n---\n\nThe last part ended like this:\n${said(before)}`
            : ""
        }`,
      ),
    ];
    try {
      const first = await w.ask(messages, w.parseLines);
      title ||= first.title;
      add(own, first.lines);
      for (let i = 0; i < MAX_MORE; i++) {
        const have = wordsIn(own);
        if (have >= words * 0.9) break;
        const more = await w.ask(
          [
            ...messages,
            new AIMessage(said(own)),
            new HumanMessage(morePrompt(have, words - have)),
          ],
          w.parseLines,
        );
        // Out of things to say.
        if (add(own, more.lines) < 20) break;
      }
    } catch (err) {
      w.cancelled.throwIfAborted();
      // An hour's work isn't lost over one bad answer. Nothing at all, or
      // hardly anything, is another matter.
      if (!own.length && (n === 0 || ++failed > parts.length / 3)) throw err;
      w.problem(`part ${n + 1} of ${parts.length}`, err);
    }
    lines.push(...own);
  }

  try {
    const { lines: closing } = await w.ask(
      [
        ...messages,
        new AIMessage(said(lines.slice(-12))),
        new HumanMessage(CLOSING),
      ],
      w.parseLines,
    );
    add(lines, closing);
  } catch (err) {
    w.cancelled.throwIfAborted();
    w.problem("the ending", err);
  }
  return { title, lines };
}
