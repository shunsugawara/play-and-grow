import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  SHAPES,
  SPINGATE_BASE_RADIUS,
  rotateCellsCW,
  cellsSignature,
  isOrientationMatch,
  evaluateGatePass,
  createGateSpec,
  computeSpinGateLayout,
  computeControlButtons,
  hitTestControlButton,
  computeCurtainBounds,
  isGateConcealedByCurtain
} from "../js/games/spinGateLogic.js";
import { getSpinGateParams } from "../js/core/dda.js";
import { StorageManager } from "../js/core/storage.js";
import { SpinGateGame } from "../js/games/spinGate.js";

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
    playGentleMiss() { this.calls.push("miss"); },
    playFanfare() { this.calls.push("fanfare"); }
  };
}

describe("SpinGate Logic", () => {
  it("returns every polyomino to its original signature after 4 CW rotations", () => {
    for (const shape of SHAPES) {
      const orig = cellsSignature(shape.cells);
      const rot4 = cellsSignature(rotateCellsCW(shape.cells, 4));
      assert.equal(rot4, orig, `shape ${shape.id} should match after 360deg rotation`);
    }
  });

  it("treats symmetric orientations as visually equivalent", () => {
    // 2マス棒は0度と180度が同じ見た目、90度は別
    assert.equal(isOrientationMatch("bar2", 0, 2), true);
    assert.equal(isOrientationMatch("bar2", 1, 3), true);
    assert.equal(isOrientationMatch("bar2", 0, 1), false);

    // 非対称L字は0度と180度が別
    assert.equal(isOrientationMatch("l4", 0, 2), false);
    assert.equal(isOrientationMatch("l4", 2, 2), true);
  });

  it("evaluates gate pass requiring both lane and orientation match", () => {
    const gate = { shapeId: "corner3", lane: 1, rotation: 2 };
    assert.equal(evaluateGatePass({ lane: 1, rotation: 2 }, gate).passed, true);
    assert.equal(evaluateGatePass({ lane: 0, rotation: 2 }, gate).passed, false);
    assert.equal(evaluateGatePass({ lane: 1, rotation: 1 }, gate).passed, false);
  });

  it("creates onboarding gate requiring 1 rotation in center lane", () => {
    const params = getSpinGateParams(1.5);
    const spec = createGateSpec(params, { isOnboarding: true });
    assert.equal(spec.startRotation, 0);
    assert.equal(spec.targetRotation, 1);
    assert.equal(isOrientationMatch(spec.shapeId, spec.startRotation, spec.targetRotation), false);
  });

  it("creates 2nd onboarding gate in a different lane and prevents 3 consecutive same lanes", () => {
    const params3 = getSpinGateParams(4.5); // 3 lanes
    const first = createGateSpec(params3, { isOnboarding: true });
    const second = createGateSpec(params3, { isOnboardingLane: true, prevLane: first.lane });
    assert.notEqual(second.lane, first.lane, "2nd onboarding gate should require lane movement");

    for (let lane = 0; lane < params3.lanes; lane++) {
      for (let i = 0; i < 10; i++) {
        const next = createGateSpec(params3, { prevLane: lane, sameLaneStreak: 2 }, () => i / 10);
        assert.notEqual(next.lane, lane, "sameLaneStreak >= 2 must suppress 3rd consecutive same lane");
      }
    }
  });

  it("keeps >=16px vertical clearance on 375x600 even at scale 1.18 and aligns control hitboxes 100%", () => {
    const layout = computeSpinGateLayout(375, 600);
    const buttons = computeControlButtons(375, layout.controlBarY);
    const btnTop = buttons[0].top;

    // 拡大時台座下端（scale 1.18）と 3x2 最大形状 p5/l4 の下端
    const maxPedestalBottom = layout.pieceY + SPINGATE_BASE_RADIUS * 1.18;
    const maxShapeBottom = layout.pieceY + (3 * 24 * 0.5) * 1.18;
    assert.ok(layout.laneBottom - maxPedestalBottom >= 16, "scaled pedestal must leave >=16px above laneBottom");
    assert.ok(layout.laneBottom - maxShapeBottom >= 16, "scaled 3x2 piece must leave >=16px above laneBottom");
    assert.ok(btnTop - layout.laneBottom >= 16, "control bar top must leave >=16px below laneBottom");
    assert.ok(btnTop - maxPedestalBottom >= 16, "control bar top must leave >=16px below scaled pedestal");

    // オンボーディング指ガイド (y = pieceY - 34, 32px font + 5px bob) も十分上に収まる
    const fingerBottom = (layout.pieceY - 34) + 16 + 5;
    assert.ok(layout.laneBottom - fingerBottom >= 16);
    assert.ok(btnTop - fingerBottom >= 16);

    // 見た目矩形とヒットテスト境界の100%一致・隙間非反応検証
    for (const b of buttons) {
      assert.equal(hitTestControlButton(b.x, b.y, buttons)?.id, b.id);
      assert.equal(hitTestControlButton(b.left, b.top, buttons)?.id, b.id);
      assert.equal(hitTestControlButton(b.right, b.bottom, buttons)?.id, b.id);
      assert.equal(hitTestControlButton(b.left - 1, b.y, buttons), null);
      assert.equal(hitTestControlButton(b.right + 1, b.y, buttons), null);
      assert.equal(hitTestControlButton(b.x, b.top - 1, buttons), null);
    }
    const gap1X = (buttons[0].right + buttons[1].left) / 2;
    const gap2X = (buttons[1].right + buttons[2].left) / 2;
    assert.equal(hitTestControlButton(gap1X, layout.controlBarY, buttons), null);
    assert.equal(hitTestControlButton(gap2X, layout.controlBarY, buttons), null);
  });

  it("conceals lock-on feedback inside memory curtain and covers >=100px opaque band", () => {
    const params7yo = getSpinGateParams(4.5);
    assert.ok(params7yo.curtainOpacity >= 0.55);
    const bounds = computeCurtainBounds(600, params7yo.curtainBottomRatio);
    const effectiveOpaqueBand = bounds.height * 0.70; // 0.15..0.85 高濃度遮蔽帯
    assert.ok(effectiveOpaqueBand >= 100, `effective opaque band (${effectiveOpaqueBand}px) must exceed gate height`);

    const midY = (bounds.top + bounds.bottom) / 2;
    assert.equal(isGateConcealedByCurtain({
      gateY: midY,
      curtainOpacity: params7yo.curtainOpacity,
      curtainTop: bounds.top,
      curtainBottom: bounds.bottom
    }), true);

    assert.equal(isGateConcealedByCurtain({
      gateY: bounds.bottom + 45,
      curtainOpacity: params7yo.curtainOpacity,
      curtainTop: bounds.top,
      curtainBottom: bounds.bottom
    }), false);
  });
});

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
});
