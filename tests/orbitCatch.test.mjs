import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { HAZARD_TYPE } from "../js/games/orbitCatchLogic.js";
import { OrbitCatchGame } from "../js/games/orbitCatch.js";
import { StorageManager } from "../js/core/storage.js";
import { registerOrbitCatchTests } from "./orbitCatch.suite.mjs";

registerOrbitCatchTests({ describe, it, assert });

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

  it("applies low-DDA visual magnet assist without pulling hazards and awards +2 combo & ★×2 on 2-bounce super catch", () => {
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
      // 1. 5歳向け低DDA（chick skill=1.5）の磁気アシストと制限モックctx描画検証
      const lowMap = new Map();
      const lowStorage = new StorageManager({
        getItem: (k) => lowMap.get(k) ?? null,
        setItem: (k, v) => lowMap.set(k, v)
      });
      lowStorage.setActiveProfile("chick");

      const lowCanvas = createMockCanvas(375, 667);
      const synth = createMockSynth();
      const lowGame = new OrbitCatchGame(lowCanvas, { storage: lowStorage, synth });
      lowGame.start();
      lowGame.ordersCompleted = 1;
      lowGame._startOrder(false);
      lowGame.orderBannerTimer = 0;

      const targetType = lowGame.order[lowGame.orderIndex];
      lowGame.catcherX = 180;
      lowGame.catcherTargetX = 180;
      lowGame.balls = [{
        type: targetType,
        x: 232,
        y: lowGame.catcherY - 62,
        vx: 0,
        vy: 140,
        radius: 22,
        traj: { points: [{ x: 232, y: 82 }, { x: 232, y: lowGame.catcherY }], landingX: 232, bounces: 0, flightTime: 2 },
        spawnTime: 0,
        rot: 0,
        bouncesSoFar: 0,
        isSuper: false,
        magnetProximity: 0,
        trail: [],
        guideRatio: 1.0
      }];
      lowGame._update(0.05);
      assert.equal(lowGame.balls.length, 1);
      assert.ok(lowGame.balls[0].x < 232, "low-DDA magnet pulls target ball toward catcher");
      assert.ok(lowGame.balls[0].magnetProximity > 0);
      lowGame._render(lowCanvas.getContext("2d"), 375, 667, 1500);

      // ハザード玉は磁場で引き寄せられない
      lowGame.balls = [{
        type: HAZARD_TYPE,
        x: 232,
        y: lowGame.catcherY - 62,
        vx: 0,
        vy: 140,
        radius: 22,
        traj: { points: [{ x: 232, y: 82 }, { x: 232, y: lowGame.catcherY }], landingX: 232, bounces: 0, flightTime: 2 },
        spawnTime: 0,
        rot: 0,
        bouncesSoFar: 0,
        isSuper: false,
        magnetProximity: 0,
        trail: [],
        guideRatio: 1.0
      }];
      lowGame._update(0.05);
      assert.equal(lowGame.balls[0].x, 232);
      assert.equal(lowGame.balls[0].magnetProximity, 0);
      lowGame.destroy();

      // 2. 7歳向け高DDA（skill >= 6.0）で2回反射スーパーオーブ覚醒＆★×2ボーナス検証
      const highMap = new Map();
      const highStorage = new StorageManager({
        getItem: (k) => highMap.get(k) ?? null,
        setItem: (k, v) => highMap.set(k, v)
      });
      highStorage.setActiveProfile("fox");
      highStorage.getGameStats("orbitCatch").skill = 7.0;

      let completedSummary = null;
      const highCanvas = createMockCanvas(375, 667);
      const highGame = new OrbitCatchGame(highCanvas, {
        storage: highStorage,
        synth,
        onComplete: (summary) => { completedSummary = summary; }
      });
      highGame.start();
      highGame.ordersCompleted = 2;
      highGame._startOrder(false);
      highGame.orderBannerTimer = 0;

      const highTarget = highGame.order[highGame.orderIndex];
      const bounds = { left: highGame.wallMargin + 22, right: 375 - highGame.wallMargin - 22 };

      // 1回反射のみの通常キャッチではスーパー発動しない
      highGame.balls = [{
        type: highTarget,
        x: highGame.catcherX,
        y: highGame.catcherY,
        vx: 0,
        vy: 150,
        radius: 22,
        traj: { points: [{ x: highGame.catcherX, y: 82 }, { x: highGame.catcherX, y: highGame.catcherY }], landingX: highGame.catcherX, bounces: 1, flightTime: 2 },
        spawnTime: 0,
        rot: 0,
        bouncesSoFar: 1,
        isSuper: false,
        magnetProximity: 0,
        trail: [],
        guideRatio: 0.4
      }];
      highGame._update(0.016);
      assert.equal(highGame.combo, 1);
      assert.equal(highGame.superCatchCount, 0);

      // 2つ目のシンボルで壁2回反射をシミュレート -> isSuper === true 覚醒 -> スーパーキャッチ
      const secondTarget = highGame.order[highGame.orderIndex];
      highGame.balls = [{
        type: secondTarget,
        x: bounds.left + 1,
        y: 200,
        vx: -200,
        vy: 120,
        radius: 22,
        traj: { points: [{ x: 180, y: 82 }, { x: bounds.left, y: 200 }, { x: bounds.right, y: 360 }, { x: 180, y: highGame.catcherY }], landingX: 180, bounces: 2, flightTime: 2 },
        spawnTime: 0,
        rot: 0,
        bouncesSoFar: 0,
        isSuper: false,
        magnetProximity: 0,
        trail: [{ x: bounds.left + 12, y: 192 }],
        guideRatio: 0.4
      }];
      // 1回目左壁反射
      highGame._update(0.02);
      assert.equal(highGame.balls[0].bouncesSoFar, 1);
      assert.equal(highGame.balls[0].isSuper, false);

      // 2回目右壁反射
      highGame.balls[0].x = bounds.right - 1;
      highGame.balls[0].vx = 200;
      highGame._update(0.02);
      assert.equal(highGame.balls[0].bouncesSoFar, 2);
      assert.equal(highGame.balls[0].isSuper, true);

      // 黄金スーパーオーブ描画が既存モックctxでエラーなく完走すること
      highGame._render(highCanvas.getContext("2d"), 375, 667, 2000);

      // キャッチで combo +2, superCatchCount === 1, starsEarned ボーナス加算
      const prevStars = highGame.starsEarned;
      highGame.balls[0].x = highGame.catcherX;
      highGame.balls[0].y = highGame.catcherY;
      highGame._update(0.016);
      assert.equal(highGame.combo, 3); // 1 + 2
      assert.equal(highGame.superCatchCount, 1);
      assert.ok(highGame.starsEarned >= prevStars + 1);

      highGame._finishSession();
      assert.ok(completedSummary);
      assert.equal(completedSummary.superCatchCount, 1);
      assert.ok(completedSummary.customMessage.includes("スーパーキャッチ"));
      highGame.destroy();
    } finally {
      globalThis.window = prevWindow;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
    }
  });

  it("positions paddle at h-124 with thumb control band at catcherY+56 and renders above-finger echo when touching paddle directly", () => {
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
      storage.setActiveProfile("chick");

      const canvas = createMockCanvas(375, 667);
      const synth = createMockSynth();
      const game = new OrbitCatchGame(canvas, { storage, synth });
      game.start();

      // 1. レイアウト高さ（catcherY = h - 124, trackY = catcherY + 56）と軌道予測の100%整合
      assert.equal(game.catcherY, 667 - 124); // 543
      assert.equal(game.trackY, game.catcherY + 56); // 599
      game.orderBannerTimer = 0;
      game._spawnBall();
      assert.equal(game.balls[0].traj.points[game.balls[0].traj.points.length - 1].y, game.catcherY);

      // 2. 下部サムハンドル帯（catcherY + 56）掴みで「指の56px上でパドルが1:1追従」
      game.catcherX = 180;
      game.catcherTargetX = 180;
      const thumbY = game.catcherY + 56;
      canvas.dispatch("pointerdown", 188, thumbY, 1);
      assert.equal(game.dragging, true);
      assert.equal(game.dragMode, "direct");
      assert.equal(game.activePointerY, thumbY);
      assert.ok(Math.abs(game.activePointerY - game.catcherY) > 46); // エコー不要な正規サム操作

      canvas.dispatch("pointermove", 245, thumbY + 4, 1);
      assert.equal(game.catcherTargetX, 245);
      // 描画パス完走（サムグリップレール＆テザービーム）
      const ctx = canvas.getContext("2d");
      game._render(ctx, 375, 667, 2000);
      canvas.dispatch("pointerup", 245, thumbY + 4, 1);
      assert.equal(game.activePointerY, null);

      // 3. パドル直上接触（|activePointerY - catcherY| <= 46）時は activePointerY - 58 にエコーパドルを描画
      const translates = [];
      const origTranslate = ctx.translate;
      ctx.translate = (tx, ty) => {
        translates.push({ tx, ty });
        origTranslate(tx, ty);
      };

      canvas.dispatch("pointerdown", 245, game.catcherY + 10, 2);
      assert.equal(game.dragMode, "direct");
      assert.equal(game.activePointerY, game.catcherY + 10);
      game._render(ctx, 375, 667, 2500);

      const expectedEchoY = Math.max(96, (game.catcherY + 10) - 58);
      assert.ok(
        translates.some((pt) => Math.abs(pt.ty - expectedEchoY) < 1e-6),
        `expected above-finger echo translate at y=${expectedEchoY}`
      );
      canvas.dispatch("pointerup", 245, game.catcherY + 10, 2);

      // 4. 物理キャッチ判定は依然として catcherY 基準で 1px のズレなく動作する
      game.catcherX = 245;
      game.catcherTargetX = 245;
      game.balls = [{
        type: game.order[game.orderIndex],
        x: 245,
        y: game.catcherY,
        vx: 0,
        vy: 150,
        radius: 22,
        traj: { points: [{ x: 245, y: 82 }, { x: 245, y: game.catcherY }], landingX: 245, bounces: 0, flightTime: 2 },
        spawnTime: 0,
        rot: 0,
        bouncesSoFar: 0,
        isSuper: false,
        magnetProximity: 0,
        trail: [],
        guideRatio: 1.0
      }];
      game._update(0.016);
      assert.equal(game.sessionHits, 1);

      game.destroy();
    } finally {
      globalThis.window = prevWindow;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
    }
  });
});
