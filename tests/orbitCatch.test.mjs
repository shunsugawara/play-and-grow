import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeTrajectory,
  createLaunchVelocity,
  sliceTrajectoryFromBall,
  isBallInCatchZone,
  createOrder,
  evaluateBallCatch,
  evaluateBallPass,
  HAZARD_TYPE
} from "../js/games/orbitCatchLogic.js";
import { OrbitCatchGame } from "../js/games/orbitCatch.js";
import { StorageManager } from "../js/core/storage.js";

function createMockCanvas(width = 375, height = 667) {
  const listeners = new Map();
  const noop = () => {};
  const ctx = {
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
    arc: noop,
    roundRect: noop,
    fillRect: noop,
    fill: noop,
    stroke: noop,
    fillText: noop,
    setLineDash: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    lineDashOffset: 0,
    globalAlpha: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    shadowColor: "",
    shadowBlur: 0
  };
  return {
    width,
    height,
    style: {},
    parentElement: { getBoundingClientRect: () => ({ width, height }) },
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
    getContext: () => ctx,
    setPointerCapture: noop,
    hasPointerCapture: () => true,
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
      const event = {
        clientX: x,
        clientY: y,
        pointerId,
        preventDefault: noop
      };
      for (const fn of listeners.get(type) || []) {
        fn(event);
      }
    }
  };
}

function createMockSynth() {
  const noop = () => {};
  return {
    unlock: noop,
    playTap: noop,
    playBounce: noop,
    playCatch: noop,
    playGentleMiss: noop,
    playFanfare: noop
  };
}

