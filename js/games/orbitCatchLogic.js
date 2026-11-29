/**
 * Game 3: OrbitCatch（軌道予測 × 順序記憶キャッチ）純粋ロジックモジュール
 * 壁反射を含む軌道計算、現在地起点の未来軌道スライス、おたから順序生成、非対称キャッチ/回避判定を担う。
 */

export const ORBIT_SYMBOLS = [
  { id: "star", color: "#fde047", glow: "#f59e0b", rim: "#0f172a", pattern: "dot" },
  { id: "gem", color: "#38bdf8", glow: "#0284c7", rim: "#0f172a", pattern: "facet" },
  { id: "moon", color: "#f472b6", glow: "#db2777", rim: "#0f172a", pattern: "crescent" }
];

export const HAZARD_TYPE = "hazard";

export const CATCH_HITBOX_BONUS = {
  target: 0.75,
  nonTarget: 0.28
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function getSymbolMeta(typeId) {
  return ORBIT_SYMBOLS.find((s) => s.id === typeId) || ORBIT_SYMBOLS[0];
}

/**
 * 等速直線運動＋左右壁完全弾性反射の軌道を解析的に計算する。
 * @param {number} startX
 * @param {number} startY
 * @param {number} vx - px/s
 * @param {number} vy - px/s (> 0 で下方向)
 * @param {object} bounds - { left, right }
 * @param {number} targetY - キャッチャーのY座標
 * @returns {{ points: Array<{x:number,y:number}>, landingX: number, bounces: number, flightTime: number }}
 */
export function computeTrajectory(startX, startY, vx, vy, bounds, targetY) {
  const safeVy = Math.max(20, vy);
  const left = bounds.left;
  const right = bounds.right;

  const points = [{ x: startX, y: startY }];
  let x = startX;
  let y = startY;
  let curVx = vx;
  let bounces = 0;
  let totalTime = 0;

  for (let step = 0; step < 10; step++) {
    const timeToBottom = (targetY - y) / safeVy;
    if (timeToBottom <= 0) break;

    if (Math.abs(curVx) < 1e-4) {
      totalTime += timeToBottom;
      y = targetY;
      points.push({ x, y });
      break;
    }

    const wallX = curVx > 0 ? right : left;
    const timeToWall = (wallX - x) / curVx;

    if (timeToWall > 0 && timeToWall < timeToBottom) {
      x = wallX;
      y += safeVy * timeToWall;
      totalTime += timeToWall;
      curVx = -curVx;
      bounces += 1;
      points.push({ x, y });
    } else {
      x += curVx * timeToBottom;
      y = targetY;
      totalTime += timeToBottom;
      points.push({ x, y });
      break;
    }
  }

  return {
    points,
    landingX: x,
    bounces,
    flightTime: totalTime
  };
}

/**
 * startX 基準の幾何学的壁距離から、狙った反射回数（0..2）を100%保証する初速ベクトル (vx, vy) を生成する。
 */
export function createLaunchVelocity(startX, startY, targetY, bounds, speed, desiredBounces, rng = Math.random) {
  const dy = Math.max(40, targetY - startY);
  const width = Math.max(20, bounds.right - bounds.left);
  const clampedX = Math.min(bounds.right, Math.max(bounds.left, startX));

  if (desiredBounces <= 0) {
    const targetX = bounds.left + width * (0.18 + rng() * 0.64);
    const dx = targetX - clampedX;
    const angle = Math.atan2(dy, dx);
    return {
      vx: Math.cos(angle) * speed,
      vy: Math.max(speed * 0.72, Math.sin(angle) * speed)
    };
  }

  const distLeft = clampedX - bounds.left;
  const distRight = bounds.right - clampedX;

  // 壁際発射時は遠い側の壁を選ぶことで、発射直後の極端な角度や壁衝突抜けを防ぐ
  let dir;
  if (distLeft < width * 0.30) {
    dir = 1;
  } else if (distRight < width * 0.30) {
    dir = -1;
  } else {
    dir = rng() < 0.5 ? -1 : 1;
  }

  const distToWall = dir > 0 ? distRight : distLeft;
  const horizTravel = desiredBounces === 1
    ? distToWall + width * (0.25 + rng() * 0.50)
    : distToWall + width + width * (0.20 + rng() * 0.55);

  const vy = Math.max(20, speed * (desiredBounces === 2 ? 0.68 : 0.78));
  const flightTime = dy / vy;
  const vx = (dir * horizTravel) / flightTime;

  return { vx, vy };
}

function setVec2Slot(pool, list, x, y) {
  const idx = list.length;
  let slot = pool[idx];
  if (!slot) {
    slot = { x, y };
    pool[idx] = slot;
  } else {
    slot.x = x;
    slot.y = y;
  }
  list.push(slot);
}

/**
 * 玉の現在進行座標を始点とし、未来側（進行方向）のみの予測軌道点列を切り出す。
 * @param {object} traj - computeTrajectory の戻り値
 * @param {number} ballX - 現在の玉X座標（フォールバック用途）
 * @param {number} ballY - 現在の玉Y座標
 * @param {number} guideRatio - 0..1
 * @param {number} [minLookAheadPx=110]
 * @param {object|null} [out=null] - 再利用用出力バッファ
 * @returns {{ points: Array<{x:number,y:number}>, bouncePoints: Array<{x:number,y:number}>, remainingRatio: number }}
 */
export function sliceTrajectoryFromBall(traj, ballX, ballY, guideRatio, minLookAheadPx = 110, out = null) {
  const result = out || { points: [], bouncePoints: [], remainingRatio: 0 };
  result.points.length = 0;
  result.bouncePoints.length = 0;
  result.remainingRatio = 0;

  if (!traj || !Array.isArray(traj.points) || traj.points.length < 2) {
    return result;
  }

  const pts = traj.points;
  let totalLen = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    totalLen += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
  }
  if (totalLen <= 1e-6) {
    return result;
  }

  const lastPt = pts[pts.length - 1];
  if (ballY >= lastPt.y) {
    return result;
  }

  let segIdx = 0;
  let startX;
  let startY;
  if (ballY <= pts[0].y) {
    segIdx = 0;
    startX = pts[0].x;
    startY = pts[0].y;
  } else {
    segIdx = pts.length - 2;
    for (let i = 0; i < pts.length - 1; i++) {
      if (ballY >= pts[i].y && ballY <= pts[i + 1].y) {
        segIdx = i;
        break;
      }
    }
    const p0 = pts[segIdx];
    const p1 = pts[segIdx + 1];
    const segDy = p1.y - p0.y;
    const t = segDy > 1e-6 ? Math.max(0, Math.min(1, (ballY - p0.y) / segDy)) : 0;
    startX = p0.x + (p1.x - p0.x) * t;
    startY = p0.y + (p1.y - p0.y) * t;
  }

  // 残余パス長 remLen を計算
  let remLen = 0;
  let prevX = startX;
  let prevY = startY;
  for (let k = segIdx + 1; k < pts.length; k++) {
    remLen += Math.hypot(pts[k].x - prevX, pts[k].y - prevY);
    prevX = pts[k].x;
    prevY = pts[k].y;
  }

  if (remLen <= 1e-6) {
    return result;
  }

  const clampedRatio = Math.max(0, Math.min(1, Number.isFinite(guideRatio) ? guideRatio : 1));
  const lookAhead = Math.max(0, Number.isFinite(minLookAheadPx) ? minLookAheadPx : 110);
  const drawLen = Math.max(Math.min(remLen, lookAhead), remLen * clampedRatio);

  const ptsPool = result._ptsPool || (result._ptsPool = []);
  const bpPool = result._bpPool || (result._bpPool = []);
  setVec2Slot(ptsPool, result.points, startX, startY);
  let remaining = drawLen;
  prevX = startX;
  prevY = startY;

  for (let k = segIdx + 1; k < pts.length && remaining > 1e-6; k++) {
    const next = pts[k];
    const segLen = Math.hypot(next.x - prevX, next.y - prevY);
    if (segLen <= 1e-6) {
      prevX = next.x;
      prevY = next.y;
      continue;
    }

    if (remaining >= segLen - 1e-6) {
      setVec2Slot(ptsPool, result.points, next.x, next.y);
      if (k < pts.length - 1) {
        setVec2Slot(bpPool, result.bouncePoints, next.x, next.y);
      }
      remaining = Math.max(0, remaining - segLen);
      prevX = next.x;
      prevY = next.y;
    } else {
      const frac = remaining / segLen;
      setVec2Slot(
        ptsPool,
        result.points,
        prevX + (next.x - prevX) * frac,
        prevY + (next.y - prevY) * frac
      );
      remaining = 0;
    }
  }

  result.remainingRatio = Math.max(0, Math.min(1, remLen / totalLen));
  return result;
}

