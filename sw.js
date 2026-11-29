/**
 * LumiHop オフライン対応 Service Worker（Network-First + Cache Fallback）
 * オンライン時は最新デザイン・修正を即反映し、オフライン時はキャッシュから100%起動する。
 */
const CACHE_NAME = "lumihop-cache-v13";

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./assets/icon.svg",
  "./css/tokens.css",
  "./css/style.css",
  "./js/main.js",
  "./js/core/dda.js",
  "./js/core/storage.js",
  "./js/core/gameLoop.js",
  "./js/core/particles.js",
  "./js/core/creatures.js",
  "./js/audio/synth.js",
  "./js/games/starStepLogic.js",
  "./js/games/starStep.js",
  "./js/games/spinGateLogic.js",
  "./js/games/spinGate.js",
  "./js/games/orbitCatchLogic.js",
  "./js/games/orbitCatch.js",
  "./js/games/traceLogic.js",
  "./js/games/glyphData.js",
  "./js/games/traceRhythm.js",
  "./js/games/readHopLogic.js",
  "./js/games/readHop.js",
  "./js/games/numBeamLogic.js",
  "./js/games/numBeam.js",
  "./js/ui/homeView.js",
  "./js/ui/collectionView.js",
  "./js/ui/parentDashboard.js",
  "./js/ui/visualFeedback.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    fetch(event.request, { cache: "no-cache" })
      .then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }).then((cached) => cached || caches.match("./index.html")))
  );
});
