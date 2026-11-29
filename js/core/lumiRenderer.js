/**
 * 統一デザイン・4段階感情表現対応の主人公「ルミ」Canvas 2D 共通レンダラ
 * テスト用モックCanvas（quadraticCurveTo / bezierCurveTo / strokeRect 等未実装）と
 * 100%互換を保つため、arc / ellipse / moveTo / lineTo / drawMiniStar のみを使用する。
 */
import { drawMiniStar } from "./particles.js";

/**
 * コンボ数とミス状態からルミの感情モードを決定する。
 * @param {object} options
 * @param {number} [options.combo=0]
 * @param {boolean} [options.isMiss=false]
 * @returns {"miss"|"normal"|"groovy"|"fever"}
 */
export function resolveLumiMood({ combo = 0, isMiss = false } = {}) {
  if (isMiss) return "miss";
  const c = Math.max(0, Number(combo) || 0);
  if (c >= 5) return "fever";
  if (c >= 2) return "groovy";
  return "normal";
}

function drawCrown(ctx, yOffset = -20) {
  ctx.save();
  ctx.fillStyle = "#fde047";
  ctx.strokeStyle = "#f59e0b";
  ctx.lineWidth = 1.6;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(-7, yOffset);
  ctx.lineTo(-8, yOffset - 9);
  ctx.lineTo(-3.5, yOffset - 4.5);
  ctx.lineTo(0, yOffset - 11);
  ctx.lineTo(3.5, yOffset - 4.5);
  ctx.lineTo(8, yOffset - 9);
  ctx.lineTo(7, yOffset);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawMoodEyes(ctx, mood, tSec) {
  if (mood === "miss") {
    // ＞ ＜ 困り目
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2.3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(-9, -4);
    ctx.lineTo(-4, -1);
    ctx.lineTo(-9, 2);
    ctx.moveTo(9, -4);
    ctx.lineTo(4, -1);
    ctx.lineTo(9, 2);
    ctx.stroke();
    return;
  }

  if (mood === "groovy") {
    // ^ ^ アーチ笑顔目
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(-6, 1, 3.6, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(6, 1, 3.6, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    return;
  }

  if (mood === "fever") {
    // キラキラ星目 + 白ハイライト
    const spin = tSec * 1.8;
    ctx.fillStyle = "#0f172a";
    drawMiniStar(ctx, -6, -1.5, 4, 4.4, 1.9, spin);
    drawMiniStar(ctx, 6, -1.5, 4, 4.4, 1.9, -spin);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(-6, -1.5, 1.3, 0, Math.PI * 2);
    ctx.arc(6, -1.5, 1.3, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  // normal: つぶらな瞳 + 白ハイライト
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.arc(-6, -1.5, 3.0, 0, Math.PI * 2);
  ctx.arc(6, -1.5, 3.0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(-7, -2.6, 1.15, 0, Math.PI * 2);
  ctx.arc(5, -2.6, 1.15, 0, Math.PI * 2);
  ctx.fill();
}

function drawMoodMouth(ctx, mood) {
  if (mood === "miss") {
    // ギザ波口
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(-5, 6);
    ctx.lineTo(-2.5, 4.2);
    ctx.lineTo(0, 6);
    ctx.lineTo(2.5, 4.2);
    ctx.lineTo(5, 6);
    ctx.stroke();
    return;
  }

  if (mood === "groovy" || mood === "fever") {
    // 開いた笑顔口
    const r = mood === "fever" ? 4.8 : 4.2;
    ctx.fillStyle = "#fb7185";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 3.6, r, 0, Math.PI, false);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    return;
  }

  // normal: にっこり弧口
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(0, 3.2, 3.8, 0.18 * Math.PI, 0.82 * Math.PI);
  ctx.stroke();
}

/**
 * 統一ルミマスコットを指定座標へ描画する。
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} options
 */
export function renderLumiCharacter(
  ctx,
  {
    x = 0,
    y = 0,
    scale = 1,
    scaleX = 1,
    scaleY = 1,
    combo = 0,
    isMiss = false,
    beatFrac = 0,
    tSec = 0,
    isWatch = false,
    propEmoji = null
  } = {}
) {
  const mood = resolveLumiMood({ combo, isMiss });
  const normBeat = ((Number(beatFrac) || 0) % 1 + 1) % 1;
  const pulse = Math.pow(1 - normBeat, 2);

  let beatBob = -pulse * 3.0;
  let nodScaleX = 1 + pulse * 0.04;
  let nodScaleY = 1 - pulse * 0.04;
  let tilt = 0;

  if (mood === "miss") {
    beatBob = 1.5;
    nodScaleX = 1.04;
    nodScaleY = 0.94;
  } else if (mood === "groovy") {
    beatBob = -pulse * 4.4;
    nodScaleX = 1 + pulse * 0.06;
    nodScaleY = 1 - pulse * 0.06;
    tilt = Math.sin(tSec * 6.5) * 0.07;
  } else if (mood === "fever") {
    beatBob = -pulse * 5.6;
    nodScaleX = 1 + pulse * 0.08;
    nodScaleY = 1 - pulse * 0.08;
    tilt = Math.sin(tSec * 8.5) * 0.11;
  }

  ctx.save();
  ctx.translate(x, y + beatBob);
  if (tilt !== 0) ctx.rotate(tilt);
  ctx.scale(scale * scaleX * nodScaleX, scale * scaleY * nodScaleY);

  // 1. 感情・ビート連動オーラ
  if (mood === "fever") {
    const hue = Math.round((tSec * 200) % 360);
    ctx.fillStyle = `hsla(${hue}, 95%, 65%, ${(0.30 + pulse * 0.14).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(0, 0, 29 + pulse * 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `hsla(${(hue + 60) % 360}, 95%, 72%, 0.72)`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 25 + pulse * 4, 0, Math.PI * 2);
    ctx.stroke();
  } else if (mood === "groovy") {
    const isGold = Number(combo) >= 4;
    ctx.fillStyle = isGold
      ? `rgba(253, 224, 71, ${(0.26 + pulse * 0.12).toFixed(2)})`
      : `rgba(56, 189, 248, ${(0.26 + pulse * 0.12).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(0, 0, 27 + pulse * 4, 0, Math.PI * 2);
    ctx.fill();
  } else if (mood === "miss") {
    ctx.fillStyle = "rgba(251, 113, 133, 0.24)";
    ctx.beginPath();
    ctx.arc(0, 0, 25, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = isWatch
      ? `rgba(56, 189, 248, ${(0.24 + pulse * 0.10).toFixed(2)})`
      : `rgba(253, 224, 71, ${(0.20 + pulse * 0.10).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(0, 0, 26 + pulse * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. うさ耳（ミス時は垂れ耳、通常〜フィーバーは拍同期で揺れる）
  const earSway = mood === "miss" ? 0 : pulse * 0.1;
  ctx.fillStyle = "#fde047";
  ctx.beginPath();
  if (mood === "miss") {
    ctx.ellipse(-12, -13, 4.3, 8.5, -0.88, 0, Math.PI * 2);
    ctx.ellipse(12, -13, 4.3, 8.5, 0.88, 0, Math.PI * 2);
  } else {
    ctx.ellipse(-9, -18, 4.5, 9, -0.22 - earSway, 0, Math.PI * 2);
    ctx.ellipse(9, -18, 4.5, 9, 0.22 + earSway, 0, Math.PI * 2);
  }
  ctx.fill();

  ctx.save();
  ctx.fillStyle = "#fda4af";
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  if (mood === "miss") {
    ctx.ellipse(-12, -13, 2.0, 4.8, -0.88, 0, Math.PI * 2);
    ctx.ellipse(12, -13, 2.0, 4.8, 0.88, 0, Math.PI * 2);
  } else {
    ctx.ellipse(-9, -18, 2.1, 5.2, -0.22 - earSway, 0, Math.PI * 2);
    ctx.ellipse(9, -18, 2.1, 5.2, 0.22 + earSway, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.restore();

  // 3. ボディ
  ctx.fillStyle = "#fde047";
  ctx.beginPath();
  ctx.arc(0, 0, 19, 0, Math.PI * 2);
  ctx.fill();

  // 4. フィーバー時のミニ王冠
  if (mood === "fever") {
    drawCrown(ctx, -18.5);
  }

  // 5. ほっぺ
  ctx.save();
  ctx.fillStyle = "#fb7185";
  ctx.globalAlpha = mood === "miss" ? 0.42 : mood === "normal" ? 0.65 : 0.80;
  ctx.beginPath();
  ctx.ellipse(-11, 4, 3.3, 2.1, 0, 0, Math.PI * 2);
  ctx.ellipse(11, 4, 3.3, 2.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 6. 目・口
  drawMoodEyes(ctx, mood, tSec);
  drawMoodMouth(ctx, mood);

  // 7. フィーバー時の音符♪浮遊
  if (mood === "fever") {
    ctx.save();
    ctx.font = "900 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fde047";
    ctx.fillText("♪", -24, -13 + Math.sin(tSec * 6) * 3.5);
    ctx.fillStyle = "#7dd3fc";
    ctx.fillText("♪", 24, -17 + Math.cos(tSec * 6) * 3.5);
    ctx.restore();
  }

  // 8. 持ち物（TraceRhythm用の筆・剣）
  if (propEmoji) {
    ctx.save();
    ctx.translate(20, -10 - pulse * 2);
    ctx.rotate(pulse * 0.16);
    ctx.font = "20px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(propEmoji, 0, 0);
    ctx.restore();
  }

  ctx.restore();
}
