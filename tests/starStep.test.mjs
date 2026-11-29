import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { STARSTEP_TIMING, transformSequence } from "../js/games/starStepLogic.js";
import { StorageManager } from "../js/core/storage.js";
import { StarStepGame } from "../js/games/starStep.js";
import { registerStarStepTests } from "./starStep.suite.mjs";

registerStarStepTests({ describe, it, assert });

function createMockCanvas() {
  const listeners = new Map();
  const noop = () => {};
  const ctx = {
    setTransform: noop,
    clearRect: noop,
    fillRect: noop,
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    ellipse: noop,
    roundRect: noop,
    fill: noop,
    stroke: noop,
    fillText: noop,
    setLineDash: noop,
    createLinearGradient: () => ({ addColorStop: noop })
  };
  return {
    width: 390,
    height: 700,
    style: {},
    clientWidth: 390,
    parentElement: {
      getBoundingClientRect: () => ({ width: 390, height: 700 })
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 700 }),
    getContext: () => ctx,
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
    dispatchPointerDown: (x, y) => {
      const fn = listeners.get("pointerdown");
      if (fn) fn({ preventDefault: noop, clientX: x, clientY: y });
    }
  };
}

function createMockSynth() {
  return {
    calls: [],
    unlock() {},
    playTap() { this.calls.push("tap"); },
    playBeatTick(accent) { this.calls.push(`beat:${accent}`); },
    playStepCue(idx) { this.calls.push(`cue:${idx}`); },
    playHop(idx, perfect) { this.calls.push(`hop:${idx}:${perfect}`); },
    playRotate() { this.calls.push("rotate"); },
    playGentleMiss() { this.calls.push("miss"); },
    playTwistWhoosh() { this.calls.push("twist"); },
    playRoundClear() { this.calls.push("roundClear"); },
    playFanfare() { this.calls.push("fanfare"); }
  };
}

