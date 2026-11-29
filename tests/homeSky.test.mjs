import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HomeView, getGameCardIconSVG } from "../js/ui/homeView.js";
import { StorageManager } from "../js/core/storage.js";
import { SoundSynth } from "../js/audio/synth.js";
import { App } from "../js/main.js";
import { registerHomeSkyTests } from "./homeSky.suite.mjs";

registerHomeSkyTests({ describe, it, assert });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

function createMockElement(tag = "div") {
  const listeners = new Map();
  const classes = new Set();
  const children = [];
  const attributes = new Map();
  let classNameStr = "";
  let innerHtmlStr = "";
  const syncFromClassName = (str) => {
    classNameStr = String(str || "");
    classes.clear();
    for (const token of classNameStr.split(/\s+/)) {
      if (token) classes.add(token);
    }
  };
  const syncToClassName = () => {
    classNameStr = [...classes].join(" ");
  };
  const el = {
    tagName: tag.toUpperCase(),
    get className() {
      return classNameStr;
    },
    set className(val) {
      syncFromClassName(val);
    },
    get innerHTML() {
      return innerHtmlStr;
    },
    set innerHTML(val) {
      innerHtmlStr = String(val ?? "");
      if (innerHtmlStr === "") {
        for (const c of children) c.parentNode = null;
        children.length = 0;
      }
    },
    textContent: "",
    hidden: false,
    dataset: {},
    style: { setProperty: () => {} },
    children,
    attributes,
    setAttribute: (k, v) => attributes.set(k, String(v)),
    getAttribute: (k) => attributes.get(k) ?? null,
    classList: {
      add: (...c) => {
        c.forEach((x) => { if (x) classes.add(x); });
        syncToClassName();
      },
      remove: (...c) => {
        c.forEach((x) => classes.delete(x));
        syncToClassName();
      },
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
        syncToClassName();
      },
      contains: (c) => classes.has(c)
    },
    appendChild: (child) => {
      child.parentNode = el;
      children.push(child);
      return child;
    },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener: (type, fn) => {
      const list = listeners.get(type) || [];
      listeners.set(type, list.filter((f) => f !== fn));
    },
    dispatch: (type, ev = {}) => {
      for (const fn of listeners.get(type) || []) fn({ currentTarget: el, ...ev });
    }
  };
  return el;
}

function createMemoryStorage() {
  const map = new Map();
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  };
  return new StorageManager();
}

function createHomeDomIds() {
  return new Map([
    ["btn-hero-mascot", createMockElement("button")],
    ["profile-bar", createMockElement("div")],
    ["home-egg-icon", createMockElement("div")],
    ["home-egg-remaining", createMockElement("span")],
    ["home-egg-dots", createMockElement("div")],
    ["home-total-stars", createMockElement("span")],
    ["home-creature-count", createMockElement("span")],
    ["game-cards", createMockElement("div")],
    ["btn-open-collection", createMockElement("button")]
  ]);
}

