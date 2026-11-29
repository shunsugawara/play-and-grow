import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

function collectProductionFiles(rootDir) {
  const files = ["./index.html", "./manifest.json"];
  for (const dirName of ["assets", "css", "js"]) {
    const baseDir = path.join(rootDir, dirName);
    const walk = (currentDir) => {
      for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
        if (entry.name.startsWith(".")) continue;
        const full = path.join(currentDir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile()) {
          const rel = "./" + path.relative(rootDir, full).replaceAll("\\", "/");
          files.push(rel);
        }
      }
    };
    if (fs.existsSync(baseDir)) {
      walk(baseDir);
    }
  }
  return files.sort();
}

function loadServiceWorkerSandbox({
  fetchImpl,
  cacheEntries = new Map(),
  origin = "https://lumihop.example.com"
} = {}) {
  const listeners = new Map();
  let skipWaitingCount = 0;
  let clientsClaimCount = 0;
  const cacheStore = new Map(cacheEntries);
  const deletedCaches = [];
  const addedAllLists = [];

  const mockCache = {
    addAll: async (urls) => {
      addedAllLists.push([...urls]);
      for (const u of urls) {
        cacheStore.set(u, new Response(`cached:${u}`, { status: 200 }));
      }
    },
    put: async (req, res) => {
      const rawUrl = typeof req === "string" ? req : req.url;
      const pathname = new URL(rawUrl, `${origin}/`).pathname;
      const key = pathname === "/" ? "./" : "." + pathname;
      cacheStore.set(key, res);
    },
    match: async (req, opts = {}) => {
      const rawUrl = typeof req === "string" ? req : req.url;
      let hit;
      if (cacheStore.has(rawUrl)) {
        hit = cacheStore.get(rawUrl);
      } else {
        const parsed = new URL(rawUrl, `${origin}/`);
        const rel = "." + parsed.pathname;
        if (cacheStore.has(rel)) {
          hit = cacheStore.get(rel);
        } else if (opts.ignoreSearch) {
          for (const [k, v] of cacheStore.entries()) {
            if (k.split("?")[0] === rel) {
              hit = v;
              break;
            }
          }
        }
      }
      return hit ? hit.clone() : undefined;
    }
  };

  const sandbox = {
    URL,
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: fetchImpl || (async () => new Response("ok", { status: 200 })),
    caches: {
      open: async () => mockCache,
      keys: async () => ["lumihop-cache-v21", "lumihop-cache-v22"],
      delete: async (k) => {
        deletedCaches.push(k);
        return true;
      },
      match: (req, opts) => mockCache.match(req, opts)
    },
    self: {
      location: { origin },
      addEventListener: (type, fn) => listeners.set(type, fn),
      skipWaiting: () => {
        skipWaitingCount += 1;
      },
      clients: {
        claim: () => {
          clientsClaimCount += 1;
        }
      }
    }
  };

  const swCode = fs.readFileSync(path.join(ROOT_DIR, "sw.js"), "utf8");
  vm.runInNewContext(swCode, sandbox, { filename: "sw.js" });

  return {
    listeners,
    deletedCaches,
    addedAllLists,
    cacheStore,
    get skipWaitingCount() {
      return skipWaitingCount;
    },
    get clientsClaimCount() {
      return clientsClaimCount;
    }
  };
}

