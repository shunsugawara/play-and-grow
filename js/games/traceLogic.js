/**
 * 書き順なぞり書き判定＆リズム評価の純粋ロジックモジュール
 * すべての座標は正規化空間 [0.0, 1.0] x [0.0, 1.0] で扱う。
 */

export const TRACE_SAMPLE_COUNT = 22;
export const CORNER_COS_THRESHOLD = 0.12;

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointToSegmentDist(p, a, b) {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 1e-12) return dist(p, a);
  const t = clamp01(((p.x - a.x) * vx + (p.y - a.y) * vy) / lenSq);
  return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
}

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

/**
 * ポリラインの全長を算出する。
 */
export function polylineLength(points) {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += dist(points[i - 1], points[i]);
  }
  return len;
}

/**
 * 生の筆画頂点列から「折れ点（隣接ベクトル内積 cosA <= threshold）」を抽出する。
 * smoothPolyline と traceRhythm の折れマーカー（◆）で共通利用する単一ソース。
 */
export function extractStrokeCorners(rawStroke, threshold = CORNER_COS_THRESHOLD) {
  const corners = [];
  if (!rawStroke || rawStroke.length < 3) return corners;
  for (let i = 1; i < rawStroke.length - 1; i++) {
    const v1x = rawStroke[i].x - rawStroke[i - 1].x;
    const v1y = rawStroke[i].y - rawStroke[i - 1].y;
    const v2x = rawStroke[i + 1].x - rawStroke[i].x;
    const v2y = rawStroke[i + 1].y - rawStroke[i].y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 > 1e-6 && len2 > 1e-6) {
      const cosA = (v1x * v2x + v1y * v2y) / (len1 * len2);
      if (cosA <= threshold) {
        corners.push(rawStroke[i]);
      }
    }
  }
  return corners;
}

/**
 * Centripetal Catmull-Rom 補間で角（折れ）を保ちながら滑らかな曲線点列を生成する。
 * @param {Array<{x:number,y:number}>} points
 * @param {object} options - { subdivisions?: number, cornerCosThreshold?: number }
 */
export function smoothPolyline(points, options = {}) {
  if (!points || points.length === 0) return [];
  if (points.length === 1) return [{ x: points[0].x, y: points[0].y }];

  const subdivisions = Math.max(1, Math.round(options.subdivisions ?? 5));
  const cornerCosThreshold = options.cornerCosThreshold ?? CORNER_COS_THRESHOLD;

  // 鋭角・直角の折れ点（山・口・く・ハネ等）でサブチェーンに分割し角の丸まりを防ぐ
  const chains = [];
  let start = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const v1x = points[i].x - points[i - 1].x;
    const v1y = points[i].y - points[i - 1].y;
    const v2x = points[i + 1].x - points[i].x;
    const v2y = points[i + 1].y - points[i].y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 > 1e-6 && len2 > 1e-6) {
      const cosA = (v1x * v2x + v1y * v2y) / (len1 * len2);
      if (cosA <= cornerCosThreshold) {
        chains.push(points.slice(start, i + 1));
        start = i;
      }
    }
  }
  chains.push(points.slice(start));

  const out = [];
  for (let cIdx = 0; cIdx < chains.length; cIdx++) {
    const chain = chains[cIdx];
    if (chain.length < 2) continue;

    if (chain.length === 2) {
      const [p0, p1] = chain;
      if (out.length === 0) out.push({ x: p0.x, y: p0.y });
      for (let s = 1; s <= subdivisions; s++) {
        const t = s / subdivisions;
        out.push({
          x: clamp01(p0.x + (p1.x - p0.x) * t),
          y: clamp01(p0.y + (p1.y - p0.y) * t)
        });
      }
      continue;
    }

    // 両端に反射制御点を追加して滑らかに端点を通過させる
    const ext = [
      {
        x: chain[0].x * 2 - chain[1].x,
        y: chain[0].y * 2 - chain[1].y
      },
      ...chain,
      {
        x: chain[chain.length - 1].x * 2 - chain[chain.length - 2].x,
        y: chain[chain.length - 1].y * 2 - chain[chain.length - 2].y
      }
    ];

    if (out.length === 0) out.push({ x: chain[0].x, y: chain[0].y });

    for (let i = 1; i < ext.length - 2; i++) {
      const p0 = ext[i - 1];
      const p1 = ext[i];
      const p2 = ext[i + 1];
      const p3 = ext[i + 2];

      const t0 = 0;
      const t1 = t0 + Math.sqrt(Math.max(1e-5, dist(p0, p1)));
      const t2 = t1 + Math.sqrt(Math.max(1e-5, dist(p1, p2)));
      const t3 = t2 + Math.sqrt(Math.max(1e-5, dist(p2, p3)));

      for (let s = 1; s <= subdivisions; s++) {
        if (s === subdivisions) {
          out.push({ x: clamp01(p2.x), y: clamp01(p2.y) });
          continue;
        }
        const t = t1 + ((t2 - t1) * s) / subdivisions;
        const interp = (a, b, ta, tb) => {
          const w = tb - ta > 1e-6 ? (t - ta) / (tb - ta) : 0;
          return {
            x: a.x + (b.x - a.x) * w,
            y: a.y + (b.y - a.y) * w
          };
        };
        const a1 = interp(p0, p1, t0, t1);
        const a2 = interp(p1, p2, t1, t2);
        const a3 = interp(p2, p3, t2, t3);
        const b1 = interp(a1, a2, t0, t2);
        const b2 = interp(a2, a3, t1, t3);
        const c = interp(b1, b2, t1, t2);
        out.push({ x: clamp01(c.x), y: clamp01(c.y) });
      }
    }
  }

  return out;
}

