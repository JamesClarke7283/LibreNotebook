// Studio items as files and as text for the note.

import type { Slide, StudioContent } from "../../lib/types.ts";

/** For spreadsheets and for Anki. The first character of a cell can make a
 *  spreadsheet run it as a formula; a quote in front stops that. */
export function toCsv(rows: string[][]): string {
  const cell = (s: string) => {
    const safe = /^[=+@\t\r]|^-(?![\d.])/.test(s) ? `'${s}` : s;
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return `${rows.map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}

/** What a spreadsheet understands when pasted. */
export const toTsv = (rows: string[][]): string =>
  rows.map((r) => r.map((c) => c.replace(/\s+/g, " ")).join("\t")).join("\n");

export function toMarkdown(title: string, content: StudioContent): string {
  const lines = [`# ${title}`, ""];
  switch (content.kind) {
    case "report":
      return content.markdown;
    case "audio":
      for (const l of content.lines) {
        lines.push(`**${l.speaker ? "Guest" : "Host"}:** ${l.text}`, "");
      }
      break;
    case "video":
    case "slides":
      for (const s of content.slides) {
        lines.push(`## ${s.title}`, "", ...s.points.map((p) => `- ${p}`), "");
        if (s.narration) lines.push(s.narration, "");
      }
      break;
    case "flashcards":
      for (const c of content.cards) lines.push(`**${c.front}** ${c.back}`, "");
      break;
    case "quiz":
      content.questions.forEach((q, i) => {
        lines.push(`${i + 1}. ${q.question} **${q.options[q.answer]}**`);
      });
      break;
    case "table": {
      const row = (cells: string[]) =>
        `| ${cells.map((c) => c.replace(/\s+/g, " ").replaceAll("|", "\\|")).join(" | ")} |`;
      lines.push(
        row(content.columns),
        row(content.columns.map(() => "---")),
        ...content.rows.map(row),
      );
    }
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

const html = (s: string) =>
  s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** How much smaller the text of a full slide has to be to fit. */
export function fit(slide: Slide): number {
  const lines = slide.points.reduce((n, p) => n + Math.ceil(p.length / 52), 0);
  return Math.max(0.55, Math.min(1, 7.5 / (lines + slide.points.length * 0.3)));
}

/** A page per slide, for any browser: to present, print or save as PDF. */
export function slidesHtml(
  title: string,
  slides: Slide[],
  colour: string,
): string {
  const pages = slides.map(
    (s) => `<section><h1>${html(s.title)}</h1>
<ul style="--fit:${fit(s).toFixed(2)}">${s.points.map((p) => `<li>${html(p)}</li>`).join("")}</ul></section>`,
  );
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${html(title)}</title>
<style>
@page { size: 320mm 180mm; margin: 0 }
* { box-sizing: border-box }
body { margin: 0; font-family: "Atkinson Hyperlegible Next", system-ui, sans-serif; color: #1d2433; -webkit-print-color-adjust: exact; print-color-adjust: exact }
section { width: 100vw; height: 56.25vw; padding: 7vw 8vw 5vw 12vw; border-left: 4vw solid ${colour}; background: #fff; break-after: page; overflow: hidden }
h1 { font: 600 4.6vw/1.15 Besley, Rockwell, Georgia, serif; margin: 0 0 3.5vw }
li { font-size: calc(2.6vw * var(--fit)); line-height: 1.35; margin-bottom: 1.4vw }
@media print { section { width: 320mm; height: 180mm; padding: 22mm 26mm 16mm 38mm; border-width: 13mm } h1 { font-size: 15mm; margin-bottom: 11mm } li { font-size: calc(8.3mm * var(--fit)); margin-bottom: 4.5mm } }
@media screen { section { border-bottom: 1px solid #cad4de } }
</style></head>
<body>
${pages.join("\n")}
</body></html>
`;
}