/**
 * キャッチャーと玉の非対称ヒットボックス判定。
 * 正解玉には寛容（+ radius * 0.75）、ハザード・順番違い玉には厳格（+ radius * 0.28）。
 */
export function isBallInCatchZone({
  ballX,
  ballY,
  ballRadius,
  ballType,
  catcherX,
  catcherY,
  catcherWidth,
  order,
  orderIndex
}) {
  const inY = ballY + ballRadius >= catcherY - 14 && ballY - ballRadius <= catcherY + 18;
  if (!inY) return false;

  const expectedType = Array.isArray(order) ? order[orderIndex] : null;
  const isExpectedTarget = ballType !== HAZARD_TYPE && ballType === expectedType;
  const bonusRatio = isExpectedTarget ? CATCH_HITBOX_BONUS.target : CATCH_HITBOX_BONUS.nonTarget;
  return Math.abs(ballX - catcherX) <= catcherWidth / 2 + ballRadius * bonusRatio;
}

/**
 * キャッチすべきシンボルの順番（長さ1〜3）を生成する。
 */
export function createOrder(length, rng = Math.random) {
  const safeLen = Math.max(1, Math.min(length, ORBIT_SYMBOLS.length));
  const pool = ORBIT_SYMBOLS.map((s) => s.id);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, safeLen);
}