describe("Home Dynamic Sky & Time-of-Day Theme", () => {
  it("builds sky decor once and syncs timeOfDay, theme-color, and hero greeting", () => {
    const prevDocument = globalThis.document;
    const prevLocalStorage = globalThis.localStorage;
    try {
      const ids = createHomeDomIds();
      const decorEl = createMockElement("div");
      const metaThemeEl = createMockElement("meta");
      const heroHeadingEl = createMockElement("h1");
      const docListeners = new Map();

      globalThis.document = {
        visibilityState: "visible",
        documentElement: { dataset: {} },
        getElementById: (id) => ids.get(id) || null,
        querySelector: (sel) => {
          if (sel === ".home-bg-decor") return decorEl;
          if (sel === 'meta[name="theme-color"]') return metaThemeEl;
          if (sel === ".hero-heading") return heroHeadingEl;
          return null;
        },
        createElement: (tag) => createMockElement(tag),
        addEventListener: (type, fn) => {
          if (!docListeners.has(type)) docListeners.set(type, []);
          docListeners.get(type).push(fn);
        },
        removeEventListener: (type, fn) => {
          const list = docListeners.get(type) || [];
          docListeners.set(type, list.filter((f) => f !== fn));
        }
      };

      const storage = createMemoryStorage();
      const synth = new SoundSynth(true);
      const view = new HomeView({
        storage,
        synth,
        onSelectGame: () => {},
        onOpenCollection: () => {},
        onProfileChanged: () => {}
      });

      // 星14個 + 天体 + 雲4個が1回だけ生成される
      assert.equal(decorEl.dataset.skyInit, "1");
      assert.equal(decorEl.children.length, 3);
      const [starsWrap, celestial, cloudsWrap] = decorEl.children;
      assert.equal(starsWrap.className, "sky-stars");
      assert.equal(starsWrap.children.length, 14);
      assert.equal(starsWrap.children.filter((s) => s.className.includes("is-spark")).length, 6);
      assert.equal(starsWrap.children.filter((s) => s.className.includes("is-dot")).length, 8);
      assert.ok(starsWrap.children.some((s) => s.className.includes("is-first-star")));

      assert.equal(celestial.className, "sky-celestial");
      assert.ok(celestial.innerHTML.includes("sky-sun-orb"));
      assert.ok(celestial.innerHTML.includes("sky-moon-orb"));

      assert.equal(cloudsWrap.className, "sky-clouds");
      assert.equal(cloudsWrap.children.length, 4);

      // render() 再実行でも重複生成しない
      view.render();
      view.render();
      assert.equal(decorEl.children.length, 3);

      // 各時間帯への同期検証
      const morning = view.syncTimeOfDayTheme(new Date(2026, 10, 29, 7, 30));
      assert.equal(globalThis.document.documentElement.dataset.timeOfDay, "morning");
      assert.equal(metaThemeEl.getAttribute("content"), morning.themeColor);
      assert.equal(heroHeadingEl.textContent, morning.greeting);

      const evening = view.syncTimeOfDayTheme(new Date(2026, 10, 29, 17, 30));
      assert.equal(globalThis.document.documentElement.dataset.timeOfDay, "evening");
      assert.equal(metaThemeEl.getAttribute("content"), evening.themeColor);
      assert.equal(heroHeadingEl.textContent, evening.greeting);

      const night = view.syncTimeOfDayTheme(new Date(2026, 10, 29, 22, 0));
      assert.equal(globalThis.document.documentElement.dataset.timeOfDay, "night");
      assert.equal(metaThemeEl.getAttribute("content"), night.themeColor);
      assert.equal(heroHeadingEl.textContent, night.greeting);

      // visibilitychange で再同期され、destroy() でクリーンアップされる
      globalThis.document.documentElement.dataset.timeOfDay = "stale";
      for (const fn of docListeners.get("visibilitychange") || []) fn();
      assert.notEqual(globalThis.document.documentElement.dataset.timeOfDay, "stale");

      view.destroy();
      assert.equal((docListeners.get("visibilitychange") || []).length, 0);
    } finally {
      globalThis.document = prevDocument;
      globalThis.localStorage = prevLocalStorage;
    }
  });

  it("remains safe when document.querySelector and documentElement are undefined (lifecycle mock compat)", () => {
    const prevDocument = globalThis.document;
    const prevLocalStorage = globalThis.localStorage;
    try {
      const ids = createHomeDomIds();
      globalThis.document = {
        getElementById: (id) => ids.get(id) || null,
        createElement: (tag) => createMockElement(tag),
        addEventListener: () => {}
      };
      const storage = createMemoryStorage();
      const synth = new SoundSynth(true);

      const view = new HomeView({
        storage,
        synth,
        onSelectGame: () => {},
        onOpenCollection: () => {},
        onProfileChanged: () => {}
      });
      view.render();
      const theme = view.syncTimeOfDayTheme(new Date(2026, 10, 29, 20, 0));
      assert.equal(theme.id, "night");
      view.destroy();
    } finally {
      globalThis.document = prevDocument;
      globalThis.localStorage = prevLocalStorage;
    }
  });

  it("defines all 4 time-of-day CSS tokens, reduced-motion, game hiding, and sky-ink protection", () => {
    const tokensCss = fs.readFileSync(path.join(ROOT_DIR, "css/tokens.css"), "utf8");
    const styleCss = fs.readFileSync(path.join(ROOT_DIR, "css/style.css"), "utf8");
    const swJs = fs.readFileSync(path.join(ROOT_DIR, "sw.js"), "utf8");

    for (const tod of ["morning", "day", "evening", "night"]) {
      assert.ok(tokensCss.includes(`[data-time-of-day="${tod}"]`), `tokens.css missing ${tod}`);
    }
    assert.ok(tokensCss.includes("--home-ink-on-sky"));
    assert.ok(tokensCss.includes("--sky-cloud-bg"));
    assert.ok(tokensCss.includes("--sky-star-opacity"));
    assert.ok(tokensCss.includes("--sky-celestial-bg"));

    assert.ok(styleCss.includes("var(--home-ink-on-sky"));
    assert.ok(styleCss.includes("@keyframes cloudDrift"));
    assert.ok(styleCss.includes("@keyframes starTwinkle"));
    assert.ok(styleCss.includes("@media (prefers-reduced-motion: reduce)"));
    assert.ok(styleCss.includes('html[data-screen="game"] .home-bg-decor'));
    assert.ok(!swJs.includes('"lumihop-cache-v14"'));
  });
});

