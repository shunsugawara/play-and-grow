import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SoundSynth } from "../js/audio/synth.js";
import { StorageManager } from "../js/core/storage.js";
import { SpinGateGame } from "../js/games/spinGate.js";
import { ReadHopGame } from "../js/games/readHop.js";
import { OrbitCatchGame } from "../js/games/orbitCatch.js";
import { HAZARD_TYPE } from "../js/games/orbitCatchLogic.js";
import { NumBeamGame } from "../js/games/numBeam.js";
import { NUMBEAM_MODES } from "../js/games/numBeamLogic.js";
import { StarStepGame } from "../js/games/starStep.js";
import { HiraganaBeatGame, KanjiSlashGame } from "../js/games/traceRhythm.js";
import { HomeView } from "../js/ui/homeView.js";
import { App } from "../js/main.js";

function createMockElement(tag = "div") {
  const listeners = new Map();
  const classes = new Set();
  const children = [];
  let _innerHTML = "";
  const el = {
    tagName: tag.toUpperCase(),
    className: "",
    get innerHTML() { return _innerHTML; },
    set innerHTML(v) {
      _innerHTML = String(v);
      if (_innerHTML === "") children.length = 0;
    },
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
      for (const fn of listeners.get(type) || []) {
        fn({ currentTarget: el, stopPropagation: () => {}, preventDefault: () => {}, ...ev });
      }
    },
    querySelector: (sel) => el._queryMap?.get(sel) || null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 375, bottom: 250, width: 375, height: 40 })
  };
  return el;
}

function installBrowserEnv(width = 375, height = 667) {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;
  const prevResizeObserver = globalThis.ResizeObserver;

  globalThis.window = {
    innerWidth: width,
    innerHeight: height,
    devicePixelRatio: 1,
    addEventListener: () => {},
    removeEventListener: () => {},
    visualViewport: { addEventListener: () => {}, removeEventListener: () => {} }
  };
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};

  const mockSoundBtn = createMockElement("button");
  globalThis.document = {
    documentElement: { dataset: {} },
    querySelector: () => null,
    getElementById: (id) => (id === "btn-game-sound" ? mockSoundBtn : null),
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

  return {
    restore() {
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
      globalThis.ResizeObserver = prevResizeObserver;
    }
  };
}

