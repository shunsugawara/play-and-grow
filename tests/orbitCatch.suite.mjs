import {
  ORBIT_SYMBOLS,
  getSymbolMeta,
  computeTrajectory,
  createLaunchVelocity,
  sliceTrajectoryFromBall,
  isBallInCatchZone,
  createOrder,
  evaluateBallCatch,
  evaluateBallPass,
  getMagnetAssistConfig,
  computeMagneticPull,
  selectDesiredBounces,
  isSuperCatch,
  computeOrbitCatchStars,
  HAZARD_TYPE
} from "../js/games/orbitCatchLogic.js";

export function registerOrbitCatchTests({ describe, it, assert }) {
  describe("OrbitCatch Logic", () => {
    it("resolves orbit symbol metadata with safe fallback", () => {
      assert.equal(ORBIT_SYMBOLS.length, 3);
      for (const s of ORBIT_SYMBOLS) {
        assert.equal(getSymbolMeta(s.id).id, s.id);
      }
      assert.equal(getSymbolMeta("unknown").id, ORBIT_SYMBOLS[0].id);
    });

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

      const atStart = sliceTrajectoryFromBall(traj, 180, 82, 0.62, 110);
      assert.equal(atStart.points[0].y, 82);
      assert.ok(atStart.remainingRatio > 0.99);
      assert.ok(atStart.points.every((p) => p.y >= 82));

      const midY = (firstBounceY + secondBounceY) / 2;
      const afterFirstBounce = sliceTrajectoryFromBall(traj, 180, midY, 0.4, 110);
      assert.ok(Math.abs(afterFirstBounce.points[0].y - midY) < 1e-6);
      assert.ok(afterFirstBounce.points.every((p) => p.y >= midY - 1e-6));
      assert.ok(afterFirstBounce.bouncePoints.every((bp) => bp.y > midY));
      assert.ok(afterFirstBounce.remainingRatio < atStart.remainingRatio);

      const nearLandingY = 589 - 40;
      const nearEnd = sliceTrajectoryFromBall(traj, 180, nearLandingY, 0.22, 110);
      assert.equal(nearEnd.bouncePoints.length, 0);
      assert.equal(nearEnd.points[nearEnd.points.length - 1].y, 589);

      const pastEnd = sliceTrajectoryFromBall(traj, 180, 595, 0.5, 110);
      assert.equal(pastEnd.points.length, 0);
      assert.equal(pastEnd.remainingRatio, 0);
    });

    it("applies asymmetric hitboxes (lenient for expected target, strict for hazard/wrong order)", () => {
      const order = ["star", "gem"];
      const base = { ballY: 500, ballRadius: 22, catcherX: 180, catcherY: 500, catcherWidth: 80, order, orderIndex: 0 };

      const edgeX = 180 + 51;
      assert.equal(isBallInCatchZone({ ...base, ballX: edgeX, ballType: "star" }), true);
      assert.equal(isBallInCatchZone({ ...base, ballX: edgeX, ballType: HAZARD_TYPE }), false);
      assert.equal(isBallInCatchZone({ ...base, ballX: edgeX, ballType: "gem" }), false);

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

    it("computes low-DDA magnetic assist config and pulls ONLY expected target balls within zone", () => {
      const chickCfg = getMagnetAssistConfig(1.5, false, false);
      assert.ok(chickCfg.strength > 0.5 && chickCfg.strength < 0.65);
      assert.ok(chickCfg.rangeY > 68 && chickCfg.rangeXPad > 24 && chickCfg.pullSpeed > 0);

      const highCfg = getMagnetAssistConfig(4.5, false, false);
      assert.equal(highCfg.strength, 0);

      const onboardingCfg = getMagnetAssistConfig(6.0, true, false);
      assert.ok(onboardingCfg.strength >= 0.75);

      const safetyCfg = getMagnetAssistConfig(6.0, false, true);
      assert.ok(safetyCfg.strength >= 0.75);

      const order = ["star", "gem"];
      const bounds = { left: 40, right: 335 };
      const common = {
        ballY: 460,
        catcherX: 180,
        catcherY: 500,
        catcherWidth: 90,
        order,
        orderIndex: 0,
        bounds,
        strength: chickCfg.strength,
        dt: 0.05
      };

      const targetPull = computeMagneticPull({ ...common, ballX: 235, ballType: "star" });
      assert.equal(targetPull.pulled, true);
      assert.ok(targetPull.dx < 0);
      assert.ok(targetPull.ballX < 235 && targetPull.ballX >= 180);
      assert.ok(targetPull.proximity > 0 && targetPull.proximity <= 1);

      const hazardPull = computeMagneticPull({ ...common, ballX: 235, ballType: HAZARD_TYPE });
      assert.equal(hazardPull.pulled, false);
      assert.equal(hazardPull.dx, 0);
      assert.equal(hazardPull.ballX, 235);
      assert.equal(hazardPull.proximity, 0);

      const wrongOrderPull = computeMagneticPull({ ...common, ballX: 235, ballType: "gem" });
      assert.equal(wrongOrderPull.pulled, false);
      assert.equal(wrongOrderPull.dx, 0);
      assert.equal(wrongOrderPull.ballX, 235);
      assert.equal(wrongOrderPull.proximity, 0);

      const clampedPull = computeMagneticPull({ ...common, catcherX: 20, ballX: 42, ballType: "star" });
      assert.equal(clampedPull.pulled, true);
      assert.ok(clampedPull.ballX >= bounds.left);

      const highBallPull = computeMagneticPull({ ...common, ballX: 220, ballY: 300, ballType: "star" });
      assert.equal(highBallPull.pulled, false);
    });

    it("selects 2-bounce trajectories at 50% on high DDA, detects super catch, and rewards stars", () => {
      assert.equal(selectDesiredBounces(2, true, true, () => 0.99), 1);
      assert.equal(selectDesiredBounces(0, false, true, () => 0.1), 0);
      assert.equal(selectDesiredBounces(1, false, true, () => 0.4), 1);
      assert.equal(selectDesiredBounces(1, false, true, () => 0.6), 0);

      assert.equal(selectDesiredBounces(2, false, true, () => 0.0), 2);
      assert.equal(selectDesiredBounces(2, false, true, () => 0.49), 2);
      assert.equal(selectDesiredBounces(2, false, true, () => 0.50), 1);
      assert.equal(selectDesiredBounces(2, false, true, () => 0.84), 1);
      assert.equal(selectDesiredBounces(2, false, true, () => 0.85), 0);

      const order = ["star", "gem", "moon"];
      assert.equal(isSuperCatch("star", order, 0, 2), true);
      assert.equal(isSuperCatch("star", order, 0, 3), true);
      assert.equal(isSuperCatch("star", order, 0, 1), false);
      assert.equal(isSuperCatch("star", order, 0, 0), false);
      assert.equal(isSuperCatch("gem", order, 0, 2), false);
      assert.equal(isSuperCatch(HAZARD_TYPE, order, 0, 2), false);

      assert.equal(computeOrbitCatchStars(2, 0), 1);
      assert.equal(computeOrbitCatchStars(2, 1), 2);
      assert.equal(computeOrbitCatchStars(5, 2), 3);
    });
  });
}