/**
 * お手本ポリラインを曲線補間＋一定点数リサンプリングで統一テンプレート化する。
 */
export function prepareStrokeTemplate(rawPoints, sampleCount = TRACE_SAMPLE_COUNT, subdivisions = 5) {
  const dense = smoothPolyline(rawPoints, { subdivisions });
  const resampled = resamplePolyline(dense, sampleCount);
  return { dense, resampled };
}

/**
 * ポリラインを長さベースで count 個の等間隔点にリサンプリングする。
 */
export function resamplePolyline(points, count = TRACE_SAMPLE_COUNT) {
  if (!points || points.length === 0) return [];
  if (points.length === 1 || count <= 1) return [{ x: points[0].x, y: points[0].y }];

  const total = polylineLength(points);
  if (total < 1e-6) {
    return Array.from({ length: count }, () => ({ x: points[0].x, y: points[0].y }));
  }

  const step = total / (count - 1);
  const out = [{ x: points[0].x, y: points[0].y }];
  let segIdx = 0;
  let accum = 0;
  let prev = { x: points[0].x, y: points[0].y };

  for (let k = 1; k < count - 1; k++) {
    const target = k * step;
    while (segIdx < points.length - 1) {
      const next = points[segIdx + 1];
      const segLen = dist(prev, next);
      if (accum + segLen >= target) {
        const ratio = segLen > 1e-6 ? (target - accum) / segLen : 0;
        const p = {
          x: prev.x + (next.x - prev.x) * ratio,
          y: prev.y + (next.y - prev.y) * ratio
        };
        out.push(p);
        prev = p;
        accum = target;
        break;
      } else {
        accum += segLen;
        segIdx += 1;
        prev = { x: next.x, y: next.y };
      }
    }
  }

  const last = points[points.length - 1];
  out.push({ x: last.x, y: last.y });
  return out;
}

/**
 * リアルタイムなぞり進捗を単調前進させる。
 * 現在位置から最大 maxJump 点先まで探索することで、角のショートカットを防ぎつつ滑らかに追従する。
 */
