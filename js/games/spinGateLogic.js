/**
 * Game 2: SpinGate（空間回転 × 並行記憶アクション）純粋ロジックモジュール
 * ポリオミノの90度回転・正規化・見た目等価比較・ゲート生成を担う。
 */

export const SHAPES = [
  // Tier 1: 5歳児でも一目で向きがわかるシンプルな形
  { id: "bar2", tier: 1, color: "#38bdf8", cells: [[0, 0], [1, 0]] },
  { id: "corner3", tier: 1, color: "#fde047", cells: [[0, 0], [1, 0], [0, 1]] },
  { id: "diag2", tier: 1, color: "#34d399", cells: [[0, 0], [1, 1]] },

  // Tier 2: 標準的なテトロミノ
  { id: "l4", tier: 2, color: "#fb923c", cells: [[0, 0], [0, 1], [0, 2], [1, 2]] },
  { id: "t4", tier: 2, color: "#f472b6", cells: [[0, 0], [1, 0], [2, 0], [1, 1]] },
  { id: "s4", tier: 2, color: "#a78bfa", cells: [[1, 0], [2, 0], [0, 1], [1, 1]] },

  // Tier 3: 非対称でメンタルローテーションを強く刺激する形
  { id: "j4", tier: 3, color: "#22d3ee", cells: [[1, 0], [1, 1], [1, 2], [0, 2]] },
  { id: "z4", tier: 3, color: "#fb7185", cells: [[0, 0], [1, 0], [1, 1], [2, 1]] },
  { id: "p5", tier: 3, color: "#c084fc", cells: [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2]] }
];

export function getShapeById(shapeId) {
  return SHAPES.find((s) => s.id === shapeId) || SHAPES[0];
}

/**
 * セル配列の最小X・最小Yを0に揃え、決定論的にソートする。
 */
export function normalizeCells(cells) {
  let minX = Infinity;
  let minY = Infinity;
  for (const [x, y] of cells) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
  }
  return cells
    .map(([x, y]) => [x - minX, y - minY])
    .sort((a, b) => (a[1] !== b[1] ? a[1] - b[1] : a[0] - b[0]));
}

/**
 * セル配列を時計回りに90度 × quarterTurns 回転し、正規化して返す。
 */
export function rotateCellsCW(cells, quarterTurns = 1) {
  const turns = ((quarterTurns % 4) + 4) % 4;
  let cur = cells.map(([x, y]) => [x, y]);
  for (let i = 0; i < turns; i++) {
    cur = cur.map(([x, y]) => [-y, x]);
  }
  return normalizeCells(cur);
}

export function cellsSignature(cells) {
  return normalizeCells(cells)
    .map(([x, y]) => `${x}:${y}`)
    .join("|");
}

/**
 * 対称形（例: 2マス棒の0°と180°）を含めて、見た目が完全に一致しているか判定する。
 */
export function isOrientationMatch(shapeId, rotA, rotB) {
  const shape = getShapeById(shapeId);
  const sigA = cellsSignature(rotateCellsCW(shape.cells, rotA));
  const sigB = cellsSignature(rotateCellsCW(shape.cells, rotB));
  return sigA === sigB;
}

/**
 * 回転後のバウンディングボックス幅・高さを返す（Canvas中央描画用）。
 */
export function getCellsBounds(cells) {
  const norm = normalizeCells(cells);
  let maxX = 0;
  let maxY = 0;
  for (const [x, y] of norm) {
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { width: maxX + 1, height: maxY + 1, cells: norm };
}

export const SPINGATE_BASE_RADIUS = 44;
export const SPINGATE_GATE_HALF_H = 46;
export const SPINGATE_BTN_HEIGHT = 56;

/**
 * 画面サイズに基づく SpinGate 垂直レイアウト座標を算出する。
 */
export function computeSpinGateLayout(width, height) {
  const safeH = Math.max(120, Number.isFinite(height) && height > 0 ? height : 600);
  const safeW = Math.max(120, Number.isFinite(width) && width > 0 ? width : 375);
  if (safeH < 260) {
    const btnHeight = Math.max(36, Math.round(safeH * 0.2));
    const controlBarY = safeH - btnHeight / 2 - 8;
    const laneBottom = controlBarY - btnHeight / 2 - 8;
    const pieceY = Math.max(64, laneBottom - Math.round(safeH * 0.22));
    return {
      width: safeW,
      height: safeH,
      controlBarY,
      laneBottom,
      pieceY,
      baseRadius: SPINGATE_BASE_RADIUS,
      btnHeight
    };
  }
  const controlBarY = safeH - 56;
  const laneBottom = controlBarY - SPINGATE_BTN_HEIGHT / 2 - 22;
  const pieceY = laneBottom - 68;
  return {
    width: safeW,
    height: safeH,
    controlBarY,
    laneBottom,
    pieceY,
    baseRadius: SPINGATE_BASE_RADIUS,
    btnHeight: SPINGATE_BTN_HEIGHT
  };
}

/**
 * 下部コントロールボタン（◀ / ↻ / ▶）の描画・ヒット判定共通矩形を返す。
 */
export function computeControlButtons(width, controlBarY, btnH = SPINGATE_BTN_HEIGHT) {
  const defs = [
    { id: "left", label: "◀", cx: width * 0.16, bw: width * 0.25, bg: "rgba(56, 189, 248, 0.22)", border: "#38bdf8" },
    { id: "rotate", label: "↻", cx: width * 0.50, bw: width * 0.32, bg: "rgba(253, 224, 71, 0.26)", border: "#fde047" },
    { id: "right", label: "▶", cx: width * 0.84, bw: width * 0.25, bg: "rgba(56, 189, 248, 0.22)", border: "#38bdf8" }
  ];
  const top = controlBarY - btnH / 2;
  const bottom = controlBarY + btnH / 2;
  return defs.map((d) => ({
    ...d,
    x: d.cx,
    y: controlBarY,
    bh: btnH,
    left: d.cx - d.bw / 2,
    right: d.cx + d.bw / 2,
    top,
    bottom
  }));
}

/**
 * 座標が下部コントロールボタンの見た目矩形内にあるか判定する。
 */
export function hitTestControlButton(x, y, buttons) {
  for (const b of buttons) {
    if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) {
      return b;
    }
  }
  return null;
}

