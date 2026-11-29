import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { StorageManager, STORAGE_KEY, EGG_GOAL, updateStreakState, sanitizeProfile, PROFILES } from "../js/core/storage.js";
import { CREATURE_IDS } from "../js/core/creatures.js";
import { GameLoop } from "../js/core/gameLoop.js";
import { SoundSynth } from "../js/audio/synth.js";
import { ReadHopGame } from "../js/games/readHop.js";
import { NumBeamGame } from "../js/games/numBeam.js";
import { HiraganaBeatGame } from "../js/games/traceRhythm.js";
import { SpinGateGame } from "../js/games/spinGate.js";
import { OrbitCatchGame } from "../js/games/orbitCatch.js";
import { StarStepGame } from "../js/games/starStep.js";
import { ParentDashboard } from "../js/ui/parentDashboard.js";
import { App } from "../js/main.js";

function createMockElement(tag = "div") {
  const listeners = new Map();
  const classes = new Set();
  const children = [];
  const captured = new Set();
  const el = {
    tagName: tag.toUpperCase(),
    className: "",
    innerHTML: "",
    textContent: "",
    hidden: false,
    disabled: false,
    type: "",
    parentNode: null,
    style: { setProperty: () => {} },
    dataset: {},
    attributes: new Map(),
    setAttribute: (k, v) => el.attributes.set(k, String(v)),
    getAttribute: (k) => el.attributes.get(k) ?? null,
    children,
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains: (c) => classes.has(c)
    },
    appendChild: (child) => {
      child.parentNode = el;
      children.push(child);
      return child;
    },
    remove: () => {
      if (el.parentNode) {
        const idx = el.parentNode.children.indexOf(el);
        if (idx >= 0) el.parentNode.children.splice(idx, 1);
        el.parentNode = null;
      }
    },
    setPointerCapture: (id) => captured.add(id),
    hasPointerCapture: (id) => captured.has(id),
    releasePointerCapture: (id) => captured.delete(id),
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener: (type, fn) => {
      const list = listeners.get(type) || [];
      listeners.set(type, list.filter((f) => f !== fn));
    },
    dispatch: (type, ev = {}) => {
      for (const fn of [...(listeners.get(type) || [])]) {
        fn({ currentTarget: el, stopPropagation: () => {}, preventDefault: () => {}, ...ev });
      }
    },
    querySelector: (sel) => el._queryMap?.get(sel) || null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 360, bottom: 250, width: 360, height: 40 })
  };
  return el;
}

function installResilienceEnv(width = 375, height = 667) {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;
  const prevResizeObserver = globalThis.ResizeObserver;

  const winListeners = new Map();
  const docListeners = new Map();
  const rafQueue = new Map();
  let rafSeq = 1;

  const mockWindow = {
    innerWidth: width,
    innerHeight: height,
    devicePixelRatio: 1,
    location: { protocol: "https:" },
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    removeEventListener: (t, fn) => {
      const list = winListeners.get(t) || [];
      winListeners.set(t, list.filter((f) => f !== fn));
    },
    dispatch: (t, ev = {}) => {
      for (const fn of [...(winListeners.get(t) || [])]) fn(ev);
    }
  };

  const mockDoc = {
    visibilityState: "visible",
    documentElement: { dataset: {} },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => {
      if (!docListeners.has(t)) docListeners.set(t, []);
      docListeners.get(t).push(fn);
    },
    removeEventListener: (t, fn) => {
      const list = docListeners.get(t) || [];
      docListeners.set(t, list.filter((f) => f !== fn));
    },
    dispatchVisibility: (state) => {
      mockDoc.visibilityState = state;
      for (const fn of [...(docListeners.get("visibilitychange") || [])]) fn();
    },
    createElement: (tag) => {
      const el = createMockElement(tag);
      if (tag === "div") {
        el._queryMap = new Map([
          [".readhop-sound-hint", createMockElement("div")],
          [".readhop-book-card", createMockElement("div")],
          [".readhop-meter-bar", createMockElement("div")],
          [".readhop-meter-story", createMockElement("span")],
          [".readhop-meter-fill", createMockElement("div")],
          [".readhop-meter-stars", createMockElement("span")],
          [".readhop-meter-badge", createMockElement("span")],
          [".readhop-card-main", createMockElement("div")],
          [".readhop-card-listen", createMockElement("button")],
          [".readhop-chunks-flow", createMockElement("div")],
          [".readhop-finale-view", createMockElement("div")],
          [".readhop-finale-moras", createMockElement("strong")],
          [".readhop-finale-stars", createMockElement("span")],
          [".readhop-finale-label", createMockElement("span")],
          [".readhop-quiz-prompt", createMockElement("div")],
          [".readhop-controls", createMockElement("div")],
          [".readhop-btn-listen", createMockElement("button")],
          [".readhop-btn-next", createMockElement("button")]
        ]);
      }
      return el;
    }
  };

  globalThis.window = mockWindow;
  globalThis.document = mockDoc;
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.requestAnimationFrame = (fn) => {
    const id = rafSeq++;
    rafQueue.set(id, fn);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    rafQueue.delete(id);
  };

  return {
    mockWindow,
    mockDoc,
    rafQueue,
    winListeners,
    docListeners,
    restore() {
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
      globalThis.ResizeObserver = prevResizeObserver;
    }
  };
}

