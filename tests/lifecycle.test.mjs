import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GameLoop } from "../js/core/gameLoop.js";
import { SoundSynth } from "../js/audio/synth.js";
import { StorageManager } from "../js/core/storage.js";
import { CREATURES } from "../js/core/creatures.js";
import { HomeView } from "../js/ui/homeView.js";
import { CollectionView } from "../js/ui/collectionView.js";
import { ParentDashboard, buildParentCoachingAdvice } from "../js/ui/parentDashboard.js";
import { StarStepGame } from "../js/games/starStep.js";
import { SpinGateGame } from "../js/games/spinGate.js";
import { OrbitCatchGame } from "../js/games/orbitCatch.js";
import { HiraganaBeatGame, KanjiSlashGame, computeBrushWidthFromSpeed } from "../js/games/traceRhythm.js";
import { ReadHopGame } from "../js/games/readHop.js";
import { NumBeamGame } from "../js/games/numBeam.js";
import { App } from "../js/main.js";

function createMockElement(tag = "div") {
  const listeners = new Map();
  const classes = new Set();
  const children = [];
  const el = {
    tagName: tag.toUpperCase(),
    className: "",
    innerHTML: "",
    textContent: "",
    hidden: false,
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
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener: (type, fn) => {
      const list = listeners.get(type) || [];
      listeners.set(type, list.filter((f) => f !== fn));
    },
    dispatch: (type, ev = {}) => {
      for (const fn of listeners.get(type) || []) fn({ currentTarget: el, stopPropagation: () => {}, preventDefault: () => {}, ...ev });
    },
    querySelector: (sel) => el._queryMap?.get(sel) || null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 360, bottom: 250, width: 360, height: 40 })
  };
  return el;
}

function createMockReadHopParent(canvas) {
  const parent = createMockElement("div");
  parent._rect = { width: 375, height: 600 };
  parent.getBoundingClientRect = () => parent._rect;
  canvas.parentElement = parent;
  return parent;
}

function installBrowserEnv(width = 375, height = 600) {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;
  const prevResizeObserver = globalThis.ResizeObserver;

  const winListeners = new Map();
  const vvListeners = new Map();
  let speechCancels = 0;
  let speechSpeaks = 0;
  let lastUtterance = null;
  let rafIdSeq = 1;
  const rafQueue = new Map();
  const roInstances = [];

  const mockWindow = {
    innerWidth: width,
    innerHeight: height,
    devicePixelRatio: 1,
    speechSynthesis: {
      cancel: () => { speechCancels += 1; },
      speak: (utter) => {
        speechSpeaks += 1;
        lastUtterance = utter;
      }
    },
    visualViewport: {
      addEventListener: (t, fn) => {
        if (!vvListeners.has(t)) vvListeners.set(t, []);
        vvListeners.get(t).push(fn);
      },
      removeEventListener: (t, fn) => {
        const list = vvListeners.get(t) || [];
        vvListeners.set(t, list.filter((f) => f !== fn));
      }
    },
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    removeEventListener: (t, fn) => {
      const list = winListeners.get(t) || [];
      winListeners.set(t, list.filter((f) => f !== fn));
    }
  };

  globalThis.window = mockWindow;
  globalThis.SpeechSynthesisUtterance = function (text) {
    this.text = text;
  };
  globalThis.ResizeObserver = class {
    constructor(cb) {
      this.cb = cb;
      this.disconnected = false;
      this.observed = [];
      roInstances.push(this);
    }
    observe(target) { this.observed.push(target); }
    disconnect() { this.disconnected = true; }
  };
  globalThis.requestAnimationFrame = (fn) => {
    const id = rafIdSeq++;
    rafQueue.set(id, fn);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    rafQueue.delete(id);
  };

  const mockSoundBtn = createMockElement("button");
  globalThis.document = {
    getElementById: (id) => (id === "btn-game-sound" ? mockSoundBtn : null),
    createElement: (tag) => {
      const el = createMockElement(tag);
      if (tag === "div") {
        const soundHint = createMockElement("div");
        const bookCard = createMockElement("div");
        const meterBar = createMockElement("div");
        const meterStory = createMockElement("span");
        const meterFill = createMockElement("div");
        const meterStars = createMockElement("span");
        const meterBadge = createMockElement("span");
        const cardMain = createMockElement("div");
        const cardListen = createMockElement("button");
        const chunksFlow = createMockElement("div");
        const finaleView = createMockElement("div");
        const finaleMoras = createMockElement("strong");
        const finaleStars = createMockElement("span");
        const finaleLabel = createMockElement("span");
        const quizPrompt = createMockElement("div");
        const controls = createMockElement("div");
        const btnListen = createMockElement("button");
        const btnNext = createMockElement("button");
        el._queryMap = new Map([
          [".readhop-sound-hint", soundHint],
          [".readhop-book-card", bookCard],
          [".readhop-meter-bar", meterBar],
          [".readhop-meter-story", meterStory],
          [".readhop-meter-fill", meterFill],
          [".readhop-meter-stars", meterStars],
          [".readhop-meter-badge", meterBadge],
          [".readhop-card-main", cardMain],
          [".readhop-card-listen", cardListen],
          [".readhop-chunks-flow", chunksFlow],
          [".readhop-finale-view", finaleView],
          [".readhop-finale-moras", finaleMoras],
          [".readhop-finale-stars", finaleStars],
          [".readhop-finale-label", finaleLabel],
          [".readhop-quiz-prompt", quizPrompt],
          [".readhop-controls", controls],
          [".readhop-btn-listen", btnListen],
          [".readhop-btn-next", btnNext]
        ]);
      }
      return el;
    }
  };

  return {
    get speechCancels() { return speechCancels; },
    get speechSpeaks() { return speechSpeaks; },
    get lastUtterance() { return lastUtterance; },
    rafQueue,
    roInstances,
    winListeners,
    vvListeners,
    mockSoundBtn,
    restore() {
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
      globalThis.ResizeObserver = prevResizeObserver;
    }
  };
}

function createCanvas(width = 375, height = 600, { throwOnCapture = false } = {}) {
  const listeners = new Map();
  const captured = new Set();
  const released = [];
  const noop = () => {};
  const ctx = {
    save: noop, restore: noop, translate: noop, rotate: noop, scale: noop,
    setTransform: noop, beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    quadraticCurveTo: noop,
    arc: noop, ellipse: noop, roundRect: noop, fillRect: noop, strokeRect: noop, clearRect: noop,
    fill: noop, stroke: noop, fillText: noop, strokeText: noop, setLineDash: noop,
    measureText: () => ({ width: 40 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop })
  };
  const rect = { left: 0, top: 0, width, height };
  const parent = {
    getBoundingClientRect: () => rect,
    children: [],
    appendChild: (c) => { c.parentNode = parent; parent.children.push(c); return c; }
  };
  return {
    width,
    height,
    clientWidth: width,
    style: {},
    parentElement: parent,
    captured,
    released,
    setSize(w, h) {
      rect.width = w;
      rect.height = h;
      this.clientWidth = w;
    },
    getBoundingClientRect: () => ({ ...rect }),
    getContext: () => ctx,
    setPointerCapture: (id) => {
      if (throwOnCapture) throw new Error("NotSupportedError");
      captured.add(id);
    },
    hasPointerCapture: (id) => captured.has(id),
    releasePointerCapture: (id) => {
      captured.delete(id);
      released.push(id);
    },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener: (type, fn) => {
      const list = listeners.get(type) || [];
      listeners.set(type, list.filter((f) => f !== fn));
    },
    dispatch: (type, x, y, pointerId = 1) => {
      const ev = { clientX: x, clientY: y, pointerId, preventDefault: noop };
      for (const fn of listeners.get(type) || []) fn(ev);
    }
  };
}

function createStorage() {
  const map = new Map();
  return new StorageManager({
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v))
  });
}

