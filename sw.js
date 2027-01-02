// Bewaart alleen de app zelf offline; de radiostream gaat altijd live.
// Ruimt ook de caches van de oude versie in stabiel/ op (verwijderd in v10).
const CACHE = "radiofix-v23";
const FILES = ["./", "index.html", "style.css?v=23", "app.js?v=23", "config.js?v=23", "jingles.js?v=23", "verhalen.js?v=23", "feest.js?v=23", "top2000.js?v=23", "speler.js?v=23", "vergelijk.js?v=23", "lib/mpg123-decoder.min.js?v=23", "detector-core.js?v=23", "detector-worklet.js?v=23", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png"];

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
