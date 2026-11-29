/**
 * Game 1: StarStep（記憶 × リズム空間ホップ）純粋ロジックモジュール
 * Canvas/DOM非依存でユニットテスト可能。
 */

export const STARSTEP_TIMING = {
  watchLeadInBeats: 1,
  watchTailBeats: 1,
  twistPreviewSec: 0.75,
  twistAnticipationSec: 0.30,
  twistRotateSec: 0.85,
  twistSettleSec: 0.30,
  twistTotalSec: 1.45,
  goTransitionSec: 0.45,
  clearRoundSec: 1.05,
  idlePulseHintSec: 2.8,
  idleHandGuideSec: 4.5,
  consecutiveMissHandThreshold: 2,
  earlyTapFeedbackSec: 0.55
};

export function cellKey(cell) {
  return `${cell.r},${cell.c}`;
}

export function cellsEqual(a, b) {
  return Boolean(a && b && a.r === b.r && a.c === b.c);
}

/**
 * 盤面上のセルを時計回りに90度回転した座標を返す。
 */
export function rotateCellCW(cell, gridSize) {
  return {
    r: cell.c,
    c: gridSize - 1 - cell.r
  };
}

/**
 * シーケンス全体を quarterTurns 回（0..3）時計回りに回転する。
 */
export function transformSequence(sequence, gridSize, quarterTurns = 1) {
  const turns = ((quarterTurns % 4) + 4) % 4;
  return sequence.map((cell) => {
    let cur = { r: cell.r, c: cell.c };
    for (let i = 0; i < turns; i++) {
      cur = rotateCellCW(cur, gridSize);
    }
    return cur;
  });
}

function orient2d(o, a, b) {
  return (a.c - o.c) * (b.r - o.r) - (a.r - o.r) * (b.c - o.c);
}

/**
 * 点 p が線分 ab 上（端点含む）にあるかを判定する。
 */
export function pointOnSegment(p, a, b) {
  if (orient2d(a, b, p) !== 0) return false;
  return (
    p.c >= Math.min(a.c, b.c) &&
    p.c <= Math.max(a.c, b.c) &&
    p.r >= Math.min(a.r, b.r) &&
    p.r <= Math.max(a.r, b.r)
  );
}

/**
 * 2つの線分 a1-a2 と b1-b2 が交差または重なるかを判定する。
 */
export function segmentsIntersect(a1, a2, b1, b2) {
  const maxC1 = Math.max(a1.c, a2.c);
  const minC1 = Math.min(a1.c, a2.c);
  const maxR1 = Math.max(a1.r, a2.r);
  const minR1 = Math.min(a1.r, a2.r);
  const maxC2 = Math.max(b1.c, b2.c);
  const minC2 = Math.min(b1.c, b2.c);
  const maxR2 = Math.max(b1.r, b2.r);
  const minR2 = Math.min(b1.r, b2.r);

  if (maxC1 < minC2 || maxC2 < minC1 || maxR1 < minR2 || maxR2 < minR1) {
    return false;
  }

  const d1 = orient2d(a1, a2, b1);
  const d2 = orient2d(a1, a2, b2);
  const d3 = orient2d(b1, b2, a1);
  const d4 = orient2d(b1, b2, a2);

  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
      ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }

  if (d1 === 0 && pointOnSegment(b1, a1, a2)) return true;
  if (d2 === 0 && pointOnSegment(b2, a1, a2)) return true;
  if (d3 === 0 && pointOnSegment(a1, b1, b2)) return true;
  if (d4 === 0 && pointOnSegment(a2, b1, b2)) return true;

  return false;
}

/**
 * シーケンスの軌跡が自己交差（非隣接線分の交差や既出星の上通過）を含むか判定する。
 */