describe("StarStepGame Transitions & Assist Integration", () => {
  it("runs Watch -> GO! -> Play transitions, handles early taps gently, and retains 90 deg Twist landmark", () => {
    const prevWindow = globalThis.window;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCaf = globalThis.cancelAnimationFrame;

    globalThis.window = {
      devicePixelRatio: 1,
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};

    try {
      const storeMap = new Map();
      const storage = new StorageManager({
        getItem: (k) => storeMap.get(k) ?? null,
        setItem: (k, v) => storeMap.set(k, v)
      });
      // 既プレイ状態（plays = 1）ではラウンド0のPlay開始0秒に指ネタバレが出ない
      storage.getActiveProfile().games.starStep.plays = 1;

      const canvas = createMockCanvas();
      const synth = createMockSynth();
      const game = new StarStepGame(canvas, { storage, synth });
      game._startRound();

      assert.equal(game.phase, "watch");
      assert.equal(game.assistState.showHandGuide, false);

      // Watch中の早期タップはミス扱いにならず優しいフィードバックのみ返す
      canvas.dispatchPointerDown(195, 350);
      assert.equal(game.sessionAttempts, 0);
      assert.ok(game.earlyTapTimer > 0);

      // beatSec 単位で Watch を最後まで進める -> GO! フェーズへ遷移
      const beatSec = game.params.beatIntervalMs / 1000;
      const totalWatchSec = (game.sequence.length + 1) * beatSec + 0.02;
      for (let t = 0; t < totalWatchSec; t += 0.05) {
        game._update(0.05);
      }
      assert.equal(game.phase, "go");

      // 0.45s の GO! 遷移後に Play へ
      for (let t = 0; t < STARSTEP_TIMING.goTransitionSec + 0.02; t += 0.05) {
        game._update(0.05);
      }
      assert.equal(game.phase, "play");
      assert.equal(game.assistState.showHandGuide, false);

      // 2.8秒無操作で脈動ヒント、4.5秒無操作で指ガイド救済が発動
      for (let t = 0; t < 2.85; t += 0.05) {
        game._update(0.05);
      }
      assert.equal(game.assistState.showPulseHint, true);
      assert.equal(game.assistState.showHandGuide, false);

      for (let t = 0; t < 1.75; t += 0.05) {
        game._update(0.05);
      }
      assert.equal(game.assistState.showHandGuide, true);

      // Twist 発生ラウンドで回転完了後も boardAngle = Math.PI / 2 が保持されること
      game.round = 1;
      game.willTwist = true;
      game.phase = "twist";
      game.phaseTimer = 0;
      for (let t = 0; t < STARSTEP_TIMING.twistTotalSec + 0.02; t += 0.05) {
        game._update(0.05);
      }
      assert.equal(game.phase, "go");
      assert.equal(game.boardAngle, Math.PI / 2);

      game.destroy();
    } finally {
      globalThis.window = prevWindow;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
    }
  });

  it("runs Watch -> twistPreview -> twist -> go transitions, guards early taps in twistPreview, and triggers clearRound constellation FX", () => {
    const prevWindow = globalThis.window;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCaf = globalThis.cancelAnimationFrame;

    globalThis.window = {
      devicePixelRatio: 1,
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};

    try {
      const storeMap = new Map();
      const storage = new StorageManager({
        getItem: (k) => storeMap.get(k) ?? null,
        setItem: (k, v) => storeMap.set(k, v)
      });
      storage.getActiveProfile().games.starStep.plays = 1;

      const canvas = createMockCanvas();
      const ctx = canvas.getContext("2d");
      const synth = createMockSynth();
      const game = new StarStepGame(canvas, { storage, synth });
      game._startRound();

      // Twist あり設定で Watch を完走 -> twistPreview へ遷移（playTwistWhoosh はまだ鳴らない）
      game.round = 1;
      game.willTwist = true;
      game.playSequence = transformSequence(game.sequence, game.params.gridSize, 1);

      const beatSec = game.params.beatIntervalMs / 1000;
      const totalWatchSec = (game.sequence.length + 1) * beatSec + 0.02;
      for (let t = 0; t < totalWatchSec; t += 0.05) {
        game._update(0.05);
      }
      assert.equal(game.phase, "twistPreview");
      assert.ok(synth.calls.includes("rotate"));
      assert.equal(synth.calls.includes("twist"), false);

      // twistPreview 中の早期タップは無罰則・優しいフィードバックのみ
      canvas.dispatchPointerDown(195, 350);
      assert.equal(game.sessionAttempts, 0);
      assert.ok(game.earlyTapTimer > 0);

      // twistPreview 後半で溜め角が負になり、モックCanvas描画がエラーなく通ること
      for (let t = 0; t < 0.55; t += 0.05) {
        game._update(0.05);
      }
      assert.equal(game.phase, "twistPreview");
      assert.ok(game.boardAngle < 0);
      game._render(ctx, 390, 700, 1200);

      // twistPreview 完了で twist へ遷移し playTwistWhoosh が鳴る
      for (let t = 0; t < 0.25; t += 0.05) {
        game._update(0.05);
      }
      assert.equal(game.phase, "twist");
      assert.ok(synth.calls.includes("twist"));
      game._render(ctx, 390, 700, 1500);

      // twist 完了 -> go -> play
      for (let t = 0; t < STARSTEP_TIMING.twistTotalSec + 0.02; t += 0.05) {
        game._update(0.05);
      }
      assert.equal(game.phase, "go");
      assert.equal(game.boardAngle, Math.PI / 2);

      for (let t = 0; t < STARSTEP_TIMING.goTransitionSec + 0.02; t += 0.05) {
        game._update(0.05);
      }
      assert.equal(game.phase, "play");

      // 全ステップを順番にタップして clearRound へ遷移 -> 星座完成スター爆発＋虹色描画確認
      const ringsBeforeLast = game.fx.rings.length;
      const particlesBeforeLast = game.fx.particles.length;
      for (const cell of game.playSequence) {
        const pos = game._cellCenter(cell, 0);
        canvas.dispatchPointerDown(pos.x, pos.y);
      }
      assert.equal(game.phase, "clearRound");
      assert.ok(synth.calls.includes("roundClear"));
      assert.ok(game.fx.particles.length >= particlesBeforeLast + 26);
      assert.ok(game.fx.rings.length >= ringsBeforeLast + game.playSequence.length + 2);
      assert.ok(game.fx.floaters.some((f) => f.text === "🌟"));

      // モックCanvasで clearRound の虹色オーラ線・スパーク描画が例外なく実行できること
      game._render(ctx, 390, 700, 2200);

      // 0.75秒時点ではまだ clearRound（clearRoundSec = 1.05）を維持し、順次スパークが発火
      for (let t = 0; t < 0.75; t += 0.05) {
        game._update(0.05);
      }
      assert.equal(game.phase, "clearRound");
      assert.ok(game.clearSparkQueue.every((s) => s.fired));
      game._render(ctx, 390, 700, 2950);

      // 1.05s 経過で次ラウンド（watch）へ遷移
      for (let t = 0; t < 0.35; t += 0.05) {
        game._update(0.05);
      }
      assert.equal(game.round, 2);
      assert.equal(game.phase, "watch");

      game.destroy();
    } finally {
      globalThis.window = prevWindow;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
    }
  });

  it("renders beat-sync at high DDA (hintPulse=0), differentiates PERFECT/GOOD, and renders all 4 Lumi moods on mock ctx", () => {
    const prevWindow = globalThis.window;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCaf = globalThis.cancelAnimationFrame;

    globalThis.window = {
      devicePixelRatio: 1,
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};

    try {
      const storeMap = new Map();
      const storage = new StorageManager({
        getItem: (k) => storeMap.get(k) ?? null,
        setItem: (k, v) => storeMap.set(k, v)
      });
      storage.getActiveProfile().games.starStep.skill = 10.0;
      storage.getActiveProfile().games.starStep.plays = 5;

      const canvas = createMockCanvas();
      const ctx = canvas.getContext("2d");
      const synth = createMockSynth();
      const game = new StarStepGame(canvas, { storage, synth });
      game._startRound();
      assert.equal(game.params.hintPulse, 0);

      // Play遷移後、skill=10.0 (hintPulse=0) でも beatSync が拍位相・ジャスト帯を同期更新する
      game.phase = "play";
      game.beatClock = 0.05;
      game._update(0.01);
      assert.equal(game.fx.beatSyncActive, true);
      assert.equal(game.fx.beatSyncInWindow, true);

      game.beatClock = 0.5;
      game._update(0.01);
      assert.equal(game.fx.beatSyncActive, true);
      assert.equal(game.fx.beatSyncInWindow, false);

      // 全コンボ帯 (0, 3, 6) とミス状態でモックctx (quadraticCurveTo/strokeRect無し) 描画が例外なく通ること
      for (const [combo, missT] of [[0, 0], [3, 0], [6, 0], [0, 0.5]]) {
        game.combo = combo;
        game.lumiMissTimer = missT;
        game.lumi.bounceBackT = missT > 0 ? 0.8 : 0;
        game._render(ctx, 390, 700, 1000 + combo * 100);
      }

      // GOOD vs PERFECT 視覚差別化
      game.combo = 0;
      game.lumiMissTimer = 0;
      game.playIndex = 0;
      game.beatClock = 0.5; // GOOD
      const p0 = game._cellCenter(game.playSequence[0], 0);
      const ringsBeforeGood = game.fx.rings.length;
      canvas.dispatchPointerDown(p0.x, p0.y);
      assert.equal(game.fx.rings.length - ringsBeforeGood, 1);
      assert.equal(game.fx.vignettePulseAlpha, 0);
      assert.ok(game.fx.floaters.some((f) => f.text === "✦ いいね"));

      // 次のステップは PERFECT タイミング
      game.beatClock = 0.02;
      const p1 = game._cellCenter(game.playSequence[1], 0);
      const ringsBeforePerf = game.fx.rings.length;
      canvas.dispatchPointerDown(p1.x, p1.y);
      assert.equal(game.fx.rings.length - ringsBeforePerf, 2);
      assert.ok(game.fx.vignettePulseAlpha > 0);
      assert.ok(game.fx.floaters.some((f) => f.text.includes("👑★")));

      game.destroy();
    } finally {
      globalThis.window = prevWindow;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
    }
  });
});