function createMockCanvas(width = 375, height = 667, { nullContext = false } = {}) {
  const listeners = new Map();
  const captured = new Set();
  const noop = () => {};
  const ctx = nullContext ? null : {
    save: noop, restore: noop, translate: noop, rotate: noop, scale: noop,
    setTransform: noop, beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    quadraticCurveTo: noop, arc: noop, ellipse: noop, roundRect: noop,
    fillRect: noop, strokeRect: noop, clearRect: noop, fill: noop, stroke: noop,
    fillText: noop, setLineDash: noop,
    measureText: () => ({ width: 40 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop })
  };
  const rect = { left: 0, top: 0, width, height };
  const parent = {
    children: [],
    getBoundingClientRect: () => ({ ...rect }),
    appendChild: (c) => { c.parentNode = parent; parent.children.push(c); return c; }
  };
  return {
    width,
    height,
    clientWidth: width,
    clientHeight: height,
    style: {},
    parentElement: parent,
    captured,
    setSize(w, h) {
      rect.width = w;
      rect.height = h;
      this.clientWidth = w;
      this.clientHeight = h;
    },
    getBoundingClientRect: () => ({ ...rect }),
    getContext: () => ctx,
    setPointerCapture: (id) => captured.add(id),
    hasPointerCapture: (id) => captured.has(id),
    releasePointerCapture: (id) => captured.delete(id),
    addEventListener: (t, fn) => {
      if (!listeners.has(t)) listeners.set(t, []);
      listeners.get(t).push(fn);
    },
    removeEventListener: (t, fn) => {
      listeners.set(t, (listeners.get(t) || []).filter((f) => f !== fn));
    },
    dispatch: (t, x, y, pointerId = 1, extra = {}) => {
      const ev = { clientX: x, clientY: y, pointerId, preventDefault: noop, ...extra };
      for (const fn of [...(listeners.get(t) || [])]) fn(ev);
    }
  };
}