function createSpyCanvas(width = 375, height = 667) {
  const listeners = new Map();
  const texts = [];
  const dashes = [];
  const noop = () => {};
  const ctx = {
    texts,
    dashes,
    resetSpies() {
      texts.length = 0;
      dashes.length = 0;
    },
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    setTransform: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    ellipse: noop,
    roundRect: noop,
    fillRect: noop,
    strokeRect: noop,
    fill: noop,
    stroke: noop,
    strokeText: noop,
    fillText: (text, x, y) => texts.push({ text: String(text), x, y }),
    setLineDash: (pattern) => dashes.push([...pattern]),
    measureText: () => ({ width: 40 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop })
  };
  const parent = createMockElement("div");
  parent.getBoundingClientRect = () => ({ left: 0, top: 0, width, height });
  return {
    width,
    height,
    clientWidth: width,
    style: {},
    parentElement: parent,
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
    getContext: () => ctx,
    setPointerCapture: noop,
    hasPointerCapture: () => false,
    releasePointerCapture: noop,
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

describe("First-30s Onboarding & Guidance Polish", () => {
  it("SpinGate places 👆 on control buttons (never on board piece), transitions Gate2 lane->rotate, and slows Gate2 + first curtain", () => {
    const env = installBrowserEnv(375, 667);
    try {
      const storage = createStorage();
      storage.setActiveProfile("fox"); // skill 4.5, 3 lanes, curtainOpacity 0.55
      const synth = new SoundSynth(true);
      const canvas = createSpyCanvas(375, 667);
      const ctx = canvas.getContext("2d");
      const game = new SpinGateGame(canvas, { storage, synth });
      game.start();

      const buttons = game._getControlButtons(375);
      const rotateBtn = buttons.find((b) => b.id === "rotate");
      const leftBtn = buttons.find((b) => b.id === "left");
      const rightBtn = buttons.find((b) => b.id === "right");

      // Gate 1: 👆はボード上ではなく rotate ボタン上に描画され、誤移動罠を起こさない
      ctx.resetSpies();
      game._render(ctx, 375, 667, 1000);
      const g1Hands = ctx.texts.filter((t) => t.text === "👆");
      assert.equal(g1Hands.length, 1);
      assert.ok(g1Hands[0].x >= rotateBtn.left && g1Hands[0].x <= rotateBtn.right);
      assert.ok(g1Hands[0].y >= rotateBtn.top && g1Hands[0].y <= rotateBtn.bottom);

      // Gate 2 (isOnboardingLane): レーン不一致時は◀/▶ボタンに👆、レーン移動後かつ角度未一致時は↻ボタンに👆を引き継ぐ
      game._spawnNextGate(false);
      assert.equal(game.isOnboardingLane, true);
      const dir = game.gate.lane > game.piece.lane ? 1 : -1;
      const expectedDirBtn = dir < 0 ? leftBtn : rightBtn;

      ctx.resetSpies();
      game._render(ctx, 375, 667, 1100);
      const g2LaneHands = ctx.texts.filter((t) => t.text === "👆");
      assert.equal(g2LaneHands.length, 1);
      assert.ok(g2LaneHands[0].x >= expectedDirBtn.left && g2LaneHands[0].x <= expectedDirBtn.right);
      assert.ok(g2LaneHands[0].y >= expectedDirBtn.top && g2LaneHands[0].y <= expectedDirBtn.bottom);

      // Gate 2 速度は 0.78 倍スロー
      const yBeforeG2 = game.gate.y;
      game._update(0.1);
      const expectedDyG2 = game.params.fallSpeed * 0.78 * (667 / 640) * 0.1;
      assert.ok(Math.abs((game.gate.y - yBeforeG2) - expectedDyG2) < 1e-6);

      // レーン移動後、角度未一致なら rotate ボタンへ👆を引き継ぐ
      game.piece.lane = game.gate.lane;
      game.piece.rotation = (game.gate.rotation + 1) % 4;
      ctx.resetSpies();
      game._render(ctx, 375, 667, 1200);
      const g2RotHands = ctx.texts.filter((t) => t.text === "👆");
      assert.equal(g2RotHands.length, 1);
      assert.ok(g2RotHands[0].x >= rotateBtn.left && g2RotHands[0].x <= rotateBtn.right);

      // Gate 3 (初回カーテン出現ゲート): 0.80倍スロー＆カーテン突入直前フラッシュ予告
      game._spawnNextGate(false);
      assert.equal(game.isFirstCurtainGate, true);
      const yBeforeG3 = game.gate.y;
      game._update(0.1);
      const expectedDyG3 = game.params.fallSpeed * 0.80 * (667 / 640) * 0.1;
      assert.ok(Math.abs((game.gate.y - yBeforeG3) - expectedDyG3) < 1e-6);

      const cBounds = game._getCurtainBounds(667);
      game.gate.y = cBounds.top - 50;
      game._update(0.016);
      assert.equal(game.curtainWarningTriggered, true);
      assert.ok(game.curtainFlashTimer > 0);
      game._render(ctx, 375, 667, 1300);

      game.destroy();
    } finally {
      env.restore();
    }
  });

  it("ReadHop shows tap rings + 1.5s hand in quiz phase and re-lights reading hand hint after 2.5s idle", () => {
    const env = installBrowserEnv(375, 667);
    try {
      const storage = createStorage();
      const synth = new SoundSynth(true);
      const canvas = createSpyCanvas(375, 667);
      const ctx = canvas.getContext("2d");
      const game = new ReadHopGame(canvas, { storage, synth });
      game.start();

      // 音読フェーズ2文節目: 最初は指ヒントなし → 2.5秒無操作で .readhop-hand-hint 再点灯
      game.chunkIndex = 1;
      game._renderOverlayDOM();
      assert.equal(game.showReadingIdleHint, false);
      assert.equal(game.nextBtnEl.classList.contains("is-idle-nudge"), false);

      game._update(2.55, 2550);
      assert.equal(game.showReadingIdleHint, true);
      assert.equal(game.nextBtnEl.classList.contains("is-idle-nudge"), true);
      assert.ok(game._idleHandHintEl && game._idleHandHintEl.className === "readhop-hand-hint");

      // クイズフェーズ突入: storyIndex===0 / plays===0 でタップ誘導リングが即点灯し、1.5秒アイドルで👆アニメ出現
      game._enterQuizPhase();
      ctx.resetSpies();
      game._render(ctx, 375, 667, 3000);
      assert.ok(ctx.dashes.some((d) => d[0] === 6 && d[1] === 4), "quiz tap ring must render immediately on first story/play");
      assert.equal(ctx.texts.filter((t) => t.text === "👆").length, 0);

      game._update(1.55, 4550);
      ctx.resetSpies();
      game._render(ctx, 375, 667, 4550);
      assert.equal(ctx.texts.filter((t) => t.text === "👆").length, 1);

      game.destroy();
    } finally {
      env.restore();
    }
  });

  it("OrbitCatch fades slide guide into ✓ ring on arrival and renders first-hazard avoid arrow when paddle is near trajectory", () => {
    const env = installBrowserEnv(375, 667);
    try {
      const storage = createStorage();
      const synth = new SoundSynth(true);
      const canvas = createSpyCanvas(375, 667);
      const ctx = canvas.getContext("2d");
      const game = new OrbitCatchGame(canvas, { storage, synth });
      game.start();

      // Stage 1: 未到達時は👆、到達後は👆を消して✓リング表示
      game.catcherX = 100;
      ctx.resetSpies();
      game._renderSlideGuide(ctx, 260, game.catcherY, 1.0);
      assert.equal(ctx.texts.filter((t) => t.text === "👆").length, 1);

      game.catcherX = 260;
      ctx.resetSpies();
      game._renderSlideGuide(ctx, 260, game.catcherY, 1.0);
      assert.equal(ctx.texts.filter((t) => t.text === "👆").length, 0);
      assert.equal(ctx.texts.filter((t) => t.text === "✓").length, 1);

      // plays===0 で初ハザード出現時、パドルが着地X近傍なら回避矢印、安全位置へ退避すれば非表示
      const hazardBall = {
        type: HAZARD_TYPE,
        x: 185,
        y: 200,
        radius: 22,
        isFirstHazardIntro: true,
        traj: { landingX: 185 }
      };
      game.catcherX = 185;
      ctx.resetSpies();
      game._renderFirstHazardAvoidHint(ctx, 375, hazardBall, 1.0);
      assert.ok(ctx.texts.some((t) => t.text === "⬅" || t.text === "➡"));

      game.catcherX = 330;
      ctx.resetSpies();
      game._renderFirstHazardAvoidHint(ctx, 375, hazardBall, 1.0);
      assert.equal(ctx.texts.some((t) => t.text === "⬅" || t.text === "➡"), false);

      game.destroy();
    } finally {
      env.restore();
    }
  });

  it("NumBeam slows Wave 1-2 for plays===0 and triggers immediate pause + hand guide on first merge and 7yo CARRY_ADD Wave 2", () => {
    const env = installBrowserEnv(375, 667);
    try {
      const synth = new SoundSynth(true);

      // 1. 7歳児初回 (skill: 4.5, plays: 0): Wave 2 (CARRY_ADD) 1手目で即座に👆＆降下停止、step10後は0.65倍スロー
      const s7 = createStorage();
      s7.setActiveProfile("fox");
      const c7 = createSpyCanvas(375, 667);
      const g7 = new NumBeamGame(c7, { storage: s7, synth });
      g7.start();
      assert.equal(g7.isFirstEverStep, true);

      g7.waveIndex = 1;
      g7._startWave();
      assert.equal(g7.wave.mode, NUMBEAM_MODES.CARRY_ADD);
      assert.equal(g7.isCarryIntroStep, true);
      assert.equal(g7.assistState.showHandGuide, true);

      const yPaused = g7.block.y;
      g7._update(0.2);
      assert.equal(g7.block.y, yPaused, "CARRY_ADD 1st step intro must pause descent");

      // step10達成で isCarryIntroStep 解除 → Wave 2 残りは 0.65倍スローで降下
      const toTenOrb = g7.handOrbs.find((o) => o.value === g7.wave.cherrySplit.toTen);
      g7._fireBeamFromOrb(toTenOrb);
      g7._update(0.3); // beam lands -> step10
      g7.step10Timer = 0;
      const yAfterStep10 = g7.block.y;
      g7._update(0.2);
      const expectedSlowDy = g7.params.fallSpeed * 0.65 * Math.max(0.35, Math.min(1.0, 667 / 640)) * 0.2;
      assert.ok(Math.abs((g7.block.y - yAfterStep10) - expectedSlowDy) < 1e-6);
      g7.destroy();

      // 2. 合体必須ウェーブ (hintPlan.type === "merge") 初登場時: 0秒で合体アーチ👆表示＋合体完了で解除
      const s5 = createStorage();
      const c5 = createSpyCanvas(375, 667);
      const g5 = new NumBeamGame(c5, { storage: s5, synth });
      g5.start();
      g5.waveIndex = 2;
      g5.isFirstSession = true;
      g5.isFirstEverStep = false;
      g5.hasCompletedMergeIntro = false;
      g5.wave = {
        tier: 1,
        mode: NUMBEAM_MODES.SUBITIZE,
        base: 0,
        charged: 0,
        target: 4,
        answerValue: 4,
        allowMerge: true,
        hintOrbValues: [1, 3],
        handOrbs: []
      };
      g5.handOrbs = [1, 3, 2].map((v, i) => g5._createVisualOrb({ id: `m_${i}`, value: v, parts: [v] }, i));
      g5._computeLayout(375, 667);
      for (const orb of g5.handOrbs) { orb.x = orb.homeX; orb.y = orb.homeY; orb._positioned = true; }
      const plan = g5._resolveHintPlan();
      assert.equal(plan.type, "merge");
      g5.isMergeIntroStep = true;
      g5._update(0.1);
      assert.equal(g5.assistState.showHandGuide, true);

      const ctx5 = c5.getContext("2d");
      ctx5.resetSpies();
      g5._render(ctx5, 375, 667, 1000);
      assert.equal(ctx5.texts.filter((t) => t.text === "👆").length, 1);

      g5._attemptMerge(g5.handOrbs[0], g5.handOrbs[1]);
      assert.equal(g5.hasCompletedMergeIntro, true);
      assert.equal(g5.isMergeIntroStep, false);
      g5.destroy();
    } finally {
      env.restore();
    }
  });

  it("HomeView highlights featured CTA with 👆 only at totalPlays===0, StarStep slows Watch 1.2x on Round 0, and TraceRhythm uses hiragana label & restores finger demo on too_short", () => {
    const env = installBrowserEnv(375, 667);
    try {
      const storage = createStorage();
      const synth = new SoundSynth(true);

      // 1. HomeView: plays===0 時のみ is-first-cta & card-cta-hand が付与される
      const homeIds = new Map([
        ["profile-bar", createMockElement("div")],
        ["game-cards", createMockElement("div")],
        ["home-egg-icon", createMockElement("div")],
        ["home-egg-dots", createMockElement("div")],
        ["home-egg-remaining", createMockElement("span")],
        ["home-total-stars", createMockElement("span")],
        ["home-creature-count", createMockElement("span")],
        ["btn-hero-mascot", createMockElement("button")]
      ]);
      const prevGetById = globalThis.document.getElementById;
      globalThis.document.getElementById = (id) => homeIds.get(id) || prevGetById(id);
      try {
        const home = new HomeView({
          storage,
          synth,
          onSelectGame: () => {},
          onOpenCollection: () => {}
        });
        home.render();
        const gameCardsEl = homeIds.get("game-cards");
        const firstCardHtml = gameCardsEl.children[0].innerHTML;
        assert.ok(firstCardHtml.includes("is-first-cta"));
        assert.ok(firstCardHtml.includes("card-cta-hand"));

        storage.getActiveProfile().games.hiraganaBeat.plays = 1;
        home.render();
        const afterPlayHtml = gameCardsEl.children[0].innerHTML;
        assert.equal(afterPlayHtml.includes("is-first-cta"), false);
        assert.equal(afterPlayHtml.includes("card-cta-hand"), false);
        home.destroy();
      } finally {
        globalThis.document.getElementById = prevGetById;
      }

      // 2. StarStep: plays===0 Round 0 は beatIntervalMs * 1.2 でWatchスロー
      const starCanvas = createSpyCanvas(375, 667);
      const star = new StarStepGame(starCanvas, { storage, synth });
      storage.setActiveProfile("fox"); // skill 4.5, bpm 94
      star.start();
      assert.equal(star.isFirstEverRound, true);
      const dt = 0.5;
      star._update(dt);
      const expectedClock = dt / (Math.round(star.params.beatIntervalMs * 1.2) / 1000);
      assert.ok(Math.abs(star.beatClock - expectedClock) < 1e-6);
      star.destroy();

      // 3. TraceRhythm: hiraganaBeat のボタンは「👀 おてほん」、too_short で showFingerDemo 再点灯
      const hCanvas = createSpyCanvas(375, 667);
      const hCtx = hCanvas.getContext("2d");
      const hira = new HiraganaBeatGame(hCanvas, { storage, synth });
      hira.start();
      hCtx.resetSpies();
      hira._renderDemoButton(hCtx, 1.0);
      assert.ok(hCtx.texts.some((t) => t.text === "👀 おてほん"));

      // バナー内のことば再聴領域は >= 44px 高さを持ちデモボタンと重ならず、ひらがなボスは「👑 ぼす」
      const wordRect = hira.getWordListenRect();
      const demoRect = hira.getDemoButtonRect();
      assert.ok(wordRect.hitH >= 44 && wordRect.hitW >= 44);
      assert.ok(wordRect.hitY + wordRect.hitH <= demoRect.hitY);
      hira.charIndex = 3;
      hira.enemyDefeated = false;
      hCtx.resetSpies();
      hira._renderBattleArena(hCtx, 375, 0.1, 0.8, 1.0);
      assert.ok(hCtx.texts.some((t) => t.text === "👑 ぼす"));
      assert.equal(hCtx.texts.some((t) => t.text === "👑 BOSS"), false);

      hira.showFingerDemo = false;
      hira.fingerDemoTimer = 0;
      hira.userPoints = [{ x: hira.resampledCurrent[0].x, y: hira.resampledCurrent[0].y }];
      hira._resolveStroke();
      assert.equal(hira.showFingerDemo, true);
      assert.ok(hira.fingerDemoTimer >= 2.8);
      hira.destroy();

      const kCanvas = createSpyCanvas(375, 667);
      const kCtx = kCanvas.getContext("2d");
      const kanji = new KanjiSlashGame(kCanvas, { storage, synth });
      kanji.start();
      kCtx.resetSpies();
      kanji._renderDemoButton(kCtx, 1.0);
      assert.ok(kCtx.texts.some((t) => t.text === "👀 おてほん再生"));
      kanji.destroy();

      // 4. 孵化ステップ2のキッズ向けプロンプトがひらがな統一（「ひかってるよ！」）されていること
      const hatchPromptMock = createMockElement("p");
      const hatchBadgeMock = createMockElement("span");
      const hatchVisualMock = createMockElement("span");
      const hatchDotsMock = createMockElement("div");
      const fakeAppContext = {
        hatchStage: createMockElement("div"),
        hatchStepDotsEl: hatchDotsMock,
        hatchEggVisualEl: hatchVisualMock,
        hatchHandHintEl: createMockElement("span"),
        hatchPromptEl: hatchPromptMock,
        hatchCountBadgeEl: hatchBadgeMock,
        _renderHatchStepDots: App.prototype._renderHatchStepDots,
        _renderHatchEggSVG: App.prototype._renderHatchEggSVG
      };
      App.prototype._updateHatchStageUI.call(fakeAppContext, 2);
      assert.equal(hatchPromptMock.textContent, "あともう 1かい！ なかから ひかってるよ！");
      assert.equal(/[\u4E00-\u9FFF]/.test(hatchPromptMock.textContent), false);
    } finally {
      env.restore();
    }
  });
});
