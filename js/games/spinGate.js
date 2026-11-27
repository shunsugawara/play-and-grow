/**
 * Game 2: SpinGate（空間回転 × 並行記憶アクション）Canvas エンジン
 * タップ回転・スワイプ/レーン移動・星雲記憶カーテン・先読みプレビュー・オンボーディング完備。
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX } from "../core/particles.js";
import { getSpinGateParams } from "../core/dda.js";
import {
  getShapeById,
  rotateCellsCW,
  getCellsBounds,
  isOrientationMatch,
  evaluateGatePass,
  createGateSpec
} from "./spinGateLogic.js";

const TOTAL_GATES = 7;

export class SpinGateGame {
  constructor(canvas, { storage, synth, onProgress, onComplete }) {
    this.canvas = canvas;
    this.storage = storage;
    this.synth = synth;
    this.onProgress = onProgress;
    this.onComplete = onComplete;

    this.fx = new JuiceFX();
    this.warpLines = this._createWarpLines(32);

    this.gatesCleared = 0;
    this.sessionHits = 0;
    this.sessionAttempts = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.starsEarned = 0;
    this.done = false;
    this.destroyed = false;
    this.timers = [];

    this.params = getSpinGateParams(this.storage.getActiveProfile().games.spinGate.skill);

    // プレイヤーピース状態
    this.piece = {
      shapeId: "corner3",
      color: "#fde047",
      lane: 0,
      rotation: 0,
      totalTurns: 0,
      visualX: 0,
      visualAngle: 0,
      scale: 1
    };

    this.gate = null;
    this.nextGateSpec = null;
    this.gateSpawnTime = 0;
    this.ghostHint = null; // ミス時の優しい正解角度ゴースト
    this.isOnboarding = true;

    // ポインター・スワイプ追跡
    this.pointerStart = null;
    this.pieceY = 0;
    this.controlBarY = 0;

    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this.canvas.addEventListener("pointerdown", this._onPointerDown);
    this.canvas.addEventListener("pointerup", this._onPointerUp);

    this.loop = new GameLoop(canvas, {
      onUpdate: (dt, now) => this._update(dt, now),
      onRender: (ctx, w, h, now) => this._render(ctx, w, h, now),
      onResize: (w, h) => this._computeLayout(w, h)
    });
  }

  _createWarpLines(count) {
    const arr = [];
    for (let i = 0; i < count; i++) {
      arr.push({
        x: Math.random(),
        y: Math.random(),
        len: 12 + Math.random() * 28,
        speed: 0.45 + Math.random() * 0.9
      });
    }
    return arr;
  }

  _computeLayout(w, h) {
    this.controlBarY = h - 68;
    this.pieceY = h - 165;
    if (this.piece.visualX === 0) {
      this.piece.visualX = this._laneCenterX(this.piece.lane, w);
    }
  }

  _laneCenterX(laneIndex, w = this.loop.width) {
    const margin = 22;
    const laneW = (w - margin * 2) / this.params.lanes;
    return margin + laneW * (laneIndex + 0.5);
  }

  start() {
    this._spawnNextGate(true);
    this.loop.start();
  }

  destroy() {
    this.destroyed = true;
    this.timers.forEach((id) => clearTimeout(id));
    this.timers.length = 0;
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    this.canvas.removeEventListener("pointerup", this._onPointerUp);
    this.loop.destroy();
  }

  _schedule(fn, ms) {
    const id = setTimeout(() => {
      if (!this.destroyed) fn();
    }, ms);
    this.timers.push(id);
  }

  _spawnNextGate(first = false) {
    if (this.destroyed) return;
    const profile = this.storage.getActiveProfile();
    this.params = getSpinGateParams(profile.games.spinGate.skill);
    this.isOnboarding = first;

    const spec = this.nextGateSpec && !first
      ? this.nextGateSpec
      : createGateSpec(this.params, { isOnboarding: first });

    // 先読みゲートを準備
    this.nextGateSpec = createGateSpec(this.params, { isOnboarding: false });

    this.piece.shapeId = spec.shapeId;
    this.piece.color = spec.color;
    this.piece.rotation = spec.startRotation;
    this.piece.totalTurns = spec.startRotation;
    this.piece.visualAngle = spec.startRotation * (Math.PI / 2);

    if (first) {
      this.piece.lane = spec.lane;
      this.piece.visualX = this._laneCenterX(spec.lane);
    } else {
      this.piece.lane = Math.min(this.piece.lane, this.params.lanes - 1);
    }

    this.gate = {
      shapeId: spec.shapeId,
      color: spec.color,
      lane: spec.lane,
      rotation: spec.targetRotation,
      y: 78,
      resolved: false,
      fadeAlpha: 1
    };
    this.gateSpawnTime = performance.now();
    this._emitProgress();
  }

  _emitProgress() {
    if (this.onProgress) {
      this.onProgress({
        current: this.gatesCleared,
        total: TOTAL_GATES,
        combo: this.combo,
        skill: this.storage.getActiveProfile().games.spinGate.skill
      });
    }
  }

  _rotatePiece() {
    if (this.done || this.destroyed || !this.gate || this.gate.resolved) return;
    this.piece.rotation = (this.piece.rotation + 1) % 4;
    this.piece.totalTurns += 1;
    this.piece.scale = 1.18;
    this.synth.playRotate();
    this.fx.ring(this.piece.visualX, this.pieceY, {
      color: this.piece.color,
      startR: 18,
      endR: 62,
      lineWidth: 3.5,
      life: 0.25
    });
  }

  _moveLane(delta) {
    if (this.done || !this.gate || this.gate.resolved) return;
    const next = Math.max(0, Math.min(this.params.lanes - 1, this.piece.lane + delta));
    if (next !== this.piece.lane) {
      this.piece.lane = next;
      this.synth.playSlide();
    }
  }

  _handlePointerDown(e) {
    e.preventDefault();
    this.synth.unlock();
    const rect = this.canvas.getBoundingClientRect();
    this.pointerStart = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      time: performance.now()
    };
  }

  _handlePointerUp(e) {
    e.preventDefault();
    if (!this.pointerStart || this.done) return;

    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const dx = x - this.pointerStart.x;
    const dy = y - this.pointerStart.y;
    const dist = Math.hypot(dx, dy);
    this.pointerStart = null;

    // 1. 横スワイプでレーン移動
    if (dist > 34 && Math.abs(dx) > Math.abs(dy)) {
      this._moveLane(dx > 0 ? 1 : -1);
      return;
    }

    // 2. 下部コントロールボタン（◀ / ↻ / ▶）判定（5歳児がタップだけで遊べる！）
    if (y >= this.controlBarY - 38) {
      const w = this.loop.width;
      if (x < w * 0.30) {
        this._moveLane(-1);
        return;
      }
      if (x > w * 0.70) {
        this._moveLane(1);
        return;
      }
      this._rotatePiece();
      return;
    }

    // 3. フィールド上部のレーンをタップしたら、現在レーンなら回転・他レーンなら移動
    const margin = 22;
    const laneW = (this.loop.width - margin * 2) / this.params.lanes;
    const tappedLane = Math.max(0, Math.min(this.params.lanes - 1, Math.floor((x - margin) / laneW)));
    if (tappedLane !== this.piece.lane && Math.abs(y - this.pieceY) < 120) {
      this.piece.lane = tappedLane;
      this.synth.playSlide();
    } else {
      this._rotatePiece();
    }
  }

  _update(dt) {
    this.fx.update(dt);

    // ワープ線スピード（コンボで加速！）
    const speedBoost = 1 + Math.min(this.combo, 6) * 0.14;
    for (const line of this.warpLines) {
      line.y += line.speed * speedBoost * dt;
      if (line.y > 1.05) {
        line.y = -0.05;
        line.x = Math.random();
      }
    }

    // ピースのスプリング補間（累積回転で高速連打でも常に気持ちよく時計回り）
    const targetX = this._laneCenterX(this.piece.lane);
    this.piece.visualX += (targetX - this.piece.visualX) * Math.min(1, dt * 16);

    const targetAngle = this.piece.totalTurns * (Math.PI / 2);
    this.piece.visualAngle += (targetAngle - this.piece.visualAngle) * Math.min(1, dt * 18);
    this.piece.scale += (1 - this.piece.scale) * Math.min(1, dt * 14);

    if (this.ghostHint) {
      this.ghostHint.timer -= dt;
      if (this.ghostHint.timer <= 0) this.ghostHint = null;
    }

    if (!this.gate || this.done) return;

    // ゲート降下（オンボーディング時はゆっくり）
    const heightScale = this.loop.height / 640;
    const speed = (this.isOnboarding ? this.params.fallSpeed * 0.62 : this.params.fallSpeed) * heightScale;
    this.gate.y += speed * dt;

    if (!this.gate.resolved && this.gate.y >= this.pieceY - 12) {
      this.gate.resolved = true;
      const reactionMs = performance.now() - this.gateSpawnTime;
      const evalRes = evaluateGatePass(this.piece, this.gate);
      this.sessionAttempts += 1;

      const gx = this._laneCenterX(this.gate.lane);

      if (evalRes.passed) {
        this.sessionHits += 1;
        this.combo += 1;
        this.bestCombo = Math.max(this.bestCombo, this.combo);
        this.starsEarned += 1;

        this.storage.recordAttempt("spinGate", {
          success: true,
          reactionMs,
          targetMs: this.params.targetReactionMs
        });

        this.loop.triggerHitStop(0.045);
        this.fx.burst(gx, this.pieceY, {
          count: 20,
          colors: [this.gate.color, "#fde047", "#ffffff", "#34d399"],
          speed: 240
        });
        this.fx.ring(gx, this.pieceY, {
          color: "#34d399",
          startR: 20,
          endR: 120,
          lineWidth: 6
        });
        this.fx.floatSymbol(gx, this.pieceY - 36, this.combo >= 3 ? `★×${this.combo}` : "★", "#fde047", 1.25);
        this.fx.flash(this.gate.color, 0.14);
        this.synth.playGateClear(this.combo);
      } else {
        this.combo = 0;
        this.storage.recordAttempt("spinGate", {
          success: false,
          reactionMs,
          targetMs: this.params.targetReactionMs
        });

        this.fx.shake(6, 0.18);
        this.fx.ring(gx, this.pieceY, { color: "#fb7185", startR: 15, endR: 75, lineWidth: 4 });
        this.synth.playGentleMiss();

        // 正解の向きを優しくゴースト表示
        this.ghostHint = {
          x: gx,
          y: this.pieceY,
          shapeId: this.gate.shapeId,
          rotation: this.gate.rotation,
          color: this.gate.color,
          timer: 0.65
        };
      }

      this.gatesCleared += 1;
      this._emitProgress();

      if (this.gatesCleared >= TOTAL_GATES) {
        this.done = true;
        this._schedule(() => this._finishSession(), 550);
      } else {
        this._schedule(() => {
          if (!this.done) this._spawnNextGate(false);
        }, 460);
      }
    }

    if (this.gate.resolved) {
      this.gate.fadeAlpha = Math.max(0, this.gate.fadeAlpha - dt * 5);
    }
  }

  _finishSession() {
    this.synth.playFanfare();
    const accuracyPct = this.sessionAttempts > 0
      ? Math.round((this.sessionHits / this.sessionAttempts) * 100)
      : 100;
    if (this.onComplete) {
      this.onComplete({
        starsEarned: Math.max(1, Math.min(3, Math.ceil(this.starsEarned / 2.5))),
        accuracyPct,
        bestCombo: this.bestCombo,
        skill: this.storage.getActiveProfile().games.spinGate.skill
      });
    }
  }

  _render(ctx, w, h, now) {
    const tSec = now / 1000;

    // 背景
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#0b0f2a");
    grad.addColorStop(1, "#1b1444");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    this.fx.applyShake(ctx);

    // ワープスター線
    ctx.strokeStyle = "rgba(186, 230, 253, 0.22)";
    ctx.lineWidth = 2;
    for (const line of this.warpLines) {
      const lx = line.x * w;
      const ly = line.y * h;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx, ly + line.len);
      ctx.stroke();
    }

    // レーンガイド
    const margin = 22;
    const laneW = (w - margin * 2) / this.params.lanes;
    const laneBottom = this.controlBarY - 46;
    for (let i = 0; i < this.params.lanes; i++) {
      const x = margin + i * laneW;
      const isActive = i === this.piece.lane;
      ctx.fillStyle = isActive ? "rgba(56, 189, 248, 0.09)" : "rgba(255, 255, 255, 0.025)";
      ctx.fillRect(x + 4, 52, laneW - 8, laneBottom - 52);

      ctx.strokeStyle = isActive ? "rgba(56, 189, 248, 0.35)" : "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 4, 52, laneW - 8, laneBottom - 52);
    }

    // 先読みプレビュー（DDA高レベル時）
    if (this.params.previewNext && this.nextGateSpec) {
      this._renderNextPreview(ctx, w);
    }

    // 迫ってくるゲート
    if (this.gate && this.gate.fadeAlpha > 0) {
      this._renderGate(ctx, w);
    }

    // 星雲の記憶カーテン（DDA中〜高レベルでゲートを一時的に隠す！）
    if (this.params.curtainOpacity > 0 && !this.isOnboarding) {
      this._renderMemoryCurtain(ctx, w, h, tSec);
    }

    // ミス時の正解ゴーストヒント
    if (this.ghostHint) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.65, this.ghostHint.timer);
      this._drawPolyomino(
        ctx,
        this.ghostHint.x,
        this.ghostHint.y,
        this.ghostHint.shapeId,
        this.ghostHint.rotation,
        24,
        "#34d399",
        true
      );
      ctx.restore();
    }

    // プレイヤーピース（現在の一致状態でグロー色＋ロックオン光線が変化！）
    const isMatched = this.gate && !this.gate.resolved &&
      this.piece.lane === this.gate.lane &&
      isOrientationMatch(this.gate.shapeId, this.piece.rotation, this.gate.rotation);

    if (isMatched && this.gate.y < this.pieceY - 30) {
      const gx = this._laneCenterX(this.gate.lane, w);
      ctx.save();
      const beamGrad = ctx.createLinearGradient(0, this.gate.y + 36, 0, this.pieceY - 36);
      beamGrad.addColorStop(0, "rgba(52, 211, 153, 0.45)");
      beamGrad.addColorStop(1, "rgba(52, 211, 153, 0.12)");
      ctx.fillStyle = beamGrad;
      ctx.fillRect(gx - 28, this.gate.y + 36, 56, Math.max(0, this.pieceY - this.gate.y - 72));
      ctx.restore();
    }

    ctx.save();
    ctx.translate(this.piece.visualX, this.pieceY);
    ctx.scale(this.piece.scale, this.piece.scale);

    // 発光台座
    ctx.fillStyle = isMatched ? "rgba(52, 211, 153, 0.22)" : "rgba(255, 255, 255, 0.07)";
    ctx.beginPath();
    ctx.arc(0, 0, 50, 0, Math.PI * 2);
    ctx.fill();

    // ピース本体（滑らかな視覚角度で描画）
    this._drawPolyominoSmooth(ctx, 0, 0, this.piece.shapeId, this.piece.visualAngle, 24, this.piece.color);
    ctx.restore();

    // 初回オンボーディング誘導（回転矢印＋指）
    if (this.isOnboarding && this.gate && !this.gate.resolved && !isMatched) {
      this._renderOnboardingRotateGuide(ctx, this.piece.visualX, this.pieceY, tSec);
    }

    // 下部の大きなノンバーバル操作ボタン（◀ / ↻ / ▶）
    this._renderControlBar(ctx, w);

    this.fx.render(ctx, w, h);
    ctx.restore();
  }

  _renderGate(ctx, w) {
    const margin = 22;
    const laneW = (w - margin * 2) / this.params.lanes;
    const gx = this._laneCenterX(this.gate.lane, w);
    const gy = this.gate.y;

    ctx.save();
    ctx.globalAlpha = this.gate.fadeAlpha;

    // ゲートバー全体
    ctx.fillStyle = "rgba(30, 41, 82, 0.92)";
    ctx.strokeStyle = this.gate.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(margin + 6, gy - 42, w - margin * 2 - 12, 84, 18);
    ctx.fill();
    ctx.stroke();

    // 対象レーンの光る「穴（ターゲットシルエット）」
    ctx.fillStyle = "#090d24";
    ctx.beginPath();
    ctx.roundRect(gx - laneW * 0.42, gy - 36, laneW * 0.84, 72, 14);
    ctx.fill();

    this._drawPolyomino(ctx, gx, gy, this.gate.shapeId, this.gate.rotation, 22, this.gate.color, true);
    ctx.restore();
  }

  _renderMemoryCurtain(ctx, w, h, tSec) {
    const topY = h * 0.36;
    const curtainH = h * 0.22;
    const grad = ctx.createLinearGradient(0, topY, 0, topY + curtainH);
    const op = this.params.curtainOpacity;
    grad.addColorStop(0, "rgba(88, 28, 135, 0)");
    grad.addColorStop(0.25, `rgba(109, 40, 217, ${op})`);
    grad.addColorStop(0.75, `rgba(88, 28, 135, ${op})`);
    grad.addColorStop(1, "rgba(88, 28, 135, 0)");

    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(16, topY, w - 32, curtainH);

    // 雲のきらめき粒子
    ctx.fillStyle = `rgba(233, 213, 255, ${(op * 0.55).toFixed(2)})`;
    for (let i = 0; i < 6; i++) {
      const cx = 40 + ((w - 80) * i) / 5 + Math.sin(tSec * 2 + i) * 10;
      const cy = topY + curtainH * 0.5 + Math.cos(tSec * 2.5 + i) * 12;
      ctx.beginPath();
      ctx.arc(cx, cy, 18, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _renderNextPreview(ctx, w) {
    const px = w - 46;
    const py = 32;
    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
    ctx.strokeStyle = "rgba(148, 163, 184, 0.5)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(px - 28, py - 24, 56, 48, 12);
    ctx.fill();
    ctx.stroke();

    this._drawPolyomino(
      ctx,
      px,
      py,
      this.nextGateSpec.shapeId,
      this.nextGateSpec.targetRotation,
      9,
      this.nextGateSpec.color,
      false
    );
    ctx.restore();
  }

  _drawPolyomino(ctx, cx, cy, shapeId, rotation, blockSize, color, outlineOnly = false) {
    const shape = getShapeById(shapeId);
    const rotated = rotateCellsCW(shape.cells, rotation);
    const bounds = getCellsBounds(rotated);
    const offsetX = cx - (bounds.width * blockSize) / 2;
    const offsetY = cy - (bounds.height * blockSize) / 2;

    ctx.save();
    for (const [gx, gy] of bounds.cells) {
      const bx = offsetX + gx * blockSize + 2;
      const by = offsetY + gy * blockSize + 2;
      const bs = blockSize - 4;

      if (outlineOnly) {
        ctx.fillStyle = `${color}44`;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(bx, by, bs, bs, 6);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(bx, by, bs, bs, 6);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawPolyominoSmooth(ctx, cx, cy, shapeId, angleRad, blockSize, color) {
    const shape = getShapeById(shapeId);
    const bounds = getCellsBounds(shape.cells);
    const halfW = (bounds.width * blockSize) / 2;
    const halfH = (bounds.height * blockSize) / 2;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    for (const [gx, gy] of bounds.cells) {
      const bx = gx * blockSize - halfW + 2;
      const by = gy * blockSize - halfH + 2;
      const bs = blockSize - 4;
      ctx.fillStyle = color;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(bx, by, bs, bs, 6);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderOnboardingRotateGuide(ctx, x, y, tSec) {
    const pulse = 0.65 + 0.35 * Math.sin(tSec * 6);
    ctx.save();
    ctx.strokeStyle = `rgba(253, 224, 71, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(x, y, 60, -Math.PI * 0.75, Math.PI * 0.35);
    ctx.stroke();

    ctx.font = "34px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("👆", x + 36, y + 48 + Math.sin(tSec * 6) * 8);
    ctx.restore();
  }

  _renderControlBar(ctx, w) {
    const y = this.controlBarY;
    const btnH = 56;
    const btns = [
      { label: "◀", x: w * 0.16, bw: w * 0.24, bg: "rgba(56, 189, 248, 0.22)", border: "#38bdf8" },
      { label: "↻", x: w * 0.50, bw: w * 0.34, bg: "rgba(253, 224, 71, 0.26)", border: "#fde047" },
      { label: "▶", x: w * 0.84, bw: w * 0.24, bg: "rgba(56, 189, 248, 0.22)", border: "#38bdf8" }
    ];

    for (const b of btns) {
      ctx.save();
      ctx.fillStyle = b.bg;
      ctx.strokeStyle = b.border;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(b.x - b.bw / 2, y - btnH / 2, b.bw, btnH, 18);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.font = "900 28px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(b.label, b.x, y + 1);
      ctx.restore();
    }
  }
}
