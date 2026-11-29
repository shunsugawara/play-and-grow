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
  evaluateBallPass
} from "./orbitCatchLogic.js";

const TOTAL_ORDERS = 5;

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

    this.ordersCompleted = 0;
    this.orderStage = 1;
    this.sessionHits = 0;
    this.sessionAttempts = 0;
    this.combo = 0;
    this.bestCombo = 0;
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

    // マルチタッチ耐性ポインター＆ハイブリッドドラッグ状態
    this.dragging = false;
    this.activePointerId = null;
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

  _computeLayout(w, h) {
    this.catcherY = Math.max(150, h - 78);
    this.catcherW = Math.max(76, Math.round(w * this.params.catcherWidthRatio));
    if (!this._layoutInitialized) {
      this._layoutInitialized = true;
      this.catcherX = w / 2;
      this.catcherTargetX = w / 2;
    } else {
      this.catcherX = this._clampCatcherX(this.catcherX, w);
      this.catcherTargetX = this._clampCatcherX(this.catcherTargetX, w);
    }
    if (this.balls && this.balls.length > 0) {
      const bounds = { left: this.wallMargin + 22, right: w - this.wallMargin - 22 };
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
    const half = this.catcherW / 2 + this.wallMargin;
    return Math.max(half, Math.min(w - half, x));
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
    window.removeEventListener("pointerup", this._onPointerUp);
    window.removeEventListener("pointercancel", this._onPointerCancel);
    this.loop.destroy();
  }

  _startOrder(first = false) {
    const profile = this.storage.getActiveProfile();
    this.params = getOrbitCatchParams(profile.games.orbitCatch.skill);
    this._computeLayout(this.loop.width, this.loop.height);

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

  _handlePointerDown(e) {
    if (this.destroyed || this.done) return;
    e.preventDefault();
    this.synth.unlock();
    const rect = this.canvas.getBoundingClientRect();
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

    const isDirectGrab =
      Math.abs(x - this.catcherX) <= this.catcherW * 0.65 &&
      Math.abs(y - this.catcherY) <= 56;

    this.dragging = true;
    this.dragMode = isDirectGrab ? "direct" : "relative";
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
    const pointerId = e.pointerId ?? 0;
    if (this.destroyed || this.done || !this.dragging || pointerId !== this.activePointerId) return;
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const dx = x - this.lastPointerX;
    const dy = y - this.lastPointerY;
    this.dragTotalDist += Math.hypot(dx, dy);
    this.lastPointerX = x;
    this.lastPointerY = y;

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

    const rect = this.canvas.getBoundingClientRect();
    const x = (typeof e.clientX === "number" ? e.clientX - rect.left : this.lastPointerX);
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

    const desiredBounces = this.isOnboarding
      ? 1
      : Math.floor(Math.random() * (this.params.maxBounces + 1));

    const speed = this.isOnboarding ? this.params.ballSpeed * 0.72 : this.params.ballSpeed;
    const vel = createLaunchVelocity(startX, startY, this.catcherY, bounds, speed, desiredBounces);
    const traj = computeTrajectory(startX, startY, vel.vx, vel.vy, bounds, this.catcherY);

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
      guideRatio: (this.isOnboarding || this.safetyAssistTimer > 0) ? 1.0 : this.params.guideRatio
    });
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
        this.wallFlashLeft = 1;
        this.fx.burst(bounds.left, b.y, { count: 7, colors: ["#38bdf8", "#ffffff"], speed: 120, size: 3.5, gravity: 40 });
        this.synth.playBounce();
      } else if (b.x >= bounds.right && b.vx > 0) {
        b.x = bounds.right - (b.x - bounds.right);
        b.vx = -b.vx;
        this.wallFlashRight = 1;
        this.fx.burst(bounds.right, b.y, { count: 7, colors: ["#38bdf8", "#ffffff"], speed: 120, size: 3.5, gravity: 40 });
        this.synth.playBounce();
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
          this.sessionHits += 1;
          this.combo += 1;
          this.bestCombo = Math.max(this.bestCombo, this.combo);
          this.catcherSquash = 1;
          this.missReminderTimer = 0;

          const meta = getSymbolMeta(b.type);
          this.loop.triggerHitStop(0.035);
          this.fx.burst(this.catcherX, this.catcherY - 6, {
            count: 18,
            colors: [meta.color, "#ffffff", "#34d399"],
            speed: 220
          });
          this.fx.ring(this.catcherX, this.catcherY, { color: meta.color, startR: 16, endR: 92 });
          this.fx.floatSymbol(this.catcherX, this.catcherY - 36, "★", meta.color, 1.25);
          this.synth.playCatch(this.combo);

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
              this.fx.floatSymbol(this.catcherX, this.catcherY - 62, "CLEAR! ★", "#fde047", 1.15);
            }
          } else {
            this._emitProgress();
          }
        } else {
          // 邪魔玉・順番違いをキャッチしてしまった（優しいフィードバック＋リマインドゴースト）
          this.combo = 0;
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
    if (this.onComplete) {
      this.onComplete({
        starsEarned: Math.max(1, Math.min(3, Math.ceil(this.starsEarned / 2))),
        accuracyPct,
        bestCombo: this.bestCombo,
        skill: this.storage.getActiveProfile().games.orbitCatch.skill
      });
    }
  }

  _render(ctx, w, h, now) {
    const tSec = now / 1000;

    // 深宇宙背景
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#081229");
    grad.addColorStop(1, "#0f1e42");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    this.fx.applyShake(ctx);

    // 星屑
    for (const s of this.bgStars) {
      const a = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin(tSec * 2 + s.phase));
      ctx.fillStyle = `rgba(226, 232, 240, ${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 左右エネルギー反射壁
    this._renderEnergyWalls(ctx, w, h);

    // 下部スライダートラック（控えめな操作帯）
    this._renderSliderTrack(ctx, w);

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
    }

    // 光のキャッチャー（パドル）
    this._renderCatcher(ctx);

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

    ctx.fillStyle = `rgba(56, 189, 248, ${leftAlpha.toFixed(2)})`;
    ctx.fillRect(this.wallMargin - 4, 68, 6, h - 130);

    ctx.fillStyle = `rgba(56, 189, 248, ${rightAlpha.toFixed(2)})`;
    ctx.fillRect(w - this.wallMargin - 2, 68, 6, h - 130);
  }

  _renderSliderTrack(ctx, w) {
    const trackY = this.catcherY + 30;
    const leftX = this.wallMargin + 16;
    const rightX = w - this.wallMargin - 16;
    const trackW = Math.max(40, rightX - leftX);

    ctx.save();
    ctx.fillStyle = "rgba(148, 163, 184, 0.14)";
    ctx.strokeStyle = "rgba(125, 211, 252, 0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(leftX, trackY - 3, trackW, 6, 3);
    ctx.fill();
    ctx.stroke();

    // 現在パドル位置に連動する控えめなスライダーノブ
    ctx.fillStyle = "rgba(125, 211, 252, 0.42)";
    ctx.beginPath();
    ctx.roundRect(this.catcherX - 18, trackY - 3, 36, 6, 3);
    ctx.fill();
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
    const sliced = sliceTrajectoryFromBall(b.traj, b.x, b.y, b.guideRatio, 110);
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
      // ハザード：赤警告色の短い破線が進行方向へ流れる
      ctx.setLineDash([5, 7]);
      ctx.lineDashOffset = -(tSec * 58);

      ctx.strokeStyle = "rgba(251, 113, 133, 0.34)";
      ctx.lineWidth = 7;
      tracePath();
      ctx.stroke();

      ctx.strokeStyle = "rgba(254, 205, 211, 0.85)";
      ctx.lineWidth = 2.4;
      tracePath();
      ctx.stroke();
    } else {
      // ターゲット：シンボル発光色＋白芯の2層グロー点線が進行方向へ流れる
      ctx.setLineDash([9, 8]);
      ctx.lineDashOffset = -(tSec * 52);

      ctx.globalAlpha = 0.42;
      ctx.strokeStyle = meta.glow;
      ctx.lineWidth = 8;
      tracePath();
      ctx.stroke();

      ctx.globalAlpha = 0.88;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.4;
      tracePath();
      ctx.stroke();
    }

    // 未来の壁反射点に光る菱形パルスノードを表示
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    const pulse = 1 + 0.2 * Math.sin(tSec * 8);
    for (const bp of sliced.bouncePoints) {
      const outerR = 7.5 * pulse;
      const innerR = 4.2;

      ctx.globalAlpha = 0.42;
      ctx.fillStyle = isHazard ? "#fb7185" : meta.color;
      ctx.beginPath();
      ctx.moveTo(bp.x, bp.y - outerR);
      ctx.lineTo(bp.x + outerR, bp.y);
      ctx.lineTo(bp.x, bp.y + outerR);
      ctx.lineTo(bp.x - outerR, bp.y);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = 0.95;
      ctx.fillStyle = isHazard ? "#fecdd3" : "#ffffff";
      ctx.beginPath();
      ctx.moveTo(bp.x, bp.y - innerR);
      ctx.lineTo(bp.x + innerR, bp.y);
      ctx.lineTo(bp.x, bp.y + innerR);
      ctx.lineTo(bp.x - innerR, bp.y);
      ctx.closePath();
      ctx.fill();
    }

    // 着地ビーコン：skill < 4.5 で連続フェード（オンボーディング時は常時表示）、パドル下 catcherY + 26 に配置
    const skillFade = this.params.skill < 4.5
      ? Math.max(0, Math.min(1, (4.5 - this.params.skill) / 3.0))
      : 0;
    const beaconAlpha = (this.isOnboarding || this.safetyAssistTimer > 0)
      ? Math.max(0.85, skillFade)
      : skillFade;

    if (!isHazard && beaconAlpha > 0.02) {
      const bx = b.traj.landingX;
      const by = this.catcherY + 26;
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
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.rot);

    if (b.type === HAZARD_TYPE) {
      // トゲトゲおじゃま玉（視覚的に一目で避けるべきとわかる）
      ctx.fillStyle = "#475569";
      ctx.strokeStyle = "#fb7185";
      ctx.lineWidth = 3;
      drawMiniStar(ctx, 0, 0, 8, b.radius + 3, b.radius * 0.65);
      ctx.stroke();
      ctx.fillStyle = "#fb7185";
      ctx.beginPath();
      ctx.arc(-6, -2, 3, 0, Math.PI * 2);
      ctx.arc(6, -2, 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const meta = getSymbolMeta(b.type);
      ctx.fillStyle = `${meta.color}33`;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius + 7 + Math.sin(tSec * 8) * 2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#0f172a";
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.rotate(-b.rot);
      this._drawSymbolIcon(ctx, b.type, 0, 0, 14);
    }
    ctx.restore();
  }

  _drawSymbolIcon(ctx, typeId, x, y, r) {
    const meta = getSymbolMeta(typeId);
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = meta.color;

    if (typeId === "star") {
      drawMiniStar(ctx, 0, 0, 5, r * 1.1, r * 0.5);
    } else if (typeId === "gem") {
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.1);
      ctx.lineTo(r * 0.9, 0);
      ctx.lineTo(0, r * 1.1);
      ctx.lineTo(-r * 0.9, 0);
      ctx.closePath();
      ctx.fill();
    } else {
      // 三日月
      ctx.beginPath();
      ctx.arc(0, 0, r, 0.25 * Math.PI, 1.75 * Math.PI);
      ctx.arc(r * 0.45, 0, r * 0.78, 1.65 * Math.PI, 0.35 * Math.PI, true);
      ctx.closePath();
      ctx.fill();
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

    // 受け皿グロー
    const grad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    grad.addColorStop(0, "#38bdf8");
    grad.addColorStop(0.5, "#fde047");
    grad.addColorStop(1, "#38bdf8");

    ctx.fillStyle = grad;
    ctx.shadowColor = "#38bdf8";
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 12);
    ctx.fill();

    // 上縁のハイライト
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffffff";
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.roundRect(-w * 0.36, -h / 2 + 3, w * 0.72, 5, 4);
    ctx.fill();

    // memoryFade 非発動時（Stage 1・2 や低DDA時）はパドル中央に次にキャッチすべきシンボルを小さく補助表示
    if (!this.memoryFadeActive && this.order[this.orderIndex]) {
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.92;
      this._drawSymbolIcon(ctx, this.order[this.orderIndex], 0, 0, 8);
    }
    ctx.restore();
  }

  _renderSlideGuide(ctx, targetX, y, tSec) {
    const t = 0.5 + 0.5 * Math.sin(tSec * 3.8);
    const guideX = this.catcherX + (targetX - this.catcherX) * t;
    ctx.save();
    ctx.strokeStyle = "rgba(253, 224, 71, 0.5)";
    ctx.lineWidth = 3;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(this.catcherX, y + 32);
    ctx.lineTo(targetX, y + 32);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = "34px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("👆", guideX, y + 38);
    ctx.restore();
  }
}
