import {
  SHAPES,
  SPINGATE_BASE_RADIUS,
  getShapeById,
  normalizeCells,
  rotateCellsCW,
  cellsSignature,
  isOrientationMatch,
  getCellsBounds,
  evaluateGatePass,
  createGateSpec,
  computeSpinGateLayout,
  computeControlButtons,
  hitTestControlButton,
  computeCurtainBounds,
  isGateConcealedByCurtain
} from "../js/games/spinGateLogic.js";
import { getSpinGateParams } from "../js/core/dda.js";

export function registerSpinGateTests({ describe, it, assert }) {
  describe("SpinGate Logic", () => {
    it("returns every polyomino to its original signature after 4 CW rotations and computes bounds", () => {
      for (const shape of SHAPES) {
        assert.equal(getShapeById(shape.id).id, shape.id);
        const orig = cellsSignature(shape.cells);
        const rot4 = cellsSignature(rotateCellsCW(shape.cells, 4));
        assert.equal(rot4, orig, `shape ${shape.id} should match after 360deg rotation`);
      }
      assert.equal(getShapeById("nonexistent").id, SHAPES[0].id);

      const shifted = normalizeCells([[2, 3], [3, 3], [2, 4]]);
      assert.deepEqual(shifted, [[0, 0], [1, 0], [0, 1]]);
      const bounds = getCellsBounds([[0, 0], [0, 1], [0, 2], [1, 2]]);
      assert.equal(bounds.width, 2);
      assert.equal(bounds.height, 3);
    });

    it("treats symmetric orientations as visually equivalent", () => {
      assert.equal(isOrientationMatch("bar2", 0, 2), true);
      assert.equal(isOrientationMatch("bar2", 1, 3), true);
      assert.equal(isOrientationMatch("bar2", 0, 1), false);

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
      const params3 = getSpinGateParams(4.5);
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

    it("keeps >=16px vertical clearance on 375x600 even at scale 1.18, handles compact height, and aligns control hitboxes 100%", () => {
      const layout = computeSpinGateLayout(375, 600);
      const buttons = computeControlButtons(375, layout.controlBarY);
      const btnTop = buttons[0].top;

      const maxPedestalBottom = layout.pieceY + SPINGATE_BASE_RADIUS * 1.18;
      const maxShapeBottom = layout.pieceY + (3 * 24 * 0.5) * 1.18;
      assert.ok(layout.laneBottom - maxPedestalBottom >= 16, "scaled pedestal must leave >=16px above laneBottom");
      assert.ok(layout.laneBottom - maxShapeBottom >= 16, "scaled 3x2 piece must leave >=16px above laneBottom");
      assert.ok(btnTop - layout.laneBottom >= 16, "control bar top must leave >=16px below laneBottom");
      assert.ok(btnTop - maxPedestalBottom >= 16, "control bar top must leave >=16px below scaled pedestal");

      const fingerBottom = (layout.pieceY - 34) + 16 + 5;
      assert.ok(layout.laneBottom - fingerBottom >= 16);
      assert.ok(btnTop - fingerBottom >= 16);

      // 極小高さ (200x200) でも上下逆転せず収まる
      const tiny = computeSpinGateLayout(200, 200);
      assert.ok(tiny.pieceY < tiny.laneBottom && tiny.laneBottom < tiny.controlBarY);
      assert.ok(tiny.btnHeight >= 36);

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
      const effectiveOpaqueBand = bounds.height * 0.70;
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

      assert.equal(isGateConcealedByCurtain({
        gateY: midY,
        curtainOpacity: 0,
        curtainTop: bounds.top,
        curtainBottom: bounds.bottom
      }), false);
    });
  });
}
