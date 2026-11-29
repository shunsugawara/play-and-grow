import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  STARSTEP_TIMING,
  rotateCellCW,
  transformSequence,
  generateStarSequence,
  evaluateStarTap,
  cellKey,
  hasSelfIntersection,
  isSequenceRotationallyDistinct,
  getWatchStateAtBeat,
  computeTwistState,
  computeAssistState,
  computeRoundReactionMs,
  computeClockwiseArrowHead
} from "../js/games/starStepLogic.js";
import { StorageManager } from "../js/core/storage.js";
import { StarStepGame } from "../js/games/starStep.js";

function createSeededRng(seed = 123456) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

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
    playGentleMiss() { this.calls.push("miss"); },
    playTwistWhoosh() { this.calls.push("twist"); },
    playFanfare() { this.calls.push("fanfare"); }
  };
}

describe("StarStep Logic", () => {
  it("rotates cells 90 deg CW and returns to origin after 4 rotations", () => {
    const start = { r: 0, c: 1 };
    const r1 = rotateCellCW(start, 3);
    assert.deepEqual(r1, { r: 1, c: 2 });

    const full = transformSequence([start], 3, 4);
    assert.deepEqual(full[0], start);
  });

  it("generates unique valid cells within grid bounds", () => {
    const seq = generateStarSequence(3, 5, () => 0.37);
    assert.equal(seq.length, 5);
    const keys = new Set(seq.map(cellKey));
    assert.equal(keys.size, 5);
    for (const cell of seq) {
      assert.ok(cell.r >= 0 && cell.r < 3);
      assert.ok(cell.c >= 0 && cell.c < 3);
    }
  });

  it("avoids self-intersecting edges and prefers rotationally distinct constellations for Twist", () => {
    const rng = createSeededRng(42);
    for (let i = 0; i < 30; i++) {
      const seq3 = generateStarSequence(3, 4, rng, { preferAsymmetric: true });
      assert.equal(hasSelfIntersection(seq3), false);
      assert.equal(isSequenceRotationallyDistinct(seq3, 3), true);

      const seq4 = generateStarSequence(4, 6, rng, { preferAsymmetric: true });
      assert.equal(hasSelfIntersection(seq4), false);
      assert.equal(isSequenceRotationallyDistinct(seq4, 4), true);
    }
  });

  it("evaluates perfect, good, and miss taps accurately", () => {
    const target = { r: 1, c: 1 };
    assert.equal(evaluateStarTap(target, { r: 1, c: 1 }, 0.05).grade, "perfect");
    assert.equal(evaluateStarTap(target, { r: 1, c: 1 }, 0.92).grade, "perfect");
    assert.equal(evaluateStarTap(target, { r: 1, c: 1 }, 0.5).grade, "good");
    assert.equal(evaluateStarTap(target, { r: 0, c: 0 }, 0.0).grade, "miss");
  });

  it("synchronizes Watch cues strictly to integer beatClock boundaries", () => {
    assert.deepEqual(getWatchStateAtBeat(0.5, 3), { cueIndex: -1, finished: false });
    assert.deepEqual(getWatchStateAtBeat(1.0, 3), { cueIndex: 0, finished: false });
    assert.deepEqual(getWatchStateAtBeat(2.0, 3), { cueIndex: 1, finished: false });
    assert.deepEqual(getWatchStateAtBeat(3.0, 3), { cueIndex: 2, finished: false });
    assert.deepEqual(getWatchStateAtBeat(3.99, 3), { cueIndex: 2, finished: false });
    assert.deepEqual(getWatchStateAtBeat(4.0, 3), { cueIndex: 2, finished: true });
  });

  it("computes 3-stage Twist state and keeps 90 deg orientation on completion", () => {
    const s0 = computeTwistState(0.15);
    assert.equal(s0.stage, "anticipation");
    assert.equal(s0.angle, 0);
    assert.equal(s0.afterimageAlpha, 1);

    const sRot = computeTwistState(0.725);
    assert.equal(sRot.stage, "rotate");
    assert.ok(sRot.angle > 0 && sRot.angle < Math.PI / 2);
    assert.ok(sRot.afterimageAlpha > 0.5);

    const sSettle = computeTwistState(1.30);
    assert.equal(sSettle.stage, "settle");
    assert.equal(sSettle.angle, Math.PI / 2);
    assert.ok(sSettle.afterimageAlpha > 0 && sSettle.afterimageAlpha < 0.88);

    const sDone = computeTwistState(STARSTEP_TIMING.twistTotalSec);
    assert.equal(sDone.finished, true);
    assert.equal(sDone.angle, Math.PI / 2);
    assert.equal(sDone.afterimageAlpha, 0);
  });

  it("provides non-spoiling visual assist that escalates on idle timeout or misses", () => {
    assert.deepEqual(computeAssistState({ isFirstEver: false, idleSec: 0, consecutiveMisses: 0 }), {
      showPulseHint: false,
      showHandGuide: false
    });
    assert.deepEqual(computeAssistState({ isFirstEver: false, idleSec: 2.8, consecutiveMisses: 0 }), {
      showPulseHint: true,
      showHandGuide: false
    });
    assert.deepEqual(computeAssistState({ isFirstEver: false, idleSec: 4.5, consecutiveMisses: 0 }), {
      showPulseHint: true,
      showHandGuide: true
    });
    assert.deepEqual(computeAssistState({ isFirstEver: false, idleSec: 0, consecutiveMisses: 1 }), {
      showPulseHint: true,
      showHandGuide: false
    });
    assert.deepEqual(computeAssistState({ isFirstEver: false, idleSec: 0, consecutiveMisses: 2 }), {
      showPulseHint: true,
      showHandGuide: true
    });
    assert.deepEqual(computeAssistState({ isFirstEver: true, idleSec: 0, consecutiveMisses: 0 }), {
      showPulseHint: true,
      showHandGuide: true
    });
  });

  it("computes normalized step-average reaction time across the whole round", () => {
    const avg = computeRoundReactionMs([2400, 700, 700], { targetMs: 1500 });
    assert.equal(avg, 1267);
    const clamped = computeRoundReactionMs([20000, 600], { targetMs: 1500 });
    assert.equal(clamped, 2175);
  });

  it("places clockwise twist arrow head pointing along the clockwise tangent", () => {
    const endAngle = Math.PI * 0.45;
    const arrow = computeClockwiseArrowHead(0, 0, 48, endAngle, 16);
    const baseMidX = (arrow.left.x + arrow.right.x) / 2;
    const baseMidY = (arrow.left.y + arrow.right.y) / 2;
    const dirX = arrow.tip.x - baseMidX;
    const dirY = arrow.tip.y - baseMidY;
    // 時計回り接線 (-sin(theta), cos(theta)) は endAngle=0.45*PI で左向き (-X)
    const cwTanX = -Math.sin(endAngle);
    const cwTanY = Math.cos(endAngle);
    const dot = dirX * cwTanX + dirY * cwTanY;
    assert.ok(dot > 0, "Arrow tip should align with clockwise tangent");
    assert.ok(dirX < 0, "At +0.45*PI, clockwise tangent must point left (-X)");
  });
});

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
});
