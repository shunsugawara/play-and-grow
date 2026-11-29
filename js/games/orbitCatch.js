/**
 * Game 3: OrbitCatch（軌道予測 × 順序記憶キャッチ）Canvas エンジン
 * 現在地起点の未来反射軌道・非対称ヒット判定・相対ハイブリッドドラッグ・2段階オンボーディング完備。
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX, drawMiniStar } from "../core/particles.js";
import { getOrbitCatchParams } from "../core/dda.js";
import {
  ORBIT_SYMBOLS,
  HAZARD_TYPE,
  getSymbolMeta,
  computeTrajectory,
  createLaunchVelocity,
  sliceTrajectoryFromBall,
  isBallInCatchZone,
  createOrder,
  evaluateBallCatch,
  evaluateBallPass,
  getMagnetAssistConfig,
  computeMagneticPull,
  selectDesiredBounces,
  isSuperCatch,
  computeOrbitCatchStars
} from "./orbitCatchLogic.js";

const TOTAL_ORDERS = 5;
const STAR_ALPHA_PALETTE = Array.from(
  { length: 10 },
  (_, i) => `rgba(226, 232, 240, ${(0.25 + (i / 9) * 0.5).toFixed(2)})`
);

export class OrbitCatchGame {
  constructor(canvas, { storage, synth, onProgress, onComplete }) {
    this.canvas = canvas;
    this.storage = storage;
    this.synth = synth;
    this.onProgress = onProgress;
    this.onComplete = onComplete;

    this.fx = new JuiceFX();
    this.bgStars = Array.from({ length: 45 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.8 + Math.random() * 1.6,
      phase: Math.random() * Math.PI * 2
    }));
    this._bgCanvas = null;
    this._bgCtx = null;
    this._bgCacheKey = "";
    this._pullOut = { ballX: 0, dx: 0, pulled: false, proximity: 0 };
    this._trajSliceOut = { points: [], bouncePoints: [], remainingRatio: 0, _ptsPool: [], _bpPool: [] };
    this._paddleGradCache = null;
    this._echoGradCache = null;
    this._handleGradCache = new WeakMap();

    this.ordersCompleted = 0;
    this.orderStage = 1;
    this.sessionHits = 0;
    this.sessionAttempts = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.superCatchCount = 0;
    this.starsEarned = 0;
    this.done = false;
    this.destroyed = false;
    this.timers = [];

    this.params = getOrbitCatchParams(this.storage.getActiveProfile().games.orbitCatch.skill);

    // オーダー（順序記憶）
    this.order = [];
    this.orderIndex = 0;
    this.orderBannerTimer = 0;
    this.orderBannerDuration = 1.25;
    this.orderClearTimer = 0;
    this.memoryPeekTimer = 0;
    this.memoryFadeActive = false;
    this.missReminderTimer = 0;
    this.missReminderType = null;
    this.safetyAssistTimer = 0;

    // フィールド＆キャッチャー
    this._layoutInitialized = false;
    this.wallMargin = 18;
    this.catcherY = 500;
    this.trackY = 556;
    this.catcherW = 92;
    this.catcherX = 180;
    this.catcherTargetX = 180;
    this.catcherSquash = 0;

    this.wallFlashLeft = 0;
    this.wallFlashRight = 0;

    // アクティブな玉（画面上1個に集中）
    this.balls = [];
    this.spawnTimer = 0;
    this.ballsLaunchedInOrder = 0;
    this.isOnboarding = true;
    this.isFirstSession = (this.storage.getActiveProfile()?.games?.orbitCatch?.plays ?? 0) === 0;
    this.hasShownFirstHazardHint = false;

    // マルチタッチ耐性ポインター＆ハイブリッドドラッグ状態
    this.dragging = false;
    this.activePointerId = null;
    this.activePointerY = null;
    this.dragMode = null;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.dragStartTime = 0;
    this.dragTotalDist = 0;
    this.lastPointerX = 0;
    this.lastPointerY = 0;

    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onPointerCancel = this._handlePointerCancel.bind(this);
    this._onLostPointerCapture = this._handleLostPointerCapture.bind(this);
    this._onWindowBlur = this._handleInterruptReset.bind(this);
    this._onVisibilityChange = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        this._handleInterruptReset();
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

  _computeLayout(w, h) {
    const safeW = Math.max(120, Number.isFinite(w) && w > 0 ? w : 375);
    const safeH = Math.max(120, Number.isFinite(h) && h > 0 ? h : 600);
    if (safeH < 280) {
      this.catcherY = Math.min(safeH - 40, Math.max(96, safeH - Math.round(safeH * 0.34)));
      this.trackY = Math.min(safeH - 12, this.catcherY + Math.min(56, Math.max(24, safeH - this.catcherY - 12)));
    } else {
      this.catcherY = Math.max(150, safeH - 124);
      this.trackY = this.catcherY + 56;
    }
    const maxSafeCatcherW = Math.max(48, safeW - this.wallMargin * 2 - 12);
    this.catcherW = Math.min(maxSafeCatcherW, Math.max(76, Math.round(safeW * this.params.catcherWidthRatio)));
    if (!this._layoutInitialized) {
      this._layoutInitialized = true;
      this.catcherX = safeW / 2;
      this.catcherTargetX = safeW / 2;
    } else {
      this.catcherX = this._clampCatcherX(this.catcherX, safeW);
      this.catcherTargetX = this._clampCatcherX(this.catcherTargetX, safeW);
    }
    if (this.balls && this.balls.length > 0) {
      const bounds = { left: this.wallMargin + 22, right: Math.max(this.wallMargin + 24, safeW - this.wallMargin - 22) };
      for (const b of this.balls) {
        if (b.x <= bounds.left) {
          b.x = bounds.left;
          if (b.vx < 0) b.vx = -b.vx;
        } else if (b.x >= bounds.right) {
          b.x = bounds.right;
          if (b.vx > 0) b.vx = -b.vx;
        }
        b.traj = computeTrajectory(b.x, b.y, b.vx, b.vy, bounds, this.catcherY);
      }
    }
  }

  _clampCatcherX(x, w = this.loop.width) {
    const safeW = Number.isFinite(w) && w > 0 ? w : 375;
    const half = this.catcherW / 2 + this.wallMargin;
    if (safeW <= half * 2) {
      return safeW / 2;
    }
    const safeX = Number.isFinite(x) ? x : safeW / 2;
    return Math.max(half, Math.min(safeW - half, safeX));
  }

  start() {
    if (this.destroyed) return;
    this.storage.resetSessionMissStreak?.("orbitCatch");
    this._startOrder(true);
    this.loop.start();
  }

  destroy() {
    this.destroyed = true;
    if (this.activePointerId !== null) {
      this._releasePointer(this.activePointerId);
    } else {
      this.dragging = false;
      this.dragMode = null;
    }
    this.timers.forEach((id) => clearTimeout(id));
    this.timers.length = 0;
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
    this._paddleGradCache = null;
    this._echoGradCache = null;
    this.loop.destroy();
  }

  _startOrder(first = false) {
    const profile = this.storage.getActiveProfile();
    this.params = getOrbitCatchParams(profile.games.orbitCatch.skill);
    this._computeLayout(this.loop.width, this.loop.height);
    this.isFirstSession = (profile?.games?.orbitCatch?.plays ?? 0) === 0;
    if (first) {
      this.hasShownFirstHazardHint = false;
    }

    // 段階設計: Stage1=1個・壁反射体験, Stage2=2個・ハザード＆順番ルール定着(memoryFade OFF), Stage3+=DDA準拠
    this.orderStage = first ? 1 : this.ordersCompleted + 1;
    this.isOnboarding = this.orderStage === 1;
    this.memoryFadeActive = this.orderStage >= 3 && this.params.memoryFade;

    const len = this.orderStage === 1
      ? 1
      : (this.orderStage === 2 ? 2 : this.params.orderLength);

    this.order = createOrder(len);
    this.orderIndex = 0;
    this.orderClearTimer = 0;
    this.orderBannerDuration = this.orderStage === 1 ? 1.25 : 1.15 + this.order.length * 0.25;
    this.orderBannerTimer = this.orderBannerDuration;
    this.memoryPeekTimer = 0;
    this.missReminderTimer = 0;
    this.missReminderType = null;
    this.safetyAssistTimer = 0;
    this.balls = [];
    this.ballsLaunchedInOrder = 0;
    this.spawnTimer = 0.28;
    this._emitProgress();
  }

  _emitProgress() {
    if (this.onProgress) {
      this.onProgress({
        current: this.ordersCompleted,
        total: TOTAL_ORDERS,
        combo: this.combo,
        skill: this.storage.getActiveProfile().games.orbitCatch.skill
      });
    }
  }

  _getOrderBarLayout(w = this.loop.width) {
    const cy = 36;
    const spacing = 48;
    const showPeekPill = this.memoryFadeActive;
    const slotsW = this.order.length * spacing;
    const pillW = Math.max(92, slotsW + 24 + (showPeekPill ? 46 : 0));
    const pillX = w / 2 - pillW / 2;
    const pillY = 12;
    const pillH = 48;
    const slotsCenterX = w / 2 - (showPeekPill ? 21 : 0);
    const startX = slotsCenterX - ((this.order.length - 1) * spacing) / 2;
    const peekX = pillX + pillW - 26;
    const peekY = cy;
    return { pillX, pillY, pillW, pillH, cy, spacing, startX, showPeekPill, peekX, peekY };
  }

  _isOrderBarHit(x, y) {
    if (this.orderBannerTimer > 0 || this.orderClearTimer > 0) return false;
    const layout = this._getOrderBarLayout(this.loop.width);
    if (this.memoryFadeActive) {
      return y <= 76 && x >= layout.pillX - 28 && x <= layout.pillX + layout.pillW + 28;
    }
    return y <= 66 && x >= layout.pillX && x <= layout.pillX + layout.pillW;
  }

  _handleLostPointerCapture(e) {
    const pointerId = e?.pointerId;
    if (this.activePointerId !== null && (pointerId === undefined || pointerId === this.activePointerId)) {
      this._releasePointer(this.activePointerId);
    }
  }

  _handleInterruptReset() {
    if (this.activePointerId !== null) {
      this._releasePointer(this.activePointerId);
    } else {
      this.dragging = false;
      this.activePointerY = null;
      this.dragMode = null;
    }
  }

  _handlePointerDown(e) {
    if (this.destroyed || this.done) return;
    if (this.loop && (this.loop.width <= 0 || this.loop.height <= 0)) return;
    if (!Number.isFinite(e?.clientX) || !Number.isFinite(e?.clientY)) return;
    const rect = this.canvas?.getBoundingClientRect?.();
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return;

    e.preventDefault();
    this.synth.unlock();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // 上部オーダーバー／👁️ヒントピルのタップで記憶を一瞬覗き見
    if (this._isOrderBarHit(x, y)) {
      this.memoryPeekTimer = 1.4;
      this.synth.playTap();
      return;
    }

    // 既に別指でドラッグ中ならジャンプ・乗っ取りを防止
    if (this.activePointerId !== null) {
      return;
    }

    const pointerId = e.pointerId ?? 0;
    this.activePointerId = pointerId;
    try {
      this.canvas.setPointerCapture?.(pointerId);
    } catch (_) {}

    const isDirectPaddle =
      Math.abs(x - this.catcherX) <= this.catcherW * 0.65 &&
      Math.abs(y - this.catcherY) <= 46;
    const isThumbHandle =
      Math.abs(x - this.catcherX) <= this.catcherW * 0.72 &&
      y >= this.catcherY + 22 &&
      y <= this.catcherY + 88;
    const isDirectGrab = isDirectPaddle || isThumbHandle;

    this.dragging = true;
    this.dragMode = isDirectGrab ? "direct" : "relative";
    this.activePointerY = y;
    this.dragStartX = x;
    this.dragStartY = y;
    this.lastPointerX = x;
    this.lastPointerY = y;
    this.dragStartTime = performance.now();
    this.dragTotalDist = 0;

    if (isDirectGrab) {
      this.catcherTargetX = this._clampCatcherX(x);
    }
  }

  _handlePointerMove(e) {
    const pointerId = e?.pointerId ?? 0;
    if (this.destroyed || this.done || !this.dragging || pointerId !== this.activePointerId) return;
    if (!Number.isFinite(e?.clientX) || !Number.isFinite(e?.clientY)) return;
    const rect = this.canvas?.getBoundingClientRect?.();
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return;
    e.preventDefault();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const dx = x - this.lastPointerX;
    const dy = y - this.lastPointerY;
    this.dragTotalDist += Math.hypot(dx, dy);
    this.lastPointerX = x;
    this.lastPointerY = y;
    this.activePointerY = y;

    if (this.dragMode === "direct") {
      this.catcherTargetX = this._clampCatcherX(x);
    } else {
      // 相対ドラッグ（1.2倍感度で指にパドルが隠れず片手で端まで届く）
      this.catcherTargetX = this._clampCatcherX(this.catcherTargetX + dx * 1.2);
    }
  }

  _handlePointerUp(e) {
    const pointerId = e?.pointerId ?? 0;
    if (!this.dragging || pointerId !== this.activePointerId) return;

    const rect = this.canvas?.getBoundingClientRect?.();
    const hasFinite = rect && rect.width > 0 && rect.height > 0 && Number.isFinite(e?.clientX);
    const x = hasFinite ? e.clientX - rect.left : this.lastPointerX;
    const elapsed = performance.now() - this.dragStartTime;

    // 短時間・微小移動の単発タップ時はタップXへ素早く移動
    if (this.dragMode === "relative" && this.dragTotalDist < 8 && elapsed < 220) {
      this.catcherTargetX = this._clampCatcherX(x);
    }

    this._releasePointer(pointerId);
  }

  _handlePointerCancel(e) {
    const pointerId = e?.pointerId ?? 0;
    if (pointerId !== this.activePointerId) return;
    this._releasePointer(pointerId);
  }

  _releasePointer(pointerId) {
    this.dragging = false;
    this.activePointerId = null;
    this.activePointerY = null;
    this.dragMode = null;
    try {
      if (this.canvas.hasPointerCapture?.(pointerId)) {
        this.canvas.releasePointerCapture?.(pointerId);
      }
    } catch (_) {}
  }

  _spawnBall() {
    const w = this.loop.width;
    const bounds = { left: this.wallMargin + 22, right: w - this.wallMargin - 22 };
    const startX = bounds.left + (bounds.right - bounds.left) * (0.2 + Math.random() * 0.6);
    const startY = 82;

    // 発射する玉の種別を決定（必要なターゲットが必ずテンポよく出るように保証）
    const expectedType = this.order[this.orderIndex];
    let type = expectedType;

    if (!this.isOnboarding) {
      const r = Math.random();
      if (this.ballsLaunchedInOrder > 0 && this.ballsLaunchedInOrder % 2 === 1) {
        type = expectedType;
      } else if (r < this.params.hazardChance) {
        type = HAZARD_TYPE;
      } else if (r < this.params.hazardChance + 0.2 && this.order.length > 1) {
        const others = ORBIT_SYMBOLS.map((s) => s.id).filter((id) => id !== expectedType);
        type = others[Math.floor(Math.random() * others.length)];
      } else {
        type = expectedType;
      }
    }

    this.ballsLaunchedInOrder += 1;

    const isTargetBall = type !== HAZARD_TYPE && type === expectedType;
    const desiredBounces = selectDesiredBounces(
      this.params.maxBounces,
      this.isOnboarding,
      isTargetBall
    );

    const speed = this.isOnboarding ? this.params.ballSpeed * 0.72 : this.params.ballSpeed;
    const vel = createLaunchVelocity(startX, startY, this.catcherY, bounds, speed, desiredBounces);
    const traj = computeTrajectory(startX, startY, vel.vx, vel.vy, bounds, this.catcherY);
    const isFirstHazardIntro = type === HAZARD_TYPE && this.isFirstSession && !this.hasShownFirstHazardHint;
    if (isFirstHazardIntro) {
      this.hasShownFirstHazardHint = true;
    }

    this.fx.clearTrail("ball");
    this.balls.push({
      type,
      x: startX,
      y: startY,
      vx: vel.vx,
      vy: vel.vy,
      radius: 22,
      traj,
      spawnTime: performance.now(),
      rot: 0,
      bouncesSoFar: 0,
      isSuper: false,
      isFirstHazardIntro,
      magnetProximity: 0,
      trail: [{ x: startX, y: startY }],
      guideRatio: (this.isOnboarding || this.safetyAssistTimer > 0) ? 1.0 : this.params.guideRatio
    });
  }

  _handleWallBounceFX(wallX, b) {
    this.fx.burst(wallX, b.y, { count: 7, colors: ["#38bdf8", "#ffffff"], speed: 120, size: 3.5, gravity: 40 });
    this.synth.playBounce();

    const expectedType = this.order[this.orderIndex];
    const isTarget = b.type !== HAZARD_TYPE && b.type === expectedType;
    if (!isTarget) return;

    if (b.bouncesSoFar === 1 && this.params.maxBounces >= 2) {
      this.fx.ring(wallX, b.y, { color: "#7dd3fc", startR: 8, endR: 42, lineWidth: 2.5, life: 0.28 });
    } else if (b.bouncesSoFar >= 2 && !b.isSuper) {
      b.isSuper = true;
      this.fx.ring(wallX, b.y, { color: "#fde047", startR: 10, endR: 68, lineWidth: 4 });
      this.fx.burst(wallX, b.y, {
        count: 14,
        colors: ["#fde047", "#ffffff", "#fb923c"],
        speed: 170,
        size: 4.5,
        gravity: 30
      });
      this.synth.playTap?.();
    }
  }

  _applyAttemptDDA(ddaRes) {
    if (!ddaRes) return;
    this.params = getOrbitCatchParams(ddaRes.skill);
    this.catcherW = Math.max(76, Math.round(this.loop.width * this.params.catcherWidthRatio));
    this.catcherX = this._clampCatcherX(this.catcherX);
    this.catcherTargetX = this._clampCatcherX(this.catcherTargetX);
    if (ddaRes.safetyTriggered) {
      this.safetyAssistTimer = 4.5;
      this.memoryPeekTimer = Math.max(this.memoryPeekTimer, 2.8);
      this.missReminderTimer = Math.max(this.missReminderTimer, 2.4);
      if (this.memoryFadeActive && !this.params.memoryFade) {
        this.memoryFadeActive = false;
      }
      for (const b of this.balls) {
        b.guideRatio = 1.0;
      }
    }
  }

  _update(dt) {
    this.fx.update(dt);

    // キャッチャー追従＆スクワッシュ復帰
    this.catcherX += (this.catcherTargetX - this.catcherX) * Math.min(1, dt * 22);
    this.catcherSquash *= Math.max(0, 1 - dt * 10);
    this.wallFlashLeft = Math.max(0, this.wallFlashLeft - dt * 3);
    this.wallFlashRight = Math.max(0, this.wallFlashRight - dt * 3);

    if (this.memoryPeekTimer > 0) {
      this.memoryPeekTimer = Math.max(0, this.memoryPeekTimer - dt);
    }
    if (this.missReminderTimer > 0) {
      this.missReminderTimer = Math.max(0, this.missReminderTimer - dt);
    }
    if (this.safetyAssistTimer > 0) {
      this.safetyAssistTimer = Math.max(0, this.safetyAssistTimer - dt);
    }

    if (this.done) return;

    // オーダー完了後の達成余韻（0.5秒）後に次オーダーへ遷移
    if (this.orderClearTimer > 0) {
      this.orderClearTimer = Math.max(0, this.orderClearTimer - dt);
      if (this.orderClearTimer === 0) {
        this._startOrder(false);
      }
      return;
    }

    if (this.orderBannerTimer > 0) {
      this.orderBannerTimer = Math.max(0, this.orderBannerTimer - dt);
      return;
    }

    // 玉の発射管理（画面上1個集中・0.28sの軽快なテンポ）
    if (this.balls.length === 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this._spawnBall();
        this.spawnTimer = 0.28;
      }
    }

    const bounds = { left: this.wallMargin + 22, right: this.loop.width - this.wallMargin - 22 };

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.rot += dt * 3.2;

      // 左右エネルギー壁の完全弾性反射（オーバーシュートも折り返して軌道予測と100%一致させる）
      if (b.x <= bounds.left && b.vx < 0) {
        b.x = bounds.left + (bounds.left - b.x);
        b.vx = -b.vx;
        b.bouncesSoFar = (b.bouncesSoFar || 0) + 1;
        this.wallFlashLeft = 1;
        this._handleWallBounceFX(bounds.left, b);
      } else if (b.x >= bounds.right && b.vx > 0) {
        b.x = bounds.right - (b.x - bounds.right);
        b.vx = -b.vx;
        b.bouncesSoFar = (b.bouncesSoFar || 0) + 1;
        this.wallFlashRight = 1;
        this._handleWallBounceFX(bounds.right, b);
      }

      // 5歳向け低DDA（skill < 3.5 / オンボーディング / 救済時）のターゲット限定・磁気アシスト
      const magnetCfg = getMagnetAssistConfig(
        this.params.skill,
        this.isOnboarding,
        this.safetyAssistTimer > 0
      );
      const pull = computeMagneticPull({
        ballX: b.x,
        ballY: b.y,
        ballType: b.type,
        catcherX: this.catcherX,
        catcherY: this.catcherY,
        catcherWidth: this.catcherW,
        order: this.order,
        orderIndex: this.orderIndex,
        bounds,
        strength: magnetCfg.strength,
        dt
      }, this._pullOut);
      if (pull.pulled) {
        b.x = pull.ballX;
      }
      b.magnetProximity = pull.proximity;

      if (!Array.isArray(b.trail)) {
        b.trail = [];
      }
      if (b.trail.length >= 9) {
        const reused = b.trail[0];
        for (let ti = 0; ti < 8; ti++) {
          b.trail[ti] = b.trail[ti + 1];
        }
        reused.x = b.x;
        reused.y = b.y;
        b.trail[8] = reused;
      } else {
        b.trail.push({ x: b.x, y: b.y });
      }
      if (b.type !== HAZARD_TYPE) {
        const meta = getSymbolMeta(b.type);
        this.fx.emitTrail("ball", b.x, b.y, {
          color: b.isSuper ? "#fde047" : meta.color,
          width: b.isSuper ? 12 : 9,
          life: 0.24,
          spark: b.isSuper || (b.bouncesSoFar || 0) > 0
        });
      }

      const expectedType = this.order[this.orderIndex];

      // ハザード・順番違い玉がパドル直下（catcherY + 26）を抜けた瞬間に即座に回避成功判定
      if (b.type !== expectedType && b.y >= this.catcherY + 26) {
        const passRes = evaluateBallPass(b.type, this.order, this.orderIndex);
        this.balls.splice(i, 1);
        if (passRes.outcome === "avoided") {
          this.fx.floatSymbol(this.catcherX, this.catcherY - 30, "✦", "#34d399", 0.95);
          this.synth.playTap();
        }
        continue;
      }

      // 非対称キャッチャー衝突判定（正解玉は寛容、ハザード・順番違い玉は厳格）
      const hitZone = isBallInCatchZone({
        ballX: b.x,
        ballY: b.y,
        ballRadius: b.radius,
        ballType: b.type,
        catcherX: this.catcherX,
        catcherY: this.catcherY,
        catcherWidth: this.catcherW,
        order: this.order,
        orderIndex: this.orderIndex
      });

      if (hitZone) {
        const res = evaluateBallCatch(b.type, this.order, this.orderIndex);
        const reactionMs = performance.now() - b.spawnTime;
        this.balls.splice(i, 1);
        this.sessionAttempts += 1;

        if (res.outcome === "hit") {
          const superCatch = isSuperCatch(b.type, this.order, this.orderIndex, b.bouncesSoFar || 0);
          this.sessionHits += 1;
          if (superCatch) {
            this.combo += 2;
            this.superCatchCount += 1;
            this.starsEarned += 1;
          } else {
            this.combo += 1;
          }
          this.bestCombo = Math.max(this.bestCombo, this.combo);
          this.fx.setCombo(this.combo);
          this.catcherSquash = superCatch ? 1.4 : 1;
          this.missReminderTimer = 0;

          const meta = getSymbolMeta(b.type);
          if (superCatch) {
            this.loop.triggerHitStop(0.058);
            this.fx.burst(this.catcherX, this.catcherY - 6, {
              count: 30,
              colors: ["#fde047", "#ffffff", meta.color, "#fb923c"],
              speed: 290,
              size: 6.5
            });
            this.fx.confetti(this.catcherX, this.catcherY - 12, {
              count: 22,
              spreadX: 180,
              colors: ["#fde047", "#ffffff", meta.color, "#fb923c"]
            });
            this.fx.ring(this.catcherX, this.catcherY, { color: "#fde047", startR: 18, endR: 100, lineWidth: 5.5 });
            this.fx.ring(this.catcherX, this.catcherY, { color: "#ffffff", startR: 12, endR: 136, lineWidth: 3.5, life: 0.5 });
            this.fx.flash("#fde047", 0.18);
            this.fx.floatSymbol(this.catcherX, this.catcherY - 40, "★×2!!", "#fde047", 1.55);
            this.synth.playCatch(this.combo);
            this.synth.playStepCue?.(6);
          } else {
            this.loop.triggerHitStop(0.035);
            this.fx.burst(this.catcherX, this.catcherY - 6, {
              count: 18,
              colors: [meta.color, "#ffffff", "#34d399"],
              speed: 220
            });
            this.fx.ring(this.catcherX, this.catcherY, { color: meta.color, startR: 16, endR: 92 });
            this.fx.floatSymbol(this.catcherX, this.catcherY - 36, "★", meta.color, 1.25);
            this.synth.playCatch(this.combo);
          }

          const ddaRes = this.storage.recordAttempt("orbitCatch", {
            success: true,
            reactionMs,
            targetMs: this.params.targetReactionMs
          });
          this._applyAttemptDDA(ddaRes);

          this.orderIndex += 1;
          if (res.completedOrder) {
            this.starsEarned += 1;
            this.ordersCompleted += 1;
            this.fx.confetti(this.catcherX, this.catcherY - 24, {
              count: 28,
              spreadX: 220
            });
            this.fx.pulseVignette("#fde047", 0.26);
            this.fx.flash("#fde047", 0.14);
            this._emitProgress();

            if (this.ordersCompleted >= TOTAL_ORDERS) {
              this.done = true;
              const tid = setTimeout(() => {
                if (!this.destroyed) this._finishSession();
              }, 550);
              this.timers.push(tid);
            } else {
              this.orderClearTimer = 0.5;
              this.fx.floatSymbol(this.catcherX, this.catcherY - 62, "クリア！ ★", "#fde047", 1.15);
            }
          } else {
            this._emitProgress();
          }
        } else {
          // 邪魔玉・順番違いをキャッチしてしまった（優しいフィードバック＋リマインドゴースト）
          this.combo = 0;
          this.fx.setCombo(0);
          this.catcherSquash = -0.6;
          this.fx.shake(5, 0.16);
          this.fx.ring(this.catcherX, this.catcherY, { color: "#fb7185", startR: 12, endR: 66 });
          this.synth.playGentleMiss();
          this.memoryPeekTimer = 1.6;
          this.missReminderType = this.order[this.orderIndex] || null;
          this.missReminderTimer = 1.2;

          const ddaRes = this.storage.recordAttempt("orbitCatch", {
            success: false,
            reactionMs,
            targetMs: this.params.targetReactionMs
          });
          this._applyAttemptDDA(ddaRes);
          this._emitProgress();
        }
        continue;
      }

      // 正解玉が下端を通過
      if (b.y > this.loop.height + 24) {
        const passRes = evaluateBallPass(b.type, this.order, this.orderIndex);
        this.balls.splice(i, 1);

        if (passRes.outcome === "avoided") {
          this.fx.floatSymbol(this.catcherX, this.catcherY - 30, "✦", "#34d399", 0.95);
          this.synth.playTap();
        } else {
          this.combo = 0;
          this.fx.setCombo(0);
          this.sessionAttempts += 1;
          this.fx.shake(3.5, 0.12);
          this.synth.playGentleMiss();
          this.memoryPeekTimer = 1.4;
          this.missReminderType = this.order[this.orderIndex] || null;
          this.missReminderTimer = 1.2;
          const ddaRes = this.storage.recordAttempt("orbitCatch", {
            success: false,
            reactionMs: this.params.targetReactionMs * 1.2,
            targetMs: this.params.targetReactionMs
          });
          this._applyAttemptDDA(ddaRes);
          this._emitProgress();
        }
      }
    }
  }

  _finishSession() {
    this.loop.stop();
    if (this.activePointerId !== null) {
      this._releasePointer(this.activePointerId);
    }
    this.synth.playFanfare();
    const accuracyPct = this.sessionAttempts > 0
      ? Math.round((this.sessionHits / this.sessionAttempts) * 100)
      : 100;
    const orderStars = Math.max(this.ordersCompleted, this.starsEarned - this.superCatchCount);
    const starsEarned = computeOrbitCatchStars(orderStars, this.superCatchCount);
    let customMessage;
    if (this.superCatchCount >= 2) {
      customMessage = `スーパーキャッチ ×${this.superCatchCount}！ かんぺき だいせいこう！！`;
    } else if (this.superCatchCount >= 1) {
      customMessage = "スーパーキャッチ！ ★×2 だいせいこう！！";
    }
    if (this.onComplete) {
      const summary = {
        starsEarned,
        accuracyPct,
        bestCombo: this.bestCombo,
        superCatchCount: this.superCatchCount,
        skill: this.storage.getActiveProfile().games.orbitCatch.skill
      };
      if (customMessage) {
        summary.customMessage = customMessage;
      }
      this.onComplete(summary);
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
          grad.addColorStop(0, "#081229");
          grad.addColorStop(1, "#0f1e42");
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
      grad.addColorStop(0, "#081229");
      grad.addColorStop(1, "#0f1e42");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  _render(ctx, w, h, now) {
    const tSec = now / 1000;

    // 深宇宙背景（オフスクリーンキャッシュ）
    this._renderBackground(ctx, w, h);

    ctx.save();
    this.fx.applyShake(ctx);

    // 星屑（10段階固定パレットで文字列生成ゼロ）
    for (let i = 0; i < this.bgStars.length; i++) {
      const s = this.bgStars[i];
      const norm = 0.5 + 0.5 * Math.sin(tSec * 2 + s.phase);
      const palIdx = Math.min(9, Math.max(0, Math.round(norm * 9)));
      ctx.fillStyle = STAR_ALPHA_PALETTE[palIdx];
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 左右エネルギー反射壁
    this._renderEnergyWalls(ctx, w, h);

    // 下部サムコントロール帯（指の少し上オフセット操作専用レール）
    this._renderSliderTrack(ctx, w, tSec);

    // 上部おたからオーダーバー（👁️ヒントピル付き）
    this._renderOrderBar(ctx, w, tSec);

    // 玉＆未来志向予測点線軌道
    for (const b of this.balls) {
      this._renderTrajectoryGuide(ctx, b, tSec);
      this._renderBall(ctx, b, tSec);

      // オンボーディング時またはセーフティ救済時は着地点に左右スライド指ガイドを表示
      if (this.isOnboarding || (this.safetyAssistTimer > 0 && b.type === this.order[this.orderIndex])) {
        this._renderSlideGuide(ctx, b.traj.landingX, this.catcherY, tSec);
      }

      // 初回プレイで初ハザード出現時、軌道近傍にパドルがいれば安全側への回避ヒントを表示
      if (b.isFirstHazardIntro && b.type === HAZARD_TYPE && b.y < this.catcherY + 12) {
        this._renderFirstHazardAvoidHint(ctx, w, b, tSec);
      }
    }

    // 視覚磁場（低DDA時）＋光のキャッチャー（パドル）
    this._renderMagnetField(ctx, tSec);
    this._renderCatcher(ctx);

    // パドル直上を直接触った際は指の少し上（activePointerY - 58）に高輝度エコーパドルを投影
    if (this.dragging && this.activePointerY !== null && Math.abs(this.activePointerY - this.catcherY) <= 46) {
      this._renderAboveFingerEcho(ctx, tSec);
    }

    // ミス時の優しい次シンボルリマインドゴースト
    if (this.missReminderTimer > 0 && this.missReminderType && !this.done && this.orderClearTimer <= 0 && this.orderBannerTimer <= 0) {
      this._renderMissReminder(ctx, w, tSec);
    }

    // ラウンド開始時の番号付きオーダーお披露目＆上部バー格納演出
    if (this.orderBannerTimer > 0) {
      this._renderOrderShowcase(ctx, w, h);
    }

    this.fx.render(ctx, w, h);
    ctx.restore();
  }

  _renderEnergyWalls(ctx, w, h) {
    const leftAlpha = 0.25 + this.wallFlashLeft * 0.75;
    const rightAlpha = 0.25 + this.wallFlashRight * 0.75;
    const wallTop = 68;
    const wallH = Math.max(40, this.catcherY + 18 - wallTop);

    ctx.fillStyle = `rgba(56, 189, 248, ${leftAlpha.toFixed(2)})`;
    ctx.fillRect(this.wallMargin - 4, wallTop, 6, wallH);

    ctx.fillStyle = `rgba(56, 189, 248, ${rightAlpha.toFixed(2)})`;
    ctx.fillRect(w - this.wallMargin - 2, wallTop, 6, wallH);
  }

  _renderSliderTrack(ctx, w, tSec = 0) {
    const trackY = this.catcherY + 56;
    const leftX = this.wallMargin + 14;
    const rightX = w - this.wallMargin - 14;
    const trackW = Math.max(40, rightX - leftX);
    const isThumbActive = this.dragging && this.activePointerY !== null && this.activePointerY >= this.catcherY + 22;
    const pulse = 0.5 + 0.5 * Math.sin(tSec * 4.2);

    ctx.save();
    // プレイ領域と下部サム操作帯の視覚分離バンド
    ctx.fillStyle = "rgba(15, 23, 42, 0.42)";
    ctx.beginPath();
    ctx.roundRect(leftX - 4, trackY - 22, trackW + 8, 44, 22);
    ctx.fill();

    // 光るサムグリップレール
    ctx.fillStyle = "rgba(30, 41, 59, 0.78)";
    ctx.strokeStyle = isThumbActive
      ? "rgba(56, 189, 248, 0.75)"
      : `rgba(125, 211, 252, ${(0.28 + pulse * 0.14).toFixed(2)})`;
    ctx.lineWidth = isThumbActive ? 2 : 1.5;
    ctx.beginPath();
    ctx.roundRect(leftX, trackY - 7, trackW, 14, 7);
    ctx.fill();
    ctx.stroke();

    // 垂直テザービーム（指のサムハンドルから56px上のパドルへ接続）
    const beamTop = this.catcherY + 12;
    const beamBottom = trackY - 13;
    if (beamBottom > beamTop) {
      ctx.save();
      ctx.strokeStyle = isThumbActive ? "rgba(253, 224, 71, 0.55)" : "rgba(56, 189, 248, 0.32)";
      ctx.lineWidth = isThumbActive ? 6 : 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(this.catcherX, beamBottom);
      ctx.lineTo(this.catcherX, beamTop);
      ctx.stroke();

      ctx.setLineDash([4, 5]);
      ctx.lineDashOffset = -(tSec * 36);
      ctx.strokeStyle = isThumbActive ? "#fef08a" : "rgba(224, 242, 254, 0.85)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(this.catcherX, beamBottom);
      ctx.lineTo(this.catcherX, beamTop);
      ctx.stroke();
      ctx.restore();
    }

    // サムグリップハンドル（44px以上の視認性・操作性）
    const handleW = Math.max(54, Math.min(76, Math.round(this.catcherW * 0.72)));
    const handleH = 26;
    const hx = this.catcherX - handleW / 2;
    const hy = trackY - handleH / 2;
    const handleGrad = ctx.createLinearGradient(hx, hy, hx + handleW, hy);
    handleGrad.addColorStop(0, isThumbActive ? "#38bdf8" : "rgba(56, 189, 248, 0.65)");
    handleGrad.addColorStop(0.5, isThumbActive ? "#fde047" : "rgba(125, 211, 252, 0.85)");
    handleGrad.addColorStop(1, isThumbActive ? "#38bdf8" : "rgba(56, 189, 248, 0.65)");

    ctx.fillStyle = handleGrad;
    ctx.strokeStyle = isThumbActive ? "#ffffff" : "rgba(224, 242, 254, 0.75)";
    ctx.lineWidth = isThumbActive ? 2.4 : 1.8;
    ctx.beginPath();
    ctx.roundRect(hx, hy, handleW, handleH, 13);
    ctx.fill();
    ctx.stroke();

    // グリップ縦リブ（3本）
    ctx.strokeStyle = "rgba(15, 23, 42, 0.68)";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    for (const dx of [-8, 0, 8]) {
      ctx.beginPath();
      ctx.moveTo(this.catcherX + dx, trackY - 6);
      ctx.lineTo(this.catcherX + dx, trackY + 6);
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderOrderBar(ctx, w, tSec) {
    const layout = this._getOrderBarLayout(w);
    const shouldHide = this.memoryFadeActive &&
      this.orderBannerTimer <= 0 &&
      this.orderClearTimer <= 0 &&
      this.memoryPeekTimer <= 0;

    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
    ctx.strokeStyle = this.orderClearTimer > 0
      ? "rgba(52, 211, 153, 0.9)"
      : "rgba(125, 211, 252, 0.5)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(layout.pillX, layout.pillY, layout.pillW, layout.pillH, 24);
    ctx.fill();
    ctx.stroke();

    for (let i = 0; i < this.order.length; i++) {
      const x = layout.startX + i * layout.spacing;
      const done = i < this.orderIndex;
      const current = i === this.orderIndex && this.orderClearTimer <= 0;

      if (current) {
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x, layout.cy, 19, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (done) {
        ctx.fillStyle = "#34d399";
        ctx.font = "900 20px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("✓", x, layout.cy + 1);
      } else if (shouldHide) {
        ctx.fillStyle = "rgba(148, 163, 184, 0.78)";
        ctx.font = "900 20px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("?", x, layout.cy + 1);
      } else {
        this._drawSymbolIcon(ctx, this.order[i], x, layout.cy, 13);
      }
    }

    // memoryFade 中の視覚的覗き見ピル（👁️）
    if (layout.showPeekPill) {
      const pulse = shouldHide ? (0.5 + 0.5 * Math.sin(tSec * 4.5)) : 0;
      const isPeeking = this.memoryPeekTimer > 0;
      const r = 17 + (shouldHide ? pulse * 1.5 : 0);

      ctx.fillStyle = isPeeking
        ? "rgba(253, 224, 71, 0.25)"
        : `rgba(56, 189, 248, ${(0.18 + pulse * 0.16).toFixed(2)})`;
      ctx.strokeStyle = isPeeking
        ? "#fde047"
        : `rgba(125, 211, 252, ${(0.55 + pulse * 0.35).toFixed(2)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(layout.peekX, layout.peekY, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = "16px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("👁️", layout.peekX, layout.peekY + 1);
    }

    ctx.restore();
  }

  _renderOrderShowcase(ctx, w, h) {
    const duration = Math.max(0.1, this.orderBannerDuration);
    const progress = Math.max(0, Math.min(1, 1 - this.orderBannerTimer / duration));

    // 終盤（progress >= 0.72）は上部オーダーバーへ向かって滑らかに格納される視線誘導
    let centerY = h * 0.42;
    let scale = 1;
    let boxAlpha = 1;
    if (progress > 0.72) {
      const u = (progress - 0.72) / 0.28;
      const ease = u * u * (3 - 2 * u);
      centerY = h * 0.42 + (36 - h * 0.42) * ease;
      scale = 1 - 0.46 * ease;
      boxAlpha = 1 - 0.85 * ease;
    }

    const spacing = 74;
    const startX = -((this.order.length - 1) * spacing) / 2;
    const boxW = Math.max(138, this.order.length * spacing + 52);

    ctx.save();
    ctx.translate(w / 2, centerY);
    ctx.scale(scale, scale);

    ctx.globalAlpha = boxAlpha;
    ctx.fillStyle = "rgba(15, 23, 42, 0.90)";
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(-boxW / 2, -54, boxW, 108, 28);
    ctx.fill();
    ctx.stroke();

    const n = this.order.length;
    for (let i = 0; i < n; i++) {
      const x = startX + i * spacing;
      const litStart = 0.04 + (i / n) * 0.48;
      const localT = Math.max(0, Math.min(1, (progress - litStart) / 0.22));
      const isLit = progress >= litStart;
      const popScale = isLit ? (1 + 0.22 * Math.sin(localT * Math.PI)) : 0.88;

      ctx.save();
      ctx.translate(x, 6);
      ctx.scale(popScale, popScale);
      ctx.globalAlpha = isLit ? 1 : 0.4;

      if (isLit) {
        const meta = getSymbolMeta(this.order[i]);
        ctx.fillStyle = `${meta.color}28`;
        ctx.beginPath();
        ctx.arc(0, 0, 29, 0, Math.PI * 2);
        ctx.fill();
      }

      this._drawSymbolIcon(ctx, this.order[i], 0, 0, 22);

      // 順番バッジ（1, 2, 3）
      ctx.fillStyle = isLit ? "#fde047" : "#475569";
      ctx.beginPath();
      ctx.arc(-18, -24, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = isLit ? "#0f172a" : "#e2e8f0";
      ctx.font = "900 13px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), -18, -23.5);
      ctx.restore();

      if (i < n - 1) {
        ctx.globalAlpha = isLit ? 0.95 : 0.35;
        ctx.fillStyle = isLit ? "#fde047" : "#94a3b8";
        ctx.font = "900 20px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("▶", x + spacing / 2, 6);
      }
    }
    ctx.restore();
  }

  _renderMissReminder(ctx, w, tSec) {
    const alpha = Math.min(1, this.missReminderTimer / 0.25);
    const bob = Math.sin(tSec * 7) * 3;
    const rx = Math.max(78, Math.min(w - 78, this.catcherX));
    const ry = this.catcherY - 64 + bob;
    const meta = getSymbolMeta(this.missReminderType);

    ctx.save();
    ctx.globalAlpha = alpha * 0.95;
    ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(rx - 66, ry - 20, 132, 40, 20);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#f8fafc";
    ctx.font = "800 13px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("つぎはコレ", rx - 52, ry + 1);

    this._drawSymbolIcon(ctx, this.missReminderType, rx + 40, ry, 11);

    // パドルへの小さな下向き矢印
    ctx.fillStyle = meta.color;
    ctx.beginPath();
    ctx.moveTo(rx - 6, ry + 20);
    ctx.lineTo(rx + 6, ry + 20);
    ctx.lineTo(rx, ry + 27);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _renderTrajectoryGuide(ctx, b, tSec = 0) {
    const magnetFade = (b.magnetProximity || 0) > 0.15
      ? Math.max(0, 1 - (b.magnetProximity - 0.15) / 0.35)
      : 1;
    if (magnetFade <= 0.02) return;

    const sliced = sliceTrajectoryFromBall(b.traj, b.x, b.y, b.guideRatio, 110, this._trajSliceOut);
    const pts = sliced.points;
    if (pts.length < 2) return;

    const isHazard = b.type === HAZARD_TYPE;
    const meta = isHazard ? null : getSymbolMeta(b.type);

    const tracePath = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
    };

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (isHazard) {
      // ハザード：白×朱の短点線（[3, 6]）が進行方向へ流れ、ターゲットの長破線と完全分離
      ctx.setLineDash([3, 6]);
      ctx.lineDashOffset = -(tSec * 62);

      ctx.globalAlpha = 0.55 * magnetFade;
      ctx.strokeStyle = "#fb923c";
      ctx.lineWidth = 5.5;
      tracePath();
      ctx.stroke();

      ctx.globalAlpha = 0.92 * magnetFade;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      tracePath();
      ctx.stroke();
    } else {
      // ターゲット：太長破線（[12, 6]）＋白芯の2層グロー点線が進行方向へ流れる
      ctx.setLineDash([12, 6]);
      ctx.lineDashOffset = -(tSec * 52);

      ctx.globalAlpha = 0.45 * magnetFade;
      ctx.strokeStyle = meta.glow;
      ctx.lineWidth = 8.5;
      tracePath();
      ctx.stroke();

      ctx.globalAlpha = 0.9 * magnetFade;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.6;
      tracePath();
      ctx.stroke();
    }

    // 未来の壁反射点ノード（ハザードは「✕」ノード、ターゲットは菱形パルスノード）
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    const pulse = 1 + 0.2 * Math.sin(tSec * 8);
    if (isHazard) {
      const drawHazardCross = (cx, cy, size) => {
        ctx.lineCap = "round";
        ctx.globalAlpha = 0.95 * magnetFade;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 4.6;
        ctx.beginPath();
        ctx.moveTo(cx - size, cy - size);
        ctx.lineTo(cx + size, cy + size);
        ctx.moveTo(cx + size, cy - size);
        ctx.lineTo(cx - size, cy + size);
        ctx.stroke();

        ctx.strokeStyle = "#fb923c";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(cx - size, cy - size);
        ctx.lineTo(cx + size, cy + size);
        ctx.moveTo(cx + size, cy - size);
        ctx.lineTo(cx - size, cy + size);
        ctx.stroke();
      };

      for (const bp of sliced.bouncePoints) {
        drawHazardCross(bp.x, bp.y, 6.2 * pulse);
      }
      const endPt = pts[pts.length - 1];
      drawHazardCross(endPt.x, endPt.y, 5.5);
    } else {
      for (const bp of sliced.bouncePoints) {
        const outerR = 7.5 * pulse;
        const innerR = 4.2;

        ctx.globalAlpha = 0.42 * magnetFade;
        ctx.fillStyle = meta.color;
        ctx.beginPath();
        ctx.moveTo(bp.x, bp.y - outerR);
        ctx.lineTo(bp.x + outerR, bp.y);
        ctx.lineTo(bp.x, bp.y + outerR);
        ctx.lineTo(bp.x - outerR, bp.y);
        ctx.closePath();
        ctx.fill();

        ctx.globalAlpha = 0.95 * magnetFade;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(bp.x, bp.y - innerR);
        ctx.lineTo(bp.x + innerR, bp.y);
        ctx.lineTo(bp.x, bp.y + innerR);
        ctx.lineTo(bp.x - innerR, bp.y);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 着地ビーコン：skill < 4.5 で連続フェード（オンボーディング時は常時表示）、パドル下 catcherY + 24 に配置
    const skillFade = this.params.skill < 4.5
      ? Math.max(0, Math.min(1, (4.5 - this.params.skill) / 3.0))
      : 0;
    const beaconAlpha = ((this.isOnboarding || this.safetyAssistTimer > 0)
      ? Math.max(0.85, skillFade)
      : skillFade) * magnetFade;

    if (!isHazard && beaconAlpha > 0.02) {
      const bx = b.traj.landingX;
      const by = this.catcherY + 24;
      const beaconPulse = 1 + 0.14 * Math.sin(tSec * 6);

      ctx.globalAlpha = beaconAlpha * 0.45;
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(bx, by, 13 * beaconPulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = beaconAlpha * 0.9;
      ctx.fillStyle = meta.color;
      ctx.beginPath();
      ctx.moveTo(bx, by - 9);
      ctx.lineTo(bx + 6, by + 2);
      ctx.lineTo(bx - 6, by + 2);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  _renderBall(ctx, b, tSec) {
    const isHazard = b.type === HAZARD_TYPE;
    const meta = isHazard ? null : getSymbolMeta(b.type);

    // コメット尾トレイル（直近8〜9座標）
    if (!isHazard && Array.isArray(b.trail) && b.trail.length > 1) {
      ctx.save();
      const len = b.trail.length;
      for (let i = 0; i < len - 1; i++) {
        const pt = b.trail[i];
        const frac = (i + 1) / len;
        ctx.globalAlpha = (b.isSuper ? 0.52 : 0.28) * frac * frac;
        ctx.fillStyle = b.isSuper ? "#fde047" : meta.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, b.radius * (b.isSuper ? 0.25 + 0.52 * frac : 0.18 + 0.35 * frac), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.rot);

    if (isHazard) {
      // トゲトゲおじゃま玉（白×朱の二重ギザ枠＋濃い斜めクロス「✕」で色覚非依存の危険表現）
      ctx.fillStyle = "#334155";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 4.5;
      drawMiniStar(ctx, 0, 0, 8, b.radius + 3.5, b.radius * 0.65);
      ctx.stroke();

      ctx.strokeStyle = "#fb923c";
      ctx.lineWidth = 2.4;
      drawMiniStar(ctx, 0, 0, 8, b.radius + 2.5, b.radius * 0.62);
      ctx.stroke();

      // 濃い斜めクロス「✕」（回転していても明確な禁止・回避シンボル）
      ctx.rotate(-b.rot);
      const xr = b.radius * 0.48;
      ctx.lineCap = "round";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(-xr, -xr);
      ctx.lineTo(xr, xr);
      ctx.moveTo(xr, -xr);
      ctx.lineTo(-xr, xr);
      ctx.stroke();

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-xr, -xr);
      ctx.lineTo(xr, xr);
      ctx.moveTo(xr, -xr);
      ctx.lineTo(-xr, xr);
      ctx.stroke();
    } else {
      if (b.isSuper) {
        // 2回反射覚醒・黄金スーパーオーブ
        const auraR = b.radius + 12 + Math.sin(tSec * 12) * 2.5;
        ctx.fillStyle = "rgba(253, 224, 71, 0.26)";
        ctx.beginPath();
        ctx.arc(0, 0, auraR, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.rotate(tSec * 3.5);
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 2.6;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, b.radius + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.rotate(-tSec * 2.8);
        ctx.strokeStyle = "#fb923c";
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, b.radius + 11, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.fillStyle = `${meta.color}33`;
        ctx.beginPath();
        ctx.arc(0, 0, b.radius + 7 + Math.sin(tSec * 8) * 2, 0, Math.PI * 2);
        ctx.fill();

        // 1回目反射後のチャージ予告リング（高DDAターゲット）
        if ((b.bouncesSoFar || 0) === 1 && this.params.maxBounces >= 2 && b.type === this.order[this.orderIndex]) {
          ctx.strokeStyle = "rgba(125, 211, 252, 0.72)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, b.radius + 5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      ctx.fillStyle = "#0f172a";
      ctx.strokeStyle = b.isSuper ? "#fde047" : meta.color;
      ctx.lineWidth = b.isSuper ? 4 : 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.rotate(-b.rot);
      this._drawSymbolIcon(ctx, b.type, 0, 0, 14);

      if (b.isSuper) {
        ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(-20, -b.radius - 26, 40, 18, 9);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#fde047";
        ctx.font = "900 11px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("★×2", 0, -b.radius - 16.5);
      }
    }
    ctx.restore();
  }

  _drawSymbolIcon(ctx, typeId, x, y, r) {
    const meta = getSymbolMeta(typeId);
    const rimW = Math.max(1.3, Math.min(2.2, r * 0.14));
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = meta.color;
    ctx.strokeStyle = meta.rim || "#0f172a";
    ctx.lineWidth = rimW;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    if (typeId === "star") {
      drawMiniStar(ctx, 0, 0, 5, r * 1.1, r * 0.5);
      ctx.stroke();

      // 中心白ハイライトドット（小サイズでも5芒星と一目で識別）
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(1.6, r * 0.22), 0, Math.PI * 2);
      ctx.fill();
    } else if (typeId === "gem") {
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.1);
      ctx.lineTo(r * 0.9, 0);
      ctx.lineTo(0, r * 1.1);
      ctx.lineTo(-r * 0.9, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 中央十字ファセット線（moon と色相が近接する P型/D型でも形状・模様で即時識別）
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = Math.max(1.1, r * 0.11);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.72);
      ctx.lineTo(0, r * 0.72);
      ctx.moveTo(-r * 0.56, 0);
      ctx.lineTo(r * 0.56, 0);
      ctx.stroke();

      ctx.strokeStyle = "rgba(15, 23, 42, 0.45)";
      ctx.lineWidth = Math.max(0.9, r * 0.08);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.44);
      ctx.lineTo(r * 0.36, 0);
      ctx.lineTo(0, r * 0.44);
      ctx.lineTo(-r * 0.36, 0);
      ctx.closePath();
      ctx.stroke();
    } else {
      // 三日月（外枠＋内側リムハイライトで C字型シルエットを強調）
      ctx.beginPath();
      ctx.arc(0, 0, r, 0.28 * Math.PI, 1.72 * Math.PI);
      ctx.arc(r * 0.42, 0, r * 0.72, 1.65 * Math.PI, 0.35 * Math.PI, true);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = Math.max(1.1, r * 0.12);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.76, 0.55 * Math.PI, 1.45 * Math.PI);
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderMagnetField(ctx, tSec) {
    const magnetCfg = getMagnetAssistConfig(
      this.params.skill,
      this.isOnboarding,
      this.safetyAssistTimer > 0
    );
    if (magnetCfg.strength <= 0.02 || this.orderBannerTimer > 0 || this.orderClearTimer > 0) return;

    const nextType = this.order[this.orderIndex];
    if (!nextType) return;
    const meta = getSymbolMeta(nextType);

    let activeBall = null;
    let activeProx = 0;
    for (const b of this.balls) {
      if ((b.magnetProximity || 0) > activeProx) {
        activeProx = b.magnetProximity;
        activeBall = b;
      }
    }

    const domeR = Math.min(
      this.catcherW * 0.5 + magnetCfg.rangeXPad * 0.65,
      magnetCfg.rangeY * 0.92
    );
    const pulse = 0.5 + 0.5 * Math.sin(tSec * (activeProx > 0 ? 11 : 4.5));
    const cx = this.catcherX;
    const cy = this.catcherY - 2;

    ctx.save();
    // 磁場ドームの柔らかな塗り
    ctx.globalAlpha = 0.07 + magnetCfg.strength * 0.07 + activeProx * 0.14;
    ctx.fillStyle = meta.color;
    ctx.beginPath();
    ctx.arc(cx, cy, domeR, Math.PI, 0);
    ctx.closePath();
    ctx.fill();

    // 脈動する半透明ドームアーク
    ctx.globalAlpha = 0.25 + magnetCfg.strength * 0.24 + activeProx * 0.42 + pulse * 0.08;
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 2.2 + activeProx * 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy, domeR + pulse * 2.5, Math.PI * 1.06, -Math.PI * 0.06);
    ctx.stroke();

    // 内側の吸引リップルアーク
    const innerPhase = (tSec * (activeProx > 0 ? 1.8 : 0.9)) % 1;
    const innerR = domeR * (0.92 - 0.52 * innerPhase);
    ctx.globalAlpha = (1 - innerPhase) * (0.22 + magnetCfg.strength * 0.18 + activeProx * 0.35);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(12, innerR), Math.PI * 1.12, -Math.PI * 0.12);
    ctx.stroke();

    // 正解玉が磁場内に入った瞬間、玉とキャッチャーを繋ぐ2本線のトラクターライン＆光粒を描画
    if (activeBall && activeProx > 0) {
      const targetY = this.catcherY - 8;
      for (const offset of [-1, 1]) {
        const bx = activeBall.x + offset * 4;
        const by = activeBall.y;
        const tx = cx + offset * 10;
        const ty = targetY;

        ctx.globalAlpha = 0.28 + 0.36 * activeProx;
        ctx.strokeStyle = meta.glow;
        ctx.lineWidth = 5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(tx, ty);
        ctx.stroke();

        ctx.globalAlpha = 0.60 + 0.38 * activeProx;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }

      // 玉からキャッチャーへ吸い込まれる光粒ドット
      for (let k = 0; k < 3; k++) {
        const u = (tSec * 2.6 + k / 3) % 1;
        const px = activeBall.x + (cx - activeBall.x) * u;
        const py = activeBall.y + (targetY - activeBall.y) * u;
        ctx.globalAlpha = (1 - u * 0.4) * (0.55 + 0.45 * activeProx);
        ctx.fillStyle = meta.color;
        ctx.beginPath();
        ctx.arc(px, py, 3.2 - u * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  _renderCatcher(ctx) {
    const sx = 1 + this.catcherSquash * 0.16;
    const sy = 1 - this.catcherSquash * 0.18;
    const w = this.catcherW;
    const h = 22;

    ctx.save();
    ctx.translate(this.catcherX, this.catcherY);
    ctx.scale(sx, sy);

    // 受け皿グロー（グラデーションキャッシュ＋2パス外枠発光でshadowBlur撤廃）
    let pg = this._paddleGradCache;
    if (!pg || pg.ctx !== ctx || pg.w !== w) {
      const grad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
      grad.addColorStop(0, "#38bdf8");
      grad.addColorStop(0.5, "#fde047");
      grad.addColorStop(1, "#38bdf8");
      pg = { ctx, w, grad };
      this._paddleGradCache = pg;
    }

    ctx.fillStyle = "rgba(56, 189, 248, 0.24)";
    ctx.beginPath();
    ctx.roundRect(-w / 2 - 4, -h / 2 - 4, w + 8, h + 8, 15);
    ctx.fill();

    ctx.fillStyle = pg.grad;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 12);
    ctx.fill();

    // 上縁のハイライト
    ctx.fillStyle = "#ffffff";
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.roundRect(-w * 0.36, -h / 2 + 3, w * 0.72, 5, 4);
    ctx.fill();

    // memoryFade 非発動時（Stage 1・2 や低DDA時）はパドル中央に次にキャッチすべきシンボルを小さく補助表示
    if (!this.memoryFadeActive && this.order[this.orderIndex]) {
      ctx.globalAlpha = 0.92;
      this._drawSymbolIcon(ctx, this.order[this.orderIndex], 0, 0, 8);
    }
    ctx.restore();
  }

  _renderAboveFingerEcho(ctx, tSec = 0) {
    const echoY = Math.max(96, this.activePointerY - 58);
    const x = this.catcherX;
    const w = this.catcherW;
    const h = 22;
    const pulse = 0.5 + 0.5 * Math.sin(tSec * 8);

    ctx.save();
    // 物理パドル（catcherY）と指上エコー（echoY）を結ぶ垂直アラインライン
    const lineBottom = Math.max(this.catcherY, this.activePointerY);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x, echoY + h / 2 + 2);
    ctx.lineTo(x, lineBottom);
    ctx.stroke();

    ctx.setLineDash([4, 4]);
    ctx.lineDashOffset = -(tSec * 30);
    ctx.strokeStyle = "rgba(253, 224, 71, 0.92)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, echoY + h / 2 + 2);
    ctx.lineTo(x, lineBottom);
    ctx.stroke();
    ctx.setLineDash([]);

    // 物理キャッチ平面のアンカー菱形
    ctx.fillStyle = "rgba(253, 224, 71, 0.9)";
    ctx.beginPath();
    ctx.moveTo(x, this.catcherY - 5);
    ctx.lineTo(x + 5, this.catcherY);
    ctx.lineTo(x, this.catcherY + 5);
    ctx.lineTo(x - 5, this.catcherY);
    ctx.closePath();
    ctx.fill();

    // 指の少し上オフセットのエコーパドル（半透明高輝度＋2パス発光でshadowBlur撤廃）
    ctx.translate(x, echoY);
    const echoAlpha = 0.78 + pulse * 0.14;
    let eg = this._echoGradCache;
    if (!eg || eg.ctx !== ctx || eg.w !== w) {
      const grad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
      grad.addColorStop(0, "rgba(56, 189, 248, 0.85)");
      grad.addColorStop(0.5, "rgba(253, 224, 71, 0.92)");
      grad.addColorStop(1, "rgba(56, 189, 248, 0.85)");
      eg = { ctx, w, grad };
      this._echoGradCache = eg;
    }

    ctx.globalAlpha = echoAlpha * 0.25;
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.roundRect(-w / 2 - 4, -h / 2 - 4, w + 8, h + 8, 15);
    ctx.fill();

    ctx.globalAlpha = echoAlpha;
    ctx.fillStyle = eg.grad;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "rgba(255, 255, 255, 0.65)";
    ctx.beginPath();
    ctx.roundRect(-w * 0.34, -h / 2 + 3, w * 0.68, 4, 3);
    ctx.fill();

    // ターゲットシンボル投影（memoryFade 非発動時または覗き見中）
    if ((!this.memoryFadeActive || this.memoryPeekTimer > 0) && this.order[this.orderIndex]) {
      ctx.globalAlpha = 0.96;
      this._drawSymbolIcon(ctx, this.order[this.orderIndex], 0, 0, 9);
    }
    ctx.restore();
  }

  _renderSlideGuide(ctx, targetX, y, tSec) {
    const dist = Math.abs(targetX - this.catcherX);
    const arrivedThreshold = this.catcherW * 0.28;
    const arrived = dist <= arrivedThreshold;

    if (arrived) {
      const checkY = y + 24;
      const pulse = 1 + 0.12 * Math.sin(tSec * 7);
      ctx.save();
      ctx.strokeStyle = "rgba(52, 211, 153, 0.92)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(targetX, checkY, 15 * pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
      ctx.beginPath();
      ctx.arc(targetX, checkY, 11, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#34d399";
      ctx.font = "900 14px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("✓", targetX, checkY + 0.5);
      ctx.restore();
      return;
    }

    const fadeZone = this.catcherW * 0.40;
    const fadeAlpha = dist < fadeZone
      ? Math.max(0, Math.min(1, (dist - arrivedThreshold) / (fadeZone - arrivedThreshold)))
      : 1;
    const t = 0.5 + 0.5 * Math.sin(tSec * 3.8);
    const guideX = this.catcherX + (targetX - this.catcherX) * t;
    const guideY = y + 56;
    ctx.save();
    ctx.globalAlpha = fadeAlpha;
    ctx.strokeStyle = "rgba(253, 224, 71, 0.5)";
    ctx.lineWidth = 3;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(this.catcherX, guideY);
    ctx.lineTo(targetX, guideY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = "34px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("👆", guideX, guideY + 4);
    ctx.restore();
  }

  _renderFirstHazardAvoidHint(ctx, w, b, tSec) {
    const landingX = b.traj?.landingX ?? b.x;
    const dangerRadius = this.catcherW * 0.72 + b.radius;
    if (Math.abs(landingX - this.catcherX) > dangerRadius && Math.abs(b.x - this.catcherX) > dangerRadius) {
      return;
    }

    const half = this.catcherW / 2 + this.wallMargin;
    const leftRoom = landingX - half;
    const rightRoom = (w - half) - landingX;
    const dodgeMargin = this.catcherW * 0.75 + b.radius;
    let safeDir;
    if (this.catcherX < landingX && leftRoom >= dodgeMargin) {
      safeDir = -1;
    } else if (this.catcherX > landingX && rightRoom >= dodgeMargin) {
      safeDir = 1;
    } else {
      safeDir = leftRoom >= rightRoom ? -1 : 1;
    }

    const blink = 0.45 + 0.55 * Math.abs(Math.sin(tSec * 11));
    const slide = Math.sin(tSec * 8) * 6 * safeDir;
    const arrow = safeDir < 0 ? "⬅" : "➡";

    ctx.save();
    // 着地危険ゾーンの点滅警告リング
    ctx.strokeStyle = `rgba(251, 146, 60, ${blink.toFixed(2)})`;
    ctx.lineWidth = 3.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(landingX, this.catcherY, this.catcherW * 0.44 + 4 * blink, 0, Math.PI * 2);
    ctx.stroke();

    // おじゃま玉外周の点滅警告リング
    ctx.strokeStyle = `rgba(253, 224, 71, ${blink.toFixed(2)})`;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius + 9 + 3 * blink, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 安全側への回避矢印（パドル横＋下部サムトラック）
    const padArrowX = Math.max(26, Math.min(w - 26, this.catcherX + safeDir * (this.catcherW * 0.5 + 24) + slide));
    ctx.font = "900 26px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(15, 23, 42, 0.7)";
    ctx.fillText(arrow, padArrowX, this.catcherY - 0.5);
    ctx.fillStyle = "#fde047";
    ctx.fillText(arrow, padArrowX, this.catcherY - 2);

    const trackArrowX = Math.max(26, Math.min(w - 26, this.catcherX + safeDir * 44 + slide));
    ctx.font = "900 22px system-ui, sans-serif";
    ctx.fillStyle = "rgba(15, 23, 42, 0.7)";
    ctx.fillText(arrow, trackArrowX, this.catcherY + 57.5);
    ctx.fillStyle = "#fde047";
    ctx.fillText(arrow, trackArrowX, this.catcherY + 56);
    ctx.restore();
  }
}