/**
 * 記憶カーテンの上下境界と高さを算出する。
 */
export function computeCurtainBounds(height, curtainBottomRatio = 0.52) {
  const curtainH = height * 0.28;
  const bottom = height * curtainBottomRatio;
  const top = bottom - curtainH;
  return { top, bottom, height: curtainH };
}

/**
 * ゲートが記憶カーテンによって遮蔽中かどうかを判定する。
 */
export function isGateConcealedByCurtain({
  gateY,
  curtainOpacity,
  curtainTop,
  curtainBottom,
  gateHalfHeight = 38
}) {
  if (!(curtainOpacity > 0)) return false;
  return gateY + gateHalfHeight > curtainTop && gateY - gateHalfHeight < curtainBottom;
}

/**
 * ゲート通過判定（レーン一致かつ向き一致）
 */
export function evaluateGatePass(piece, gate) {
  const laneOk = piece.lane === gate.lane;
  const rotOk = isOrientationMatch(gate.shapeId, piece.rotation, gate.rotation);
  return {
    passed: laneOk && rotOk,
    laneOk,
    rotOk
  };
}

/**
 * DDAパラメータに基づき新しいゲートを生成する。
 * @param {object} params - getSpinGateParams の戻り値
 * @param {object} options - { isOnboarding?: boolean, isOnboardingLane?: boolean, prevLane?: number, sameLaneStreak?: number }
 */
export function createGateSpec(params, options = {}, rng = Math.random) {
  const pool = SHAPES.filter((s) => s.tier <= params.shapeTier);
  const shape = options.isOnboarding
    ? getShapeById("corner3")
    : pool[Math.floor(rng() * pool.length)];

  const hasPrevLane = Number.isInteger(options.prevLane) && options.prevLane >= 0 && options.prevLane < params.lanes;
  let lane;
  if (options.isOnboarding) {
    lane = Math.floor(params.lanes / 2);
  } else if (hasPrevLane && params.lanes > 1) {
    const otherLanes = [];
    for (let i = 0; i < params.lanes; i++) {
      if (i !== options.prevLane) otherLanes.push(i);
    }
    if (options.isOnboardingLane || (options.sameLaneStreak ?? 0) >= 2) {
      lane = otherLanes[Math.floor(rng() * otherLanes.length)];
    } else if (rng() < 0.72) {
      lane = otherLanes[Math.floor(rng() * otherLanes.length)];
    } else {
      lane = options.prevLane;
    }
  } else {
    lane = Math.floor(rng() * params.lanes);
  }

  // ピースの開始角度とゲートの角度を選ぶ（オンボーディング時は1回転で合う角度にする）
  const startRotation = options.isOnboarding ? 0 : Math.floor(rng() * 4);
  let targetRotation;

  if (options.isOnboarding) {
    targetRotation = 1; // 1回タップでぴったり！
  } else {
    // できるだけ現在角度と異なる向きを選ぶ（最大6回試行）
    targetRotation = (startRotation + 1 + Math.floor(rng() * 3)) % 4;
    for (let i = 0; i < 6; i++) {
      const cand = Math.floor(rng() * 4);
      if (!isOrientationMatch(shape.id, startRotation, cand)) {
        targetRotation = cand;
        break;
      }
    }
  }

  return {
    shapeId: shape.id,
    color: shape.color,
    lane,
    targetRotation,
    startRotation
  };
}
