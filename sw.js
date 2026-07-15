/* Service worker for the Geospatial Portal site.
   - Precaches the app shell for instant loads and offline navigation.
   - Stale-while-revalidate for static assets.
   - Network-first for page navigations, with an offline fallback. */

const VERSION = "v1.1.0";
const PRECACHE = `precache-${VERSION}`;
const RUNTIME = `runtime-${VERSION}`;
const OFFLINE_URL = "/404.html";

const PRECACHE_URLS = [
  "/",
  OFFLINE_URL,
  "/assets/css/style.css",
  "/assets/js/main.js",
  "/assets/img/logo.svg",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/assets/icons/icon-192.png",
  "/assets/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(PRECACHE).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable();
      }
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key !== PRECACHE && key !== RUNTIME).map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

function isStaticAsset(request, url) {
  return (
    url.pathname.startsWith("/assets/") ||
    ["style", "script", "image", "font"].includes(request.destination)
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Page navigations: network-first, fall back to cache, then offline page.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const preload = await event.preloadResponse;
          if (preload) {
            caches.open(RUNTIME).then((c) => c.put(request, preload.clone()));
            return preload;
          }
          const fresh = await fetch(request);
          caches.open(RUNTIME).then((c) => c.put(request, fresh.clone()));
          return fresh;
        } catch (err) {
          const cached = await caches.match(request);
          return cached || (await caches.match(OFFLINE_URL)) || Response.error();
        }
      })()
    );
    return;
  }

  // Static assets: stale-while-revalidate.
  if (isStaticAsset(request, url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(RUNTIME);
        const cached = await cache.match(request);
        const network = fetch(request)
          .then((response) => {
            if (response && response.status === 200) cache.put(request, response.clone());
            return response;
          })
          .catch(() => cached);
        return cached || network;
      })()
    );
    return;
  }

  // Everything else: cache-first with network fallback.
  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request))
  );
});