describe("Daily Adventure Bar & Celebration Flow", () => {
  function createRichMockElement(tag = "div") {
    const el = createMockElement(tag);
    const origDispatch = el.dispatch;
    el.parentNode = null;
    el.disabled = false;
    el.remove = () => {
      if (el.parentNode && Array.isArray(el.parentNode.children)) {
        const idx = el.parentNode.children.indexOf(el);
        if (idx >= 0) el.parentNode.children.splice(idx, 1);
        el.parentNode = null;
      }
    };
    el.querySelectorAll = (sel) => {
      const cls = sel.startsWith(".") ? sel.slice(1) : null;
      const out = [];
      const walk = (node) => {
        for (const c of node.children || []) {
          if (!cls || (typeof c.className === "string" && c.className.split(/\s+/).includes(cls)) || c.classList?.contains(cls)) {
            out.push(c);
          }
          walk(c);
        }
      };
      walk(el);
      return out;
    };
    el.dispatch = (type, ev = {}) => origDispatch(type, { stopPropagation: () => {}, preventDefault: () => {}, ...ev });
    return el;
  }

  function createDailyHomeIds() {
    const ids = createHomeDomIds();
    ids.set("daily-mission-bar", createRichMockElement("section"));
    ids.set("daily-mission-progress", createRichMockElement("span"));
    ids.set("daily-mission-slots", createRichMockElement("div"));
    ids.set("daily-streak-pill", createRichMockElement("div"));
    ids.set("daily-streak-count", createRichMockElement("span"));
    ids.set("daily-streak-crown", createRichMockElement("span"));
    return ids;
  }

  function createAppIds() {
    const ids = createDailyHomeIds();
    const extraIds = [
      "screen-home", "screen-game", "screen-collection",
      "game-canvas", "hud-progress", "hud-combo",
      "btn-sound", "btn-game-sound", "sound-toast",
      "btn-game-back", "btn-result-home", "btn-result-collection", "btn-result-replay",
      "overlay-result", "result-panel", "result-message", "result-daily-badge",
      "hatch-stage", "hatch-prompt", "hatch-step-dots", "hatch-count-badge",
      "btn-hatch-egg", "hatch-egg-visual", "hatch-onomatopoeia", "hatch-hand-hint",
      "hatch-burst-layer", "hatch-box", "hatch-badge", "hatch-creature-wrap",
      "hatch-creature-name", "hatch-creature-desc",
      "result-egg-progress", "result-egg-icon", "result-egg-dots", "result-egg-remaining",
      "collection-grid", "collection-count-badge", "collection-hint-banner",
      "collection-action-bar", "collection-action-name",
      "btn-collection-favorite", "btn-collection-detail", "btn-collection-back",
      "overlay-creature", "creature-modal-art", "creature-modal-name", "creature-modal-desc",
      "btn-creature-favorite", "btn-creature-close",
      "btn-parent-hold", "parent-hold-ring", "overlay-parent", "parent-profile-label",
      "parent-spatial-score", "parent-spatial-bar", "parent-wm-score", "parent-wm-bar",
      "parent-chart", "parent-stats-list", "btn-parent-close", "btn-parent-reset"
    ];
    for (const id of extraIds) {
      if (!ids.has(id)) ids.set(id, createRichMockElement("div"));
    }
    return ids;
  }

  it("renders non-verbal 3-slot daily bar, links game cards, handles taps, and runs sparkle/all-clear celebrations", () => {
    const prevDocument = globalThis.document;
    const prevLocalStorage = globalThis.localStorage;
    try {
      const ids = createDailyHomeIds();
      globalThis.document = {
        visibilityState: "visible",
        documentElement: { dataset: {} },
        getElementById: (id) => ids.get(id) || null,
        querySelector: () => null,
        createElement: (tag) => createRichMockElement(tag),
        addEventListener: () => {},
        removeEventListener: () => {}
      };

      const storage = createMemoryStorage();
      const synth = new SoundSynth(true);
      const selectedGames = [];
      let stepCueCalls = 0;
      let roundClearCalls = 0;
      synth.playStepCue = () => { stepCueCalls += 1; };
      synth.playRoundClear = () => { roundClearCalls += 1; };

      const view = new HomeView({
        storage,
        synth,
        onSelectGame: (id) => selectedGames.push(id),
        onOpenCollection: () => {},
        onProfileChanged: () => {}
      });
      view.render();

      const daily = storage.getDailyAdventure();
      const slotsEl = ids.get("daily-mission-slots");
      assert.equal(slotsEl.children.length, 3);
      assert.equal(ids.get("daily-mission-progress").textContent, "0/3");
      assert.equal(ids.get("daily-streak-count").textContent, "0");
      assert.equal(ids.get("daily-streak-crown").hidden, true);

      // 非言語目標バッジ（漢字・カタカナ禁止）とSVG・未達成星☆の検証
      for (let i = 0; i < 3; i++) {
        const slot = slotsEl.children[i];
        const m = daily.missions[i];
        assert.ok(slot.innerHTML.includes(getGameCardIconSVG(m.gameId).trim().slice(0, 24)));
        assert.ok(slot.innerHTML.includes("☆"));
        assert.equal(/[一-龯ァ-ヶ]/.test(slot.innerHTML), false);
      }

      // ゲームカード側にも未達成ミッション対象バッジが付く
      const cardsEl = ids.get("game-cards");
      const dailyCardButtons = cardsEl.children.filter((c) => c.className.includes("is-daily-mission"));
      assert.equal(dailyCardButtons.length, 3);
      for (const btn of dailyCardButtons) {
        assert.ok(btn.innerHTML.includes("🎯 ぼうけん"));
      }

      // 未達成スロットタップでゲーム即起動
      slotsEl.children[0].dispatch("click");
      assert.deepEqual(selectedGames, [daily.missions[0].gameId]);

      // 全3ミッションを完了させてリレンダリング＋達成祝福演出発火
      let lastReward = null;
      for (const m of daily.missions) {
        lastReward = storage.recordSessionComplete(m.gameId, 3, 100, ["lumi_comet"], () => 0, { bestCombo: 5 });
      }
      assert.equal(lastReward.daily.allCompleted, true);
      assert.equal(lastReward.daily.bonusAwarded, true);

      view.render({
        dailyCelebration: {
          completedMissionIds: [daily.missions[2].id],
          completedGameIds: [daily.missions[2].gameId],
          allCompleted: true,
          bonusAwarded: true,
          bonusStars: 3,
          streakUpdated: true,
          streakCurrent: 1,
          isHatchPending: false
        }
      });

      assert.equal(ids.get("daily-mission-progress").textContent, "🎁+★3");
      assert.equal(ids.get("daily-mission-bar").classList.contains("is-all-clear"), true);
      assert.equal(ids.get("daily-streak-count").textContent, "1");
      assert.equal(ids.get("daily-streak-pill").classList.contains("is-active"), true);
      assert.equal(ids.get("daily-streak-pill").classList.contains("is-streak-pop"), true);
      assert.equal(ids.get("daily-streak-crown").hidden, false);
      assert.equal(roundClearCalls, 1);

      const celebratedSlot = slotsEl.children[2];
      assert.equal(celebratedSlot.classList.contains("is-done"), true);
      assert.equal(celebratedSlot.classList.contains("is-just-completed"), true);
      assert.equal(celebratedSlot.querySelectorAll(".daily-sparkle-burst").length, 1);

      // 達成済みスロットタップではゲーム起動せず、褒めリアクションが鳴る
      const beforeCount = selectedGames.length;
      celebratedSlot.dispatch("click");
      assert.equal(selectedGames.length, beforeCount);
      assert.equal(stepCueCalls, 1);
      assert.ok(celebratedSlot.children.some((c) => c.className.includes("tap-reaction-burst")));

      // animationend で sparkle-burst がDOM除去され、全達成後はカードの未達成バッジが外れる
      celebratedSlot.querySelectorAll(".daily-sparkle-burst")[0].dispatch("animationend");
      assert.equal(celebratedSlot.querySelectorAll(".daily-sparkle-burst").length, 0);
      assert.equal(ids.get("game-cards").children.filter((c) => c.className.includes("is-daily-mission")).length, 0);

      view.destroy();
    } finally {
      globalThis.document = prevDocument;
      globalThis.localStorage = prevLocalStorage;
    }
  });

  it("propagates bestCombo in App._handleGameComplete, updates #result-daily-badge, and hands celebration to HomeView", () => {
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevLocalStorage = globalThis.localStorage;
    const prevNavigator = globalThis.navigator;
    try {
      const ids = createAppIds();
      const resultStars = [createRichMockElement("span"), createRichMockElement("span"), createRichMockElement("span")];
      globalThis.window = { addEventListener: () => {}, removeEventListener: () => {} };
      globalThis.document = {
        visibilityState: "visible",
        documentElement: { dataset: {} },
        getElementById: (id) => ids.get(id) || null,
        querySelector: () => null,
        querySelectorAll: (sel) => (sel === "#result-stars-row .result-star" ? resultStars : []),
        createElement: (tag) => createRichMockElement(tag),
        addEventListener: () => {},
        removeEventListener: () => {}
      };
      Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
      const map = new Map();
      globalThis.localStorage = {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: (k) => map.delete(k)
      };

      const app = new App();
      const daily = app.storage.getDailyAdventure();
      const comboMission = daily.missions.find((m) => m.type === "combo");
      assert.ok(comboMission, "chick daily missions always include a combo mission");

      // bestCombo 伝搬によって combo ミッションが1回でクリアされ、リザルトに即表示される
      app._handleGameComplete(comboMission.gameId, {
        starsEarned: 1,
        accuracyPct: 100,
        bestCombo: comboMission.target
      });

      const updatedCombo = app.storage.getDailyAdventure().missions.find((m) => m.id === comboMission.id);
      assert.equal(updatedCombo.completed, true);
      assert.equal(app.storage.getGameStats(comboMission.gameId).bestCombo, comboMission.target);

      const badge = ids.get("result-daily-badge");
      assert.equal(badge.hidden, false);
      assert.ok(badge.innerHTML.includes("ミッション クリア！ ★"));

      // 残りミッションも達成して全達成ボーナス表示へ
      const remaining = app.storage.getDailyAdventure().missions.filter((m) => !m.completed);
      for (const m of remaining) {
        app._handleGameComplete(m.gameId, { starsEarned: 3, accuracyPct: 100, bestCombo: 6 });
      }
      assert.equal(badge.hidden, false);
      assert.equal(badge.classList.contains("is-all-clear"), true);
      assert.ok(badge.innerHTML.includes("👑 3つ ぜんぶ クリア！ +⭐3"));

      // ホーム遷移時に _pendingDailyCelebration が消費されてバーへキラキラ演出が渡る
      app.showScreen("home");
      assert.equal(app._pendingDailyCelebration, null);
      assert.equal(ids.get("daily-mission-bar").classList.contains("is-all-clear"), true);
      assert.equal(ids.get("daily-mission-progress").textContent, "🎁+★3");
      const allSparkles = ids.get("daily-mission-slots").children.flatMap((s) => s.querySelectorAll(".daily-sparkle-burst"));
      assert.equal(allSparkles.length, 3);

      app._clearResultTimers();
      app.homeView.destroy();
    } finally {
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.localStorage = prevLocalStorage;
      Object.defineProperty(globalThis, "navigator", { value: prevNavigator, configurable: true });
    }
  });

  it("includes required HTML elements, CSS animations, mobile breakpoints, and reduced-motion rules", () => {
    const indexHtml = fs.readFileSync(path.join(ROOT_DIR, "index.html"), "utf8");
    const styleCss = fs.readFileSync(path.join(ROOT_DIR, "css/style.css"), "utf8");

    for (const id of ["daily-mission-bar", "daily-mission-slots", "daily-streak-pill", "result-daily-badge"]) {
      assert.ok(indexHtml.includes(`id="${id}"`), `index.html missing #${id}`);
    }
    for (const kf of ["dailyStarPop", "dailySparkBurst", "dailyAllClearShimmer", "streakFlamePop"]) {
      assert.ok(styleCss.includes(`@keyframes ${kf}`), `style.css missing @keyframes ${kf}`);
    }

    const reducedSection = styleCss.slice(styleCss.indexOf("@media (prefers-reduced-motion: reduce)"));
    assert.ok(reducedSection.includes(".daily-slot.is-just-completed"));
    assert.ok(reducedSection.includes(".daily-streak-pill.is-streak-pop"));
    assert.ok(reducedSection.includes(".daily-sparkle-particle"));
    assert.ok(styleCss.includes("@media (max-width: 390px)"));
    assert.ok(styleCss.includes("@media (max-height: 480px)"));
    assert.ok(styleCss.includes(".result-daily-badge"));
  });

  it("renders HomeView #home-badge-pill (next goal -> unlocked -> equipped) and #home-collection-new-dot safely", () => {
    const prevDocument = globalThis.document;
    const prevLocalStorage = globalThis.localStorage;
    try {
      const ids = createDailyHomeIds();
      const badgePill = createRichMockElement("button");
      const newDot = createRichMockElement("span");
      newDot.hidden = true;
      ids.set("home-badge-pill", badgePill);
      ids.set("home-collection-new-dot", newDot);

      globalThis.document = {
        visibilityState: "visible",
        documentElement: { dataset: {} },
        getElementById: (id) => ids.get(id) || null,
        querySelector: () => null,
        createElement: (tag) => createRichMockElement(tag),
        addEventListener: () => {},
        removeEventListener: () => {}
      };

      const storage = createMemoryStorage();
      const synth = new SoundSynth(true);
      let opened = 0;
      const view = new HomeView({
        storage,
        synth,
        onSelectGame: () => {},
        onOpenCollection: () => { opened += 1; },
        onProfileChanged: () => {}
      });

      // 初期状態（未解放のみ）: 次目標ヒント表示、新着ドット非表示
      view.render();
      assert.ok(badgePill.textContent.includes("🏅 あと"));
      assert.equal(badgePill.classList.contains("is-unlocked"), false);
      assert.equal(badgePill.classList.contains("is-has-new"), false);
      assert.equal(newDot.hidden, true);

      // セッションでスター10達成 → バッジ解放＋新着ドット＆パルス付与
      storage.getActiveProfile().stars = 8;
      storage.recordSessionComplete("starStep", 3, 100, ["lumi_comet"], () => 0);
      view.render();
      assert.ok(badgePill.textContent.includes("きらぼし るーきー"));
      assert.ok(badgePill.textContent.includes("1/8"));
      assert.equal(badgePill.classList.contains("is-unlocked"), true);
      assert.equal(badgePill.classList.contains("is-has-new"), true);
      assert.equal(newDot.hidden, false);
      assert.equal(newDot.classList.contains("is-has-new"), true);

      // 装備中マーク表示
      storage.setEquippedBadge("stars_10");
      view.render();
      assert.equal(badgePill.classList.contains("is-equipped"), true);

      // 既読化すると新着ドット・パルスが消える
      storage.markBadgesSeen();
      view.render();
      assert.equal(badgePill.classList.contains("is-has-new"), false);
      assert.equal(newDot.hidden, true);

      // ピルタップで図鑑オープンコールバック発火
      badgePill.dispatch("click");
      assert.equal(opened, 1);

      view.destroy();
    } finally {
      globalThis.document = prevDocument;
      globalThis.localStorage = prevLocalStorage;
    }
  });
});

