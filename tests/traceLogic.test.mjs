import { describe, it } from "node:test";
import assert from "node:assert/strict";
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
  evaluateStrokeTrace,
  canAutoCompleteTrace,
  computeEffectiveReactionMs,
  selectTraceDeck,
  toPoints
} from "../js/games/traceLogic.js";
import {
  HIRAGANA_GLYPHS,
  KANJI_GLYPHS,
  STROKE_END_TYPES,
  getStrokeEndType
} from "../js/games/glyphData.js";
import { getTraceRhythmParams } from "../js/core/dda.js";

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
    // 始点から終点へ真っ直ぐ繋いで角を無視した場合
    const shortcut = resamplePolyline([ku[0], ku[ku.length - 1]], 16);
    const res = evaluateStrokeTrace(ku, shortcut, { tolerance: 0.14 });
    assert.equal(res.hit, false);
  });

  it("smooths curved strokes within [0, 1] while preserving endpoints and corners", () => {
    const no = toPoints(HIRAGANA_GLYPHS.find((g) => g.char === "の").strokes[0]);
    const smoothed = smoothPolyline(no, { subdivisions: 5 });
    assert.ok(smoothed.length > no.length);
    assert.equal(smoothed[0].x, no[0].x);
    assert.equal(smoothed[0].y, no[0].y);
    assert.equal(smoothed[smoothed.length - 1].x, no[no.length - 1].x);
    assert.equal(smoothed[smoothed.length - 1].y, no[no.length - 1].y);
    for (const pt of smoothed) {
      assert.ok(pt.x >= 0 && pt.x <= 1 && pt.y >= 0 && pt.y <= 1);
    }

    // 山の直角折れ点が保たれることを確認
    const yama2 = toPoints(KANJI_GLYPHS.find((g) => g.char === "山").strokes[1]);
    const yamaSmooth = smoothPolyline(yama2, { subdivisions: 4 });
    const hasCorner = yamaSmooth.some((p) => Math.abs(p.x - 0.22) < 1e-6 && Math.abs(p.y - 0.78) < 1e-6);
    assert.equal(hasCorner, true);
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

    // 音韻不一致を是正した絵文字・連想語の検証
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
        // 短画（点）も isAccidentalTouch (<0.06) に誤爆されない十分な長さを確保
        assert.ok(len >= 0.08, `stroke too short (${len.toFixed(3)}) in ${g.char}`);

        // 全文字・全画が曲線補間＋統一サンプル数で順方向になぞって100%合格することを確認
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

    // 1. 短画の点（お③・な③・ふ①③④・む③・や②・ら①・う①・え①）がスマホの素早い3点入力でも合格すること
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

    // 2. 滑らかな結び・曲線画で意図しない折れマーカー（cosA <= 0.12）が暴発しないこと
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

    // 3. 折れ文字（え・そ・ひ・る・ろ・わ・ね・れ・ん）の折れ点が正しく保持され通過できること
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

    // 4. 結び画（は③）をループせずに縦直進でショートカットした場合は弾かれること
    const ha3 = toPoints(byChar.get("は").strokes[2]);
    const ha3Shortcut = resamplePolyline([ha3[0], { x: 0.66, y: 0.80 }], 16);
    const shortcutRes = evaluateStrokeTrace(ha3, ha3Shortcut, { tolerance: 0.14 });
    assert.equal(shortcutRes.hit, false, "skipping the loop in は#3 should not pass");
  });

  it("validates MEXT kanji stroke orders, dot lengths, corner/curve separation, reverse rejection, and ReadHop coverage", () => {
    const byKanji = new Map(KANJI_GLYPHS.map((g) => [g.char, g]));

    // 1. ReadHop連動漢字および主要小1カリキュラム漢字の網羅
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

    // 2. 文科省『筆順指導の手びき』の最重要筆順チェック（左/右、九/力、王/玉、四、耳、青、赤）
    // 左: ①横(stop) → ②左払い(sweep)
    const hidari = byKanji.get("左");
    assert.equal(hidari.strokes.length, 5);
    assert.equal(hidari.endTypes[0], "stop");
    assert.equal(hidari.endTypes[1], "sweep");
    assert.ok(hidari.strokes[0][0][0] < 0.25 && hidari.strokes[0][1][0] > 0.75, "左#1 must be horizontal");
    assert.ok(hidari.strokes[1][0][1] < 0.22 && hidari.strokes[1][hidari.strokes[1].length - 1][0] < 0.25, "左#2 must be left sweep");

    // 右: ①左払い(sweep) → ②横(stop)（左と逆！）
    const migi = byKanji.get("右");
    assert.equal(migi.strokes.length, 5);
    assert.equal(migi.endTypes[0], "sweep");
    assert.equal(migi.endTypes[1], "stop");
    assert.ok(migi.strokes[0][0][1] < 0.22 && migi.strokes[0][migi.strokes[0].length - 1][0] < 0.25, "右#1 must be left sweep");
    assert.ok(migi.strokes[1][0][0] < 0.25 && migi.strokes[1][1][0] > 0.75, "右#2 must be horizontal");

    // 九: ①左払い(sweep) → ②横折れ曲がりハネ(hook)
    const kyu = byKanji.get("九");
    assert.equal(kyu.strokes.length, 2);
    assert.deepEqual(kyu.endTypes, ["sweep", "hook"]);
    assert.ok(kyu.strokes[0][0][1] < 0.22 && kyu.strokes[0][kyu.strokes[0].length - 1][0] < 0.25, "九#1 must be left sweep");

    // 力: ①横折れハネ(hook) → ②左払い(sweep)（九と逆！）
    const chikara = byKanji.get("力");
    assert.equal(chikara.strokes.length, 2);
    assert.deepEqual(chikara.endTypes, ["hook", "sweep"]);
    assert.ok(chikara.strokes[0][0][0] < 0.25 && chikara.strokes[0][1][0] > 0.70, "力#1 must start with horizontal");

    // 王・玉: ①上横 → ②中横 → ③中央縦 → ④底横（玉は⑤右下点）
    for (const ch of ["王", "玉"]) {
      const g = byKanji.get(ch);
      assert.ok(g.strokes[0][0][1] < 0.30 && g.strokes[0][1][0] > 0.70, `${ch}#1 must be top horizontal`);
      assert.ok(Math.abs(g.strokes[1][0][1] - 0.50) < 0.08 && g.strokes[1][1][0] > 0.65, `${ch}#2 must be middle horizontal`);
      assert.ok(Math.abs(g.strokes[2][0][0] - 0.50) < 0.06 && g.strokes[2][1][1] > 0.75, `${ch}#3 must be center vertical`);
      assert.ok(g.strokes[3][0][1] > 0.75 && g.strokes[3][1][0] > 0.75, `${ch}#4 must be bottom horizontal`);
    }
    assert.equal(byKanji.get("玉").strokes.length, 5);

    // 四: ①左縦 → ②横折れ → ③中左払い(sweep) → ④中縦曲がり(stop) → ⑤底横
    const yon = byKanji.get("四");
    assert.equal(yon.strokes.length, 5);
    assert.deepEqual(yon.endTypes, ["stop", "stop", "sweep", "stop", "stop"]);
    assert.ok(yon.strokes[0][0][0] < 0.25 && yon.strokes[0][1][1] > 0.75, "四#1 must be left vertical");

    // 耳: 文科省標準 ⑥が右縦（最後）
    const mimi = byKanji.get("耳");
    assert.equal(mimi.strokes.length, 6);
    assert.ok(mimi.strokes[5][0][0] > 0.65 && mimi.strokes[5][0][1] < 0.25 && mimi.strokes[5][1][1] > 0.80, "耳#6 must be right vertical");

    // 3. 漢字の短画（点）が長さ >= 0.10 を満たし、スマホの素早い3点スワイプで合格すること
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

    // 4. 折れ点を持つ漢字画で extractStrokeCorners (cosA <= 0.12) が角を検出・保持すること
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
    // 九#2 は横折れの1箇所のみ折れ点を持ち、底カーブ〜上ハネで不要な折れが暴発しないこと
    assert.equal(extractStrokeCorners(toPoints(kyu.strokes[1]), CORNER_COS_THRESHOLD).length, 1);

    // 5. 曲線・払い画で不要な折れマーカーが誤発火しないこと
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
    // 手#4 は縦カーブ中間点に不要な折れ点が出ないこと（末端のハネ頂点のみ許可）
    const te4 = toPoints(byKanji.get("手").strokes[3]);
    const te4Corners = extractStrokeCorners(te4, CORNER_COS_THRESHOLD);
    assert.ok(te4Corners.every((c) => c.y >= 0.80), "手#4 curve body must not trigger unintended corners");

    // 6. 全漢字の十分長い画（始点-終点距離 > 0.25）で逆向きトレースが不合格になること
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
    // Tier 1 (5歳児): 全選出がTier 1で重複なし
    const deckT1 = selectTraceDeck(HIRAGANA_GLYPHS, { maxTier: 1, count: 4, recentChars: [] });
    assert.equal(deckT1.length, 4);
    assert.equal(new Set(deckT1.map((g) => g.char)).size, 4);
    assert.ok(deckT1.every((g) => g.tier === 1));

    // 未出題優先：既出リスト以外の文字が優先選出される
    const recent = HIRAGANA_GLYPHS.slice(0, 30).map((g) => g.char);
    const deckFresh = selectTraceDeck(HIRAGANA_GLYPHS, { maxTier: 2, count: 4, recentChars: recent });
    assert.equal(deckFresh.length, 4);
    assert.equal(deckFresh[0].tier, 1);
    const freshHits = deckFresh.filter((g) => !recent.includes(g.char)).length;
    assert.ok(freshHits >= 3, `expected >= 3 unseen chars prioritized, got ${freshHits}`);

    // ボス多様性：複数回選出で4画固定にならず多彩なTier 2文字（2〜4画）がボス選出される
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

    // 漢字デッキ：Tier 1 隔離（5歳プロファイル maxTier=1）と Tier 2 ボス多様性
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

    // 終点付近から逆向きに描き始めた場合
    const earlyRev = detectEarlyTraceMistake(
      resampled,
      [{ x: 0.78, y: 0.5 }, { x: 0.70, y: 0.5 }],
      0.16
    );
    assert.deepEqual(earlyRev, { reason: "reverse" });

    // 始点から大きく外れた位置で描き始めた場合
    const earlyWrong = detectEarlyTraceMistake(
      resampled,
      [{ x: 0.55, y: 0.2 }, { x: 0.55, y: 0.28 }],
      0.16
    );
    assert.deepEqual(earlyWrong, { reason: "wrong_start" });

    // 正しい始点からの描き始めは誤検知しない
    const validEarly = detectEarlyTraceMistake(
      resampled,
      [{ x: 0.22, y: 0.5 }, { x: 0.30, y: 0.5 }],
      0.16
    );
    assert.equal(validEarly, null);
  });

  it("keeps auto-complete strictly consistent with evaluateStrokeTrace (no auto-complete into miss)", () => {
    const { resampled } = prepareStrokeTemplate(toPoints([[0.2, 0.5], [0.8, 0.5]]), TRACE_SAMPLE_COUNT);

    // 92%地点に到達しても途中で大きくコースアウト（offRatio > 0.42）している場合は自動確定しない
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

    // 正しくなぞって92%以上に到達した場合は自動確定し、必ずhit=trueになる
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
});