export function hasSelfIntersection(seq) {
  if (!Array.isArray(seq) || seq.length < 3) return false;
  for (let i = 1; i < seq.length; i++) {
    const a = seq[i - 1];
    const b = seq[i];
    // 非隣接の過去線分との交差チェック
    for (let j = 0; j <= i - 3; j++) {
      if (segmentsIntersect(a, b, seq[j], seq[j + 1])) {
        return true;
      }
    }
    // 途中経過点以外の既出頂点を通過していないかチェック
    for (let k = 0; k < i - 1; k++) {
      if (pointOnSegment(seq[k], a, b)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 90度回転前後で形が潰れにくい（非対称・L字/フック状の折れ曲がりを含む）星座かを判定する。
 */
export function isSequenceRotationallyDistinct(seq, gridSize) {
  if (!Array.isArray(seq) || seq.length === 0) return false;
  const rot90 = transformSequence(seq, gridSize, 1);

  const origOrder = seq.map(cellKey).join("|");
  const rotOrder = rot90.map(cellKey).join("|");
  if (origOrder === rotOrder) return false;

  const origSet = seq.map(cellKey).sort().join("|");
  const rotSet = rot90.map(cellKey).sort().join("|");
  if (seq.length >= 2 && origSet === rotSet) return false;

  if (seq.length >= 3) {
    // 一直線だけでなく曲がり（L字・フック）があると回転の向きが直感的に分かる
    let hasTurn = false;
    for (let i = 2; i < seq.length; i++) {
      if (orient2d(seq[i - 2], seq[i - 1], seq[i]) !== 0) {
        hasTurn = true;
        break;
      }
    }
    if (!hasTurn) return false;
  }

  return true;
}

function edgeCausesIntersection(seq, next) {
  if (seq.length < 2) return false;
  const prev = seq[seq.length - 1];
  for (let j = 0; j <= seq.length - 3; j++) {
    if (segmentsIntersect(prev, next, seq[j], seq[j + 1])) {
      return true;
    }
  }
  for (let k = 0; k < seq.length - 1; k++) {
    if (pointOnSegment(seq[k], prev, next)) {
      return true;
    }
  }
  return false;
}

function buildSingleStarSequence(gridSize, safeLen, rng) {
  const seq = [];
  const used = new Set();

  const first = {
    r: Math.floor(rng() * gridSize),
    c: Math.floor(rng() * gridSize)
  };
  seq.push(first);
  used.add(cellKey(first));

  while (seq.length < safeLen) {
    const prev = seq[seq.length - 1];
    const hasPrev2 = seq.length >= 2;
    const prev2 = hasPrev2 ? seq[seq.length - 2] : null;
    const v1c = hasPrev2 ? prev.c - prev2.c : 0;
    const v1r = hasPrev2 ? prev.r - prev2.r : 0;

    const tierIdeal = [];
    const tierGood = [];
    const tierNoCrossNoRev = [];
    const tierNoCross = [];
    const tierFallback = [];

    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c < gridSize; c++) {
        const key = `${r},${c}`;
        if (used.has(key)) continue;
        const cand = { r, c };
        const manhattan = Math.abs(r - prev.r) + Math.abs(c - prev.c);
        const chebyshev = Math.max(Math.abs(r - prev.r), Math.abs(c - prev.c));
        const crosses = edgeCausesIntersection(seq, cand);

        let isSharpTurn = false;
        let isReverse = false;
        if (hasPrev2) {
          const v2c = c - prev.c;
          const v2r = r - prev.r;
          const dot = v1c * v2c + v1r * v2r;
          const cross = v1c * v2r - v1r * v2c;
          isSharpTurn = dot < 0;
          isReverse = cross === 0 && dot < 0;
        }

        if (!crosses && !isSharpTurn && chebyshev === 1) {
          tierIdeal.push(cand);
        } else if (!crosses && !isReverse && manhattan <= 2) {
          tierGood.push(cand);
        } else if (!crosses && !isReverse) {
          tierNoCrossNoRev.push(cand);
        } else if (!crosses) {
          tierNoCross.push(cand);
        } else {
          tierFallback.push(cand);
        }
      }
    }

    let pool = tierFallback;
    if (tierIdeal.length > 0 && (tierGood.length === 0 || rng() < 0.85)) {
      pool = tierIdeal;
    } else if (tierGood.length > 0) {
      pool = tierGood;
    } else if (tierNoCrossNoRev.length > 0) {
      pool = tierNoCrossNoRev;
    } else if (tierNoCross.length > 0) {
      pool = tierNoCross;
    } else if (tierIdeal.length > 0) {
      pool = tierIdeal;
    }

    const next = pool[Math.floor(rng() * pool.length)];
    seq.push(next);
    used.add(cellKey(next));
  }

  return seq;
}

function scoreSequenceGestalt(seq, gridSize, preferAsymmetric) {
  let score = 0;
  if (!hasSelfIntersection(seq)) score += 100;
  if (preferAsymmetric && isSequenceRotationallyDistinct(seq, gridSize)) score += 60;

  // 折り返し・長距離ジャンプを抑えて辿りやすい星座形状を優先
  let turnCount = 0;
  for (let i = 1; i < seq.length; i++) {
    const cheb = Math.max(Math.abs(seq[i].r - seq[i - 1].r), Math.abs(seq[i].c - seq[i - 1].c));
    if (cheb === 1) score += 6;
    if (i >= 2) {
      const v1c = seq[i - 1].c - seq[i - 2].c;
      const v1r = seq[i - 1].r - seq[i - 2].r;
      const v2c = seq[i].c - seq[i - 1].c;
      const v2r = seq[i].r - seq[i - 1].r;
      const dot = v1c * v2c + v1r * v2r;
      const cross = v1c * v2r - v1r * v2c;
      if (cross !== 0) turnCount += 1;
      if (dot >= 0) score += 5;
      else score -= 12;
    }
  }
  if (seq.length >= 3 && turnCount >= 1) score += 15;
  return score;
}

/**
 * 視覚的に「星座の道」として辿りやすい空間シーケンスを生成する。
 * 自己交差・急な折り返しを回避し、preferAsymmetric=true時は回転前後で区別しやすい形状を優先する。
 */
export function generateStarSequence(gridSize, length, rng = Math.random, options = {}) {
  const totalCells = gridSize * gridSize;
  const safeLen = Math.max(1, Math.min(length, totalCells));
  const preferAsymmetric = Boolean(options && options.preferAsymmetric);
  const attempts = preferAsymmetric ? 14 : 6;

  let bestSeq = null;
  let bestScore = -Infinity;

  for (let i = 0; i < attempts; i++) {
    const cand = buildSingleStarSequence(gridSize, safeLen, rng);
    const score = scoreSequenceGestalt(cand, gridSize, preferAsymmetric);
    if (score > bestScore) {
      bestScore = score;
      bestSeq = cand;
    }
    if (!hasSelfIntersection(cand) && (!preferAsymmetric || isSequenceRotationallyDistinct(cand, gridSize))) {
      // 十分高品質な候補が得られたら早期確定
      if (score >= (preferAsymmetric ? 170 : 110)) {
        return cand;
      }
    }
  }

  return bestSeq;
}

/**
 * Watchフェーズのビートクロック同期状態を純粋算出する。
 * 拍境界（beatClock = 1, 2, ...）に1対1で星を点灯させる。
 */
export function getWatchStateAtBeat(beatClock, seqLength) {
  const leadIn = STARSTEP_TIMING.watchLeadInBeats;
  const tail = STARSTEP_TIMING.watchTailBeats;
  const beatFloor = Math.floor(beatClock);
  const cueIndex = beatFloor >= leadIn
    ? Math.min(seqLength - 1, beatFloor - leadIn)
    : -1;
  const finished = beatClock >= leadIn + seqLength - 1 + tail;
  return { cueIndex, finished };
}

/**
 * Twist直前の「くるっと回るよ！」視覚プレビュー予兆（0.75s）の進行状態を純粋算出する。
 * 0..0.65sで時計回りガイド弧をスイープし、終盤(0.45..1.0)でわずかに反時計回り -0.075 rad へ溜める。
 */
export function computeTwistPreviewState(elapsedSec) {
  const totalSec = STARSTEP_TIMING.twistPreviewSec;
  const t = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);
  const progress = Math.min(1, t / totalSec);
  const sweepProgress = Math.min(1, t / 0.65);

  const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 5);
  const fadeIn = Math.min(1, progress / 0.25);
  const ghostAlpha = (0.25 + 0.75 * fadeIn) * (0.45 + 0.55 * pulse);

  let windupAngle = 0;
  if (progress > 0.45) {
    const w = (progress - 0.45) / 0.55;
    const smooth = w * w * (3 - 2 * w);
    windupAngle = -0.075 * smooth;
  }

  return {
    progress,
    sweepProgress,
    ghostAlpha,
    windupAngle,
    finished: t >= totalSec
  };
}

