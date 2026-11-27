import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  updateDDAState,
  getStarStepParams,
  getSpinGateParams,
  getOrbitCatchParams,
  computeDomainScores,
  SKILL_MIN,
  SKILL_MAX
} from "../js/core/dda.js";

describe("DDA Algorithm", () => {
  it("increases skill on fast success and rewards speed", () => {
    const base = { skill: 3.0, streak: 0, missStreak: 0, hits: 0, misses: 0, avgReactionMs: 0, bestCombo: 0 };
    const fast = updateDDAState(base, { success: true, reactionMs: 500, targetMs: 1500 });
    const slow = updateDDAState(base, { success: true, reactionMs: 1500, targetMs: 1500 });

    assert.ok(fast.skill > slow.skill, "faster reaction should increase skill more");
    assert.ok(slow.skill > base.skill, "success should still increase skill");
    assert.equal(fast.streak, 1);
    assert.equal(fast.missStreak, 0);
    assert.equal(fast.safetyTriggered, false);
  });

  it("decreases skill faster than it increases and triggers safety drop on 3 misses", () => {
    let s = { skill: 5.0, streak: 2, missStreak: 0, hits: 5, misses: 0, avgReactionMs: 1000, bestCombo: 2 };
    const m1 = updateDDAState(s, { success: false });
    assert.equal(m1.streak, 0);
    assert.equal(m1.missStreak, 1);
    assert.equal(m1.safetyTriggered, false);
    assert.ok(m1.skill < 5.0);

    const m2 = updateDDAState(m1, { success: false });
    assert.equal(m2.missStreak, 2);
    assert.equal(m2.safetyTriggered, false);

    const m3 = updateDDAState(m2, { success: false });
    assert.equal(m3.missStreak, 3);
    assert.equal(m3.safetyTriggered, true);
    assert.ok(m2.skill - m3.skill > m1.skill - m2.skill, "3rd consecutive miss triggers extra safety drop");
  });

  it("clamps skill strictly within [SKILL_MIN, SKILL_MAX]", () => {
    const low = updateDDAState({ skill: 0.1, missStreak: 2 }, { success: false });
    assert.equal(low.skill, SKILL_MIN);

    const high = updateDDAState({ skill: 9.95, streak: 4 }, { success: true, reactionMs: 300, targetMs: 1500 });
    assert.equal(high.skill, SKILL_MAX);
  });

  it("maps skill monotonically to game parameters across all 3 games", () => {
    const ssLow = getStarStepParams(1.0);
    const ssHigh = getStarStepParams(9.0);
    assert.equal(ssLow.gridSize, 3);
    assert.equal(ssHigh.gridSize, 4);
    assert.ok(ssHigh.sequenceLength > ssLow.sequenceLength);
    assert.ok(ssHigh.bpm > ssLow.bpm);
    assert.equal(ssLow.rotateTwist, false);
    assert.equal(ssHigh.rotateTwist, true);

    const sgLow = getSpinGateParams(1.5);
    const sgHigh = getSpinGateParams(8.5);
    assert.equal(sgLow.lanes, 2);
    assert.equal(sgHigh.lanes, 3);
    assert.equal(sgLow.curtainOpacity, 0);
    assert.ok(sgHigh.curtainOpacity > 0.5);
    assert.ok(sgHigh.fallSpeed > sgLow.fallSpeed);

    const ocLow = getOrbitCatchParams(1.0);
    const ocHigh = getOrbitCatchParams(9.0);
    assert.equal(ocLow.maxBounces, 0);
    assert.equal(ocHigh.maxBounces, 2);
    assert.ok(ocLow.guideRatio > ocHigh.guideRatio);
    assert.ok(ocHigh.orderLength > ocLow.orderLength);
  });

  it("computes domain scores in [0, 100]", () => {
    const scores = computeDomainScores({
      starStep: { skill: 5.0 },
      spinGate: { skill: 6.0 },
      orbitCatch: { skill: 4.0 }
    });
    assert.ok(scores.spatial >= 0 && scores.spatial <= 100);
    assert.ok(scores.workingMemory >= 0 && scores.workingMemory <= 100);
    assert.equal(scores.spatial, 51);
    assert.equal(scores.workingMemory, 50);
  });
});