export function advanceTraceProgress(resampledTemplate, userPoint, currentIndex, tolerance = 0.16) {
  const n = resampledTemplate.length;
  if (n === 0) return 0;
  // ループ画（す・あ・の・お・ぬ・ね・は・ほ・ま・む・る等）の自己交差・折り返しでショートカットしないよう最大前進幅と中間点通過を検査
  const maxJump = Math.max(2, Math.min(4, Math.ceil(n * 0.16)));
  const limit = Math.min(n - 1, currentIndex + maxJump);
  const bridgeTol = tolerance * 1.25;

  let best = currentIndex;
  for (let i = currentIndex; i <= limit; i++) {
    if (i > currentIndex + 1) {
      let bridged = true;
      for (let j = currentIndex + 1; j < i; j++) {
        if (dist(resampledTemplate[j], userPoint) > bridgeTol) {
          bridged = false;
          break;
        }
      }
      if (!bridged) break;
    }
    if (dist(resampledTemplate[i], userPoint) <= tolerance) {
      best = i;
    }
  }
  return best;
}

/**
 * ユーザーの連続2点間（fromPt → toPt）を適度に細分化しながら単調前進させる。
 * スマホで素早く点画（お③・ふ①③④等）をなぞってサンプル数が少ない場合も途切れず通過でき、
 * 一方で角やループを横切るショートカットは中間点が線外になるため引き続き確実に弾く。
 */
export function advanceTraceProgressAlongSegment(resampledTemplate, fromPt, toPt, currentIndex, tolerance = 0.16) {
  if (!fromPt) {
    return advanceTraceProgress(resampledTemplate, toPt, currentIndex, tolerance);
  }
  const segLen = dist(fromPt, toPt);
  if (segLen <= 0.025) {
    return advanceTraceProgress(resampledTemplate, toPt, currentIndex, tolerance);
  }
  const steps = Math.min(24, Math.ceil(segLen / 0.02));
  let prog = currentIndex;
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const pt = {
      x: fromPt.x + (toPt.x - fromPt.x) * t,
      y: fromPt.y + (toPt.y - fromPt.y) * t
    };
    prog = advanceTraceProgress(resampledTemplate, pt, prog, tolerance);
  }
  return prog;
}

/**
 * うっかりタッチ・極端に短い誤タップ（ミス扱いしない）を判定する。
 * 短画の点（お③・な③・ふ①③④等）ではお手本長に応じて閾値を下限0.038まで優しく緩和し、
 * スマホの素早い指入力が too_short ループに陥るのを防ぐ。
 */
export function isAccidentalTouch(userPoints, templateLength = null) {
  if (!userPoints || userPoints.length < 2) return true;
  const minLen =
    Number.isFinite(templateLength) && templateLength > 0 && templateLength < 0.22
      ? Math.max(0.038, Math.min(0.06, templateLength * 0.40))
      : 0.06;
  return polylineLength(userPoints) < minLen && userPoints.length < 4;
}

function isReverseStrokeAttempt(startPt, endPt, userStart, userEnd, tolerance, requireEndProgress = false) {
  const dStartToStart = dist(userStart, startPt);
  const dStartToEnd = dist(userStart, endPt);
  const dEndToStart = dist(userEnd, startPt);
  const dEndToEnd = dist(userEnd, endPt);
  const tplDx = endPt.x - startPt.x;
  const tplDy = endPt.y - startPt.y;
  const strokeSpan = Math.hypot(tplDx, tplDy);
  const uDx = userEnd.x - userStart.x;
  const uDy = userEnd.y - userStart.y;
  const uSpan = Math.hypot(uDx, uDy);
  const cosDir = strokeSpan > 1e-6 && uSpan > 1e-6 ? (uDx * tplDx + uDy * tplDy) / (uSpan * strokeSpan) : 0;

  const legacyReverse =
    strokeSpan > 0.15 &&
    dStartToEnd < tolerance * 1.1 &&
    dStartToStart > tolerance * 1.2 &&
    (requireEndProgress ? dEndToStart < tolerance * 1.25 : dEndToStart < dStartToStart - 0.015);

  const directionalReverse =
    strokeSpan >= 0.10 &&
    uSpan > 1e-6 &&
    dStartToEnd < tolerance * 1.1 &&
    cosDir < -0.45 &&
    dStartToEnd < dStartToStart - 0.02 &&
    (!requireEndProgress || dEndToStart < dEndToEnd - 0.02);

  return legacyReverse || directionalReverse;
}