/**
 * 星座セル群の正規化中心座標 { r, c } を算出する。
 */
export function computeConstellationCentroid(sequence) {
  if (!Array.isArray(sequence) || sequence.length === 0) {
    return { r: 0, c: 0 };
  }
  let sumR = 0;
  let sumC = 0;
  let count = 0;
  for (const cell of sequence) {
    if (cell && Number.isFinite(cell.r) && Number.isFinite(cell.c)) {
      sumR += cell.r;
      sumC += cell.c;
      count += 1;
    }
  }
  if (count === 0) return { r: 0, c: 0 };
  return {
    r: sumR / count,
    c: sumC / count
  };
}

/**
 * 折れ線上の進捗 progress (0..1) に対応する補間座標 { x, y } を弧長ベースで算出する。
 */
export function samplePolylinePoint(points, progress) {
  if (!Array.isArray(points) || points.length === 0) {
    return { x: 0, y: 0 };
  }
  if (points.length === 1) {
    return { x: points[0].x, y: points[0].y };
  }

  let totalLen = 0;
  const segLens = [];
  for (let i = 1; i < points.length; i++) {
    const len = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    segLens.push(len);
    totalLen += len;
  }
  if (totalLen <= 0.0001) {
    return { x: points[0].x, y: points[0].y };
  }

  const p = ((progress % 1) + 1) % 1;
  let targetDist = p * totalLen;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    if (targetDist <= len || i === segLens.length - 1) {
      const t = len > 0 ? Math.min(1, Math.max(0, targetDist / len)) : 0;
      const a = points[i];
      const b = points[i + 1];
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t
      };
    }
    targetDist -= len;
  }
  const last = points[points.length - 1];
  return { x: last.x, y: last.y };
}