/**
 * キャッチャーで玉を受け止めたときの判定。
 */
export function evaluateBallCatch(ballType, order, orderIndex) {
  if (ballType === HAZARD_TYPE) {
    return { outcome: "miss", reason: "hazard", completedOrder: false };
  }
  const expected = order[orderIndex];
  if (ballType === expected) {
    return {
      outcome: "hit",
      reason: "matched",
      completedOrder: orderIndex + 1 >= order.length
    };
  }
  return { outcome: "miss", reason: "wrong_order", completedOrder: false };
}

/**
 * 玉がキャッチャーを通り過ぎた（キャッチしなかった）ときの判定。
 */
export function evaluateBallPass(ballType, order, orderIndex) {
  const expected = order[orderIndex];
  if (ballType === expected) {
    return { outcome: "miss", reason: "dropped_target" };
  }
  return { outcome: "avoided", reason: "safe_ignore" };
}

/**
 * 5歳向け低DDA（skill < 3.5）およびオンボーディング／救済時用の磁気アシスト設定を算出する。
 * skill >= 3.5 かつ通常時は strength = 0 で完全OFF。
 */
export function getMagnetAssistConfig(skill, isOnboarding = false, safetyActive = false) {
  const safeSkill = Number.isFinite(skill) ? skill : 1.5;
  let strength = safeSkill < 3.5 ? clamp((3.5 - safeSkill) / 3.5, 0, 1) : 0;
  if (isOnboarding || safetyActive) {
    strength = Math.max(strength, 0.75);
  }
  return {
    strength,
    rangeY: 68 + 38 * strength,
    rangeXPad: 24 + 28 * strength,
    pullSpeed: 190 * strength
  };
}

/**
 * キャッチャー直上の最終キャッチ帯でのみ正解ターゲット玉をわずかに吸い寄せる。
 * ハザード玉と順番違い玉は一切動かさない（pulled: false）。
 */