/**
 * 描き始め初期段階（pointermove中）での明らかな逆向き・始点外れを検知する。
 * @returns {{ reason: "reverse" | "wrong_start" } | null}
 */
export function detectEarlyTraceMistake(tpl, userPoints, tolerance = 0.16) {
  if (!tpl || tpl.length < 2 || !userPoints || userPoints.length < 2) return null;
  const userLen = polylineLength(userPoints);
  if (userLen < 0.06) return null;

  const startPt = tpl[0];
  const endPt = tpl[tpl.length - 1];
  const userStart = userPoints[0];
  const userLatest = userPoints[userPoints.length - 1];

  // 逆向き検出（終点側から始点方向へ逆走し始めた場合・短画は方向ベクトルで検知）
  if (isReverseStrokeAttempt(startPt, endPt, userStart, userLatest, tolerance, false)) {
    return { reason: "reverse" };
  }

  // 始点から大きく離れた位置から描き始めた場合
  if (dist(userStart, startPt) > tolerance * 1.35) {
    return { reason: "wrong_start" };
  }

  return null;
}

/**
 * 1画のなぞり書き軌跡（userPoints）がお手本（templatePoints）の正しい書き順・向きに一致するか判定する。
 * @param {Array<{x:number,y:number}>} templatePoints
 * @param {Array<{x:number,y:number}>} userPoints
 * @param {object} options - { tolerance?: number, beatPhase?: number, resampledTemplate?: Array<{x:number,y:number}> }
 */
export function evaluateStrokeTrace(templatePoints, userPoints, options = {}) {
  const tolerance = options.tolerance ?? 0.16;
  const beatPhase = options.beatPhase ?? 0.5;
  const tpl =
    options.resampledTemplate && options.resampledTemplate.length >= 2
      ? options.resampledTemplate
      : templatePoints && templatePoints.length >= 2
        ? resamplePolyline(smoothPolyline(templatePoints, { subdivisions: 5 }), TRACE_SAMPLE_COUNT)
        : [];

  const tplLen = tpl.length >= 2 ? polylineLength(tpl) : 0;
  if (tpl.length < 2 || isAccidentalTouch(userPoints, tplLen)) {
    return { hit: false, grade: "miss", reason: "too_short", harmless: true, progress: 0, accuracy: 0, offRatio: 0 };
  }

  const startPt = tpl[0];
  const endPt = tpl[tpl.length - 1];
  const userStart = userPoints[0];
  const userEnd = userPoints[userPoints.length - 1];

  // 逆向き検出（始点より終点に近い場所から逆方向へ描いた場合・短画は方向ベクトルで検知）
  if (isReverseStrokeAttempt(startPt, endPt, userStart, userEnd, tolerance, true)) {
    return { hit: false, grade: "miss", reason: "reverse", harmless: false, progress: 0, accuracy: 0, offRatio: 1 };
  }

  // 始点チェック
  if (dist(userStart, startPt) > tolerance * 1.35) {
    return { hit: false, grade: "miss", reason: "wrong_start", harmless: false, progress: 0, accuracy: 0, offRatio: 1 };
  }

  // 単調前進シミュレーション（正しい順番で経由点を通ったか）
  let prog = 0;
  let offTrackCount = 0;
  let totalMinDist = 0;
  for (let uIdx = 0; uIdx < userPoints.length; uIdx++) {
    const pt = userPoints[uIdx];
    const prevPt = uIdx > 0 ? userPoints[uIdx - 1] : null;
    prog = advanceTraceProgressAlongSegment(tpl, prevPt, pt, prog, tolerance);
    // お手本全体から極端に外れていないかチェック
    let minD = Infinity;
    for (const tp of tpl) {
      const d = dist(pt, tp);
      if (d < minD) minD = d;
    }
    totalMinDist += minD;
    if (minD > tolerance * 1.85) {
      offTrackCount += 1;
    }
  }

  // Template Recall（お手本の各経由点付近をユーザー軌跡線分が実際に通過したか）
  const recallTol = tolerance * 1.05;
  let recalledCount = 0;
  for (const tp of tpl) {
    let minSegD = Infinity;
    for (let uIdx = 1; uIdx < userPoints.length; uIdx++) {
      const d = pointToSegmentDist(tp, userPoints[uIdx - 1], userPoints[uIdx]);
      if (d < minSegD) minSegD = d;
    }
    if (minSegD <= recallTol) {
      recalledCount += 1;
    }
  }

  const coverage = prog / (tpl.length - 1);
  const templateRecall = recalledCount / tpl.length;
  const userLen = polylineLength(userPoints);
  const tooShortForLongStroke = tplLen >= 0.90 && userLen < tplLen * 0.62;
  const offRatio = offTrackCount / userPoints.length;
  const avgDist = totalMinDist / userPoints.length;
  const accuracy = clamp01(1 - avgDist / (tolerance * 1.6));

  if (coverage < 0.78 || offRatio > 0.42 || templateRecall < 0.78 || tooShortForLongStroke) {
    return { hit: false, grade: "miss", reason: "incomplete", harmless: false, progress: coverage, accuracy, offRatio };
  }

  // ビート位相によるリズム評価（正しく書ければ常に成功、ビート一致でPERFECTボーナス）
  const normPhase = ((beatPhase % 1) + 1) % 1;
  const beatDist = Math.min(normPhase, 1 - normPhase);
  const isPerfect = beatDist <= 0.28;

  return {
    hit: true,
    grade: isPerfect ? "perfect" : "good",
    reason: "ok",
    harmless: false,
    progress: coverage,
    accuracy,
    offRatio
  };
}

