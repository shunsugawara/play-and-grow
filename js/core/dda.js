/**
 * Dynamic Difficulty Adjustment (DDA) Engine
 * 純粋関数のみで構成され、DOM/Canvasに一切依存しない。
 */

export const SKILL_MIN = 0.0;
export const SKILL_MAX = 10.0;

export const LEARNING_RATE_UP = 0.35;
export const LEARNING_RATE_DOWN = 0.50;
export const SAFETY_DROP_STREAK = 3;
export const SAFETY_DROP_AMOUNT = 0.50;

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function round2(value) {
  return Math.round(value * 100) / 100;
}

/**
 * 1回の試行（ヒットまたはミス）に基づき、新しいDDA状態を純粋に算出する。
 * @param {object} current - { skill, streak, missStreak, hits, misses, avgReactionMs, bestCombo }
 * @param {object} outcome - { success: boolean, reactionMs?: number, targetMs?: number }
 * @returns {object} 更新後の状態と safetyTriggered フラグ
 */
export function updateDDAState(current, outcome) {
  const prevSkill = clamp(Number(current.skill ?? 2.0), SKILL_MIN, SKILL_MAX);
  const prevStreak = Math.max(0, Number(current.streak ?? 0));
  const prevMissStreak = Math.max(0, Number(current.missStreak ?? 0));
  const prevHits = Math.max(0, Number(current.hits ?? 0));
  const prevMisses = Math.max(0, Number(current.misses ?? 0));
  const prevAvgMs = Math.max(0, Number(current.avgReactionMs ?? 0));
  const prevBestCombo = Math.max(0, Number(current.bestCombo ?? 0));

  const targetMs = Math.max(300, Number(outcome.targetMs ?? 1500));
  const reactionMs = Math.max(100, Number(outcome.reactionMs ?? targetMs));

  if (outcome.success) {
    const streak = prevStreak + 1;
    const speedRatio = clamp((targetMs - reactionMs) / targetMs, -0.3, 1.0);
    const streakBonus = (0.15 * Math.min(streak, 4)) / 4;
    const perf = 0.50 + 0.40 * speedRatio + streakBonus;
    const nextSkill = round2(clamp(prevSkill + LEARNING_RATE_UP * perf, SKILL_MIN, SKILL_MAX));

    const hits = prevHits + 1;
    const avgReactionMs = prevHits === 0
      ? Math.round(reactionMs)
      : Math.round(prevAvgMs * 0.8 + reactionMs * 0.2);

    return {
      skill: nextSkill,
      streak,
      missStreak: 0,
      hits,
      misses: prevMisses,
      avgReactionMs,
      bestCombo: Math.max(prevBestCombo, streak),
      safetyTriggered: false
    };
  }

  const missStreak = prevMissStreak + 1;
  const missPenalty = -(0.60 + 0.25 * Math.min(missStreak - 1, 2));
  const safetyTriggered = missStreak >= SAFETY_DROP_STREAK;
  const safetyDrop = safetyTriggered ? SAFETY_DROP_AMOUNT : 0;

  const nextSkill = round2(
    clamp(prevSkill + LEARNING_RATE_DOWN * missPenalty - safetyDrop, SKILL_MIN, SKILL_MAX)
  );

  return {
    skill: nextSkill,
    streak: 0,
    missStreak,
    hits: prevHits,
    misses: prevMisses + 1,
    avgReactionMs: prevAvgMs,
    bestCombo: prevBestCombo,
    safetyTriggered
  };
}

/**
 * Game 1: StarStep（記憶 × リズム空間ホップ）パラメータ算出
 */
export function getStarStepParams(skill) {
  const s = clamp(Number(skill ?? 1.5), SKILL_MIN, SKILL_MAX);
  const u = s / SKILL_MAX;

  const gridSize = s >= 6.5 ? 4 : 3;
  const sequenceLength = Math.round(2 + 4 * u); // 2..6
  const bpm = Math.round(76 + 40 * u);          // 76..116
  const rotateTwist = s >= 5.5;
  const rotateChance = rotateTwist ? round2(clamp(0.35 + ((s - 5.5) / 4.5) * 0.4, 0.35, 0.75)) : 0;
  const hintPulse = round2(clamp(1.0 - u * 1.4, 0, 1));
  const targetReactionMs = Math.round(1650 - 650 * u);

  return {
    skill: s,
    gridSize,
    sequenceLength,
    bpm,
    beatIntervalMs: Math.round(60000 / bpm),
    rotateTwist,
    rotateChance,
    hintPulse,
    targetReactionMs
  };
}

/**
 * Game 2: SpinGate（空間回転 × 並行記憶アクション）パラメータ算出
 */
export function getSpinGateParams(skill) {
  const s = clamp(Number(skill ?? 1.5), SKILL_MIN, SKILL_MAX);
  const u = s / SKILL_MAX;

  const lanes = s >= 3.0 ? 3 : 2;
  const fallSpeed = Math.round(85 + 130 * u); // px/sec (論理高さ640px基準)
  const shapeTier = s < 3.0 ? 1 : (s < 6.5 ? 2 : 3);
  const curtainOpacity = s < 3.5 ? 0 : round2(clamp((s - 3.5) / 6.5, 0.15, 0.92));
  const previewNext = s >= 6.0;
  const targetReactionMs = Math.round(2400 - 1000 * u);

  return {
    skill: s,
    lanes,
    fallSpeed,
    shapeTier,
    curtainOpacity,
    previewNext,
    targetReactionMs
  };
}

