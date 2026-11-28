/**
 * 書き順なぞり書き判定＆リズム評価の純粋ロジックモジュール
 * すべての座標は正規化空間 [0.0, 1.0] x [0.0, 1.0] で扱う。
 */

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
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
 * ポリラインを長さベースで count 個の等間隔点にリサンプリングする。
 */
export function resamplePolyline(points, count = 20) {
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
  // ループ画（す・あ・の）の自己交差でショートカットしないよう最大前進幅を抑制
  const maxJump = Math.max(2, Math.min(4, Math.ceil(n * 0.16)));
  const limit = Math.min(n - 1, currentIndex + maxJump);

  let best = currentIndex;
  for (let i = currentIndex; i <= limit; i++) {
    if (dist(resampledTemplate[i], userPoint) <= tolerance) {
      best = i;
    }
  }
  return best;
}

/**
 * 1画のなぞり書き軌跡（userPoints）がお手本（templatePoints）の正しい書き順・向きに一致するか判定する。
 * @param {Array<{x:number,y:number}>} templatePoints
 * @param {Array<{x:number,y:number}>} userPoints
 * @param {object} options - { tolerance?: number, beatPhase?: number }
 */
export function evaluateStrokeTrace(templatePoints, userPoints, options = {}) {
  const tolerance = options.tolerance ?? 0.16;
  const beatPhase = options.beatPhase ?? 0.5;

  if (!templatePoints || templatePoints.length < 2 || !userPoints || userPoints.length < 2) {
    return { hit: false, grade: "miss", reason: "too_short", progress: 0 };
  }

  const tpl = resamplePolyline(templatePoints, 20);
  const startPt = tpl[0];
  const endPt = tpl[tpl.length - 1];
  const userStart = userPoints[0];
  const userEnd = userPoints[userPoints.length - 1];

  // 逆向き検出（始点より終点にずっと近い場所から描き始めた場合）
  const dStartToStart = dist(userStart, startPt);
  const dStartToEnd = dist(userStart, endPt);
  const dEndToStart = dist(userEnd, startPt);
  const strokeSpan = dist(startPt, endPt);

  if (strokeSpan > 0.15 && dStartToEnd < tolerance * 1.1 && dEndToStart < tolerance * 1.25 && dStartToStart > tolerance * 1.2) {
    return { hit: false, grade: "miss", reason: "reverse", progress: 0 };
  }

  // 始点チェック
  if (dStartToStart > tolerance * 1.35) {
    return { hit: false, grade: "miss", reason: "wrong_start", progress: 0 };
  }

  // 単調前進シミュレーション（正しい順番で経由点を通ったか）
  let prog = 0;
  let offTrackCount = 0;
  for (const pt of userPoints) {
    const nextProg = advanceTraceProgress(tpl, pt, prog, tolerance);
    prog = nextProg;
    // お手本全体から極端に外れていないかチェック
    let minD = Infinity;
    for (const tp of tpl) {
      const d = dist(pt, tp);
      if (d < minD) minD = d;
    }
    if (minD > tolerance * 1.85) {
      offTrackCount += 1;
    }
  }

  const coverage = prog / (tpl.length - 1);
  const offRatio = offTrackCount / userPoints.length;

  if (coverage < 0.78 || offRatio > 0.42) {
    return { hit: false, grade: "miss", reason: "incomplete", progress: coverage };
  }

  // ビート位相によるリズム評価（正しく書ければ常に成功、ビート一致でPERFECTボーナス）
  const normPhase = ((beatPhase % 1) + 1) % 1;
  const beatDist = Math.min(normPhase, 1 - normPhase);
  const isPerfect = beatDist <= 0.28;

  return {
    hit: true,
    grade: isPerfect ? "perfect" : "good",
    reason: "ok",
    progress: coverage
  };
}

/**
 * ポリライン点列のタプル配列 [[x,y], ...] を [{x,y}, ...] に変換するヘルパー。
 */
export function toPoints(tuples) {
  return tuples.map(([x, y]) => ({ x, y }));
}
