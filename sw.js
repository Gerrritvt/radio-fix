// Bewaart alleen de app zelf offline; de radiostream gaat altijd live.
const CACHE = "radiofix-v6";
const FILES = ["./", "index.html", "style.css?v=6", "app.js?v=6", "config.js?v=6", "jingles.js?v=6", "detector-core.js?v=6", "detector-worklet.js?v=6", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("radiofix-v") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // stream en NPO-info nooit cachen
  // Eerst online (nieuwste versie), offline terugvallen op cache.
  e.respondWith(
    fetch(e.request, { cache: "no-cache" })
      .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request))
  );
});
