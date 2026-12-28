// Offline support. Network-first for the app's own files (so updates arrive as soon
// as you're online), falling back to the cached copy when offline. Never touches
// other origins.
const CACHE = "sudoku-trainer-v11";
const FILES = [
  "./", "index.html", "manifest.webmanifest", "icon.svg",
  "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png",
  "css/style.css", "js/boot.js",
  "fonts/besley.woff2", "fonts/hanken-grotesk.woff2", "fonts/overpass.woff2", "fonts/libre-caslon-display.woff2",
  "fonts/libre-caslon-text-400.woff2", "fonts/libre-caslon-text-400i.woff2", "fonts/libre-caslon-text-700.woff2",
  "data/bundled.json", "data/technique-bank.json",
  "js/app/main.js", "js/app/dom.js", "js/app/storage.js", "js/app/library.js", "js/app/worker.js",
  "js/app/game.js", "js/app/boardview.js", "js/app/content.js", "js/app/variantlayer.js", "js/app/extras.js", "js/app/cloud.js", "js/app/mastery.js", "js/app/theme.js",
  "cryptic/", "cryptic/index.html", "cryptic/css/style.css", "cryptic/js/app.js", "cryptic/js/clues.js", "cryptic/data/clues.json", "cryptic/icon.svg",
  "js/core/index.js", "js/core/geo.js", "js/core/board.js", "js/core/brute.js", "js/core/state.js",
  "js/core/technique.js", "js/core/techniques.js", "js/core/solver.js", "js/core/generator.js",
  "js/core/hint.js", "js/core/drill.js", "js/core/transform.js", "js/core/variants.js", "js/core/vsolver.js",
];

// Cached if present; the app works without them.
const OPTIONAL = ["data/variant-bank.json"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES).then(() => Promise.all(OPTIONAL.map((f) => c.add(f).catch(() => {})))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  // One cached copy per file: "?t=…" cache-busters (the bank refresh) don't each add another.
  const key = url.origin + url.pathname;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req, { cache: "no-cache" });
      if (res.ok) cache.put(key, res.clone());
      return res;
    } catch {
      return (await cache.match(req, { ignoreSearch: true })) ?? (await cache.match("index.html")) ?? Response.error();
    }
  })());
});