/**
 * Twistフェーズ（予兆 0.30s → 回転 0.85s → 定着 0.30s）の進行状態を純粋算出する。
 */
export function computeTwistState(elapsedSec) {
  const { twistAnticipationSec, twistRotateSec, twistSettleSec, twistTotalSec } = STARSTEP_TIMING;
  const t = Math.max(0, elapsedSec);

  if (t < twistAnticipationSec) {
    return {
      stage: "anticipation",
      stageProgress: t / twistAnticipationSec,
      angle: 0,
      afterimageAlpha: 1,
      plateGlow: 1,
      finished: false
    };
  }

  const rotEnd = twistAnticipationSec + twistRotateSec;
  if (t < rotEnd) {
    const u = (t - twistAnticipationSec) / twistRotateSec;
    const ease = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    return {
      stage: "rotate",
      stageProgress: u,
      angle: ease * (Math.PI / 2),
      afterimageAlpha: 0.88,
      plateGlow: 1,
      finished: false
    };
  }

  if (t < twistTotalSec) {
    const u = (t - rotEnd) / twistSettleSec;
    return {
      stage: "settle",
      stageProgress: u,
      angle: Math.PI / 2,
      afterimageAlpha: Math.max(0, 0.88 * (1 - u)),
      plateGlow: Math.max(0, 1 - u * 0.6),
      finished: false
    };
  }

  return {
    stage: "done",
    stageProgress: 1,
    angle: Math.PI / 2,
    afterimageAlpha: 0,
    plateGlow: 0,
    finished: true
  };
}

