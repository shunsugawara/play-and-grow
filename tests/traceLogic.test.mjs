import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  resamplePolyline,
  evaluateStrokeTrace,
  toPoints
} from "../js/games/traceLogic.js";
import { HIRAGANA_GLYPHS, KANJI_GLYPHS } from "../js/games/glyphData.js";
import { getTraceRhythmParams } from "../js/core/dda.js";

describe("TraceRhythm Logic & Glyph Data", () => {
  it("resamples polylines to exact point counts preserving endpoints", () => {
    const line = toPoints([[0.1, 0.5], [0.9, 0.5]]);
    const res = resamplePolyline(line, 20);
    assert.equal(res.length, 20);
    assert.equal(res[0].x, 0.1);
    assert.equal(res[19].x, 0.9);
  });

  it("accepts correct stroke direction and rejects reverse stroke", () => {
    const tpl = toPoints([[0.2, 0.3], [0.5, 0.3], [0.8, 0.3]]);
    const forwardUser = resamplePolyline(tpl, 18);
    const reverseUser = forwardUser.slice().reverse();

    const okPerfect = evaluateStrokeTrace(tpl, forwardUser, { tolerance: 0.16, beatPhase: 0.05 });
    assert.equal(okPerfect.hit, true);
    assert.equal(okPerfect.grade, "perfect");

    const okGood = evaluateStrokeTrace(tpl, forwardUser, { tolerance: 0.16, beatPhase: 0.5 });
    assert.equal(okGood.hit, true);
    assert.equal(okGood.grade, "good");

    const rev = evaluateStrokeTrace(tpl, reverseUser, { tolerance: 0.16, beatPhase: 0.05 });
    assert.equal(rev.hit, false);
    assert.equal(rev.reason, "reverse");
  });

  it("rejects shortcut across a corner stroke (e.g. く)", () => {
    const ku = toPoints(HIRAGANA_GLYPHS.find((g) => g.char === "く").strokes[0]);
    // 始点から終点へ真っ直ぐ繋いで角を無視した場合
    const shortcut = resamplePolyline([ku[0], ku[ku.length - 1]], 16);
    const res = evaluateStrokeTrace(ku, shortcut, { tolerance: 0.14 });
    assert.equal(res.hit, false);
  });

  it("validates all hiragana and kanji glyph stroke coordinates are within [0, 1]", () => {
    const all = [...HIRAGANA_GLYPHS, ...KANJI_GLYPHS];
    assert.ok(HIRAGANA_GLYPHS.length >= 16);
    assert.ok(KANJI_GLYPHS.length >= 20);

    for (const g of all) {
      assert.ok(g.char && g.reading && g.emoji, `missing metadata for ${g.char}`);
      assert.ok(Array.isArray(g.strokes) && g.strokes.length >= 1, `missing strokes for ${g.char}`);
      for (const stroke of g.strokes) {
        assert.ok(stroke.length >= 2, `stroke needs >=2 points in ${g.char}`);
        for (const [x, y] of stroke) {
          assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1, `out of bounds (${x},${y}) in ${g.char}`);
        }
        // 全文字・全画が順方向になぞって100%合格することを確認
        const pts = toPoints(stroke);
        const resampled = resamplePolyline(pts, 22);
        const fwd = evaluateStrokeTrace(pts, resampled, { tolerance: 0.14 });
        assert.equal(fwd.hit, true, `forward trace should pass for ${g.char}`);
      }
    }
  });

  it("maps DDA skill monotonically for trace rhythm games", () => {
    const low = getTraceRhythmParams(1.0);
    const high = getTraceRhythmParams(9.0);
    assert.ok(high.bpm > low.bpm);
    assert.ok(low.tolerance > high.tolerance);
    assert.equal(low.maxTier, 1);
    assert.equal(high.maxTier, 2);
    assert.equal(low.ghostGuide, false);
    assert.equal(high.ghostGuide, true);
  });
});
