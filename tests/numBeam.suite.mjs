import {
  NUMBEAM_MODES,
  NUMBEAM_ORB_MAX_VALUE,
  NUMBEAM_SESSION_WAVES,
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
import { createSeededRng } from "./pureHarness.mjs";

export function registerNumBeamTests({ describe, it, assert }) {
  describe("NumBeam Pure Logic", () => {
    it("generates dice layouts (1..5) and 2-row 5-frame layouts (6..10) with safe edge clamping", () => {
      assert.equal(NUMBEAM_SESSION_WAVES, 8);
      assert.equal(NUMBEAM_ORB_MAX_VALUE, 18);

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
        { label: "Tier1-merge", skill: 2.0, expectedMode: NUMBEAM_MODES.SUBITIZE },
        { label: "Tier1-fiveGroup", skill: 2.2, expectedMode: NUMBEAM_MODES.SUBITIZE },
        { label: "Tier2-fiveGroup", skill: 2.8, expectedMode: NUMBEAM_MODES.MAKE10 },
        { label: "Tier2-make10Full", skill: 3.8, expectedMode: NUMBEAM_MODES.MAKE10 },
        { label: "Tier3-carryAdd", skill: 4.5, expectedMode: NUMBEAM_MODES.CARRY_ADD },
        { label: "Tier4-borrowSub", skill: 7.5, expectedMode: NUMBEAM_MODES.BORROW_SUB },
        { label: "Tier4-mental", skill: 8.5, expectedMode: NUMBEAM_MODES.BORROW_SUB }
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
            if (sample.skill >= 2.1) {
              assert.ok(wave.target >= 6 && wave.target <= 9, `Tier1 fiveGroup target out of 6..9: ${wave.target}`);
              assert.equal(wave.promptDots.length, wave.target);
            } else {
              assert.ok(wave.target >= 1 && wave.target <= 5);
            }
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
            if (!params.showTenFrame) {
              assert.ok(
                wave.handOrbs.some((o) => o.value === wave.answerValue),
                `mental Tier4 (showTenFrame=false) must provide direct answer orb ${wave.answerValue}`
              );
            }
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

    it("evaluates exact clear, needed===0, step10 cherry break, partial charge, overshoot hint, and borrowSub without mutating state", () => {
      // 既に目標値到達済み (needed === 0) の場合は即 clear
      const alreadyDone = evaluateBeamShot({ mode: NUMBEAM_MODES.MAKE10, base: 10, charged: 10, target: 10 }, 1);
      assert.deepEqual(alreadyDone, {
        outcome: "clear",
        isExact: true,
        madeTen: false,
        nextCharged: 10,
        remaining: 0
      });
      const borrowDone = evaluateBeamShot({ mode: NUMBEAM_MODES.BORROW_SUB, answerValue: 5, target: 5, charged: 5 }, 2);
      assert.deepEqual(borrowDone, {
        outcome: "clear",
        isExact: true,
        madeTen: false,
        nextCharged: 5,
        remaining: 0
      });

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
      assert.equal(evaluateBeamShot(carryWave, 0).reason, "invalid");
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

      // メカニズム初登場（合体・くり上がり1手目）も0秒から指ガイドON
      const mech = computeNumBeamAssist({ isFirstEver: false, isMechanicIntro: true, idleSec: 0 });
      assert.equal(mech.showHandGuide, true);
      assert.equal(mech.showPulseHint, true);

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

    it("prevents consecutive duplicate waves across all 4 tiers including Tier 4 prevBase and prevTarget", () => {
      for (const skill of [1.5, 2.2, 2.8, 3.8, 4.5, 7.5, 8.5]) {
        const params = getNumBeamParams(skill);
        const rng = createSeededRng(1000 + Math.round(skill * 100));
        let prev = generateNumBeamWave(params, {}, rng);

        for (let step = 0; step < 200; step++) {
          const next = generateNumBeamWave(
            params,
            {
              prevTarget: prev.target,
              prevBase: prev.base,
              prevAddend: prev.addend,
              prevSubtrahend: prev.subtrahend
            },
            rng
          );

          if (next.mode === NUMBEAM_MODES.SUBITIZE) {
            assert.notEqual(next.target, prev.target, `Tier1 consecutive target repeated at skill=${skill}`);
          } else if (next.mode === NUMBEAM_MODES.MAKE10) {
            assert.notEqual(next.base, prev.base, `Tier2 consecutive base repeated at skill=${skill}`);
            assert.notEqual(next.answerValue, prev.answerValue, `Tier2 consecutive answer repeated at skill=${skill}`);
          } else if (next.mode === NUMBEAM_MODES.CARRY_ADD) {
            assert.notEqual(next.addend, prev.addend, `Tier3 consecutive addend repeated at skill=${skill}`);
            assert.equal(
              next.base === prev.base && next.addend === prev.addend,
              false,
              `Tier3 consecutive pair repeated at skill=${skill}`
            );
          } else if (next.mode === NUMBEAM_MODES.BORROW_SUB) {
            assert.notEqual(next.minuend, prev.minuend, `Tier4 consecutive minuend (prevBase) repeated at skill=${skill}`);
            assert.notEqual(next.target, prev.target, `Tier4 consecutive answer (prevTarget) repeated at skill=${skill}`);
            assert.equal(
              next.minuend === prev.minuend && next.subtrahend === prev.subtrahend,
              false,
              `Tier4 consecutive expression repeated at skill=${skill}`
            );
          }
          prev = next;
        }
      }
    });

    it("prevents duplicate dummy orbs across orbCount=3..6 and accepts pre-merged CARRY_ADD orbs in isWaveSolvable", () => {
      for (const skill of [1.5, 2.0, 2.2, 3.0, 3.8, 5.0, 7.5, 8.5]) {
        const baseParams = getNumBeamParams(skill);
        for (const orbCount of [3, 4, 5, 6]) {
          const params = { ...baseParams, orbCount };
          for (let seed = 1; seed <= 100; seed++) {
            const rng = createSeededRng(seed * 31 + orbCount * 7 + Math.round(skill * 10));
            const wave = generateNumBeamWave(params, {}, rng);
            assert.equal(wave.handOrbs.length, orbCount);
            assert.equal(isWaveSolvable(wave), true);

            const orbValues = wave.handOrbs.map((o) => o.value);
            const reqUniqueCount = new Set(wave.requiredValues).size;
            const expectedUniqueCount = orbCount - (wave.requiredValues.length - reqUniqueCount);
            assert.equal(
              new Set(orbValues).size,
              expectedUniqueCount,
              `duplicate dummy orb detected: skill=${skill}, orbCount=${orbCount}, req=${wave.requiredValues}, hand=${orbValues}`
            );
          }
        }
      }

      // CARRY_ADD で既に toTen + remainder を合体して [needed] 1個にした状態も可解と判定すること
      const mergedCarryWave = {
        tier: 3,
        mode: NUMBEAM_MODES.CARRY_ADD,
        base: 8,
        charged: 8,
        target: 13,
        answerValue: 5,
        addend: 5,
        cherrySplit: { toTen: 2, remainder: 3 },
        handOrbs: [
          { id: "orb_0+orb_1", value: 5, parts: [2, 3], isMerged: true },
          { id: "orb_2", value: 1, parts: [1], isMerged: false },
          { id: "orb_3", value: 7, parts: [7], isMerged: false }
        ]
      };
      assert.equal(isWaveSolvable(mergedCarryWave), true);
    });

    it("rejects unsolvable hands/null inputs in isWaveSolvable and accepts 2-orb BORROW_SUB genkaho hands", () => {
      // 空手札 / null / undefined
      assert.equal(isWaveSolvable(null), false);
      assert.equal(isWaveSolvable(undefined), false);
      assert.equal(isWaveSolvable({}), false);
      assert.equal(isWaveSolvable({ mode: NUMBEAM_MODES.SUBITIZE, target: 4, charged: 0, handOrbs: [] }), false);

      // 合計しても target に届かない不可解手札
      assert.equal(
        isWaveSolvable({
          mode: NUMBEAM_MODES.MAKE10,
          base: 0,
          charged: 0,
          target: 10,
          handOrbs: [{ value: 1 }, { value: 2 }, { value: 3 }]
        }),
        false
      );

      // CARRY_ADD で c1 === c2 (8 + 4 -> toTen=2, remainder=2) なのに「2」が1個しかない手札は不可解
      assert.equal(
        isWaveSolvable({
          mode: NUMBEAM_MODES.CARRY_ADD,
          base: 8,
          charged: 8,
          target: 12,
          cherrySplit: { toTen: 2, remainder: 2 },
          handOrbs: [{ value: 2 }, { value: 1 }, { value: 9 }]
        }),
        false
      );

      // BORROW_SUB の減加法2オーブ [fromTen, ones] 解（13 - 5 = 8 -> fromTen=5, ones=3）で true
      assert.equal(
        isWaveSolvable({
          mode: NUMBEAM_MODES.BORROW_SUB,
          minuend: 13,
          subtrahend: 5,
          answerValue: 8,
          target: 8,
          charged: 0,
          cherrySplit: { fromTen: 5, ones: 3 },
          handOrbs: [{ value: 5 }, { value: 3 }, { value: 1 }, { value: 9 }]
        }),
        true
      );

      // BORROW_SUB で直撃値も2オーブ和も存在しない不可解手札は false
      assert.equal(
        isWaveSolvable({
          mode: NUMBEAM_MODES.BORROW_SUB,
          minuend: 13,
          subtrahend: 5,
          answerValue: 8,
          target: 8,
          charged: 0,
          cherrySplit: { fromTen: 5, ones: 3 },
          handOrbs: [{ value: 1 }, { value: 2 }, { value: 4 }, { value: 9 }]
        }),
        false
      );

      // needed <= 0 は解決済みとして true
      assert.equal(
        isWaveSolvable({
          mode: NUMBEAM_MODES.MAKE10,
          charged: 10,
          target: 10,
          handOrbs: [{ value: 1 }]
        }),
        true
      );
    });

    it("enforces difficulty boundaries across 5-group subitizing (6..9), make10, carryAdd, and high-skill borrowSub", () => {
      // Tier 1 前半 (skill < 2.1): 1..5 サイコロ配置
      const earlySub = getNumBeamParams(2.0);
      assert.equal(earlySub.tier, 1);
      assert.equal(earlySub.maxTarget, 5);

      // Tier 1 後半 (skill >= 2.1): 6..9 の 5のまとまり配置（上段5 + 下段k）
      const fiveGroupSub = getNumBeamParams(2.1);
      assert.equal(fiveGroupSub.tier, 1);
      assert.equal(fiveGroupSub.maxTarget, 9);
      const seenTargets = new Set();
      let sawFivePlusSplit = false;
      const rngFive = createSeededRng(4242);
      for (let i = 0; i < 120; i++) {
        const w = generateNumBeamWave(fiveGroupSub, {}, rngFive);
        seenTargets.add(w.target);
        assert.ok(w.target >= 6 && w.target <= 9);
        assert.equal(w.promptDots.length, w.target);
        assert.equal(w.promptDots.slice(0, 5).every((d) => d.y === w.promptDots[0].y), true);
        if (w.requiredValues.length === 2 && w.requiredValues[0] === 5 && w.requiredValues[1] === w.target - 5) {
          sawFivePlusSplit = true;
        }
      }
      assert.deepEqual([...seenTargets].sort(), [6, 7, 8, 9]);
      assert.equal(sawFivePlusSplit, true, "Tier1 5-group phase should generate [5, k] merge pairs");

      // Tier 4 境界: skill < 7.8 は ten-frame 有りで減加法合体あり / skill >= 7.8 は ten-frame 無しで正解オーブ常時あり
      const visualBorrow = getNumBeamParams(7.7);
      const mentalBorrow = getNumBeamParams(7.8);
      assert.equal(visualBorrow.showTenFrame, true);
      assert.equal(mentalBorrow.showTenFrame, false);

      let sawMergeOnlyVisual = false;
      const rngBorrow = createSeededRng(7878);
      for (let i = 0; i < 120; i++) {
        const wVis = generateNumBeamWave(visualBorrow, {}, rngBorrow);
        if (wVis.requiredValues.length === 2) {
          sawMergeOnlyVisual = true;
          assert.equal(wVis.hintOrbValues.reduce((a, b) => a + b, 0), wVis.answerValue);
        }
        const wMen = generateNumBeamWave(mentalBorrow, {}, rngBorrow);
        assert.ok(wMen.handOrbs.some((o) => o.value === wMen.answerValue));
        assert.deepEqual(wMen.hintOrbValues, [wMen.answerValue]);
      }
      assert.equal(sawMergeOnlyVisual, true, "Tier4 with ten-frame should mix genkaho merge waves");

      // BORROW_SUB 途中チャージ（10から引いた分の一部 -> 10から引いた分完了 -> 1の位加算完了）の段階遷移
      const borrowStepWave = {
        mode: NUMBEAM_MODES.BORROW_SUB,
        minuend: 14,
        subtrahend: 6,
        answerValue: 8,
        target: 8,
        charged: 0,
        cherrySplit: { fromTen: 4, ones: 4 }
      };
      const part1 = evaluateBeamShot(borrowStepWave, 2);
      assert.equal(part1.outcome, "charge");
      assert.equal(part1.nextCharged, 2);
      assert.equal(part1.remaining, 6);

      const part2 = evaluateBeamShot({ ...borrowStepWave, charged: part1.nextCharged }, 2);
      assert.equal(part2.outcome, "charge");
      assert.equal(part2.nextCharged, 4);
      assert.equal(part2.nextCharged >= borrowStepWave.cherrySplit.fromTen, true);

      const part3 = evaluateBeamShot({ ...borrowStepWave, charged: part2.nextCharged }, 4);
      assert.equal(part3.outcome, "clear");
      assert.equal(part3.nextCharged, 8);
    });
  });
}
