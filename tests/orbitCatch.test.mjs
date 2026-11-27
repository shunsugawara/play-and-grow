import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeTrajectory,
  createOrder,
  evaluateBallCatch,
  evaluateBallPass,
  HAZARD_TYPE
} from "../js/games/orbitCatchLogic.js";

describe("OrbitCatch Logic", () => {
  it("computes straight and reflected wall trajectories accurately", () => {
    const bounds = { left: 20, right: 220 };
    // 真下に落下（0回反射）
    const straight = computeTrajectory(120, 50, 0, 100, bounds, 350);
    assert.equal(straight.bounces, 0);
    assert.equal(straight.landingX, 120);
    assert.equal(straight.points[straight.points.length - 1].y, 350);

    // 右壁に1回反射する軌道: startX=120 -> wall=220 (dx=100, dt=1s, y=150), 残り2sで左へ200進みx=20へ
    const bounced = computeTrajectory(120, 50, 100, 100, bounds, 350);
    assert.equal(bounced.bounces, 1);
    assert.equal(bounced.points[1].x, 220);
    assert.equal(Math.round(bounced.landingX), 20);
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