/**
 * 自動確定を発火してよいかを評価ロジックと完全一致させて判定する。
 * 「92%到達で自動確定した直後にコースアウトでミスになる」矛盾を防ぐ。
 */
export function canAutoCompleteTrace(resampledTemplate, userPoints, liveProgress, options = {}) {
  if (!resampledTemplate || resampledTemplate.length < 2) {
    return { canComplete: false, result: null };
  }
  if (liveProgress < resampledTemplate.length - 2) {
    return { canComplete: false, result: null };
  }
  const result = evaluateStrokeTrace(resampledTemplate, userPoints, {
    ...options,
    resampledTemplate
  });
  return { canComplete: Boolean(result.hit), result };
}

/**
 * 丁寧になぞって時間がかかった場合でもDDA評価が不当に下がらないよう、
 * 正確性（accuracy）に応じてreactionMsを補正する。
 */
export function computeEffectiveReactionMs({ drawDurationMs, targetMs, accuracy = 0.7, isPerfect = false }) {
  const safeTarget = Math.max(300, Number(targetMs || 2400));
  const safeDraw = Math.max(150, Number(drawDurationMs || safeTarget));
  if (accuracy >= 0.55) {
    const neatCap = safeTarget * (1.12 - 0.52 * accuracy - (isPerfect ? 0.12 : 0));
    return Math.round(Math.max(250, Math.min(safeDraw, neatCap)));
  }
  return Math.round(safeDraw);
}

/**
 * ポリライン点列のタプル配列 [[x,y], ...] を [{x,y}, ...] に変換するヘルパー。
 */
export function toPoints(tuples) {
  return tuples.map(([x, y]) => ({ x, y }));
}

function shuffleWithRng(arr, rng) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function pickWeightedIndex(items, weightFn, rng) {
  if (items.length === 0) return -1;
  let total = 0;
  const weights = items.map((item) => {
    const w = Math.max(0.01, Number(weightFn(item)) || 0.01);
    total += w;
    return w;
  });
  let r = rng() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return i;
  }
  return items.length - 1;
}

/**
 * 40字超の教材データから未出題文字を優先し、ボス固定化を防ぐ重み付きデッキを選出する。
 * - 1文字目：導入ストレスゼロのTier 1文字を優先（未出題優先）
 * - 4文字目（ボス）：maxTierに応じた高難度・多画数文字へ重みを付けつつ多彩な文字が回るよう重み付き抽選
 * - 2〜3文字目：未出題文字を優先して重複なしで選出
 */
