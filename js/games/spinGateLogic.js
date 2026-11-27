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
 * @param {object} options - { isOnboarding?: boolean, prevLane?: number }
 */
export function createGateSpec(params, options = {}, rng = Math.random) {
  const pool = SHAPES.filter((s) => s.tier <= params.shapeTier);
  const shape = options.isOnboarding
    ? getShapeById("corner3")
    : pool[Math.floor(rng() * pool.length)];

  const lane = options.isOnboarding
    ? Math.floor(params.lanes / 2)
    : Math.floor(rng() * params.lanes);

  // ピースの開始角度とゲートの角度を選ぶ（オンボーディング時は1回転で合う角度にする）
  const startRotation = options.isOnboarding ? 0 : Math.floor(rng() * 4);
  let targetRotation;

  if (options.isOnboarding) {
    targetRotation = 1; // 1回タップでぴったり！
  } else {
    // できるだけ現在角度と異なる向きを選ぶ（最大10回試行）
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
