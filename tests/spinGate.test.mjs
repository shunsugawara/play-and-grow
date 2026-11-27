import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  SHAPES,
  rotateCellsCW,
  cellsSignature,
  isOrientationMatch,
  evaluateGatePass,
  createGateSpec
} from "../js/games/spinGateLogic.js";
import { getSpinGateParams } from "../js/core/dda.js";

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
});