export function selectTraceDeck(source, options = {}) {
  const maxTier = options.maxTier ?? 2;
  const count = Math.max(1, options.count ?? 4);
  const recentSet = new Set(Array.isArray(options.recentChars) ? options.recentChars : []);
  const rng = typeof options.rng === "function" ? options.rng : Math.random;

  const eligible = source.filter((g) => (g.tier || 1) <= maxTier);
  const basePool = eligible.length >= count ? eligible : source;
  if (basePool.length <= count) return shuffleWithRng(basePool, rng);

  const unseen = shuffleWithRng(basePool.filter((g) => !recentSet.has(g.char)), rng);
  const seen = shuffleWithRng(basePool.filter((g) => recentSet.has(g.char)), rng);
  const remaining = [...unseen, ...seen];

  // 1文字目：Tier 1の描きやすい文字を優先（未出題を最優先）
  let firstIdx = remaining.findIndex((g) => (g.tier || 1) === 1);
  if (firstIdx < 0) firstIdx = 0;
  const [firstChar] = remaining.splice(firstIdx, 1);

  if (count === 1) return [firstChar];

  // 最終文字（ボス）：未出題のTier 2を優先しつつ、画数重み付きで多彩な文字が回るよう抽選
  const tier2Pool = maxTier >= 2 ? remaining.filter((g) => (g.tier || 1) >= 2) : [];
  const baseBossPool = tier2Pool.length > 0 ? tier2Pool : remaining;
  const unseenBossPool = baseBossPool.filter((g) => !recentSet.has(g.char));
  const bossCandidates = unseenBossPool.length > 0 ? unseenBossPool : baseBossPool;
  const bossPickedIdx = pickWeightedIndex(
    bossCandidates,
    (g) => {
      const strokes = g.strokes?.length || 1;
      const strokeWeight = tier2Pool.length > 0
        ? (strokes >= 4 ? 2.4 : strokes === 3 ? 2.0 : 1.3)
        : (strokes >= 2 ? 2.2 : 1.0);
      return strokeWeight;
    },
    rng
  );
  const bossChar = bossCandidates[bossPickedIdx];
  const bossRemIdx = remaining.indexOf(bossChar);
  if (bossRemIdx >= 0) remaining.splice(bossRemIdx, 1);

  // 中間スロット（未出題優先の並びから順に取得）
  const middle = remaining.slice(0, count - 2);
  return [firstChar, ...middle, bossChar];
}

/**
 * 1画目〜最終画までの「光の筆」おてほん再生タイムラインを構築する。
 * 各画の長さ（polylineLength）に比例した滑走時間＋入筆タメ＋終端筆遣い余韻＋画間ジャンプで構成する。
 * @param {Array<Array<{x:number,y:number}>>} denseStrokes
 * @param {Array<"stop"|"sweep"|"hook">} [endTypes]
 * @returns {{ strokes: Array<object>, totalDuration: number }}
 */
