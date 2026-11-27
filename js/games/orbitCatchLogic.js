/**
 * Game 3: OrbitCatch（軌道予測 × 順序記憶キャッチ）純粋ロジックモジュール
 * 壁反射を含む軌道計算、おたから順序生成、キャッチ/回避判定を担う。
 */

export const ORBIT_SYMBOLS = [
  { id: "star", color: "#fde047", glow: "#f59e0b" },
  { id: "gem", color: "#38bdf8", glow: "#0284c7" },
  { id: "moon", color: "#f472b6", glow: "#db2777" }
];

export const HAZARD_TYPE = "hazard";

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
 * 狙った反射回数（0..2）と速度から、自然な初速ベクトル (vx, vy) を生成する。
 */
export function createLaunchVelocity(startX, startY, targetY, bounds, speed, desiredBounces, rng = Math.random) {
  const dy = Math.max(120, targetY - startY);
  const width = Math.max(100, bounds.right - bounds.left);

  if (desiredBounces <= 0) {
    const targetX = bounds.left + width * (0.18 + rng() * 0.64);
    const dx = targetX - startX;
    const angle = Math.atan2(dy, dx);
    return {
      vx: Math.cos(angle) * speed,
      vy: Math.max(speed * 0.72, Math.sin(angle) * speed)
    };
  }

  // 壁反射を発生させるために十分な横成分を与える
  const dir = rng() < 0.5 ? -1 : 1;
  const horizTravel = desiredBounces === 1
    ? width * (0.65 + rng() * 0.45)
    : width * (1.45 + rng() * 0.55);

  const vy = speed * (desiredBounces === 2 ? 0.68 : 0.78);
  const flightTime = dy / vy;
  const vx = (dir * horizTravel) / flightTime;

  return { vx, vy };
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