/**
 * Play中の視覚アシスト（脈動ヒント / 指ガイド）レベルを算出する。
 * 初回プレイの1手目以外は0秒ネタバレをせず、無操作時間・ミス回数に応じて段階支援する。
 */
export function computeAssistState({
  isFirstEver = false,
  idleSec = 0,
  consecutiveMisses = 0,
  safetyTriggered = false
} = {}) {
  const showHandGuide = Boolean(
    isFirstEver ||
    safetyTriggered ||
    consecutiveMisses >= STARSTEP_TIMING.consecutiveMissHandThreshold ||
    idleSec >= STARSTEP_TIMING.idleHandGuideSec
  );
  const showPulseHint = Boolean(
    showHandGuide ||
    consecutiveMisses >= 1 ||
    idleSec >= STARSTEP_TIMING.idlePulseHintSec
  );
  return { showPulseHint, showHandGuide };
}

/**
 * ラウンド全ステップの反応時間（ms）からDDA用の正規化ステップ平均反応時間を算出する。
 */
export function computeRoundReactionMs(stepReactionTimes, { targetMs = 1500 } = {}) {
  if (!Array.isArray(stepReactionTimes) || stepReactionTimes.length === 0) {
    return Math.round(targetMs);
  }
  const maxStepMs = Math.max(3000, Math.round(targetMs * 2.5));
  let sum = 0;
  for (const raw of stepReactionTimes) {
    const val = Number.isFinite(raw) ? raw : targetMs;
    sum += Math.max(120, Math.min(maxStepMs, val));
  }
  return Math.round(sum / stepReactionTimes.length);
}

/**
 * 時計回り円弧の終点における三角形矢印ヘッドの3頂点を算出する。
 * Canvas 2D座標系（+X右, +Y下）で時計回り接線は endAngle + PI/2。
 */
export function computeClockwiseArrowHead(cx, cy, radius, endAngle, size = 16) {
  const ex = cx + Math.cos(endAngle) * radius;
  const ey = cy + Math.sin(endAngle) * radius;
  const tanAngle = endAngle + Math.PI / 2;
  const tx = Math.cos(tanAngle);
  const ty = Math.sin(tanAngle);
  const nx = Math.cos(endAngle);
  const ny = Math.sin(endAngle);

  return {
    tip: {
      x: ex + tx * size * 0.72,
      y: ey + ty * size * 0.72
    },
    left: {
      x: ex - tx * size * 0.45 + nx * size * 0.62,
      y: ey - ty * size * 0.45 + ny * size * 0.62
    },
    right: {
      x: ex - tx * size * 0.45 - nx * size * 0.62,
      y: ey - ty * size * 0.45 - ny * size * 0.62
    },
    tangent: { x: tx, y: ty }
  };
}

/**
 * ビート位相（0.0〜1.0、0または1がジャストビート）とタップ位置から判定を行う。
 * 位置が正しければリズムがずれても GOOD として進めることで5歳児の挫折を防ぐ。
 */
export function evaluateStarTap(expectedCell, tappedCell, beatPhase = 0.5) {
  if (!cellsEqual(expectedCell, tappedCell)) {
    return {
      hit: false,
      grade: "miss",
      bonusPoints: 0
    };
  }

  const normalized = ((beatPhase % 1) + 1) % 1;
  const distToBeat = Math.min(normalized, 1 - normalized);

  if (distToBeat <= 0.26) {
    return {
      hit: true,
      grade: "perfect",
      bonusPoints: 2
    };
  }

  return {
    hit: true,
    grade: "good",
    bonusPoints: 1
  };
}