export function computeMagneticPull({
  ballX,
  ballY,
  ballType,
  catcherX,
  catcherY,
  catcherWidth,
  order,
  orderIndex,
  bounds,
  strength,
  dt
}, out = null) {
  const result = out || { ballX, dx: 0, pulled: false, proximity: 0 };
  result.ballX = ballX;
  result.dx = 0;
  result.pulled = false;
  result.proximity = 0;

  if (!Number.isFinite(strength) || strength <= 0 || !Number.isFinite(dt) || dt <= 0) {
    return result;
  }

  const expectedType = Array.isArray(order) ? order[orderIndex] : null;
  const isTarget = ballType !== HAZARD_TYPE && ballType === expectedType;
  if (!isTarget) {
    return result;
  }

  const s = clamp(strength, 0, 1);
  const rangeY = 68 + 38 * s;
  const rangeXPad = 24 + 28 * s;
  const pullSpeed = 190 * s;

  const dy = catcherY - ballY;
  const diffX = catcherX - ballX;
  const maxHoriz = catcherWidth / 2 + rangeXPad;

  if (dy < -10 || dy > rangeY || Math.abs(diffX) > maxHoriz) {
    return result;
  }

  const yNorm = dy >= 0 ? 1 - dy / Math.max(1, rangeY) : 1 - Math.abs(dy) / 12;
  const xNorm = 1 - Math.abs(diffX) / Math.max(1, maxHoriz);
  const proximity = clamp(0.15 + 0.55 * clamp(yNorm, 0, 1) + 0.30 * clamp(xNorm, 0, 1), 0.05, 1);

  const step = Math.min(Math.abs(diffX), pullSpeed * (0.45 + 0.55 * proximity) * dt);
  const rawDx = diffX === 0 ? 0 : Math.sign(diffX) * step;

  const minX = bounds && Number.isFinite(bounds.left) ? bounds.left : -Infinity;
  const maxX = bounds && Number.isFinite(bounds.right) ? bounds.right : Infinity;
  const nextBallX = clamp(ballX + rawDx, minX, maxX);

  result.ballX = nextBallX;
  result.dx = nextBallX - ballX;
  result.pulled = true;
  result.proximity = proximity;
  return result;
}

/**
 * DDA段階と玉種別に応じた壁反射回数（0..2）を決定する。
 * 高DDA（maxBounces >= 2）ではターゲット玉の50%で2回反射を生成する。
 */
export function selectDesiredBounces(maxBounces, isOnboarding, isTargetBall, rng = Math.random) {
  if (isOnboarding) return 1;
  if (!Number.isFinite(maxBounces) || maxBounces <= 0) return 0;

  const r = clamp(Number(rng()), 0, 0.999999);
  if (maxBounces === 1) {
    return r < 0.5 ? 1 : 0;
  }

  if (isTargetBall) {
    if (r < 0.50) return 2;
    if (r < 0.85) return 1;
    return 0;
  }

  return Math.min(maxBounces, Math.floor(r * (maxBounces + 1)));
}

/**
 * 2回以上壁反射した正解ターゲット玉のスーパーキャッチ判定（evaluateBallCatchとは独立）。
 */
export function isSuperCatch(ballType, order, orderIndex, bouncesSoFar) {
  const expectedType = Array.isArray(order) ? order[orderIndex] : null;
  return Boolean(
    ballType !== HAZARD_TYPE &&
    ballType === expectedType &&
    Number(bouncesSoFar) >= 2
  );
}

/**
 * セッション獲得スター（1..3）を算出する。スーパーキャッチ達成数を加算還元する。
 */
export function computeOrbitCatchStars(orderStars, superCatchCount = 0) {
  const safeOrderStars = Number.isFinite(orderStars) ? Math.max(0, orderStars) : 0;
  const safeSuper = Number.isFinite(superCatchCount) ? Math.max(0, Math.floor(superCatchCount)) : 0;
  return Math.max(1, Math.min(3, Math.ceil((safeOrderStars + safeSuper) / 2)));
}