export function buildStrokeDemoTimeline(denseStrokes, endTypes = []) {
  if (!Array.isArray(denseStrokes) || denseStrokes.length === 0) {
    return { strokes: [], totalDuration: 0 };
  }

  const total = denseStrokes.length;
  const strokes = [];
  let cursor = 0;

  for (let i = 0; i < total; i++) {
    const pts = Array.isArray(denseStrokes[i]) ? denseStrokes[i] : [];
    const len = pts.length >= 2 ? polylineLength(pts) : 0;
    const rawEndType = Array.isArray(endTypes) ? endTypes[i] : "stop";
    const endType = rawEndType === "sweep" || rawEndType === "hook" ? rawEndType : "stop";

    const isShort = len < 0.25;
    const holdStartDur = isShort ? 0.14 : 0.20;
    // 点画（len≈0.10..0.18）は短く機敏に、長曲線（len>1.5）は滑らかに見せる長さ比例滑走時間
    const glideDur = Math.min(1.45, Math.max(0.24, 0.18 + len * 0.72));
    const baseEndHold = endType === "hook" ? 0.24 : endType === "sweep" ? 0.20 : 0.22;
    const endHoldDur = isShort ? Math.max(0.15, baseEndHold - 0.05) : baseEndHold;

    let gapDur = 0;
    if (i < total - 1) {
      const nextPts = Array.isArray(denseStrokes[i + 1]) ? denseStrokes[i + 1] : [];
      const jumpDist = pts.length > 0 && nextPts.length > 0
        ? dist(pts[pts.length - 1], nextPts[0])
        : 0.3;
      gapDur = Math.min(0.30, Math.max(0.16, 0.16 + jumpDist * 0.14));
    }

    const strokeDur = holdStartDur + glideDur + endHoldDur + gapDur;
    const startTime = cursor;
    const endTime = startTime + strokeDur;
    cursor = endTime;

    strokes.push({
      index: i,
      length: len,
      endType,
      holdStartDur,
      glideDur,
      endHoldDur,
      gapDur,
      strokeDur,
      startTime,
      endTime
    });
  }

  return {
    strokes,
    totalDuration: cursor
  };
}

/**
 * タイムライン上の指定時刻（秒）におけるおてほん再生状態を純粋サンプリングする。
 * @param {{ strokes: Array<object>, totalDuration: number }} timeline
 * @param {number} elapsedSec
 */
export function sampleStrokeDemoTimeline(timeline, elapsedSec) {
  if (
    !timeline ||
    !Array.isArray(timeline.strokes) ||
    timeline.strokes.length === 0 ||
    timeline.totalDuration <= 0
  ) {
    return {
      strokeIndex: 0,
      u: 1,
      phase: "done",
      phaseProgress: 1,
      done: true,
      completedCount: 0,
      totalStrokes: 0,
      endType: "stop",
      progressRatio: 1
    };
  }

  const totalStrokes = timeline.strokes.length;
  const t = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);

  if (t >= timeline.totalDuration) {
    const last = timeline.strokes[totalStrokes - 1];
    return {
      strokeIndex: totalStrokes - 1,
      u: 1,
      phase: "done",
      phaseProgress: 1,
      done: true,
      completedCount: totalStrokes,
      totalStrokes,
      endType: last.endType,
      progressRatio: 1
    };
  }

  let seg = timeline.strokes[totalStrokes - 1];
  for (let i = 0; i < totalStrokes; i++) {
    if (t < timeline.strokes[i].endTime) {
      seg = timeline.strokes[i];
      break;
    }
  }

  const localT = Math.max(0, t - seg.startTime);
  const tAfterHoldStart = seg.holdStartDur;
  const tAfterGlide = tAfterHoldStart + seg.glideDur;
  const tAfterEndHold = tAfterGlide + seg.endHoldDur;

  let phase;
  let phaseProgress;
  let u;

  if (localT < tAfterHoldStart) {
    phase = "holdStart";
    phaseProgress = seg.holdStartDur > 0 ? clamp01(localT / seg.holdStartDur) : 1;
    u = 0;
  } else if (localT < tAfterGlide) {
    phase = "glide";
    const raw = seg.glideDur > 0 ? clamp01((localT - tAfterHoldStart) / seg.glideDur) : 1;
    phaseProgress = raw;
    // 入筆から滑らかに加速し終端へ向けて落ち着く ease-in-out
    u = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
  } else if (localT < tAfterEndHold) {
    phase = "endHold";
    phaseProgress = seg.endHoldDur > 0 ? clamp01((localT - tAfterGlide) / seg.endHoldDur) : 1;
    u = 1;
  } else {
    phase = "gap";
    phaseProgress = seg.gapDur > 0 ? clamp01((localT - tAfterEndHold) / seg.gapDur) : 1;
    u = 1;
  }

  const completedCount = phase === "gap" ? seg.index + 1 : seg.index;
  return {
    strokeIndex: seg.index,
    u,
    phase,
    phaseProgress,
    done: false,
    completedCount,
    totalStrokes,
    endType: seg.endType,
    progressRatio: clamp01(t / timeline.totalDuration)
  };
}
