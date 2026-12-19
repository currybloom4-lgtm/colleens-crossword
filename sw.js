// Offline support. Bump VERSION whenever app files change so phones pick up the update.
const VERSION = "mini-v1";
const SHELL = ["./", "index.html", "styles.css", "app.js", "config.js", "spares.json", "manifest.json",
  "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== "puzzles").map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // scores go straight to the network

  // Puzzles: try the network, keep a copy, fall back to the copy when offline.
  if (url.pathname.includes("/puzzles/")) {
    e.respondWith((async () => {
      const cache = await caches.open("puzzles");
      try {
        const res = await fetch(e.request, { cache: "no-cache" });
        if (res.ok) cache.put(url.pathname, res.clone());
        return res;
      } catch {
        return (await cache.match(url.pathname)) || new Response("offline", { status: 503 });
      }
    })());
    return;
  }

  // App files: serve the saved copy right away, refresh it in the background.
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => null);
    return hit || (await net) || new Response("offline", { status: 503 });
  })());
});
