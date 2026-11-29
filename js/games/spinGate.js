/**
 * Game 2: SpinGate（空間回転 × 並行記憶アクション）Canvas エンジン
 * pointerdown 即時反応・スワイプ/タップ統一・星雲記憶カーテン・先読みプレビュー・2段階オンボーディング完備。
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX } from "../core/particles.js";
import { getSpinGateParams } from "../core/dda.js";
import {
  SPINGATE_BASE_RADIUS,
  SPINGATE_BTN_HEIGHT,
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
const SNAP_DISTANCE_PX = 74;
const WARP_HUE_PALETTE = Array.from({ length: 36 }, (_, i) => `hsl(${i * 10}, 95%, 68%)`);

function setDash(ctx, pattern) {
  if (typeof ctx.setLineDash === "function") {
    ctx.setLineDash(pattern);
  }
}

export class SpinGateGame {
  constructor(canvas, { storage, synth, onProgress, onComplete }) {
    this.canvas = canvas;
    this.storage = storage;
    this.synth = synth;
    this.onProgress = onProgress;
    this.onComplete = onComplete;

    this.fx = new JuiceFX();
    this.warpLines = this._createWarpLines(54);
    this._bgCanvas = null;
    this._bgCtx = null;
    this._bgCacheKey = "";
    this._curtainGradCache = null;
    this._feverGradCache = null;

    this.gatesCleared = 0;
    this.sessionHits = 0;
    this.sessionAttempts = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.starsEarned = 0;
    this.feverActive = false;
    this.feverIntensity = 0;
    this.comboMultiplier = 1;
    this.score = 0;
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
      scale: 1,
      snapOffsetY: 0,
      scaleX: 1,
      scaleY: 1
    };

    this.gate = null;
    this.nextGateSpec = null;
    this.nextGateIsOnboardingLane = false;
    this.lastSpawnedLane = null;
    this.sameLaneStreak = 0;
    this.gateSpawnTime = 0;
    this.gateBoost = false;
    this.gateSnapped = false;
    this.snapProgress = 0;
    this.wasGateConcealed = false;
    this.ghostHint = null; // ミス時の優しい正解角度ゴースト
    this.safetyAssistGates = 0; // 3連続ミス救済時の一時カーテン緩和＆操作ガイド
    this.isOnboarding = true;
    this.isOnboardingLane = false;
    this.isFirstSession = false;
    this.hasSeenCurtainIntro = false;
    this.isFirstCurtainGate = false;
    this.curtainWarningTriggered = false;
    this.curtainFlashTimer = 0;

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
    this._onLostPointerCapture = this._handleLostPointerCapture.bind(this);
    this._onWindowBlur = this._resetPointers.bind(this);
    this._onVisibilityChange = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        this._resetPointers();
      }
    };
    this.canvas.addEventListener("pointerdown", this._onPointerDown);
    this.canvas.addEventListener("pointermove", this._onPointerMove);
    this.canvas.addEventListener("pointerup", this._onPointerUp);
    this.canvas.addEventListener("pointercancel", this._onPointerCancel);
    this.canvas.addEventListener("lostpointercapture", this._onLostPointerCapture);
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("pointerup", this._onPointerUp);
      window.addEventListener("pointercancel", this._onPointerCancel);
      window.addEventListener("blur", this._onWindowBlur);
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", this._onVisibilityChange);
    }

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

  _getLaneTop(h = this.loop?.height || 600) {
    return h < 420 ? 52 : 74;
  }

  _getPieceBaseRadius(w = this.loop?.width || 375) {
    const margin = 22;
    const lanes = Math.max(1, this.params?.lanes || 3);
    const laneW = (w - margin * 2) / lanes;
    return Math.min(SPINGATE_BASE_RADIUS, laneW * 0.42);
  }

  _getControlButtons(w = this.loop.width) {
    return computeControlButtons(w, this.controlBarY);
  }

  start() {
    if (this.destroyed) return;
    if (this.loop && this.loop.width > 0 && this.loop.height > 0) {
      this._computeLayout(this.loop.width, this.loop.height);
    }
    this.storage.resetSessionMissStreak?.("spinGate");
    this._spawnNextGate(true);
    this.loop.start();
  }

  _handleLostPointerCapture(e) {
    const pointerId = e?.pointerId;
    if (pointerId === undefined || pointerId === null) {
      this._resetPointers();
      return;
    }
    if (this.buttonPointers.has(pointerId)) {
      this.buttonPointers.delete(pointerId);
      this._syncPressedButtonState();
    }
    if (this.activePointer && this.activePointer.id === pointerId) {
      this.activePointer = null;
    }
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
    this.canvas.removeEventListener("lostpointercapture", this._onLostPointerCapture);
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("pointerup", this._onPointerUp);
      window.removeEventListener("pointercancel", this._onPointerCancel);
      window.removeEventListener("blur", this._onWindowBlur);
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", this._onVisibilityChange);
    }
    this._bgCanvas = null;
    this._bgCtx = null;
    this._curtainGradCache = null;
    this._feverGradCache = null;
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

    const plays = profile?.games?.spinGate?.plays ?? 0;

    let spec;
    if (first) {
      this.safetyAssistGates = 0;
      this.isOnboarding = true;
      this.isOnboardingLane = false;
      this.isFirstSession = plays === 0;
      this.hasSeenCurtainIntro = false;
      this.isFirstCurtainGate = false;
      this.curtainWarningTriggered = false;
      this.curtainFlashTimer = 0;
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
      if (this.isFirstSession && !this.hasSeenCurtainIntro && this._isCurtainActive()) {
        this.isFirstCurtainGate = true;
        this.hasSeenCurtainIntro = true;
      } else {
        this.isFirstCurtainGate = false;
      }
      this.curtainWarningTriggered = false;
      this.curtainFlashTimer = 0;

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

    const laneTop = this._getLaneTop(this.loop?.height || 600);
    const gateHalfH = 46;
    this.gate = {
      shapeId: spec.shapeId,
      color: spec.color,
      lane: spec.lane,
      rotation: spec.targetRotation,
      y: Math.min(laneTop + gateHalfH, Math.max(46, this.pieceY - 68)),
      resolved: false,
      passed: false,
      passScale: 1,
      fadeAlpha: 1
    };
    this.gateBoost = false;
    this.gateSnapped = false;
    this.snapProgress = 0;
    this.piece.snapOffsetY = 0;
    this.piece.scaleX = 1;
    this.piece.scaleY = 1;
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
    if (!Number.isFinite(e?.clientX) || !Number.isFinite(e?.clientY)) return null;
    const rect = this.canvas?.getBoundingClientRect?.();
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null;
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  }

  _handlePointerDown(e) {
    if (this.done || this.destroyed) return;
    if (this.loop && (this.loop.width <= 0 || this.loop.height <= 0)) return;
    const pos = this._pointerPos(e);
    if (!pos) return;
    e.preventDefault();
    this.synth.unlock();

    const pointerId = e.pointerId ?? 0;
    const { x, y } = pos;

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

    // 画面最下端ベゼル付近の誤接触（手のひら・親指根元）は無視し activePointer を奪わせない
    if (this._layoutInitialized && y > this.controlBarY + SPINGATE_BTN_HEIGHT / 2 + 8) {
      return;
    }

    try {
      this.canvas.setPointerCapture?.(pointerId);
    } catch (_) {}

    this.activePointer = {
      id: pointerId,
      type: "field",
      startX: x,
      startY: y,
      startTime: performance.now(),
      maxMoveDist: 0,
      lastSwipeX: x,
      swiped: false,
      swipeAxis: null
    };
  }

  _advanceSwipeSteps(ptr, x) {
    const stepThreshold = 48;
    while (Math.abs(x - ptr.lastSwipeX) >= stepThreshold) {
      const dir = x - ptr.lastSwipeX > 0 ? 1 : -1;
      ptr.lastSwipeX += dir * stepThreshold;
      this._moveLane(dir);
    }
  }

  _syncPressedButtonState() {
    if (this.buttonPointers.size > 0) {
      this.pressedBtn = Array.from(this.buttonPointers.values()).pop();
    } else if (this.pressTimer === 0) {
      this.pressedBtn = null;
    }
  }

  _handlePointerMove(e) {
    const pointerId = e?.pointerId ?? 0;
    if (this.buttonPointers.has(pointerId)) return;
    if (!this.activePointer || this.activePointer.id !== pointerId) return;
    if (this.activePointer.type !== "field" || this.done || this.destroyed) return;

    const pos = this._pointerPos(e);
    if (!pos) return;
    const { x, y } = pos;
    const dx = x - this.activePointer.startX;
    const dy = y - this.activePointer.startY;
    this.activePointer.maxMoveDist = Math.max(this.activePointer.maxMoveDist, Math.hypot(dx, dy));

    if (!this.activePointer.swiped) {
      if (Math.abs(dx) >= 18 && Math.abs(dx) > Math.abs(dy) * 1.1) {
        const dir = dx > 0 ? 1 : -1;
        this.activePointer.swiped = true;
        this.activePointer.swipeAxis = "x";
        this.activePointer.lastSwipeX = this.activePointer.startX + dir * 18;
        this._moveLane(dir);
      } else if (dy <= -28 && Math.abs(dy) > Math.abs(dx) * 1.25) {
        if (this._isGateMatched() && !this._isGateConcealed()) {
          this.activePointer.swiped = true;
          this.activePointer.swipeAxis = "y";
          this.activePointer.lastSwipeX = x;
          this._triggerLockBoost();
        }
        return;
      } else {
        return;
      }
    }

    // 連続横スワイプ（指を離さずそのまま多レーン追従）
    if (this.activePointer.swipeAxis === "x") {
      this._advanceSwipeSteps(this.activePointer, x);
    }
  }

  _handlePointerUp(e) {
    const pointerId = e?.pointerId ?? 0;
    this._releasePointerCapture(pointerId);
    if (this.buttonPointers.has(pointerId)) {
      this.buttonPointers.delete(pointerId);
      this._syncPressedButtonState();
      return;
    }
    if (!this.activePointer || this.activePointer.id !== pointerId) return;
    e?.preventDefault?.();

    const ptr = this.activePointer;
    this.activePointer = null;
    if (ptr.type === "button" || this.done || this.destroyed) return;

    const pos = this._pointerPos(e);
    if (!pos || ptr.swiped) return;
    const { x, y } = pos;

    const dx = x - ptr.startX;
    const dy = y - ptr.startY;
    const maxMoveDist = Math.max(ptr.maxMoveDist ?? 0, Math.hypot(dx, dy));
    const elapsed = performance.now() - (ptr.startTime ?? performance.now());

    // フォールバック横スワイプ（pointermove が飛ばない環境対策）
    if (Math.abs(dx) >= 18 && Math.abs(dx) > Math.abs(dy) * 1.1) {
      const dir = dx > 0 ? 1 : -1;
      this._moveLane(dir);
      ptr.lastSwipeX = ptr.startX + dir * 18;
      this._advanceSwipeSteps(ptr, x);
      return;
    }

    // フォールバック上向きスワイプ（ロックオン突入）
    if (dy <= -28 && Math.abs(dy) > Math.abs(dx) * 1.25 && this._isGateMatched() && !this._isGateConcealed()) {
      this._triggerLockBoost();
      return;
    }

    // フィールドタップ（ドラッグ戻り・長押し・ボタン境界・下端ベゼル誤爆を完全ガード）
    if (maxMoveDist < 12 && elapsed <= 260 && y >= 44 && y < this.laneBottom - 16) {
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
      this._syncPressedButtonState();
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
    }
    this._syncPressedButtonState();

    if (this.wallBump) {
      this.wallBump.timer -= dt;
      if (this.wallBump.timer <= 0) this.wallBump = null;
    }
    if (this.curtainFlashTimer > 0) {
      this.curtainFlashTimer = Math.max(0, this.curtainFlashTimer - dt);
    }

    // フィーバー遷移補間
    const targetFever = this.feverActive ? 1 : 0;
    const feverRate = this.feverActive ? 6 : 4;
    this.feverIntensity += (targetFever - this.feverIntensity) * Math.min(1, dt * feverRate);
    if (!this.feverActive && this.feverIntensity < 0.005) {
      this.feverIntensity = 0;
    }

    // ワープ線スピード（コンボ・ロックオン突入・フィーバーで加速！ゲート落下速度とは分離）
    const boostMult = this.gateBoost ? 1.8 : 1;
    const feverMult = 1 + this.feverIntensity * 1.6;
    const speedBoost = (1 + Math.min(this.combo, 6) * 0.14) * boostMult * feverMult;
    for (const line of this.warpLines) {
      line.y += line.speed * speedBoost * dt;
      if (line.y > 1.05) {
        line.y = -0.05;
        line.x = Math.random();
      }
    }

    const concealedBefore = this.gate ? this._isGateConcealed() : false;
    const isMatchedNow = this.gate ? this._isGateMatched() : false;
    const distY = this.gate ? this.pieceY - this.gate.y : Infinity;
    const snapActive = Boolean(
      this.gate &&
      !this.done &&
      !this.gate.resolved &&
      isMatchedNow &&
      !concealedBefore &&
      ((distY > 0 && distY <= SNAP_DISTANCE_PX) || (this.gateBoost && distY > 0))
    );

    // ピースのスプリング補間（スナップ中は高速吸着）
    const snapInterpRate = snapActive ? 32 : 18;
    const targetX = this._laneCenterX(this.piece.lane);
    const prevVisualX = this.piece.visualX;
    this.piece.visualX += (targetX - this.piece.visualX) * Math.min(1, dt * snapInterpRate);
    if (Math.abs(targetX - prevVisualX) > 2) {
      this.fx.emitTrail(
        "spinPiece",
        this.piece.visualX + this.piece.bumpX,
        this.pieceY + this.piece.snapOffsetY,
        {
          color: this.feverActive ? "#fde047" : this.piece.color,
          width: 10,
          life: 0.2,
          spark: true
        }
      );
    }
    this.piece.bumpX *= Math.max(0, 1 - dt * 16);
    if (Math.abs(this.piece.bumpX) < 0.2) this.piece.bumpX = 0;

    const targetAngle = this.piece.totalTurns * (Math.PI / 2);
    this.piece.visualAngle += (targetAngle - this.piece.visualAngle) * Math.min(1, dt * snapInterpRate);
    this.piece.scale += (1 - this.piece.scale) * Math.min(1, dt * 14);
    this.piece.scaleX += (1 - this.piece.scaleX) * Math.min(1, dt * 14);
    this.piece.scaleY += (1 - this.piece.scaleY) * Math.min(1, dt * 14);

    if (this.ghostHint) {
      this.ghostHint.timer -= dt;
      if (this.ghostHint.timer <= 0) this.ghostHint = null;
    }

    if (!this.gate || this.done) {
      this.piece.snapOffsetY += (0 - this.piece.snapOffsetY) * Math.min(1, dt * 16);
      return;
    }

    if (snapActive) {
      if (!this.gateSnapped) {
        this.gateSnapped = true;
        const gx = this._laneCenterX(this.gate.lane);
        this.fx.ring(gx, this.pieceY, {
          color: "#34d399",
          startR: 64,
          endR: 24,
          lineWidth: 4,
          life: 0.18
        });
        this.piece.scaleX = 0.90;
        this.piece.scaleY = 1.15;
        this.synth.playTap();
      }
      this.snapProgress = Math.max(0, Math.min(1, 1 - distY / SNAP_DISTANCE_PX));
      this.piece.snapOffsetY = -12 * this.snapProgress;
    } else {
      if (!this.gate.resolved) {
        this.gateSnapped = false;
      }
      this.snapProgress = 0;
      this.piece.snapOffsetY += (0 - this.piece.snapOffsetY) * Math.min(1, dt * 16);
      if (Math.abs(this.piece.snapOffsetY) < 0.15) this.piece.snapOffsetY = 0;
    }

    // ゲート降下（Gate1/Gate2/初回カーテン時は段階スロー、ロックオン・スナップ時は吸い込み加速）
    const heightScale = this.loop.height / 640;
    let speedFactor = 1;
    if (this.isOnboarding) {
      speedFactor = 0.65;
    } else if (this.isOnboardingLane) {
      speedFactor = 0.78;
    } else if (this.isFirstCurtainGate) {
      speedFactor = 0.80;
    }
    const baseSpeed = this.params.fallSpeed * speedFactor;
    const speedMult = this.gateBoost ? 3.2 : (snapActive ? 1.85 : 1);
    const speed = baseSpeed * speedMult * heightScale;
    this.gate.y += speed * dt;

    if (snapActive && this.gate.y < this.pieceY) {
      const distAfter = this.pieceY - this.gate.y;
      this.snapProgress = Math.max(0, Math.min(1, 1 - distAfter / SNAP_DISTANCE_PX));
      this.piece.snapOffsetY = -12 * this.snapProgress;
    }

    // 初回星雲カーテン突入直前フラッシュ予告
    if (
      this.isFirstCurtainGate &&
      !this.gate.resolved &&
      !this.curtainWarningTriggered &&
      this._isCurtainActive()
    ) {
      const cBounds = this._getCurtainBounds();
      if (this.gate.y + 38 >= cBounds.top - 42 && this.gate.y - 38 < cBounds.top) {
        this.curtainWarningTriggered = true;
        this.curtainFlashTimer = 0.55;
        const gx = this._laneCenterX(this.gate.lane);
        this.fx.ring(gx, this.gate.y, {
          color: "#e9d5ff",
          startR: 26,
          endR: 72,
          lineWidth: 4,
          life: 0.42
        });
        this.fx.ring(gx, cBounds.top, {
          color: "#fde047",
          startR: 16,
          endR: 56,
          lineWidth: 3.5,
          life: 0.38
        });
      }
    }

    // カーテン下端を抜けてロックオン接続された瞬間の演出
    const concealedNow = this._isGateConcealed();
    if (this.wasGateConcealed && !concealedNow && !this.gate.resolved && isMatchedNow) {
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
      this.gateSnapped = false;
      this.snapProgress = 0;
      const reactionMs = performance.now() - this.gateSpawnTime;
      const evalRes = evaluateGatePass(this.piece, this.gate);
      this.sessionAttempts += 1;

      const gx = this._laneCenterX(this.gate.lane);

      if (evalRes.passed) {
        this.gate.passed = true;
        this.sessionHits += 1;
        this.combo += 1;
        this.bestCombo = Math.max(this.bestCombo, this.combo);
        this.fx.setCombo(this.combo);

        const enteredFever = this.combo === 3;
        this.feverActive = this.combo >= 3;
        this.comboMultiplier = this.combo >= 5 ? 3 : (this.combo >= 3 ? 2 : 1);
        if (this.feverActive) {
          this.feverIntensity = Math.max(this.feverIntensity, 0.35);
        }
        this.starsEarned += this.comboMultiplier;
        this.score += 100 * this.comboMultiplier;

        this.piece.snapOffsetY = 6;
        this.piece.scaleX = 1.22;
        this.piece.scaleY = 0.84;

        this.storage.recordAttempt("spinGate", {
          success: true,
          reactionMs,
          targetMs: this.params.targetReactionMs
        });

        this.loop.triggerHitStop(this.feverActive ? 0.055 : 0.045);
        this.fx.burst(gx, this.pieceY, {
          count: enteredFever ? 28 : 20,
          colors: this.feverActive
            ? ["#fb7185", "#fb923c", "#fde047", "#34d399", "#38bdf8", "#c084fc"]
            : [this.gate.color, "#fde047", "#ffffff", "#34d399"],
          speed: enteredFever ? 290 : 240,
          size: enteredFever ? 6.5 : 5.5
        });
        this.fx.ring(gx, this.pieceY, {
          color: this.feverActive ? "#fde047" : "#34d399",
          startR: 20,
          endR: 120,
          lineWidth: 6
        });
        this.fx.floatSymbol(
          gx,
          this.pieceY - 36,
          this.comboMultiplier >= 2 ? `★×${this.comboMultiplier}` : "★",
          "#fde047",
          1.25
        );
        this.fx.flash(this.gate.color, 0.14);
        this.synth.playGateClear(this.combo);

        if (enteredFever) {
          this.fx.confetti(gx, this.pieceY - 10, {
            count: 28,
            spreadX: 220
          });
          this.fx.pulseVignette("#fde047", 0.32);
          this.fx.flash("#fde047", 0.22);
          this.fx.ring(gx, this.pieceY, {
            color: "#f472b6",
            startR: 28,
            endR: 150,
            lineWidth: 6
          });
          this.fx.floatSymbol(this.loop.width / 2, this.pieceY - 82, "★ フィーバー ×2 ★", "#fde047", 1.35);
          this.synth.playRoundClear?.();
        }
      } else {
        this.combo = 0;
        this.fx.setCombo(0);
        this.feverActive = false;
        this.comboMultiplier = 1;
        this.piece.snapOffsetY = 0;
        this.piece.scaleX = 1;
        this.piece.scaleY = 1;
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

  _renderBackground(ctx, w, h) {
    const dpr = this.loop?.dpr || 1;
    const key = `${w}:${h}:${dpr}`;
    if (this._bgCacheKey !== key || !this._bgCanvas) {
      if (typeof document !== "undefined" && typeof document.createElement === "function") {
        const c = document.createElement("canvas");
        const octx = c?.getContext?.("2d");
        if (octx) {
          c.width = Math.max(1, Math.round(w * dpr));
          c.height = Math.max(1, Math.round(h * dpr));
          octx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const grad = octx.createLinearGradient(0, 0, 0, h);
          grad.addColorStop(0, "#0b0f2a");
          grad.addColorStop(1, "#1b1444");
          octx.fillStyle = grad;
          octx.fillRect(0, 0, w, h);
          this._bgCanvas = c;
          this._bgCtx = octx;
          this._bgCacheKey = key;
        }
      }
    }
    if (this._bgCanvas) {
      ctx.drawImage(this._bgCanvas, 0, 0, w, h);
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, "#0b0f2a");
      grad.addColorStop(1, "#1b1444");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  _render(ctx, w, h, now) {
    const tSec = now / 1000;

    // 背景（オフスクリーンキャッシュ）
    this._renderBackground(ctx, w, h);

    ctx.save();
    this.fx.applyShake(ctx);

    // ワープスター線（フィーバー時は36色定数パレットで毎フレームhsl文字列生成を回避）
    const activeWarpCount = Math.min(this.warpLines.length, 32 + Math.round(22 * this.feverIntensity));
    if (this.feverIntensity > 0.05) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.globalAlpha = 0.25 + this.feverIntensity * 0.55;
      const baseHueStep = Math.round((tSec * 22) % 36);
      for (let i = 0; i < activeWarpCount; i++) {
        const line = this.warpLines[i];
        const lx = line.x * w;
        const ly = line.y * h;
        const lenMult = 1 + this.feverIntensity * (0.9 + (i % 5) * 0.125);
        const palIdx = (baseHueStep + Math.round(i * 2.8)) % 36;
        ctx.strokeStyle = WARP_HUE_PALETTE[palIdx];
        ctx.lineWidth = 2 + this.feverIntensity * (0.5 + (i % 4) * 0.5);
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx, ly + line.len * lenMult);
        ctx.stroke();
      }
      ctx.restore();
    } else {
      ctx.strokeStyle = "rgba(186, 230, 253, 0.22)";
      ctx.lineWidth = 2;
      for (let i = 0; i < activeWarpCount; i++) {
        const line = this.warpLines[i];
        const lx = line.x * w;
        const ly = line.y * h;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx, ly + line.len);
        ctx.stroke();
      }
    }

    // レーンガイド（アクティブ=太二重実線＋▲アンカー、目標=内側点線枠＋誘導矢印、非アクティブ=細破線）
    const margin = 22;
    const laneW = (w - margin * 2) / this.params.lanes;
    const laneTop = this._getLaneTop(h);
    const laneBottom = this.laneBottom;
    for (let i = 0; i < this.params.lanes; i++) {
      const x = margin + i * laneW;
      const lx = x + 4;
      const ly = laneTop;
      const lw = laneW - 8;
      const lh = laneBottom - laneTop;
      const cx = x + laneW / 2;
      const isActive = i === this.piece.lane;
      const isTargetLane = this.isOnboardingLane && this.gate && !this.gate.resolved && i === this.gate.lane && !isActive;

      ctx.fillStyle = isActive
        ? "rgba(56, 189, 248, 0.12)"
        : isTargetLane
          ? `rgba(253, 224, 71, ${(0.07 + 0.05 * Math.sin(tSec * 6)).toFixed(3)})`
          : "rgba(255, 255, 255, 0.025)";
      ctx.fillRect(lx, ly, lw, lh);

      if (isActive) {
        setDash(ctx, []);
        ctx.strokeStyle = "rgba(56, 189, 248, 0.72)";
        ctx.lineWidth = 3;
        ctx.strokeRect(lx, ly, lw, lh);

        ctx.strokeStyle = "rgba(224, 242, 254, 0.52)";
        ctx.lineWidth = 1.4;
        ctx.strokeRect(lx + 4, ly + 4, Math.max(4, lw - 8), Math.max(4, lh - 8));

        // レーン下部ドックアンカー「▲」
        ctx.fillStyle = "#e0f2fe";
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx, laneBottom - 13);
        ctx.lineTo(cx + 8, laneBottom - 3);
        ctx.lineTo(cx - 8, laneBottom - 3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (isTargetLane) {
        setDash(ctx, [4, 5]);
        ctx.strokeStyle = "rgba(253, 224, 71, 0.85)";
        ctx.lineWidth = 2.4;
        ctx.strokeRect(lx + 4, ly + 4, Math.max(4, lw - 8), Math.max(4, lh - 8));
        setDash(ctx, []);

        // 上下誘導矢印（▼ / ▲）
        const bob = Math.sin(tSec * 7) * 3;
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.moveTo(cx, ly + 22 + bob);
        ctx.lineTo(cx + 7, ly + 11 + bob);
        ctx.lineTo(cx - 7, ly + 11 + bob);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(cx, laneBottom - 22 - bob);
        ctx.lineTo(cx + 7, laneBottom - 11 - bob);
        ctx.lineTo(cx - 7, laneBottom - 11 - bob);
        ctx.closePath();
        ctx.fill();
      } else {
        setDash(ctx, [5, 7]);
        ctx.strokeStyle = "rgba(148, 163, 184, 0.24)";
        ctx.lineWidth = 1.4;
        ctx.strokeRect(lx, ly, lw, lh);
        setDash(ctx, []);
      }
    }

    // 端レーン壁ガード反応（無音環境用）
    if (this.wallBump) {
      const alpha = Math.min(1, this.wallBump.timer / 0.24);
      const wallX = this.wallBump.side === "left" ? margin + 4 : w - margin - 4;
      ctx.save();
      ctx.strokeStyle = `rgba(56, 189, 248, ${(alpha * 0.9).toFixed(2)})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(wallX, Math.max(laneTop + 4, this.pieceY - 56));
      ctx.lineTo(wallX, Math.min(laneBottom - 8, this.pieceY + 56));
      ctx.stroke();
      ctx.restore();
    }

    // フィーバー倍率バッジ（先読みプレビューと干渉しない左上）
    if (this.feverActive && this.feverIntensity > 0.05) {
      this._renderFeverBadge(ctx, tSec);
    }

    // 先読みプレビュー（DDA高レベル時）
    if (this.params.previewNext && this.nextGateSpec) {
      this._renderNextPreview(ctx, w);
    }

    // 迫ってくるゲート
    if (this.gate && this.gate.fadeAlpha > 0) {
      this._renderGate(ctx, w, tSec);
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
    const pieceDrawX = this.piece.visualX + this.piece.bumpX;
    const pieceDrawY = this.pieceY + this.piece.snapOffsetY;

    if (showLockFeedback && this.gate.y < pieceDrawY - 30) {
      const gx = this._laneCenterX(this.gate.lane, w);
      const sp = this.gateSnapped ? this.snapProgress : 0;
      const beamW = 56 - sp * 38;
      const topY = this.gate.y + 38;
      const botY = pieceDrawY - 36;
      const beamH = Math.max(0, botY - topY);

      ctx.save();
      const topAlpha = Math.min(0.95, (this.gateBoost ? 0.72 : 0.45) + sp * 0.42);
      const botAlpha = 0.12 + sp * 0.35;
      ctx.fillStyle = "#34d399";
      ctx.globalAlpha = botAlpha;
      ctx.fillRect(gx - beamW / 2, topY, beamW, beamH);
      ctx.globalAlpha = Math.max(0, topAlpha - botAlpha);
      ctx.fillRect(gx - beamW / 2, topY, beamW, beamH * 0.55);

      if (sp > 0.05) {
        const coreW = Math.max(4, beamW * 0.35);
        ctx.fillStyle = "#ffffff";
        ctx.globalAlpha = sp * 0.55;
        ctx.fillRect(gx - coreW / 2, topY, coreW, beamH);
      }
      ctx.restore();
    }

    const baseRadius = this._getPieceBaseRadius(w);
    const pieceBlockSize = Math.max(16, Math.round(24 * (baseRadius / SPINGATE_BASE_RADIUS)));

    ctx.save();
    ctx.translate(pieceDrawX, pieceDrawY);
    ctx.scale(this.piece.scale * this.piece.scaleX, this.piece.scale * this.piece.scaleY);

    // 発光台座（4レーン375px幅でもレーン幅内に収まるよう動的クランプ）
    ctx.fillStyle = showLockFeedback ? "rgba(56, 189, 248, 0.24)" : "rgba(255, 255, 255, 0.08)";
    ctx.beginPath();
    ctx.arc(0, 0, baseRadius, 0, Math.PI * 2);
    ctx.fill();

    if (showLockFeedback) {
      // 一致ロックオン時：二重破線レティクル＋「✓」マークで色変化非依存のロック判定表示
      ctx.save();
      ctx.rotate(tSec * 1.4);
      setDash(ctx, [6, 4]);
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, baseRadius + 4, 0, Math.PI * 2);
      ctx.stroke();
      setDash(ctx, []);
      ctx.restore();

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, baseRadius - 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // ピース本体（滑らかな視覚角度で描画）
    this._drawPolyominoSmooth(ctx, 0, 0, this.piece.shapeId, this.piece.visualAngle, pieceBlockSize, this.piece.color);

    // 一致ロックオン時の右上「✓」チェックバッジ
    if (showLockFeedback) {
      const bx = baseRadius * 0.72;
      const by = -baseRadius * 0.72;
      ctx.fillStyle = "#0f172a";
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(bx, by, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#fde047";
      ctx.font = "900 13px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("✓", bx, by + 0.5);
    }
    ctx.restore();

    // 初回オンボーディング誘導／3連続ミス救済時の一時操作ガイド
    let pulseBtnId = null;
    if ((this.isOnboarding || this.isOnboardingLane || this.safetyAssistGates > 0) && this.gate && !this.gate.resolved) {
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
    if (pulseBtnId) {
      this._renderControlButtonHandGuide(ctx, w, pulseBtnId, tSec);
    }

    this.fx.render(ctx, w, h);
    ctx.restore();
  }

  _renderFeverBadge(ctx, tSec) {
    const cx = 56;
    const cy = 34;
    const bw = 78;
    const bh = 28;
    const pulse = 1 + 0.04 * Math.sin(tSec * 10);
    const hueA = (Math.round((tSec * 240) / 12) * 12) % 360;
    const hueB = (hueA + 120) % 360;
    const hueC = (hueA + 240) % 360;

    ctx.save();
    ctx.globalAlpha = Math.min(1, this.feverIntensity * 1.15);
    ctx.translate(cx, cy);
    ctx.scale(pulse, pulse);

    let fg = this._feverGradCache;
    if (!fg || fg.ctx !== ctx || fg.hueA !== hueA) {
      const bgGrad = ctx.createLinearGradient(-bw / 2, 0, bw / 2, 0);
      bgGrad.addColorStop(0, `hsla(${hueA}, 92%, 56%, 0.92)`);
      bgGrad.addColorStop(0.5, `hsla(${hueB}, 92%, 56%, 0.92)`);
      bgGrad.addColorStop(1, `hsla(${hueC}, 92%, 56%, 0.92)`);
      fg = { ctx, hueA, grad: bgGrad };
      this._feverGradCache = fg;
    }

    ctx.fillStyle = fg.grad;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-bw / 2, -bh / 2, bw, bh, 14);
    ctx.fill();
    ctx.stroke();

    const label = `🔥 ×${Math.max(2, this.comboMultiplier)}`;
    ctx.font = "900 15px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(15, 23, 42, 0.7)";
    ctx.fillText(label, 0, 2.2);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, 0, 1);
    ctx.restore();
  }

  _renderGate(ctx, w, tSec = 0) {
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

    // 閉鎖レーン（gate.lane 以外の壁）に45°斜めハッチングを描画して通行不可を明示
    const barLeft = margin + 8;
    const barRight = w - margin - 8;
    const wallTop = gy - 38;
    const wallBot = gy + 38;
    const wallH = wallBot - wallTop;
    for (let i = 0; i < this.params.lanes; i++) {
      if (i === this.gate.lane) continue;
      const segL = Math.max(barLeft + 2, margin + i * laneW + 4);
      const segR = Math.min(barRight - 2, margin + (i + 1) * laneW - 4);
      const segW = segR - segL;
      if (segW <= 6) continue;

      ctx.save();
      ctx.fillStyle = "rgba(15, 23, 42, 0.55)";
      ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(segL, wallTop, segW, wallH, 10);
      ctx.fill();
      ctx.stroke();

      // clip() 非依存の45°斜線ハッチング
      ctx.strokeStyle = "rgba(203, 213, 225, 0.28)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      const step = 12;
      for (let d = -wallH + 6; d < segW - 4; d += step) {
        const xStart = Math.max(segL + 4, segL + d);
        const yStart = wallBot - 4 - (xStart - (segL + d));
        const xEnd = Math.min(segR - 4, segL + d + wallH - 8);
        const yEnd = wallBot - 4 - (xEnd - (segL + d));
        if (xEnd > xStart && yStart > wallTop + 3 && yEnd >= wallTop + 3) {
          ctx.moveTo(xStart, Math.min(wallBot - 4, yStart));
          ctx.lineTo(xEnd, Math.max(wallTop + 4, yEnd));
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // 対象レーンの光る「穴（高さ 80px で縦3マス形状もゆったり収まる）」
    const holeX = gx - laneW * 0.43;
    const holeY = gy - 40;
    const holeW = laneW * 0.86;
    const holeH = 80;

    ctx.fillStyle = "#090d24";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(holeX, holeY, holeW, holeH, 14);
    ctx.fill();
    ctx.stroke();

    // 常時の白い門柱コーナーブラケット（暗い画面でも開口位置を100%明示）
    {
      const cArm = 10;
      const cx0 = holeX + 3;
      const cy0 = holeY + 3;
      const cx1 = holeX + holeW - 3;
      const cy1 = holeY + holeH - 3;
      ctx.save();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(cx0, cy0 + cArm);
      ctx.lineTo(cx0, cy0);
      ctx.lineTo(cx0 + cArm, cy0);
      ctx.moveTo(cx1 - cArm, cy0);
      ctx.lineTo(cx1, cy0);
      ctx.lineTo(cx1, cy0 + cArm);
      ctx.moveTo(cx0, cy1 - cArm);
      ctx.lineTo(cx0, cy1);
      ctx.lineTo(cx0 + cArm, cy1);
      ctx.moveTo(cx1 - cArm, cy1);
      ctx.lineTo(cx1, cy1);
      ctx.lineTo(cx1, cy1 - cArm);
      ctx.stroke();
      ctx.restore();
    }

    // ロックオンスナップ中のパルス発光＆四隅磁気コーナーブラケット
    if (this.gateSnapped && !this.gate.resolved && !this._isGateConcealed()) {
      const sp = this.snapProgress;
      const snapColor = this.feverActive
        ? (sp > 0.65 ? "#ffffff" : `hsl(${Math.round((tSec * 260) % 360)}, 95%, 70%)`)
        : "#34d399";
      const pulseAlpha = 0.45 + 0.45 * sp;

      ctx.save();
      ctx.strokeStyle = snapColor;
      ctx.lineWidth = 2.5 + sp * 2.5;
      ctx.globalAlpha = this.gate.fadeAlpha * pulseAlpha;
      ctx.beginPath();
      ctx.roundRect(holeX, holeY, holeW, holeH, 14);
      ctx.stroke();

      const pad = 10 - sp * 12;
      const arm = 12 + sp * 3;
      const x0 = holeX - pad;
      const y0 = holeY - pad;
      const x1 = holeX + holeW + pad;
      const y1 = holeY + holeH + pad;

      ctx.globalAlpha = this.gate.fadeAlpha * (0.7 + 0.3 * sp);
      ctx.lineWidth = 3.5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      // 左上
      ctx.moveTo(x0, y0 + arm);
      ctx.lineTo(x0, y0);
      ctx.lineTo(x0 + arm, y0);
      // 右上
      ctx.moveTo(x1 - arm, y0);
      ctx.lineTo(x1, y0);
      ctx.lineTo(x1, y0 + arm);
      // 左下
      ctx.moveTo(x0, y1 - arm);
      ctx.lineTo(x0, y1);
      ctx.lineTo(x0 + arm, y1);
      // 右下
      ctx.moveTo(x1 - arm, y1);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x1, y1 - arm);
      ctx.stroke();
      ctx.restore();
    }

    this._drawPolyomino(ctx, gx, gy, this.gate.shapeId, this.gate.rotation, 23, this.gate.color, true);
    ctx.restore();
  }

  _renderMemoryCurtain(ctx, w, h, tSec) {
    const { top: topY, height: curtainH } = this._getCurtainBounds(h);
    const op = this._getEffectiveCurtainOpacity();
    const midOp = Math.min(0.98, op + 0.08);
    const qOp = op.toFixed(2);

    let cg = this._curtainGradCache;
    if (!cg || cg.ctx !== ctx || cg.topY !== topY || cg.curtainH !== curtainH || cg.qOp !== qOp) {
      const grad = ctx.createLinearGradient(0, topY, 0, topY + curtainH);
      grad.addColorStop(0, "rgba(88, 28, 135, 0)");
      grad.addColorStop(0.15, `rgba(91, 33, 182, ${qOp})`);
      grad.addColorStop(0.5, `rgba(59, 20, 110, ${midOp.toFixed(2)})`);
      grad.addColorStop(0.85, `rgba(88, 28, 135, ${qOp})`);
      grad.addColorStop(1, "rgba(88, 28, 135, 0)");
      cg = { ctx, topY, curtainH, qOp, grad };
      this._curtainGradCache = cg;
    }

    ctx.save();
    ctx.fillStyle = cg.grad;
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

    if (this.curtainFlashTimer > 0) {
      const flashRatio = Math.min(1, this.curtainFlashTimer / 0.55);
      const blink = 0.45 + 0.55 * Math.abs(Math.sin(tSec * 18));
      ctx.strokeStyle = `rgba(253, 224, 71, ${(flashRatio * blink).toFixed(2)})`;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.roundRect(16, topY + 2, w - 32, Math.max(8, curtainH - 4), 14);
      ctx.stroke();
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

    // 次レーン位置を示すインジケータ（選択中=白枠付き角丸四角、非選択=小中空リング）
    const lanes = this.params.lanes;
    const dotSpacing = lanes === 3 ? 13 : 16;
    const startX = px - ((lanes - 1) * dotSpacing) / 2;
    const dotY = py + 21;
    for (let i = 0; i < lanes; i++) {
      const active = i === this.nextGateSpec.lane;
      const dx = startX + i * dotSpacing;
      if (active) {
        ctx.fillStyle = this.nextGateSpec.color;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.roundRect(dx - 5, dotY - 5, 10, 10, 3);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.strokeStyle = "rgba(148, 163, 184, 0.55)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(dx, dotY, 2.8, 0, Math.PI * 2);
        ctx.stroke();
      }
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
    const guideR = this._getPieceBaseRadius(this.loop?.width || 375) + 6;
    ctx.save();
    ctx.strokeStyle = `rgba(253, 224, 71, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    // 盤面ピース上には👆を置かず回転弧のみ表示（隣レーン誤移動を防止）
    ctx.arc(x, y, guideR, -Math.PI * 0.88, Math.PI * 0.12);
    ctx.stroke();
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

  _renderControlButtonHandGuide(ctx, w, btnId, tSec) {
    const btn = this._getControlButtons(w).find((b) => b.id === btnId);
    if (!btn) return;
    const bob = Math.sin(tSec * 6) * 4;
    const handX = btn.x + Math.min(14, btn.bw * 0.16);
    const handY = btn.y - 6 + bob;
    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.45)";
    ctx.beginPath();
    ctx.arc(handX, handY + 2, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = "30px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("👆", handX, handY);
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
      ctx.fillStyle = isPressed
        ? (b.id === "rotate" ? "rgba(253, 224, 71, 0.48)" : "rgba(56, 189, 248, 0.44)")
        : b.bg;
      ctx.beginPath();
      ctx.roundRect(b.left, b.top + pressOffsetY, b.bw, b.bh, 18);
      ctx.fill();

      if (isPulsing) {
        ctx.save();
        ctx.strokeStyle = b.border;
        ctx.globalAlpha = 0.28 + pulse * 0.16;
        ctx.lineWidth = 8 + pulse * 4;
        ctx.stroke();
        ctx.restore();
      }

      ctx.strokeStyle = isPressed || isPulsing ? "#ffffff" : b.border;
      ctx.lineWidth = isPressed ? 3.5 : (isPulsing ? 3 + pulse : 2.5);
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.font = "900 28px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(b.label, b.x, b.y + 1 + pressOffsetY);
      ctx.restore();
    }
  }
}
