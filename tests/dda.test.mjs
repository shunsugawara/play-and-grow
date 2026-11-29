import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  updateDDAState,
  getStarStepParams,
  getSpinGateParams,
  getOrbitCatchParams,
  getTraceRhythmParams,
  getReadHopParams,
  getNumBeamParams,
  computeDomainScores,
  GAME_DDA_WEIGHTS,
  getGameDDAWeight,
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
    const sgMid7 = getSpinGateParams(4.5);
    const sgHigh = getSpinGateParams(8.5);
    assert.equal(sgLow.lanes, 2);
    assert.equal(sgMid7.lanes, 3);
    assert.equal(sgHigh.lanes, 3);
    assert.equal(sgLow.curtainOpacity, 0);
    assert.ok(sgMid7.curtainOpacity >= 0.55, "7yo initial profile (skill 4.5) should have active curtain opacity >= 0.55");
    assert.ok(sgHigh.curtainOpacity > sgMid7.curtainOpacity && sgHigh.curtainOpacity <= 0.98);
    assert.ok(sgMid7.curtainBottomRatio >= 0.48 && sgMid7.curtainBottomRatio <= 0.58);
    assert.ok(sgHigh.curtainBottomRatio > sgMid7.curtainBottomRatio);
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

  it("fires safetyTriggered only at multiples of SAFETY_DROP_STREAK (no 4th/5th miss crash)", () => {
    let s = { skill: 4.5, streak: 0, missStreak: 0, hits: 0, misses: 0, avgReactionMs: 0, bestCombo: 0 };
    const results = [];
    for (let i = 0; i < 6; i++) {
      s = updateDDAState(s, { success: false });
      results.push(s);
    }
    assert.deepEqual(
      results.map((r) => r.safetyTriggered),
      [false, false, true, false, false, true]
    );
    assert.ok(results[4].skill > 1.0, `5 consecutive misses from 4.5 should not crash to 0.0 (got ${results[4].skill})`);
    assert.ok(results[2].skill - results[3].skill < results[1].skill - results[2].skill);
  });

  it("normalizes skill gain across games using GAME_DDA_WEIGHTS (~+1.0 to +1.5 per full session)", () => {
    const simulate = (startSkill, count, weight, reactionMs, targetMs) => {
      let s = { skill: startSkill, streak: 0, missStreak: 0, hits: 0, misses: 0, avgReactionMs: 0, bestCombo: 0 };
      for (let i = 0; i < count; i++) {
        s = updateDDAState(s, { success: true, reactionMs, targetMs, weight });
      }
      return s.skill;
    };

    // 5歳(chick=1.5)がひらがな1セッション(12画)全勝しても +1.0〜+1.5 程度に収まり記憶モード(>=6.0)に急騰しない
    const chickHira = simulate(1.5, 12, GAME_DDA_WEIGHTS.hiraganaBeat, 1400, 3200);
    assert.ok(chickHira - 1.5 >= 0.9 && chickHira - 1.5 <= 1.5, `expected ~+1.2 gain, got +${(chickHira - 1.5).toFixed(2)}`);
    assert.equal(getTraceRhythmParams(chickHira).ghostGuide, false);

    // 7歳(fox=4.5)が漢字1セッション(12画)全勝しても >=9.0 にカンストしない
    const foxKanji = simulate(4.5, 12, GAME_DDA_WEIGHTS.kanjiSlash, 1400, 3200);
    assert.ok(foxKanji < 6.5, `7yo 1 session kanji should not jump to >=9.0 (got ${foxKanji})`);

    // StarStep(5回)・SpinGate(7回)・OrbitCatch(9回)・ReadHop(4回)も同様の上昇帯に揃う
    const starAfter = simulate(1.5, 5, getGameDDAWeight("starStep"), 800, 1650);
    const spinAfter = simulate(1.5, 7, getGameDDAWeight("spinGate"), 1200, 2400);
    const orbitAfter = simulate(1.5, 9, getGameDDAWeight("orbitCatch"), 1000, 2000);
    const readAfter = simulate(1.5, 4, getGameDDAWeight("readHop"), 1200, 2800);
    for (const [name, val] of [["starStep", starAfter], ["spinGate", spinAfter], ["orbitCatch", orbitAfter], ["readHop", readAfter]]) {
      const gain = val - 1.5;
      assert.ok(gain >= 0.85 && gain <= 1.7, `${name} session gain out of band: +${gain.toFixed(2)}`);
    }
  });

  it("ramps SpinGate curtainOpacity and ReadHop rubyOpacity continuously across 5yo-7yo boundary", () => {
    const sg25 = getSpinGateParams(2.5);
    const sg30 = getSpinGateParams(3.0);
    const sg35 = getSpinGateParams(3.5);
    const sg45 = getSpinGateParams(4.5);
    assert.equal(sg25.curtainOpacity, 0);
    assert.ok(sg30.curtainOpacity > 0 && sg30.curtainOpacity < sg35.curtainOpacity);
    assert.ok(sg35.curtainOpacity < sg45.curtainOpacity);
    assert.ok(sg35.curtainOpacity - sg30.curtainOpacity < 0.25, "curtainOpacity must ramp smoothly");
    assert.ok(sg45.curtainOpacity >= 0.55);

    const rh15 = getReadHopParams(1.5);
    const rh45 = getReadHopParams(4.5);
    const rh65 = getReadHopParams(6.5);
    const rh85 = getReadHopParams(8.5);
    assert.equal(rh15.rubyOpacity, 0.95);
    assert.ok(rh45.rubyOpacity < rh15.rubyOpacity && rh45.rubyOpacity > rh65.rubyOpacity);
    assert.ok(rh65.rubyOpacity > rh85.rubyOpacity);
    assert.equal(rh85.rubyOpacity, 0.45);
  });

  it("integrates readHop into computeDomainScores while preserving 3/5-game backward compatibility", () => {
    const fiveGames = computeDomainScores({
      starStep: { skill: 5.0 },
      spinGate: { skill: 5.0 },
      orbitCatch: { skill: 5.0 },
      hiraganaBeat: { skill: 5.0 },
      kanjiSlash: { skill: 5.0 }
    });
    assert.deepEqual(fiveGames, { spatial: 50, workingMemory: 50 });

    const withLowRead = computeDomainScores({
      starStep: { skill: 5.0 },
      spinGate: { skill: 5.0 },
      orbitCatch: { skill: 5.0 },
      hiraganaBeat: { skill: 5.0 },
      kanjiSlash: { skill: 5.0 },
      readHop: { skill: 1.0 }
    });
    const withHighRead = computeDomainScores({
      starStep: { skill: 5.0 },
      spinGate: { skill: 5.0 },
      orbitCatch: { skill: 5.0 },
      hiraganaBeat: { skill: 5.0 },
      kanjiSlash: { skill: 5.0 },
      readHop: { skill: 9.0 }
    });
    assert.ok(withHighRead.workingMemory > withLowRead.workingMemory);
    assert.ok(withHighRead.spatial > withLowRead.spatial);

    // NaN 入力でもクラッシュしない
    const nanSafe = computeDomainScores({ starStep: { skill: NaN }, readHop: { skill: "bad" } });
    assert.ok(Number.isFinite(nanSafe.spatial) && Number.isFinite(nanSafe.workingMemory));
  });

  it("maps NumBeam params monotonically across 5yo-7yo boundaries and normalizes 8-wave session gain", () => {
    assert.equal(GAME_DDA_WEIGHTS.numBeam, 0.65);
    assert.equal(getGameDDAWeight("numBeam"), 0.65);

    const nb15 = getNumBeamParams(1.5); // 5歳初期
    const nb20 = getNumBeamParams(2.0); // 5歳合体解禁
    const nb30 = getNumBeamParams(3.0); // 5のまとまり＆10の補数
    const nb45 = getNumBeamParams(4.5); // 7歳初期（くり上がり）
    const nb70 = getNumBeamParams(7.0); // くり下がり
    const nb90 = getNumBeamParams(9.0); // 高DDA暗算フェード

    assert.equal(nb15.tier, 1);
    assert.equal(nb15.maxTarget, 5);
    assert.equal(nb15.orbCount, 3);
    assert.equal(nb15.allowMerge, false);
    assert.equal(nb15.showDotsOnOrb, "full");
    assert.equal(nb15.showTenFrame, true);

    assert.equal(nb20.tier, 1);
    assert.equal(nb20.allowMerge, true);

    assert.equal(nb30.tier, 2);
    assert.equal(nb30.maxTarget, 10);
    assert.equal(nb30.orbCount, 4);
    assert.equal(nb30.showDotsOnOrb, "full");

    assert.equal(nb45.tier, 3);
    assert.equal(nb45.maxTarget, 18);
    assert.equal(nb45.orbCount, 4);
    assert.equal(nb45.showDotsOnOrb, "partial");
    assert.equal(nb45.showTenFrame, true);

    assert.equal(nb70.tier, 4);
    assert.equal(nb70.maxTarget, 18);
    assert.equal(nb70.orbCount, 5);
    assert.equal(nb70.showDotsOnOrb, "none");
    assert.equal(nb70.showTenFrame, true);

    assert.equal(nb90.tier, 4);
    assert.equal(nb90.showTenFrame, false);

    // 0.0..10.0 で単調遷移を検証
    let prev = getNumBeamParams(0.0);
    for (let i = 1; i <= 20; i++) {
      const cur = getNumBeamParams(i * 0.5);
      assert.ok(cur.tier >= prev.tier);
      assert.ok(cur.maxTarget >= prev.maxTarget);
      assert.ok(cur.orbCount >= prev.orbCount);
      assert.ok(cur.fallSpeed >= prev.fallSpeed);
      assert.ok(cur.targetReactionMs <= prev.targetReactionMs);
      prev = cur;
    }

    // NaN 入力フォールバック
    const nanParams = getNumBeamParams(NaN);
    assert.equal(nanParams.skill, 1.5);
    assert.equal(nanParams.tier, 1);

    // 8ウェーブ全勝で +0.85〜+1.7 帯に収まり、5歳(1.5)が1プレイでTier3(>=4.2)へ急騰しない
    let s = { skill: 1.5, streak: 0, missStreak: 0, hits: 0, misses: 0, avgReactionMs: 0, bestCombo: 0 };
    for (let i = 0; i < 8; i++) {
      s = updateDDAState(s, { success: true, reactionMs: 2200, targetMs: 3960, weight: GAME_DDA_WEIGHTS.numBeam });
    }
    const gain = s.skill - 1.5;
    assert.ok(gain >= 0.85 && gain <= 1.7, `numBeam 8-wave gain out of band: +${gain.toFixed(2)}`);
    assert.ok(s.skill < 4.2, `5yo 1 session must not jump into Tier3 carryAdd (got ${s.skill})`);
  });

  it("integrates numBeam into computeDomainScores while preserving 3/5/6-game backward compatibility", () => {
    const sixGames = {
      starStep: { skill: 5.0 },
      spinGate: { skill: 6.0 },
      orbitCatch: { skill: 4.0 },
      hiraganaBeat: { skill: 5.0 },
      kanjiSlash: { skill: 5.0 },
      readHop: { skill: 5.0 }
    };
    // numBeam未定義の6ゲームは従来計算と完全一致
    const sixScores = computeDomainScores(sixGames);
    assert.deepEqual(sixScores, { spatial: 51, workingMemory: 49 });

    const withLowNum = computeDomainScores({ ...sixGames, numBeam: { skill: 1.0 } });
    const withHighNum = computeDomainScores({ ...sixGames, numBeam: { skill: 9.0 } });
    assert.ok(withHighNum.workingMemory > withLowNum.workingMemory);
    assert.ok(withHighNum.spatial > withLowNum.spatial);
    assert.ok(
      withHighNum.workingMemory - withLowNum.workingMemory > withHighNum.spatial - withLowNum.spatial,
      "numBeam should weight workingMemory higher than spatial"
    );

    const allFive = computeDomainScores({
      starStep: { skill: 5.0 },
      spinGate: { skill: 5.0 },
      orbitCatch: { skill: 5.0 },
      hiraganaBeat: { skill: 5.0 },
      kanjiSlash: { skill: 5.0 },
      readHop: { skill: 5.0 },
      numBeam: { skill: 5.0 }
    });
    assert.deepEqual(allFive, { spatial: 50, workingMemory: 50 });

    const nanSafe = computeDomainScores({ ...sixGames, numBeam: { skill: NaN } });
    assert.ok(Number.isFinite(nanSafe.spatial) && Number.isFinite(nanSafe.workingMemory));
  });
});
