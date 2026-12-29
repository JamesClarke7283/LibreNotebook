// Slides as pictures, for the video file. Drawn to look like .stage-slide in
// styles.css, whose sizes are in hundredths of the width as well.

import type { Slide } from "../../lib/types.ts";
import { fit } from "./export.ts";

/** What the server expects; see FRAME in lib/video.ts. */
const WIDTH = 1920;
const HEIGHT = 1080;
const u = WIDTH / 100;

const TITLE = `600 ${4.6 * u}px "Besley Variable", Rockwell, Georgia, serif`;
const text = (size: number) =>
  `${size}px "Atkinson Hyperlegible Next Variable", system-ui, sans-serif`;

/** Break a text into lines. Words that don't fit on one are cut, which is
 *  also what makes languages without spaces work. */
export function wrap(
  words: string,
  width: number,
  measure: (s: string) => number,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of words.split(/\s+/).filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word;
    if (measure(longer) <= width) {
      line = longer;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const c of word) {
      if (line && measure(line + c) > width) {
        lines.push(line);
        line = "";
      }
      line += c;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function draw(ctx: CanvasRenderingContext2D, slide: Slide, colour: string) {
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, 3.5 * u, HEIGHT);
  ctx.fillStyle = "#1d2433";
  ctx.textBaseline = "middle";

  const left = 12.5 * u;
  const width = WIDTH - left - 7 * u;
  const measure = (s: string) => ctx.measureText(s).width;
  let y = 6 * u;
  const put = (s: string, x: number, height: number) => {
    ctx.fillText(s, x, y + height / 2);
    y += height;
  };

  ctx.font = TITLE;
  for (const line of wrap(slide.title, width, measure)) {
    put(line, left, 4.6 * u * 1.15);
  }
  y += 3.2 * u;

  const size = 2.7 * u * fit(slide);
  const indent = 1.2 * size;
  ctx.font = text(size);
  for (const point of slide.points) {
    ctx.beginPath();
    ctx.arc(left + indent * 0.45, y + size * 0.7, size * 0.17, 0, 2 * Math.PI);
    ctx.fill();
    for (const line of wrap(point, width - indent, measure)) {
      put(line, left + indent, size * 1.35);
    }
    y += size * 0.5;
  }
}

export async function slidePictures(
  slides: Slide[],
  colour: string,
): Promise<Blob[]> {
  // Canvas doesn't wait for fonts, and only has them for letters in use.
  const letters = slides.map((s) => s.title + s.points.join("")).join("");
  await Promise.all([
    document.fonts.load(TITLE, letters),
    document.fonts.load(text(50), letters),
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't draw the slides.");
  const pictures: Blob[] = [];
  for (const slide of slides) {
    draw(ctx, slide, colour);
    pictures.push(
      await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("A slide is empty."))),
          "image/png",
        ),
      ),
    );
  }
  return pictures;
}