describe("Chaos QA & Edge-Case Resilience", () => {
  it("1. StorageManager handles SecurityError localStorage getter, QuotaExceededError compaction/fallback, invalid creature IDs, future date repair, and multi-hatch", () => {
    const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    try {
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        get() {
          const err = new Error("Access denied");
          err.name = "SecurityError";
          throw err;
        }
      });

      const memMgr = new StorageManager();
      assert.equal(memMgr.storageAvailable, false);
      assert.equal(memMgr.backend, null);
      const res = memMgr.recordSessionComplete("starStep", 3, 100, CREATURE_IDS, () => 0);
      assert.equal(res.starsEarned, 3);
      assert.equal(memMgr.getActiveProfile().stars, 3);
    } finally {
      if (prevDescriptor) {
        Object.defineProperty(globalThis, "localStorage", prevDescriptor);
      } else {
        delete globalThis.localStorage;
      }
    }

    // QuotaExceededError: succeeds after progressive compaction
    const store = new Map();
    let setAttempts = 0;
    const quotaThenOkBackend = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        setAttempts += 1;
        if (setAttempts === 1) {
          const e = new Error("Quota exceeded");
          e.name = "QuotaExceededError";
          throw e;
        }
        store.set(k, String(v));
      }
    };
    const mgrQ = new StorageManager(quotaThenOkBackend);
    for (let d = 1; d <= 14; d++) {
      mgrQ.recordSessionComplete("starStep", 2, 100, CREATURE_IDS, () => 0, {
        dateKey: `2026-11-${String(d).padStart(2, "0")}`
      });
    }
    setAttempts = 0;
    const savedOk = mgrQ.save();
    assert.equal(savedOk, true);
    assert.ok(setAttempts >= 2, "must retry with compacted state");
    assert.equal(mgrQ.saveFailed, false);
    assert.ok(Object.keys(mgrQ.getActiveProfile().streak.dailyLogs).length <= 7);

    // QuotaExceededError: permanent failure sets warning flags without crashing
    const alwaysFailBackend = {
      getItem: () => null,
      setItem: () => {
        const e = new Error("Quota exceeded");
        e.name = "QuotaExceededError";
        throw e;
      }
    };
    const mgrFail = new StorageManager(alwaysFailBackend);
    const saveRes = mgrFail.save();
    assert.equal(saveRes, false);
    assert.equal(mgrFail.saveFailed, true);
    assert.equal(mgrFail.storageAvailable, false);

    // Corrupt creatures whitelist (__proto__, unknown IDs, >24 entries) + future date ("2099-01-01")
    const corruptProfile = JSON.parse(JSON.stringify({
      stars: 5,
      eggProgress: 0,
      creatures: [
        "__proto__",
        "constructor",
        "fake_id_1",
        ...CREATURE_IDS,
        ...Array.from({ length: 80 }, (_, i) => `bogus_${i}`)
      ],
      streak: {
        current: 50,
        best: 50,
        totalDays: 50,
        lastPlayDate: "2099-01-01",
        recentDates: ["2099-01-01", "2026-11-28"],
        dailyLogs: {
          "2099-01-01": { plays: 5, stars: 10 },
          "2026-11-28": { plays: 1, stars: 2 }
        }
      }
    }));
    const clean = sanitizeProfile(corruptProfile, PROFILES[0]);
    assert.equal(clean.creatures.length, CREATURE_IDS.length);
    assert.equal(clean.creatures.includes("__proto__"), false);
    assert.equal(clean.creatures.includes("fake_id_1"), false);
    assert.equal(clean.badges.unlocked.includes("creatures_24"), true);

    // Without all 24 valid creatures, bogus IDs must NOT unlock creatures_24
    const partialCorrupt = sanitizeProfile({
      creatures: ["lumi_bunny", "__proto__", ...Array.from({ length: 100 }, (_, i) => `fake_${i}`)]
    }, PROFILES[0]);
    assert.deepEqual(partialCorrupt.creatures, ["lumi_bunny"]);
    assert.equal(partialCorrupt.badges.unlocked.includes("creatures_24"), false);

    // Future date updateStreakState repairs and lets dailyLogs update
    const futureRepair = updateStreakState({
      current: 10,
      best: 10,
      totalDays: 10,
      lastPlayDate: "2099-01-01",
      recentDates: ["2099-01-01"],
      dailyLogs: { "2099-01-01": { plays: 3, stars: 9 } }
    }, "2026-11-29");
    assert.equal(futureRepair.changed, true);
    assert.equal(futureRepair.repaired, true);
    assert.equal(futureRepair.streak.lastPlayDate, "2026-11-29");

    // Multi-hatch returns all hatched creature IDs
    const multiMgr = new StorageManager();
    multiMgr.getActiveProfile().eggProgress = EGG_GOAL - 1;
    const multiRes = multiMgr.recordSessionComplete("starStep", 6, 100, CREATURE_IDS, () => 0);
    assert.equal(multiRes.hatchedCreatureIds.length, 2);
    assert.equal(multiRes.hatchedEvents.length, 2);
  });

  it("2. Null 2D context, zero-size rect, 200x200 / 540x315 resize, and AudioContext/NaN failures never crash", () => {
    const env = installResilienceEnv(375, 667);
    try {
      // 2-1. Null 2D context + constructor order safety
      const nullCanvas = createMockCanvas(375, 667, { nullContext: true });
      let resizeSawLoop = false;
      const loopOwner = { loop: null };
      loopOwner.loop = new GameLoop(nullCanvas, {
        onUpdate: () => {},
        onRender: () => {},
        onResize: () => {
          resizeSawLoop = Boolean(loopOwner.loop);
        }
      });
      assert.equal(loopOwner.loop.headless, true);
      loopOwner.loop.start();
      assert.equal(resizeSawLoop, true, "onResize must not fire before this.loop assignment");
      const frameFn = [...env.rafQueue.values()][0];
      env.rafQueue.clear();
      frameFn(100);
      loopOwner.loop.destroy();

      // 2-2. Zero-size canvas rect skips render & input without clamping to 200px
      const zeroCanvas = createMockCanvas(0, 0);
      let renderCalled = 0;
      const zLoop = new GameLoop(zeroCanvas, {
        onUpdate: () => {},
        onRender: () => { renderCalled += 1; }
      });
      assert.equal(zLoop.width, 0);
      assert.equal(zLoop.height, 0);
      assert.equal(zLoop.isZeroSized, true);
      zLoop.start();
      const zFrame = [...env.rafQueue.values()][0];
      env.rafQueue.clear();
      zFrame(100);
      assert.equal(renderCalled, 0);
      zLoop.destroy();

      // 2-3. Throwing AudioContext & NaN/Infinity args in SoundSynth
      globalThis.window.AudioContext = class {
        constructor() {
          throw new Error("Audio disabled");
        }
      };
      const synth = new SoundSynth(false);
      assert.equal(synth.unlock(), null);
      assert.doesNotThrow(() => {
        synth.playChordArpeggio(NaN, [0, 4, NaN]);
        synth.playStepCue(Infinity);
        synth.playHop(NaN, true, Infinity);
        synth.playCreatureVoice(NaN);
        synth._tone(NaN, { duration: NaN, endFreq: NaN });
      });

      // 2-4. 200x200 & 540x315 extreme layouts across all games + ParentDashboard radar
      const storage = new StorageManager();
      for (const [w, h] of [[200, 200], [540, 315], [375, 667]]) {
        const c1 = createMockCanvas(w, h);
        const trace = new HiraganaBeatGame(c1, { storage, synth });
        trace.start();
        assert.ok(trace.padSize > 0 && trace.padY + trace.padSize <= h + 0.01, `TraceRhythm pad fits ${w}x${h}`);
        trace.destroy();

        const c2 = createMockCanvas(w, h);
        const nb = new NumBeamGame(c2, { storage, synth });
        nb.start();
        nb.handOrbs = [1, 2, 3, 4, 5, 6].map((v, i) => nb._createVisualOrb({ id: `o${i}`, value: v, parts: [v] }, i));
        nb._computeLayout(w, h);
        for (let i = 0; i < nb.handOrbs.length; i++) {
          const o = nb.handOrbs[i];
          assert.ok(o.homeX - o.radius >= 0 && o.homeX + o.radius <= w, `NumBeam orb inside ${w}x${h}`);
          if (i > 0) {
            const prev = nb.handOrbs[i - 1];
            assert.ok(o.homeX - prev.homeX >= o.radius + prev.radius, `NumBeam orbs non-overlapping at ${w}x${h}`);
          }
        }
        nb.destroy();

        const c3 = createMockCanvas(w, h);
        const star = new StarStepGame(c3, { storage, synth });
        star.start();
        assert.ok(star.gridOriginX >= 0 && star.gridOriginX + star.gridTotalSize <= w + 0.01);
        assert.ok(star.gridOriginY >= 0 && star.gridOriginY + star.gridTotalSize <= h + 0.01);
        star.destroy();

        const c4 = createMockCanvas(w, h);
        const orbit = new OrbitCatchGame(c4, { storage, synth });
        orbit.start();
        const cx = orbit._clampCatcherX(0, 80);
        assert.equal(cx, 40, "narrow width must center catcher");
        orbit.destroy();

        const c5 = createMockCanvas(w, h);
        const spin = new SpinGateGame(c5, { storage, synth });
        spin.start();
        assert.ok(spin.controlBarY < h);
        spin.destroy();

        const c6 = createMockCanvas(w, h);
        const rh = new ReadHopGame(c6, { storage, synth });
        rh.start();
        rh._enterQuizPhase();
        for (const b of rh.bubbles) {
          assert.ok(b.baseX - b.radius >= 0 && b.baseX + b.radius <= w);
          assert.ok(b.baseY - b.radius >= 0 && b.baseY + b.radius <= h);
        }
        rh.destroy();
      }

      // ParentDashboard small canvas radar radius stays positive and within bounds
      const radarC = createMockCanvas(180, 180);
      const prevGetById = env.mockDoc.getElementById;
      env.mockDoc.getElementById = (id) => (id === "parent-radar" ? radarC : null);
      const dash = new ParentDashboard({ storage, synth });
      dash._renderRadarChart({
        baselineScore: 20,
        axes: Array.from({ length: 5 }, (_, i) => ({
          key: `ax${i}`, label: "認知", lines: ["認知"], score: 50, practiced: true, color: "#38bdf8", relatedGames: ["starStep"]
        }))
      }, 1);
      assert.equal(dash._radarVertices.length, 5);
      for (const v of dash._radarVertices) {
        assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y));
        assert.ok(v.outerX >= 0 && v.outerX <= 180);
      }
      dash.destroy();
      env.mockDoc.getElementById = prevGetById;
    } finally {
      env.restore();
    }
  });

  it("3. Rapid mashing in ReadHop, NumBeam 2-orb replenish, OS interrupts (blur/visibility/lostpointercapture), and App double-complete guard", async () => {
    const env = installResilienceEnv(375, 667);
    try {
      const storage = new StorageManager();
      const synth = new SoundSynth(true);

      // 3-1. ReadHop 100Hz mashing during 680ms transition
      const rhCanvas = createMockCanvas(375, 667);
      const rh = new ReadHopGame(rhCanvas, { storage, synth });
      rh.start();
      rh.chunkIndex = rh.currentStory.chunks.length - 1;
      rh._advanceChunk();
      await new Promise((r) => setTimeout(r, 320));
      assert.equal(rh.phase, "transitioning");
      assert.equal(rh._enteringQuizPending, true);
      for (let i = 0; i < 30; i++) {
        rh.nextBtnEl.dispatch("click");
        rh._advanceChunk();
      }
      assert.equal(rh.chunkIndex, rh.currentStory.chunks.length);
      assert.equal(rh.phase, "transitioning");
      rh.stop();
      assert.equal(rh.timers.length, 0);
      rh.destroy();

      // 3-2. NumBeam _ensureSolvableHand with >= 6 orbs and needed=12 ([6, 6])
      const nbCanvas = createMockCanvas(375, 667);
      const nb = new NumBeamGame(nbCanvas, { storage, synth });
      nb.start();
      nb.wave = { mode: "carryAdd", target: 15, charged: 3, answerValue: 12, allowMerge: true, hintOrbValues: [6, 6] };
      nb.handOrbs = [1, 1, 1, 1, 1, 1].map((v, i) => nb._createVisualOrb({ id: `d_${i}`, value: v, parts: [v] }, i));
      nb._ensureSolvableHand();
      assert.equal(nb._isHandSolvableForCurrentState(), true, "needed=12 must stay solvable with 6-orb cap");

      // 3-3. OS interrupt (blur / visibilitychange / lostpointercapture) resets pointer locks across all games
      const firstOrb = nb.handOrbs[0];
      nbCanvas.dispatch("pointerdown", firstOrb.x, firstOrb.y, 11);
      assert.equal(nb.activePointerId, 11);
      env.mockWindow.dispatch("blur");
      assert.equal(nb.activePointerId, null);

      nbCanvas.dispatch("pointerdown", firstOrb.x, firstOrb.y, 12);
      assert.equal(nb.activePointerId, 12);
      nbCanvas.dispatch("lostpointercapture", 0, 0, 12);
      assert.equal(nb.activePointerId, null);

      // Non-finite coords are ignored safely
      nbCanvas.dispatch("pointerdown", NaN, Infinity, 13);
      assert.equal(nb.activePointerId, null);
      nb.destroy();

      const trCanvas = createMockCanvas(375, 667);
      const tr = new HiraganaBeatGame(trCanvas, { storage, synth });
      tr.start();
      tr.memoryPhaseTimer = 0;
      const p0 = tr._padToScreen(tr.resampledCurrent[0]);
      trCanvas.dispatch("pointerdown", p0.x, p0.y, 21);
      assert.equal(tr.activePointerId, 21);
      assert.equal(tr.isDrawing, true);
      env.mockDoc.dispatchVisibility("hidden");
      assert.equal(tr.activePointerId, null);
      assert.equal(tr.isDrawing, false);
      assert.equal(tr.waitForLift, false);
      tr.destroy();

      const sgCanvas = createMockCanvas(375, 667);
      const sg = new SpinGateGame(sgCanvas, { storage, synth });
      sg.start();
      const btns = sg._getControlButtons(375);
      sgCanvas.dispatch("pointerdown", btns[0].x, btns[0].y, 31);
      assert.equal(sg.buttonPointers.size, 1);
      sgCanvas.dispatch("lostpointercapture", 0, 0, 31);
      assert.equal(sg.buttonPointers.size, 0);
      sg.destroy();

      const ocCanvas = createMockCanvas(375, 667);
      const oc = new OrbitCatchGame(ocCanvas, { storage, synth });
      oc.start();
      ocCanvas.dispatch("pointerdown", 180, 400, 41);
      assert.equal(oc.activePointerId, 41);
      assert.equal(oc.dragging, true);
      env.mockWindow.dispatch("blur");
      assert.equal(oc.activePointerId, null);
      assert.equal(oc.dragging, false);
      oc.destroy();

      // 3-4. App double-complete guard & hatch reveal button lock & hold blur cancel
      const restHoldBtn = createMockElement("button");
      const parentHoldBtn = createMockElement("button");
      const resultHomeBtn = createMockElement("button");
      const resultOverlay = createMockElement("div");
      const overlayParent = createMockElement("div");
      overlayParent.hidden = true;
      const ids = new Map([
        ["game-canvas", createMockCanvas(375, 667)],
        ["overlay-result", resultOverlay],
        ["btn-result-home", resultHomeBtn],
        ["btn-rest-parent-hold", restHoldBtn],
        ["btn-parent-hold", parentHoldBtn],
        ["overlay-parent", overlayParent]
      ]);
      env.mockDoc.getElementById = (id) => ids.get(id) || null;
      const app = new App();
      app.launchGame("starStep");
      const starsBefore = app.storage.getActiveProfile().stars;
      const ok1 = app._handleGameComplete("starStep", { starsEarned: 2, accuracyPct: 100 });
      const ok2 = app._handleGameComplete("starStep", { starsEarned: 2, accuracyPct: 100 });
      assert.equal(ok1, true);
      assert.equal(ok2, false);
      assert.equal(app.storage.getActiveProfile().stars, starsBefore + 2);

      // Hatch completed && !revealed stays locked during _handleParentPlayTimeChanged
      app._hatchState = { completed: true, revealed: false, step: 3, maxSteps: 3 };
      resultOverlay.hidden = false;
      app._setResultButtonsDisabled(true);
      app._handleParentPlayTimeChanged();
      assert.equal(resultHomeBtn.disabled, true);

      // Hold button cancels cleanly on window.blur
      restHoldBtn.dispatch("pointerdown", { pointerId: 99 });
      assert.equal(app._restHoldPointerId, 99);
      env.mockWindow.dispatch("blur");
      assert.equal(app._restHoldPointerId, null);

      parentHoldBtn.dispatch("pointerdown", { pointerId: 88 });
      assert.equal(app.parentDashboard._holdPointerId, 88);
      env.mockWindow.dispatch("blur");
      assert.equal(app.parentDashboard._holdPointerId, null);

      app.stopActiveGame();
      app.destroy();
    } finally {
      env.restore();
    }
  });
});
