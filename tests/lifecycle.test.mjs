import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GameLoop } from "../js/core/gameLoop.js";
import { SoundSynth } from "../js/audio/synth.js";
import { StorageManager } from "../js/core/storage.js";
import { StarStepGame } from "../js/games/starStep.js";
import { SpinGateGame } from "../js/games/spinGate.js";
import { OrbitCatchGame } from "../js/games/orbitCatch.js";
import { HiraganaBeatGame, KanjiSlashGame } from "../js/games/traceRhythm.js";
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
    arc: noop, ellipse: noop, roundRect: noop, fillRect: noop, strokeRect: noop,
    fill: noop, stroke: noop, fillText: noop, setLineDash: noop,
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
      const mid = game.resampledCurrent[Math.floor(game.resampledCurrent.length / 2)];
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
        ["result-message", createMockElement("p")],
        ["hatch-box", createMockElement("div")],
        ["hatch-badge", createMockElement("div")],
        ["hatch-creature-wrap", createMockElement("div")],
        ["hatch-creature-name", createMockElement("div")],
        ["hatch-creature-desc", createMockElement("div")],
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
});
