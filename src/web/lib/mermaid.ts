// Drawing Mermaid diagrams, and saving them as SVG or PNG.
//
// Mermaid is large, so it's only loaded when there is something to draw.

import type { Mermaid } from "mermaid";
import type { Theme } from "./theme.ts";

let loading: Promise<Mermaid> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let drawings = 0;

const BACKGROUND: Record<Theme, string> = {
  light: "#ffffff",
  dark: "#1c2330",
};

/** The app's own colours: pen blue for shapes, the highlighters for
 *  anything that needs telling apart. */
const PALETTE = {
  light: {
    primaryColor: "#e3eafc",
    primaryBorderColor: "#1f4fd8",
    primaryTextColor: "#1d2433",
    secondaryColor: "#fff3b8",
    secondaryBorderColor: "#c79a14",
    secondaryTextColor: "#1d2433",
    tertiaryColor: "#f1f4f4",
    tertiaryBorderColor: "#8391a5",
    tertiaryTextColor: "#1d2433",
    lineColor: "#535d72",
    textColor: "#1d2433",
    label: "#1d2433",
    scale: ["#ffe45c", "#8fd3ff", "#ffa9ca", "#a4ea96", "#ffc27a", "#d0b8ff"],
  },
  dark: {
    primaryColor: "#263554",
    primaryBorderColor: "#92b2ff",
    primaryTextColor: "#e6eaf2",
    secondaryColor: "#4a4321",
    secondaryBorderColor: "#ffe45c",
    secondaryTextColor: "#e6eaf2",
    tertiaryColor: "#202836",
    tertiaryBorderColor: "#66738a",
    tertiaryTextColor: "#e6eaf2",
    lineColor: "#a0aabd",
    textColor: "#e6eaf2",
    label: "#ffffff",
    scale: ["#6e6120", "#28587a", "#7d3a57", "#2f6b2a", "#7c5220", "#573f8c"],
  },
} as const;

function themeVariables(theme: Theme): Record<string, string | boolean> {
  const { scale, label, ...base } = PALETTE[theme];
  const out: Record<string, string | boolean> = {
    ...base,
    darkMode: theme === "dark",
    background: BACKGROUND[theme],
  };
  for (let i = 0; i < 12; i++) {
    const colour = scale[i % scale.length];
    out[`cScale${i}`] = colour;
    out[`cScaleLabel${i}`] = label;
    out[`pie${i + 1}`] = colour;
  }
  // The middle of a mindmap.
  out.git0 = base.primaryBorderColor;
  out.gitBranchLabel0 = theme === "dark" ? "#101623" : "#ffffff";
  return out;
}

function configure(mermaid: Mermaid, theme: Theme): void {
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    themeVariables: themeVariables(theme),
    // Text is measured before the web font may have arrived, and exported
    // files can't carry it, so diagrams use a font every device has.
    fontFamily: "system-ui, sans-serif",
    // On bad syntax, throw; don't draw Mermaid's own error picture.
    suppressErrorRendering: true,
    // Labels as SVG text: an <img> or canvas can't show embedded HTML.
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    // Without HTML labels, Mermaid puts the text of most mindmap shapes
    // with its start in the middle of the shape.
    themeCSS:
      '.mindmap-node > .label[transform^="translate(0,"] text { text-anchor: middle }',
  });
}

/** One at a time: Mermaid's configuration is global. */
export function renderMermaid(code: string, theme: Theme): Promise<string> {
  const run = queue.then(async () => {
    loading ??= import("mermaid").then((m) => m.default);
    const mermaid = await loading;
    configure(mermaid, theme);
    const id = `mermaid-${++drawings}`;
    try {
      return (await mermaid.render(id, code)).svg;
    } finally {
      document.getElementById(`d${id}`)?.remove();
    }
  });
  queue = run.catch(() => {});
  return run;
}

/** Mermaid usually emits an SVG with `style="max-width: …"` but without
 *  explicit `width`/`height` attributes — when you point an `<img>` at
 *  that SVG the natural size collapses to 0×0 and the resulting PNG is
 *  blank. Inject explicit pixel dimensions derived from `viewBox`
 *  before rasterising so the canvas has something concrete to draw. */
function withExplicitDimensions(svg: string): {
  svg: string;
  width: number;
  height: number;
} {
  const tagMatch = svg.match(/<svg\b([^>]*)>/i);
  if (!tagMatch) return { svg, width: 1280, height: 720 };
  const attrs = tagMatch[1];

  // Numeric (px) width/height already set?
  const widthMatch = attrs.match(/\bwidth\s*=\s*["']([\d.]+)(?:px)?["']/i);
  const heightMatch = attrs.match(/\bheight\s*=\s*["']([\d.]+)(?:px)?["']/i);
  let width = widthMatch ? parseFloat(widthMatch[1]) : 0;
  let height = heightMatch ? parseFloat(heightMatch[1]) : 0;

  if (!width || !height) {
    const viewBox = attrs.match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
    if (viewBox) {
      const parts = viewBox[1].trim().split(/\s+|,/).map(Number);
      if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
        width = parts[2];
        height = parts[3];
      }
    }
  }

  if (!width || !height) {
    width = 1280;
    height = 720;
  }

  // 2× scale gives a PNG that doesn't look soft on retina screens, but
  // cap so a sprawling Mermaid diagram doesn't produce a 30 MP image.
  const MAX = 4096;
  let scale = 2;
  if (width * scale > MAX || height * scale > MAX) {
    scale = Math.min(MAX / width, MAX / height);
  }
  const finalW = Math.max(1, Math.round(width * scale));
  const finalH = Math.max(1, Math.round(height * scale));

  // Drop any existing width/height attrs (numeric or `100%`) and inject
  // ours. Order: keep the original tag's other attrs intact.
  const cleanedAttrs = attrs
    .replace(/\swidth\s*=\s*["'][^"']*["']/i, "")
    .replace(/\sheight\s*=\s*["'][^"']*["']/i, "");
  const newSvg = svg.replace(
    tagMatch[0],
    `<svg width="${finalW}" height="${finalH}"${cleanedAttrs}>`,
  );
  return { svg: newSvg, width: finalW, height: finalH };
}

/** Convert an SVG string to a PNG. */
export async function svgToPng(svg: string, theme: Theme): Promise<Blob> {
  const sized = withExplicitDimensions(svg);
  const blob = new Blob([sized.svg], {
    type: "image/svg+xml;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("SVG image failed to load"));
      i.src = url;
    });
    // Prefer the explicit dimensions we baked in; fall back to whatever
    // the browser computed.
    const w = Math.max(1, Math.floor(sized.width || img.width || 1280));
    const h = Math.max(1, Math.floor(sized.height || img.height || 720));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = BACKGROUND[theme];
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("The picture is empty."))),
        "image/png",
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Trigger a browser download for the given Blob without leaving an
 *  anchor in the DOM. Filename should already include the extension. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Pick a safe filename stem from a studio item title. Strips path
 *  separators, control chars, and trims to a reasonable length. */
export function safeFilenameStem(raw: string): string {
  const cleaned = raw
    .replace(/[\\/\0-\x1f\x7f]/g, "")
    .replace(/[<>:"|?*]/g, "")
    .trim()
    .slice(0, 80);
  return cleaned || "infographic";
}
