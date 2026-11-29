/**
 * Game 7: NumBeam（かずの びーむ！）純粋ロジックモジュール
 * 5歳向けサブタイジング＆5のまとまり、7歳向け10の補数・くり上がり（さくらんぼ二段階合体）・
 * くり下がり（減加法）を「光る数字オーブの合体＆ビーム発射」に統合する。
 * DOM / Canvas に一切依存せず、RNG注入により決定論的にユニットテスト可能。
 */

export const NUMBEAM_MODES = Object.freeze({
  SUBITIZE: "subitize",
  MAKE10: "make10",
  CARRY_ADD: "carryAdd",
  BORROW_SUB: "borrowSub"
});

export const NUMBEAM_ORB_MAX_VALUE = 18;
export const NUMBEAM_SESSION_WAVES = 8;

export const NUMBEAM_TIMING = Object.freeze({
  idlePulseHintSec: 3.0,
  idleHandGuideSec: 5.0,
  consecutiveMissHandThreshold: 2,
  beamTravelSec: 0.24,
  step10CelebrationSec: 0.45,
  overshootBounceSec: 0.40
});

// 1..5 はサイコロ型の対称配置（指折り数えをせずパッと見で把握できる配置）
const DICE_LAYOUTS = Object.freeze({
  1: Object.freeze([{ x: 0.5, y: 0.5 }]),
  2: Object.freeze([
    { x: 0.28, y: 0.28 },
    { x: 0.72, y: 0.72 }
  ]),
  3: Object.freeze([
    { x: 0.25, y: 0.25 },
    { x: 0.5, y: 0.5 },
    { x: 0.75, y: 0.75 }
  ]),
  4: Object.freeze([
    { x: 0.28, y: 0.28 },
    { x: 0.72, y: 0.28 },
    { x: 0.28, y: 0.72 },
    { x: 0.72, y: 0.72 }
  ]),
  5: Object.freeze([
    { x: 0.25, y: 0.25 },
    { x: 0.75, y: 0.25 },
    { x: 0.5, y: 0.5 },
    { x: 0.25, y: 0.75 },
    { x: 0.75, y: 0.75 }
  ])
});

// 6..10 は「上段5個＋下段(n-5)個」の2列 5-frame / 10-frame 構造
const FIVE_FRAME_XS = Object.freeze([0.14, 0.32, 0.5, 0.68, 0.86]);
const FIVE_FRAME_TOP_Y = 0.3;
const FIVE_FRAME_BOTTOM_Y = 0.7;

function safeRandom(rng) {
  const fn = typeof rng === "function" ? rng : Math.random;
  const v = Number(fn());
  if (!Number.isFinite(v)) return 0;
  return Math.min(0.999999, Math.max(0, v));
}

function randInt(min, max, rng) {
  const lo = Math.ceil(min);
  const hi = Math.floor(max);
  if (hi <= lo) return lo;
  return lo + Math.floor(safeRandom(rng) * (hi - lo + 1));
}

