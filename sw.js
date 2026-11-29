/**
 * LumiHop オフライン対応 Service Worker
 * - ナビゲーション(HTML): 1200ms タイムアウト付き Network-First + 安全フォールバック
 * - 静的アセット(JS/CSS/画像/JSON): Cache-First + バックグラウンド再検証(SWR)
 * - 厳格なステータス/MIME検証により 5xx 素通しとキャプティブポータル HTML 汚染を防止
 */
const CACHE_NAME = "lumihop-cache-v22";
const NAVIGATE_TIMEOUT_MS = 1200;
const ASSET_TIMEOUT_MS = 1500;

const JS_MIME_TYPES = new Set([
  "application/javascript",
  "text/javascript",
  "application/x-javascript",
  "application/ecmascript",
  "text/ecmascript"
]);

const JSON_MIME_TYPES = new Set([
  "application/json",
  "application/manifest+json",
  "text/json"
]);

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./assets/icon.svg",
  "./assets/icon-180.png",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/icon-maskable-512.png",
  "./css/tokens.css",
  "./css/style.css",
  "./js/main.js",
  "./js/core/dda.js",
  "./js/core/storage.js",
  "./js/core/gameLoop.js",
  "./js/core/particles.js",
  "./js/core/lumiRenderer.js",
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

function fetchWithTimeout(request, timeoutMs = NAVIGATE_TIMEOUT_MS) {
  if (typeof AbortController !== "function") {
    return fetch(request, { cache: "no-cache" });
  }
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, { cache: "no-cache", signal: controller.signal })
    .finally(() => {
      clearTimeout(timerId);
    });
}

function isValidAssetResponse(request, res) {
  if (!res || !res.ok || res.status !== 200) return false;
  if (res.type && res.type !== "basic" && res.type !== "default") return false;

  const contentType = (res.headers?.get?.("content-type") || "")
    .toLowerCase()
    .split(";")[0]
    .trim();

  let pathname = "";
  try {
    pathname = new URL(request.url, self.location.origin).pathname.toLowerCase();
  } catch (_) {
    return false;
  }

  if (request.mode === "navigate" || pathname.endsWith("/") || pathname.endsWith(".html") || pathname.endsWith(".htm")) {
    return contentType === "text/html" || contentType === "application/xhtml+xml";
  }
  if (pathname.endsWith(".js") || pathname.endsWith(".mjs")) {
    return JS_MIME_TYPES.has(contentType);
  }
  if (pathname.endsWith(".css")) {
    return contentType === "text/css";
  }
  if (pathname.endsWith(".json")) {
    return JSON_MIME_TYPES.has(contentType);
  }
  if (pathname.endsWith(".svg")) {
    return contentType === "image/svg+xml";
  }
  if (pathname.endsWith(".png")) {
    return contentType === "image/png";
  }
  if (
    pathname.endsWith(".jpg") ||
    pathname.endsWith(".jpeg") ||
    pathname.endsWith(".webp") ||
    pathname.endsWith(".gif") ||
    pathname.endsWith(".ico")
  ) {
    return contentType.startsWith("image/");
  }
  return contentType !== "text/html" && contentType !== "application/xhtml+xml";
}

function offlineFallback(request) {
  return caches.match(request, { ignoreSearch: true }).then((cached) => {
    if (cached) return cached;
    if (request.mode === "navigate") {
      return caches.match("./index.html").then(
        (doc) => doc || new Response("", { status: 504, statusText: "Offline" })
      );
    }
    // JS/CSS/画像などのキャッシュミス時に index.html を返すと MIME エラーになるため 504 を返す
    return new Response("", { status: 504, statusText: "Offline" });
  });
}

function cacheIfValid(request, res) {
  if (!isValidAssetResponse(request, res)) return Promise.resolve(false);
  const copy = res.clone();
  return caches
    .open(CACHE_NAME)
    .then((cache) => cache.put(request, copy))
    .then(() => true)
    .catch(() => false);
}

function handleNavigateRequest(request) {
  return fetchWithTimeout(request, NAVIGATE_TIMEOUT_MS)
    .then((res) => {
      if (!isValidAssetResponse(request, res)) {
        return offlineFallback(request);
      }
      cacheIfValid(request, res);
      return res;
    })
    .catch(() => offlineFallback(request));
}

function revalidateAsset(request) {
  return fetchWithTimeout(request, ASSET_TIMEOUT_MS)
    .then((res) => cacheIfValid(request, res))
    .catch(() => false);
}

function handleAssetRequest(event) {
  const request = event.request;
  return caches.match(request, { ignoreSearch: true }).then((cached) => {
    if (cached) {
      const revalidatePromise = revalidateAsset(request);
      if (typeof event.waitUntil === "function") {
        event.waitUntil(revalidatePromise);
      }
      return cached;
    }

    return fetchWithTimeout(request, ASSET_TIMEOUT_MS)
      .then((res) => {
        if (!isValidAssetResponse(request, res)) {
          return offlineFallback(request);
        }
        cacheIfValid(request, res);
        return res;
      })
      .catch(() => offlineFallback(request));
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  let reqUrl;
  try {
    reqUrl = new URL(event.request.url);
  } catch (_) {
    return;
  }
  if (reqUrl.origin !== self.location.origin) return;

  if (event.request.mode === "navigate") {
    event.respondWith(handleNavigateRequest(event.request));
    return;
  }

  event.respondWith(handleAssetRequest(event));
});
