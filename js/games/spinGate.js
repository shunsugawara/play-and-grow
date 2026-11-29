/**
 * Game 2: SpinGate（空間回転 × 並行記憶アクション）Canvas エンジン
 * pointerdown 即時反応・スワイプ/タップ統一・星雲記憶カーテン・先読みプレビュー・2段階オンボーディング完備。
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX } from "../core/particles.js";
import { getSpinGateParams } from "../core/dda.js";
import {
  SPINGATE_BASE_RADIUS,
  rotateCellsCW,
  getCellsBounds,
  getShapeById,
  isOrientationMatch,
  evaluateGatePass,
  createGateSpec,
  computeSpinGateLayout,
  computeControlButtons,
  hitTestControlButton,
  computeCurtainBounds,
  isGateConcealedByCurtain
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
      bumpX: 0,
      visualAngle: 0,
      scale: 1
    };

    this.gate = null;
    this.nextGateSpec = null;
    this.nextGateIsOnboardingLane = false;
    this.lastSpawnedLane = null;
    this.sameLaneStreak = 0;
    this.gateSpawnTime = 0;
    this.gateBoost = false;
    this.wasGateConcealed = false;
    this.ghostHint = null; // ミス時の優しい正解角度ゴースト
    this.safetyAssistGates = 0; // 3連続ミス救済時の一時カーテン緩和＆操作ガイド
    this.isOnboarding = true;
    this.isOnboardingLane = false;

    // ポインター・ボタン押下・壁フィードバック状態（ボタンとフィールドスワイプを分離管理）
    this.activePointer = null;
    this.buttonPointers = new Map();
    this.pressedBtn = null;
    this.pressTimer = 0;
    this.wallBump = null;
    this._layoutInitialized = false;

    this.pieceY = 0;
    this.laneBottom = 0;
    this.controlBarY = 0;

    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onPointerCancel = this._handlePointerCancel.bind(this);
    this.canvas.addEventListener("pointerdown", this._onPointerDown);
    this.canvas.addEventListener("pointermove", this._onPointerMove);
    this.canvas.addEventListener("pointerup", this._onPointerUp);
    this.canvas.addEventListener("pointercancel", this._onPointerCancel);
    window.addEventListener("pointerup", this._onPointerUp);
    window.addEventListener("pointercancel", this._onPointerCancel);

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
    const layout = computeSpinGateLayout(w, h);
    this.controlBarY = layout.controlBarY;
    this.laneBottom = layout.laneBottom;
    this.pieceY = layout.pieceY;
    this._layoutInitialized = true;
    this.piece.visualX = this._laneCenterX(this.piece.lane, w);
  }

  _laneCenterX(laneIndex, w = this.loop.width) {
    const margin = 22;
    const laneW = (w - margin * 2) / this.params.lanes;
    return margin + laneW * (laneIndex + 0.5);
  }

  _getControlButtons(w = this.loop.width) {
    return computeControlButtons(w, this.controlBarY);
  }

  start() {
    if (this.destroyed) return;
    this.storage.resetSessionMissStreak?.("spinGate");
    this._spawnNextGate(true);
    this.loop.start();
  }

  _releasePointerCapture(pointerId) {
    if (pointerId === null || pointerId === undefined) return;
    try {
      if (this.canvas.hasPointerCapture?.(pointerId)) {
        this.canvas.releasePointerCapture?.(pointerId);
      }
    } catch (_) {}
  }

  _resetPointers() {
    if (this.activePointer) {
      this._releasePointerCapture(this.activePointer.id);
      this.activePointer = null;
    }
    for (const pid of this.buttonPointers.keys()) {
      this._releasePointerCapture(pid);
    }
    this.buttonPointers.clear();
    this.pressedBtn = null;
    this.pressTimer = 0;
  }

  destroy() {
    this.destroyed = true;
    this.timers.forEach((id) => clearTimeout(id));
    this.timers.length = 0;
    this._resetPointers();
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    this.canvas.removeEventListener("pointermove", this._onPointerMove);
    this.canvas.removeEventListener("pointerup", this._onPointerUp);
    this.canvas.removeEventListener("pointercancel", this._onPointerCancel);
    window.removeEventListener("pointerup", this._onPointerUp);
    window.removeEventListener("pointercancel", this._onPointerCancel);
    this.loop.destroy();
  }

  _schedule(fn, ms) {
    const id = setTimeout(() => {
      if (!this.destroyed) fn();
    }, ms);
    this.timers.push(id);
  }

  _recordSpawnedLane(lane) {
    if (lane === this.lastSpawnedLane) {
      this.sameLaneStreak += 1;
    } else {
      this.lastSpawnedLane = lane;
      this.sameLaneStreak = 1;
    }
  }

  _spawnNextGate(first = false) {
    if (this.destroyed) return;
    const profile = this.storage.getActiveProfile();
    this.params = getSpinGateParams(profile.games.spinGate.skill);

    let spec;
    if (first) {
      this.safetyAssistGates = 0;
      this.isOnboarding = true;
      this.isOnboardingLane = false;
      this.lastSpawnedLane = null;
      this.sameLaneStreak = 0;
      spec = createGateSpec(this.params, { isOnboarding: true });
      this._recordSpawnedLane(spec.lane);

      // 2ゲート目は必ず別レーンへ誘導するレーン移動オンボーディング
      this.nextGateSpec = createGateSpec(this.params, {
        isOnboardingLane: true,
        prevLane: spec.lane
      });
      this.nextGateIsOnboardingLane = true;
      this._recordSpawnedLane(this.nextGateSpec.lane);
    } else {
      if (this.safetyAssistGates > 0) this.safetyAssistGates -= 1;
      this.isOnboarding = false;
      this.isOnboardingLane = Boolean(this.nextGateIsOnboardingLane);
      this.nextGateIsOnboardingLane = false;

      spec = this.nextGateSpec || createGateSpec(this.params, {
        prevLane: this.lastSpawnedLane,
        sameLaneStreak: this.sameLaneStreak
      });
      if (!this.nextGateSpec) {
        this._recordSpawnedLane(spec.lane);
      }

      this.nextGateSpec = createGateSpec(this.params, {
        prevLane: this.lastSpawnedLane,
        sameLaneStreak: this.sameLaneStreak
      });
      this._recordSpawnedLane(this.nextGateSpec.lane);
    }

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
      y: Math.max(46, Math.min(78, this.pieceY - 68)),
      resolved: false,
      passed: false,
      passScale: 1,
      fadeAlpha: 1
    };
    this.gateBoost = false;
    this.wasGateConcealed = false;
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

  _isGateMatched() {
    return Boolean(
      this.gate &&
      !this.gate.resolved &&
      this.piece.lane === this.gate.lane &&
      isOrientationMatch(this.gate.shapeId, this.piece.rotation, this.gate.rotation)
    );
  }

  _isCurtainActive() {
    return this.params.curtainOpacity > 0 && !this.isOnboarding && !this.isOnboardingLane;
  }

  _getCurtainBounds(h = this.loop.height) {
    return computeCurtainBounds(h, this.params.curtainBottomRatio ?? 0.52);
  }

  _getEffectiveCurtainOpacity() {
    if (this.safetyAssistGates > 0) {
      return Math.min(this.params.curtainOpacity, 0.22);
    }
    return this.params.curtainOpacity;
  }

  _isGateConcealed() {
    if (!this.gate || !this._isCurtainActive() || this.safetyAssistGates > 0) return false;
    const bounds = this._getCurtainBounds();
    return isGateConcealedByCurtain({
      gateY: this.gate.y,
      curtainOpacity: this._getEffectiveCurtainOpacity(),
      curtainTop: bounds.top,
      curtainBottom: bounds.bottom,
      gateHalfHeight: 38
    });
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
      endR: 58,
      lineWidth: 3.5,
      life: 0.25
    });
  }

  _moveLane(delta) {
    if (this.done || this.destroyed) return;
    const next = Math.max(0, Math.min(this.params.lanes - 1, this.piece.lane + delta));
    if (next !== this.piece.lane) {
      this.piece.lane = next;
      this.piece.bumpX = 0;
      this.synth.playSlide();
    } else {
      // 端レーン到達時の無音視覚フィードバック（バウンド＋壁ガード発光）
      this.piece.bumpX = delta * 10;
      this.wallBump = { side: delta < 0 ? "left" : "right", timer: 0.24 };
    }
  }

  _moveLaneTo(targetLane) {
    if (this.done || this.destroyed) return;
    const clamped = Math.max(0, Math.min(this.params.lanes - 1, targetLane));
    if (clamped !== this.piece.lane) {
      this.piece.lane = clamped;
      this.piece.bumpX = 0;
      this.synth.playSlide();
    }
  }

  _triggerLockBoost() {
    if (this.done || this.destroyed || !this.gate || this.gate.resolved || this.gateBoost) return;
    if (!this._isGateMatched() || this._isGateConcealed()) return;
    this.gateBoost = true;
    this.fx.ring(this.piece.visualX, this.pieceY, {
      color: "#34d399",
      startR: 26,
      endR: 68,
      lineWidth: 4,
      life: 0.22
    });
    this.synth.playTap();
  }

  _pointerPos(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  }

  _handlePointerDown(e) {
    if (this.done || this.destroyed) return;
    e.preventDefault();
    this.synth.unlock();

    const pointerId = e.pointerId ?? 0;
    const { x, y } = this._pointerPos(e);

    const hitBtn = hitTestControlButton(x, y, this._getControlButtons(this.loop.width));
    if (hitBtn) {
      try {
        this.canvas.setPointerCapture?.(pointerId);
      } catch (_) {}
      this.buttonPointers.set(pointerId, hitBtn.id);
      this.pressedBtn = hitBtn.id;
      this.pressTimer = 0.14;

      if (hitBtn.id === "left") {
        this._moveLane(-1);
      } else if (hitBtn.id === "right") {
        this._moveLane(1);
      } else {
        this._rotatePiece();
      }
      return;
    }

    if (this.activePointer !== null) return;

    try {
      this.canvas.setPointerCapture?.(pointerId);
    } catch (_) {}

    this.activePointer = {
      id: pointerId,
      type: "field",
      startX: x,
      startY: y,
      lastSwipeX: x,
      swiped: false
    };
  }

  _handlePointerMove(e) {
    const pointerId = e.pointerId ?? 0;
    if (this.buttonPointers.has(pointerId)) return;
    if (!this.activePointer || this.activePointer.id !== pointerId) return;
    if (this.activePointer.type !== "field" || this.done || this.destroyed) return;

    const { x, y } = this._pointerPos(e);
    if (!this.activePointer.swiped) {
      const dx = x - this.activePointer.startX;
      const dy = y - this.activePointer.startY;
      if (Math.abs(dx) >= 26 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        this.activePointer.swiped = true;
        this.activePointer.lastSwipeX = x;
        this._moveLane(dx > 0 ? 1 : -1);
      } else if (dy <= -32 && Math.abs(dy) > Math.abs(dx) * 1.3) {
        if (this._isGateMatched() && !this._isGateConcealed()) {
          this.activePointer.swiped = true;
          this._triggerLockBoost();
        }
      }
      return;
    }

    // 連続横スワイプ（指を離さずそのまま隣レーンへ）
    const stepDx = x - this.activePointer.lastSwipeX;
    if (Math.abs(stepDx) >= 56) {
      this.activePointer.lastSwipeX = x;
      this._moveLane(stepDx > 0 ? 1 : -1);
    }
  }

  _handlePointerUp(e) {
    const pointerId = e?.pointerId ?? 0;
    this._releasePointerCapture(pointerId);
    if (this.buttonPointers.has(pointerId)) {
      this.buttonPointers.delete(pointerId);
      return;
    }
    if (!this.activePointer || this.activePointer.id !== pointerId) return;
    e?.preventDefault?.();

    const ptr = this.activePointer;
    this.activePointer = null;
    if (ptr.type === "button" || this.done || this.destroyed) return;

    const { x, y } = this._pointerPos(e);
    if (ptr.swiped) return;

    const dx = x - ptr.startX;
    const dy = y - ptr.startY;

    // フォールバック横スワイプ（pointermove が飛ばない環境対策）
    if (Math.abs(dx) >= 26 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      this._moveLane(dx > 0 ? 1 : -1);
      return;
    }

    // フォールバック上向きスワイプ（ロックオン突入）
    if (dy <= -32 && Math.abs(dy) > Math.abs(dx) * 1.3 && this._isGateMatched() && !this._isGateConcealed()) {
      this._triggerLockBoost();
      return;
    }

    // フィールドタップ（大きいドラッグ後の誤回転を防ぎつつ、y=44..laneBottom の任意高さで移動・回転）
    if (Math.hypot(dx, dy) < 26 && y >= 44 && y < this.laneBottom) {
      const margin = 22;
      const laneW = (this.loop.width - margin * 2) / this.params.lanes;
      const tappedLane = Math.max(0, Math.min(this.params.lanes - 1, Math.floor((x - margin) / laneW)));
      if (tappedLane !== this.piece.lane) {
        this._moveLaneTo(tappedLane);
      } else if (this._isGateMatched() && !this._isGateConcealed() && Math.abs(y - this.pieceY) < 64) {
        this._triggerLockBoost();
      } else {
        this._rotatePiece();
      }
    }
  }

  _handlePointerCancel(e) {
    const pointerId = e?.pointerId ?? 0;
    this._releasePointerCapture(pointerId);
    if (this.buttonPointers.has(pointerId)) {
      this.buttonPointers.delete(pointerId);
      return;
    }
    if (this.activePointer && this.activePointer.id === pointerId) {
      this.activePointer = null;
    }
  }

  _update(dt) {
    this.fx.update(dt);

    if (this.pressTimer > 0) {
      this.pressTimer = Math.max(0, this.pressTimer - dt);
      if (this.pressTimer === 0) this.pressedBtn = null;
    }

    if (this.wallBump) {
      this.wallBump.timer -= dt;
      if (this.wallBump.timer <= 0) this.wallBump = null;
    }

    // ワープ線スピード（コンボ・ロックオン突入で加速！）
    const boostMult = this.gateBoost ? 1.8 : 1;
    const speedBoost = (1 + Math.min(this.combo, 6) * 0.14) * boostMult;
    for (const line of this.warpLines) {
      line.y += line.speed * speedBoost * dt;
      if (line.y > 1.05) {
        line.y = -0.05;
        line.x = Math.random();
      }
    }

    // ピースのスプリング補間
    const targetX = this._laneCenterX(this.piece.lane);
    this.piece.visualX += (targetX - this.piece.visualX) * Math.min(1, dt * 18);
    this.piece.bumpX *= Math.max(0, 1 - dt * 16);
    if (Math.abs(this.piece.bumpX) < 0.2) this.piece.bumpX = 0;

    const targetAngle = this.piece.totalTurns * (Math.PI / 2);
    this.piece.visualAngle += (targetAngle - this.piece.visualAngle) * Math.min(1, dt * 18);
    this.piece.scale += (1 - this.piece.scale) * Math.min(1, dt * 14);

    if (this.ghostHint) {
      this.ghostHint.timer -= dt;
      if (this.ghostHint.timer <= 0) this.ghostHint = null;
    }

    if (!this.gate || this.done) return;

    // ゲート降下（オンボーディング時はゆっくり、ロックオン突入時は3.2倍速）
    const heightScale = this.loop.height / 640;
    const baseSpeed = this.isOnboarding ? this.params.fallSpeed * 0.65 : this.params.fallSpeed;
    const speed = baseSpeed * (this.gateBoost ? 3.2 : 1) * heightScale;
    this.gate.y += speed * dt;

    // カーテン下端を抜けてロックオン接続された瞬間の演出
    const concealedNow = this._isGateConcealed();
    if (this.wasGateConcealed && !concealedNow && !this.gate.resolved && this._isGateMatched()) {
      const gx = this._laneCenterX(this.gate.lane);
      this.fx.ring(gx, this.pieceY, {
        color: "#34d399",
        startR: 48,
        endR: 24,
        lineWidth: 4,
        life: 0.22
      });
    }
    this.wasGateConcealed = concealedNow;

    if (!this.gate.resolved && this.gate.y >= this.pieceY) {
      this.gate.resolved = true;
      const reactionMs = performance.now() - this.gateSpawnTime;
      const evalRes = evaluateGatePass(this.piece, this.gate);
      this.sessionAttempts += 1;

      const gx = this._laneCenterX(this.gate.lane);

      if (evalRes.passed) {
        this.gate.passed = true;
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
        const ddaRes = this.storage.recordAttempt("spinGate", {
          success: false,
          reactionMs,
          targetMs: this.params.targetReactionMs
        });
        if (ddaRes) {
          const prevLanes = this.params.lanes;
          this.params = getSpinGateParams(ddaRes.skill);
          if (this.gate && this.gate.lane >= this.params.lanes) {
            this.params.lanes = prevLanes;
          } else {
            this.piece.lane = Math.min(this.piece.lane, this.params.lanes - 1);
          }
          if (ddaRes.safetyTriggered) {
            // 次の1ゲートで記憶カーテン緩和＋一時操作ガイドを有効化
            this.safetyAssistGates = 2;
          }
        }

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
          timer: ddaRes && ddaRes.safetyTriggered ? 1.2 : 0.65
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
        }, 420);
      }
    }

    if (this.gate.resolved) {
      if (this.gate.passed) {
        this.gate.fadeAlpha = Math.max(0, this.gate.fadeAlpha - dt * 3.6);
        this.gate.passScale = Math.max(0.55, this.gate.passScale - dt * 1.25);
      } else {
        this.gate.fadeAlpha = Math.max(0, this.gate.fadeAlpha - dt * 5);
      }
    }
  }

  _finishSession() {
    this.loop.stop();
    this._resetPointers();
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
    const laneBottom = this.laneBottom;
    for (let i = 0; i < this.params.lanes; i++) {
      const x = margin + i * laneW;
      const isActive = i === this.piece.lane;
      const isTargetLane = this.isOnboardingLane && this.gate && !this.gate.resolved && i === this.gate.lane && !isActive;
      ctx.fillStyle = isActive
        ? "rgba(56, 189, 248, 0.09)"
        : isTargetLane
          ? `rgba(253, 224, 71, ${(0.06 + 0.05 * Math.sin(tSec * 6)).toFixed(3)})`
          : "rgba(255, 255, 255, 0.025)";
      ctx.fillRect(x + 4, 52, laneW - 8, laneBottom - 52);

      ctx.strokeStyle = isActive
        ? "rgba(56, 189, 248, 0.35)"
        : isTargetLane
          ? "rgba(253, 224, 71, 0.55)"
          : "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 4, 52, laneW - 8, laneBottom - 52);
    }

    // 端レーン壁ガード反応（無音環境用）
    if (this.wallBump) {
      const alpha = Math.min(1, this.wallBump.timer / 0.24);
      const wallX = this.wallBump.side === "left" ? margin + 4 : w - margin - 4;
      ctx.save();
      ctx.strokeStyle = `rgba(56, 189, 248, ${(alpha * 0.9).toFixed(2)})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(wallX, Math.max(60, this.pieceY - 56));
      ctx.lineTo(wallX, Math.min(laneBottom - 8, this.pieceY + 56));
      ctx.stroke();
      ctx.restore();
    }

    // 先読みプレビュー（DDA高レベル時）
    if (this.params.previewNext && this.nextGateSpec) {
      this._renderNextPreview(ctx, w);
    }

    // 迫ってくるゲート
    if (this.gate && this.gate.fadeAlpha > 0) {
      this._renderGate(ctx, w);
    }

    // 星雲の記憶カーテン（DDA中〜高レベルでゲートを完全遮蔽）
    if (this._isCurtainActive()) {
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

    // プレイヤーピース（遮蔽中はカンニング防止のためロックオン光線と台座緑発光を描画しない）
    const isMatched = this._isGateMatched();
    const showLockFeedback = isMatched && !this._isGateConcealed();

    if (showLockFeedback && this.gate.y < this.pieceY - 30) {
      const gx = this._laneCenterX(this.gate.lane, w);
      ctx.save();
      const beamGrad = ctx.createLinearGradient(0, this.gate.y + 38, 0, this.pieceY - 36);
      beamGrad.addColorStop(0, this.gateBoost ? "rgba(52, 211, 153, 0.72)" : "rgba(52, 211, 153, 0.45)");
      beamGrad.addColorStop(1, "rgba(52, 211, 153, 0.12)");
      ctx.fillStyle = beamGrad;
      ctx.fillRect(gx - 28, this.gate.y + 38, 56, Math.max(0, this.pieceY - this.gate.y - 74));
      ctx.restore();
    }

    const pieceDrawX = this.piece.visualX + this.piece.bumpX;
    ctx.save();
    ctx.translate(pieceDrawX, this.pieceY);
    ctx.scale(this.piece.scale, this.piece.scale);

    // 発光台座（半径44：scale 1.18でも laneBottom と16px以上の余白を確保）
    ctx.fillStyle = showLockFeedback ? "rgba(52, 211, 153, 0.24)" : "rgba(255, 255, 255, 0.08)";
    ctx.beginPath();
    ctx.arc(0, 0, SPINGATE_BASE_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    // ピース本体（滑らかな視覚角度で描画）
    this._drawPolyominoSmooth(ctx, 0, 0, this.piece.shapeId, this.piece.visualAngle, 24, this.piece.color);
    ctx.restore();

    // 初回オンボーディング誘導／3連続ミス救済時の一時操作ガイド
    let pulseBtnId = null;
    if (this.isOnboarding && this.gate && !this.gate.resolved && !isMatched) {
      this._renderOnboardingRotateGuide(ctx, pieceDrawX, this.pieceY, tSec);
      pulseBtnId = "rotate";
    } else if (this.isOnboardingLane && this.gate && !this.gate.resolved && this.piece.lane !== this.gate.lane) {
      const dir = this.gate.lane > this.piece.lane ? 1 : -1;
      this._renderOnboardingLaneGuide(ctx, pieceDrawX, this.pieceY, dir, tSec);
      pulseBtnId = dir < 0 ? "left" : "right";
    } else if (this.safetyAssistGates > 0 && this.gate && !this.gate.resolved) {
      if (this.piece.lane !== this.gate.lane) {
        const dir = this.gate.lane > this.piece.lane ? 1 : -1;
        this._renderOnboardingLaneGuide(ctx, pieceDrawX, this.pieceY, dir, tSec);
        pulseBtnId = dir < 0 ? "left" : "right";
      } else if (!isMatched) {
        this._renderOnboardingRotateGuide(ctx, pieceDrawX, this.pieceY, tSec);
        pulseBtnId = "rotate";
      }
    }

    // 下部の大きなノンバーバル操作ボタン（◀ / ↻ / ▶）
    this._renderControlBar(ctx, w, tSec, pulseBtnId);

    this.fx.render(ctx, w, h);
    ctx.restore();
  }

  _renderGate(ctx, w) {
    const margin = 22;
    const laneW = (w - margin * 2) / this.params.lanes;
    const gx = this._laneCenterX(this.gate.lane, w);
    const gy = this.gate.y;
    const passScale = this.gate.passed ? this.gate.passScale : 1;

    ctx.save();
    ctx.globalAlpha = this.gate.fadeAlpha;
    if (passScale !== 1) {
      ctx.translate(gx, gy);
      ctx.scale(passScale, passScale);
      ctx.translate(-gx, -gy);
    }

    // ゲートバー全体（外枠高さ 92px）
    ctx.fillStyle = "rgba(30, 41, 82, 0.94)";
    ctx.strokeStyle = this.gate.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(margin + 6, gy - 46, w - margin * 2 - 12, 92, 18);
    ctx.fill();
    ctx.stroke();

    // 対象レーンの光る「穴（高さ 80px で縦3マス形状もゆったり収まる）」
    ctx.fillStyle = "#090d24";
    ctx.beginPath();
    ctx.roundRect(gx - laneW * 0.43, gy - 40, laneW * 0.86, 80, 14);
    ctx.fill();

    this._drawPolyomino(ctx, gx, gy, this.gate.shapeId, this.gate.rotation, 23, this.gate.color, true);
    ctx.restore();
  }

  _renderMemoryCurtain(ctx, w, h, tSec) {
    const { top: topY, height: curtainH } = this._getCurtainBounds(h);
    const op = this._getEffectiveCurtainOpacity();
    const midOp = Math.min(0.98, op + 0.08);

    const grad = ctx.createLinearGradient(0, topY, 0, topY + curtainH);
    grad.addColorStop(0, "rgba(88, 28, 135, 0)");
    grad.addColorStop(0.15, `rgba(91, 33, 182, ${op})`);
    grad.addColorStop(0.5, `rgba(59, 20, 110, ${midOp})`);
    grad.addColorStop(0.85, `rgba(88, 28, 135, ${op})`);
    grad.addColorStop(1, "rgba(88, 28, 135, 0)");

    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(16, topY, w - 32, curtainH);

    // 高濃度星雲クラウドと粒子（中央70%でゲートを確実に覆う）
    ctx.fillStyle = `rgba(76, 29, 149, ${(midOp * 0.72).toFixed(2)})`;
    for (let i = 0; i < 5; i++) {
      const cx = 44 + ((w - 88) * i) / 4 + Math.cos(tSec * 1.4 + i) * 8;
      const cy = topY + curtainH * 0.5 + Math.sin(tSec * 1.8 + i) * 8;
      ctx.beginPath();
      ctx.arc(cx, cy, 34, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = `rgba(233, 213, 255, ${(op * 0.55).toFixed(2)})`;
    for (let i = 0; i < 6; i++) {
      const cx = 40 + ((w - 80) * i) / 5 + Math.sin(tSec * 2 + i) * 10;
      const cy = topY + curtainH * 0.5 + Math.cos(tSec * 2.5 + i) * 12;
      ctx.beginPath();
      ctx.arc(cx, cy, 16, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _renderNextPreview(ctx, w) {
    const px = w - 46;
    const py = 36;
    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
    ctx.strokeStyle = "rgba(148, 163, 184, 0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(px - 30, py - 26, 60, 58, 12);
    ctx.fill();
    ctx.stroke();

    this._drawPolyomino(
      ctx,
      px,
      py - 5,
      this.nextGateSpec.shapeId,
      this.nextGateSpec.targetRotation,
      9,
      this.nextGateSpec.color,
      false
    );

    // 次レーン位置を示すドットインジケータ
    const lanes = this.params.lanes;
    const dotSpacing = lanes === 3 ? 13 : 16;
    const startX = px - ((lanes - 1) * dotSpacing) / 2;
    const dotY = py + 21;
    for (let i = 0; i < lanes; i++) {
      const active = i === this.nextGateSpec.lane;
      ctx.fillStyle = active ? this.nextGateSpec.color : "rgba(148, 163, 184, 0.35)";
      ctx.beginPath();
      ctx.arc(startX + i * dotSpacing, dotY, active ? 4.2 : 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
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
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    // 上〜右側のみの円弧にしてレーン下端・ボタン領域と完全に分離
    ctx.arc(x, y, 50, -Math.PI * 0.88, Math.PI * 0.12);
    ctx.stroke();

    ctx.font = "32px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("👆", x + 44, y - 34 + Math.sin(tSec * 6) * 5);
    ctx.restore();
  }

  _renderOnboardingLaneGuide(ctx, x, y, dir, tSec) {
    const slide = Math.sin(tSec * 6) * 8;
    ctx.save();
    ctx.fillStyle = "rgba(253, 224, 71, 0.95)";
    ctx.font = "900 28px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(dir > 0 ? "➡" : "⬅", x + dir * 56 + slide * 0.6, y - 16);
    ctx.restore();
  }

  _renderControlBar(ctx, w, tSec, pulseBtnId = null) {
    const btns = this._getControlButtons(w);
    const pulse = 0.5 + 0.5 * Math.sin(tSec * 7);

    for (const b of btns) {
      const isPressed = this.pressedBtn === b.id;
      const isPulsing = pulseBtnId === b.id;
      const pressOffsetY = isPressed ? 2.5 : 0;

      ctx.save();
      if (isPulsing) {
        ctx.shadowColor = b.border;
        ctx.shadowBlur = 10 + pulse * 10;
      }

      ctx.fillStyle = isPressed
        ? (b.id === "rotate" ? "rgba(253, 224, 71, 0.48)" : "rgba(56, 189, 248, 0.44)")
        : b.bg;
      ctx.strokeStyle = isPressed || isPulsing ? "#ffffff" : b.border;
      ctx.lineWidth = isPressed ? 3.5 : (isPulsing ? 3 + pulse : 2.5);
      ctx.beginPath();
      ctx.roundRect(b.left, b.top + pressOffsetY, b.bw, b.bh, 18);
      ctx.fill();
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 28px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(b.label, b.x, b.y + 1 + pressOffsetY);
      ctx.restore();
    }
  }
}
