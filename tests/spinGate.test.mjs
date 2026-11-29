import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { StorageManager } from "../js/core/storage.js";
import { SpinGateGame } from "../js/games/spinGate.js";
import { registerSpinGateTests } from "./spinGate.suite.mjs";

registerSpinGateTests({ describe, it, assert });

function createMockCanvas(width = 375, height = 600) {
  const listeners = new Map();
  const noop = () => {};
  const ctx = {
    setTransform: noop,
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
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
    roundRect: noop,
    fill: noop,
    stroke: noop,
    fillText: noop,
    createLinearGradient: () => ({ addColorStop: noop })
  };
  return {
    width,
    height,
    style: {},
    parentElement: {
      getBoundingClientRect: () => ({ width, height })
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
    getContext: () => ctx,
    setPointerCapture: noop,
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
    dispatch(type, x, y, pointerId = 1) {
      const fn = listeners.get(type);
      if (fn) fn({ preventDefault: noop, clientX: x, clientY: y, pointerId });
    }
  };
}

function createMockSynth() {
  return {
    calls: [],
    unlock() {},
    playTap() { this.calls.push("tap"); },
    playRotate() { this.calls.push("rotate"); },
    playSlide() { this.calls.push("slide"); },
    playGateClear(combo) { this.calls.push(`clear:${combo}`); },
    playRoundClear() { this.calls.push("roundClear"); },
    playGentleMiss() { this.calls.push("miss"); },
    playFanfare() { this.calls.push("fanfare"); }
  };
}

describe("SpinGateGame Zero-Latency Input & Curtain Integration", () => {
  it("reacts immediately on pointerdown, swipes during pointermove, supports upper field taps & wall bumps", () => {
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
      // 7歳相当スキル（3レーン・記憶カーテン有効）に設定
      storage.getActiveProfile().games.spinGate.skill = 4.5;

      const canvas = createMockCanvas(375, 600);
      const synth = createMockSynth();
      const game = new SpinGateGame(canvas, { storage, synth });
      game.start();

      const buttons = game._getControlButtons(375);
      const rotateBtn = buttons.find((b) => b.id === "rotate");
      const leftBtn = buttons.find((b) => b.id === "left");

      // 1. pointerdown 即時回転（pointerup前）
      const rotBefore = game.piece.rotation;
      canvas.dispatch("pointerdown", rotateBtn.x, rotateBtn.y, 1);
      assert.equal(game.piece.rotation, (rotBefore + 1) % 4);
      assert.equal(game.pressedBtn, "rotate");
      canvas.dispatch("pointerup", rotateBtn.x, rotateBtn.y, 1);
      // pointerupで二重回転しないこと
      assert.equal(game.piece.rotation, (rotBefore + 1) % 4);

      // 2. ボタン間の隙間タップでは反応しないこと
      const gapX = (buttons[0].right + buttons[1].left) / 2;
      const laneBeforeGap = game.piece.lane;
      const rotBeforeGap = game.piece.rotation;
      canvas.dispatch("pointerdown", gapX, rotateBtn.y, 2);
      canvas.dispatch("pointerup", gapX, rotateBtn.y, 2);
      assert.equal(game.piece.lane, laneBeforeGap);
      assert.equal(game.piece.rotation, rotBeforeGap);

      // 3. 左端到達時の壁ガード反応（bumpX & wallBump）
      game.piece.lane = 0;
      canvas.dispatch("pointerdown", leftBtn.x, leftBtn.y, 3);
      assert.equal(game.piece.lane, 0);
      assert.ok(game.piece.bumpX < 0);
      assert.equal(game.wallBump?.side, "left");
      canvas.dispatch("pointerup", leftBtn.x, leftBtn.y, 3);

      // 4. pointermove 中の横スワイプ即時発火（pointerup前）
      canvas.dispatch("pointerdown", 180, 260, 4);
      canvas.dispatch("pointermove", 215, 262, 4);
      assert.equal(game.piece.lane, 1);
      canvas.dispatch("pointerup", 215, 262, 4);
      assert.equal(game.piece.lane, 1);

      // 5. フィールド上部 (y = 120 < laneBottom) の他レーンタップで移動、現在レーンタップで回転
      canvas.dispatch("pointerdown", 320, 120, 5);
      canvas.dispatch("pointerup", 320, 120, 5);
      assert.equal(game.piece.lane, 2);

      const rotBeforeUpperTap = game.piece.rotation;
      canvas.dispatch("pointerdown", 320, 120, 6);
      canvas.dispatch("pointerup", 320, 120, 6);
      assert.equal(game.piece.rotation, (rotBeforeUpperTap + 1) % 4);

      // 6. resolved 中でもレーン移動先行入力が可能
      game.gate.resolved = true;
      canvas.dispatch("pointerdown", leftBtn.x, leftBtn.y, 7);
      assert.equal(game.piece.lane, 1);
      canvas.dispatch("pointerup", leftBtn.x, leftBtn.y, 7);

      // 7. 3ゲート目以降（カーテン有効時）の遮蔽判定とロックオン突入
      game.isOnboarding = false;
      game.isOnboardingLane = false;
      const cBounds = game._getCurtainBounds(600);
      game.gate.resolved = false;
      game.gate.y = (cBounds.top + cBounds.bottom) / 2;
      game.piece.lane = game.gate.lane;
      game.piece.rotation = game.gate.rotation;
      assert.equal(game._isGateMatched(), true);
      assert.equal(game._isGateConcealed(), true);

      // 遮蔽中は上向きスワイプでのロックオン突入が発動しない（カンニング抑止）
      canvas.dispatch("pointerdown", 180, 260, 8);
      canvas.dispatch("pointermove", 180, 210, 8);
      assert.equal(game.gateBoost, false);
      canvas.dispatch("pointerup", 180, 210, 8);

      // カーテン通過後は遮蔽解除され、ロックオン突入ブーストが発動し、更新・描画がエラーなく完走する
      game.gate.y = cBounds.bottom + 42;
      assert.equal(game._isGateConcealed(), false);
      canvas.dispatch("pointerdown", 180, 260, 9);
      canvas.dispatch("pointermove", 180, 210, 9);
      assert.equal(game.gateBoost, true);
      canvas.dispatch("pointerup", 180, 210, 9);

      // 先読みプレビュー付き・通過・描画パス全網羅
      game.params.previewNext = true;
      const ctx = canvas.getContext("2d");
      game._update(0.016);
      game._render(ctx, 375, 600, 1000);
      game.gate.y = game.pieceY + 1;
      game._update(0.016);
      assert.equal(game.gate.resolved, true);
      assert.equal(game.gate.passed, true);
      game._update(0.016);
      game._render(ctx, 375, 600, 1016);

      game.destroy();
    } finally {
      globalThis.window = prevWindow;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
    }
  });

  it("activates fever mode at 3+ combo with multiplier & resets on miss, and snaps only when unconcealed within 74px", () => {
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
      storage.getActiveProfile().games.spinGate.skill = 4.5;

      const canvas = createMockCanvas(375, 600);
      const synth = createMockSynth();
      let completedSummary = null;
      const game = new SpinGateGame(canvas, {
        storage,
        synth,
        onComplete: (s) => { completedSummary = s; }
      });
      game.start();
      const ctx = canvas.getContext("2d");

      assert.equal(game.warpLines.length, 54);
      assert.equal(game.feverActive, false);
      assert.equal(game.comboMultiplier, 1);

      const passCurrentGate = () => {
        game.gate.resolved = false;
        game.piece.lane = game.gate.lane;
        game.piece.rotation = game.gate.rotation;
        game.gate.y = game.pieceY + 1;
        game._update(0.016);
      };

      // 1〜2連続通過：まだ通常倍率
      passCurrentGate();
      assert.equal(game.combo, 1);
      assert.equal(game.feverActive, false);
      assert.equal(game.comboMultiplier, 1);
      assert.equal(game.starsEarned, 1);

      game._spawnNextGate(false);
      passCurrentGate();
      assert.equal(game.combo, 2);
      assert.equal(game.feverActive, false);
      assert.equal(game.comboMultiplier, 1);
      assert.equal(game.starsEarned, 2);

      // 3連続通過：フィーバー突入 (×2)
      game._spawnNextGate(false);
      passCurrentGate();
      assert.equal(game.combo, 3);
      assert.equal(game.feverActive, true);
      assert.equal(game.comboMultiplier, 2);
      assert.equal(game.starsEarned, 4);
      assert.ok(game.score >= 400);
      assert.ok(synth.calls.includes("roundClear"));
      assert.ok(game.feverIntensity > 0.05);

      // 4連続通過：×2維持
      game._spawnNextGate(false);
      passCurrentGate();
      assert.equal(game.combo, 4);
      assert.equal(game.feverActive, true);
      assert.equal(game.comboMultiplier, 2);

      // 5連続通過：×3へ上昇
      game._spawnNextGate(false);
      passCurrentGate();
      assert.equal(game.combo, 5);
      assert.equal(game.feverActive, true);
      assert.equal(game.comboMultiplier, 3);

      // フィーバー中のスナップ検証（遮蔽中は発動せず、遮蔽解除後の distY <= 74 で発動）
      game._spawnNextGate(false);
      game.isOnboarding = false;
      game.isOnboardingLane = false;
      game.piece.lane = game.gate.lane;
      game.piece.rotation = game.gate.rotation;

      // カーテン下端を下げて、distY = 60 でも遮蔽中になるケースを検証
      game.params.curtainBottomRatio = 0.68;
      game.gate.y = game.pieceY - 60;
      assert.equal(game._isGateConcealed(), true);
      game._update(0.016);
      assert.equal(game.gateSnapped, false);
      assert.equal(game.piece.snapOffsetY, 0);

      // カーテンを通常の位置に戻し、遮蔽解除後の distY <= 74 でスナップ発動
      game.params.curtainBottomRatio = 0.52;
      const cBounds = game._getCurtainBounds(600);
      game.gate.y = cBounds.bottom + 42; // 354 -> pieceY(426) - 354 = 72 <= 74
      assert.equal(game._isGateConcealed(), false);
      game._update(0.016);
      assert.equal(game.gateSnapped, true);
      assert.ok(game.snapProgress > 0);
      assert.ok(game.piece.snapOffsetY < 0);

      // フィーバー＆スナップ状態の _render() がモック ctx でエラーなく完走すること
      game._render(ctx, 375, 600, 1200);

      // 通過確定瞬間の反動ポップ（snapOffsetY > 0, scaleX > 1, scaleY < 1）
      game.gate.y = game.pieceY + 1;
      game._update(0.016);
      assert.equal(game.gate.passed, true);
      assert.ok(game.piece.snapOffsetY > 0);
      assert.ok(game.piece.scaleX > 1);
      assert.ok(game.piece.scaleY < 1);
      game._render(ctx, 375, 600, 1216);

      // ミスでコンボ・フィーバー・倍率がリセットされること
      game._spawnNextGate(false);
      game.gate.resolved = false;
      game.piece.lane = (game.gate.lane + 1) % game.params.lanes;
      game.gate.y = game.pieceY + 1;
      game._update(0.016);
      assert.equal(game.combo, 0);
      assert.equal(game.feverActive, false);
      assert.equal(game.comboMultiplier, 1);

      // onComplete の starsEarned は 1..3 の整数範囲
      game._finishSession();
      assert.ok(completedSummary);
      assert.ok(Number.isInteger(completedSummary.starsEarned));
      assert.ok(completedSummary.starsEarned >= 1 && completedSummary.starsEarned <= 3);

      game.destroy();
    } finally {
      globalThis.window = prevWindow;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
    }
  });

  it("supports 18px thumb-curve & 110px 2-lane fast swipes while blocking drag-back, long-press, button-edge & bezel false taps", () => {
    const prevWindow = globalThis.window;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCaf = globalThis.cancelAnimationFrame;
    const prevNow = globalThis.performance.now;

    let fakeNow = 1000;
    globalThis.performance.now = () => fakeNow;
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
      storage.getActiveProfile().games.spinGate.skill = 4.5; // 3 lanes

      const canvas = createMockCanvas(375, 600);
      const synth = createMockSynth();
      const game = new SpinGateGame(canvas, { storage, synth });
      game.start();

      const buttons = game._getControlButtons(375);
      const rotateBtn = buttons.find((b) => b.id === "rotate");

      // 1. ボタン長押し中は pressTimer(0.14s) 経過後も buttonPointers に連動して pressedBtn を保持
      canvas.dispatch("pointerdown", rotateBtn.x, rotateBtn.y, 1);
      game._update(0.20);
      assert.equal(game.pressedBtn, "rotate");
      canvas.dispatch("pointerup", rotateBtn.x, rotateBtn.y, 1);
      assert.equal(game.pressedBtn, null);

      // 2. 1フレーム高速スワイプ（dx = 110px）で 0 -> 2 へ2レーン連続追従
      game.piece.lane = 0;
      canvas.dispatch("pointerdown", 90, 260, 2);
      canvas.dispatch("pointermove", 200, 265, 2); // dx = +110, dy = +5
      assert.equal(game.piece.lane, 2);
      canvas.dispatch("pointerup", 200, 265, 2);

      // 3. 親指カーブスワイプ（dx = -20px, dy = 16px: |dx|>=18 かつ |dx|>|dy|*1.1）が即時発火
      canvas.dispatch("pointerdown", 220, 260, 3);
      canvas.dispatch("pointermove", 200, 276, 3);
      assert.equal(game.piece.lane, 1);
      canvas.dispatch("pointerup", 200, 276, 3);

      // 4. 電車内の揺れによるドラッグ戻り（途中 15px 移動 -> 終点変位 2px < 12px）でタップ誤爆しない
      const rotBeforeWobble = game.piece.rotation;
      const laneBeforeWobble = game.piece.lane;
      canvas.dispatch("pointerdown", 187, 220, 4);
      canvas.dispatch("pointermove", 187, 235, 4); // maxMoveDist = 15 >= 12
      canvas.dispatch("pointerup", 189, 221, 4); // end dist ~2.2
      assert.equal(game.piece.rotation, rotBeforeWobble);
      assert.equal(game.piece.lane, laneBeforeWobble);

      // 5. 260ms 超の長押し離指でタップ誤爆しない
      const rotBeforeHold = game.piece.rotation;
      canvas.dispatch("pointerdown", 187, 150, 5);
      fakeNow += 320;
      canvas.dispatch("pointerup", 187, 150, 5);
      assert.equal(game.piece.rotation, rotBeforeHold);

      // 6. 下部ボタン直上バッファ（y >= laneBottom - 16）タップで回転/移動が誤爆しない
      const rotBeforeEdge = game.piece.rotation;
      const laneBeforeEdge = game.piece.lane;
      canvas.dispatch("pointerdown", 320, game.laneBottom - 10, 6);
      fakeNow += 40;
      canvas.dispatch("pointerup", 320, game.laneBottom - 10, 6);
      assert.equal(game.piece.rotation, rotBeforeEdge);
      assert.equal(game.piece.lane, laneBeforeEdge);

      // 7. 画面最下端ベゼル誤接触（y > controlBarBottom + 8 = 580）は無視され activePointer を奪わない
      const rotBeforeBezel = game.piece.rotation;
      canvas.dispatch("pointerdown", 180, 588, 7);
      assert.equal(game.activePointer, null);
      // ベゼル接触が指を置いたままの状態でも、別の指での親指スワイプが正常に効く
      canvas.dispatch("pointerdown", 220, 260, 8);
      assert.equal(game.activePointer?.id, 8);
      canvas.dispatch("pointermove", 250, 260, 8);
      assert.equal(game.piece.lane, 2);
      canvas.dispatch("pointerup", 250, 260, 8);
      canvas.dispatch("pointerup", 180, 588, 7);
      assert.equal(game.piece.rotation, rotBeforeBezel);

      game.destroy();
    } finally {
      globalThis.performance.now = prevNow;
      globalThis.window = prevWindow;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
    }
  });
});
