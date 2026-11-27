/**
 * Game 1: StarStep（記憶 × リズム空間ホップ）純粋ロジックモジュール
 * Canvas/DOM非依存でユニットテスト可能。
 */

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

/**
 * 視覚的に「星座の道」として辿りやすい空間シーケンスを生成する。
 * 連続セルは直前と異なり、できるだけ隣接〜近傍（距離1〜2）を優先して選択する。
 */
export function generateStarSequence(gridSize, length, rng = Math.random) {
  const totalCells = gridSize * gridSize;
  const safeLen = Math.max(1, Math.min(length, totalCells));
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
    const nearCandidates = [];
    const farCandidates = [];

    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c < gridSize; c++) {
        const key = `${r},${c}`;
        if (used.has(key)) continue;
        const dist = Math.abs(r - prev.r) + Math.abs(c - prev.c);
        if (dist >= 1 && dist <= 2) {
          nearCandidates.push({ r, c });
        } else {
          farCandidates.push({ r, c });
        }
      }
    }

    const pool = nearCandidates.length > 0 && rng() < 0.82
      ? nearCandidates
      : (farCandidates.length > 0 ? farCandidates : nearCandidates);

    const next = pool[Math.floor(rng() * pool.length)];
    seq.push(next);
    used.add(cellKey(next));
  }

  return seq;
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