/**
 * Game 3: OrbitCatch（軌道予測 × 順序記憶キャッチ）パラメータ算出
 */
export function getOrbitCatchParams(skill) {
  const s = clamp(Number(skill ?? 1.5), SKILL_MIN, SKILL_MAX);
  const u = s / SKILL_MAX;

  const ballSpeed = Math.round(150 + 200 * u); // px/sec
  const maxBounces = s < 2.5 ? 0 : (s < 6.0 ? 1 : 2);
  const guideRatio = round2(clamp(1.0 - 0.85 * u, 0.22, 1.0));
  const orderLength = s < 3.5 ? 1 : (s < 7.0 ? 2 : 3);
  const memoryFade = s >= 4.5;
  const hazardChance = round2(clamp(0.15 + 0.27 * u, 0.15, 0.42));
  const catcherWidthRatio = round2(clamp(0.28 - 0.08 * u, 0.18, 0.28));
  const targetReactionMs = Math.round(2000 - 750 * u);

  return {
    skill: s,
    ballSpeed,
    maxBounces,
    guideRatio,
    orderLength,
    memoryFade,
    hazardChance,
    catcherWidthRatio,
    targetReactionMs
  };
}

/**
 * Game 4/5: HiraganaBeat & KanjiSlash（書き順なぞり × リズムアクション）パラメータ算出
 */
export function getTraceRhythmParams(skill) {
  const s = clamp(Number(skill ?? 1.5), SKILL_MIN, SKILL_MAX);
  const u = s / SKILL_MAX;

  const bpm = Math.round(78 + 38 * u); // 78..116
  const tolerance = round2(clamp(0.18 - 0.055 * u, 0.125, 0.18));
  const maxTier = s >= 3.2 ? 2 : 1;
  const ghostGuide = s >= 6.0;
  const guideOpacity = ghostGuide ? round2(clamp(0.45 - (s - 6.0) * 0.07, 0.16, 0.45)) : 0.85;
  const targetReactionMs = Math.round(2400 - 1100 * u);

  return {
    skill: s,
    bpm,
    beatIntervalMs: Math.round(60000 / bpm),
    tolerance,
    maxTier,
    ghostGuide,
    guideOpacity,
    targetReactionMs
  };
}

/**
 * Game 6: ReadHop（よんで ぴょん！音読×読解アクション）パラメータ算出
 */
export function getReadHopParams(skill) {
  const s = clamp(Number(skill ?? 1.5), SKILL_MIN, SKILL_MAX);
  const u = s / SKILL_MAX;

  const maxTier = s < 2.8 ? 1 : (s < 5.8 ? 2 : 3);
  const rubyOpacity = s >= 8.0 ? 0.45 : 0.95;
  const bubbleFloatSpeed = round2(1.6 + 1.4 * u);
  const targetReactionMs = Math.round(2800 - 1100 * u);

  return {
    skill: s,
    maxTier,
    rubyOpacity,
    bubbleFloatSpeed,
    targetReactionMs
  };
}

/**
 * 保護者ダッシュボード用の2大認知ドメインスコア（0..100）を算出する。
 */
export function computeDomainScores(gamesMap) {
  const star = clamp(Number(gamesMap?.starStep?.skill ?? 1.5), SKILL_MIN, SKILL_MAX);
  const spin = clamp(Number(gamesMap?.spinGate?.skill ?? 1.5), SKILL_MIN, SKILL_MAX);
  const orbit = clamp(Number(gamesMap?.orbitCatch?.skill ?? 1.5), SKILL_MIN, SKILL_MAX);

  const hasTrace = gamesMap?.hiraganaBeat !== undefined || gamesMap?.kanjiSlash !== undefined;
  if (!hasTrace) {
    const spatial = Math.round((0.40 * spin + 0.35 * orbit + 0.25 * star) * 10);
    const workingMemory = Math.round((0.45 * star + 0.30 * orbit + 0.25 * spin) * 10);
    return {
      spatial: clamp(spatial, 0, 100),
      workingMemory: clamp(workingMemory, 0, 100)
    };
  }

  const hira = clamp(Number(gamesMap?.hiraganaBeat?.skill ?? 1.5), SKILL_MIN, SKILL_MAX);
  const kanji = clamp(Number(gamesMap?.kanjiSlash?.skill ?? 1.5), SKILL_MIN, SKILL_MAX);
  const traceAvg = (hira + kanji) / 2;

  // なぞり書き（字形空間把握＋筆順の順序記憶）を両ドメインへ統合
  const spatial = Math.round((0.32 * spin + 0.28 * orbit + 0.20 * star + 0.20 * traceAvg) * 10);
  const workingMemory = Math.round((0.35 * star + 0.25 * orbit + 0.20 * spin + 0.20 * traceAvg) * 10);

  return {
    spatial: clamp(spatial, 0, 100),
    workingMemory: clamp(workingMemory, 0, 100)
  };
}