describe("Toy-Box Tactile Motion & Differential Collection Sync", () => {
  it("defines 3D depth/easing/gloss tokens, separated bobbing, uniform rhythm, and reduced-motion guards", () => {
    const tokensCss = fs.readFileSync(path.join(ROOT_DIR, "css/tokens.css"), "utf8");
    const styleCss = fs.readFileSync(path.join(ROOT_DIR, "css/style.css"), "utf8");
    const indexHtml = fs.readFileSync(path.join(ROOT_DIR, "index.html"), "utf8");

    for (const token of [
      "--btn-depth-sm: 3px",
      "--btn-depth-md: 4px",
      "--btn-depth-lg: 6px",
      "--ease-press:",
      "--ease-spring:",
      "--ease-out-snappy:",
      "--surface-top-gloss:"
    ]) {
      assert.ok(tokensCss.includes(token), `tokens.css missing ${token}`);
    }

    assert.ok(indexHtml.includes('id="btn-collection-action-close"'));
    assert.ok(styleCss.includes(".hero-mascot-btn .creature-svg"));
    assert.ok(styleCss.includes(".egg-icon-wrap .egg-svg"));
    assert.ok(styleCss.includes(".egg-icon-wrap:active"));
    assert.ok(styleCss.includes("scroll-margin-bottom: 132px;"));
    assert.ok(styleCss.includes(".collection-action-close"));
    assert.ok(styleCss.includes(".collection-selected-badge"));
    assert.ok(styleCss.includes(".egg-dot.is-wave-pop"));
    assert.ok(styleCss.includes(".game-card.is-entering"));

    // .egg-banner から margin-top: 3px が除去されていること
    const eggBannerIdx = styleCss.indexOf(".egg-banner {");
    const eggBannerBlock = styleCss.slice(eggBannerIdx, styleCss.indexOf("}", eggBannerIdx));
    assert.equal(eggBannerBlock.includes("margin-top: 3px"), false);

    // prefers-reduced-motion に新規アニメーションが含まれること
    const reducedSection = styleCss.slice(styleCss.indexOf("@media (prefers-reduced-motion: reduce)"));
    for (const sel of [
      ".hero-mascot-btn .creature-svg",
      ".egg-icon-wrap .egg-svg",
      ".egg-dot.is-wave-pop",
      ".game-card.is-entering",
      ".card-play-btn.is-first-cta::before"
    ]) {
      assert.ok(reducedSection.includes(sel), `reduced-motion missing ${sel}`);
    }
  });

  it("triggers egg dot micro-wave on #home-egg-icon tap and cleans up .game-card.is-entering on animationend", () => {
    const prevDocument = globalThis.document;
    const prevLocalStorage = globalThis.localStorage;
    try {
      const makeWaveEl = (tag = "div") => {
        const el = createMockElement(tag);
        const props = new Map();
        el.style = { setProperty: (k, v) => props.set(k, v), _props: props };
        el.querySelectorAll = (sel) => {
          if (sel === ".egg-dot.filled") {
            return el.children.filter((c) => c.classList.contains("egg-dot") && c.classList.contains("filled"));
          }
          return [];
        };
        return el;
      };

      const ids = createHomeDomIds();
      ids.set("home-egg-icon", makeWaveEl("div"));
      ids.set("home-egg-dots", makeWaveEl("div"));
      ids.set("game-cards", makeWaveEl("div"));

      globalThis.document = {
        visibilityState: "visible",
        documentElement: { dataset: {} },
        getElementById: (id) => ids.get(id) || null,
        querySelector: () => null,
        createElement: (tag) => makeWaveEl(tag),
        addEventListener: () => {},
        removeEventListener: () => {}
      };

      const storage = createMemoryStorage();
      storage.getActiveProfile().eggProgress = 3;
      const synth = new SoundSynth(true);

      const view = new HomeView({
        storage,
        synth,
        onSelectGame: () => {},
        onOpenCollection: () => {},
        onProfileChanged: () => {}
      });
      view.render();

      const dots = ids.get("home-egg-dots").children.filter((d) => d.classList.contains("filled"));
      assert.equal(dots.length, 3);

      ids.get("home-egg-icon").dispatch("click", { stopPropagation: () => {}, preventDefault: () => {} });
      assert.equal(dots[0].classList.contains("is-wave-pop"), true);
      assert.equal(dots[0].style._props.get("--dot-wave-delay"), "0ms");
      assert.equal(dots[1].style._props.get("--dot-wave-delay"), "30ms");
      assert.equal(dots[2].style._props.get("--dot-wave-delay"), "60ms");

      const firstCard = ids.get("game-cards").children[0];
      assert.equal(firstCard.classList.contains("is-entering"), true);
      assert.equal(firstCard.style._props.get("--card-enter-delay"), "0ms");
      firstCard.dispatch("animationend", { animationName: "gameCardSettle" });
      assert.equal(firstCard.classList.contains("is-entering"), false);

      view.destroy();
    } finally {
      globalThis.document = prevDocument;
      globalThis.localStorage = prevLocalStorage;
    }
  });

  it("updates CollectionView favorites/badges in-place without DOM rebuild, protects unread badges, and guides locked/scrolled cards", async () => {
    const { CollectionView } = await import("../js/ui/collectionView.js");
    const prevDocument = globalThis.document;
    const prevLocalStorage = globalThis.localStorage;
    try {
      const makeRichEl = (tag = "div") => {
        const el = createMockElement(tag);
        el.scrollIntoViewCalls = [];
        el.scrollIntoView = (opts) => el.scrollIntoViewCalls.push(opts);
        el.remove = () => {
          if (el.parentNode && Array.isArray(el.parentNode.children)) {
            const idx = el.parentNode.children.indexOf(el);
            if (idx >= 0) el.parentNode.children.splice(idx, 1);
            el.parentNode = null;
          }
        };
        Object.defineProperty(el, "firstChild", {
          get: () => el.children[0] || null,
          configurable: true
        });
        el.insertBefore = (newChild, refChild) => {
          newChild.parentNode = el;
          const idx = el.children.indexOf(refChild);
          if (idx >= 0) el.children.splice(idx, 0, newChild);
          else el.children.unshift(newChild);
          return newChild;
        };
        el.querySelectorAll = (sel) => {
          if (!sel.startsWith(".")) return [];
          const cls = sel.slice(1);
          return el.children.filter((c) => c.classList.contains(cls));
        };
        el.querySelector = (sel) => el.querySelectorAll(sel)[0] || null;
        return el;
      };

      const modalBox = makeRichEl("div");
      const modalOverlay = makeRichEl("div");
      modalOverlay.hidden = true;
      modalOverlay.querySelector = (sel) => (sel === ".creature-modal" ? modalBox : null);

      const ids = new Map([
        ["collection-badges-section", makeRichEl("section")],
        ["collection-badges-count", makeRichEl("span")],
        ["collection-badges-grid", makeRichEl("div")],
        ["collection-grid", makeRichEl("div")],
        ["collection-count-badge", makeRichEl("div")],
        ["collection-hint-banner", makeRichEl("p")],
        ["collection-action-bar", makeRichEl("div")],
        ["collection-action-name", makeRichEl("span")],
        ["btn-collection-favorite", makeRichEl("button")],
        ["btn-collection-detail", makeRichEl("button")],
        ["btn-collection-action-close", makeRichEl("button")],
        ["btn-collection-back", makeRichEl("button")],
        ["overlay-creature", modalOverlay],
        ["creature-modal-art", makeRichEl("button")],
        ["creature-modal-name", makeRichEl("h3")],
        ["creature-modal-desc", makeRichEl("p")],
        ["btn-creature-favorite", makeRichEl("button")],
        ["btn-creature-close", makeRichEl("button")]
      ]);
      ids.get("collection-action-bar").hidden = true;

      globalThis.document = {
        visibilityState: "visible",
        documentElement: { dataset: {} },
        getElementById: (id) => ids.get(id) || null,
        querySelector: () => null,
        createElement: (tag) => makeRichEl(tag),
        addEventListener: () => {},
        removeEventListener: () => {}
      };

      const storage = createMemoryStorage();
      const profile = storage.getActiveProfile();
      profile.creatures = ["lumi_bunny", "lumi_jelly"];
      profile.eggProgress = 2;
      storage.setFavoriteCreature("lumi_bunny");
      // stars_10 と combo_3 をアンロック（未読状態を模擬）
      profile.stars = 10;
      storage.recordSessionComplete("starStep", 2, 100, ["lumi_bunny"], () => 0, { bestCombo: 3 });
      assert.ok(storage.getBadgesSummary().newCount >= 1);

      const synth = new SoundSynth(true);
      let tapCount = 0;
      synth.playTap = () => { tapCount += 1; };

      const view = new CollectionView({ storage, synth, onBack: () => {} });
      view.render({ markSeen: false });

      const gridChildrenBefore = [...ids.get("collection-grid").children];
      const badgeChildrenBefore = [...ids.get("collection-badges-grid").children];
      const jellyCard = gridChildrenBefore.find((c) => c.dataset.creatureId === "lumi_jelly");
      const lockedCard = gridChildrenBefore.find((c) => c.classList.contains("locked"));
      const stars10Badge = badgeChildrenBefore[0];

      // 1. 選択時に scrollIntoView({ block: "nearest", behavior: "smooth" }) と選択バッジが付与される
      jellyCard.dispatch("click");
      assert.deepEqual(jellyCard.scrollIntoViewCalls[0], { block: "nearest", behavior: "smooth" });
      assert.ok(jellyCard.querySelector(".collection-selected-badge"));

      // 2. actionFavBtn で相棒切替してもカードDOM要素は破棄・再生成されない
      ids.get("btn-collection-favorite").dispatch("click");
      assert.strictEqual(ids.get("collection-grid").children[1], jellyCard);
      assert.equal(jellyCard.classList.contains("is-favorite"), true);
      assert.equal(gridChildrenBefore[0].classList.contains("is-favorite"), false);
      assert.ok(jellyCard.querySelector(".creature-fav-badge"));
      assert.equal(gridChildrenBefore[0].querySelector(".creature-fav-badge"), null);

      // 3. モーダルからの相棒変更でもDOM再生成せず、他バッジの未読(newCount)を誤既読化しない
      const newCountBeforeModalFav = storage.getBadgesSummary().newCount;
      view.openModal("lumi_bunny", 0);
      ids.get("btn-creature-favorite").dispatch("click");
      assert.strictEqual(ids.get("collection-grid").children[0], gridChildrenBefore[0]);
      assert.equal(gridChildrenBefore[0].classList.contains("is-favorite"), true);
      assert.equal(jellyCard.classList.contains("is-favorite"), false);
      assert.equal(storage.getBadgesSummary().newCount, newCountBeforeModalFav);
      view.closeModal();

      // 4. バッジ装備時も badgesGridEl のDOM要素を破棄せず差分更新
      stars10Badge.dispatch("click");
      assert.deepEqual(stars10Badge.scrollIntoViewCalls[0], { block: "nearest", behavior: "smooth" });
      ids.get("btn-collection-favorite").dispatch("click");
      assert.strictEqual(ids.get("collection-badges-grid").children[0], stars10Badge);
      assert.equal(stars10Badge.classList.contains("is-equipped"), true);
      assert.ok(stars10Badge.querySelector(".badge-equipped-mark"));

      // 5. アクションバーの閉じるボタンで選択解除・バー非表示
      ids.get("btn-collection-action-close").dispatch("click");
      assert.equal(ids.get("collection-action-bar").hidden, true);
      assert.equal(stars10Badge.classList.contains("is-active"), false);
      assert.equal(stars10Badge.querySelector(".collection-selected-badge"), null);

      // 6. 未発見カードタップで音＋指元吹き出し(.lumi-locked-bubble)が表示される
      const tapsBeforeLocked = tapCount;
      lockedCard.dispatch("click");
      assert.equal(tapCount, tapsBeforeLocked + 1);
      assert.equal(lockedCard.classList.contains("wiggle"), true);
      const lockedBubble = lockedCard.querySelector(".lumi-locked-bubble");
      assert.ok(lockedBubble && lockedBubble.innerHTML.includes("あと ★"));
    } finally {
      globalThis.document = prevDocument;
      globalThis.localStorage = prevLocalStorage;
    }
  });
});
