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

export const GAME_DDA_WEIGHTS = Object.freeze({
  starStep: 1.0,
  readHop: 1.0,
  spinGate: 0.75,
  orbitCatch: 0.65,
  numBeam: 0.65,
  hiraganaBeat: 0.35,
  kanjiSlash: 0.35
});

export function getGameDDAWeight(gameId) {
  return GAME_DDA_WEIGHTS[gameId] ?? 1.0;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function round2(value) {
  return Math.round(value * 100) / 100;
}

function finiteOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * 1回の試行（ヒットまたはミス）に基づき、新しいDDA状態を純粋に算出する。
 * @param {object} current - { skill, streak, missStreak, hits, misses, avgReactionMs, bestCombo }
 * @param {object} outcome - { success: boolean, reactionMs?: number, targetMs?: number, weight?: number }
 * @returns {object} 更新後の状態と safetyTriggered フラグ
 */
export function updateDDAState(current, outcome) {
  const safeCurrent = current && typeof current === "object" ? current : {};
  const safeOutcome = outcome && typeof outcome === "object" ? outcome : {};

  const prevSkill = clamp(finiteOr(safeCurrent.skill, 2.0), SKILL_MIN, SKILL_MAX);
  const prevStreak = Math.max(0, finiteOr(safeCurrent.streak, 0));
  const prevMissStreak = Math.max(0, finiteOr(safeCurrent.missStreak, 0));
  const prevHits = Math.max(0, finiteOr(safeCurrent.hits, 0));
  const prevMisses = Math.max(0, finiteOr(safeCurrent.misses, 0));
  const prevAvgMs = Math.max(0, finiteOr(safeCurrent.avgReactionMs, 0));
  const prevBestCombo = Math.max(0, finiteOr(safeCurrent.bestCombo, 0));

  const targetMs = Math.max(300, finiteOr(safeOutcome.targetMs, 1500));
  const reactionMs = Math.max(100, finiteOr(safeOutcome.reactionMs, targetMs));
  const rawWeight = Number(safeOutcome.weight);
  const weight = Number.isFinite(rawWeight) && rawWeight > 0 ? rawWeight : 1.0;

  if (safeOutcome.success) {
    const streak = prevStreak + 1;
    const speedRatio = clamp((targetMs - reactionMs) / targetMs, -0.3, 1.0);
    const streakBonus = (0.15 * Math.min(streak, 4)) / 4;
    const perf = 0.50 + 0.40 * speedRatio + streakBonus;
    const nextSkill = round2(clamp(prevSkill + LEARNING_RATE_UP * perf * weight, SKILL_MIN, SKILL_MAX));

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
  // 3連続・6連続…の周期のみ1回発動し、4〜5連続ミス時の連続暴落を防止
  const safetyTriggered = missStreak >= SAFETY_DROP_STREAK && missStreak % SAFETY_DROP_STREAK === 0;
  const safetyDrop = safetyTriggered ? SAFETY_DROP_AMOUNT * weight : 0;

  const nextSkill = round2(
    clamp(prevSkill + LEARNING_RATE_DOWN * missPenalty * weight - safetyDrop, SKILL_MIN, SKILL_MAX)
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
  const s = clamp(finiteOr(skill, 1.5), SKILL_MIN, SKILL_MAX);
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
  const s = clamp(finiteOr(skill, 1.5), SKILL_MIN, SKILL_MAX);
  const u = s / SKILL_MAX;

  const lanes = s >= 3.0 ? 3 : 2;
  const fallSpeed = Math.round(85 + 130 * u); // px/sec (論理高さ640px基準)
  const shapeTier = s < 3.0 ? 1 : (s < 6.5 ? 2 : 3);
  // 5歳〜7歳境界の急激なジャンプを防ぎ、2.5..4.5で連続立ち上げ（4.5時は0.55以上を維持）
  const curtainOpacity = s <= 2.5
    ? 0
    : s < 4.5
      ? round2(((s - 2.5) / 2.0) * 0.55)
      : round2(clamp(0.55 + ((s - 4.5) / 5.5) * 0.43, 0.55, 0.98));
  const curtainBottomRatio = s < 3.5 ? 0.48 : round2(clamp(0.48 + ((s - 3.5) / 6.5) * 0.10, 0.48, 0.58));
  const previewNext = s >= 6.0;
  const targetReactionMs = Math.round(2400 - 1000 * u);

  return {
    skill: s,
    lanes,
    fallSpeed,
    shapeTier,
    curtainOpacity,
    curtainBottomRatio,
    previewNext,
    targetReactionMs
  };
}

/**
 * Game 3: OrbitCatch（軌道予測 × 順序記憶キャッチ）パラメータ算出
 */
export function getOrbitCatchParams(skill) {
  const s = clamp(finiteOr(skill, 1.5), SKILL_MIN, SKILL_MAX);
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
  const s = clamp(finiteOr(skill, 1.5), SKILL_MIN, SKILL_MAX);
  const u = s / SKILL_MAX;

  const bpm = Math.round(78 + 38 * u); // 78..116
  // 高DDA時は記憶なぞり（心眼スラッシュ）に移行するため許容幅下限を 0.145 へ緩和
  const tolerance = Math.round(clamp(0.18 - 0.035 * u, 0.145, 0.18) * 1000) / 1000;
  const maxTier = s >= 3.2 ? 2 : 1;
  const ghostGuide = s >= 6.0;
  const memoryNoHint = s >= 8.0;
  const guideOpacity = ghostGuide ? round2(clamp(0.45 - (s - 6.0) * 0.07, 0.16, 0.45)) : 0.85;
  const targetReactionMs = Math.round(3200 - 1200 * u);

  return {
    skill: s,
    bpm,
    beatIntervalMs: Math.round(60000 / bpm),
    tolerance,
    maxTier,
    ghostGuide,
    memoryNoHint,
    guideOpacity,
    targetReactionMs
  };
}

/**
 * Game 6: ReadHop（よんで ぴょん！音読×読解アクション）パラメータ算出
 */
export function getReadHopParams(skill) {
  const s = clamp(finiteOr(skill, 1.5), SKILL_MIN, SKILL_MAX);
  const u = s / SKILL_MAX;

  const maxTier = s < 2.8 ? 1 : (s < 5.8 ? 2 : 3);
  // 段階的フェード（4.0以下は0.95固定、4.0..8.5で0.95→0.45へ連続減衰）
  const rubyOpacity = s <= 4.0
    ? 0.95
    : round2(clamp(0.95 - ((s - 4.0) / 4.5) * 0.50, 0.45, 0.95));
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
 * Game 7: NumBeam（かずの びーむ！数量感覚・10の補数・さくらんぼ計算アクション）パラメータ算出
 */
export function getNumBeamParams(skill) {
  const s = clamp(finiteOr(skill, 1.5), SKILL_MIN, SKILL_MAX);
  const u = s / SKILL_MAX;

  const tier = s < 2.5 ? 1 : (s < 4.2 ? 2 : (s < 6.8 ? 3 : 4));
  const mode = tier === 1 ? "subitize" : (tier === 2 ? "make10" : (tier === 3 ? "carryAdd" : "borrowSub"));
  const maxTarget = tier === 1 ? (s >= 2.1 ? 9 : 5) : (tier === 2 ? 10 : 18);
  const orbCount = s < 2.2 ? 3 : (s < 5.5 ? 4 : 5);
  const allowMerge = s >= 1.8;
  const showDotsOnOrb = s < 3.8 ? "full" : (s < 6.5 ? "partial" : "none");
  const dotOpacity = s < 3.8
    ? 1.0
    : s < 6.5
      ? round2(clamp(1.0 - ((s - 3.8) / 2.7) * 0.55, 0.45, 1.0))
      : 0;
  const showTenFrame = s < 7.8;
  const fallSpeed = Math.round(26 + 34 * u); // px/sec (論理高さ640px基準)
  const targetReactionMs = Math.round(4200 - 1600 * u);

  return {
    skill: s,
    tier,
    mode,
    maxTarget,
    orbCount,
    allowMerge,
    showDotsOnOrb,
    dotOpacity,
    showTenFrame,
    fallSpeed,
    targetReactionMs
  };
}

/**
 * 保護者ダッシュボード用の2大認知ドメインスコア（0..100）を算出する。
 */
export function computeDomainScores(gamesMap) {
  const star = clamp(finiteOr(gamesMap?.starStep?.skill, 1.5), SKILL_MIN, SKILL_MAX);
  const spin = clamp(finiteOr(gamesMap?.spinGate?.skill, 1.5), SKILL_MIN, SKILL_MAX);
  const orbit = clamp(finiteOr(gamesMap?.orbitCatch?.skill, 1.5), SKILL_MIN, SKILL_MAX);

  const hasTrace = gamesMap?.hiraganaBeat !== undefined || gamesMap?.kanjiSlash !== undefined;
  const hasRead = gamesMap?.readHop !== undefined;
  const hasNumBeam = gamesMap?.numBeam !== undefined;

  let baseSpatial;
  let baseWM;

  if (!hasTrace && !hasRead) {
    baseSpatial = 0.40 * spin + 0.35 * orbit + 0.25 * star;
    baseWM = 0.45 * star + 0.30 * orbit + 0.25 * spin;
  } else {
    const hira = clamp(finiteOr(gamesMap?.hiraganaBeat?.skill, 1.5), SKILL_MIN, SKILL_MAX);
    const kanji = clamp(finiteOr(gamesMap?.kanjiSlash?.skill, 1.5), SKILL_MIN, SKILL_MAX);
    const traceAvg = (hira + kanji) / 2;

    if (!hasRead) {
      // なぞり書き（字形空間把握＋筆順の順序記憶）を両ドメインへ統合
      baseSpatial = 0.32 * spin + 0.28 * orbit + 0.20 * star + 0.20 * traceAvg;
      baseWM = 0.35 * star + 0.25 * orbit + 0.20 * spin + 0.20 * traceAvg;
    } else {
      const read = clamp(finiteOr(gamesMap?.readHop?.skill, 1.5), SKILL_MIN, SKILL_MAX);
      if (!hasTrace) {
        baseSpatial = 0.36 * spin + 0.32 * orbit + 0.22 * star + 0.10 * read;
        baseWM = 0.36 * star + 0.24 * orbit + 0.20 * spin + 0.20 * read;
      } else {
        // 全6ゲーム統合（readHopの音読・読解記憶をワーキングメモリ中心に反映）
        baseSpatial = 0.30 * spin + 0.25 * orbit + 0.18 * star + 0.17 * traceAvg + 0.10 * read;
        baseWM = 0.30 * star + 0.20 * orbit + 0.15 * spin + 0.15 * traceAvg + 0.20 * read;
      }
    }
  }

  if (!hasNumBeam) {
    return {
      spatial: clamp(Math.round(baseSpatial * 10), 0, 100),
      workingMemory: clamp(Math.round(baseWM * 10), 0, 100)
    };
  }

  // NumBeam（暗算・補数保持をワーキングメモリへ、ドット配列・10フレーム構造把握を空間認識へ反映）
  const numBeam = clamp(finiteOr(gamesMap?.numBeam?.skill, 1.5), SKILL_MIN, SKILL_MAX);
  const spatial = Math.round((0.88 * baseSpatial + 0.12 * numBeam) * 10);
  const workingMemory = Math.round((0.82 * baseWM + 0.18 * numBeam) * 10);

  return {
    spatial: clamp(spatial, 0, 100),
    workingMemory: clamp(workingMemory, 0, 100)
  };
}

/**
 * 保護者ダッシュボード 5大能力レーダーチャート用の軸定義。
 * 上頂点から時計回り（空間認識 → ワーキングメモリ → 筆順/書字 → 音読/読解 → 数理感覚）に配置する。
 */
export const FIVE_ABILITY_AXES = Object.freeze([
  Object.freeze({
    key: "spatial",
    label: "空間認識",
    lines: Object.freeze(["空間認識"]),
    color: "#38bdf8",
    weights: Object.freeze({ spinGate: 0.45, orbitCatch: 0.35, starStep: 0.20 }),
    relatedGames: Object.freeze(["spinGate", "orbitCatch", "starStep"])
  }),
  Object.freeze({
    key: "workingMemory",
    label: "ワーキングメモリ",
    lines: Object.freeze(["ワーキング", "メモリ"]),
    color: "#fde047",
    weights: Object.freeze({ starStep: 0.40, spinGate: 0.25, orbitCatch: 0.20, numBeam: 0.15 }),
    relatedGames: Object.freeze(["starStep", "spinGate", "orbitCatch", "numBeam"])
  }),
  Object.freeze({
    key: "writing",
    label: "筆順/書字",
    lines: Object.freeze(["筆順 / 書字"]),
    color: "#fb923c",
    weights: Object.freeze({ hiraganaBeat: 0.50, kanjiSlash: 0.50 }),
    relatedGames: Object.freeze(["hiraganaBeat", "kanjiSlash"])
  }),
  Object.freeze({
    key: "reading",
    label: "音読/読解",
    lines: Object.freeze(["音読 / 読解"]),
    color: "#2dd4bf",
    weights: Object.freeze({ readHop: 1.00 }),
    relatedGames: Object.freeze(["readHop"])
  }),
  Object.freeze({
    key: "math",
    label: "数理感覚",
    lines: Object.freeze(["数理感覚"]),
    color: "#a78bfa",
    weights: Object.freeze({ numBeam: 1.00 }),
    relatedGames: Object.freeze(["numBeam"])
  })
]);

/**
 * 保護者ダッシュボード用の5大能力スコア（0..100）を純粋に算出する。
 * @param {object} gamesMap - profile.games
 * @param {object} [options] - { baselineSkill?: number }
 * @returns {object} 5軸スコア・年齢基準スコア・得意軸・おすすめの伸びしろ軸
 */
export function computeFiveAbilityScores(gamesMap, options = {}) {
  const safeGames = gamesMap && typeof gamesMap === "object" && !Array.isArray(gamesMap) ? gamesMap : {};
  const rawBaseline = options && typeof options === "object" ? options.baselineSkill : 1.5;
  const safeBaseline = round2(clamp(finiteOr(rawBaseline, 1.5), SKILL_MIN, SKILL_MAX));
  const baselineScore = clamp(Math.round(safeBaseline * 10), 0, 100);

  const axes = FIVE_ABILITY_AXES.map((axis) => {
    let weightedSum = 0;
    let totalWeight = 0;
    for (const [gameId, weight] of Object.entries(axis.weights)) {
      const skill = clamp(finiteOr(safeGames[gameId]?.skill, safeBaseline), SKILL_MIN, SKILL_MAX);
      weightedSum += weight * skill;
      totalWeight += weight;
    }
    const rawSkill = totalWeight > 0
      ? round2(clamp(weightedSum / totalWeight, SKILL_MIN, SKILL_MAX))
      : safeBaseline;
    const score = clamp(Math.round(rawSkill * 10), 0, 100);

    let plays = 0;
    for (const gameId of axis.relatedGames) {
      const rawPlays = finiteOr(safeGames[gameId]?.plays, 0);
      plays += Math.max(0, Math.round(rawPlays));
    }

    return {
      key: axis.key,
      label: axis.label,
      lines: [...axis.lines],
      score,
      rawSkill,
      plays,
      practiced: plays > 0,
      color: axis.color,
      relatedGames: [...axis.relatedGames]
    };
  });

  const byKey = {};
  for (const ax of axes) {
    byKey[ax.key] = ax;
  }

  // 一番得意な能力：プレイ済み軸があればその最高値、なければ全体から最高値
  const practicedAxes = axes.filter((ax) => ax.practiced);
  const strongestPool = practicedAxes.length > 0 ? practicedAxes : axes;
  let strongestAxis = strongestPool[0];
  for (const ax of strongestPool) {
    if (ax.score > strongestAxis.score) {
      strongestAxis = ax;
    }
  }

  // 伸びしろ / つぎにおすすめ：未プレイ軸があれば最初の未プレイ軸（バランス促進）、
  // 全軸プレイ済みなら strongestAxis 以外のうち最低スコアの軸
  const unpracticedAxes = axes.filter((ax) => !ax.practiced);
  let growthFocusAxis;
  if (unpracticedAxes.length > 0) {
    growthFocusAxis = unpracticedAxes[0];
  } else {
    const candidates = axes.filter((ax) => ax.key !== strongestAxis.key);
    const pool = candidates.length > 0 ? candidates : axes;
    growthFocusAxis = pool[0];
    for (const ax of pool) {
      if (ax.score < growthFocusAxis.score) {
        growthFocusAxis = ax;
      }
    }
  }

  return {
    axes,
    byKey,
    baselineSkill: safeBaseline,
    baselineScore,
    strongestAxis,
    growthFocusAxis
  };
}
