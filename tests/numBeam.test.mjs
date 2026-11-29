import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  NUMBEAM_MODES,
  NUMBEAM_ORB_MAX_VALUE,
  NUMBEAM_TIMING,
  getSubitizeDotLayout,
  generateNumBeamWave,
  isWaveSolvable,
  mergeOrbs,
  evaluateBeamShot,
  computeNumBeamAssist,
  computeNumBeamStars
} from "../js/games/numBeamLogic.js";
import { getNumBeamParams } from "../js/core/dda.js";

function createSeededRng(seed) {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("NumBeam Pure Logic", () => {
  it("generates dice layouts (1..5) and 2-row 5-frame layouts (6..10) with safe edge clamping", () => {
    // 1..5 はサイコロ型対称配置
    for (let n = 1; n <= 5; n++) {
      const dots = getSubitizeDotLayout(n);
      assert.equal(dots.length, n, `expected ${n} dots`);
      for (const pt of dots) {
        assert.ok(pt.x > 0 && pt.x < 1 && pt.y > 0 && pt.y < 1, "normalized coordinates must be in (0, 1)");
      }
      // 点対称性（重心 (0.5, 0.5)）を検証
      const avgX = dots.reduce((acc, p) => acc + p.x, 0) / n;
      const avgY = dots.reduce((acc, p) => acc + p.y, 0) / n;
      assert.ok(Math.abs(avgX - 0.5) < 1e-9, `dice layout ${n} should be X-centered`);
      assert.ok(Math.abs(avgY - 0.5) < 1e-9, `dice layout ${n} should be Y-centered`);
    }

    // 6..10 は上段5個＋下段(n-5)個の2列 5-frame / 10-frame 構造
    for (let n = 6; n <= 10; n++) {
      const dots = getSubitizeDotLayout(n);
      assert.equal(dots.length, n);
      const topRow = dots.slice(0, 5);
      const bottomRow = dots.slice(5);
      assert.equal(topRow.length, 5);
      assert.equal(bottomRow.length, n - 5);

      const topY = topRow[0].y;
      const bottomY = bottomRow[0].y;
      assert.ok(topY < bottomY, "top 5-frame row must sit above bottom row");
      assert.ok(topRow.every((p) => p.y === topY), "all top 5 dots share one horizontal row");
      assert.ok(bottomRow.every((p) => p.y === bottomY), "all bottom dots share one horizontal row");
      for (let i = 1; i < topRow.length; i++) {
        assert.ok(topRow[i].x > topRow[i - 1].x, "top row dots ordered left-to-right");
      }
      for (let i = 0; i < bottomRow.length; i++) {
        assert.equal(bottomRow[i].x, topRow[i].x, "bottom row aligns column-for-column under top 5-frame");
      }
    }

    // 境界値・異常値ガード
    assert.deepEqual(getSubitizeDotLayout(0), []);
    assert.deepEqual(getSubitizeDotLayout(-3), []);
    assert.deepEqual(getSubitizeDotLayout(NaN), []);
    assert.equal(getSubitizeDotLayout(14).length, 10);
  });

  it("produces predictable onboarding waves for Tier 1 and Tier 2+", () => {
    const t1 = generateNumBeamWave(getNumBeamParams(1.5), { isOnboarding: true }, createSeededRng(1));
    assert.equal(t1.mode, NUMBEAM_MODES.SUBITIZE);
    assert.equal(t1.target, 3);
    assert.equal(t1.charged, 0);
    assert.equal(t1.promptDots.length, 3);
    assert.deepEqual(t1.handOrbs.map((o) => o.value), [3, 1, 2]);
    assert.equal(isWaveSolvable(t1), true);

    const t2 = generateNumBeamWave(getNumBeamParams(4.5), { isOnboarding: true }, createSeededRng(1));
    assert.equal(t2.mode, NUMBEAM_MODES.MAKE10);
    assert.equal(t2.base, 7);
    assert.equal(t2.charged, 7);
    assert.equal(t2.target, 10);
    assert.equal(t2.answerValue, 3);
    assert.equal(t2.promptDots.length, 7);
    assert.deepEqual(t2.handOrbs.map((o) => o.value), [3, 2, 4]);
    assert.equal(isWaveSolvable(t2), true);
  });

  it("guarantees solvability across all 4 tiers over 500 deterministic RNG seeds", () => {
    const skillSamples = [
      { label: "Tier1-noMerge", skill: 1.5, expectedMode: NUMBEAM_MODES.SUBITIZE },
      { label: "Tier1-merge", skill: 2.1, expectedMode: NUMBEAM_MODES.SUBITIZE },
      { label: "Tier2-fiveGroup", skill: 2.8, expectedMode: NUMBEAM_MODES.MAKE10 },
      { label: "Tier2-make10Full", skill: 3.8, expectedMode: NUMBEAM_MODES.MAKE10 },
      { label: "Tier3-carryAdd", skill: 4.5, expectedMode: NUMBEAM_MODES.CARRY_ADD },
      { label: "Tier4-borrowSub", skill: 7.5, expectedMode: NUMBEAM_MODES.BORROW_SUB }
    ];

    let sawEqualCherrySplit = false;
    let sawBorrowMinEdge = false;
    let sawBorrowMaxEdge = false;

    for (const sample of skillSamples) {
      const params = getNumBeamParams(sample.skill);
      for (let seed = 1; seed <= 500; seed++) {
        const rng = createSeededRng(seed * 97 + Math.round(sample.skill * 100));
        const wave = generateNumBeamWave(params, {}, rng);

        assert.equal(wave.mode, sample.expectedMode, `${sample.label} seed=${seed}`);
        assert.equal(wave.handOrbs.length, params.orbCount, `${sample.label} orbCount seed=${seed}`);
        assert.equal(isWaveSolvable(wave), true, `${sample.label} must be solvable (seed=${seed})`);
        assert.ok(wave.handOrbs.every((o) => Number.isInteger(o.value) && o.value >= 1 && o.value <= 9));

        if (wave.mode === NUMBEAM_MODES.SUBITIZE) {
          assert.ok(wave.target >= 1 && wave.target <= 5);
          if (!params.allowMerge) {
            assert.ok(wave.handOrbs.some((o) => o.value === wave.target), "no-merge tier1 must have direct orb");
          }
        } else if (wave.mode === NUMBEAM_MODES.MAKE10) {
          assert.equal(wave.target, 10);
          assert.ok(wave.base >= 1 && wave.base <= 9);
          assert.equal(wave.charged, wave.base);
          assert.equal(wave.answerValue, 10 - wave.base);
          if (sample.skill < 3.3) {
            assert.ok(wave.base >= 5, "early Tier2 focuses on 5+k structure");
          }
        } else if (wave.mode === NUMBEAM_MODES.CARRY_ADD) {
          assert.ok(wave.base >= 6 && wave.base <= 9);
          assert.ok(wave.addend >= 2 && wave.addend <= 9);
          assert.ok(wave.target >= 11 && wave.target <= 18);
          assert.equal(wave.base + wave.addend, wave.target);

          const { toTen, remainder } = wave.cherrySplit;
          assert.equal(wave.base + toTen, 10);
          assert.equal(toTen + remainder, wave.addend);
          if (toTen === remainder) sawEqualCherrySplit = true;

          // ルート1: さくらんぼ二段階発射（step10 -> clear）
          const idx1 = wave.handOrbs.findIndex((o) => o.value === toTen);
          const idx2 = wave.handOrbs.findIndex((o, i) => i !== idx1 && o.value === remainder);
          assert.ok(idx1 >= 0 && idx2 >= 0, `seed=${seed}: both c1=${toTen} and c2=${remainder} must be distinct orbs`);

          const step1 = evaluateBeamShot(wave, wave.handOrbs[idx1].value);
          assert.equal(step1.outcome, "step10");
          assert.equal(step1.madeTen, true);
          assert.equal(step1.nextCharged, 10);
          assert.equal(step1.remaining, remainder);

          const step2 = evaluateBeamShot({ ...wave, charged: step1.nextCharged }, wave.handOrbs[idx2].value);
          assert.equal(step2.outcome, "clear");
          assert.equal(step2.nextCharged, wave.target);
          assert.equal(step2.remaining, 0);

          // ルート2: 合体一撃発射（mergeOrbs -> clear）
          const merged = mergeOrbs(wave.handOrbs[idx1], wave.handOrbs[idx2]);
          assert.equal(merged.merged, true);
          assert.equal(merged.value, wave.addend);
          const oneShot = evaluateBeamShot(wave, merged.value);
          assert.equal(oneShot.outcome, "clear");
          assert.equal(oneShot.isExact, true);
        } else if (wave.mode === NUMBEAM_MODES.BORROW_SUB) {
          assert.ok(wave.minuend >= 11 && wave.minuend <= 18);
          assert.ok(wave.subtrahend >= 2 && wave.subtrahend <= 9);
          assert.ok(wave.answerValue >= 2 && wave.answerValue <= 9);
          assert.equal(wave.minuend - wave.subtrahend, wave.answerValue);
          assert.equal(wave.cherrySplit.fromTen + wave.cherrySplit.ones, wave.answerValue);
          if (wave.minuend === 11 && wave.subtrahend === 9) sawBorrowMinEdge = true;
          if (wave.minuend === 18 && wave.subtrahend === 9) sawBorrowMaxEdge = true;
        }
      }
    }

    assert.equal(sawEqualCherrySplit, true, "500 seeds should cover c1 === c2 (e.g. 8+4) distinct-orb case");
    assert.equal(sawBorrowMinEdge, true, "500 seeds should cover borrowSub lower edge 11-9=2");
    assert.equal(sawBorrowMaxEdge, true, "500 seeds should cover borrowSub upper edge 18-9=9");
  });

  it("merges orbs cleanly and bounces safely on overflow, same orb, or invalid inputs", () => {
    const a = { id: "orb_0", value: 2, parts: [2] };
    const b = { id: "orb_1", value: 3, parts: [3] };
    const merged = mergeOrbs(a, b);
    assert.equal(merged.merged, true);
    assert.equal(merged.value, 5);
    assert.deepEqual(merged.parts, [2, 3]);
    assert.equal(merged.orb.value, 5);
    assert.deepEqual(merged.orb.parts, [2, 3]);
    assert.equal(merged.orb.isMerged, true);

    // 連続合体（上限 18 以内）
    const c = { id: "orb_2", value: 13, parts: [13] };
    const exactMax = mergeOrbs(merged.orb, c);
    assert.equal(exactMax.merged, true);
    assert.equal(exactMax.value, NUMBEAM_ORB_MAX_VALUE);
    assert.deepEqual(exactMax.parts, [2, 3, 13]);

    // 上限超過（> 18）は overflow で優しく弾く
    const over = mergeOrbs({ id: "o1", value: 10 }, { id: "o2", value: 9 });
    assert.equal(over.merged, false);
    assert.equal(over.reason, "overflow");
    assert.equal(over.orb, null);

    // 同一オーブ・NaN・非正数ガード
    assert.equal(mergeOrbs(a, a).reason, "same_orb");
    assert.equal(mergeOrbs({ id: "x", value: NaN }, b).reason, "invalid");
    assert.equal(mergeOrbs({ id: "x", value: 0 }, b).reason, "invalid");
    assert.equal(mergeOrbs(null, b).reason, "invalid");
  });

  it("evaluates exact clear, step10 cherry break, partial charge, overshoot hint, and borrowSub without mutating state", () => {
    // くり上がり: 8 + 5 = 13
    const carryWave = { mode: NUMBEAM_MODES.CARRY_ADD, base: 8, charged: 8, target: 13, answerValue: 5 };
    const snapBefore = JSON.stringify(carryWave);

    // 一撃クリア
    const exact = evaluateBeamShot(carryWave, 5);
    assert.deepEqual(exact, { outcome: "clear", isExact: true, madeTen: false, nextCharged: 13, remaining: 0 });
    assert.equal(JSON.stringify(carryWave), snapBefore, "evaluateBeamShot must be pure");

    // さくらんぼ1段目（10の壁ブレイク）→ 2段目撃破
    const s1 = evaluateBeamShot(carryWave, 2);
    assert.deepEqual(s1, { outcome: "step10", isExact: false, madeTen: true, nextCharged: 10, remaining: 3 });
    const s2 = evaluateBeamShot({ ...carryWave, charged: s1.nextCharged }, 3);
    assert.deepEqual(s2, { outcome: "clear", isExact: true, madeTen: false, nextCharged: 13, remaining: 0 });

    // 分割チャージ（1を撃って 8 -> 9、残り4）
    const partial = evaluateBeamShot(carryWave, 1);
    assert.deepEqual(partial, { outcome: "charge", isExact: false, madeTen: false, nextCharged: 9, remaining: 4 });

    // 超過ミス（オーバーシュート: 8を撃って3超過、無罰で残り必要数5をヒント返却）
    const over = evaluateBeamShot(carryWave, 8);
    assert.equal(over.outcome, "miss");
    assert.equal(over.reason, "overshoot");
    assert.equal(over.overshootBy, 3);
    assert.equal(over.hintValue, 5);
    assert.equal(over.nextCharged, 8);
    assert.equal(over.remaining, 5);

    // くり下がり: 13 - 5 = 8（直接8 / 減加法 5->3 / 超過9）
    const borrowWave = { mode: NUMBEAM_MODES.BORROW_SUB, minuend: 13, subtrahend: 5, answerValue: 8, target: 8, charged: 0 };
    assert.equal(evaluateBeamShot(borrowWave, 8).outcome, "clear");
    const bStep1 = evaluateBeamShot(borrowWave, 5);
    assert.equal(bStep1.outcome, "charge");
    assert.equal(bStep1.nextCharged, 5);
    assert.equal(bStep1.remaining, 3);
    assert.equal(evaluateBeamShot({ ...borrowWave, charged: bStep1.nextCharged }, 3).outcome, "clear");
    const bOver = evaluateBeamShot(borrowWave, 9);
    assert.equal(bOver.outcome, "miss");
    assert.equal(bOver.reason, "overshoot");
    assert.equal(bOver.overshootBy, 1);
    assert.equal(bOver.hintValue, 8);

    // NaN / 0 / 負の入力でも安全に miss(invalid) を返す
    const invalid = evaluateBeamShot(carryWave, NaN);
    assert.equal(invalid.outcome, "miss");
    assert.equal(invalid.reason, "invalid");
    assert.equal(invalid.hintValue, 5);
    assert.equal(evaluateBeamShot(carryWave, -2).reason, "invalid");
  });

  it("computes progressive non-spoiler visual assist and fair session stars", () => {
    // 初回以外は 0秒ネタバレしない
    assert.deepEqual(
      computeNumBeamAssist({ isFirstEver: false, idleSec: 0, consecutiveMisses: 0, safetyTriggered: false }),
      { showPulseHint: false, showHandGuide: false, showTenFrameAssist: false }
    );
    // 初回1手目は手本指ガイドON
    const first = computeNumBeamAssist({ isFirstEver: true, idleSec: 0 });
    assert.equal(first.showHandGuide, true);
    assert.equal(first.showPulseHint, true);

    // 無操作で段階支援
    const idlePulse = computeNumBeamAssist({ idleSec: NUMBEAM_TIMING.idlePulseHintSec });
    assert.equal(idlePulse.showPulseHint, true);
    assert.equal(idlePulse.showHandGuide, false);
    const idleHand = computeNumBeamAssist({ idleSec: NUMBEAM_TIMING.idleHandGuideSec });
    assert.equal(idleHand.showHandGuide, true);

    // ミス・セーフティ発動時は10フレーム補助も再点灯
    const miss1 = computeNumBeamAssist({ consecutiveMisses: 1 });
    assert.equal(miss1.showPulseHint, true);
    assert.equal(miss1.showTenFrameAssist, true);
    const safety = computeNumBeamAssist({ safetyTriggered: true });
    assert.equal(safety.showHandGuide, true);
    assert.equal(safety.showTenFrameAssist, true);

    // NaN入力安全
    assert.deepEqual(computeNumBeamAssist({ idleSec: NaN, consecutiveMisses: NaN }), {
      showPulseHint: false,
      showHandGuide: false,
      showTenFrameAssist: false
    });

    // セッション獲得スター（1〜3）
    assert.equal(computeNumBeamStars(0, 8), 1);
    assert.equal(computeNumBeamStars(3, 8), 1);
    assert.equal(computeNumBeamStars(4, 8), 2);
    assert.equal(computeNumBeamStars(6, 8), 2);
    assert.equal(computeNumBeamStars(7, 8), 3);
    assert.equal(computeNumBeamStars(8, 8), 3);
    assert.equal(computeNumBeamStars(NaN, 0), 1);
  });
});
