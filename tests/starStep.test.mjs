import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  rotateCellCW,
  transformSequence,
  generateStarSequence,
  evaluateStarTap,
  cellKey
} from "../js/games/starStepLogic.js";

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

  it("evaluates perfect, good, and miss taps accurately", () => {
    const target = { r: 1, c: 1 };
    assert.equal(evaluateStarTap(target, { r: 1, c: 1 }, 0.05).grade, "perfect");
    assert.equal(evaluateStarTap(target, { r: 1, c: 1 }, 0.92).grade, "perfect");
    assert.equal(evaluateStarTap(target, { r: 1, c: 1 }, 0.5).grade, "good");
    assert.equal(evaluateStarTap(target, { r: 0, c: 0 }, 0.0).grade, "miss");
  });
});