describe("OrbitCatch Logic", () => {
  it("computes straight and reflected wall trajectories accurately", () => {
    const bounds = { left: 20, right: 220 };
    const straight = computeTrajectory(120, 50, 0, 100, bounds, 350);
    assert.equal(straight.bounces, 0);
    assert.equal(straight.landingX, 120);
    assert.equal(straight.points[straight.points.length - 1].y, 350);

    const bounced = computeTrajectory(120, 50, 100, 100, bounds, 350);
    assert.equal(bounced.bounces, 1);
    assert.equal(bounced.points[1].x, 220);
    assert.equal(Math.round(bounced.landingX), 20);
  });

  it("guarantees exact wall bounce counts (0, 1, 2) from any startX", () => {
    const bounds = { left: 40, right: 335 };
    const startXs = [40, 65, 110, 187.5, 260, 310, 335];
    const rngSamples = [0, 0.15, 0.49, 0.51, 0.85, 0.99];

    for (const desiredBounces of [0, 1, 2]) {
      for (const startX of startXs) {
        for (const r of rngSamples) {
          const vel = createLaunchVelocity(startX, 82, 589, bounds, 240, desiredBounces, () => r);
          const traj = computeTrajectory(startX, 82, vel.vx, vel.vy, bounds, 589);
          assert.equal(
            traj.bounces,
            desiredBounces,
            `Expected ${desiredBounces} bounces at startX=${startX}, rng=${r}, got ${traj.bounces}`
          );
        }
      }
    }
  });

  it("slices trajectory strictly from ball current position toward future path", () => {
    const bounds = { left: 40, right: 335 };
    const vel = createLaunchVelocity(180, 82, 589, bounds, 240, 2, () => 0.4);
    const traj = computeTrajectory(180, 82, vel.vx, vel.vy, bounds, 589);
    assert.equal(traj.bounces, 2);

    const firstBounceY = traj.points[1].y;
    const secondBounceY = traj.points[2].y;

    // 発射直後：2つの反射点が未来に含まれ、remainingRatio は 1 に近い
    const atStart = sliceTrajectoryFromBall(traj, 180, 82, 0.62, 110);
    assert.equal(atStart.points[0].y, 82);
    assert.ok(atStart.remainingRatio > 0.99);
    assert.ok(atStart.points.every((p) => p.y >= 82));

    // 1回目の反射直後：過去の軌道は残らず、始点Yは現在位置、残る反射点は2回目のみ
    const midY = (firstBounceY + secondBounceY) / 2;
    const afterFirstBounce = sliceTrajectoryFromBall(traj, 180, midY, 0.4, 110);
    assert.ok(Math.abs(afterFirstBounce.points[0].y - midY) < 1e-6);
    assert.ok(afterFirstBounce.points.every((p) => p.y >= midY - 1e-6));
    assert.ok(afterFirstBounce.bouncePoints.every((bp) => bp.y > midY));
    assert.ok(afterFirstBounce.remainingRatio < atStart.remainingRatio);

    // 2回目の反射後・着地直前：全残余パスが minLookAheadPx=110 の下限で着地点まで届く
    const nearLandingY = 589 - 40;
    const nearEnd = sliceTrajectoryFromBall(traj, 180, nearLandingY, 0.22, 110);
    assert.equal(nearEnd.bouncePoints.length, 0);
    assert.equal(nearEnd.points[nearEnd.points.length - 1].y, 589);

    // 着地到達後：空配列
    const pastEnd = sliceTrajectoryFromBall(traj, 180, 595, 0.5, 110);
    assert.equal(pastEnd.points.length, 0);
    assert.equal(pastEnd.remainingRatio, 0);
  });

  it("applies asymmetric hitboxes (lenient for expected target, strict for hazard/wrong order)", () => {
    const order = ["star", "gem"];
    const base = { ballY: 500, ballRadius: 22, catcherX: 180, catcherY: 500, catcherWidth: 80, order, orderIndex: 0 };

    // 中心から 40 + 22 * 0.50 = 51px 離れたエッジ位置
    const edgeX = 180 + 51;
    assert.equal(isBallInCatchZone({ ...base, ballX: edgeX, ballType: "star" }), true);
    assert.equal(isBallInCatchZone({ ...base, ballX: edgeX, ballType: HAZARD_TYPE }), false);
    assert.equal(isBallInCatchZone({ ...base, ballX: edgeX, ballType: "gem" }), false);

    // ハザードでも 40 + 22 * 0.25 = 45.5px なら接触判定
    assert.equal(isBallInCatchZone({ ...base, ballX: 180 + 45.5, ballType: HAZARD_TYPE }), true);
  });

  it("creates unique symbol order of requested length", () => {
    const order = createOrder(3, () => 0.5);
    assert.equal(order.length, 3);
    assert.equal(new Set(order).size, 3);
  });

  it("evaluates target catch, wrong order, hazard, and safe avoidance", () => {
    const order = ["star", "gem"];
    assert.deepEqual(evaluateBallCatch("star", order, 0), {
      outcome: "hit",
      reason: "matched",
      completedOrder: false
    });
    assert.deepEqual(evaluateBallCatch("gem", order, 1), {
      outcome: "hit",
      reason: "matched",
      completedOrder: true
    });
    assert.equal(evaluateBallCatch("gem", order, 0).outcome, "miss");
    assert.equal(evaluateBallCatch(HAZARD_TYPE, order, 0).outcome, "miss");

    assert.equal(evaluateBallPass(HAZARD_TYPE, order, 0).outcome, "avoided");
    assert.equal(evaluateBallPass("star", order, 0).outcome, "miss");
  });
});

