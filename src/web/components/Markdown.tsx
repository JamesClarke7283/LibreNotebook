// Model output as Markdown.
//
// marked only splits the text into tokens; the elements are built here. So
// nothing the model (or a source it quotes) writes is ever parsed as HTML,
// and `[2]` can become a citation without touching code or links.

import type { JSX } from "@solidjs/web";
import { type MarkedToken, marked, type Token, type Tokens } from "marked";
import { createMemo, For, Show } from "solid-js";
import { MermaidView } from "./MermaidView.tsx";

export type RenderCitation = (index: number) => JSX.Element;

export function Markdown(props: {
  text: string;
  /** Turns [N] into something; without it the brackets are dropped. */
  citation?: RenderCitation;
  /** More text is on its way: don't draw half a diagram. */
  streaming?: boolean;
}) {
  // While an answer streams in only the last block changes. Keying blocks by
  // their source text leaves the finished ones, and their diagrams, alone.
  const blocks = createMemo(() =>
    marked
      .lexer(props.text)
      .filter((t) => t.type !== "space" && t.type !== "def")
      .map((token, i) => ({ key: `${i}:${token.raw}`, token })),
  );
  const cite: RenderCitation = (n) => props.citation?.(n) ?? null;
  return (
    <For each={blocks()} keyed={(b) => b.key}>
      {(b, i) => (
        <Block
          token={b().token as MarkedToken}
          cite={cite}
          unfinished={(props.streaming ?? false) && i() === blocks().length - 1}
        />
      )}
    </For>
  );
}

function Block(props: {
  token: MarkedToken;
  cite: RenderCitation;
  unfinished: boolean;
}): JSX.Element {
  // Every pass of the lexer makes new token objects. Same text, same block.
  const token = createMemo(() => props.token, {
    equals: (a, b) => a.raw === b.raw,
  });
  const block = createMemo(() =>
    renderBlock(token(), props.cite, () => props.unfinished),
  );
  return <>{block()}</>;
}

function renderBlock(
  token: MarkedToken,
  cite: RenderCitation,
  unfinished: () => boolean,
): JSX.Element {
  switch (token.type) {
    case "paragraph":
      return <p>{inline(token.tokens, cite)}</p>;
    case "heading": {
      // The question above is an h2, so an answer starts at h3.
      if (token.depth <= 2) return <h3>{inline(token.tokens, cite)}</h3>;
      if (token.depth === 3) return <h4>{inline(token.tokens, cite)}</h4>;
      return <h5>{inline(token.tokens, cite)}</h5>;
    }
    case "list": {
      const items = token.items.map((item: Tokens.ListItem) => (
        <li>{item.tokens.map((t) => listChild(t, cite, unfinished))}</li>
      ));
      return token.ordered ? (
        <ol start={Number(token.start) || 1}>{items}</ol>
      ) : (
        <ul>{items}</ul>
      );
    }
    case "blockquote":
      return (
        <blockquote>
          {token.tokens?.map((t) =>
            renderBlock(t as MarkedToken, cite, unfinished),
          )}
        </blockquote>
      );
    case "code": {
      const code = (
        <pre>
          <code>{token.text}</code>
        </pre>
      );
      if (token.lang?.trim().toLowerCase() !== "mermaid") return code;
      return (
        <Show when={!unfinished()} fallback={code}>
          <MermaidView code={token.text} />
        </Show>
      );
    }
    case "table":
      return (
        <table>
          <thead>
            <tr>
              {token.header.map((c: Tokens.TableCell) => (
                <th>{inline(c.tokens, cite)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {token.rows.map((row: Tokens.TableCell[]) => (
              <tr>
                {row.map((c) => (
                  <td>{inline(c.tokens, cite)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case "hr":
      return <hr />;
    case "space":
    case "def":
      return null;
    default:
      // Raw HTML ends up here and is shown as written.
      return <p>{"raw" in token ? token.raw : ""}</p>;
  }
}

/** Tight list items hold bare text; loose ones hold paragraphs. */
function listChild(
  token: Token,
  cite: RenderCitation,
  unfinished: () => boolean,
): JSX.Element {
  if (token.type === "text") {
    const { tokens } = token as Tokens.Text;
    return tokens ? inline(tokens, cite) : withCitations(token.raw, cite);
  }
  if (token.type === "checkbox") {
    return (token as { checked?: boolean }).checked ? "☑ " : "☐ ";
  }
  return renderBlock(token as MarkedToken, cite, unfinished);
}

function inline(
  tokens: Token[] | undefined,
  cite: RenderCitation,
): JSX.Element[] {
  return (tokens ?? []).map((t): JSX.Element => {
    const token = t as MarkedToken;
    switch (token.type) {
      case "strong":
        return <strong>{inline(token.tokens, cite)}</strong>;
      case "em":
        return <em>{inline(token.tokens, cite)}</em>;
      case "del":
        return <del>{inline(token.tokens, cite)}</del>;
      case "codespan":
        return <code>{token.text}</code>;
      case "br":
        return <br />;
      case "link": {
        // Anything but a web or mail address stays plain text. In
        // particular javascript: links.
        if (!/^(https?:|mailto:)/i.test(token.href)) {
          return inline(token.tokens, cite);
        }
        return (
          <a href={token.href} target="_blank" rel="noopener noreferrer">
            {inline(token.tokens, cite)}
          </a>
        );
      }
      case "image":
        // Loading it would tell the image's host that this was read.
        return token.text;
      case "escape":
        return token.text;
      case "text":
        return withCitations(token.text, cite);
      default:
        return withCitations(token.raw, cite);
    }
  });
}

/** "[1]", "[1, 3]" and "[1][3]" → citations. */
export function splitCitations(text: string): Array<string | number> {
  const out: Array<string | number> = [];
  let at = 0;
  for (const m of text.matchAll(/\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push(...m[1].split(",").map(Number));
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

function withCitations(text: string, cite: RenderCitation): JSX.Element {
  return splitCitations(text).map((part) =>
    typeof part === "number" ? cite(part) : part,
  );
}
