import {
  TRACE_SAMPLE_COUNT,
  CORNER_COS_THRESHOLD,
  polylineLength,
  extractStrokeCorners,
  resamplePolyline,
  smoothPolyline,
  prepareStrokeTemplate,
  isAccidentalTouch,
  detectEarlyTraceMistake,
  advanceTraceProgressAlongSegment,
  evaluateStrokeTrace,
  canAutoCompleteTrace,
  computeEffectiveReactionMs,
  selectTraceDeck,
  buildStrokeDemoTimeline,
  sampleStrokeDemoTimeline,
  toPoints
} from "../js/games/traceLogic.js";
import {
  HIRAGANA_GLYPHS,
  KANJI_GLYPHS,
  STROKE_END_TYPES,
  getStrokeEndType
} from "../js/games/glyphData.js";
import { getTraceRhythmParams } from "../js/core/dda.js";

export function registerTraceLogicTests({ describe, it, assert }) {
  describe("TraceRhythm Logic & Glyph Data", () => {
    it("resamples polylines to exact point counts preserving endpoints", () => {
      const line = toPoints([[0.1, 0.5], [0.9, 0.5]]);
      const res = resamplePolyline(line, 20);
      assert.equal(res.length, 20);
      assert.equal(res[0].x, 0.1);
      assert.equal(res[19].x, 0.9);
      assert.equal(TRACE_SAMPLE_COUNT, 22);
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
      const shortcut = resamplePolyline([ku[0], ku[ku.length - 1]], 16);
      const res = evaluateStrokeTrace(ku, shortcut, { tolerance: 0.14 });
      assert.equal(res.hit, false);
    });

    it("smooths curved strokes within [0, 1] while preserving endpoints and corners across all 91 glyphs", () => {
      const no = toPoints(HIRAGANA_GLYPHS.find((g) => g.char === "の").strokes[0]);
      const smoothed = smoothPolyline(no, { subdivisions: 5 });
      assert.ok(smoothed.length > no.length);
      assert.equal(smoothed[0].x, no[0].x);
      assert.equal(smoothed[0].y, no[0].y);
      assert.equal(smoothed[smoothed.length - 1].x, no[no.length - 1].x);
      assert.equal(smoothed[smoothed.length - 1].y, no[no.length - 1].y);

      const yama2 = toPoints(KANJI_GLYPHS.find((g) => g.char === "山").strokes[1]);
      const yamaSmooth = smoothPolyline(yama2, { subdivisions: 4 });
      const hasCorner = yamaSmooth.some((p) => Math.abs(p.x - 0.22) < 1e-6 && Math.abs(p.y - 0.78) < 1e-6);
      assert.equal(hasCorner, true);

      // 全91文字×全画で smoothPolyline の折れ点保持・端点保存・[0,1]収容を検証
      const allGlyphs = [...HIRAGANA_GLYPHS, ...KANJI_GLYPHS];
      assert.equal(allGlyphs.length, 91);
      for (const g of allGlyphs) {
        for (let sIdx = 0; sIdx < g.strokes.length; sIdx++) {
          const pts = toPoints(g.strokes[sIdx]);
          const corners = extractStrokeCorners(pts, CORNER_COS_THRESHOLD);
          const sm = smoothPolyline(pts, { subdivisions: 5 });
          assert.ok(Math.abs(sm[0].x - pts[0].x) < 1e-6, `${g.char}#${sIdx + 1} start x`);
          assert.ok(Math.abs(sm[0].y - pts[0].y) < 1e-6, `${g.char}#${sIdx + 1} start y`);
          assert.ok(Math.abs(sm[sm.length - 1].x - pts[pts.length - 1].x) < 1e-6, `${g.char}#${sIdx + 1} end x`);
          assert.ok(Math.abs(sm[sm.length - 1].y - pts[pts.length - 1].y) < 1e-6, `${g.char}#${sIdx + 1} end y`);
          for (const pt of sm) {
            assert.ok(pt.x >= 0 && pt.x <= 1 && pt.y >= 0 && pt.y <= 1, `out of [0,1] in ${g.char}#${sIdx + 1}`);
          }
          for (const c of corners) {
            const preserved = sm.some((p) => Math.abs(p.x - c.x) < 1e-6 && Math.abs(p.y - c.y) < 1e-6);
            assert.equal(preserved, true, `corner (${c.x},${c.y}) lost in ${g.char}#${sIdx + 1}`);
          }
        }
      }
    });

    it("validates all hiragana and kanji glyph stroke coordinates, endTypes, lengths, and forward trace", () => {
      const all = [...HIRAGANA_GLYPHS, ...KANJI_GLYPHS];
      assert.ok(HIRAGANA_GLYPHS.length >= 30, `expected >= 30 hiragana glyphs, got ${HIRAGANA_GLYPHS.length}`);
      assert.equal(HIRAGANA_GLYPHS.length, 42);
      assert.equal(
        new Set(HIRAGANA_GLYPHS.map((g) => g.char)).size,
        HIRAGANA_GLYPHS.length,
        "HIRAGANA_GLYPHS must not contain duplicate characters"
      );
      const tier1Count = HIRAGANA_GLYPHS.filter((g) => g.tier === 1).length;
      const tier2Count = HIRAGANA_GLYPHS.filter((g) => g.tier === 2).length;
      assert.ok(tier1Count >= 19, `expected >= 19 Tier 1 hiragana glyphs, got ${tier1Count}`);
      assert.ok(tier2Count >= 20, `expected >= 20 Tier 2 hiragana glyphs, got ${tier2Count}`);

      assert.ok(KANJI_GLYPHS.length >= 36, `expected >= 36 kanji glyphs, got ${KANJI_GLYPHS.length}`);
      assert.equal(KANJI_GLYPHS.length, 49);
      assert.equal(
        new Set(KANJI_GLYPHS.map((g) => g.char)).size,
        KANJI_GLYPHS.length,
        "KANJI_GLYPHS must not contain duplicate characters"
      );
      const kanjiTier1Count = KANJI_GLYPHS.filter((g) => g.tier === 1).length;
      const kanjiTier2Count = KANJI_GLYPHS.filter((g) => g.tier === 2).length;
      assert.equal(kanjiTier1Count, 17, `expected 17 Tier 1 kanji glyphs, got ${kanjiTier1Count}`);
      assert.equal(kanjiTier2Count, 32, `expected 32 Tier 2 kanji glyphs, got ${kanjiTier2Count}`);

      const byChar = new Map(HIRAGANA_GLYPHS.map((g) => [g.char, g]));
      assert.equal(byChar.get("し")?.emoji, "🦌");
      assert.equal(byChar.get("ら")?.emoji, "🦁");
      assert.equal(byChar.get("の")?.emoji, "📓");
      assert.equal(byChar.get("ち")?.emoji, "🌍");
      assert.equal(byChar.get("ん")?.emoji, "🍞");
      assert.equal(byChar.get("ん")?.word, "ぱん");

      for (const g of HIRAGANA_GLYPHS) {
        assert.ok(typeof g.word === "string" && g.word.length >= 1, `missing word metadata for ${g.char}`);
      }

      for (const g of all) {
        assert.ok(g.char && g.reading && g.emoji, `missing metadata for ${g.char}`);
        assert.ok(Array.isArray(g.strokes) && g.strokes.length >= 1, `missing strokes for ${g.char}`);
        assert.ok(
          Array.isArray(g.endTypes) && g.endTypes.length === g.strokes.length,
          `endTypes length mismatch for ${g.char}`
        );
        g.endTypes.forEach((et, idx) => {
          assert.ok(STROKE_END_TYPES.includes(et), `invalid endType ${et} in ${g.char}`);
          assert.equal(getStrokeEndType(g, idx), et);
        });

        for (const stroke of g.strokes) {
          assert.ok(stroke.length >= 2, `stroke needs >=2 points in ${g.char}`);
          for (const [x, y] of stroke) {
            assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1, `out of bounds (${x},${y}) in ${g.char}`);
          }
          const pts = toPoints(stroke);
          const len = polylineLength(pts);
          assert.ok(len >= 0.08, `stroke too short (${len.toFixed(3)}) in ${g.char}`);

          const { resampled } = prepareStrokeTemplate(pts, TRACE_SAMPLE_COUNT, 5);
          assert.equal(resampled.length, TRACE_SAMPLE_COUNT);
          const fwd = evaluateStrokeTrace(pts, resampled, {
            resampledTemplate: resampled,
            tolerance: 0.14
          });
          assert.equal(fwd.hit, true, `forward trace should pass for ${g.char}`);
        }
      }
    });

    it("handles short dot strokes, smooth loops, sharp corners, and self-intersecting strokes accurately", () => {
      const byChar = new Map(HIRAGANA_GLYPHS.map((g) => [g.char, g]));

      const dotStrokes = [
        ["お", 2], ["な", 2], ["ふ", 0], ["ふ", 2], ["ふ", 3], ["む", 2], ["や", 1], ["ら", 0], ["う", 0], ["え", 0]
      ];
      for (const [ch, idx] of dotStrokes) {
        const pts = toPoints(byChar.get(ch).strokes[idx]);
        assert.ok(polylineLength(pts) >= 0.10, `dot stroke ${ch}#${idx + 1} should have length >= 0.10`);
        const mid = { x: (pts[0].x + pts[pts.length - 1].x) / 2, y: (pts[0].y + pts[pts.length - 1].y) / 2 };
        const fastSwipe = [pts[0], mid, pts[pts.length - 1]];
        const res = evaluateStrokeTrace(pts, fastSwipe, { tolerance: 0.14 });
        assert.equal(res.hit, true, `fast 3-point dot swipe should pass for ${ch}#${idx + 1}`);
      }

      const smoothLoopStrokes = [
        ["お", 1], ["な", 3], ["ぬ", 1], ["は", 2], ["ほ", 3], ["ま", 2], ["む", 1], ["め", 1], ["よ", 1], ["す", 1], ["あ", 2], ["の", 0]
      ];
      for (const [ch, idx] of smoothLoopStrokes) {
        const pts = toPoints(byChar.get(ch).strokes[idx]);
        const corners = extractStrokeCorners(pts, CORNER_COS_THRESHOLD);
        assert.equal(corners.length, 0, `smooth loop ${ch}#${idx + 1} should have 0 unintended corners`);
        const { resampled } = prepareStrokeTemplate(pts, TRACE_SAMPLE_COUNT, 5);
        const fwd = evaluateStrokeTrace(pts, resampled, { resampledTemplate: resampled, tolerance: 0.14 });
        assert.equal(fwd.hit, true, `loop stroke ${ch}#${idx + 1} should pass forward trace`);
      }

      const cornerStrokes = [
        ["え", 1], ["そ", 0], ["ひ", 0], ["る", 0], ["ろ", 0], ["わ", 1], ["ね", 1], ["れ", 1], ["ん", 0]
      ];
      for (const [ch, idx] of cornerStrokes) {
        const pts = toPoints(byChar.get(ch).strokes[idx]);
        const corners = extractStrokeCorners(pts, CORNER_COS_THRESHOLD);
        assert.ok(corners.length >= 1, `corner stroke ${ch}#${idx + 1} must retain sharp corner(s)`);
        const smoothed = smoothPolyline(pts, { subdivisions: 5 });
        for (const c of corners) {
          const preserved = smoothed.some((p) => Math.abs(p.x - c.x) < 1e-6 && Math.abs(p.y - c.y) < 1e-6);
          assert.equal(preserved, true, `corner (${c.x},${c.y}) in ${ch}#${idx + 1} should be preserved`);
        }
      }

      const ha3 = toPoints(byChar.get("は").strokes[2]);
      const ha3Shortcut = resamplePolyline([ha3[0], { x: 0.66, y: 0.80 }], 16);
      const shortcutRes = evaluateStrokeTrace(ha3, ha3Shortcut, { tolerance: 0.14 });
      assert.equal(shortcutRes.hit, false, "skipping the loop in は#3 should not pass");
    });

    it("validates MEXT kanji stroke orders, dot lengths, corner/curve separation, reverse rejection, and ReadHop coverage", () => {
      const byKanji = new Map(KANJI_GLYPHS.map((g) => [g.char, g]));

      const requiredKanji = [
        "七", "八", "九", "千", "力",
        "四", "五", "六", "百", "左", "右",
        "石", "竹", "花", "林", "空", "雨", "天",
        "犬", "虫", "目", "耳", "手", "足",
        "白", "赤", "青", "王", "玉"
      ];
      for (const ch of requiredKanji) {
        assert.ok(byKanji.has(ch), `KANJI_GLYPHS must include ${ch}`);
      }

      const hidari = byKanji.get("左");
      assert.equal(hidari.strokes.length, 5);
      assert.equal(hidari.endTypes[0], "stop");
      assert.equal(hidari.endTypes[1], "sweep");
      assert.ok(hidari.strokes[0][0][0] < 0.25 && hidari.strokes[0][1][0] > 0.75, "左#1 must be horizontal");
      assert.ok(hidari.strokes[1][0][1] < 0.22 && hidari.strokes[1][hidari.strokes[1].length - 1][0] < 0.25, "左#2 must be left sweep");

      const migi = byKanji.get("右");
      assert.equal(migi.strokes.length, 5);
      assert.equal(migi.endTypes[0], "sweep");
      assert.equal(migi.endTypes[1], "stop");
      assert.ok(migi.strokes[0][0][1] < 0.22 && migi.strokes[0][migi.strokes[0].length - 1][0] < 0.25, "右#1 must be left sweep");
      assert.ok(migi.strokes[1][0][0] < 0.25 && migi.strokes[1][1][0] > 0.75, "右#2 must be horizontal");

      const kyu = byKanji.get("九");
      assert.equal(kyu.strokes.length, 2);
      assert.deepEqual(kyu.endTypes, ["sweep", "hook"]);
      assert.ok(kyu.strokes[0][0][1] < 0.22 && kyu.strokes[0][kyu.strokes[0].length - 1][0] < 0.25, "九#1 must be left sweep");

      const chikara = byKanji.get("力");
      assert.equal(chikara.strokes.length, 2);
      assert.deepEqual(chikara.endTypes, ["hook", "sweep"]);
      assert.ok(chikara.strokes[0][0][0] < 0.25 && chikara.strokes[0][1][0] > 0.70, "力#1 must start with horizontal");

      for (const ch of ["王", "玉"]) {
        const g = byKanji.get(ch);
        assert.ok(g.strokes[0][0][1] < 0.30 && g.strokes[0][1][0] > 0.70, `${ch}#1 must be top horizontal`);
        assert.ok(Math.abs(g.strokes[1][0][1] - 0.50) < 0.08 && g.strokes[1][1][0] > 0.65, `${ch}#2 must be middle horizontal`);
        assert.ok(Math.abs(g.strokes[2][0][0] - 0.50) < 0.06 && g.strokes[2][1][1] > 0.75, `${ch}#3 must be center vertical`);
        assert.ok(g.strokes[3][0][1] > 0.75 && g.strokes[3][1][0] > 0.75, `${ch}#4 must be bottom horizontal`);
      }
      assert.equal(byKanji.get("玉").strokes.length, 5);

      const yon = byKanji.get("四");
      assert.equal(yon.strokes.length, 5);
      assert.deepEqual(yon.endTypes, ["stop", "stop", "sweep", "stop", "stop"]);
      assert.ok(yon.strokes[0][0][0] < 0.25 && yon.strokes[0][1][1] > 0.75, "四#1 must be left vertical");

      const mimi = byKanji.get("耳");
      assert.equal(mimi.strokes.length, 6);
      assert.ok(mimi.strokes[5][0][0] > 0.65 && mimi.strokes[5][0][1] < 0.25 && mimi.strokes[5][1][1] > 0.80, "耳#6 must be right vertical");

      const kanjiDotStrokes = [
        ["六", 0], ["玉", 4], ["犬", 3], ["虫", 5],
        ["雨", 4], ["雨", 5], ["雨", 6], ["雨", 7],
        ["空", 0], ["空", 1], ["林", 3], ["赤", 5], ["赤", 6]
      ];
      for (const [ch, idx] of kanjiDotStrokes) {
        const pts = toPoints(byKanji.get(ch).strokes[idx]);
        assert.ok(polylineLength(pts) >= 0.10, `kanji dot ${ch}#${idx + 1} must have length >= 0.10`);
        const mid = { x: (pts[0].x + pts[pts.length - 1].x) / 2, y: (pts[0].y + pts[pts.length - 1].y) / 2 };
        const fastSwipe = [pts[0], mid, pts[pts.length - 1]];
        const res = evaluateStrokeTrace(pts, fastSwipe, { tolerance: 0.14 });
        assert.equal(res.hit, true, `fast 3-point dot swipe should pass for kanji ${ch}#${idx + 1}`);
      }

      const kanjiCornerStrokes = [
        ["四", 1], ["五", 2], ["右", 3], ["石", 3], ["百", 3], ["目", 1],
        ["力", 0], ["九", 1], ["雨", 2], ["白", 2], ["虫", 1], ["足", 1], ["青", 5], ["空", 2]
      ];
      for (const [ch, idx] of kanjiCornerStrokes) {
        const pts = toPoints(byKanji.get(ch).strokes[idx]);
        const corners = extractStrokeCorners(pts, CORNER_COS_THRESHOLD);
        assert.ok(corners.length >= 1, `kanji corner stroke ${ch}#${idx + 1} must detect corner(s)`);
        const smoothed = smoothPolyline(pts, { subdivisions: 5 });
        for (const c of corners) {
          const preserved = smoothed.some((p) => Math.abs(p.x - c.x) < 1e-6 && Math.abs(p.y - c.y) < 1e-6);
          assert.equal(preserved, true, `corner (${c.x},${c.y}) in ${ch}#${idx + 1} must be preserved`);
        }
      }
      assert.equal(extractStrokeCorners(toPoints(kyu.strokes[1]), CORNER_COS_THRESHOLD).length, 1);

      const kanjiSmoothCurves = [
        ["人", 0], ["人", 1], ["七", 1], ["八", 0], ["八", 1],
        ["九", 0], ["力", 1], ["四", 2], ["四", 3],
        ["犬", 1], ["犬", 2], ["天", 2], ["天", 3],
        ["花", 6], ["空", 4]
      ];
      for (const [ch, idx] of kanjiSmoothCurves) {
        const pts = toPoints(byKanji.get(ch).strokes[idx]);
        const corners = extractStrokeCorners(pts, CORNER_COS_THRESHOLD);
        assert.equal(corners.length, 0, `smooth kanji stroke ${ch}#${idx + 1} should have 0 unintended corners`);
      }

      const te4 = toPoints(byKanji.get("手").strokes[3]);
      const te4Corners = extractStrokeCorners(te4, CORNER_COS_THRESHOLD);
      assert.ok(te4Corners.every((c) => c.y >= 0.80), "手#4 curve body must not trigger unintended corners");

      for (const g of KANJI_GLYPHS) {
        for (let sIdx = 0; sIdx < g.strokes.length; sIdx++) {
          const pts = toPoints(g.strokes[sIdx]);
          const span = Math.hypot(pts[pts.length - 1].x - pts[0].x, pts[pts.length - 1].y - pts[0].y);
          if (span > 0.25) {
            const { resampled } = prepareStrokeTemplate(pts, TRACE_SAMPLE_COUNT, 5);
            const rev = evaluateStrokeTrace(pts, resampled.slice().reverse(), {
              resampledTemplate: resampled,
              tolerance: 0.14
            });
            assert.equal(rev.hit, false, `reverse trace must fail for ${g.char}#${sIdx + 1}`);
          }
        }
      }
    });

    it("selectTraceDeck prioritizes unseen chars and diversifies boss candidates without locking", () => {
      const deckT1 = selectTraceDeck(HIRAGANA_GLYPHS, { maxTier: 1, count: 4, recentChars: [] });
      assert.equal(deckT1.length, 4);
      assert.equal(new Set(deckT1.map((g) => g.char)).size, 4);
      assert.ok(deckT1.every((g) => g.tier === 1));

      const recent = HIRAGANA_GLYPHS.slice(0, 30).map((g) => g.char);
      const deckFresh = selectTraceDeck(HIRAGANA_GLYPHS, { maxTier: 2, count: 4, recentChars: recent });
      assert.equal(deckFresh.length, 4);
      assert.equal(deckFresh[0].tier, 1);
      const freshHits = deckFresh.filter((g) => !recent.includes(g.char)).length;
      assert.ok(freshHits >= 3, `expected >= 3 unseen chars prioritized, got ${freshHits}`);

      const bossChars = new Set();
      let seed = 1;
      const detRng = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      for (let i = 0; i < 40; i++) {
        const d = selectTraceDeck(HIRAGANA_GLYPHS, { maxTier: 2, count: 4, rng: detRng });
        assert.equal(d[0].tier, 1);
        bossChars.add(d[3].char);
      }
      assert.ok(bossChars.size >= 10, `expected diverse boss rotation (>=10 unique), got ${bossChars.size}`);
      const hasNon4StrokeBoss = [...bossChars].some((ch) => {
        const g = HIRAGANA_GLYPHS.find((x) => x.char === ch);
        return g && g.strokes.length < 4;
      });
      assert.equal(hasNon4StrokeBoss, true, "boss selection must include 2-3 stroke Tier 2 glyphs, not only 4-stroke");

      const kanjiT1 = selectTraceDeck(KANJI_GLYPHS, { maxTier: 1, count: 4, recentChars: [] });
      assert.equal(kanjiT1.length, 4);
      assert.equal(new Set(kanjiT1.map((g) => g.char)).size, 4);
      assert.ok(kanjiT1.every((g) => g.tier === 1), "maxTier=1 kanji deck must only contain Tier 1");

      const kanjiRecent = KANJI_GLYPHS.slice(0, 34).map((g) => g.char);
      const kanjiFresh = selectTraceDeck(KANJI_GLYPHS, { maxTier: 2, count: 4, recentChars: kanjiRecent });
      assert.equal(kanjiFresh.length, 4);
      assert.equal(kanjiFresh[0].tier, 1);
      const kanjiFreshHits = kanjiFresh.filter((g) => !kanjiRecent.includes(g.char)).length;
      assert.ok(kanjiFreshHits >= 3, `expected >= 3 unseen kanji prioritized, got ${kanjiFreshHits}`);

      const kanjiBosses = new Set();
      let kSeed = 7;
      const kDetRng = () => {
        kSeed = (kSeed * 16807) % 2147483647;
        return (kSeed - 1) / 2147483646;
      };
      for (let i = 0; i < 60; i++) {
        const d = selectTraceDeck(KANJI_GLYPHS, { maxTier: 2, count: 4, rng: kDetRng });
        assert.equal(d.length, 4);
        assert.equal(new Set(d.map((g) => g.char)).size, 4);
        assert.equal(d[0].tier, 1);
        assert.equal(d[3].tier, 2);
        kanjiBosses.add(d[3].char);
      }
      assert.ok(kanjiBosses.size >= 15, `expected diverse kanji boss rotation (>=15 unique), got ${kanjiBosses.size}`);
    });

    it("marks accidental taps and micro-touches as harmless (too_short)", () => {
      const tpl = toPoints([[0.2, 0.3], [0.8, 0.3]]);
      const singleTap = [{ x: 0.75, y: 0.75 }];
      const tinyTouch = [{ x: 0.75, y: 0.75 }, { x: 0.77, y: 0.76 }];

      assert.equal(isAccidentalTouch(singleTap), true);
      assert.equal(isAccidentalTouch(tinyTouch), true);

      const r1 = evaluateStrokeTrace(tpl, singleTap, { tolerance: 0.17 });
      assert.equal(r1.hit, false);
      assert.equal(r1.reason, "too_short");
      assert.equal(r1.harmless, true);

      const r2 = evaluateStrokeTrace(tpl, tinyTouch, { tolerance: 0.17 });
      assert.equal(r2.hit, false);
      assert.equal(r2.reason, "too_short");
      assert.equal(r2.harmless, true);
    });

    it("detects reverse and wrong_start early during pointermove without blocking valid starts", () => {
      const { resampled } = prepareStrokeTemplate(toPoints([[0.2, 0.5], [0.8, 0.5]]), TRACE_SAMPLE_COUNT);

      const earlyRev = detectEarlyTraceMistake(
        resampled,
        [{ x: 0.78, y: 0.5 }, { x: 0.70, y: 0.5 }],
        0.16
      );
      assert.deepEqual(earlyRev, { reason: "reverse" });

      const earlyWrong = detectEarlyTraceMistake(
        resampled,
        [{ x: 0.55, y: 0.2 }, { x: 0.55, y: 0.28 }],
        0.16
      );
      assert.deepEqual(earlyWrong, { reason: "wrong_start" });

      const validEarly = detectEarlyTraceMistake(
        resampled,
        [{ x: 0.22, y: 0.5 }, { x: 0.30, y: 0.5 }],
        0.16
      );
      assert.equal(validEarly, null);
    });

    it("keeps auto-complete strictly consistent with evaluateStrokeTrace (no auto-complete into miss)", () => {
      const { resampled } = prepareStrokeTemplate(toPoints([[0.2, 0.5], [0.8, 0.5]]), TRACE_SAMPLE_COUNT);

      const messyPoints = [
        resampled[0],
        ...Array.from({ length: 18 }, () => ({ x: 0.5, y: 0.05 })),
        ...resampled.slice(1, TRACE_SAMPLE_COUNT - 1)
      ];
      const messyAuto = canAutoCompleteTrace(resampled, messyPoints, TRACE_SAMPLE_COUNT - 2, {
        tolerance: 0.16,
        beatPhase: 0.1
      });
      assert.equal(messyAuto.canComplete, false);
      assert.equal(messyAuto.result.hit, false);

      const cleanPoints = resampled.slice(0, TRACE_SAMPLE_COUNT - 1);
      const cleanAuto = canAutoCompleteTrace(resampled, cleanPoints, TRACE_SAMPLE_COUNT - 2, {
        tolerance: 0.16,
        beatPhase: 0.05
      });
      assert.equal(cleanAuto.canComplete, true);
      assert.equal(cleanAuto.result.hit, true);
    });

    it("does not unfairly penalize slow, accurate handwriting in DDA reactionMs", () => {
      const slowAccurate = computeEffectiveReactionMs({
        drawDurationMs: 5200,
        targetMs: 2800,
        accuracy: 0.9,
        isPerfect: true
      });
      assert.ok(slowAccurate < 2800, "accurate careful trace should keep effectiveReactionMs below targetMs");

      const fastAccurate = computeEffectiveReactionMs({
        drawDurationMs: 900,
        targetMs: 2800,
        accuracy: 0.9,
        isPerfect: true
      });
      assert.equal(fastAccurate, 900);

      const slowRough = computeEffectiveReactionMs({
        drawDurationMs: 5200,
        targetMs: 2800,
        accuracy: 0.5,
        isPerfect: false
      });
      assert.ok(slowRough > slowAccurate, "less accurate trace should yield slower effectiveReactionMs");
    });

    it("maps DDA skill monotonically for trace rhythm games", () => {
      const low = getTraceRhythmParams(1.0);
      const midHigh = getTraceRhythmParams(6.5);
      const high = getTraceRhythmParams(9.0);
      const max = getTraceRhythmParams(10.0);
      assert.ok(high.bpm > low.bpm);
      assert.ok(low.tolerance > high.tolerance);
      assert.equal(max.tolerance, 0.145);
      assert.equal(low.maxTier, 1);
      assert.equal(high.maxTier, 2);
      assert.equal(low.ghostGuide, false);
      assert.equal(midHigh.ghostGuide, true);
      assert.equal(midHigh.memoryNoHint, false);
      assert.equal(high.ghostGuide, true);
      assert.equal(high.memoryNoHint, true);
    });

    it("builds length-proportional stroke demo timelines and samples phases monotonically from stroke 1 to end", () => {
      const emptyTl = buildStrokeDemoTimeline([], []);
      assert.equal(emptyTl.totalDuration, 0);
      const emptySample = sampleStrokeDemoTimeline(emptyTl, 0.5);
      assert.equal(emptySample.done, true);
      assert.equal(emptySample.phase, "done");

      const oGlyph = HIRAGANA_GLYPHS.find((g) => g.char === "お");
      const denseStrokes = oGlyph.strokes.map((s) => prepareStrokeTemplate(toPoints(s), TRACE_SAMPLE_COUNT, 5).dense);
      const tl = buildStrokeDemoTimeline(denseStrokes, oGlyph.endTypes);

      assert.equal(tl.strokes.length, 3);
      assert.ok(tl.totalDuration > 0);
      assert.ok(
        tl.strokes[2].glideDur < tl.strokes[1].glideDur,
        `dot glideDur (${tl.strokes[2].glideDur}) must be shorter than long loop (${tl.strokes[1].glideDur})`
      );
      assert.equal(tl.strokes[1].endType, "sweep");
      assert.equal(tl.strokes[2].gapDur, 0, "final stroke has no inter-stroke gap");
      assert.ok(tl.strokes[0].gapDur > 0 && tl.strokes[1].gapDur > 0, "non-final strokes have inter-stroke gaps");

      let prevStroke = 0;
      let prevUInStroke = 0;
      const seenPhases = new Set();
      const steps = 80;
      for (let k = 0; k <= steps; k++) {
        const t = (tl.totalDuration * 1.05 * k) / steps;
        const s = sampleStrokeDemoTimeline(tl, t);
        seenPhases.add(s.phase);
        assert.ok(s.strokeIndex >= prevStroke, "strokeIndex must advance monotonically");
        if (s.strokeIndex > prevStroke) {
          prevStroke = s.strokeIndex;
          prevUInStroke = 0;
        }
        assert.ok(s.u >= prevUInStroke - 1e-9 && s.u <= 1, "u within stroke must be monotonic in [0, 1]");
        prevUInStroke = s.u;
      }

      assert.equal(seenPhases.has("holdStart"), true);
      assert.equal(seenPhases.has("glide"), true);
      assert.equal(seenPhases.has("endHold"), true);
      assert.equal(seenPhases.has("gap"), true);
      assert.equal(seenPhases.has("done"), true);

      const endSample = sampleStrokeDemoTimeline(tl, tl.totalDuration + 0.2);
      assert.equal(endSample.done, true);
      assert.equal(endSample.completedCount, 3);
      assert.equal(endSample.progressRatio, 1);
    });

    it("enforces full 91-glyph regression across tolerance bounds (0.145 & 0.18): forward, 24 short-stroke reverse, loop shortcuts, and glyphData refinements", () => {
      const allGlyphs = [...HIRAGANA_GLYPHS, ...KANJI_GLYPHS];
      assert.equal(allGlyphs.length, 91);
      const byHira = new Map(HIRAGANA_GLYPHS.map((g) => [g.char, g]));
      const byKanji = new Map(KANJI_GLYPHS.map((g) => [g.char, g]));

      for (const tol of [0.145, 0.18]) {
        for (const g of allGlyphs) {
          for (let sIdx = 0; sIdx < g.strokes.length; sIdx++) {
            const pts = toPoints(g.strokes[sIdx]);
            const { resampled } = prepareStrokeTemplate(pts, TRACE_SAMPLE_COUNT, 5);

            const fwd = evaluateStrokeTrace(pts, resampled, {
              resampledTemplate: resampled,
              tolerance: tol
            });
            assert.equal(fwd.hit, true, `forward trace must pass at tol=${tol} for ${g.char}#${sIdx + 1}`);

            if (pts.length === 2) {
              const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
              const fast3 = [pts[0], mid, pts[1]];
              const fastRes = evaluateStrokeTrace(pts, fast3, {
                resampledTemplate: resampled,
                tolerance: tol
              });
              assert.equal(fastRes.hit, true, `fast 3-point swipe must pass at tol=${tol} for ${g.char}#${sIdx + 1}`);
            }

            const rev = evaluateStrokeTrace(pts, resampled.slice().reverse(), {
              resampledTemplate: resampled,
              tolerance: tol
            });
            assert.equal(rev.hit, false, `reverse trace must fail at tol=${tol} for ${g.char}#${sIdx + 1}`);
            assert.equal(rev.reason, "reverse", `reverse reason expected at tol=${tol} for ${g.char}#${sIdx + 1}`);

            const earlyFwd = detectEarlyTraceMistake(resampled, resampled.slice(0, 9), tol);
            assert.equal(earlyFwd, null, `early forward must not false-trigger at tol=${tol} for ${g.char}#${sIdx + 1}`);

            const earlyRev = detectEarlyTraceMistake(resampled, resampled.slice().reverse(), tol);
            assert.deepEqual(earlyRev, { reason: "reverse" }, `early reverse must trigger at tol=${tol} for ${g.char}#${sIdx + 1}`);
          }
        }
      }

      const short24 = [
        [byHira, "う", 0], [byHira, "え", 0], [byHira, "ら", 0], [byHira, "お", 2], [byHira, "な", 2],
        [byHira, "ふ", 0], [byHira, "ふ", 2], [byHira, "ふ", 3], [byHira, "む", 2], [byHira, "や", 1],
        [byKanji, "六", 0], [byKanji, "空", 0], [byKanji, "空", 1],
        [byKanji, "雨", 4], [byKanji, "雨", 5], [byKanji, "雨", 6], [byKanji, "雨", 7],
        [byKanji, "百", 1], [byKanji, "林", 3], [byKanji, "犬", 3], [byKanji, "白", 0],
        [byKanji, "赤", 5], [byKanji, "赤", 6], [byKanji, "玉", 4]
      ];
      assert.equal(short24.length, 24);
      for (const tol of [0.145, 0.18]) {
        for (const [dict, ch, idx] of short24) {
          const pts = toPoints(dict.get(ch).strokes[idx]);
          const { resampled } = prepareStrokeTemplate(pts, TRACE_SAMPLE_COUNT, 5);
          const mid = { x: (pts[0].x + pts[pts.length - 1].x) / 2, y: (pts[0].y + pts[pts.length - 1].y) / 2 };
          const fwd3 = [pts[0], mid, pts[pts.length - 1]];
          assert.equal(
            evaluateStrokeTrace(pts, fwd3, { resampledTemplate: resampled, tolerance: tol }).hit,
            true,
            `short stroke ${ch}#${idx + 1} 3-point forward must pass at tol=${tol}`
          );
          const revPts = [pts[pts.length - 1], mid, pts[0]];
          const res = evaluateStrokeTrace(pts, revPts, { resampledTemplate: resampled, tolerance: tol });
          assert.equal(res.hit, false, `short stroke ${ch}#${idx + 1} reverse must fail at tol=${tol}`);
          assert.equal(res.reason, "reverse", `short stroke ${ch}#${idx + 1} must report reverse at tol=${tol}`);
        }
      }

      const shortcutCases = [
        [byHira, "そ", 0], [byHira, "え", 1], [byHira, "る", 0], [byHira, "ね", 1], [byHira, "れ", 1],
        [byHira, "す", 1], [byHira, "は", 2], [byHira, "ぬ", 1], [byHira, "あ", 2], [byHira, "お", 1],
        [byHira, "の", 0], [byHira, "ひ", 0], [byHira, "ん", 0], [byHira, "ろ", 0], [byHira, "わ", 1],
        [byKanji, "九", 1], [byKanji, "力", 0], [byKanji, "七", 1], [byKanji, "花", 6]
      ];
      assert.equal(shortcutCases.length, 19);
      for (const tol of [0.145, 0.18]) {
        for (const [dict, ch, idx] of shortcutCases) {
          const pts = toPoints(dict.get(ch).strokes[idx]);
          const { resampled } = prepareStrokeTemplate(pts, TRACE_SAMPLE_COUNT, 5);
          const shortcut = resamplePolyline([pts[0], pts[pts.length - 1]], 16);
          const evalRes = evaluateStrokeTrace(pts, shortcut, { resampledTemplate: resampled, tolerance: tol });
          assert.equal(evalRes.hit, false, `straight shortcut must fail at tol=${tol} for ${ch}#${idx + 1}`);

          let liveProg = 0;
          for (let i = 0; i < shortcut.length; i++) {
            liveProg = advanceTraceProgressAlongSegment(
              resampled,
              i > 0 ? shortcut[i - 1] : null,
              shortcut[i],
              liveProg,
              tol
            );
          }
          const auto = canAutoCompleteTrace(resampled, shortcut, liveProg, { tolerance: tol });
          assert.equal(auto.canComplete, false, `straight shortcut must not auto-complete at tol=${tol} for ${ch}#${idx + 1}`);
        }
      }

      assert.equal(byHira.get("な").endTypes[1], "stop");
      assert.equal(extractStrokeCorners(toPoints(byHira.get("す").strokes[1]), CORNER_COS_THRESHOLD).length, 0);

      const mizu = byKanji.get("水");
      const mizu3End = mizu.strokes[2][mizu.strokes[2].length - 1];
      const mizu4Start = mizu.strokes[3][0];
      assert.ok(mizu3End[0] <= 0.52, "水#3 end should connect close to center vertical x=0.50");
      assert.ok(mizu4Start[1] <= mizu3End[1], "水#4 start should not be below 水#3 end");

      const sora = byKanji.get("空");
      assert.equal(sora.strokes[3][0][1], 0.30);
      assert.equal(sora.strokes[4][0][1], 0.30);
    });
  });
}