function shuffleCopy(list, rng) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(safeRandom(rng) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function toFiniteInt(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

/**
 * 1..10 の数値をサブタイジング向け正規化座標 [{x, y}, ...] に変換する。
 * - 1..5: サイコロ型対称配置
 * - 6..10: 上段5個＋下段 (n-5) 個の 2列 5-frame / 10-frame 構造
 * 0以下や非数値は空配列、10超過は1フレーム上限の10個へクランプする。
 */
export function getSubitizeDotLayout(n) {
  const raw = Number(n);
  if (!Number.isFinite(raw)) return [];
  const count = Math.round(raw);
  if (count <= 0) return [];
  const clamped = Math.min(10, count);

  if (clamped <= 5) {
    return DICE_LAYOUTS[clamped].map((pt) => ({ x: pt.x, y: pt.y }));
  }

  const dots = [];
  for (let i = 0; i < 5; i++) {
    dots.push({ x: FIVE_FRAME_XS[i], y: FIVE_FRAME_TOP_Y });
  }
  const bottomCount = clamped - 5;
  for (let i = 0; i < bottomCount; i++) {
    dots.push({ x: FIVE_FRAME_XS[i], y: FIVE_FRAME_BOTTOM_Y });
  }
  return dots;
}

function createOrb(value, index) {
  return {
    id: `orb_${index}`,
    value,
    parts: [value],
    isMerged: false,
    dots: getSubitizeDotLayout(value)
  };
}

/**
 * 正解値と被らない自然数ダミーを選び、シャッフル済みオーブ配列を生成する。
 */
function buildHandOrbs(requiredValues, orbCount, poolMin, poolMax, forbiddenAnswer, rng, { keepOrder = false } = {}) {
  const values = [...requiredValues];
  const neededDummies = Math.max(0, orbCount - values.length);
  const existingSet = new Set(values);

  const primaryPool = [];
  const secondaryPool = [];
  for (let v = poolMin; v <= poolMax; v++) {
    if (v === forbiddenAnswer) continue;
    if (!existingSet.has(v)) {
      primaryPool.push(v);
    } else {
      secondaryPool.push(v);
    }
  }

  // poolMax が狭く一次プールが不足する場合は上方に拡張し、ダミーオーブの重複フォールバックを防ぐ
  let extraVal = poolMax + 1;
  while (primaryPool.length < neededDummies && extraVal <= NUMBEAM_ORB_MAX_VALUE) {
    if (extraVal !== forbiddenAnswer && !existingSet.has(extraVal)) {
      primaryPool.push(extraVal);
    }
    extraVal++;
  }

  const shuffledPrimary = shuffleCopy(primaryPool, rng);
  const shuffledSecondary = shuffleCopy(secondaryPool, rng);

  for (let i = 0; i < neededDummies; i++) {
    if (i < shuffledPrimary.length) {
      values.push(shuffledPrimary[i]);
    } else if (shuffledSecondary.length > 0) {
      values.push(shuffledSecondary[(i - shuffledPrimary.length) % shuffledSecondary.length]);
    } else {
      // 範囲が極端に狭い場合の最終フォールバック（正解値と異なる正の整数）
      const fallback = forbiddenAnswer === 1 ? 2 : 1;
      values.push(fallback);
    }
  }

  const finalValues = keepOrder ? values : shuffleCopy(values, rng);
  return finalValues.map((val, idx) => createOrb(val, idx));
}

function pickDifferent(min, max, prevValue, rng) {
  let candidate = randInt(min, max, rng);
  if (Number.isFinite(prevValue) && max > min && candidate === prevValue) {
    candidate = candidate < max ? candidate + 1 : min;
  }
  return candidate;
}

/**
 * 2つの数字オーブを合体した新オーブを純粋算出する。
 * 上限超過時は { merged: false, reason: "overflow" } を返し、無罰バウンス演出に繋げる。
 */
export function mergeOrbs(orbA, orbB, options = {}) {
  if (!orbA || !orbB || typeof orbA !== "object" || typeof orbB !== "object") {
    return { merged: false, reason: "invalid", orb: null };
  }

  if (orbA.id !== undefined && orbA.id !== null && orbA.id === orbB.id) {
    return { merged: false, reason: "same_orb", orb: null };
  }

  const rawA = Number(orbA.value);
  const rawB = Number(orbB.value);
  if (!Number.isFinite(rawA) || !Number.isFinite(rawB) || rawA <= 0 || rawB <= 0) {
    return { merged: false, reason: "invalid", orb: null };
  }

  const valA = Math.round(rawA);
  const valB = Math.round(rawB);
  const rawMax = Number(options && options.maxValue);
  const maxValue = Number.isFinite(rawMax) && rawMax > 0 ? Math.floor(rawMax) : NUMBEAM_ORB_MAX_VALUE;
  const sum = valA + valB;

  if (sum > maxValue) {
    return {
      merged: false,
      reason: "overflow",
      maxValue,
      attemptedValue: sum,
      orb: null
    };
  }

  const partsA = Array.isArray(orbA.parts) && orbA.parts.length > 0 ? orbA.parts : [valA];
  const partsB = Array.isArray(orbB.parts) && orbB.parts.length > 0 ? orbB.parts : [valB];
  const parts = [...partsA, ...partsB];
  const id = (orbA.id && orbB.id) ? `${orbA.id}+${orbB.id}` : `merged_${sum}`;
  const orb = {
    id,
    value: sum,
    parts,
    isMerged: true,
    dots: sum <= 10 ? getSubitizeDotLayout(sum) : []
  };

  return {
    merged: true,
    reason: null,
    value: sum,
    parts,
    orb
  };
}

/**
 * DDAパラメータに基づき、100%解が存在する（Solvable Guarantee）ウェーブを生成する。
 */
export function generateNumBeamWave(params, options = {}, rng = Math.random) {
  const safeParams = params && typeof params === "object" ? params : {};
  const safeOptions = options && typeof options === "object" ? options : {};

  const rawTier = Number(safeParams.tier);
  const tier = Number.isFinite(rawTier) ? Math.min(4, Math.max(1, Math.round(rawTier))) : 1;
  const defaultSkill = tier === 1 ? 1.5 : tier === 2 ? 3.2 : tier === 3 ? 5.0 : 7.5;
  const skill = Number.isFinite(Number(safeParams.skill)) ? Number(safeParams.skill) : defaultSkill;
  const rawOrbCount = Number(safeParams.orbCount);
  const orbCount = Number.isFinite(rawOrbCount)
    ? Math.min(6, Math.max(3, Math.round(rawOrbCount)))
    : (tier === 1 ? 3 : tier <= 3 ? 4 : 5);
  const allowMerge = safeParams.allowMerge !== undefined
    ? Boolean(safeParams.allowMerge)
    : (tier >= 2 || skill >= 1.8);
  const prevTarget = Number(safeOptions.prevTarget);

  // 初回オンボーディング（1手目の直感理解を保証）
  if (safeOptions.isOnboarding) {
    if (tier === 1) {
      const target = 3;
      const handOrbs = [3, 1, 2].map((val, idx) => createOrb(val, idx));
      return {
        tier: 1,
        mode: NUMBEAM_MODES.SUBITIZE,
        base: 0,
        charged: 0,
        target,
        answerValue: target,
        addend: target,
        minuend: null,
        subtrahend: null,
        cherrySplit: null,
        promptDots: getSubitizeDotLayout(target),
        handOrbs,
        requiredValues: [3],
        hintOrbValues: [3],
        allowMerge,
        isOnboarding: true
      };
    }

    const base = 7;
    const target = 10;
    const answerValue = 3;
    const handOrbs = [3, 2, 4].map((val, idx) => createOrb(val, idx));
    return {
      tier: Math.max(2, tier),
      mode: NUMBEAM_MODES.MAKE10,
      base,
      charged: base,
      target,
      answerValue,
      addend: answerValue,
      minuend: null,
      subtrahend: null,
      cherrySplit: null,
      promptDots: getSubitizeDotLayout(base),
      handOrbs,
      requiredValues: [3],
      hintOrbValues: [3],
      allowMerge,
      isOnboarding: true
    };
  }

  // Tier 1: サブタイジング（前半 1..5 サイコロ配置 / 後半 skill>=2.1 は 6..9 の 5のまとまり配置）
  if (tier === 1) {
    const rawMax = Number(safeParams.maxTarget);
    const defaultMax = skill >= 2.1 ? 9 : 5;
    const maxTarget = Number.isFinite(rawMax) ? Math.min(9, Math.max(1, Math.round(rawMax))) : defaultMax;
    const minTarget = skill >= 2.1 && maxTarget >= 6 ? 6 : 1;
    const target = pickDifferent(minTarget, maxTarget, prevTarget, rng);

    const useMergeSplit = allowMerge && target >= 3 && safeRandom(rng) < 0.45;
    let requiredValues;
    if (useMergeSplit) {
      if (target >= 6) {
        // 6..9 の「5のまとまり」段階では [5, target - 5] の合体で 5+k 構造を定着させる
        requiredValues = [5, target - 5];
      } else {
        const a = randInt(1, target - 1, rng);
        const b = target - a;
        requiredValues = [a, b];
      }
    } else {
      requiredValues = [target];
    }

    const poolMax = Math.min(9, Math.max(5, maxTarget, orbCount + requiredValues.length));
    const handOrbs = buildHandOrbs(requiredValues, orbCount, 1, poolMax, target, rng);
    return {
      tier: 1,
      mode: NUMBEAM_MODES.SUBITIZE,
      base: 0,
      charged: 0,
      target,
      answerValue: target,
      addend: target,
      minuend: null,
      subtrahend: null,
      cherrySplit: null,
      promptDots: getSubitizeDotLayout(target),
      handOrbs,
      requiredValues,
      hintOrbValues: [...requiredValues],
      allowMerge,
      isOnboarding: false
    };
  }

  // Tier 2: 5のまとまり＆10の補数（base + ? = 10）
  if (tier === 2) {
    // 前半 (skill < 3.3) は 5のまとまり (base ∈ [5..9], 空き 1..5)、後半は全域 10の補数 (base ∈ [1..9])
    const isFiveGroupPhase = skill < 3.3;
    const minBase = isFiveGroupPhase ? 5 : 1;
    const maxBase = 9;
    const prevBase = Number(safeOptions.prevBase);
    const base = pickDifferent(minBase, maxBase, prevBase, rng);
    const target = 10;
    const answerValue = target - base;

    let requiredValues;
    if (allowMerge && answerValue >= 6 && safeRandom(rng) < 0.5) {
      // 補数が 6..9 のときは「5といくつ」への分解合体（例: 7 = 5 + 2）も混ぜる
      requiredValues = [5, answerValue - 5];
    } else if (allowMerge && answerValue >= 4 && !isFiveGroupPhase && safeRandom(rng) < 0.3) {
      const a = randInt(1, answerValue - 1, rng);
      requiredValues = [a, answerValue - a];
    } else {
      requiredValues = [answerValue];
    }

    const handOrbs = buildHandOrbs(requiredValues, orbCount, 1, 9, answerValue, rng);
    return {
      tier: 2,
      mode: NUMBEAM_MODES.MAKE10,
      base,
      charged: base,
      target,
      answerValue,
      addend: answerValue,
      minuend: null,
      subtrahend: null,
      cherrySplit: null,
      promptDots: getSubitizeDotLayout(base),
      handOrbs,
      requiredValues,
      hintOrbValues: [...requiredValues],
      allowMerge,
      isOnboarding: false
    };
  }

  // Tier 3: くり上がりたし算（さくらんぼ二段階発射＆合体一撃の2通り解法を100%保証）
  if (tier === 3) {
    const a = randInt(6, 9, rng);
    const c1 = 10 - a; // 10を作る補数 (1..4)
    const minB = Math.max(2, c1 + 1); // a + b >= 11 かつ b >= 2 を保証
    const maxB = 9; // a + b <= 18
    const prevAddend = Number(safeOptions.prevAddend);
    const b = pickDifferent(minB, maxB, prevAddend, rng);
    const c2 = b - c1; // 10を超えた端数 (1..8)
    const target = a + b; // 11..18

    // 手元オーブには必ず c1 と c2 の2個を含める（c1 === c2 でも独立した2オーブを保証）
    const requiredValues = [c1, c2];
    const handOrbs = buildHandOrbs(requiredValues, orbCount, 1, 9, b, rng);

    return {
      tier: 3,
      mode: NUMBEAM_MODES.CARRY_ADD,
      base: a,
      charged: a,
      target,
      answerValue: b,
      addend: b,
      minuend: null,
      subtrahend: null,
      cherrySplit: { toTen: c1, remainder: c2 },
      promptDots: getSubitizeDotLayout(a),
      handOrbs,
      requiredValues,
      hintOrbValues: [c1, c2],
      allowMerge,
      isOnboarding: false
    };
  }

  // Tier 4: くり下がりひき算（minuend ∈ [11..18], subtrahend ∈ [2..9], answer ∈ [2..9]）
  const prevBase = Number(safeOptions.prevBase);
  const prevSubtrahend = Number(safeOptions.prevSubtrahend);
  const minuendCandidates = [];
  for (let m = 11; m <= 18; m++) {
    if (Number.isFinite(prevBase) && m === prevBase) continue;
    // 前回の答えが 9 のときは 18 (= 18 - 9 = 9 固定) を避け、連続同一解答を抑止する
    if (Number.isFinite(prevTarget) && prevTarget === 9 && m === 18) continue;
    minuendCandidates.push(m);
  }
  const minuend = minuendCandidates.length > 0
    ? minuendCandidates[randInt(0, minuendCandidates.length - 1, rng)]
    : pickDifferent(11, 18, prevBase, rng);
  const ones = minuend - 10; // 1..8
  const minSubtrahend = Math.max(2, ones + 1); // 必ずくり下がり発生 & subtrahend >= 2

  let subCandidates = [];
  for (let s = minSubtrahend; s <= 9; s++) {
    if (Number.isFinite(prevTarget) && (minuend - s) === prevTarget) continue;
    if (Number.isFinite(prevSubtrahend) && s === prevSubtrahend) continue;
    subCandidates.push(s);
  }
  if (subCandidates.length === 0) {
    for (let s = minSubtrahend; s <= 9; s++) {
      if (Number.isFinite(prevTarget) && (minuend - s) === prevTarget) continue;
      subCandidates.push(s);
    }
  }
  if (subCandidates.length === 0) {
    for (let s = minSubtrahend; s <= 9; s++) subCandidates.push(s);
  }
  const subtrahend = subCandidates[randInt(0, subCandidates.length - 1, rng)];
  const answerValue = minuend - subtrahend; // 2..9
  const fromTen = 10 - subtrahend; // 10から引いた残り (1..8), fromTen + ones === answerValue

  // テンフレーム可視域 (skill < 7.8) のみ減加法合体必須を混ぜ、暗算フェード域 (showTenFrame=false) では正解オーブを常時保証
  const hasTenFrame = safeParams.showTenFrame !== undefined ? Boolean(safeParams.showTenFrame) : skill < 7.8;
  const useGenkahoMerge = allowMerge && hasTenFrame && safeRandom(rng) < 0.55;
  const requiredValues = useGenkahoMerge ? [fromTen, ones] : [answerValue];
  const handOrbs = buildHandOrbs(requiredValues, orbCount, 1, 9, answerValue, rng);

  return {
    tier: 4,
    mode: NUMBEAM_MODES.BORROW_SUB,
    base: minuend,
    charged: 0,
    target: answerValue,
    answerValue,
    addend: null,
    minuend,
    subtrahend,
    cherrySplit: { fromTen, ones },
    promptDots: getSubitizeDotLayout(10),
    handOrbs,
    requiredValues,
    hintOrbValues: [...requiredValues],
    allowMerge,
    isOnboarding: false
  };
}

/**
 * ウェーブが現在の手元オーブから解決可能（1発撃破または2オーブ合体/二段階撃破）かを検証する純粋関数。
 */
export function isWaveSolvable(waveState) {
  if (!waveState || !Array.isArray(waveState.handOrbs) || waveState.handOrbs.length === 0) {
    return false;
  }
  const isBorrow = waveState.mode === NUMBEAM_MODES.BORROW_SUB;
  const charged = toFiniteInt(waveState.charged, 0);
  const goal = isBorrow
    ? toFiniteInt(waveState.answerValue, toFiniteInt(waveState.target, 0))
    : toFiniteInt(waveState.target, 0);
  const needed = goal - charged;
  if (needed <= 0) return true;

  const vals = waveState.handOrbs.map((o) => toFiniteInt(o?.value, 0));

  // 直接単発解（CARRY_ADD で既に toTen + remainder を合体して [needed] 1個にした状態も含む）
  if (vals.includes(needed)) return true;

  // Tier 3 (carryAdd) で未10突破・未合体状態なら、さくらんぼ二段階 (toTen, remainder) の両方が独立オーブとして存在することを必須とする
  if (waveState.mode === NUMBEAM_MODES.CARRY_ADD && charged < 10 && waveState.cherrySplit) {
    const { toTen, remainder } = waveState.cherrySplit;
    if (toTen + remainder === needed) {
      const idx1 = vals.indexOf(toTen);
      if (idx1 === -1) return false;
      const idx2 = vals.findIndex((v, i) => i !== idx1 && v === remainder);
      return idx2 !== -1;
    }
  }

  // 2オーブ合体または2段階チャージ解
  for (let i = 0; i < vals.length; i++) {
    for (let j = i + 1; j < vals.length; j++) {
      if (vals[i] + vals[j] === needed) return true;
    }
  }
  return false;
}

/**
 * ビーム発射値（単発または合体オーブ値）に対する星雲ブロックの状態遷移を純粋評価する。
 * - 一撃撃破: outcome "clear"
 * - くり上がり中の10到達（さくらんぼ1段目）: outcome "step10", madeTen: true
 * - 途中チャージ（分割思考の許容）: outcome "charge"
 * - 超過（オーバーシュート）: outcome "miss", reason "overshoot", hintValue で残差を無罰フィードバック
 */
export function evaluateBeamShot(waveState, shotValue) {
  const safeWave = waveState && typeof waveState === "object" ? waveState : {};
  const isBorrow = safeWave.mode === NUMBEAM_MODES.BORROW_SUB;
  const charged = Math.max(0, toFiniteInt(safeWave.charged, 0));
  const goal = isBorrow
    ? Math.max(0, toFiniteInt(safeWave.answerValue, toFiniteInt(safeWave.target, 0)))
    : Math.max(0, toFiniteInt(safeWave.target, 0));
  const needed = Math.max(0, goal - charged);

  if (needed === 0) {
    return {
      outcome: "clear",
      isExact: true,
      madeTen: false,
      nextCharged: goal,
      remaining: 0
    };
  }

  const rawShot = Number(shotValue);
  if (!Number.isFinite(rawShot) || rawShot <= 0) {
    return {
      outcome: "miss",
      reason: "invalid",
      isExact: false,
      madeTen: false,
      overshootBy: 0,
      hintValue: needed,
      nextCharged: charged,
      remaining: needed
    };
  }

  const shot = Math.round(rawShot);

  if (shot === needed) {
    return {
      outcome: "clear",
      isExact: true,
      madeTen: false,
      nextCharged: goal,
      remaining: 0
    };
  }

  if (
    safeWave.mode === NUMBEAM_MODES.CARRY_ADD &&
    charged < 10 &&
    charged + shot === 10 &&
    goal > 10
  ) {
    return {
      outcome: "step10",
      isExact: false,
      madeTen: true,
      nextCharged: 10,
      remaining: goal - 10
    };
  }

  if (shot < needed) {
    const nextCharged = charged + shot;
    return {
      outcome: "charge",
      isExact: false,
      madeTen: false,
      nextCharged,
      remaining: needed - shot
    };
  }

  return {
    outcome: "miss",
    reason: "overshoot",
    isExact: false,
    madeTen: false,
    overshootBy: shot - needed,
    hintValue: needed,
    nextCharged: charged,
    remaining: needed
  };
}

/**
 * プレイ中の視覚アシスト（脈動ヒント・指アイコン・10フレーム再点灯）を算出する。
 * StarStep と統一し、初回1手目以外は0秒ネタバレを避けて無操作・連続ミス時のみ段階支援する。
 */
export function computeNumBeamAssist({
  isFirstEver = false,
  isMechanicIntro = false,
  idleSec = 0,
  consecutiveMisses = 0,
  safetyTriggered = false
} = {}) {
  const safeIdle = Number.isFinite(Number(idleSec)) ? Math.max(0, Number(idleSec)) : 0;
  const safeMisses = Number.isFinite(Number(consecutiveMisses)) ? Math.max(0, Number(consecutiveMisses)) : 0;

  const showHandGuide = Boolean(
    isFirstEver ||
    isMechanicIntro ||
    safetyTriggered ||
    safeMisses >= NUMBEAM_TIMING.consecutiveMissHandThreshold ||
    safeIdle >= NUMBEAM_TIMING.idleHandGuideSec
  );
  const showPulseHint = Boolean(
    showHandGuide ||
    safeMisses >= 1 ||
    safeIdle >= NUMBEAM_TIMING.idlePulseHintSec
  );
  const showTenFrameAssist = Boolean(
    safetyTriggered ||
    safeMisses >= 1
  );

  return { showPulseHint, showHandGuide, showTenFrameAssist };
}

/**
 * 1セッションの初回クリア数から獲得スター（1〜3）を算出する。
 * 子どもが挫折しないよう最低1スターを保証する。
 */
export function computeNumBeamStars(firstTryClears, totalWaves = NUMBEAM_SESSION_WAVES) {
  const rawTotal = Number(totalWaves);
  const safeTotal = Number.isFinite(rawTotal) && rawTotal > 0 ? Math.floor(rawTotal) : NUMBEAM_SESSION_WAVES;
  const rawClears = Number(firstTryClears);
  const safeClears = Number.isFinite(rawClears)
    ? Math.max(0, Math.min(safeTotal, Math.floor(rawClears)))
    : 0;

  const ratio = safeClears / safeTotal;
  if (ratio >= 0.85) return 3;
  if (ratio >= 0.5) return 2;
  return 1;
}