describe("Lifecycle, Resize, PointerId & Speech Safety", () => {
  it("GameLoop removes 400px height clamp, guards _frame after stop(), and cleans up observers", () => {
    const env = installBrowserEnv(667, 315);
    try {
      const canvas = createCanvas(667, 315);
      let renderCount = 0;
      let loopRef = null;
      loopRef = new GameLoop(canvas, {
        onUpdate: () => {
          loopRef.stop();
        },
        onRender: () => {
          renderCount += 1;
        }
      });

      // 400px固定クランプ廃止で親要素の実寸高さ315pxを反映
      assert.equal(loopRef.width, 667);
      assert.equal(loopRef.height, 315);
      assert.equal(canvas.style.height, "315px");
      assert.equal(env.roInstances.length, 1);
      assert.equal(env.vvListeners.get("resize").length, 1);

      // onUpdate内でstop()された場合、同フレームのonRenderと次フレームrAFは実行されない
      loopRef.start();
      const firstRafCount = env.rafQueue.size;
      assert.equal(firstRafCount, 1);
      const frameFn = [...env.rafQueue.values()][0];
      env.rafQueue.clear();
      frameFn(performance.now() + 16);
      assert.equal(renderCount, 0);
      assert.equal(env.rafQueue.size, 0);

      // destroy() で ResizeObserver・window・visualViewport を全て解放
      loopRef.destroy();
      assert.equal(env.roInstances[0].disconnected, true);
      assert.equal(env.vvListeners.get("resize").length, 0);
      assert.equal(env.winListeners.get("resize").length, 0);
    } finally {
      env.restore();
    }
  });

  it("SoundSynth.setMuted(true) cancels active speechSynthesis immediately", () => {
    const env = installBrowserEnv();
    try {
      const synth = new SoundSynth(false);
      synth.speakJapanese("あいうえお");
      assert.equal(env.speechSpeaks, 1);
      const cancelsBefore = env.speechCancels;
      synth.setMuted(true);
      assert.equal(env.speechCancels, cancelsBefore + 1);
    } finally {
      env.restore();
    }
  });

  it("SoundSynth builds MasterGain+LPF+Compressor bus, recovers from interrupted, caps voices, and avoids iOS cancel+speak silence", async () => {
    const env = installBrowserEnv();
    const createdNodes = { oscillators: [], sources: [], filters: [], compressors: [], gains: [] };
    let fakeTime = 1.0;

    class MockParam {
      constructor(v = 0) {
        this.value = v;
        this.events = [];
      }
      setValueAtTime(v, t) { this.value = v; this.events.push(["set", v, t]); }
      linearRampToValueAtTime(v, t) { this.value = v; this.events.push(["linear", v, t]); }
      exponentialRampToValueAtTime(v, t) { this.value = v; this.events.push(["exp", v, t]); }
      cancelScheduledValues(t) { this.events.push(["cancel", t]); }
    }

    class MockAudioContext {
      constructor() {
        this.state = "interrupted";
        this.sampleRate = 44100;
        this.destination = { id: "dest" };
        this._listeners = new Map();
      }
      get currentTime() { return fakeTime; }
      addEventListener(t, fn) {
        if (!this._listeners.has(t)) this._listeners.set(t, []);
        this._listeners.get(t).push(fn);
      }
      createGain() {
        const g = { gain: new MockParam(1), connect: () => {}, disconnect: () => {} };
        createdNodes.gains.push(g);
        return g;
      }
      createBiquadFilter() {
        const f = { type: "lowpass", frequency: new MockParam(350), Q: new MockParam(1), connect: () => {}, disconnect: () => {} };
        createdNodes.filters.push(f);
        return f;
      }
      createDynamicsCompressor() {
        const c = {
          threshold: new MockParam(-24),
          knee: new MockParam(30),
          ratio: new MockParam(12),
          attack: new MockParam(0.003),
          release: new MockParam(0.25),
          connect: () => {},
          disconnect: () => {}
        };
        createdNodes.compressors.push(c);
        return c;
      }
      createOscillator() {
        const o = {
          type: "sine",
          frequency: new MockParam(440),
          connect: () => {},
          disconnect: () => {},
          start: (t) => { o.startedAt = t; },
          stop: (t) => { o.stoppedAt = t; },
          onended: null
        };
        createdNodes.oscillators.push(o);
        return o;
      }
      createBuffer(ch, len, sr) {
        const data = new Float32Array(len);
        return { numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: () => data };
      }
      createBufferSource() {
        const s = {
          buffer: null,
          connect: () => {},
          disconnect: () => {},
          start: (t) => { s.startedAt = t; },
          stop: (t) => { s.stoppedAt = t; },
          onended: null
        };
        createdNodes.sources.push(s);
        return s;
      }
      async resume() {
        this.state = "running";
      }
    }

    globalThis.window.AudioContext = MockAudioContext;
    try {
      const synth = new SoundSynth(false);
      // interrupted からのアンロックで1サンプル無音Buffer + resume() + pending cue再生
      synth.playTap();
      assert.ok(createdNodes.sources.length >= 1, "1-sample silent unlock buffer must start");
      assert.equal(createdNodes.compressors.length, 1);
      assert.ok(createdNodes.filters.some((f) => f.type === "lowpass"));
      assert.equal(synth.ctx.state, "running");
      await Promise.resolve();
      await Promise.resolve();
      assert.ok(createdNodes.oscillators.length >= 1, "queued tap must play once resume completes");

      // _noiseBurst は0msアタックせず 0.0001 からランプ立ち上げすること
      const sourcesBefore = createdNodes.sources.length;
      const gainsBefore = createdNodes.gains.length;
      synth._noiseBurst({ duration: 0.06, volume: 0.07 });
      assert.equal(createdNodes.sources.length, sourcesBefore + 1);
      const noiseGain = createdNodes.gains[gainsBefore];
      assert.equal(noiseGain.gain.events[0][0], "set");
      assert.ok(noiseGain.gain.events[0][1] <= 0.001);
      assert.equal(noiseGain.gain.events[1][0], "linear");

      // 同時発音上限(8)を超えた場合も _activeVoices は上限以内に保たれる
      for (let i = 0; i < 12; i++) {
        synth._tone(440 + i * 20, { duration: 0.5 });
      }
      assert.ok(synth._activeVoices.length <= 8);

      // ミュート切替時に masterGain を 0 へフェードしアクティブボイスを停止
      synth.setMuted(true);
      const lastMasterEvent = synth.masterGain.gain.events[synth.masterGain.gain.events.length - 1];
      assert.equal(lastMasterEvent[0], "linear");
      assert.equal(lastMasterEvent[1], 0);
      assert.equal(synth._activeVoices.length, 0);

      // 発話中 (speaking=true) の cancel() 直後は遅延 speak() で iOS 無音化を回避
      synth.setMuted(false);
      globalThis.window.speechSynthesis.speaking = true;
      const speaksBefore = env.speechSpeaks;
      synth.speakJapanese("おはよう");
      assert.equal(env.speechSpeaks, speaksBefore, "must not call speak() synchronously while speaking=true");
      await new Promise((r) => setTimeout(r, 90));
      assert.equal(env.speechSpeaks, speaksBefore + 1);
      synth.stopSpeech();
    } finally {
      env.restore();
    }
  });

  it("TraceRhythmGame isolates pointerId against multi-touch, releases capture, and stops loop on finish", () => {
    const env = installBrowserEnv(375, 600);
    try {
      const storage = createStorage();
      const synth = new SoundSynth(true);
      const canvas = createCanvas(375, 600);
      const game = new HiraganaBeatGame(canvas, { storage, synth });
      game.start();
      game.memoryPhaseTimer = 0;

      const s0 = game.resampledCurrent[0];
      const p0 = game._padToScreen(s0);
      const mid = game.resampledCurrent[3];
      const pm = game._padToScreen(mid);

      // 1本目の指 (pointerId=10) で描画開始
      canvas.dispatch("pointerdown", p0.x, p0.y, 10);
      assert.equal(game.isDrawing, true);
      assert.equal(game.activePointerId, 10);
      canvas.dispatch("pointermove", pm.x, pm.y, 10);
      const ptsCountAfterMove = game.userPoints.length;
      const progAfterMove = game.liveProgress;

      // 2本目の指 (pointerId=20) で別箇所を触って離しても、ストロークがリセット・強制終了されない
      canvas.dispatch("pointerdown", 20, 580, 20);
      canvas.dispatch("pointermove", 40, 580, 20);
      canvas.dispatch("pointerup", 40, 580, 20);
      assert.equal(game.isDrawing, true);
      assert.equal(game.activePointerId, 10);
      assert.equal(game.userPoints.length, ptsCountAfterMove);
      assert.equal(game.liveProgress, progAfterMove);

      // 1本目の指が離れると releasePointerCapture される
      canvas.dispatch("pointerup", pm.x, pm.y, 10);
      assert.equal(game.activePointerId, null);
      assert.ok(canvas.released.includes(10));

      // リサイズ時 (横向き 540x315) でもパッドが画面内に収まる
      canvas.setSize(540, 315);
      game.loop.resize();
      assert.ok(game.padY + game.padSize <= 315);

      // _finishSession() で loop.stop() される
      game._finishSession();
      assert.equal(game.loop.running, false);

      // destroy() でも capture 解放
      const kGame = new KanjiSlashGame(canvas, { storage, synth });
      kGame.start();
      const ks0 = kGame._padToScreen(kGame.resampledCurrent[0]);
      canvas.dispatch("pointerdown", ks0.x, ks0.y, 33);
      kGame.destroy();
      assert.equal(kGame.destroyed, true);
      assert.ok(canvas.released.includes(33));

      // 音ON時は文字開始・クリア時に speakJapanese が呼ばれ、destroy で stopSpeech される
      const loudSynth = new SoundSynth(false);
      const loudGame = new HiraganaBeatGame(canvas, { storage, synth: loudSynth });
      const speaksBefore = env.speechSpeaks;
      loudGame.start();
      assert.equal(env.speechSpeaks, speaksBefore + 1, "start/_loadChar should speak glyph intro when unmuted");
      loudGame.strokeIndex = loudGame.currentStrokes.length - 1;
      loudGame._applyStrokeHit({ hit: true, grade: "perfect", accuracy: 0.95 });
      assert.equal(env.speechSpeaks, speaksBefore + 2, "char clear should speak glyph reading when unmuted");
      const cancelsBefore = env.speechCancels;
      loudGame.destroy();
      assert.ok(env.speechCancels > cancelsBefore, "destroy should cancel active speech");
    } finally {
      env.restore();
    }
  });

  it("SpinGateGame protects setPointerCapture, isolates multi-finger buttons/swipe, resets on destroy, and fits landscape", () => {
    const env = installBrowserEnv(540, 315);
    try {
      const storage = createStorage();
      const synth = new SoundSynth(true);
      const canvas = createCanvas(540, 315, { throwOnCapture: true });
      const game = new SpinGateGame(canvas, { storage, synth });
      game.start();

      const btns = game._getControlButtons(540);
      assert.ok(btns[0].bottom <= 315, "landscape control bar must fit inside 315px canvas");

      const leftBtn = btns.find((b) => b.id === "left");
      const rotBtn = btns.find((b) => b.id === "rotate");

      // 両手同時ボタン押下 + フィールドスワイプが互いに干渉しない
      const rotBefore = game.piece.rotation;
      canvas.dispatch("pointerdown", leftBtn.x, leftBtn.y, 1);
      canvas.dispatch("pointerdown", rotBtn.x, rotBtn.y, 2);
      assert.equal(game.piece.rotation, (rotBefore + 1) % 4);
      assert.equal(game.buttonPointers.size, 2);

      canvas.dispatch("pointerdown", 270, 120, 3);
      assert.equal(game.activePointer?.id, 3);
      canvas.dispatch("pointerup", leftBtn.x, leftBtn.y, 1);
      assert.equal(game.activePointer?.id, 3);

      game.destroy();
      assert.equal(game.destroyed, true);
      assert.equal(game.activePointer, null);
      assert.equal(game.buttonPointers.size, 0);
      assert.equal(game.pressedBtn, null);
    } finally {
      env.restore();
    }
  });

  it("OrbitCatchGame guards pointerdown after done, releases capture on destroy, and recomputes trajectory on resize", () => {
    const env = installBrowserEnv(375, 600);
    try {
      const storage = createStorage();
      const synth = new SoundSynth(true);
      const canvas = createCanvas(375, 600);
      const game = new OrbitCatchGame(canvas, { storage, synth });
      game.start();
      game.orderBannerTimer = 0;
      game._spawnBall();
      assert.equal(game.balls.length, 1);

      // ボールを右寄りに配置してから画面を狭く横向きリサイズ
      const ball = game.balls[0];
      ball.x = 340;
      ball.y = 120;
      ball.vx = 180;
      ball.vy = 200;

      canvas.setSize(300, 315);
      game.loop.resize();
      const boundsRight = 300 - game.wallMargin - 22;
      assert.ok(ball.x <= boundsRight);
      assert.equal(ball.traj.points[ball.traj.points.length - 1].y, game.catcherY);

      // done 中のタップは無視される
      game.done = true;
      canvas.dispatch("pointerdown", 100, 300, 9);
      assert.equal(game.activePointerId, null);

      // destroy() で activePointerId を解放し releasePointerCapture を呼ぶ
      game.done = false;
      canvas.dispatch("pointerdown", 100, 200, 11);
      assert.equal(game.activePointerId, 11);
      game.destroy();
      assert.equal(game.activePointerId, null);
      assert.ok(canvas.released.includes(11));
    } finally {
      env.restore();
    }
  });

  it("StarStepGame sets destroyed guard, stops loop on finish, and updates lumi position on resize", () => {
    const env = installBrowserEnv(390, 700);
    try {
      const storage = createStorage();
      const synth = new SoundSynth(true);
      const canvas = createCanvas(390, 700);
      const game = new StarStepGame(canvas, { storage, synth });
      game.start();

      const initialX = game.lumi.x;
      const initialY = game.lumi.y;
      canvas.setSize(540, 315);
      game.loop.resize();
      assert.notEqual(game.lumi.x, initialX);
      assert.notEqual(game.lumi.y, initialY);
      assert.ok(game.gridOriginY + game.gridTotalSize <= 315);

      game._finishSession();
      assert.equal(game.loop.running, false);

      game.destroy();
      assert.equal(game.destroyed, true);
      const attemptsBefore = game.sessionAttempts;
      canvas.dispatch("pointerdown", 200, 200, 1);
      assert.equal(game.sessionAttempts, attemptsBefore);
    } finally {
      env.restore();
    }
  });

  it("ReadHopGame guards stepping, stops speech on transitions/mute/destroy, clears DOM refs, and fits landscape bubbles", () => {
    const env = installBrowserEnv(375, 667);
    try {
      const storage = createStorage();
      const synth = new SoundSynth(false);
      const canvas = createCanvas(375, 667);
      const game = new ReadHopGame(canvas, { storage, synth });
      game.start();

      // isStepping 中の「🔊 きく」連打をブロック
      game.isStepping = true;
      const speaksBefore = env.speechSpeaks;
      game._handleListenTap(game.listenBtnEl, false);
      assert.equal(env.speechSpeaks, speaksBefore);
      game.isStepping = false;

      // _advanceChunk / _enterQuizPhase / _loadStory で stopSpeech が呼ばれる
      const c0 = env.speechCancels;
      game._advanceChunk();
      assert.ok(env.speechCancels > c0);

      // ジャンプ中のリサイズでも jumpT を維持して新座標へ追従
      game.lumi.jumpT = 0.5;
      canvas.setSize(540, 315);
      game.loop.resize();
      assert.equal(game.lumi.jumpT, 0.5);

      // クイズフェーズで個別プロンプト反映＆横向き狭高 (540x315) でも全バブルが画面内に収まる
      game._enterQuizPhase();
      assert.equal(game.quizPromptEl.textContent, game.currentStory.prompt);
      for (const b of game.bubbles) {
        assert.ok(b.baseY - b.radius >= 0, "bubble top inside canvas");
        assert.ok(b.baseY + b.radius <= 315, "bubble bottom inside canvas");
        assert.ok(b.baseX - b.radius >= 0 && b.baseX + b.radius <= 540, "bubble horizontally inside canvas");
      }

      // _finishSession で loop.stop() & stopSpeech()
      const c1 = env.speechCancels;
      game._finishSession();
      assert.equal(game.loop.running, false);
      assert.ok(env.speechCancels > c1);

      // destroy() で全 DOM 参照を null 化し overlayEl を DOM から除去
      game.destroy();
      assert.equal(game.destroyed, true);
      assert.equal(game.overlayEl, null);
      assert.equal(game.bookCardEl, null);
      assert.equal(game.meterBarEl, null);
      assert.equal(game.meterStoryEl, null);
      assert.equal(game.meterFillEl, null);
      assert.equal(game.meterStarsEl, null);
      assert.equal(game.meterBadgeEl, null);
      assert.equal(game.cardMainEl, null);
      assert.equal(game.chunksFlowEl, null);
      assert.equal(game.controlsEl, null);
      assert.equal(game.quizPromptEl, null);
      assert.equal(game.cardListenBtnEl, null);
      assert.equal(game.finaleViewEl, null);
      assert.equal(game.finaleMorasEl, null);
      assert.equal(game.finaleStarsEl, null);
      assert.equal(game.finaleLabelEl, null);
      assert.equal(game.soundHintEl, null);
    } finally {
      env.restore();
    }
  });

  it("SoundSynth.speakJapanese triggers onStart/onEnd and ReadHop runs synced preview (sound & muted) + finale phase", () => {
    const env = installBrowserEnv(375, 667);
    try {
      const synth = new SoundSynth(false);
      let started = 0;
      let ended = 0;
      synth.speakJapanese("あかい りんご", {
        onStart: () => { started += 1; },
        onEnd: () => { ended += 1; }
      });
      env.lastUtterance.onstart();
      assert.equal(started, 1);
      assert.equal(ended, 0);
      env.lastUtterance.onend();
      assert.equal(ended, 1);

      // ReadHop: 音ON時の全体通し再生 → onstart で 1文節目に .is-speaking 点灯、onend で解除
      const storage = createStorage();
      const canvas = createCanvas(375, 667);
      let completedSummary = null;
      const game = new ReadHopGame(canvas, {
        storage,
        synth,
        onComplete: (s) => { completedSummary = s; }
      });
      game.start();
      game._handleListenTap(game.cardListenBtnEl, true);
      assert.ok(env.lastUtterance);
      env.lastUtterance.onstart();
      assert.equal(game.chunksFlowEl.children[0].classList.contains("is-speaking"), true);
      // 160ms未満の即終了は無視して視覚プレビュー継続、停止でクリア
      game._clearSpeechTimers();
      game._resetWaveClasses(true);
      assert.equal(game.chunksFlowEl.children[0].classList.contains("is-speaking"), false);

      // 無音時もナッジ＋視覚プレビューが動作する
      synth.setMuted(true);
      let nudged = false;
      game.onSoundNudge = () => { nudged = true; };
      game._handleListenTap(game.listenBtnEl, false);
      assert.equal(nudged, true);
      assert.equal(game.chunksFlowEl.children[0].classList.contains("is-speaking"), true);

      // 4話クリア後のフィナーレ演出（phase='finale'）→ タップで即完了しサマリー通知
      game.storyIndex = 3;
      game.starsEarned = 4;
      game.totalMorasRead = 56;
      game.storyRhythms = [{ stars: 3, label: "♪ ぴったりリズム！" }];
      game._enterFinalePhase();
      assert.equal(game.phase, "finale");
      assert.equal(game.finaleViewEl.hidden, false);
      assert.equal(game.meterBarEl.hidden, true);
      game._render(canvas.getContext("2d"), 375, 667, 1000);
      game._handleCanvasPointerDown({ preventDefault: () => {}, clientX: 100, clientY: 100 });
      assert.equal(game.done, true);
      assert.ok(completedSummary && completedSummary.totalMoras === 56 && completedSummary.starsEarned === 3);
      assert.match(completedSummary.customMessage, /56もじ/);
      game.destroy();
    } finally {
      env.restore();
    }
  });

  it("NumBeamGame guards destroyed/pointerId/capture, fits portrait & landscape without overlap, prevents merge deadlock, and stops loop on finish", () => {
    const env = installBrowserEnv(375, 667);
    try {
      const storage = createStorage();
      const synth = new SoundSynth(true);

      // 1. setPointerCapture 例外耐性 & 縦画面(375x667) / 横向き狭高(540x315) レイアウト検証
      const throwCanvas = createCanvas(375, 667, { throwOnCapture: true });
      let completedSummary = null;
      const game = new NumBeamGame(throwCanvas, {
        storage,
        synth,
        onComplete: (summary) => { completedSummary = summary; }
      });
      game.start();

      // 初回1手目は指ガイドが点灯し、全オーブが48px以上かつ星雲ブロックと重ならない
      assert.equal(game.isFirstEverStep, true);
      assert.equal(game.assistState.showHandGuide, true);
      assert.ok(game.orbRadius >= 24, "portrait orb diameter must be >= 48px");
      assert.ok(game.block.y + game.block.h < game.dockY - game.orbRadius, "block must not overlap orb dock in portrait");
      for (const orb of game.handOrbs) {
        assert.ok(orb.homeX - orb.radius >= 0 && orb.homeX + orb.radius <= 375);
        assert.ok(orb.homeY + orb.radius <= 667);
      }

      // 横向き狭高 (540x315) へリサイズしても2段テンフレーム含め画面内に収まり重ならない
      storage.getGameStats("numBeam").skill = 5.0; // Tier 3 (CARRY_ADD 2段テンフレーム)
      storage.getGameStats("numBeam").plays = 1;
      game._startWave();
      throwCanvas.setSize(540, 315);
      game.loop.resize();
      assert.ok(game.orbRadius >= 24, "landscape orb diameter must be >= 48px");
      assert.ok(game.block.y + game.block.h <= game.blockLimitY);
      assert.ok(game.blockLimitY < game.dockY - game.orbRadius, "block limit must stay above orb dock in landscape");
      for (const orb of game.handOrbs) {
        assert.ok(orb.homeX - orb.radius >= 0 && orb.homeX + orb.radius <= 540, "orb horizontally inside 540px");
        assert.ok(orb.homeY - orb.radius >= game.block.y + game.block.h, "orb below nebula block in 315px");
        assert.ok(orb.homeY + orb.radius <= 315, "orb bottom inside 315px");
      }

      // 全4モードの _render が例外なく動作することを確認
      for (const skill of [1.5, 3.0, 5.0, 7.5]) {
        storage.getGameStats("numBeam").skill = skill;
        game._startWave();
        game._render(throwCanvas.getContext("2d"), 540, 315, 1000);
      }

      // setPointerCapture が例外を投げても安全に操作継続できる
      const firstOrb = game.handOrbs[0];
      throwCanvas.dispatch("pointerdown", firstOrb.x, firstOrb.y, 7);
      assert.equal(game.activePointerId, 7);
      throwCanvas.dispatch("pointercancel", firstOrb.x, firstOrb.y, 7);
      assert.equal(game.activePointerId, null);

      // 誤合体オーバーシュート時の自動分解復元 & バッジタップ手動分解（デッドロックゼロ保証）
      storage.getGameStats("numBeam").skill = 3.2;
      game._startWave();
      game.wave.mode = "make10";
      game.wave.base = 5;
      game.wave.charged = 5;
      game.wave.target = 10;
      game.wave.answerValue = 5;
      game.wave.allowMerge = true;
      game.handOrbs = [2, 3, 4, 1].map((v, i) => game._createVisualOrb({ id: `t_${i}`, value: v, parts: [v] }, i));
      game._computeLayout(540, 315);

      const orb3 = game.handOrbs.find((o) => o.value === 3);
      const orb4 = game.handOrbs.find((o) => o.value === 4);
      game._attemptMerge(orb3, orb4);
      const merged7 = game.handOrbs.find((o) => o.value === 7);
      assert.ok(merged7 && merged7.isMerged, "3+4 should merge into 7");

      // 合体オーブ7を発射してオーバーシュート → parts [3, 4] へ自動分解復元され可解状態へ戻る
      game._fireBeamFromOrb(merged7);
      game._update(0.3);
      assert.equal(game.handOrbs.some((o) => o.value === 7), false, "overshoot merged orb must auto-split");
      assert.equal(game._isHandSolvableForCurrentState(), true, "hand must remain solvable after overshoot auto-split");

      // 合体バッジタップによる手動分解
      const mA = game.handOrbs.find((o) => o.value === 2);
      const mB = game.handOrbs.find((o) => o.value === 4);
      game._attemptMerge(mA, mB);
      const merged6 = game.handOrbs.find((o) => o.value === 6);
      assert.ok(merged6 && merged6.isMerged);
      const badge = game._getSplitBadgePos(merged6);
      throwCanvas.dispatch("pointerdown", badge.x, badge.y, 12);
      assert.equal(game.handOrbs.some((o) => o.value === 6), false, "tapping split badge must split merged orb");
      assert.equal(game._isHandSolvableForCurrentState(), true);

      // _finishSession() で loop.stop() され、スター1..3が通知される
      game._finishSession();
      assert.equal(game.loop.running, false);
      assert.ok(completedSummary && completedSummary.starsEarned >= 1 && completedSummary.starsEarned <= 3);
      game.destroy();

      // 2. マルチタッチ隔離・destroy() 時のキャプチャ解放・破棄後ガード
      const capCanvas = createCanvas(375, 667);
      const g2 = new NumBeamGame(capCanvas, { storage, synth });
      g2.start();
      const targetOrb = g2.handOrbs[0];
      capCanvas.dispatch("pointerdown", targetOrb.x, targetOrb.y, 41);
      assert.equal(g2.activePointerId, 41);
      assert.equal(g2.dragOrbId, targetOrb.id);

      // 2本目の指 (pointerId=42) の down/move/up は完全に無視される
      const secondOrb = g2.handOrbs[1];
      capCanvas.dispatch("pointerdown", secondOrb.x, secondOrb.y, 42);
      capCanvas.dispatch("pointermove", secondOrb.x, secondOrb.y - 40, 42);
      capCanvas.dispatch("pointerup", secondOrb.x, secondOrb.y - 40, 42);
      assert.equal(g2.activePointerId, 41);
      assert.equal(g2.dragOrbId, targetOrb.id);

      // destroy() で activePointerId を解放し releasePointerCapture を呼ぶ
      g2.destroy();
      assert.equal(g2.destroyed, true);
      assert.equal(g2.activePointerId, null);
      assert.ok(capCanvas.released.includes(41));

      // destroy 後の pointerdown は無視される
      capCanvas.dispatch("pointerdown", targetOrb.x, targetOrb.y, 55);
      assert.equal(g2.activePointerId, null);

      // 3. 375x599 縦画面レイアウト、レーザー残光/ポップ、誤発射防止・✂境界回帰テスト
      const pCanvas = createCanvas(375, 599);
      storage.getGameStats("numBeam").skill = 5.0; // Tier 3 (CARRY_ADD 2段)
      storage.getGameStats("numBeam").plays = 1;
      const g3 = new NumBeamGame(pCanvas, { storage, synth });
      g3.start();
      assert.ok(g3.orbRadius >= 32, `portrait 4-orb radius must be >= 32 (got ${g3.orbRadius})`);
      const twoFrameMetrics = g3._getTenFrameMetrics(g3.blockW, g3.blockH, true);
      const twoAspect = Math.max(twoFrameMetrics.cellW, twoFrameMetrics.cellH) / Math.min(twoFrameMetrics.cellW, twoFrameMetrics.cellH);
      assert.ok(twoAspect <= 1.4, `portrait 2-row ten-frame cell aspect must be <= 1.4 (got ${twoAspect.toFixed(2)})`);
      const dockTop3 = g3.dockY - g3.orbRadius;
      assert.ok(dockTop3 - g3.launchLineY >= 44, "portrait launchLineY must stay well above orb dock");

      storage.getGameStats("numBeam").skill = 3.2; // Tier 2 (MAKE10 1段)
      g3._startWave();
      const oneFrameMetrics = g3._getTenFrameMetrics(g3.blockW, g3.blockH, false);
      const oneAspect = Math.max(oneFrameMetrics.cellW, oneFrameMetrics.cellH) / Math.min(oneFrameMetrics.cellW, oneFrameMetrics.cellH);
      assert.ok(oneAspect <= 1.4, `portrait 1-row ten-frame cell aspect must be <= 1.4 (got ${oneAspect.toFixed(2)})`);

      // 5オーブ時も最小タッチ径48px（半径24px以上）・非重複・非はみ出し
      g3.handOrbs = [1, 2, 3, 4, 5].map((v, i) => g3._createVisualOrb({ id: `p5_${i}`, value: v, parts: [v] }, i));
      g3._computeLayout(375, 599);
      assert.ok(g3.orbRadius >= 24 && g3.orbRadius * 2 >= 48, `portrait 5-orb touch diameter must be >= 48px (got r=${g3.orbRadius})`);
      for (let i = 0; i < g3.handOrbs.length; i++) {
        const o = g3.handOrbs[i];
        assert.ok(o.homeX - o.radius >= 0 && o.homeX + o.radius <= 375);
        if (i > 0) {
          const prev = g3.handOrbs[i - 1];
          assert.ok(o.homeX - prev.homeX > o.radius + prev.radius, "5 orbs must not overlap");
        }
      }

      // 横弧ドラッグ中に launchLineY 付近を横切って離しても誤発射しない（離した後はドックへ帰還）
      const dragStartOrb = g3.handOrbs[0];
      pCanvas.dispatch("pointerdown", dragStartOrb.x, dragStartOrb.y, 61);
      pCanvas.dispatch("pointermove", dragStartOrb.x + 88, g3.launchLineY, 61);
      pCanvas.dispatch("pointerup", dragStartOrb.x + 88, g3.launchLineY, 61);
      assert.equal(g3.activeBeam, null, "arc merge drag crossing launchLineY must not misfire");
      for (let i = 0; i < 30; i++) g3._update(1 / 60);

      // 真上フリックは正常発射し、着弾後に残光とソケット着火ポップが走る
      g3.wave.mode = "make10";
      g3.wave.base = 5;
      g3.wave.charged = 5;
      g3.wave.target = 10;
      g3.wave.answerValue = 5;
      const fireOrb = g3.handOrbs[1]; // value 2 (partial charge)
      pCanvas.dispatch("pointerdown", fireOrb.x, fireOrb.y, 62);
      pCanvas.dispatch("pointermove", fireOrb.x, fireOrb.y - 54, 62);
      pCanvas.dispatch("pointerup", fireOrb.x, fireOrb.y - 54, 62);
      assert.ok(g3.activeBeam && g3.muzzleFlash, "vertical upward flick must fire beam with muzzleFlash");
      g3._update(0.3);
      assert.equal(g3.activeBeam, null, "beam should land within 0.3s");
      assert.ok(g3.beamAfterglow.length >= 1, "beamAfterglow must persist after impact");
      assert.ok(g3.cellPopTimer > 0, "socket pop animation must trigger on hit");
      g3._render(pCanvas.getContext("2d"), 375, 599, 1200);
      g3._update(0.4);
      assert.equal(g3.beamAfterglow.length, 0, "beamAfterglow must fade out completely");

      // 合体オーブの内側コア右上タップは✂分解に吸われずオーブ本体を掴む
      g3._attemptMerge(g3.handOrbs[0], g3.handOrbs[1]);
      const mergedOrb = g3.handOrbs.find((o) => o.isMerged);
      assert.ok(mergedOrb);
      pCanvas.dispatch("pointerdown", mergedOrb.x + mergedOrb.radius * 0.32, mergedOrb.y - mergedOrb.radius * 0.32, 63);
      assert.equal(g3.dragOrbId, mergedOrb.id, "inner-core tap near split badge must select orb body, not split");
      pCanvas.dispatch("pointercancel", mergedOrb.x, mergedOrb.y, 63);
      const badge3 = g3._getSplitBadgePos(mergedOrb);
      pCanvas.dispatch("pointerdown", badge3.x, badge3.y, 64);
      assert.equal(g3.handOrbs.some((o) => o.id === mergedOrb.id), false, "tapping badge center must split merged orb");
      g3.destroy();
    } finally {
      env.restore();
    }
  });

  it("App.launchGame cancels pending launch rAF on rapid re-launch/back and resets HUD & speech", () => {
    const env = installBrowserEnv(375, 667);
    const prevNavigator = globalThis.navigator;
    try {
      const ids = new Map([
        ["screen-home", createMockElement("section")],
        ["screen-game", createMockElement("section")],
        ["screen-collection", createMockElement("section")],
        ["game-canvas", createCanvas(375, 667)],
        ["hud-progress", createMockElement("div")],
        ["hud-combo", createMockElement("div")],
        ["btn-sound", createMockElement("button")],
        ["btn-game-sound", env.mockSoundBtn],
        ["sound-toast", createMockElement("div")],
        ["btn-game-back", createMockElement("button")],
        ["btn-result-home", createMockElement("button")],
        ["btn-result-collection", createMockElement("button")],
        ["btn-result-replay", createMockElement("button")],
        ["btn-collection-back", createMockElement("button")],
        ["btn-creature-close", createMockElement("button")],
        ["btn-creature-favorite", createMockElement("button")],
        ["btn-parent-hold", createMockElement("button")],
        ["btn-parent-close", createMockElement("button")],
        ["btn-parent-reset", createMockElement("button")],
        ["btn-hero-mascot", createMockElement("button")],
        ["btn-open-collection", createMockElement("button")],
        ["overlay-result", createMockElement("div")],
        ["result-panel", createMockElement("div")],
        ["result-message", createMockElement("p")],
        ["hatch-stage", createMockElement("div")],
        ["hatch-prompt", createMockElement("p")],
        ["hatch-step-dots", createMockElement("div")],
        ["hatch-count-badge", createMockElement("span")],
        ["btn-hatch-egg", createMockElement("button")],
        ["hatch-egg-visual", createMockElement("span")],
        ["hatch-onomatopoeia", createMockElement("span")],
        ["hatch-hand-hint", createMockElement("span")],
        ["hatch-burst-layer", createMockElement("span")],
        ["hatch-box", createMockElement("div")],
        ["hatch-badge", createMockElement("div")],
        ["hatch-creature-wrap", createMockElement("div")],
        ["hatch-creature-name", createMockElement("div")],
        ["hatch-creature-desc", createMockElement("div")],
        ["result-egg-progress", createMockElement("div")],
        ["result-egg-icon", createMockElement("div")],
        ["result-egg-dots", createMockElement("div")],
        ["result-egg-remaining", createMockElement("span")],
        ["profile-bar", createMockElement("div")],
        ["home-total-stars", createMockElement("span")],
        ["home-creature-count", createMockElement("span")],
        ["home-egg-icon", createMockElement("div")],
        ["home-egg-dots", createMockElement("div")],
        ["home-egg-remaining", createMockElement("span")],
        ["game-cards", createMockElement("div")],
        ["collection-count-badge", createMockElement("div")],
        ["collection-grid", createMockElement("div")],
        ["overlay-creature", createMockElement("div")],
        ["creature-modal-art", createMockElement("button")],
        ["creature-modal-name", createMockElement("h3")],
        ["creature-modal-desc", createMockElement("p")],
        ["overlay-parent", createMockElement("div")],
        ["parent-hold-ring", createMockElement("circle")],
        ["parent-profile-label", createMockElement("span")],
        ["parent-spatial-score", createMockElement("span")],
        ["parent-spatial-bar", createMockElement("div")],
        ["parent-wm-score", createMockElement("span")],
        ["parent-wm-bar", createMockElement("div")],
        ["parent-chart", createCanvas(360, 130)],
        ["parent-stats-list", createMockElement("div")]
      ]);
      const baseGetById = globalThis.document.getElementById;
      globalThis.document.getElementById = (id) => ids.get(id) || baseGetById(id);
      globalThis.document.querySelectorAll = () => [];
      globalThis.document.addEventListener = () => {};
      Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });

      const app = new App();

      // 16ms以内に同じゲームを連続10回起動しても最後の1回のみ start() される
      let startCalls = 0;
      for (let i = 0; i < 10; i++) {
        app.launchGame("starStep");
        const g = app.activeGame;
        const origStart = g.start.bind(g);
        g.start = () => {
          startCalls += 1;
          origStart();
        };
      }
      assert.equal(env.rafQueue.size, 1, "only the latest launch rAF should remain queued");
      const pendingLaunch = [...env.rafQueue.values()][0];
      env.rafQueue.clear();
      pendingLaunch();
      assert.equal(startCalls, 1, "start() must execute exactly once");

      // HUD設定後、戻る押下時に stopActiveGame() でHUDクリア・speech停止・activeGameId=null
      app.hudProgress.innerHTML = "<span>★</span>";
      app.hudCombo.textContent = "🔥3";
      const cancelsBefore = env.speechCancels;
      ids.get("btn-game-back").dispatch("click");
      assert.equal(app.activeGame, null);
      assert.equal(app.activeGameId, null);
      assert.equal(app.hudProgress.innerHTML, "");
      assert.equal(app.hudCombo.textContent, "");
      assert.ok(env.speechCancels > cancelsBefore);

      // launchGame直後（rAF発火前）に戻る連打しても遅れてstart()しない
      app.launchGame("readHop");
      const g2 = app.activeGame;
      let lateStarted = false;
      g2.start = () => { lateStarted = true; };
      ids.get("btn-game-back").dispatch("click");
      assert.equal(env.rafQueue.size, 0);
      assert.equal(lateStarted, false);
      assert.equal(g2.destroyed, true);

      // ミュートON/OFF視覚フィードバック（音波リング・ポップ・キッズ向けトースト・一元化ナッジ）
      const homeSoundBtn = ids.get("btn-sound");
      const soundToast = ids.get("sound-toast");
      assert.equal(app.storage.isMuted(), true);
      homeSoundBtn.dispatch("click"); // OFF -> ON
      assert.equal(app.storage.isMuted(), false);
      assert.equal(homeSoundBtn.classList.contains("is-sound-pop-on"), true);
      assert.equal(homeSoundBtn.classList.contains("is-sound-ripple"), true);
      assert.equal(env.mockSoundBtn.classList.contains("is-sound-ripple"), true);
      assert.equal(soundToast.hidden, false);
      assert.equal(soundToast.dataset.kind, "on");
      assert.match(soundToast.textContent, /おとが でるよ/);

      homeSoundBtn.dispatch("click"); // ON -> OFF
      assert.equal(app.storage.isMuted(), true);
      assert.equal(homeSoundBtn.classList.contains("is-sound-pop-off"), true);
      assert.equal(soundToast.dataset.kind, "off");
      assert.match(soundToast.textContent, /しずかモード/);

      // ReadHopからの一元化ナッジが DOM直接クエリなしで動作し、音ONで即解除される
      app.launchGame("readHop");
      const rh = app.activeGame;
      const launchRh = [...env.rafQueue.values()][0];
      env.rafQueue.clear();
      launchRh?.();
      rh._handleListenTap(rh.listenBtnEl, false);
      assert.equal(env.mockSoundBtn.classList.contains("is-nudge"), true);
      assert.equal(rh.listenBtnEl.classList.contains("is-muted-nudge"), true);
      assert.equal(soundToast.dataset.kind, "nudge");
      env.mockSoundBtn.dispatch("click");
      assert.equal(env.mockSoundBtn.classList.contains("is-nudge"), false);
      assert.equal(rh.listenBtnEl.classList.contains("is-muted-nudge"), false);
      app.stopActiveGame();
    } finally {
      Object.defineProperty(globalThis, "navigator", { value: prevNavigator, configurable: true });
      env.restore();
    }
  });

  it("resets missStreak on game.start() and triggers safety assist + params refresh across all games", () => {
    const env = installBrowserEnv(375, 600);
    try {
      const synth = new SoundSynth(true);

      // 1. TraceRhythm (ghostGuide=true): 3連続ミスで memoryReviewTimer 延長 + 一時指デモ再点灯 + params 再評価
      const sTrace = createStorage();
      sTrace.getGameStats("kanjiSlash").skill = 7.2;
      sTrace.getGameStats("kanjiSlash").missStreak = 2; // 前セッション残存ミス
      const cTrace = createCanvas(375, 600);
      const trace = new KanjiSlashGame(cTrace, { storage: sTrace, synth });
      trace.start();
      assert.equal(sTrace.getGameStats("kanjiSlash").missStreak, 0, "start() must reset prior missStreak");
      assert.equal(trace.params.ghostGuide, true);
      trace._applyStrokeMiss({ reason: "wrong_start" }, 1000, [], 0);
      trace._applyStrokeMiss({ reason: "wrong_start" }, 1000, [], 0);
      assert.equal(trace.showFingerDemo, false);
      const skillBeforeSafety = trace.params.skill;
      trace._applyStrokeMiss({ reason: "wrong_start" }, 1000, [], 0);
      assert.ok(trace.params.skill < skillBeforeSafety);
      assert.ok(trace.memoryReviewTimer >= 2.0, "3rd miss in ghostGuide mode must extend memoryReviewTimer");
      assert.equal(trace.showFingerDemo, true, "3rd miss in ghostGuide mode must re-enable finger demo");
      trace._render(cTrace.getContext("2d"), 375, 600, 1000);
      trace.destroy();

      // 2. SpinGate: 3連続ミスで params 即時更新 + 次ゲートカーテン緩和＆ガイド発動
      const sSpin = createStorage();
      sSpin.getGameStats("spinGate").skill = 4.5;
      const cSpin = createCanvas(375, 600);
      const spin = new SpinGateGame(cSpin, { storage: sSpin, synth });
      spin.start();
      for (let i = 0; i < 3; i++) {
        spin.isOnboarding = false;
        spin.isOnboardingLane = false;
        spin.gate.resolved = false;
        spin.gate.y = spin.pieceY + 1;
        spin.piece.lane = (spin.gate.lane + 1) % spin.params.lanes;
        spin._update(0.016);
      }
      assert.ok(spin.params.skill < 4.5);
      assert.equal(spin.safetyAssistGates, 2);
      spin._spawnNextGate(false);
      assert.equal(spin.safetyAssistGates, 1);
      assert.equal(spin._isGateConcealed(), false, "safety assist relaxes curtain concealment");
      assert.ok(spin._getEffectiveCurtainOpacity() <= 0.22);
      spin._render(cSpin.getContext("2d"), 375, 600, 1000);
      spin.destroy();

      // 3. OrbitCatch: 3連続ミスで params 更新 + safetyAssistTimer + フル軌道ガイド
      const sOrbit = createStorage();
      sOrbit.getGameStats("orbitCatch").skill = 5.0;
      const cOrbit = createCanvas(375, 600);
      const orbit = new OrbitCatchGame(cOrbit, { storage: sOrbit, synth });
      orbit.start();
      orbit.orderBannerTimer = 0;
      for (let i = 0; i < 3; i++) {
        orbit.balls = [{
          type: orbit.order[orbit.orderIndex],
          x: 100,
          y: orbit.loop.height + 30,
          vx: 0,
          vy: 150,
          radius: 22,
          traj: { points: [{ x: 100, y: 82 }, { x: 100, y: orbit.catcherY }], landingX: 100, bounces: 0, flightTime: 2 },
          spawnTime: 0,
          rot: 0,
          guideRatio: 0.5
        }];
        orbit._update(0.016);
      }
      assert.ok(orbit.params.skill < 5.0);
      assert.ok(orbit.safetyAssistTimer > 0);
      orbit.destroy();

      // 4. ReadHop: 3連続ミスで params 更新 + safetyAssistActive + ルビ強化
      const sRead = createStorage();
      sRead.getGameStats("readHop").skill = 7.5;
      const cRead = createCanvas(375, 600);
      const readHop = new ReadHopGame(cRead, { storage: sRead, synth });
      readHop.start();
      readHop._enterQuizPhase();
      const wrongBubble = readHop.bubbles.find((b) => !b.isCorrect);
      for (let i = 0; i < 3; i++) {
        wrongBubble.eliminated = false;
        readHop._handleCanvasPointerDown({ preventDefault: () => {}, clientX: wrongBubble.x, clientY: wrongBubble.y });
      }
      assert.ok(readHop.params.skill < 7.5);
      assert.equal(readHop.safetyAssistActive, true);
      readHop._render(cRead.getContext("2d"), 375, 600, 1000);
      readHop.destroy();

      // 5. StarStep: 3連続ミスで safetyTriggered + params 即時更新
      const sStar = createStorage();
      sStar.getGameStats("starStep").skill = 4.5;
      const cStar = createCanvas(375, 600);
      const star = new StarStepGame(cStar, { storage: sStar, synth });
      star.start();
      star.phase = "play";
      const expected = star.playSequence[0];
      const wrongCell = { r: (expected.r + 1) % star.params.gridSize, c: expected.c };
      const wrongPos = star._cellCenter(wrongCell, 0);
      for (let i = 0; i < 3; i++) {
        cStar.dispatch("pointerdown", wrongPos.x, wrongPos.y, 1);
      }
      assert.equal(star.safetyTriggered, true);
      assert.ok(star.params.skill < 4.5);
      assert.equal(star.assistState.showHandGuide, true);
      star.destroy();

      // 6. NumBeam: start() で missStreak リセット + 3連続ミスで safetyTriggered・params 即時更新・10フレーム＆指ガイド再点灯
      const sNum = createStorage();
      sNum.getGameStats("numBeam").skill = 4.8;
      sNum.getGameStats("numBeam").plays = 2;
      sNum.getGameStats("numBeam").missStreak = 2;
      const cNum = createCanvas(375, 667);
      const numBeam = new NumBeamGame(cNum, { storage: sNum, synth });
      numBeam.start();
      assert.equal(sNum.getGameStats("numBeam").missStreak, 0, "start() must reset prior missStreak");
      assert.equal(numBeam.assistState.showHandGuide, false, "non-first play must not spoiler guide at 0s");
      for (let i = 0; i < 3; i++) {
        numBeam._applyMissFeedback({
          reactionMs: 1200,
          hitX: 180,
          hitY: 160,
          hintValue: numBeam._getCurrentNeeded(),
          bouncedOrb: null
        });
      }
      assert.equal(numBeam.safetyTriggered, true);
      assert.ok(numBeam.params.skill < 4.8);
      assert.equal(numBeam.assistState.showTenFrameAssist, true);
      assert.equal(numBeam.assistState.showHandGuide, true);
      numBeam._render(cNum.getContext("2d"), 375, 667, 1000);
      numBeam.destroy();
    } finally {
      env.restore();
    }
  });

  it("TraceRhythm demo button isolates pointer hits, prevents overlap in portrait/landscape, and preserves DDA/combo/strokeIndex", () => {
    const env = installBrowserEnv(375, 667);
    try {
      const storage = createStorage();
      const synth = new SoundSynth(false);
      let cueCalls = 0;
      const origStepCue = synth.playStepCue.bind(synth);
      synth.playStepCue = (idx) => {
        cueCalls += 1;
        origStepCue(idx);
      };

      // 1. 縦向きスマホ (375x667) & 大型縦向き (390x844) & 横向きコンパクト (540x315) のレイアウト非重複・タッチ44px以上保証
      const canvas = createCanvas(375, 667);
      const game = new HiraganaBeatGame(canvas, { storage, synth });
      game.start();

      for (const [w, h] of [[375, 667], [390, 844], [540, 315]]) {
        canvas.setSize(w, h);
        game.loop.resize();
        const rect = game.getDemoButtonRect();
        assert.ok(rect.hitH >= 44, `${w}x${h}: button hitH (${rect.hitH}) must be >= 44`);
        assert.ok(
          game.modelBarY + game.modelBarH <= rect.hitY,
          `${w}x${h}: button hitY (${rect.hitY}) must not overlap model banner bottom (${game.modelBarY + game.modelBarH})`
        );
        assert.ok(
          rect.hitY + rect.hitH <= game.padY,
          `${w}x${h}: button hitBottom (${rect.hitY + rect.hitH}) must not overlap padY (${game.padY})`
        );
        assert.ok(
          game.padY + game.padSize <= h,
          `${w}x${h}: padBottom (${game.padY + game.padSize}) must fit inside height (${h})`
        );
        if (h >= 420) {
          assert.ok(rect.h >= 36 && rect.h <= 44, `portrait button height (${rect.h}) must be 36..44px`);
          assert.equal(rect.x, game.padX);
          assert.equal(rect.w, game.padSize);
        }
      }

      // 縦向きへ戻し、ポインター競合遮断と状態隔離を検証
      canvas.setSize(375, 667);
      game.loop.resize();
      const btn = game.getDemoButtonRect();

      // 2画目以降かつコンボ積立中の状態で再生しても、strokeIndex/combo/DDAが汚染されないこと
      if (game.currentStrokes.length > 1) {
        game.strokeIndex = 1;
        game._prepareStroke();
      }
      game.combo = 4;
      game.bestCombo = 4;
      game.sessionHits = 4;
      game.sessionAttempts = 4;
      const skillBefore = storage.getActiveProfile().games.hiraganaBeat.skill;
      const hitsBefore = storage.getActiveProfile().games.hiraganaBeat.hits;
      const missesBefore = storage.getActiveProfile().games.hiraganaBeat.misses;
      const strokeIdxBefore = game.strokeIndex;

      // パッド -0.15 拡張帯にかかりうるボタン下端付近をタップしても描画開始やミスにならず、おてほん再生のみ開始
      const cueBefore = cueCalls;
      canvas.dispatch("pointerdown", btn.hitX + btn.hitW / 2, btn.hitY + btn.hitH - 2, 51);
      assert.equal(game.demoPlayback.active, true);
      assert.equal(game.isDrawing, false);
      assert.equal(game.waitForLift, false);
      assert.equal(game.activePointerId, null);
      assert.ok(cueCalls > cueBefore, "unmuted demo start must trigger stroke step cue");

      // 全画再生ステップ中に _render が例外なく動作し、完走後に strokeStartTime リセット・状態無汚染を確認
      game.strokeStartTime = performance.now() - 15000;
      const totalDur = game.demoPlayback.timeline.totalDuration;
      const steps = 12;
      for (let i = 0; i < steps; i++) {
        game._update((totalDur / steps) + 0.02);
        if (game.demoPlayback.active) {
          game._render(canvas.getContext("2d"), 375, 667, 1000 + i * 100);
        }
      }
      game._update(0.2);
      assert.equal(game.demoPlayback.active, false);
      assert.equal(game.strokeIndex, strokeIdxBefore);
      assert.equal(game.combo, 4);
      assert.equal(game.sessionAttempts, 4);
      assert.equal(storage.getActiveProfile().games.hiraganaBeat.skill, skillBefore);
      assert.equal(storage.getActiveProfile().games.hiraganaBeat.hits, hitsBefore);
      assert.equal(storage.getActiveProfile().games.hiraganaBeat.misses, missesBefore);
      assert.ok(performance.now() - game.strokeStartTime < 1000, "strokeStartTime must reset after demo completes");

      // 再度ボタンで開始→ボタンで停止（トグル）
      canvas.dispatch("pointerdown", btn.x + btn.w / 2, btn.y + btn.h / 2, 52);
      assert.equal(game.demoPlayback.active, true);
      canvas.dispatch("pointerdown", btn.x + btn.w / 2, btn.y + btn.h / 2, 53);
      assert.equal(game.demoPlayback.active, false);

      // 再生中にパッド本体をタッチすると即座に再生終了しそのまま書字へ移行できる
      canvas.dispatch("pointerdown", btn.x + btn.w / 2, btn.y + btn.h / 2, 54);
      assert.equal(game.demoPlayback.active, true);
      const startPt = game._padToScreen(game.resampledCurrent[0]);
      canvas.dispatch("pointerdown", startPt.x, startPt.y, 55);
      assert.equal(game.demoPlayback.active, false);
      assert.equal(game.isDrawing, true);
      assert.equal(game.activePointerId, 55);
      canvas.dispatch("pointerup", startPt.x, startPt.y, 55);

      // done / enemyDefeated / charClearTimer > 0 中はボタン無効
      game.enemyDefeated = true;
      canvas.dispatch("pointerdown", btn.x + btn.w / 2, btn.y + btn.h / 2, 56);
      assert.equal(game.demoPlayback.active, false);
      game.enemyDefeated = false;
      game.charClearTimer = 0.5;
      canvas.dispatch("pointerdown", btn.x + btn.w / 2, btn.y + btn.h / 2, 57);
      assert.equal(game.demoPlayback.active, false);
      game.charClearTimer = 0;

      // _loadChar / _finishSession / destroy で確実に停止・リセット
      canvas.dispatch("pointerdown", btn.x + btn.w / 2, btn.y + btn.h / 2, 58);
      assert.equal(game.demoPlayback.active, true);
      game._loadChar(1);
      assert.equal(game.demoPlayback.active, false);
      canvas.dispatch("pointerdown", btn.x + btn.w / 2, btn.y + btn.h / 2, 59);
      assert.equal(game.demoPlayback.active, true);
      game._finishSession();
      assert.equal(game.demoPlayback.active, false);
      game.destroy();

      // 高DDA (ghostGuide: true) の記憶フェーズ (memoryPhaseTimer > 0) 中にボタンを押してもスキップせず、停止後に維持される
      const sHigh = createStorage();
      sHigh.getGameStats("kanjiSlash").skill = 7.5;
      const mutedSynth = new SoundSynth(true);
      const kCanvas = createCanvas(375, 667);
      const kGame = new KanjiSlashGame(kCanvas, { storage: sHigh, synth: mutedSynth });
      kGame.start();
      assert.equal(kGame.params.ghostGuide, true);
      assert.ok(kGame.memoryPhaseTimer > 0);
      const memTimerBefore = kGame.memoryPhaseTimer;
      const kBtn = kGame.getDemoButtonRect();
      kCanvas.dispatch("pointerdown", kBtn.x + kBtn.w / 2, kBtn.y + kBtn.h / 2, 60);
      assert.equal(kGame.demoPlayback.active, true);
      assert.equal(kGame.memoryPhaseTimer, memTimerBefore, "button tap must not skip memoryPhaseTimer");
      kGame._update(0.25);
      assert.equal(kGame.memoryPhaseTimer, memTimerBefore, "demo playback must pause memoryPhaseTimer countdown");
      kGame._render(kCanvas.getContext("2d"), 375, 667, 1000);
      kGame.destroy();
      assert.equal(kGame.demoPlayback.active, false);
    } finally {
      env.restore();
    }
  });

  it("TraceRhythm renders speed-responsive brush width trail and centered char+emoji celebration for normal & boss chars", () => {
    const env = installBrowserEnv(375, 667);
    const origNow = performance.now;
    let fakeNowMs = 1000;
    performance.now = () => fakeNowMs;

    try {
      // 1. 速度→筆幅計算ヘルパーの境界・入筆タメ保証検証
      const baseW = 18;
      const slowW = computeBrushWidthFromSpeed(80, baseW, 120);
      const fastW = computeBrushWidthFromSpeed(1100, baseW, 120);
      const entryFastW = computeBrushWidthFromSpeed(1100, baseW, 30);
      assert.ok(Math.abs(slowW - baseW * 1.42) < 0.01, "slow speed should reach 1.42x base width");
      assert.ok(Math.abs(fastW - baseW * 0.40) < 0.01, "fast speed should reach 0.40x base width");
      assert.ok(entryFastW >= baseW * 1.15 - 1e-6, "entry window (<75ms) must preserve thick ink entry");

      // 2. ポインター移動速度に応じた userPoints[].width 変化・平滑化・モックCanvas描画互換
      const storage = createStorage();
      const synth = new SoundSynth(true);
      const canvas = createCanvas(375, 667);
      const game = new HiraganaBeatGame(canvas, { storage, synth });
      game.start();

      // 確定で長い1画目を持つ「く」をテスト対象にロードして非決定性を排除
      const kuIdx = game.deck.findIndex((g) => g.strokes.length === 1 && g.strokes[0].length >= 4);
      if (kuIdx >= 0) {
        game._loadChar(kuIdx);
      } else {
        game.deck[0] = {
          char: "く", reading: "く", word: "くま", emoji: "🐻", tier: 1, color: "#38bdf8",
          endTypes: ["stop"],
          strokes: [[[0.62, 0.16], [0.46, 0.34], [0.32, 0.50], [0.48, 0.68], [0.66, 0.84]]]
        };
        game._loadChar(0);
      }
      game.memoryPhaseTimer = 0;

      const s0 = game.resampledCurrent[0];
      const p0 = game._padToScreen(s0);
      canvas.dispatch("pointerdown", p0.x, p0.y, 71);
      assert.equal(game.isDrawing, true);
      assert.ok(Number.isFinite(game.userPoints[0].width) && game.userPoints[0].width > 0);
      assert.ok(Number.isFinite(game.userPoints[0].t));

      // 前半をゆっくり丁寧になぞる（~80px/s）
      const slowIndices = [2, 4, 6];
      for (const idx of slowIndices) {
        fakeNowMs += 240;
        const pt = game._padToScreen(game.resampledCurrent[idx]);
        canvas.dispatch("pointermove", pt.x, pt.y, 71);
      }
      const slowPointWidth = game.userPoints[game.userPoints.length - 1].width;
      const slowTrailWidth = game.fx.trails.get("userTrace")?.slice(-1)[0]?.width ?? 0;

      // 後半をシュッと速くはらう（~1500px/s）
      const fastIndices = [8, 10, 12, 14];
      for (const idx of fastIndices) {
        fakeNowMs += 10;
        const pt = game._padToScreen(game.resampledCurrent[idx]);
        canvas.dispatch("pointermove", pt.x, pt.y, 71);
      }
      const fastPointWidth = game.userPoints[game.userPoints.length - 1].width;
      const fastTrailWidth = game.fx.trails.get("userTrace")?.slice(-1)[0]?.width ?? 0;

      assert.ok(slowPointWidth > fastPointWidth * 1.4, `slow width (${slowPointWidth.toFixed(1)}) must be distinctly wider than fast width (${fastPointWidth.toFixed(1)})`);
      assert.ok(slowTrailWidth > fastTrailWidth, "JuiceFX trail particle width must also respond to speed");

      // 描画（通常トレイル＋missFeedback＋width無しフォールバック）が例外なく動作
      const ctx = canvas.getContext("2d");
      game._render(ctx, 375, 667, fakeNowMs);
      game.missFeedback = {
        reason: "incomplete",
        tpl: game.resampledCurrent,
        denseTpl: game.denseCurrent,
        endType: game.currentEndType,
        userPoints: [{ x: 0.3, y: 0.3 }, { x: 0.4, y: 0.4 }], // width無しフォールバック確認
        liveProgress: 3,
        timer: 0.5,
        maxTimer: 0.72
      };
      game._render(ctx, 375, 667, fakeNowMs + 32);
      game.missFeedback = null;
      canvas.dispatch("pointerup", p0.x, p0.y, 71);

      // 3. 通常文字（1文字目）完成時の中央祝福オーバーレイ検証（縦画面・横画面）
      const drawnTexts = [];
      const origFillText = ctx.fillText;
      ctx.fillText = (text, ...rest) => {
        drawnTexts.push(String(text));
        return origFillText(text, ...rest);
      };

      game._loadChar(0);
      const normalGlyph = game.currentGlyph;
      game.strokeIndex = game.currentStrokes.length - 1;
      game._applyStrokeHit({ hit: true, grade: "perfect", accuracy: 0.96 });
      assert.equal(game.enemyDefeated, true);
      assert.equal(game.charClearTimer, 1.18);
      assert.equal(game.charClearMaxTimer, 1.18);

      for (const [w, h] of [[375, 667], [390, 844], [540, 315]]) {
        drawnTexts.length = 0;
        canvas.setSize(w, h);
        game.loop.resize();
        game._render(ctx, w, h, fakeNowMs + 200);
        assert.ok(drawnTexts.includes(normalGlyph.char), `${w}x${h}: celebration must render completed char`);
        assert.ok(drawnTexts.includes(normalGlyph.emoji), `${w}x${h}: celebration must render meaning emoji`);
        const assoc = normalGlyph.word || normalGlyph.reading;
        assert.ok(
          drawnTexts.some((t) => t.includes(assoc)),
          `${w}x${h}: celebration must render word/reading label (${assoc})`
        );
      }

      // 4. ボス文字（4文字目）完成時は統合「👑 💮 じょうか！」リボン付き中央祝福になり次遷移でリセット
      game._loadChar(3);
      const bossGlyph = game.currentGlyph;
      game.strokeIndex = game.currentStrokes.length - 1;
      game._applyStrokeHit({ hit: true, grade: "good", accuracy: 0.88 });
      assert.equal(game.charClearTimer, 1.45);
      assert.equal(game.charClearMaxTimer, 1.45);
      drawnTexts.length = 0;
      game._render(ctx, 375, 667, fakeNowMs + 500);
      assert.ok(drawnTexts.includes(bossGlyph.char), "boss celebration must render completed char");
      assert.ok(drawnTexts.includes(bossGlyph.emoji), "boss celebration must render meaning emoji");
      assert.ok(drawnTexts.includes("👑 💮 じょうか！"), "boss celebration must render integrated purification badge");

      // _updateで0到達時にセッション終了＆charClearTimerリセット
      game._update(1.5);
      assert.equal(game.done, true);

      ctx.fillText = origFillText;
      game.destroy();
      assert.equal(game.charClearTimer, 0);
    } finally {
      performance.now = origNow;
      env.restore();
    }
  });

  it("CollectionView cheers in-place with hiragana name bubble & radial star particles, supports action bar & modal greeting, and caps/cleans rapid-tap bursts", () => {
    const env = installBrowserEnv(375, 667);
    const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    try {
      const makeRichEl = (tag = "div") => {
        const el = createMockElement(tag);
        const origAppend = el.appendChild;
        el.appendChild = (child) => {
          origAppend(child);
          if (!child._richPatched) {
            child._richPatched = true;
            const origRemove = child.remove;
            child.remove = () => origRemove();
          }
          return child;
        };
        el.querySelectorAll = (sel) => {
          if (!sel.startsWith(".")) return [];
          const cls = sel.slice(1);
          return el.children.filter((c) => (c.className || "").split(/\s+/).includes(cls));
        };
        el.querySelector = (sel) => el.querySelectorAll(sel)[0] || null;
        return el;
      };

      const modalBox = makeRichEl("div");
      const modalOverlay = makeRichEl("div");
      modalOverlay.hidden = true;
      modalOverlay.querySelector = (sel) => (sel === ".creature-modal" ? modalBox : null);

      const ids = new Map([
        ["collection-grid", makeRichEl("div")],
        ["collection-count-badge", makeRichEl("div")],
        ["collection-hint-banner", makeRichEl("p")],
        ["collection-action-bar", makeRichEl("div")],
        ["collection-action-name", makeRichEl("span")],
        ["btn-collection-favorite", makeRichEl("button")],
        ["btn-collection-detail", makeRichEl("button")],
        ["btn-collection-back", makeRichEl("button")],
        ["overlay-creature", modalOverlay],
        ["creature-modal-art", makeRichEl("button")],
        ["creature-modal-name", makeRichEl("h3")],
        ["creature-modal-desc", makeRichEl("p")],
        ["btn-creature-favorite", makeRichEl("button")],
        ["btn-creature-close", makeRichEl("button")]
      ]);
      ids.get("collection-action-bar").hidden = true;

      globalThis.document.getElementById = (id) => ids.get(id) || null;
      globalThis.document.createElement = (tag) => makeRichEl(tag);

      const storage = createStorage();
      const profile = storage.getActiveProfile();
      profile.creatures = ["lumi_bunny", "lumi_rainbow"];
      const synth = new SoundSynth(true);
      const voiceCalls = [];
      synth.playCreatureVoice = (idx) => voiceCalls.push(idx);

      let backCalled = 0;
      const view = new CollectionView({
        storage,
        synth,
        onBack: () => { backCalled += 1; }
      });
      view.render();

      const grid = ids.get("collection-grid");
      assert.equal(grid.children.length, 24);
      assert.equal(ids.get("collection-count-badge").textContent, "✨ 2 / 24");

      const bunnyCard = grid.children[0];
      const rainbowCard = grid.children[23];
      assert.ok(rainbowCard.className.includes("is-rainbow") && rainbowCard.className.includes("unlocked"));

      // 1タップ目はモーダルを被せず、カード上でジャンプ＋ひらがな名前吹き出し＋放射状星パーティクルが出る
      bunnyCard.dispatch("click");
      assert.equal(modalOverlay.hidden, true, "1st tap must not cover card with modal");
      assert.equal(bunnyCard.classList.contains("is-cheering"), true);
      assert.equal(bunnyCard.classList.contains("is-active"), true);
      assert.equal(view.activeCardId, "lumi_bunny");
      assert.equal(ids.get("collection-action-bar").hidden, false);
      assert.equal(ids.get("collection-action-name").textContent, "ぴょんるみ");
      assert.equal(voiceCalls[0], 0);

      const bubble1 = bunnyCard.querySelector(".lumi-speech-bubble");
      const burst1 = bunnyCard.querySelector(".lumi-joy-burst");
      assert.ok(bubble1 && bubble1.innerHTML.includes("ぴょんるみ") && bubble1.innerHTML.includes("ぴょん♪"));
      assert.ok(burst1 && burst1.children.length >= 6 && burst1.children.length <= 8);

      // にじいろルミを連続4回タップしても、吹き出しは1つに差し替え＆星バースト上限3つ＋animationendで自動破棄
      for (let i = 0; i < 4; i++) {
        rainbowCard.dispatch("click");
      }
      assert.equal(ids.get("collection-action-name").textContent, "🌈 にじいろるみ");
      assert.equal(rainbowCard.querySelectorAll(".lumi-speech-bubble").length, 1);
      assert.equal(rainbowCard.querySelectorAll(".lumi-joy-burst").length, 3);
      const rainbowBubble = rainbowCard.querySelector(".lumi-speech-bubble");
      assert.ok(rainbowBubble.className.includes("is-rainbow"));
      assert.ok(rainbowBubble.innerHTML.includes("にじいろるみ"));

      // animationend で吹き出し・バーストがDOMから除去される
      rainbowBubble.dispatch("animationend");
      assert.equal(rainbowCard.querySelectorAll(".lumi-speech-bubble").length, 0);
      for (const b of [...rainbowCard.querySelectorAll(".lumi-joy-burst")]) {
        b.dispatch("animationend");
      }
      assert.equal(rainbowCard.querySelectorAll(".lumi-joy-burst").length, 0);

      // 下部バー「ホームの あいぼうにする」で相棒設定＋再描画後も選択バー維持
      ids.get("btn-collection-favorite").dispatch("click");
      assert.equal(storage.getActiveProfile().favoriteCreatureId, "lumi_rainbow");
      assert.equal(ids.get("btn-collection-favorite").classList.contains("is-active"), true);

      // 下部バー「くわしくみる」で詳細モーダルを開き、初回挨拶＋モーダル画像タップ演出
      ids.get("btn-collection-detail").dispatch("click");
      assert.equal(modalOverlay.hidden, false);
      const modalArt = ids.get("creature-modal-art");
      assert.equal(modalArt.classList.contains("hop"), true);
      assert.equal(modalArt.querySelectorAll(".lumi-speech-bubble").length, 1);
      assert.equal(modalArt.querySelectorAll(".lumi-joy-burst").length, 1);

      modalArt.dispatch("click");
      assert.equal(modalArt.querySelectorAll(".lumi-speech-bubble").length, 1);
      assert.equal(modalArt.querySelectorAll(".lumi-joy-burst").length, 2);

      ids.get("btn-collection-back").dispatch("click");
      assert.equal(modalOverlay.hidden, true);
      assert.equal(backCalled, 1);

      // index.html / css/style.css / sw.js 整合性チェック
      const indexHtml = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
      const styleCss = fs.readFileSync(path.join(rootDir, "css/style.css"), "utf8");
      const swJs = fs.readFileSync(path.join(rootDir, "sw.js"), "utf8");
      assert.ok(indexHtml.includes(">0/24<"));
      assert.ok(indexHtml.includes("✨ 0 / 24"));
      assert.ok(indexHtml.includes("collection-action-bar"));
      assert.ok(styleCss.includes(".collection-grid .creature-card:nth-child(3n+1) .lumi-speech-bubble"));
      assert.ok(styleCss.includes(".collection-grid .creature-card:nth-child(3n) .lumi-speech-bubble"));
      assert.ok(styleCss.includes(".collection-bar-btn"));
      assert.ok(swJs.includes('"./js/core/lumiRenderer.js"'));
    } finally {
      env.restore();
    }
  });

  it("supports CollectionView petting strokes, Lv1-3 bond hearts & Lv3 crown, SoundSynth pet chimes, and HomeView hero partner bond sync", () => {
    const env = installBrowserEnv(375, 667);
    const prevNow = performance.now;
    const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    let fakeNowMs = 1000;
    performance.now = () => fakeNowMs;

    try {
      const makeRichEl = (tag = "div") => {
        const el = createMockElement(tag);
        const origAppend = el.appendChild;
        el.appendChild = (child) => {
          origAppend(child);
          return child;
        };
        el.querySelectorAll = (sel) => {
          if (!sel.startsWith(".")) return [];
          const cls = sel.slice(1);
          return el.children.filter((c) => (c.className || "").split(/\s+/).includes(cls));
        };
        el.querySelector = (sel) => el.querySelectorAll(sel)[0] || null;
        return el;
      };

      const modalBox = makeRichEl("div");
      const modalOverlay = makeRichEl("div");
      modalOverlay.hidden = true;
      modalOverlay.querySelector = (sel) => (sel === ".creature-modal" ? modalBox : null);

      const bondTrack = makeRichEl("div");
      const bondMeter = makeRichEl("div");
      bondMeter.querySelector = (sel) => (sel === ".creature-bond-track" ? bondTrack : null);

      const modalArt = makeRichEl("button");
      modalArt.getBoundingClientRect = () => ({ left: 100, top: 100, right: 214, bottom: 214, width: 114, height: 114 });
      const styleProps = new Map();
      modalArt.style = { setProperty: (k, v) => styleProps.set(k, v) };

      const ids = new Map([
        ["collection-grid", makeRichEl("div")],
        ["collection-count-badge", makeRichEl("div")],
        ["collection-hint-banner", makeRichEl("p")],
        ["collection-action-bar", makeRichEl("div")],
        ["collection-action-name", makeRichEl("span")],
        ["btn-collection-favorite", makeRichEl("button")],
        ["btn-collection-detail", makeRichEl("button")],
        ["btn-collection-back", makeRichEl("button")],
        ["overlay-creature", modalOverlay],
        ["creature-modal-art", modalArt],
        ["creature-modal-name", makeRichEl("h3")],
        ["creature-modal-desc", makeRichEl("p")],
        ["creature-bond-meter", bondMeter],
        ["creature-bond-hearts", makeRichEl("span")],
        ["creature-bond-level-pill", makeRichEl("span")],
        ["creature-bond-bar", makeRichEl("div")],
        ["creature-bond-hint", makeRichEl("p")],
        ["btn-creature-favorite", makeRichEl("button")],
        ["btn-creature-close", makeRichEl("button")],
        ["btn-hero-mascot", makeRichEl("button")],
        ["home-mascot-bond-pill", makeRichEl("span")],
        ["profile-bar", makeRichEl("div")],
        ["home-egg-icon", makeRichEl("div")],
        ["home-egg-remaining", makeRichEl("span")],
        ["home-egg-dots", makeRichEl("div")],
        ["home-total-stars", makeRichEl("span")],
        ["home-creature-count", makeRichEl("span")],
        ["game-cards", makeRichEl("div")],
        ["btn-open-collection", makeRichEl("button")]
      ]);

      globalThis.document.getElementById = (id) => ids.get(id) || null;
      globalThis.document.createElement = (tag) => makeRichEl(tag);
      globalThis.document.querySelector = () => null;
      globalThis.document.addEventListener = () => {};
      globalThis.document.removeEventListener = () => {};

      const storage = createStorage();
      const profile = storage.getActiveProfile();
      profile.creatures = ["lumi_bunny", "lumi_rainbow"];
      storage.setFavoriteCreature("lumi_rainbow");

      // SoundSynth.playPet / playBondLevelUp は無音時は何もしない
      const synth = new SoundSynth(true);
      let toneCalls = 0;
      const origTone = synth._tone.bind(synth);
      synth._tone = (...args) => {
        toneCalls += 1;
        return origTone(...args);
      };
      synth.playPet(1);
      synth.playBondLevelUp(2);
      assert.equal(toneCalls, 0, "playPet and playBondLevelUp must be silent when muted");

      const petCalls = [];
      const levelUpCalls = [];
      const voiceCalls = [];
      synth.playPet = (lvl) => petCalls.push(lvl);
      synth.playBondLevelUp = (lvl) => levelUpCalls.push(lvl);
      synth.playCreatureVoice = (idx) => voiceCalls.push(idx);

      const view = new CollectionView({ storage, synth, onBack: () => {} });
      view.render();

      const grid = ids.get("collection-grid");
      const rainbowCard = grid.children[23];
      assert.ok(rainbowCard.innerHTML.includes("🌟"), "favorite badge must use 🌟");
      assert.equal(rainbowCard.innerHTML.includes("💛"), false, "favorite badge must not conflict with hearts");

      // カード1タップで +1 なでなで＆ハート粒子バースト（最大4クラスタ上限）
      for (let i = 0; i < 6; i++) {
        rainbowCard.dispatch("click");
      }
      assert.equal(storage.getCreatureBond("lumi_rainbow").points, 6);
      assert.equal(storage.getCreatureBond("lumi_rainbow").level, 1);
      assert.equal(rainbowCard.classList.contains("is-bond-1"), true);
      assert.equal(rainbowCard.querySelectorAll(".pet-heart-burst").length, 4);
      assert.equal(levelUpCalls.length, 1);

      // 詳細モーダルを開いて「なでなでストローク（22px以上＋140msスロットル）」で Lv3 王冠まで育成
      ids.get("btn-collection-detail").dispatch("click");
      assert.equal(ids.get("creature-bond-level-pill").textContent, "💗 なかよし Lv.1");
      assert.equal(ids.get("btn-creature-favorite").textContent, "🌟 いまの あいぼう！");

      modalArt.dispatch("pointerdown", { clientX: 120, clientY: 140, pointerId: 9 });
      for (let step = 0; step < 14; step++) {
        fakeNowMs += 150;
        const x = step % 2 === 0 ? 185 : 120;
        modalArt.dispatch("pointermove", { clientX: x, clientY: 145, pointerId: 9 });
      }
      assert.equal(modalArt.classList.contains("is-petting"), true);
      assert.ok(styleProps.has("--pet-tilt"));
      modalArt.dispatch("pointerup", { clientX: 120, clientY: 145, pointerId: 9 });
      assert.equal(modalArt.classList.contains("is-petting"), false);

      // 直後の合成 click は抑制され二重加算しない
      const pointsBeforeSyntheticClick = storage.getCreatureBond("lumi_rainbow").points;
      modalArt.dispatch("click");
      assert.equal(storage.getCreatureBond("lumi_rainbow").points, pointsBeforeSyntheticClick);

      const finalBond = storage.getCreatureBond("lumi_rainbow");
      assert.equal(finalBond.level, 3);
      assert.ok(finalBond.points >= 20);
      assert.ok(petCalls.length >= 1);
      assert.equal(ids.get("creature-bond-level-pill").textContent, "👑 MAX Lv.3");
      assert.equal(modalArt.classList.contains("is-bond-3"), true);
      assert.equal(rainbowCard.classList.contains("is-bond-3"), true);
      assert.ok(rainbowCard.querySelector(".creature-crown-badge"), "Lv3 card must gain crown badge in-place");

      view.closeModal();

      // HomeView 主役連動：相棒固有インデックス(23)で発音・王冠/オーラ描画・ピル更新
      const homeView = new HomeView({
        storage,
        synth,
        onSelectGame: () => {},
        onOpenCollection: () => {},
        onProfileChanged: () => {}
      });
      homeView.render();

      const mascotBtn = ids.get("btn-hero-mascot");
      const bondPill = ids.get("home-mascot-bond-pill");
      assert.equal(mascotBtn.classList.contains("is-bond-3"), true);
      assert.ok(mascotBtn.innerHTML.includes("hero-mascot-crown"));
      assert.ok(mascotBtn.innerHTML.includes("hero-mascot-aura"));
      assert.ok(bondPill.textContent.includes("にじいろるみ"));
      assert.ok(bondPill.textContent.includes("👑"));

      const pointsBeforeHomeTap = storage.getCreatureBond("lumi_rainbow").points;
      voiceCalls.length = 0;
      mascotBtn.dispatch("click");
      assert.equal(voiceCalls[0], 23, "HomeView mascot tap must play selected Lumi index voice");
      assert.equal(storage.getCreatureBond("lumi_rainbow").points, pointsBeforeHomeTap + 1);
      assert.ok(mascotBtn.querySelector(".lumi-speech-bubble"));
      assert.ok(mascotBtn.querySelector(".pet-heart-burst"));
      homeView.destroy();

      // HTML / CSS アセットチェック
      const indexHtml = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
      const styleCss = fs.readFileSync(path.join(rootDir, "css/style.css"), "utf8");
      assert.ok(indexHtml.includes("🌟 ホームの あいぼうにする"));
      assert.ok(indexHtml.includes('id="creature-bond-meter"'));
      assert.ok(indexHtml.includes('id="home-mascot-bond-pill"'));
      assert.ok(styleCss.includes(".creature-crown-badge"));
      assert.ok(styleCss.includes(".pet-heart-particle"));
      const reducedSection = styleCss.slice(styleCss.indexOf("@media (prefers-reduced-motion: reduce)"));
      assert.ok(reducedSection.includes(".hero-mascot-aura"));
      assert.ok(reducedSection.includes(".pet-heart-particle"));
    } finally {
      performance.now = prevNow;
      env.restore();
    }
  });

  it("TraceRhythm syncs beat edge pulse from combo=0, differentiates PERFECT/GOOD at hand, and renders all 4 Lumi moods", () => {
    const env = installBrowserEnv(375, 667);
    try {
      const storage = createStorage();
      const synth = new SoundSynth(true);
      const canvas = createCanvas(375, 667);
      const game = new HiraganaBeatGame(canvas, { storage, synth });
      game.start();
      game.memoryPhaseTimer = 0;

      // combo=0 から beatClock に同期して beatSyncActive / beatSyncInWindow が更新される
      game.beatClock = 0.05;
      game._update(0.01);
      assert.equal(game.fx.beatSyncActive, true);
      assert.equal(game.fx.beatSyncInWindow, true);

      game.beatClock = 0.5;
      game._update(0.01);
      assert.equal(game.fx.beatSyncActive, true);
      assert.equal(game.fx.beatSyncInWindow, false);

      // GOOD ヒット：手元に単発リング＋「✦ いいね」、外周フラッシュなし
      const ringsBeforeGood = game.fx.rings.length;
      game._applyStrokeHit({ hit: true, grade: "good", accuracy: 0.85 });
      assert.equal(game.fx.rings.length - ringsBeforeGood, 2); // endScreen 1 + enemy 1
      assert.equal(game.fx.vignettePulseAlpha, 0);
      assert.ok(game.fx.floaters.some((f) => f.text === "✦ いいね"));

      // PERFECT ヒット：手元・敵に二重リング＋外周ゴールドフラッシュ＋「👑★」
      game.strokeIndex = 0;
      const ringsBeforePerf = game.fx.rings.length;
      game._applyStrokeHit({ hit: true, grade: "perfect", accuracy: 0.96 });
      assert.equal(game.fx.rings.length - ringsBeforePerf, 4); // endScreen 2 + enemy 2
      assert.ok(game.fx.vignettePulseAlpha > 0);
      assert.ok(game.fx.floaters.some((f) => f.text.includes("👑★")));

      // 全4状態（combo=0, 3, 6, missFeedback）で例外なく描画できること
      const ctx = canvas.getContext("2d");
      for (const [combo, hasMiss] of [[0, false], [3, false], [6, false], [0, true]]) {
        game.combo = combo;
        game.missFeedback = hasMiss
          ? {
              reason: "incomplete",
              tpl: game.resampledCurrent,
              denseTpl: game.denseCurrent,
              endType: game.currentEndType,
              userPoints: [],
              liveProgress: 0,
              timer: 0.5,
              maxTimer: 0.72
            }
          : null;
        game._render(ctx, 375, 667, 1000 + combo * 100);
      }

      game.destroy();
    } finally {
      env.restore();
    }
  });

  it("ReadHop renders bubble-burst & sceneEmoji celebration within portrait/landscape safe bounds, chunk/card hop animations, and meter shimmer CSS", async () => {
    const env = installBrowserEnv(375, 667);
    try {
      const storage = createStorage();
      const synth = new SoundSynth(true);
      const canvas = createCanvas(375, 667);
      const game = new ReadHopGame(canvas, { storage, synth });
      game.start();

      // 0% 時点から reading 中の進行バーに is-reading-active が付与される
      assert.equal(game.meterBarEl.classList.contains("is-reading-active"), true);
      assert.equal(game.clearCelebration, null);
      assert.equal(game.justHoppedChunkIdx, -1);

      // 文節ホップ開始時に現在文節へ is-hopping、絵本カードへ is-hop-tap が付与される
      const initialChunksCount = game.currentStory.chunks.length;
      game._advanceChunk();
      assert.equal(game.chunksFlowEl.children[0].classList.contains("is-hopping"), true);
      assert.equal(game.bookCardEl.classList.contains("is-hop-tap"), true);

      // モーラ波完了後に DOM再生成されても is-just-done / is-just-current / is-hop-bounce が付与され、順序維持 & justHoppedChunkIdx=-1 リセット
      await new Promise((r) => setTimeout(r, 700));
      assert.equal(game.isStepping, false);
      assert.equal(game.chunkIndex, 1);
      assert.equal(game.justHoppedChunkIdx, -1);
      assert.equal(game.chunksFlowEl.children.length, initialChunksCount);
      assert.equal(game.chunksFlowEl.children[0].classList.contains("is-done"), true);
      assert.equal(game.chunksFlowEl.children[0].classList.contains("is-just-done"), true);
      assert.equal(game.chunksFlowEl.children[1].classList.contains("is-current"), true);
      assert.equal(game.chunksFlowEl.children[1].classList.contains("is-just-current"), true);
      assert.equal(game.bookCardEl.classList.contains("is-hop-bounce"), true);

      // 最終文節完了時は is-story-clear-pop が付与される
      game.chunkIndex = initialChunksCount - 1;
      game._advanceChunk();
      await new Promise((r) => setTimeout(r, 700));
      assert.equal(game.bookCardEl.classList.contains("is-story-clear-pop"), true);
      assert.equal(game.meterBarEl.classList.contains("is-story-complete"), true);

      // クイズフェーズへ遷移すると is-reading-active / ホップクラスが解除される
      game._enterQuizPhase();
      assert.equal(game.meterBarEl.classList.contains("is-reading-active"), false);
      assert.equal(game.bookCardEl.classList.contains("is-story-clear-pop"), false);

      // 正解バブルタップで clearCelebration・二重リング・vignettePulse が発火し、popScale=1.35 固定が廃止されている
      const correctBubble = game.bubbles.find((b) => b.isCorrect);
      game._handleCanvasPointerDown({ preventDefault: () => {}, clientX: correctBubble.x, clientY: correctBubble.y });
      assert.equal(correctBubble.popScale, 1);
      assert.equal(game.phase, "clearStory");
      assert.equal(game.clearTimer, 1.05);
      assert.ok(game.clearCelebration && game.clearCelebration.duration === 1.05);
      assert.ok(game.fx.vignettePulseAlpha >= 0.3);
      assert.ok(game.fx.rings.some((r) => r.color === "#ffffff"));
      assert.ok(game.fx.rings.some((r) => r.color === (game.currentStory.color || "#fde047")));

      // 375x667（縦）と 540x315（横狭高）の両方で異絵文字・重複絵文字ともに画面内・ステージ下に収まる
      const baseCtx = canvas.getContext("2d");
      const textCalls = [];
      let tx = 0;
      let ty = 0;
      const stack = [];
      const spyCtx = {
        ...baseCtx,
        save: () => stack.push([tx, ty]),
        restore: () => {
          const prev = stack.pop();
          if (prev) [tx, ty] = prev;
        },
        translate: (dx, dy) => { tx += dx; ty += dy; },
        fillText: (txt, x, y) => {
          textCalls.push({ txt, x: tx + x, y: ty + y });
        }
      };

      for (const [vw, vh] of [[375, 667], [540, 315]]) {
        canvas.setSize(vw, vh);
        game.loop.resize();
        for (const [sceneEmoji, answerEmoji, label] of [["🌳", "🍎", "りんご"], ["🌸", "🌸", "さくら"]]) {
          game.clearCelebration = {
            x: vw * 0.5,
            y: vh * 0.72,
            baseRadius: 34,
            answerEmoji,
            answerLabel: label,
            sceneEmoji,
            color: "#fb7185",
            elapsed: 0.35,
            duration: 1.05
          };
          textCalls.length = 0;
          game._render(spyCtx, vw, vh, 2000);
          const labelDraw = textCalls.find((c) => String(c.txt).includes(label));
          assert.ok(labelDraw, `missing label draw at ${vw}x${vh}`);
          assert.ok(labelDraw.x >= 0 && labelDraw.x <= vw, `label X out of bounds at ${vw}x${vh}: ${labelDraw.x}`);
          assert.ok(labelDraw.y > game.stageH && labelDraw.y < vh, `label Y out of safe band at ${vw}x${vh}: ${labelDraw.y}`);

          const heroCount = textCalls.filter((c) => c.txt === answerEmoji && c.y > game.stageH).length;
          if (sceneEmoji === answerEmoji) {
            assert.equal(heroCount, 1, `duplicate emoji must render single hero at ${vw}x${vh}`);
          } else {
            const sceneCount = textCalls.filter((c) => c.txt === sceneEmoji && c.y > game.stageH).length;
            assert.equal(heroCount, 1);
            assert.equal(sceneCount, 1);
          }
        }
      }

      // clearTimer 満了で次話へ遷移し clearCelebration がクリアされる
      const prevIdx = game.storyIndex;
      game._update(1.1, 3000);
      assert.equal(game.storyIndex, prevIdx + 1);
      assert.equal(game.phase, "reading");
      assert.equal(game.clearCelebration, null);

      game.destroy();
      assert.equal(game.clearCelebration, null);
      assert.equal(game.justHoppedChunkIdx, -1);

      // CSS Keyframes と prefers-reduced-motion の整備検証
      const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
      const styleCss = fs.readFileSync(path.join(rootDir, "css/style.css"), "utf8");
      for (const kf of [
        "readhopCardHopTap",
        "readhopCardHopBounce",
        "readhopChunkHopTap",
        "readhopChunkJustDone",
        "readhopChunkJustCurrent",
        "readhopStarPop",
        "readhopMeterShimmer",
        "readhopMeterSpark",
        "readhopMeterStarPop"
      ]) {
        assert.ok(styleCss.includes(`@keyframes ${kf}`), `missing @keyframes ${kf}`);
      }
      assert.ok(styleCss.includes(".readhop-meter-bar.is-reading-active"));
      assert.ok(styleCss.includes(".readhop-meter-fill::before"));
      assert.ok(styleCss.includes(".readhop-meter-fill::after"));
      const reducedSection = styleCss.slice(styleCss.indexOf("@media (prefers-reduced-motion: reduce)"));
      assert.ok(reducedSection.includes(".readhop-meter-fill::before"));
      assert.ok(reducedSection.includes(".readhop-chunk.is-done.is-just-done"));
    } finally {
      env.restore();
    }
  });

  it("renders CollectionView 8-badge shelf with non-verbal progress, joy burst, home equip flow, and App._handleGameComplete result toast (sound & muted)", () => {
    const env = installBrowserEnv(375, 667);
    const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    try {
      const makeRichEl = (tag = "div") => {
        const el = createMockElement(tag);
        el.disabled = false;
        let innerHtmlVal = "";
        Object.defineProperty(el, "innerHTML", {
          get: () => innerHtmlVal,
          set: (v) => {
            innerHtmlVal = String(v ?? "");
            if (innerHtmlVal === "") {
              for (const c of el.children) c.parentNode = null;
              el.children.length = 0;
            }
          },
          configurable: true
        });
        el.querySelectorAll = (sel) => {
          if (!sel.startsWith(".")) return [];
          const cls = sel.slice(1);
          const out = [];
          const walk = (node) => {
            for (const c of node.children || []) {
              if ((c.className || "").split(/\s+/).includes(cls) || c.classList?.contains(cls)) {
                out.push(c);
              }
              walk(c);
            }
          };
          walk(el);
          return out;
        };
        el.querySelector = (sel) => el.querySelectorAll(sel)[0] || null;
        return el;
      };

      const modalOverlay = makeRichEl("div");
      modalOverlay.hidden = true;
      const resultStars = [makeRichEl("span"), makeRichEl("span"), makeRichEl("span")];
      const ids = new Map([
        ["screen-home", makeRichEl("section")],
        ["screen-game", makeRichEl("section")],
        ["screen-collection", makeRichEl("section")],
        ["game-canvas", createCanvas(375, 667)],
        ["hud-progress", makeRichEl("div")],
        ["hud-combo", makeRichEl("div")],
        ["btn-sound", makeRichEl("button")],
        ["btn-game-sound", makeRichEl("button")],
        ["sound-toast", makeRichEl("div")],
        ["btn-game-back", makeRichEl("button")],
        ["btn-hero-mascot", makeRichEl("button")],
        ["home-mascot-bond-pill", makeRichEl("span")],
        ["home-badge-pill", makeRichEl("button")],
        ["home-collection-new-dot", makeRichEl("span")],
        ["profile-bar", makeRichEl("div")],
        ["home-egg-icon", makeRichEl("div")],
        ["home-egg-remaining", makeRichEl("span")],
        ["home-egg-dots", makeRichEl("div")],
        ["home-total-stars", makeRichEl("span")],
        ["home-creature-count", makeRichEl("span")],
        ["game-cards", makeRichEl("div")],
        ["btn-open-collection", makeRichEl("button")],
        ["overlay-result", modalOverlay],
        ["result-panel", makeRichEl("div")],
        ["result-message", makeRichEl("p")],
        ["result-daily-badge", makeRichEl("div")],
        ["result-badge-toast", makeRichEl("div")],
        ["hatch-stage", makeRichEl("div")],
        ["hatch-prompt", makeRichEl("p")],
        ["hatch-step-dots", makeRichEl("div")],
        ["hatch-count-badge", makeRichEl("span")],
        ["btn-hatch-egg", makeRichEl("button")],
        ["hatch-egg-visual", makeRichEl("span")],
        ["hatch-onomatopoeia", makeRichEl("span")],
        ["hatch-hand-hint", makeRichEl("span")],
        ["hatch-burst-layer", makeRichEl("span")],
        ["hatch-box", makeRichEl("div")],
        ["hatch-badge", makeRichEl("div")],
        ["hatch-creature-wrap", makeRichEl("div")],
        ["hatch-creature-name", makeRichEl("div")],
        ["hatch-creature-desc", makeRichEl("div")],
        ["hatch-bond-badge", makeRichEl("div")],
        ["result-egg-progress", makeRichEl("div")],
        ["result-egg-icon", makeRichEl("button")],
        ["result-egg-dots", makeRichEl("div")],
        ["result-egg-remaining", makeRichEl("span")],
        ["btn-result-home", makeRichEl("button")],
        ["btn-result-collection", makeRichEl("button")],
        ["btn-result-replay", makeRichEl("button")],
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
        ["btn-collection-back", makeRichEl("button")],
        ["btn-parent-hold", makeRichEl("button")],
        ["parent-hold-ring", makeRichEl("circle")],
        ["overlay-parent", makeRichEl("div")],
        ["parent-profile-label", makeRichEl("span")],
        ["parent-spatial-score", makeRichEl("span")],
        ["parent-spatial-bar", makeRichEl("div")],
        ["parent-wm-score", makeRichEl("span")],
        ["parent-wm-bar", makeRichEl("div")],
        ["parent-chart", createCanvas(300, 140)],
        ["parent-stats-list", makeRichEl("div")],
        ["btn-parent-close", makeRichEl("button")],
        ["btn-parent-reset", makeRichEl("button")]
      ]);
      ids.get("collection-action-bar").hidden = true;
      ids.get("result-badge-toast").hidden = true;

      globalThis.document.getElementById = (id) => ids.get(id) || null;
      globalThis.document.querySelector = () => null;
      globalThis.document.querySelectorAll = (sel) => (sel === "#result-stars-row .result-star" ? resultStars : []);
      globalThis.document.createElement = (tag) => makeRichEl(tag);
      globalThis.document.addEventListener = () => {};
      globalThis.document.removeEventListener = () => {};
      globalThis.document.documentElement = { dataset: {} };
      const prevNavigator = globalThis.navigator;
      const prevLocalStorage = globalThis.localStorage;
      Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
      const lsMap = new Map();
      globalThis.localStorage = {
        getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
        setItem: (k, v) => lsMap.set(k, String(v)),
        removeItem: (k) => lsMap.delete(k)
      };

      try {
        const app = new App();
        let bondLevelUpCalls = 0;
        const origBondUp = app.synth.playBondLevelUp.bind(app.synth);
        app.synth.playBondLevelUp = (lvl) => {
          bondLevelUpCalls += 1;
          return origBondUp(lvl);
        };

        // 1. 無音状態で combo_3 達成 → #result-badge-toast が表示され、音は鳴らず、粒子と is-muted が付与される
        app._handleGameComplete("starStep", { starsEarned: 2, accuracyPct: 100, bestCombo: 3 });
        const toastEl = ids.get("result-badge-toast");
        assert.equal(toastEl.hidden, false);
        assert.ok(toastEl.innerHTML.includes("3れんぞく ぴょん！"));
        assert.ok(toastEl.innerHTML.includes("badge-svg"));
        assert.equal(toastEl.classList.contains("is-muted"), true);
        assert.ok(toastEl.querySelector(".badge-joy-burst"));
        assert.equal(bondLevelUpCalls, 1); // 内部で muted ガードにより音は鳴らない

        // 2. 音ON状態で stars_10 を新規達成 → 祝福表示＋音声発火準備
        app.storage.setMuted(false);
        app.synth.setMuted(false);
        app.storage.getActiveProfile().stars = 8;
        app._handleGameComplete("starStep", { starsEarned: 2, accuracyPct: 100, bestCombo: 1 });
        assert.equal(toastEl.hidden, false);
        assert.ok(toastEl.innerHTML.includes("きらぼし るーきー"));
        assert.equal(toastEl.classList.contains("is-muted"), false);
        assert.equal(bondLevelUpCalls, 2);

        // 3. 図鑑画面を開くと 8種バッジ棚描画＋NEWリボン確認＋自動既読化
        app.showScreen("collection");
        const badgesGrid = ids.get("collection-badges-grid");
        assert.equal(badgesGrid.children.length, 8);
        assert.equal(ids.get("collection-badges-count").textContent, "2 / 8");
        assert.equal(app.storage.getBadgesSummary().newCount, 0);

        const stars10Btn = badgesGrid.children[0];
        const stars30Btn = badgesGrid.children[1];
        assert.ok(stars10Btn.innerHTML.includes("NEW"));
        assert.ok(stars10Btn.innerHTML.includes("きらぼし るーきー"));
        assert.ok(stars30Btn.innerHTML.includes("⭐ 10/30"));

        // 未解放バッジタップで wiggle + ひらがなヒント
        stars30Btn.dispatch("click");
        assert.equal(stars30Btn.classList.contains("wiggle"), true);
        assert.ok(ids.get("collection-hint-banner").textContent.includes("あと ⭐20こ"));

        // 解放済みバッジタップでジャンプ＋吹き出し＋粒子＋下部バー装備モード
        stars10Btn.dispatch("click");
        assert.equal(stars10Btn.classList.contains("is-cheering"), true);
        assert.ok(stars10Btn.querySelector(".badge-speech-bubble"));
        assert.ok(stars10Btn.querySelector(".badge-joy-burst"));
        assert.equal(ids.get("collection-action-bar").hidden, false);
        assert.equal(ids.get("collection-action-bar").classList.contains("is-badge-mode"), true);
        assert.equal(ids.get("btn-collection-detail").hidden, true);
        assert.equal(ids.get("btn-collection-favorite").textContent, "🌟 ホームに かざる");

        // 「ホームに かざる」タップで装備され、ホーム戻りで称号ピルに反映
        ids.get("btn-collection-favorite").dispatch("click");
        assert.equal(app.storage.getBadgesSummary().equippedId, "stars_10");
        app.showScreen("home");
        assert.ok(ids.get("home-badge-pill").textContent.includes("きらぼし るーきー"));
        assert.equal(ids.get("home-badge-pill").classList.contains("is-equipped"), true);
        assert.equal(ids.get("home-collection-new-dot").hidden, true);

        // HTML / CSS / SW アセット検証
        const indexHtml = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
        const styleCss = fs.readFileSync(path.join(rootDir, "css/style.css"), "utf8");
        const swJs = fs.readFileSync(path.join(rootDir, "sw.js"), "utf8");
        for (const id of [
          "home-badge-pill",
          "home-collection-new-dot",
          "collection-badges-section",
          "collection-badges-grid",
          "result-badge-toast"
        ]) {
          assert.ok(indexHtml.includes(`id="${id}"`), `index.html missing #${id}`);
        }
        for (const kf of ["badgeNewPulse", "badgeCheerJump", "badgeHoloShimmer", "badgeToastPop"]) {
          assert.ok(styleCss.includes(`@keyframes ${kf}`), `style.css missing @keyframes ${kf}`);
        }
        const reducedSection = styleCss.slice(styleCss.indexOf("@media (prefers-reduced-motion: reduce)"));
        assert.ok(reducedSection.includes(".badge-card.unlocked"));
        assert.ok(reducedSection.includes(".result-badge-toast.is-pop"));

        app._clearResultTimers();
        app.homeView.destroy();
      } finally {
        Object.defineProperty(globalThis, "navigator", { value: prevNavigator, configurable: true });
        globalThis.localStorage = prevLocalStorage;
      }
    } finally {
      env.restore();
    }
  });

  it("renders 5-axis radar chart safely, handles bidirectional selection, cancels rAF on close, and guards missing DOM nodes", () => {
    const env = installBrowserEnv(375, 667);
    const prevLocalStorage = globalThis.localStorage;
    try {
      const lsMap = new Map();
      globalThis.localStorage = {
        getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
        setItem: (k, v) => lsMap.set(k, String(v)),
        removeItem: (k) => lsMap.delete(k)
      };

      const storage = new StorageManager();
      const synth = new SoundSynth(true);

      // 1. 新規レーダー要素が存在しない旧モックDOMでも例外が発生しない
      const legacyIds = new Map([
        ["btn-parent-hold", createMockElement("button")],
        ["parent-hold-ring", createMockElement("circle")],
        ["overlay-parent", createMockElement("div")],
        ["parent-profile-label", createMockElement("span")],
        ["parent-spatial-score", createMockElement("span")],
        ["parent-spatial-bar", createMockElement("div")],
        ["parent-wm-score", createMockElement("span")],
        ["parent-wm-bar", createMockElement("div")],
        ["parent-chart", createCanvas(300, 140)],
        ["parent-stats-list", createMockElement("div")],
        ["btn-parent-close", createMockElement("button")],
        ["btn-parent-reset", createMockElement("button")]
      ]);
      legacyIds.get("overlay-parent").hidden = true;
      globalThis.document.getElementById = (id) => legacyIds.get(id) || null;

      const legacyDash = new ParentDashboard({ storage, synth, onReset: () => {} });
      legacyDash.open();
      assert.equal(legacyIds.get("overlay-parent").hidden, false);
      legacyDash.close();
      assert.equal(legacyIds.get("overlay-parent").hidden, true);

      // 2. 新規レーダー要素＋凡例が揃った環境での描画・rAFキャンセル・双方向選択
      storage.recordAttempt("readHop", { success: true, reactionMs: 900, targetMs: 2800 });
      storage.recordSessionComplete("readHop", 3, 100, ["lumi_star"], () => 0);

      const radarCanvas = createCanvas(315, 248);
      radarCanvas.clientHeight = 248;
      const chartCanvas = createCanvas(315, 140);
      chartCanvas.clientHeight = 140;

      const fullIds = new Map([
        ...legacyIds.entries(),
        ["parent-radar", radarCanvas],
        ["parent-radar-pills", createMockElement("div")],
        ["parent-radar-insight", createMockElement("div")],
        ["parent-chart-legend", createMockElement("div")],
        ["parent-chart-note", createMockElement("div")]
      ]);
      fullIds.set("parent-chart", chartCanvas);
      fullIds.get("overlay-parent").hidden = true;
      globalThis.document.getElementById = (id) => fullIds.get(id) || null;

      const dash = new ParentDashboard({ storage, synth, onReset: () => {} });
      dash.open();

      // アニメーションrAFが予約され、close()で確実にキャンセル・ResizeObserverも切断される
      assert.ok(dash.radarRaf !== null);
      assert.ok(env.rafQueue.has(dash.radarRaf));
      assert.equal(fullIds.get("parent-radar-pills").children.length, 5);
      assert.equal(fullIds.get("parent-chart-legend").children.length, 7);
      assert.ok(fullIds.get("parent-chart-note").textContent.includes("1種が記録中"));
      assert.ok(fullIds.get("parent-radar-insight").innerHTML.includes("いちばん得意"));

      // ピルタップで軸選択（reading = index 3）
      const readingPill = fullIds.get("parent-radar-pills").children[3];
      readingPill.dispatch("click");
      assert.equal(dash.selectedAxisKey, "reading");
      assert.ok(fullIds.get("parent-radar-insight").innerHTML.includes("音読/読解"));
      assert.ok(fullIds.get("parent-radar-insight").innerHTML.includes("ReadHop"));

      // Canvas頂点タップで別軸（spatial = index 0）へ切替、再タップで解除
      const spatialVertex = dash._radarVertices.find((v) => v.key === "spatial");
      assert.ok(spatialVertex);
      radarCanvas.dispatch("pointerdown", spatialVertex.x, spatialVertex.y);
      assert.equal(dash.selectedAxisKey, "spatial");
      assert.ok(fullIds.get("parent-radar-insight").innerHTML.includes("空間認識"));

      radarCanvas.dispatch("pointerdown", spatialVertex.x, spatialVertex.y);
      assert.equal(dash.selectedAxisKey, null);

      // 再度アニメ中に close() を呼ぶと rAF と ResizeObserver が解放される
      dash.open();
      const activeRaf = dash.radarRaf;
      assert.ok(activeRaf !== null && env.rafQueue.has(activeRaf));
      dash.close();
      assert.equal(dash.radarRaf, null);
      assert.equal(env.rafQueue.has(activeRaf), false);
      assert.equal(dash._resizeObserver, null);

      // index.html / css/style.css 構造検証
      const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
      const indexHtml = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
      const styleCss = fs.readFileSync(path.join(rootDir, "css/style.css"), "utf8");
      for (const id of ["parent-radar", "parent-radar-pills", "parent-radar-insight", "parent-chart-legend", "parent-chart-note"]) {
        assert.ok(indexHtml.includes(`id="${id}"`), `index.html missing #${id}`);
      }
      assert.ok(styleCss.includes(".radar-card"));
      assert.ok(styleCss.includes("#parent-radar"));
    } finally {
      globalThis.localStorage = prevLocalStorage;
      env.restore();
    }
  });

  it("builds 4-quadrant Japanese 2-line parent coaching without dummy history[0] leakage and renders 7-day stamp calendar in ParentDashboard", () => {
    const env = installBrowserEnv(375, 667);
    const prevLocalStorage = globalThis.localStorage;
    try {
      const lsMap = new Map();
      globalThis.localStorage = {
        getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
        setItem: (k, v) => lsMap.set(k, String(v)),
        removeItem: (k) => lsMap.delete(k)
      };

      const storage = new StorageManager();
      const synth = new SoundSynth(true);

      // 1. 未プレイ状態（createGameStatsの初期ダミー点 history[0] のみ）で正答率100%に誤判定されない
      const unplayedAdvice = buildParentCoachingAdvice({
        profile: storage.getActiveProfile(),
        dateKey: "2026-11-29"
      });
      assert.equal(unplayedAdvice.tone, "unplayed");
      assert.ok(unplayedAdvice.praiseLine.includes("まだプレイきろくはありません"));
      assert.equal(unplayedAdvice.praiseLine.includes("100%"), false);
      assert.ok(unplayedAdvice.adviceLine.length > 0);

      // 2. 高正答率 (>=85%) × 7歳(fox)
      storage.setActiveProfile("fox");
      const foxProfile = storage.getActiveProfile();
      foxProfile.games.numBeam.plays = 2;
      foxProfile.games.numBeam.hits = 9;
      foxProfile.games.numBeam.misses = 1;
      foxProfile.games.numBeam.skill = 5.4;
      foxProfile.games.numBeam.bestCombo = 5;
      foxProfile.games.numBeam.history.push({ ts: 1000, skill: 5.4, accuracy: 90 });
      const highAdvice = buildParentCoachingAdvice({ profile: foxProfile, dateKey: "2026-11-29" });
      assert.equal(highAdvice.tone, "high");
      assert.ok(highAdvice.praiseLine.includes("90%"));
      assert.ok(highAdvice.adviceLine.length > 0);

      // 3. 安定帯 (70〜84%) × 自由(cat)
      storage.setActiveProfile("cat");
      const catProfile = storage.getActiveProfile();
      catProfile.games.starStep.plays = 1;
      catProfile.games.starStep.hits = 3;
      catProfile.games.starStep.misses = 1;
      catProfile.games.starStep.skill = 3.1;
      catProfile.games.starStep.history.push({ ts: 1000, skill: 3.1, accuracy: 75 });
      const steadyAdvice = buildParentCoachingAdvice({ profile: catProfile, dateKey: "2026-11-29" });
      assert.equal(steadyAdvice.tone, "steady");
      assert.ok(steadyAdvice.praiseLine.includes("75%"));
      assert.ok(steadyAdvice.adviceLine.length > 0);

      // 4. 挑戦・踏ん張り帯 (<70%) × 5歳(chick)：努力承認＋次の一歩
      storage.setActiveProfile("chick");
      const chickProfile = storage.getActiveProfile();
      chickProfile.games.readHop.plays = 1;
      chickProfile.games.readHop.hits = 1;
      chickProfile.games.readHop.misses = 3;
      chickProfile.games.readHop.skill = 1.4;
      chickProfile.games.readHop.history.push({ ts: 1000, skill: 1.4, accuracy: 25 });
      storage.recordSessionComplete("readHop", 1, 25, ["lumi_star"], () => 0);
      const effortAdvice = buildParentCoachingAdvice({ profile: storage.getActiveProfile() });
      assert.equal(effortAdvice.tone, "effort");
      assert.ok(effortAdvice.praiseLine.includes("25%"));
      assert.ok(effortAdvice.praiseLine.includes("挑戦") || effortAdvice.praiseLine.includes("あきらめず"));
      assert.ok(effortAdvice.adviceLine.includes("褒め"));

      // 5. ParentDashboard 描画検証（7日セル・今日マーク・2行コーチング・HTML/CSS整合性）
      const coachingCard = createMockElement("section");
      const coachingBadge = createMockElement("span");
      const coachingPraise = createMockElement("p");
      const coachingAdvice = createMockElement("p");
      const weeklyGrid = createMockElement("div");
      const weeklyMeta = createMockElement("span");
      const radarCanvas = createCanvas(315, 248);
      radarCanvas.clientHeight = 248;
      const chartCanvas = createCanvas(315, 140);
      chartCanvas.clientHeight = 140;

      const ids = new Map([
        ["btn-parent-hold", createMockElement("button")],
        ["parent-hold-ring", createMockElement("circle")],
        ["overlay-parent", createMockElement("div")],
        ["parent-profile-label", createMockElement("span")],
        ["parent-coaching-card", coachingCard],
        ["parent-coaching-badge", coachingBadge],
        ["parent-coaching-praise", coachingPraise],
        ["parent-coaching-advice", coachingAdvice],
        ["parent-weekly-grid", weeklyGrid],
        ["parent-weekly-meta", weeklyMeta],
        ["parent-radar", radarCanvas],
        ["parent-radar-pills", createMockElement("div")],
        ["parent-radar-insight", createMockElement("div")],
        ["parent-spatial-score", createMockElement("span")],
        ["parent-spatial-bar", createMockElement("div")],
        ["parent-wm-score", createMockElement("span")],
        ["parent-wm-bar", createMockElement("div")],
        ["parent-chart", chartCanvas],
        ["parent-chart-legend", createMockElement("div")],
        ["parent-chart-note", createMockElement("div")],
        ["parent-stats-list", createMockElement("div")],
        ["btn-parent-close", createMockElement("button")],
        ["btn-parent-reset", createMockElement("button")]
      ]);
      ids.get("overlay-parent").hidden = true;
      globalThis.document.getElementById = (id) => ids.get(id) || null;

      const dash = new ParentDashboard({ storage, synth, onReset: () => {} });
      dash.open();

      assert.equal(weeklyGrid.children.length, 7);
      assert.ok(weeklyGrid.children[6].className.includes("is-today"));
      assert.ok(weeklyGrid.children[6].className.includes("is-stamped"));
      assert.ok(weeklyMeta.textContent.includes("今週 1/7日"));
      assert.ok(coachingPraise.textContent.length > 0);
      assert.ok(coachingAdvice.textContent.length > 0);
      assert.equal(coachingCard.dataset.tone, "effort");
      dash.close();

      const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
      const indexHtml = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
      const styleCss = fs.readFileSync(path.join(rootDir, "css/style.css"), "utf8");
      for (const id of [
        "parent-coaching-card",
        "parent-coaching-badge",
        "parent-coaching-praise",
        "parent-coaching-advice",
        "parent-weekly-grid",
        "parent-weekly-meta"
      ]) {
        assert.ok(indexHtml.includes(`id="${id}"`), `index.html missing #${id}`);
      }
      assert.ok(indexHtml.indexOf("parent-coaching-card") < indexHtml.indexOf("radar-card"));
      assert.ok(indexHtml.indexOf("parent-weekly-card") < indexHtml.indexOf("radar-card"));
      assert.ok(styleCss.includes(".parent-coaching-card"));
      assert.ok(styleCss.includes(".weekly-calendar-grid"));
      assert.ok(styleCss.includes(".weekly-day-cell.is-stamped.is-today"));
    } finally {
      globalThis.localStorage = prevLocalStorage;
      env.restore();
    }
  });

  it("enforces gentle digital-wellbeing rest flow: protects active play & 3-tap egg hatch, shows yawning Lumi #overlay-rest, blocks across profile switch, and allows parent extend/reset", async () => {
    const env = installBrowserEnv(375, 667);
    const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    try {
      const makeRichEl = (tag = "div") => {
        const el = createMockElement(tag);
        el.disabled = false;
        let innerHtmlVal = "";
        Object.defineProperty(el, "innerHTML", {
          get: () => innerHtmlVal,
          set: (v) => {
            innerHtmlVal = String(v ?? "");
            if (innerHtmlVal === "") {
              for (const c of el.children) c.parentNode = null;
              el.children.length = 0;
            }
          },
          configurable: true
        });
        el.querySelectorAll = (sel) => {
          if (!sel.startsWith(".")) return [];
          const cls = sel.slice(1);
          const out = [];
          const walk = (node) => {
            for (const c of node.children || []) {
              if ((c.className || "").split(/\s+/).includes(cls) || c.classList?.contains(cls)) {
                out.push(c);
              }
              walk(c);
            }
          };
          walk(el);
          return out;
        };
        el.querySelector = (sel) => el.querySelectorAll(sel)[0] || null;
        return el;
      };

      const makeCanvasWithClear = (w, h) => {
        const c = createCanvas(w, h);
        c.clientHeight = h;
        const ctx = c.getContext();
        ctx.clearRect = () => {};
        return c;
      };

      const limitGroup = makeRichEl("div");
      const btnOff = makeRichEl("button");
      btnOff.className = "parent-limit-btn";
      btnOff.dataset.limit = "0";
      const btn10 = makeRichEl("button");
      btn10.className = "parent-limit-btn";
      btn10.dataset.limit = "10";
      const btn15 = makeRichEl("button");
      btn15.className = "parent-limit-btn";
      btn15.dataset.limit = "15";
      limitGroup.appendChild(btnOff);
      limitGroup.appendChild(btn10);
      limitGroup.appendChild(btn15);

      const overlayParent = makeRichEl("div");
      overlayParent.hidden = true;
      const overlayResult = makeRichEl("div");
      overlayResult.hidden = true;
      const overlayRest = makeRichEl("div");
      overlayRest.hidden = true;
      const homeRestBanner = makeRichEl("section");
      homeRestBanner.hidden = true;
      const resultRestBtn = makeRichEl("button");
      resultRestBtn.hidden = true;
      const resultRestNote = makeRichEl("div");
      resultRestNote.hidden = true;

      const resultStars = [makeRichEl("span"), makeRichEl("span"), makeRichEl("span")];
      const ids = new Map([
        ["screen-home", makeRichEl("section")],
        ["screen-game", makeRichEl("section")],
        ["screen-collection", makeRichEl("section")],
        ["game-canvas", makeCanvasWithClear(375, 667)],
        ["hud-progress", makeRichEl("div")],
        ["hud-combo", makeRichEl("div")],
        ["btn-sound", makeRichEl("button")],
        ["btn-game-sound", makeRichEl("button")],
        ["sound-toast", makeRichEl("div")],
        ["btn-game-back", makeRichEl("button")],
        ["btn-hero-mascot", makeRichEl("button")],
        ["home-mascot-bond-pill", makeRichEl("span")],
        ["home-badge-pill", makeRichEl("button")],
        ["home-collection-new-dot", makeRichEl("span")],
        ["profile-bar", makeRichEl("div")],
        ["home-egg-icon", makeRichEl("div")],
        ["home-egg-remaining", makeRichEl("span")],
        ["home-egg-dots", makeRichEl("div")],
        ["home-total-stars", makeRichEl("span")],
        ["home-creature-count", makeRichEl("span")],
        ["home-rest-banner", homeRestBanner],
        ["btn-home-rest-open", makeRichEl("button")],
        ["game-cards", makeRichEl("div")],
        ["btn-open-collection", makeRichEl("button")],
        ["overlay-result", overlayResult],
        ["result-panel", makeRichEl("div")],
        ["result-message", makeRichEl("p")],
        ["result-daily-badge", makeRichEl("div")],
        ["result-badge-toast", makeRichEl("div")],
        ["result-rest-note", resultRestNote],
        ["hatch-stage", makeRichEl("div")],
        ["hatch-prompt", makeRichEl("p")],
        ["hatch-step-dots", makeRichEl("div")],
        ["hatch-count-badge", makeRichEl("span")],
        ["btn-hatch-egg", makeRichEl("button")],
        ["hatch-egg-visual", makeRichEl("span")],
        ["hatch-onomatopoeia", makeRichEl("span")],
        ["hatch-hand-hint", makeRichEl("span")],
        ["hatch-burst-layer", makeRichEl("span")],
        ["hatch-box", makeRichEl("div")],
        ["hatch-badge", makeRichEl("div")],
        ["hatch-creature-wrap", makeRichEl("div")],
        ["hatch-creature-name", makeRichEl("div")],
        ["hatch-creature-desc", makeRichEl("div")],
        ["hatch-bond-badge", makeRichEl("div")],
        ["result-egg-progress", makeRichEl("div")],
        ["result-egg-icon", makeRichEl("button")],
        ["result-egg-dots", makeRichEl("div")],
        ["result-egg-remaining", makeRichEl("span")],
        ["btn-result-home", makeRichEl("button")],
        ["btn-result-collection", makeRichEl("button")],
        ["btn-result-replay", makeRichEl("button")],
        ["btn-result-rest", resultRestBtn],
        ["overlay-rest", overlayRest],
        ["rest-panel", makeRichEl("div")],
        ["rest-bubble", makeRichEl("div")],
        ["btn-rest-lumi", makeRichEl("button")],
        ["rest-lumi-hint", makeRichEl("span")],
        ["rest-heading", makeRichEl("h2")],
        ["rest-summary", makeRichEl("p")],
        ["btn-rest-home", makeRichEl("button")],
        ["btn-rest-parent-hold", makeRichEl("button")],
        ["rest-parent-hold-ring", makeRichEl("circle")],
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
        ["btn-collection-back", makeRichEl("button")],
        ["btn-parent-hold", makeRichEl("button")],
        ["parent-hold-ring", makeRichEl("circle")],
        ["overlay-parent", overlayParent],
        ["parent-profile-label", makeRichEl("span")],
        ["parent-playtime-card", makeRichEl("section")],
        ["parent-limit-group", limitGroup],
        ["parent-playtime-status", makeRichEl("span")],
        ["parent-playtime-bar", makeRichEl("div")],
        ["btn-playtime-extend", makeRichEl("button")],
        ["btn-playtime-reset", makeRichEl("button")],
        ["parent-spatial-score", makeRichEl("span")],
        ["parent-spatial-bar", makeRichEl("div")],
        ["parent-wm-score", makeRichEl("span")],
        ["parent-wm-bar", makeRichEl("div")],
        ["parent-chart", makeCanvasWithClear(300, 140)],
        ["parent-stats-list", makeRichEl("div")],
        ["btn-parent-close", makeRichEl("button")],
        ["btn-parent-reset", makeRichEl("button")]
      ]);
      ids.get("collection-action-bar").hidden = true;
      ids.get("result-badge-toast").hidden = true;
      ids.get("hatch-stage").hidden = true;
      ids.get("hatch-box").hidden = true;

      const docListeners = new Map();
      globalThis.document.visibilityState = "visible";
      globalThis.document.getElementById = (id) => ids.get(id) || null;
      globalThis.document.querySelector = () => null;
      globalThis.document.querySelectorAll = (sel) => (sel === "#result-stars-row .result-star" ? resultStars : []);
      globalThis.document.createElement = (tag) => makeRichEl(tag);
      globalThis.document.addEventListener = (t, fn) => {
        if (!docListeners.has(t)) docListeners.set(t, []);
        docListeners.get(t).push(fn);
      };
      globalThis.document.removeEventListener = (t, fn) => {
        docListeners.set(t, (docListeners.get(t) || []).filter((f) => f !== fn));
      };
      globalThis.document.documentElement = { dataset: {} };

      const prevNavigator = globalThis.navigator;
      const prevLocalStorage = globalThis.localStorage;
      Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
      const lsMap = new Map();
      globalThis.localStorage = {
        getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
        setItem: (k, v) => lsMap.set(k, String(v)),
        removeItem: (k) => lsMap.delete(k)
      };

      try {
        const app = new App();
        try {
          let restChimeCalls = 0;
        const origRestChime = app.synth.playRestChime.bind(app.synth);
        app.synth.playRestChime = () => {
          restChimeCalls += 1;
          return origRestChime();
        };

        // 1. 保護者ダッシュボードで 10分 に設定
        app.parentDashboard.open();
        btn10.dispatch("click");
        assert.equal(app.storage.getPlayLimitMinutes(), 10);
        assert.equal(btn10.getAttribute("aria-checked"), "true");
        assert.equal(btnOff.getAttribute("aria-checked"), "false");
        app.parentDashboard.close();

        // 2. フォアグラウンド計測（visible中は積算、hidden中は停止）
        let fakeNow = 10000;
        app._nowMs = () => fakeNow;
        app._lastPlayTickMs = fakeNow;
        fakeNow += 3000;
        app.tickPlayTime(fakeNow);
        globalThis.document.visibilityState = "hidden";
        for (const fn of docListeners.get("visibilitychange") || []) fn();
        assert.equal(app.storage.getPlayTimeStatus().elapsedMs, 3000);

        fakeNow += 4000;
        app.tickPlayTime(fakeNow); // hidden中は増えない
        assert.equal(app.storage.getPlayTimeStatus().elapsedMs, 3000);

        globalThis.document.visibilityState = "visible";
        for (const fn of docListeners.get("visibilitychange") || []) fn();
        fakeNow += 2000;
        app.flushPlayTime();
        assert.equal(app.storage.getPlayTimeStatus().elapsedMs, 5000);

        // 3. ゲーム開始し、プレイ中に10分到達してもゲームは中断されない
        assert.equal(app.launchGame("starStep"), true);
        assert.ok(app.activeGame);
        assert.equal(app.activeGame.destroyed, false);
        assert.equal(overlayRest.hidden, true);

        // 10分(600,000ms)に到達させる
        for (let i = 0; i < 120; i++) {
          app.storage.recordPlayElapsedMs(5000);
        }
        assert.equal(app.storage.getPlayTimeStatus().reached, true);
        assert.equal(app.activeGame.destroyed, false);
        assert.equal(overlayRest.hidden, true);

        // 4. たまご満タン状態にしてゲーム完了 → 3タップ孵化中は全ボタン無効・#overlay-restは被さらない
        app.storage.getActiveProfile().eggProgress = 4;
        app._handleGameComplete("starStep", { starsEarned: 2, accuracyPct: 100, bestCombo: 4 });
        assert.equal(overlayResult.hidden, false);
        assert.equal(overlayRest.hidden, true);
        assert.equal(ids.get("hatch-stage").hidden, false);
        assert.equal(ids.get("btn-result-replay").hidden, true);
        assert.equal(resultRestBtn.hidden, false);
        assert.equal(resultRestBtn.disabled, true);
        assert.equal(ids.get("btn-result-home").disabled, true);

        // 3タップ孵化を完了する（間隔>=180ms）
        let hatchNow = 1000;
        const origPerfNow = globalThis.performance?.now;
        if (globalThis.performance) {
          globalThis.performance.now = () => hatchNow;
        }
        try {
          ids.get("btn-hatch-egg").dispatch("click");
          hatchNow += 250;
          ids.get("btn-hatch-egg").dispatch("click");
          hatchNow += 250;
          ids.get("btn-hatch-egg").dispatch("click");
        } finally {
          if (globalThis.performance && origPerfNow) {
            globalThis.performance.now = origPerfNow;
          }
        }
        // リビール用タイマー(420ms)完了を待つ
        await new Promise((resolve) => setTimeout(resolve, 460));
        assert.equal(ids.get("hatch-box").hidden, false);
        assert.equal(resultRestBtn.disabled, false);
        assert.equal(ids.get("btn-result-home").disabled, false);

        // 5. 「🌙 おやすみ」押下で #overlay-rest が表示され、今日のスター・寝かしつけ反応・音設定が機能する
        resultRestBtn.dispatch("click");
        assert.equal(overlayResult.hidden, true);
        assert.equal(overlayRest.hidden, false);
        assert.equal(ids.get("rest-heading").textContent, "🌙 きょうは たくさん がんばったね！ めを やすめよう");
        assert.ok(ids.get("rest-summary").textContent.includes("★2こ"));
        assert.equal(restChimeCalls, 1); // muted=trueでも呼び出し自体は行われ、synth内部で無音ガード

        // ルミを2回タップして寝かしつけ
        ids.get("btn-rest-lumi").dispatch("click");
        assert.ok(ids.get("rest-bubble").textContent.includes("なでなで"));
        ids.get("btn-rest-lumi").dispatch("click");
        assert.equal(ids.get("btn-rest-lumi").classList.contains("is-sleeping"), true);
        assert.ok(ids.get("rest-bubble").textContent.includes("おやすみ"));

        // restOverlay表示中はカウント停止
        const beforeRestMs = app.storage.getPlayTimeStatus().elapsedMs;
        fakeNow += 4000;
        app.tickPlayTime(fakeNow);
        assert.equal(app.storage.getPlayTimeStatus().elapsedMs, beforeRestMs);

        // 6. 「🌙 また あしたね（おしまい）」でホームに戻るとおやすみ表示＋他プロファイルでも起動ブロック（図鑑は許可）
        ids.get("btn-rest-home").dispatch("click");
        assert.equal(overlayRest.hidden, true);
        assert.equal(homeRestBanner.hidden, false);
        const cards = ids.get("game-cards").children;
        assert.ok(cards.length > 0);
        assert.equal(cards[0].className.includes("is-resting"), true);

        // プロファイル切替しても制限回避できない
        app.storage.setActiveProfile("fox");
        app.homeView.render();
        assert.equal(homeRestBanner.hidden, false);
        assert.equal(app.launchGame("numBeam"), false);
        assert.equal(overlayRest.hidden, false);

        // 図鑑閲覧はブロックされない
        ids.get("btn-rest-home").dispatch("click");
        app.showScreen("collection");
        assert.equal(ids.get("screen-collection").classList.contains("active"), true);

        // 7. #overlay-rest 内の長押しおとな導線 → +5分延長 / リセット / OFF で即座に再プレイ可能
        app.openRestOverlay();
        let holdNow = 2000;
        app._nowMs = () => holdNow;
        ids.get("btn-rest-parent-hold").dispatch("pointerdown");
        holdNow += 1500;
        const pendingHoldRafs = [...env.rafQueue.values()];
        for (const cb of pendingHoldRafs) cb(holdNow);
        assert.equal(overlayParent.hidden, false);

        ids.get("btn-playtime-extend").dispatch("click");
        assert.equal(app.storage.getPlayTimeStatus().reached, false);
        assert.equal(overlayRest.hidden, true);
        assert.equal(homeRestBanner.hidden, true);
        app.parentDashboard.close();
        assert.equal(app.launchGame("numBeam"), true);

        // タイマーリセット & OFF切替確認
        app.parentDashboard.open();
        ids.get("btn-playtime-reset").dispatch("click");
        assert.equal(app.storage.getPlayTimeStatus().elapsedMs, 0);
        btnOff.dispatch("click");
        assert.equal(app.storage.getPlayLimitMinutes(), 0);
        app.parentDashboard.close();

        // リザルト画面で時間到達時に「🏠 ホーム」を押しても #overlay-rest へ優しく誘導される
        app.storage.setPlayLimitMinutes(10);
        for (let i = 0; i < 120; i++) app.storage.recordPlayElapsedMs(5000);
        app._handleGameComplete("numBeam", { starsEarned: 3, accuracyPct: 100 });
        assert.equal(overlayResult.hidden, false);
        assert.equal(overlayRest.hidden, true);
        ids.get("btn-result-home").dispatch("click");
        assert.equal(overlayResult.hidden, true);
        assert.equal(overlayRest.hidden, false);

        // 新規DOM要素が欠落した旧モック環境でも ParentDashboard が例外を出さない
        const minimalIds = new Map([
          ["overlay-parent", makeRichEl("div")],
          ["btn-parent-close", makeRichEl("button")],
          ["btn-parent-reset", makeRichEl("button")]
        ]);
        minimalIds.get("overlay-parent").hidden = true;
        const prevGetById = globalThis.document.getElementById;
        globalThis.document.getElementById = (id) => minimalIds.get(id) || null;
        try {
          const minimalDash = new ParentDashboard({
            storage: app.storage,
            synth: app.synth,
            onReset: () => {}
          });
          minimalDash.open();
          assert.equal(minimalIds.get("overlay-parent").hidden, false);
          minimalDash.close();
          assert.equal(minimalIds.get("overlay-parent").hidden, true);
        } finally {
          globalThis.document.getElementById = prevGetById;
        }

        // 8. HTML / CSS 構造検証
        const indexHtml = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
        const styleCss = fs.readFileSync(path.join(rootDir, "css/style.css"), "utf8");
        for (const id of [
          "parent-playtime-card",
          "parent-limit-group",
          "parent-playtime-status",
          "parent-playtime-bar",
          "btn-playtime-extend",
          "btn-playtime-reset",
          "home-rest-banner",
          "btn-result-rest",
          "overlay-rest",
          "btn-rest-lumi",
          "rest-heading",
          "btn-rest-home",
          "btn-rest-parent-hold"
        ]) {
          assert.ok(indexHtml.includes(`id="${id}"`), `index.html missing #${id}`);
        }
        for (const kf of ["lumiYawnMouth", "lumiYawnBlink", "restFloatZzz"]) {
          assert.ok(styleCss.includes(`@keyframes ${kf}`), `style.css missing @keyframes ${kf}`);
        }
        const reducedSection = styleCss.slice(styleCss.indexOf("@media (prefers-reduced-motion: reduce)"));
        assert.ok(reducedSection.includes(".rest-yawn-mouth"));
        assert.ok(reducedSection.includes(".rest-eye-lid"));
        assert.ok(reducedSection.includes(".rest-zzz"));
        const compactSection = styleCss.slice(styleCss.indexOf("@media (max-height: 480px)"));
        assert.ok(compactSection.includes(".rest-panel"));
        assert.ok(compactSection.includes(".rest-finish-btn"));
        } finally {
          app.destroy();
        }
      } finally {
        Object.defineProperty(globalThis, "navigator", { value: prevNavigator, configurable: true });
        globalThis.localStorage = prevLocalStorage;
      }
    } finally {
      env.restore();
    }
  });

  it("App sound-on tap primes speechSynthesis and recovers AudioContext after hanging visibilitychange resume()", async () => {
    const env = installBrowserEnv(375, 667);
    const prevNavigator = globalThis.navigator;
    const prevLocalStorage = globalThis.localStorage;
    try {
      let resumeCalls = 0;
      let hangResume = true;
      class MockHangCtx {
        constructor() {
          this.state = "suspended";
          this.sampleRate = 44100;
          this.destination = {};
        }
        get currentTime() { return 1.0; }
        addEventListener() {}
        createGain() { return { gain: { value: 1, setValueAtTime: () => {}, linearRampToValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, cancelScheduledValues: () => {} }, connect: () => {}, disconnect: () => {} }; }
        createBiquadFilter() { return { type: "lowpass", frequency: { value: 3400 }, Q: { value: 0.7 }, connect: () => {}, disconnect: () => {} }; }
        createDynamicsCompressor() { return { threshold: { value: -14 }, knee: { value: 14 }, ratio: { value: 8 }, attack: { value: 0.003 }, release: { value: 0.14 }, connect: () => {}, disconnect: () => {} }; }
        createOscillator() { return { type: "sine", frequency: { value: 440, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, detune: { setValueAtTime: () => {} }, connect: () => {}, disconnect: () => {}, start: () => {}, stop: () => {}, onended: null }; }
        createBuffer() { return { getChannelData: () => new Float32Array(1) }; }
        createBufferSource() { return { buffer: null, connect: () => {}, disconnect: () => {}, start: () => {}, stop: () => {}, onended: null }; }
        resume() {
          resumeCalls += 1;
          if (hangResume) return new Promise(() => {});
          this.state = "running";
          return Promise.resolve();
        }
      }
      globalThis.window.AudioContext = MockHangCtx;

      const docListeners = new Map();
      const ids = new Map([
        ["screen-home", createMockElement("section")],
        ["screen-game", createMockElement("section")],
        ["screen-collection", createMockElement("section")],
        ["game-canvas", createMockElement("canvas")],
        ["hud-progress", createMockElement("div")],
        ["hud-combo", createMockElement("div")],
        ["btn-sound", createMockElement("button")],
        ["btn-game-sound", createMockElement("button")],
        ["sound-toast", createMockElement("div")],
        ["btn-game-back", createMockElement("button")],
        ["btn-result-home", createMockElement("button")],
        ["btn-result-collection", createMockElement("button")],
        ["btn-result-replay", createMockElement("button")],
        ["btn-collection-back", createMockElement("button")],
        ["btn-creature-close", createMockElement("button")],
        ["btn-creature-favorite", createMockElement("button")],
        ["btn-parent-hold", createMockElement("button")],
        ["btn-parent-close", createMockElement("button")],
        ["btn-parent-reset", createMockElement("button")],
        ["btn-hero-mascot", createMockElement("button")],
        ["btn-open-collection", createMockElement("button")],
        ["overlay-result", createMockElement("div")],
        ["overlay-creature", createMockElement("div")],
        ["overlay-parent", createMockElement("div")],
        ["profile-bar", createMockElement("div")],
        ["game-cards", createMockElement("div")],
        ["home-egg-icon", createMockElement("div")],
        ["home-egg-dots", createMockElement("div")],
        ["home-egg-remaining", createMockElement("span")],
        ["home-total-stars", createMockElement("span")],
        ["home-creature-count", createMockElement("span")]
      ]);
      const prevDoc = globalThis.document;
      globalThis.document = {
        visibilityState: "visible",
        documentElement: { dataset: {} },
        getElementById: (id) => ids.get(id) || null,
        querySelector: () => null,
        querySelectorAll: () => [],
        createElement: (tag) => createMockElement(tag),
        addEventListener: (t, fn) => {
          if (!docListeners.has(t)) docListeners.set(t, []);
          docListeners.get(t).push(fn);
        },
        removeEventListener: (t, fn) => {
          docListeners.set(t, (docListeners.get(t) || []).filter((f) => f !== fn));
        }
      };
      const store = new Map();
      globalThis.localStorage = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k)
      };
      Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });

      const app = new App();
      try {
        // 1. 初回音ONボタン押下で primeSpeech() が走り volume=0 のプライミング発話が行われる
        let primeCount = 0;
        const origPrime = app.synth.primeSpeech.bind(app.synth);
        app.synth.primeSpeech = () => {
          primeCount += 1;
          return origPrime();
        };
        hangResume = false;
        ids.get("btn-sound").dispatch("click");
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(app.synth.isMuted(), false);
        assert.equal(primeCount, 1);
        assert.equal(env.speechSpeaks, 1);
        assert.equal(env.lastUtterance.volume, 0);

        // 2. visibilitychange 復帰で ctx.resume() が宙ぶらりんになった後でも、後続のユーザータップで復帰する
        app.synth.ctx.state = "suspended";
        hangResume = true;
        for (const fn of docListeners.get("visibilitychange") || []) fn();
        assert.equal(resumeCalls, 2);
        assert.ok(app.synth._resumingPromise);

        // 音OFF→音ONユーザータップで再試行し running 復帰
        ids.get("btn-sound").dispatch("click");
        hangResume = false;
        ids.get("btn-sound").dispatch("click");
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(app.synth.ctx.state, "running");
        assert.equal(resumeCalls, 3);
      } finally {
        app.destroy();
        globalThis.document = prevDoc;
      }
    } finally {
      Object.defineProperty(globalThis, "navigator", { value: prevNavigator, configurable: true });
      globalThis.localStorage = prevLocalStorage;
      env.restore();
    }
  });

  it("ReadHop excludes model listen playback from chunk reading rhythm, NumBeam tolerates 20px wobbly taps while rejecting 40px horizontal cancel drags & renders BORROW_SUB progress, and TraceRhythm replays word audio with muted nudge", () => {
    const env = installBrowserEnv(375, 667);
    const origNow = performance.now;
    let fakeNowMs = 10000;
    performance.now = () => fakeNowMs;

    try {
      const storage = createStorage();

      // 1. ReadHop: お手本音声を 3200ms 聴いた後に 1200ms で音読しても、お手本再生時間は算入されず ideal 評価になる
      const unmutedSynth = new SoundSynth(false);
      const rhCanvas = createCanvas(375, 667);
      const rh = new ReadHopGame(rhCanvas, { storage, synth: unmutedSynth });
      rh.start();
      fakeNowMs += 200;
      rh._handleListenTap(rh.listenBtnEl, false);
      assert.equal(rh.isListeningSample, true);
      assert.ok(env.lastUtterance);
      env.lastUtterance.onstart();
      fakeNowMs += 3200; // お手本再生＋TTS待機に 3.2秒かかった想定
      env.lastUtterance.onend();
      assert.equal(rh.isListeningSample, false);
      assert.equal(rh.stepStartTime, fakeNowMs, "stepStartTime must reset upon finishSync()");
      assert.equal(rh.nextBtnEl.classList.contains("is-listen-ready"), true, "next button bounces after listen finishes");

      fakeNowMs += 1500; // 純粋な音読 1.5秒
      rh._advanceChunk();
      assert.equal(rh.storyChunkDeltas[0], 1500, "storyChunkDeltas must exclude 3.2s model playback");
      assert.equal(rh.currentStoryRhythm.zone, "ideal");

      // お手本再生中の割り込み「🐾 よんだよ！」でも視聴時間が混入せず破綻しない
      rh.isStepping = false;
      rh.chunkIndex = 1;
      rh.stepStartTime = fakeNowMs;
      rh._handleListenTap(rh.listenBtnEl, false);
      assert.equal(rh.isListeningSample, true);
      fakeNowMs += 4000;
      rh._advanceChunk();
      assert.equal(rh.isListeningSample, false);
      assert.ok(rh.storyChunkDeltas[1] < 3500, `interrupt fallback delta (${rh.storyChunkDeltas[1]}) must exclude 4s listen delay`);
      rh.destroy();

      // 2. NumBeam: 20px 程度の縦揺れタップは発射され、40px 以上の横合体キャンセルは誤発射せず scale=1.16 弾性帰還
      const nbStorage = createStorage();
      nbStorage.getGameStats("numBeam").skill = 8.2; // Tier 4 mental (showTenFrame=false)
      nbStorage.getGameStats("numBeam").plays = 2;
      const nbCanvas = createCanvas(375, 667);
      const nb = new NumBeamGame(nbCanvas, { storage: nbStorage, synth: new SoundSynth(true) });
      nb.start();
      nb.wave = {
        tier: 4,
        mode: "borrowSub",
        minuend: 13,
        subtrahend: 5,
        answerValue: 8,
        target: 8,
        charged: 3,
        allowMerge: true,
        cherrySplit: { fromTen: 5, ones: 3 },
        handOrbs: []
      };
      nb.handOrbs = [2, 3, 5, 1].map((v, i) => nb._createVisualOrb({ id: `nb_${i}`, value: v, parts: [v] }, i));
      nb._computeLayout(375, 667);
      for (const o of nb.handOrbs) o.scale = 1;

      // (a) 左端オーブを左方向へ 44px ドラッグしてキャンセル（他オーブ非吸着）→ 誤発射せず orb.scale = 1.16
      const cancelOrb = nb.handOrbs[0];
      nbCanvas.dispatch("pointerdown", cancelOrb.x, cancelOrb.y, 81);
      nbCanvas.dispatch("pointermove", cancelOrb.x - 44, cancelOrb.y - 4, 81);
      nbCanvas.dispatch("pointerup", cancelOrb.x - 44, cancelOrb.y - 4, 81);
      assert.equal(nb.activeBeam, null, "44px horizontal cancel drag must not misfire");
      assert.equal(cancelOrb.scale, 1.16, "cancelled orb must show 1.16 elastic feedback");

      // (b) 20px 縦揺れタップ（14〜34px帯）は取りこぼさず発射する
      cancelOrb.x = cancelOrb.homeX;
      cancelOrb.y = cancelOrb.homeY;
      const tapOrb = nb.handOrbs[1];
      nbCanvas.dispatch("pointerdown", tapOrb.x, tapOrb.y, 82);
      nbCanvas.dispatch("pointermove", tapOrb.x + 6, tapOrb.y - 19, 82);
      nbCanvas.dispatch("pointerup", tapOrb.x + 6, tapOrb.y - 19, 82);
      assert.ok(nb.activeBeam !== null, "20px wobbly tap must fire beam");
      nb.activeBeam = null;

      // (c) BORROW_SUB 途中チャージ描画（showFrame=false / true 両方で進捗表示・答え数値ネタバレなし）
      const nbCtx = nbCanvas.getContext("2d");
      const drawnTexts = [];
      const origFillText = nbCtx.fillText;
      nbCtx.fillText = (text, x, y, maxW) => {
        drawnTexts.push(String(text));
        return origFillText.call(nbCtx, text, x, y, maxW);
      };
      nb._renderBorrowSubContent(nbCtx, 280, 120, 1.0);
      assert.ok(drawnTexts.some((t) => t.includes("3 + ?")), "showFrame=false partial charge must update equation");
      assert.ok(drawnTexts.some((t) => t.includes("✦ 3 / ?")), "showFrame=false must show charge gauge label");
      assert.equal(drawnTexts.some((t) => t.includes("= 8") || t.includes("=8")), false, "must not spoil answer");

      drawnTexts.length = 0;
      nb.wave.charged = 5; // fromTen 完了段階
      nb._renderBorrowSubContent(nbCtx, 280, 120, 1.0);
      assert.ok(drawnTexts.some((t) => t.includes("★5 + ?")));
      assert.ok(drawnTexts.some((t) => t.includes("★あと 1のくらい")));

      drawnTexts.length = 0;
      nb.params.showTenFrame = true;
      nb._renderBorrowSubContent(nbCtx, 280, 120, 1.0);
      assert.ok(drawnTexts.some((t) => t.includes("★5 + ?")));
      nb.destroy();

      // 3. TraceRhythm: バナーことば再聴タップ（音ON再発話＋音OFF onSoundNudge）
      const trCanvas = createCanvas(375, 667);
      const trSynth = new SoundSynth(false);
      let trNudged = 0;
      const tr = new HiraganaBeatGame(trCanvas, {
        storage,
        synth: trSynth,
        onSoundNudge: () => { trNudged += 1; }
      });
      tr.start();
      const speaksAfterStart = env.speechSpeaks;
      const wordRect = tr.getWordListenRect();
      trCanvas.dispatch("pointerdown", wordRect.hitX + wordRect.hitW * 0.5, wordRect.hitY + wordRect.hitH * 0.5, 91);
      assert.equal(env.speechSpeaks, speaksAfterStart + 1, "tapping banner word area must replay glyph reading");
      assert.ok(tr.wordListenPulseTimer > 0);
      assert.equal(tr.isDrawing, false);

      trSynth.setMuted(true);
      trCanvas.dispatch("pointerdown", wordRect.hitX + wordRect.hitW * 0.5, wordRect.hitY + wordRect.hitH * 0.5, 92);
      assert.equal(trNudged, 1, "tapping banner word area while muted must trigger onSoundNudge");
      tr.destroy();
    } finally {
      performance.now = origNow;
      env.restore();
    }
  });
});
