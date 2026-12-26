// Bewaart alleen de app zelf offline; de radiostream gaat altijd live.
// Ruimt ook de caches van de oude versie in stabiel/ op (verwijderd in v10).
const CACHE = "radiofix-v20";
const FILES = ["./", "index.html", "style.css?v=20", "app.js?v=20", "config.js?v=20", "jingles.js?v=20", "verhalen.js?v=20", "feest.js?v=20", "top2000.js?v=20", "speler.js?v=20", "lib/mpg123-decoder.min.js?v=20", "detector-core.js?v=20", "detector-worklet.js?v=20", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => (k.startsWith("radiofix-v") && k !== CACHE) || k.startsWith("radiofix-stabiel-")).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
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