describe("OrbitCatchGame Integration (Controls, Onboarding & Memory UI)", () => {
  it("handles multi-touch, pointercancel, hybrid relative drag, 360px resize, 2-stage onboarding, and instant hazard avoid", () => {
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
      // fox (7歳相当 initialSkill=4.5) でテスト
      storage.setActiveProfile("fox");

      const canvas = createMockCanvas(360, 640);
      const synth = createMockSynth();
      const game = new OrbitCatchGame(canvas, { storage, synth });
      game.start();

      // 1. Stage 1 オンボーディング検証: 長さ1・memoryFade OFF・1回壁反射
      assert.equal(game.orderStage, 1);
      assert.equal(game.order.length, 1);
      assert.equal(game.memoryFadeActive, false);

      // 幅360pxで catcherX === 180 にいても、リサイズで勝手に初期化リセットされないこと
      game.catcherX = 120;
      game.catcherTargetX = 120;
      game._computeLayout(360, 640);
      assert.equal(game.catcherX, 120);
      game.catcherX = 180;
      game.catcherTargetX = 180;
      game._computeLayout(360, 640);
      assert.equal(game.catcherX, 180);

      // 2. 相対ハイブリッドドラッグ検証（パドル外ドラッグはジャンプせず dx * 1.2 で移動）
      canvas.dispatch("pointerdown", 300, 360, 1);
      assert.equal(game.dragMode, "relative");
      assert.equal(game.catcherTargetX, 180);
      // 2本目の指は無視されること
      canvas.dispatch("pointerdown", 60, 360, 2);
      assert.equal(game.activePointerId, 1);
      canvas.dispatch("pointermove", 250, 360, 1); // dx = -50 -> -60
      assert.equal(game.catcherTargetX, 120);
      // pointercancel で安全にドラッグ解除
      canvas.dispatch("pointercancel", 250, 360, 1);
      assert.equal(game.dragging, false);
      assert.equal(game.activePointerId, null);

      // 直接掴み（パドル付近）は1:1追従
      game.catcherX = 120;
      game.catcherTargetX = 120;
      canvas.dispatch("pointerdown", 130, game.catcherY, 3);
      assert.equal(game.dragMode, "direct");
      canvas.dispatch("pointermove", 210, game.catcherY, 3);
      assert.equal(game.catcherTargetX, 210);
      canvas.dispatch("pointerup", 210, game.catcherY, 3);

      // 単発短タップでタップXへ移動
      canvas.dispatch("pointerdown", 270, 320, 4);
      canvas.dispatch("pointerup", 271, 320, 4);
      assert.equal(game.catcherTargetX, 271);

      // 3. Stage 1 の玉発射・キャッチ -> orderClearTimer (0.5s) 余韻 -> Stage 2 遷移
      game.orderBannerTimer = 0;
      game.spawnTimer = 0;
      game._update(0.016);
      assert.equal(game.balls.length, 1);
      assert.equal(game.balls[0].traj.bounces, 1);

      // Stage 1 クリア
      game.balls[0].x = game.catcherX;
      game.balls[0].y = game.catcherY;
      game._update(0.016);
      assert.equal(game.ordersCompleted, 1);
      assert.equal(game.orderClearTimer, 0.5);

      // 0.25秒経過中はまだStage 2へ行かない（余韻維持）
      game._update(0.25);
      assert.equal(game.orderStage, 1);
      assert.ok(game.orderClearTimer > 0);

      // 合計0.5秒後に Stage 2 へ遷移（長さ2・memoryFade強制OFF）
      game._update(0.30);
      assert.equal(game.orderStage, 2);
      assert.equal(game.order.length, 2);
      assert.equal(game.memoryFadeActive, false);

      // 4. ハザード即回避 (catcherY + 26) とミス時リマインダー検証
      game.orderBannerTimer = 0;
      game.balls = [{
        type: HAZARD_TYPE,
        x: 60,
        y: game.catcherY + 27,
        vx: 0,
        vy: 150,
        radius: 22,
        traj: { points: [{ x: 60, y: 82 }, { x: 60, y: game.catcherY }], landingX: 60, bounces: 0, flightTime: 2 },
        spawnTime: 0,
        rot: 0,
        guideRatio: 0.62
      }];
      game.catcherX = 240;
      game.catcherTargetX = 240;
      game._update(0.016);
      assert.equal(game.balls.length, 0); // h+30を待たず即時回避完了

      // 順番違い玉のミス時に missReminderTimer が起動
      const wrongType = game.order[1];
      game.balls = [{
        type: wrongType,
        x: game.catcherX,
        y: game.catcherY,
        vx: 0,
        vy: 150,
        radius: 22,
        traj: { points: [{ x: game.catcherX, y: 82 }, { x: game.catcherX, y: game.catcherY }], landingX: game.catcherX, bounces: 0, flightTime: 2 },
        spawnTime: 0,
        rot: 0,
        guideRatio: 0.62
      }];
      game._update(0.016);
      assert.equal(game.missReminderTimer, 1.2);
      assert.equal(game.missReminderType, game.order[0]);

      // 5. Stage 3 で memoryFadeActive === true になり、上部バータップで覗き見できること
      game.ordersCompleted = 2;
      game._startOrder(false);
      assert.equal(game.orderStage, 3);
      assert.equal(game.memoryFadeActive, true);
      game.orderBannerTimer = 0;
      canvas.dispatch("pointerdown", 180, 36, 5);
      assert.ok(game.memoryPeekTimer > 0);

      // 描画パス全網羅
      const ctx = canvas.getContext("2d");
      game._spawnBall();
      game._render(ctx, 360, 640, 1200);
      game.orderBannerTimer = 0.5;
      game._render(ctx, 360, 640, 1300);

      game.destroy();
    } finally {
      globalThis.window = prevWindow;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
    }
  });
});