describe("PWA Cache Integrity, Manifest, Safe Area & Lie-Fi Resilience", () => {
  it("keeps sw.js PRECACHE_URLS 100% synced with all production files and updated to lumihop-cache-v22", () => {
    const swSource = fs.readFileSync(path.join(ROOT_DIR, "sw.js"), "utf8");
    const cacheNameMatch = swSource.match(new RegExp("const CACHE_NAME\\s*=\\s*\\x22([^\\x22]+)\\x22"));
    assert.ok(cacheNameMatch, "CACHE_NAME must be defined");
    assert.equal(cacheNameMatch[1], "lumihop-cache-v22");

    const arrayMatch = swSource.match(new RegExp("const PRECACHE_URLS\\s*=\\s*(\\x5b[\\s\\S]*?\\x5d);"));
    assert.ok(arrayMatch, "PRECACHE_URLS array must be defined");
    const precacheUrls = JSON.parse(arrayMatch[1]);

    assert.ok(precacheUrls.includes("./"), "PRECACHE_URLS must include ./");
    assert.equal(new Set(precacheUrls).size, precacheUrls.length, "PRECACHE_URLS must not contain duplicates");

    const actualFiles = collectProductionFiles(ROOT_DIR);
    const precacheFiles = precacheUrls.filter((u) => u !== "./").sort();
    assert.deepEqual(precacheFiles, actualFiles, "PRECACHE_URLS must match all production files 100%");
  });

  it("removes ?v=17 cache-buster queries from index.html, adds mobile/iOS meta tags & PNG apple-touch-icon, and sets updateViaCache:none", () => {
    const indexHtml = fs.readFileSync(path.join(ROOT_DIR, "index.html"), "utf8");
    const mainJs = fs.readFileSync(path.join(ROOT_DIR, "js/main.js"), "utf8");

    assert.equal(/\?v=\d+/.test(indexHtml), false, "index.html must not contain ?v= query strings");
    assert.ok(indexHtml.includes('<meta name="theme-color" content="#dff2ff">'));
    assert.ok(indexHtml.includes('<link rel="modulepreload" href="./js/main.js">'));
    assert.ok(indexHtml.includes('<link rel="modulepreload" href="./js/core/storage.js">'));
    assert.ok(indexHtml.includes('<link rel="modulepreload" href="./js/audio/synth.js">'));
    assert.ok(indexHtml.includes('<link rel="modulepreload" href="./js/ui/homeView.js">'));
    assert.ok(indexHtml.includes('viewport-fit=cover'));
    assert.ok(indexHtml.includes('name="apple-mobile-web-app-capable" content="yes"'));
    assert.ok(indexHtml.includes('name="mobile-web-app-capable" content="yes"'));
    assert.ok(indexHtml.includes('name="apple-mobile-web-app-title" content="LumiHop"'));
    assert.ok(indexHtml.includes('rel="apple-touch-icon"'));
    assert.ok(indexHtml.includes('href="./assets/icon-180.png"'));
    assert.equal(
      new RegExp("rel=\\x22apple-touch-icon\\x22[^>]*\\.svg").test(indexHtml),
      false,
      "apple-touch-icon must use PNG instead of SVG"
    );

    assert.ok(fs.existsSync(path.join(ROOT_DIR, "assets/icon-180.png")));
    assert.ok(
      new RegExp(
        "register\\(\\s*(?:\\x22|\\x27)\\./sw\\.js(?:\\x22|\\x27)\\s*,\\s*\\x7b\\s*updateViaCache:\\s*(?:\\x22|\\x27)none(?:\\x22|\\x27)\\s*\\x7d\\s*\\)"
      ).test(mainJs),
      "main.js must register sw.js with { updateViaCache: 'none' }"
    );
  });

  it("validates manifest.json structure, separated any/maskable icons, and asset existence", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "manifest.json"), "utf8"));
    assert.equal(manifest.id, "./");
    assert.equal(manifest.scope, "./");
    assert.equal(manifest.lang, "ja");
    assert.equal(manifest.start_url, "./index.html");
    assert.equal(manifest.display, "standalone");
    assert.equal(manifest.background_color, "#dff2ff");
    assert.equal(manifest.theme_color, "#dff2ff");
    assert.ok(manifest.name.includes("7つの知育ゲーム"));
    assert.ok(manifest.description.includes("書き順") && manifest.description.includes("音読") && manifest.description.includes("数感覚"));
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);

    for (const icon of manifest.icons) {
      assert.notEqual(icon.purpose, "any maskable", "icon purpose must separate any and maskable");
      assert.ok(icon.purpose === "any" || icon.purpose === "maskable");
      const relPath = icon.src.startsWith("./") ? icon.src.slice(2) : icon.src;
      assert.ok(fs.existsSync(path.join(ROOT_DIR, relPath)), `manifest icon missing: ${icon.src}`);
    }
    assert.ok(manifest.icons.some((i) => i.purpose === "any" && i.type === "image/png"));
    assert.ok(manifest.icons.some((i) => i.purpose === "maskable" && i.type === "image/png"));
  });

  it("enforces install precache -> skipWaiting order, Lie-Fi abort timeout, and navigate-only index.html fallback", async () => {
    // 1. install 順序検証: addAll 完了まで skipWaiting() が呼ばれない
    let resolveAddAll;
    const waitPromises1 = [];
    const swInstallListeners = new Map();
    let skipCount = 0;
    const swInstallSandbox = {
      URL,
      Response,
      AbortController,
      setTimeout,
      clearTimeout,
      fetch: async () => new Response("ok", { status: 200 }),
      caches: {
        open: async () => ({
          addAll: () => new Promise((res) => { resolveAddAll = res; })
        }),
        keys: async () => ["lumihop-cache-v20", "lumihop-cache-v21"],
        delete: async () => true,
        match: async () => undefined
      },
      self: {
        location: { origin: "https://lumihop.example.com" },
        addEventListener: (t, fn) => swInstallListeners.set(t, fn),
        skipWaiting: () => { skipCount += 1; },
        clients: { claim: () => {} }
      }
    };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT_DIR, "sw.js"), "utf8"), swInstallSandbox);
    swInstallListeners.get("install")({ waitUntil: (p) => waitPromises1.push(p) });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(skipCount, 0, "skipWaiting must not run before addAll completes");
    resolveAddAll();
    await Promise.all(waitPromises1);
    assert.equal(skipCount, 1, "skipWaiting must run inside waitUntil after addAll completes");

    // 2. activate で旧キャッシュが削除され clients.claim() が呼ばれる
    const sw1 = loadServiceWorkerSandbox();
    const waitPromises2 = [];
    sw1.listeners.get("activate")({ waitUntil: (p) => waitPromises2.push(p) });
    await Promise.all(waitPromises2);
    assert.deepEqual(sw1.deletedCaches, ["lumihop-cache-v21"]);
    assert.equal(sw1.clientsClaimCount, 1);

    // 3. fetch: 他オリジン & POST はインターセプトしない
    let responded = false;
    sw1.listeners.get("fetch")({
      request: { method: "POST", url: "https://lumihop.example.com/api", mode: "cors" },
      respondWith: () => { responded = true; }
    });
    sw1.listeners.get("fetch")({
      request: { method: "GET", url: "https://other.example.com/lib.js", mode: "cors" },
      respondWith: () => { responded = true; }
    });
    assert.equal(responded, false);

    // 4. Lie-Fi (応答なし + AbortSignal) でタイムアウト後にキャッシュへフォールバック & 非navigateミスでHTMLを返さない
    let abortedSeen = false;
    const swLieFi = loadServiceWorkerSandbox({
      cacheEntries: new Map([
        ["./index.html", new Response("<html>LumiHop</html>", { status: 200, headers: { "Content-Type": "text/html" } })],
        ["./js/main.js", new Response("export class App {}", { status: 200, headers: { "Content-Type": "application/javascript" } })]
      ]),
      fetchImpl: (_req, opts) =>
        new Promise((_resolve, reject) => {
          opts?.signal?.addEventListener("abort", () => {
            abortedSeen = true;
            reject(new Error("AbortError"));
          });
        })
    });

    let navPromise;
    swLieFi.listeners.get("fetch")({
      request: { method: "GET", url: "https://lumihop.example.com/unknown-route", mode: "navigate" },
      respondWith: (p) => { navPromise = p; }
    });
    const navRes = await navPromise;
    assert.equal(abortedSeen, true, "Lie-Fi fetch must abort after timeout");
    assert.equal(await navRes.text(), "<html>LumiHop</html>");

    // 5. JS/CSS キャッシュミス時に ./index.html を誤返却しないこと（オフライン即拒否環境）
    const swOffline = loadServiceWorkerSandbox({
      cacheEntries: new Map([
        ["./index.html", new Response("<html>LumiHop</html>", { status: 200, headers: { "Content-Type": "text/html" } })]
      ]),
      fetchImpl: async () => {
        throw new Error("NetworkError");
      }
    });
    let jsMissPromise;
    swOffline.listeners.get("fetch")({
      request: { method: "GET", url: "https://lumihop.example.com/js/missing.js", mode: "cors" },
      respondWith: (p) => { jsMissPromise = p; }
    });
    const jsMissRes = await jsMissPromise;
    assert.equal(jsMissRes.status, 504);
    assert.equal(await jsMissRes.text(), "");
  });

  it("defines 4-side safe-area-inset tokens and applies them + 100vh fallbacks in css/style.css", () => {
    const tokensCss = fs.readFileSync(path.join(ROOT_DIR, "css/tokens.css"), "utf8");
    const styleCss = fs.readFileSync(path.join(ROOT_DIR, "css/style.css"), "utf8");

    for (const v of ["--safe-top", "--safe-bottom", "--safe-left", "--safe-right"]) {
      assert.ok(tokensCss.includes(v), `tokens.css missing ${v}`);
    }
    assert.ok(tokensCss.includes("env(safe-area-inset-left, 0px)"));
    assert.ok(tokensCss.includes("env(safe-area-inset-right, 0px)"));

    for (const selector of [".screen", "#screen-game.screen.active", ".game-hud", ".overlay-backdrop", ".collection-action-bar"]) {
      const idx = styleCss.indexOf(selector);
      assert.ok(idx >= 0, `style.css missing ${selector}`);
      const block = styleCss.slice(idx, styleCss.indexOf("\x7d", idx));
      assert.ok(block.includes("--safe-left"), `${selector} must apply --safe-left`);
      assert.ok(block.includes("--safe-right"), `${selector} must apply --safe-right`);
    }

    assert.ok(styleCss.includes("min-height: 100vh;\n  min-height: 100dvh;"));
    assert.ok(styleCss.includes("height: 100vh;\n  height: 100dvh;"));
    assert.ok(styleCss.includes("max-height: 90vh;\n  max-height: 90dvh;"));
    assert.ok(styleCss.includes("max-height: 88vh;\n  max-height: 88dvh;"));
  });

  it("defends against 5xx server errors and captive-portal HTML poisoning while serving static assets Cache-First + SWR", async () => {
    // 1. オリジンが 503 を返した場合、navigate も JS も 503 を素通し・キャッシュせずキャッシュへフォールバックする
    const sw503 = loadServiceWorkerSandbox({
      cacheEntries: new Map([
        ["./index.html", new Response("<html>cached-home</html>", { status: 200, headers: { "Content-Type": "text/html" } })],
        ["./js/main.js", new Response("export const v = 1;", { status: 200, headers: { "Content-Type": "application/javascript" } })]
      ]),
      fetchImpl: async () => new Response("Service Unavailable", { status: 503, headers: { "Content-Type": "text/html" } })
    });

    let nav503Promise;
    sw503.listeners.get("fetch")({
      request: { method: "GET", url: "https://lumihop.example.com/index.html", mode: "navigate" },
      respondWith: (p) => { nav503Promise = p; }
    });
    const nav503Res = await nav503Promise;
    assert.equal(nav503Res.status, 200);
    assert.equal(await nav503Res.text(), "<html>cached-home</html>");

    // 2. キャプティブポータルが .js / .css / .json に HTTP 200 text/html を返しても拒否・キャッシュ非汚染
    const portalBgPromises = [];
    const swPortal = loadServiceWorkerSandbox({
      cacheEntries: new Map([
        ["./js/main.js", new Response("export const good = true;", { status: 200, headers: { "Content-Type": "application/javascript" } })]
      ]),
      fetchImpl: async () =>
        new Response("<html><body>Wi-Fi Login</body></html>", {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" }
        })
    });

    // キャッシュ済み JS は即座に返却され、裏の再検証でも HTML で上書きされない
    let jsHitPromise;
    swPortal.listeners.get("fetch")({
      request: { method: "GET", url: "https://lumihop.example.com/js/main.js", mode: "cors" },
      respondWith: (p) => { jsHitPromise = p; },
      waitUntil: (p) => portalBgPromises.push(p)
    });
    const jsHitRes = await jsHitPromise;
    await Promise.all(portalBgPromises);
    assert.equal(jsHitRes.status, 200);
    assert.equal(await jsHitRes.text(), "export const good = true;");
    const cachedAfterPortal = await swPortal.cacheStore.get("./js/main.js").clone().text();
    assert.equal(cachedAfterPortal, "export const good = true;", "captive portal HTML must not overwrite cached JS");

    // キャッシュミスの .css / .json に 200 text/html が返った場合は 504 へフォールバックしキャッシュ保存しない
    for (const assetPath of ["/css/new.css", "/manifest.json"]) {
      let missPromise;
      swPortal.listeners.get("fetch")({
        request: { method: "GET", url: `https://lumihop.example.com${assetPath}`, mode: "cors" },
        respondWith: (p) => { missPromise = p; }
      });
      const missRes = await missPromise;
      assert.equal(missRes.status, 504, `${assetPath} captive portal HTML must fall back to 504`);
      assert.equal(swPortal.cacheStore.has("." + assetPath), false, `${assetPath} must not be cached with text/html`);
    }

    // 3. 静的アセット Cache-First + SWR: Lie-Fi でも即応答し、正常な JS 応答時は裏でキャッシュ更新
    let resolveSwrFetch;
    const swrBgPromises = [];
    const swSwr = loadServiceWorkerSandbox({
      cacheEntries: new Map([
        ["./js/core/dda.js", new Response("export const ver = 1;", { status: 200, headers: { "Content-Type": "application/javascript" } })]
      ]),
      fetchImpl: () =>
        new Promise((resolve) => {
          resolveSwrFetch = resolve;
        })
    });

    let swrPromise;
    swSwr.listeners.get("fetch")({
      request: { method: "GET", url: "https://lumihop.example.com/js/core/dda.js", mode: "cors" },
      respondWith: (p) => { swrPromise = p; },
      waitUntil: (p) => swrBgPromises.push(p)
    });
    const immediateRes = await swrPromise;
    assert.equal(await immediateRes.text(), "export const ver = 1;", "cached asset must return immediately without waiting for network");

    resolveSwrFetch(
      new Response("export const ver = 2;", {
        status: 200,
        headers: { "Content-Type": "application/javascript; charset=utf-8" }
      })
    );
    await Promise.all(swrBgPromises);
    const updatedCached = await swSwr.cacheStore.get("./js/core/dda.js").clone().text();
    assert.equal(updatedCached, "export const ver = 2;", "valid background revalidation must update cache");
  });

  it("synchronizes meta[name='theme-color'] per screen and defers SW update reloads safely until home", async () => {
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevLocalStorage = globalThis.localStorage;
    const prevNavigator = globalThis.navigator;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCancelRaf = globalThis.cancelAnimationFrame;

    const createMiniEl = (tag = "div", { hidden = false } = {}) => {
      const classes = new Set();
      const attrs = new Map();
      const listeners = new Map();
      const el = {
        tagName: tag.toUpperCase(),
        hidden,
        innerHTML: "",
        textContent: "",
        style: { setProperty: () => {} },
        dataset: {},
        children: [],
        classList: {
          add: (...c) => c.forEach((x) => classes.add(x)),
          remove: (...c) => c.forEach((x) => classes.delete(x)),
          toggle: (x, force) => {
            if (force === undefined) {
              if (classes.has(x)) classes.delete(x);
              else classes.add(x);
            } else if (force) {
              classes.add(x);
            } else {
              classes.delete(x);
            }
          },
          contains: (x) => classes.has(x)
        },
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
        addEventListener: (t, fn) => {
          if (!listeners.has(t)) listeners.set(t, []);
          listeners.get(t).push(fn);
        },
        removeEventListener: (t, fn) => {
          const arr = listeners.get(t) || [];
          listeners.set(t, arr.filter((f) => f !== fn));
        },
        appendChild: (c) => {
          el.children.push(c);
          return c;
        },
        querySelector: () => null,
        querySelectorAll: () => []
      };
      return el;
    };

    try {
      const ids = new Map();
      for (const id of [
        "screen-home", "screen-game", "screen-collection",
        "game-canvas", "hud-progress", "hud-combo",
        "btn-sound", "btn-game-sound", "sound-toast",
        "btn-hero-mascot", "home-total-stars", "home-creature-count",
        "home-mascot-bond-pill", "home-badge-pill", "profile-bar",
        "home-egg-icon", "home-egg-remaining", "home-egg-dots", "home-collection-new-dot",
        "home-rest-banner", "btn-home-rest-open", "game-cards",
        "daily-mission-bar", "daily-mission-progress", "daily-mission-slots",
        "daily-streak-pill", "daily-streak-count", "daily-streak-crown",
        "collection-grid", "collection-count-badge", "collection-hint-banner",
        "collection-action-bar", "collection-action-name",
        "btn-collection-favorite", "btn-collection-detail", "btn-collection-back",
        "collection-badges-count", "collection-badges-grid",
        "btn-parent-hold", "parent-hold-ring"
      ]) {
        ids.set(id, createMiniEl("div"));
      }
      for (const overlayId of ["overlay-result", "overlay-rest", "overlay-parent", "overlay-creature"]) {
        ids.set(overlayId, createMiniEl("div", { hidden: true }));
      }
      ids.get("screen-home").classList.add("active");

      const metaThemeEl = createMiniEl("meta");
      metaThemeEl.setAttribute("content", "#dff2ff");
      const docListeners = new Map();
      const swListeners = new Map();
      let reloadCount = 0;
      let updateCallCount = 0;

      const mockReg = {
        update: async () => {
          updateCallCount += 1;
        }
      };

      globalThis.window = {
        location: {
          protocol: "https:",
          reload: () => {
            reloadCount += 1;
          }
        },
        addEventListener: () => {},
        removeEventListener: () => {}
      };
      globalThis.document = {
        visibilityState: "visible",
        documentElement: { dataset: {} },
        getElementById: (id) => ids.get(id) || null,
        querySelector: (sel) => (sel === 'meta[name="theme-color"]' ? metaThemeEl : null),
        querySelectorAll: () => [],
        createElement: (tag) => createMiniEl(tag),
        addEventListener: (t, fn) => {
          if (!docListeners.has(t)) docListeners.set(t, []);
          docListeners.get(t).push(fn);
        },
        removeEventListener: (t, fn) => {
          const arr = docListeners.get(t) || [];
          docListeners.set(t, arr.filter((f) => f !== fn));
        }
      };
      const storageMap = new Map();
      globalThis.localStorage = {
        getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
        setItem: (k, v) => storageMap.set(k, String(v)),
        removeItem: (k) => storageMap.delete(k)
      };
      Object.defineProperty(globalThis, "navigator", {
        value: {
          serviceWorker: {
            controller: null,
            register: async () => mockReg,
            addEventListener: (t, fn) => {
              if (!swListeners.has(t)) swListeners.set(t, []);
              swListeners.get(t).push(fn);
            },
            removeEventListener: (t, fn) => {
              const arr = swListeners.get(t) || [];
              swListeners.set(t, arr.filter((f) => f !== fn));
            }
          }
        },
        configurable: true
      });
      globalThis.requestAnimationFrame = () => 1;
      globalThis.cancelAnimationFrame = () => {};

      const { App } = await import("../js/main.js");
      const app = new App();
      await new Promise((r) => setTimeout(r, 0));

      // 1. theme-color: game画面で #090d24、ホーム復帰で時間帯テーマ色へ戻る
      app.showScreen("game");
      assert.equal(metaThemeEl.getAttribute("content"), "#090d24");
      app.homeView.syncTimeOfDayTheme(new Date(2026, 10, 29, 12, 0));
      assert.equal(metaThemeEl.getAttribute("content"), "#090d24", "game screen must keep #090d24 even when time sync runs");

      app.showScreen("home");
      assert.notEqual(metaThemeEl.getAttribute("content"), "#090d24");
      assert.equal(metaThemeEl.getAttribute("content"), app.homeView.syncTimeOfDayTheme().themeColor);

      // 2. visibilitychange 復帰時の reg.update() は30分でスロットルされる
      app._lastSwUpdateCheckAt = Date.now();
      for (const fn of docListeners.get("visibilitychange") || []) fn();
      assert.equal(updateCallCount, 0, "reg.update must be throttled within 30 minutes");

      app._lastSwUpdateCheckAt = Date.now() - 31 * 60 * 1000;
      for (const fn of docListeners.get("visibilitychange") || []) fn();
      assert.equal(updateCallCount, 1, "reg.update must run after 30+ minutes on visible");

      // 3. 初回登録時の controllerchange (hadController=false) ではリロードしない
      for (const fn of swListeners.get("controllerchange") || []) fn();
      assert.equal(reloadCount, 0);
      assert.equal(app._pendingSwReload, false);

      // 4. ゲーム中・オーバーレイ表示中の controllerchange は保留し、安全にホーム復帰後リロードする
      app.showScreen("game");
      app.activeGameId = "starStep";
      for (const fn of swListeners.get("controllerchange") || []) fn();
      assert.equal(reloadCount, 0, "must not reload during active game");
      assert.equal(app._pendingSwReload, true);

      // リザルトオーバーレイが開いたままではホーム遷移してもリロードしない
      app.activeGameId = null;
      ids.get("overlay-result").hidden = false;
      app.showScreen("home");
      assert.equal(reloadCount, 0, "must not reload while overlay-result is open");
      assert.equal(app._pendingSwReload, true);

      // 全オーバーレイが閉じた安全状態でホームへ遷移したらリロード実行
      ids.get("overlay-result").hidden = true;
      app.showScreen("home");
      assert.equal(reloadCount, 1, "must reload when returning to home with all overlays closed");
      assert.equal(app._pendingSwReload, false);

      app.destroy();
    } finally {
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.localStorage = prevLocalStorage;
      Object.defineProperty(globalThis, "navigator", { value: prevNavigator, configurable: true });
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCancelRaf;
    }
  });
});
