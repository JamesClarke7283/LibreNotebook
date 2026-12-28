// The built web app: build/client, or the copy inside the compiled binary.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { serverConfig } from "../lib/server-config.ts";

// scripts/compile.ts sets this variable while bundling.
const CLIENT_DIR = process.env.LIBRENOTEBOOK_COMPILED
  ? join(import.meta.dir, "client")
  : join(import.meta.dir, "../../build/client");

function assetPath(pathname: string): string | null {
  // `pathname` comes from URL parsing, so ".." is already resolved, but an
  // encoded slash or backslash isn't.
  if (!/^\/[\w./-]+$/.test(pathname) || pathname.includes("..")) return null;
  const path = join(CLIENT_DIR, pathname);
  return existsSync(path) ? path : null;
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  // Mermaid diagrams carry their own <style>.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // Recordings are fetched first, then played from memory.
  "media-src 'self' blob:",
  "connect-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** Served in place of the service worker when server mode is off. Browsers
 *  that installed the app earlier pick this up and clean up after it. */
const REMOVE_WORKER = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const key of await caches.keys()) await caches.delete(key);
  await self.registration.unregister();
})()));
`;

const MANIFEST = {
  id: "/",
  name: "LibreNotebook",
  short_name: "LibreNotebook",
  description: "Ask questions about your own documents.",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: "#e4e9e8",
  theme_color: "#e4e9e8",
  icons: [
    { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    {
      src: "/icons/icon-maskable-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
  ],
};

const gzipped = new Map<string, Uint8Array<ArrayBuffer>>();

async function fileResponse(
  req: Request,
  path: string,
  headers: Record<string, string>,
): Promise<Response> {
  const file = Bun.file(path);
  const type = headers["Content-Type"] ?? file.type;
  const compressible = /javascript|css|svg|json|html/.test(type);
  if (!compressible || !req.headers.get("accept-encoding")?.includes("gzip")) {
    return new Response(file, {
      headers: { "Content-Type": type, ...headers },
    });
  }
  // Names carry a content hash, so what's cached here can't go stale.
  let body = gzipped.get(path);
  if (!body) {
    body = Bun.gzipSync(await file.arrayBuffer());
    gzipped.set(path, body);
  }
  return new Response(body, {
    headers: {
      "Content-Type": type,
      "Content-Encoding": "gzip",
      Vary: "Accept-Encoding",
      ...headers,
    },
  });
}

async function indexPage(): Promise<Response> {
  const path = assetPath("/index.html");
  if (!path) {
    return new Response("The web app isn't built yet. Run `bun run build`.", {
      status: 503,
    });
  }
  let html = await Bun.file(path).text();
  if (serverConfig().serverMode) {
    html = html.replace(
      "</head>",
      `<link rel="manifest" href="/manifest.webmanifest"></head>`,
    );
  }
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      "Content-Security-Policy": CSP,
    },
  });
}

export async function serveAsset(req: Request, url: URL): Promise<Response> {
  const { pathname } = url;
  const { serverMode } = serverConfig();
  if (pathname === "/manifest.webmanifest") {
    if (!serverMode) return new Response("Not found", { status: 404 });
    return Response.json(MANIFEST, {
      headers: { "Content-Type": "application/manifest+json" },
    });
  }
  if (pathname === "/sw.js") {
    const headers = {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "no-cache",
    };
    const path = assetPath(pathname);
    if (!serverMode || !path) return new Response(REMOVE_WORKER, { headers });
    return new Response(Bun.file(path), { headers });
  }
  if (pathname.startsWith("/assets/")) {
    const path = assetPath(pathname);
    if (!path) return new Response("Not found", { status: 404 });
    return await fileResponse(req, path, {
      "Cache-Control": "public, max-age=31536000, immutable",
    });
  }
  if (/\.\w+$/.test(pathname) && pathname !== "/index.html") {
    const path = assetPath(pathname);
    if (!path) return new Response("Not found", { status: 404 });
    return new Response(Bun.file(path), {
      headers: { "Cache-Control": "no-cache" },
    });
  }
  // Every other address is a page of the app.
  return await indexPage();
}
