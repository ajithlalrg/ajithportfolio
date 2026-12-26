// Bump CACHE_VERSION whenever the shell or caching strategy changes.
const CACHE_VERSION = "v4";
const STATIC_CACHE = `ajl-static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `ajl-runtime-${CACHE_VERSION}`;

const PRECACHE_URLS = ["/", "/offline.html", "/manifest.json", "/icon.svg", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== STATIC_CACHE && key !== RUNTIME_CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // A page: from the network. Offline, the copy kept from the last visit; and for a page never visited, the page
  // that says so (never some other page under this address).
  if (request.mode === "navigate") {
    // No page here reads what follows a question mark in its address (a campaign tag, say), so a page is kept
    // under its plain address: one copy of each, and always the latest.
    const page = url.origin + url.pathname;
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            event.waitUntil(caches.open(RUNTIME_CACHE).then((cache) => cache.put(page, copy)));
          }
          return response;
        })
        .catch(async () => {
          // the copy from a visit is newer than the one taken when this worker was installed
          const visited = await caches.open(RUNTIME_CACHE);
          const kept = (await visited.match(page)) || (await caches.match(page));
          // A file that was to be downloaded (the résumé, the contact card) is not a page: it fails as it would
          // without this worker. Answered with the page that says "offline", that page would be saved under its name.
          if (kept || /\.(?!html?$)[a-z0-9]+$/i.test(url.pathname)) return kept || Response.error();
          return (await caches.match("/offline.html")) || Response.error();
        }),
    );
    return;
  }

  // Static assets: stale-while-revalidate.
  if (["style", "script", "image", "font"].includes(request.destination)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const fresh = fetch(request).then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            event.waitUntil(caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy)));
          }
          return response;
        });
        if (!cached) return fresh;
        // the saved copy answers now; the fresh one replaces it for next time
        event.waitUntil(fresh.catch(() => {}));
        return cached;
      }),
    );
  }
});
