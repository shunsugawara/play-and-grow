import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SoundSynth } from "../js/audio/synth.js";
import { StorageManager, EGG_GOAL } from "../js/core/storage.js";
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
      let stopped = false;
      const eventObj = {
        currentTarget: el,
        stopPropagation: () => { stopped = true; },
        preventDefault: () => {},
        ...ev
      };
      for (const fn of listeners.get(type) || []) fn(eventObj);
      return stopped;
    },
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === ".tap-reaction-burst" ? children.filter((c) => c.className.includes("tap-reaction-burst")) : []),
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 360, bottom: 250, width: 360, height: 40 })
  };
  return el;
}

function installAudioEnv() {
  const prevWindow = globalThis.window;
  const prevPerf = globalThis.performance;
  let fakeNowMs = 1000;
  let fakeCtxTime = 1.0;

  const createdNodes = {
    oscillators: [],
    sources: [],
    filters: [],
    compressors: [],
    gains: [],
    connections: []
  };

  class MockParam {
    constructor(v = 0) {
      this.value = v;
      this.events = [];
    }
    setValueAtTime(v, t) {
      this.value = v;
      this.events.push(["set", v, t]);
    }
    linearRampToValueAtTime(v, t) {
      this.value = v;
      this.events.push(["linear", v, t]);
    }
    exponentialRampToValueAtTime(v, t) {
      this.value = v;
      this.events.push(["exp", v, t]);
    }
    cancelScheduledValues(t) {
      this.events.push(["cancel", t]);
    }
  }

  class MockAudioContext {
    constructor() {
      this.state = "running";
      this.sampleRate = 44100;
      this.destination = { id: "dest" };
    }
    get currentTime() {
      return fakeCtxTime;
    }
    addEventListener() {}
    createGain() {
      const g = {
        gain: new MockParam(1),
        connect: (target) => createdNodes.connections.push([g, target]),
        disconnect: () => {}
      };
      createdNodes.gains.push(g);
      return g;
    }
    createBiquadFilter() {
      const f = {
        type: "lowpass",
        frequency: new MockParam(350),
        Q: new MockParam(1),
        connect: (target) => createdNodes.connections.push([f, target]),
        disconnect: () => {}
      };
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
        connect: (target) => createdNodes.connections.push([c, target]),
        disconnect: () => {}
      };
      createdNodes.compressors.push(c);
      return c;
    }
    createOscillator() {
      const o = {
        type: "sine",
        frequency: new MockParam(440),
        detune: new MockParam(0),
        connect: (target) => createdNodes.connections.push([o, target]),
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
        connect: (target) => createdNodes.connections.push([s, target]),
        disconnect: () => {},
        start: (t) => { s.startedAt = t; },
        stop: (t) => { s.stoppedAt = t; },
        onended: null
      };
      createdNodes.sources.push(s);
      return s;
    }
  }

  globalThis.window = { AudioContext: MockAudioContext };
  globalThis.performance = { now: () => fakeNowMs };

  return {
    createdNodes,
    advanceMs(ms) {
      fakeNowMs += ms;
      fakeCtxTime += ms / 1000;
    },
    restore() {
      globalThis.window = prevWindow;
      globalThis.performance = prevPerf;
    }
  };
}

