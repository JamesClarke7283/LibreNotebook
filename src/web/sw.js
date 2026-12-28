// Service worker, active in server mode. The build fills in the version and
// the file list (vite.config.ts).
//
// It keeps the app itself, so an installed LibreNotebook opens instantly and
// can say "can't reach the server" when offline. Notebooks are never stored
// on the device: nothing under /api is touched.

const CACHE = "librenotebook-__VERSION__";
const FILES = ["__FILES__"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(["/", ...FILES]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== location.origin ||
    url.pathname.startsWith("/api/")
  ) {
    return;
  }
  if (request.mode === "navigate") {
    // Fresh page when the server answers, saved one when it doesn't.
    event.respondWith(fetch(request).catch(() => caches.match("/")));
    return;
  }
  if (url.pathname.startsWith("/assets/") || FILES.includes(url.pathname)) {
    event.respondWith(fromCache(request, url.pathname.startsWith("/assets/")));
  }
});

async function fromCache(request, keep) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (keep && response.ok) {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}