describe("SoundSynth Musicality, Polyphony & Egg Interaction", () => {
  it("builds sfxGain -> voiceSumGain -> masterFilter -> single compressor -> masterGain bus with soft glue settings", () => {
    const env = installAudioEnv();
    try {
      const synth = new SoundSynth(false);
      synth.playTap();

      assert.equal(env.createdNodes.compressors.length, 1);
      const comp = env.createdNodes.compressors[0];
      assert.equal(comp.threshold.value, -14);
      assert.equal(comp.knee.value, 14);
      assert.equal(comp.ratio.value, 8);
      assert.equal(comp.release.value, 0.14);

      assert.ok(synth.voiceSumGain);
      assert.equal(synth.voiceSumGain.gain.value, 0.78);
      assert.equal(synth.masterGain.gain.value, 0.82);

      const hasSfxToSum = env.createdNodes.connections.some(([a, b]) => a === synth.sfxGain && b === synth.voiceSumGain);
      const hasSumToLpf = env.createdNodes.connections.some(([a, b]) => a === synth.voiceSumGain && b === synth.masterFilter);
      const hasLpfToComp = env.createdNodes.connections.some(([a, b]) => a === synth.masterFilter && b === synth.compressor);
      const hasCompToMaster = env.createdNodes.connections.some(([a, b]) => a === synth.compressor && b === synth.masterGain);
      assert.ok(hasSfxToSum && hasSumToLpf && hasLpfToComp && hasCompToMaster);
    } finally {
      env.restore();
    }
  });

  it("prescales overlapping voice volumes by 1.15 / sqrt(N) and protects high-priority voices during stealing", () => {
    const env = installAudioEnv();
    try {
      const synth = new SoundSynth(false);

      // 1音目は実効ゲインそのまま (min(1, 1.15 / sqrt(1)) = 1)
      synth._tone(523.25, { duration: 0.5, volume: 0.2, priority: 2 });
      const firstOsc = env.createdNodes.oscillators[0];
      const firstGain = env.createdNodes.connections.find(([a]) => a === firstOsc)[1];
      const firstPeak = firstGain.gain.events.find((e) => e[0] === "exp")[1];
      assert.ok(Math.abs(firstPeak - 0.2) < 1e-6);

      // 重なる3音を追加 → 4音目(N=4)のピークは 0.2 * (1.15 / 2) = 0.115
      synth._tone(659.25, { duration: 0.5, volume: 0.2, priority: 1 });
      synth._tone(783.99, { duration: 0.5, volume: 0.2, priority: 1 });
      synth._tone(1046.5, { duration: 0.5, volume: 0.2, priority: 1 });
      const fourthOsc = env.createdNodes.oscillators[3];
      const fourthGain = env.createdNodes.connections.find(([a]) => a === fourthOsc)[1];
      const fourthPeak = fourthGain.gain.events.find((e) => e[0] === "exp")[1];
      assert.ok(Math.abs(fourthPeak - 0.2 * (1.15 / 2)) < 1e-6);

      // 優先度2の長音ベースが、後続の優先度1ボイス群(計10ボイス)でぶつ切りにならないこと
      for (let i = 0; i < 6; i++) {
        synth._tone(300 + i * 25, { duration: 0.3, volume: 0.15, priority: 1 });
      }
      assert.equal(synth._activeVoices.length, 8);
      assert.ok(
        synth._activeVoices.some((v) => v.sourceNode === firstOsc && v.priority === 2),
        "priority 2 bass voice must survive stealing by priority 1 voices"
      );
      assert.ok(firstOsc.stoppedAt > 1.4, "priority 2 bass voice must not be truncated early");
    } finally {
      env.restore();
    }
  });

  it("modulates combo pitch by semitones up to +12 and expands chord arpeggios across game feedback methods", () => {
    const env = installAudioEnv();
    try {
      const synth = new SoundSynth(false);

      // playCatch: combo 1 (3音) -> combo 3 (4音) -> combo 5 (5音 Maj7) -> combo 13 (+12半音=1046.5Hz)
      synth.playCatch(1);
      assert.equal(env.createdNodes.oscillators.length, 3);
      assert.ok(Math.abs(env.createdNodes.oscillators[0].frequency.value - 523.25) < 0.05);

      env.advanceMs(100);
      const before3 = env.createdNodes.oscillators.length;
      synth.playCatch(3);
      assert.equal(env.createdNodes.oscillators.length - before3, 4);
      assert.ok(Math.abs(env.createdNodes.oscillators[before3].frequency.value - 523.25 * Math.pow(2, 2 / 12)) < 0.1);

      env.advanceMs(100);
      const before5 = env.createdNodes.oscillators.length;
      synth.playCatch(5);
      assert.equal(env.createdNodes.oscillators.length - before5, 5);

      env.advanceMs(100);
      const before20 = env.createdNodes.oscillators.length;
      synth.playCatch(20);
      assert.ok(Math.abs(env.createdNodes.oscillators[before20].frequency.value - 1046.5) < 0.1, "clamps at +12 semitones");

      // playGateClear: G4 (392Hz) + 半音転調 & combo >= 4 で4音
      env.advanceMs(100);
      const beforeGate1 = env.createdNodes.oscillators.length;
      synth.playGateClear(1);
      assert.equal(env.createdNodes.oscillators.length - beforeGate1, 3);
      assert.ok(Math.abs(env.createdNodes.oscillators[beforeGate1].frequency.value - 392.0) < 0.1);

      env.advanceMs(100);
      const beforeGate4 = env.createdNodes.oscillators.length;
      synth.playGateClear(4);
      assert.equal(env.createdNodes.oscillators.length - beforeGate4, 4);

      // playSlash: combo >= 3 でシマー重畳
      env.advanceMs(100);
      const beforeSlash = env.createdNodes.oscillators.length;
      synth.playSlash(3, false);
      assert.equal(env.createdNodes.oscillators.length - beforeSlash, 3);

      // playBeamFire: 通常発射 (2音) と 合体発射 (倍音追加で4音)
      env.advanceMs(100);
      const beforeBeam = env.createdNodes.oscillators.length;
      synth.playBeamFire(1, false);
      assert.equal(env.createdNodes.oscillators.length - beforeBeam, 2);

      env.advanceMs(100);
      const beforeBeamMerged = env.createdNodes.oscillators.length;
      synth.playBeamFire(3, true);
      assert.equal(env.createdNodes.oscillators.length - beforeBeamMerged, 4);

      // playHop: combo に応じた半音上昇 + isPerfect でミニアルペジオ [7, 12]
      env.advanceMs(100);
      const beforeHop1 = env.createdNodes.oscillators.length;
      synth.playHop(0, false, 1);
      assert.equal(env.createdNodes.oscillators.length - beforeHop1, 1);
      const hop1End = env.createdNodes.oscillators[beforeHop1].frequency.events.find((e) => e[0] === "exp")[1];
      assert.ok(Math.abs(hop1End - 523.25) < 0.1);

      env.advanceMs(100);
      const beforeHopPerf = env.createdNodes.oscillators.length;
      synth.playHop(0, true, 13);
      assert.equal(env.createdNodes.oscillators.length - beforeHopPerf, 3);
      const hop13End = env.createdNodes.oscillators[beforeHopPerf].frequency.events.find((e) => e[0] === "exp")[1];
      assert.ok(Math.abs(hop13End - 1046.5) < 0.1);

      // playCharClear & playRoundClear
      env.advanceMs(200);
      const beforeChar = env.createdNodes.oscillators.length;
      synth.playCharClear();
      assert.equal(env.createdNodes.oscillators.length - beforeChar, 4);

      env.advanceMs(200);
      const beforeRound = env.createdNodes.oscillators.length;
      synth.playRoundClear();
      assert.equal(env.createdNodes.oscillators.length - beforeRound, 6);
    } finally {
      env.restore();
    }
  });

  it("plays egg tap knock with progress pitch rise and inner chirp before hatch, and separates new vs reunion hatch fanfare", () => {
    const env = installAudioEnv();
    try {
      const synth = new SoundSynth(false);
      synth.unlock();

      // progress=1 (goal=5): ノイズ1 + 2打ノック = osc 2本
      const srcBefore1 = env.createdNodes.sources.length;
      const oscBefore1 = env.createdNodes.oscillators.length;
      synth.playEggTap(1, 5);
      assert.equal(env.createdNodes.sources.length - srcBefore1, 1);
      assert.equal(env.createdNodes.oscillators.length - oscBefore1, 2);
      const knockPitch1 = env.createdNodes.oscillators[oscBefore1].frequency.events[0][1];

      // progress=4 (goal=5, 孵化直前): ノイズ2 + ノック2 + ピヨ音1 = osc 3本、ピッチ上昇
      env.advanceMs(80);
      const srcBefore4 = env.createdNodes.sources.length;
      const oscBefore4 = env.createdNodes.oscillators.length;
      synth.playEggTap(4, 5);
      assert.equal(env.createdNodes.sources.length - srcBefore4, 2);
      assert.equal(env.createdNodes.oscillators.length - oscBefore4, 3);
      const knockPitch4 = env.createdNodes.oscillators[oscBefore4].frequency.events[0][1];
      assert.ok(knockPitch4 > knockPitch1, "egg tap pitch must rise with progress");

      // 再会孵化 (isNew: false) vs 新ルミ発見 (isNew: true -> playNewLumiFanfare)
      env.advanceMs(400);
      const oscReunionBefore = env.createdNodes.oscillators.length;
      synth.playHatch({ isNew: false });
      const reunionCount = env.createdNodes.oscillators.length - oscReunionBefore;
      assert.ok(reunionCount >= 5);
      assert.ok(synth._activeVoices.length <= 8);

      env.advanceMs(500);
      const oscNewBefore = env.createdNodes.oscillators.length;
      synth.playHatch({ isNew: true });
      const newCount = env.createdNodes.oscillators.length - oscNewBefore;
      assert.ok(newCount >= 14, "new lumi fanfare must render rich multi-stage layers");
      assert.ok(synth._activeVoices.length <= 8, "delayed fanfare notes must not overflow _activeVoices");

      // ミュートでアクティブ＋予約済みボイスをすべて停止
      synth.setMuted(true);
      assert.equal(synth._activeVoices.length, 0);
      assert.equal(synth._scheduledVoices.length, 0);
    } finally {
      env.restore();
    }
  });

  it("wires egg tap reaction and isNew hatch fanfare in App and HomeView", async () => {
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevNavigator = globalThis.navigator;

    try {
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
        ["result-egg-icon", createMockElement("button")],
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
        ["parent-chart", createMockElement("canvas")],
        ["parent-stats-list", createMockElement("div")]
      ]);

      const resultStarEls = [createMockElement("span"), createMockElement("span"), createMockElement("span")];
      globalThis.window = {
        addEventListener: () => {},
        removeEventListener: () => {}
      };
      globalThis.document = {
        getElementById: (id) => ids.get(id) || null,
        querySelectorAll: (sel) => (sel === "#result-stars-row .result-star" ? resultStarEls : []),
        addEventListener: () => {},
        createElement: (tag) => createMockElement(tag),
        visibilityState: "visible"
      };
      Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });

      const app = new App();
      const eggTapCalls = [];
      app.synth.playEggTap = (progress, goal) => {
        eggTapCalls.push([progress, goal]);
      };

      // リザルト画面たまごタップで playEggTap + is-knocked + tap-reaction-burst
      app._resultEggProgress = 4;
      const resultEgg = ids.get("result-egg-icon");
      resultEgg.dispatch("click");
      assert.deepEqual(eggTapCalls[0], [4, EGG_GOAL]);
      assert.equal(resultEgg.classList.contains("is-knocked"), true);
      assert.ok(resultEgg.children.some((c) => c.className.includes("tap-reaction-burst")));

      // ホーム画面たまごタップでも stopPropagation して playEggTap + is-knocked + tap-reaction-burst
      const homeEgg = ids.get("home-egg-icon");
      const stopped = homeEgg.dispatch("click");
      assert.equal(stopped, true);
      assert.equal(eggTapCalls.length, 2);
      assert.equal(homeEgg.classList.contains("is-knocked"), true);
      assert.ok(homeEgg.children.some((c) => c.className.includes("tap-reaction-burst")));

      // 未満タン時は3タップ孵化ステージを出さず、従来の進捗表示・ナビ有効を維持
      const hatchCalls = [];
      app.synth.playHatch = (opts) => hatchCalls.push(opts);
      const resultOverlay = ids.get("overlay-result");
      const resultPanel = ids.get("result-panel");
      const hatchStage = ids.get("hatch-stage");
      const hatchBox = ids.get("hatch-box");
      const hatchBtn = ids.get("btn-hatch-egg");
      const hatchOno = ids.get("hatch-onomatopoeia");
      const hatchCountBadge = ids.get("hatch-count-badge");
      const hatchBurstLayer = ids.get("hatch-burst-layer");
      const resultEggProgress = ids.get("result-egg-progress");
      const homeBtn = ids.get("btn-result-home");
      const collectionBtn = ids.get("btn-result-collection");
      const replayBtn = ids.get("btn-result-replay");

      const profile = app.storage.getActiveProfile();
      profile.eggProgress = 1;
      app._handleGameComplete("starStep", { starsEarned: 1, accuracyPct: 90 });
      assert.equal(hatchStage.hidden, true);
      assert.equal(hatchBox.hidden, true);
      assert.equal(resultEggProgress.hidden, false);
      assert.equal(homeBtn.disabled, false);
      assert.equal(hatchCalls.length, 0);

      // 満タン時: _handleGameComplete 直後は未孵化待機（playHatch 未発火・進捗非表示・下部ボタン誤操作ガード）
      profile.eggProgress = EGG_GOAL - 1;
      app._handleGameComplete("starStep", { starsEarned: 1, accuracyPct: 90 });
      assert.equal(resultOverlay.hidden, false);
      assert.equal(hatchStage.hidden, false);
      assert.equal(hatchStage.dataset.hatchStep, "0");
      assert.equal(hatchBox.hidden, true);
      assert.equal(resultEggProgress.hidden, true);
      assert.equal(resultPanel.classList.contains("is-hatch-pending"), true);
      assert.equal(homeBtn.disabled, true);
      assert.equal(collectionBtn.disabled, true);
      assert.equal(replayBtn.disabled, true);
      assert.equal(hatchCalls.length, 0);

      // 孵化待機中のホーム誤タップは無視される
      homeBtn.dispatch("click");
      assert.equal(resultOverlay.hidden, false);
      assert.ok(app._hatchState);

      // 1打目「コン！」: playEggTap(EGG_GOAL - 2, EGG_GOAL)
      const tapLenBefore1 = eggTapCalls.length;
      hatchBtn.dispatch("click");
      assert.equal(app._hatchState.step, 1);
      assert.equal(hatchStage.dataset.hatchStep, "1");
      assert.equal(hatchOno.textContent, "コン！");
      assert.equal(hatchCountBadge.textContent, "あと 2かい！");
      assert.equal(eggTapCalls.length, tapLenBefore1 + 1);
      assert.deepEqual(eggTapCalls[tapLenBefore1], [EGG_GOAL - 2, EGG_GOAL]);
      assert.equal(hatchCalls.length, 0);

      // 180ms未満の連打はデバウンスされ、ステップが進まない
      hatchBtn.dispatch("click");
      assert.equal(app._hatchState.step, 1);
      assert.equal(eggTapCalls.length, tapLenBefore1 + 1);

      // 2打目「ピキッ！」: 195ms待機後に playEggTap(EGG_GOAL - 1, EGG_GOAL)
      await new Promise((r) => setTimeout(r, 195));
      hatchBtn.dispatch("click");
      assert.equal(app._hatchState.step, 2);
      assert.equal(hatchStage.dataset.hatchStep, "2");
      assert.equal(hatchOno.textContent, "ピキッ！");
      assert.equal(hatchCountBadge.textContent, "あと 1かい！");
      assert.equal(eggTapCalls.length, tapLenBefore1 + 2);
      assert.deepEqual(eggTapCalls[tapLenBefore1 + 1], [EGG_GOAL - 1, EGG_GOAL]);
      assert.equal(hatchCalls.length, 0);

      // 3打目「パカッ！」: 195ms待機後に殻割れ・14粒バースト・playHatch({ isNew: true })
      await new Promise((r) => setTimeout(r, 195));
      hatchBtn.dispatch("click");
      assert.equal(app._hatchState.step, 3);
      assert.equal(app._hatchState.completed, true);
      assert.equal(hatchStage.dataset.hatchStep, "3");
      assert.equal(hatchOno.textContent, "パカッ！");
      assert.equal(hatchBurstLayer.children.length, 14);
      assert.equal(hatchCalls.length, 1);
      assert.deepEqual(hatchCalls[0], { isNew: true });

      // 約420ms後に #hatch-box ポップ表示 + 次たまご進捗表示 + 下部ボタン解放
      await new Promise((r) => setTimeout(r, 460));
      assert.equal(hatchStage.hidden, true);
      assert.equal(hatchBox.hidden, false);
      assert.equal(hatchBox.classList.contains("is-new"), true);
      assert.equal(resultEggProgress.hidden, false);
      assert.equal(resultPanel.classList.contains("is-hatch-pending"), false);
      assert.equal(resultPanel.classList.contains("is-hatch-revealed"), true);
      assert.equal(collectionBtn.classList.contains("is-hatched"), true);
      assert.equal(homeBtn.disabled, false);
      assert.equal(collectionBtn.disabled, false);
      assert.equal(replayBtn.disabled, false);
      assert.equal(hatchBurstLayer.children.length, 0);

      // 全ルミ所持状態で再孵化 → 3タップで isNew: false & ハート演出
      profile.eggProgress = EGG_GOAL - 1;
      const origRecord = app.storage.recordSessionComplete.bind(app.storage);
      app.storage.recordSessionComplete = (g, s, a, idsList) => {
        const res = origRecord(g, s, a, idsList);
        return { ...res, hatchedCreatureId: "lumi_comet", isNewCreature: false };
      };
      app._handleGameComplete("starStep", { starsEarned: 1, accuracyPct: 90 });
      assert.equal(hatchCalls.length, 1);
      hatchBtn.dispatch("click");
      await new Promise((r) => setTimeout(r, 195));
      hatchBtn.dispatch("click");
      await new Promise((r) => setTimeout(r, 195));
      hatchBtn.dispatch("click");
      assert.deepEqual(hatchCalls[1], { isNew: false });
      await new Promise((r) => setTimeout(r, 460));
      assert.equal(hatchBox.hidden, false);
      assert.equal(hatchBox.classList.contains("is-reunion"), true);
      assert.equal(ids.get("hatch-creature-desc").textContent, "なかよし パワーアップ！");

      // リセット後の状態＆パーティクルクリーンアップ検証
      app._spawnHatchParticles(6, "burst");
      assert.equal(hatchBurstLayer.children.length, 6);
      app._clearResultTimers();
      assert.equal(app._hatchState, null);
      assert.equal(hatchBurstLayer.children.length, 0);
      assert.equal(resultPanel.classList.contains("is-hatch-pending"), false);
      assert.equal(resultPanel.classList.contains("is-hatch-revealed"), false);
      assert.equal(homeBtn.disabled, false);
    } finally {
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      Object.defineProperty(globalThis, "navigator", { value: prevNavigator, configurable: true });
    }
  });

  it("plays gentle lullaby chime and sleep tap only when unmuted", () => {
    const audioEnv = installAudioEnv();
    try {
      const synth = new SoundSynth(true);
      synth.playRestChime();
      synth.playRestSleepTap(false);
      assert.equal(audioEnv.createdNodes.oscillators.length, 0);

      synth.setMuted(false);
      synth.unlock();
      synth.playRestChime();
      assert.ok(audioEnv.createdNodes.oscillators.length >= 5);

      const beforeTap = audioEnv.createdNodes.oscillators.length;
      synth.playRestSleepTap(true);
      assert.ok(audioEnv.createdNodes.oscillators.length > beforeTap);
    } finally {
      audioEnv.restore();
    }
  });

  it("recovers unlock() after a hanging ctx.resume() via timeout or userGesture retry, and disconnects voices when muted while suspended", async () => {
    const audioEnv = installAudioEnv();
    try {
      let resumeCalls = 0;
      let shouldHang = true;
      let disconnectedCount = 0;
      const BaseCtx = globalThis.window.AudioContext;
      class HangingResumeContext extends BaseCtx {
        constructor() {
          super();
          this.state = "suspended";
        }
        createOscillator() {
          const osc = super.createOscillator();
          osc.disconnect = () => { disconnectedCount += 1; };
          return osc;
        }
        createGain() {
          const g = super.createGain();
          g.disconnect = () => { disconnectedCount += 1; };
          return g;
        }
        resume() {
          resumeCalls += 1;
          if (shouldHang) {
            return new Promise(() => {});
          }
          this.state = "running";
          return Promise.resolve();
        }
      }
      globalThis.window.AudioContext = HangingResumeContext;

      const synth = new SoundSynth(false);
      // 1. visibilitychange 等の非ユーザージェスチャで resume() が宙ぶらりんになる
      synth.unlock();
      assert.equal(resumeCalls, 1);
      assert.ok(synth._resumingPromise);

      // 2. 後続のユーザータップ (userGesture: true) でブロックを解除して即再試行・復帰
      shouldHang = false;
      synth.unlock({ userGesture: true });
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(resumeCalls, 2);
      assert.equal(synth.ctx.state, "running");
      assert.equal(synth._iosUnlocked, true);
      assert.equal(synth._resumingPromise, null);

      // 3. 引数なし unlock() でも 400ms 経過後の安全弁で再試行できる
      synth.ctx.state = "suspended";
      synth._iosUnlocked = false;
      shouldHang = true;
      synth.unlock();
      assert.equal(resumeCalls, 3);
      audioEnv.advanceMs(450);
      shouldHang = false;
      synth.playTap();
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(resumeCalls, 4);
      assert.equal(synth.ctx.state, "running");
      assert.ok(audioEnv.createdNodes.oscillators.length >= 1, "pending tap cue must flush on recovery");

      // 4. ctx.state !== "running" 中に setMuted(true) を呼ぶとキュー解放 & ボイス即 disconnect
      synth.ctx.state = "suspended";
      synth._scheduledVoices.push({
        startTime: 2.0,
        endTime: 2.5,
        sourceNode: { stop: () => {}, disconnect: () => { disconnectedCount += 1; }, onended: () => {} },
        gainNode: { gain: { cancelScheduledValues: () => {}, setValueAtTime: () => {}, linearRampToValueAtTime: () => {} }, disconnect: () => { disconnectedCount += 1; } },
        extraNodes: [{ disconnect: () => { disconnectedCount += 1; } }],
        priority: 1
      });
      synth._pendingUnlockCues.push({ fn: () => {}, queuedAt: 1000 });
      const discBefore = disconnectedCount;
      synth.setMuted(true);
      assert.equal(synth._pendingUnlockCues.length, 0);
      assert.equal(synth._scheduledVoices.length, 0);
      assert.ok(disconnectedCount >= discBefore + 3);
    } finally {
      audioEnv.restore();
    }
  });

  it("hardens speechSynthesis with ja-JP voice selection, paused resume, _activeUtterance GC guard, and primeSpeech()", () => {
    const prevWindow = globalThis.window;
    const prevUtterance = globalThis.SpeechSynthesisUtterance;
    try {
      const voiceListeners = new Map();
      let voices = [{ lang: "en-US", name: "Alex", localService: true }];
      let resumeCalls = 0;
      let cancelCalls = 0;
      const spoken = [];

      const mockSynth = {
        paused: true,
        speaking: false,
        pending: false,
        getVoices: () => voices,
        addEventListener: (t, fn) => {
          if (!voiceListeners.has(t)) voiceListeners.set(t, []);
          voiceListeners.get(t).push(fn);
        },
        resume: () => {
          resumeCalls += 1;
          mockSynth.paused = false;
        },
        cancel: () => {
          cancelCalls += 1;
        },
        speak: (utter) => {
          spoken.push(utter);
        }
      };

      globalThis.SpeechSynthesisUtterance = function (text) {
        this.text = text;
      };
      globalThis.window = { speechSynthesis: mockSynth };

      const synth = new SoundSynth(false);
      // 1. primeSpeech() で volume=0 プライミング & paused 解除 & voiceschanged バインド
      assert.equal(synth.primeSpeech(), true);
      assert.equal(resumeCalls, 1);
      assert.equal(spoken.length, 1);
      assert.equal(spoken[0].volume, 0);
      assert.equal(synth._activeUtterance, spoken[0]);
      spoken[0].onend();
      assert.equal(synth._activeUtterance, null);

      // 2. voiceschanged で ja-JP ボイスがキャッシュされ utter.voice に設定される
      const jaVoice = { lang: "ja_JP", name: "Kyoko", localService: true };
      voices = [{ lang: "en-US", name: "Alex", localService: true }, jaVoice];
      for (const fn of voiceListeners.get("voiceschanged") || []) fn();

      mockSynth.paused = true;
      let ended = 0;
      synth.speakJapanese("あいうえお", { onEnd: () => { ended += 1; } });
      assert.equal(resumeCalls, 2);
      assert.equal(cancelCalls, 1);
      assert.equal(spoken.length, 2);
      assert.equal(spoken[1].voice, jaVoice);
      assert.equal(synth._activeUtterance, spoken[1]);

      // 3. onend で _activeUtterance が null に解放される
      spoken[1].onend();
      assert.equal(ended, 1);
      assert.equal(synth._activeUtterance, null);

      // 4. stopSpeech() でも _activeUtterance が null に解放される
      synth.speakJapanese("かきくけこ");
      assert.ok(synth._activeUtterance);
      synth.stopSpeech();
      assert.equal(synth._activeUtterance, null);
    } finally {
      globalThis.window = prevWindow;
      globalThis.SpeechSynthesisUtterance = prevUtterance;
    }
  });
});
