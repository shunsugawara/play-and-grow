/**
 * Game 3: OrbitCatch（軌道予測 × 順序記憶キャッチ）Canvas エンジン
 * 壁反射軌道・点線ガイド・順序記憶オーブ・スムーズドラッグキャッチャー・オンボーディング完備。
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
    this.memoryPeekTimer = 0;

    // フィールド＆キャッチャー
    this.wallMargin = 18;
    this.catcherY = 500;
    this.catcherW = 92;
    this.catcherX = 180;
    this.catcherTargetX = 180;
    this.catcherSquash = 0;

    this.wallFlashLeft = 0;
    this.wallFlashRight = 0;

    // アクティブな玉（1〜2個をテンポよく発射）
    this.balls = [];
    this.spawnTimer = 0;
    this.ballsLaunchedInOrder = 0;
    this.isOnboarding = true;

    this.dragging = false;
    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);

    this.canvas.addEventListener("pointerdown", this._onPointerDown);
    this.canvas.addEventListener("pointermove", this._onPointerMove);
    window.addEventListener("pointerup", this._onPointerUp);

    this.loop = new GameLoop(canvas, {
      onUpdate: (dt, now) => this._update(dt, now),
      onRender: (ctx, w, h, now) => this._render(ctx, w, h, now),
      onResize: (w, h) => this._computeLayout(w, h)
    });
  }

  _computeLayout(w, h) {
    this.catcherY = h - 78;
    this.catcherW = Math.max(76, Math.round(w * this.params.catcherWidthRatio));
    if (this.catcherX === 180) {
      this.catcherX = w / 2;
      this.catcherTargetX = w / 2;
    } else {
      this.catcherX = this._clampCatcherX(this.catcherX, w);
      this.catcherTargetX = this._clampCatcherX(this.catcherTargetX, w);
    }
  }

  _clampCatcherX(x, w = this.loop.width) {
    const half = this.catcherW / 2 + this.wallMargin;
    return Math.max(half, Math.min(w - half, x));
  }

  start() {
    this._startOrder(true);
    this.loop.start();
  }

  destroy() {
    this.destroyed = true;
    this.timers.forEach((id) => clearTimeout(id));
    this.timers.length = 0;
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    this.canvas.removeEventListener("pointermove", this._onPointerMove);
    window.removeEventListener("pointerup", this._onPointerUp);
    this.loop.destroy();
  }

  _startOrder(first = false) {
    const profile = this.storage.getActiveProfile();
    this.params = getOrbitCatchParams(profile.games.orbitCatch.skill);
    this._computeLayout(this.loop.width, this.loop.height);

    this.isOnboarding = first;
    const len = first ? 1 : this.params.orderLength;
    this.order = createOrder(len);
    this.orderIndex = 0;
    this.orderBannerTimer = first ? 1.1 : 1.35;
    this.memoryPeekTimer = 0;
    this.balls = [];
    this.ballsLaunchedInOrder = 0;
    this.spawnTimer = 0.6;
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

  _handlePointerDown(e) {
    e.preventDefault();
    this.synth.unlock();
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // 上部オーダーオーブをタップすると記憶を一瞬覗き見できる優しい救済
    if (y < 68) {
      this.memoryPeekTimer = 1.4;
      this.synth.playTap();
      return;
    }

    this.dragging = true;
    try {
      this.canvas.setPointerCapture?.(e.pointerId);
    } catch (_) {}
    this.catcherTargetX = this._clampCatcherX(x);
  }

  _handlePointerMove(e) {
    if (!this.dragging) return;
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    this.catcherTargetX = this._clampCatcherX(x);
  }

  _handlePointerUp() {
    this.dragging = false;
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
        // 順番違いのダミーシンボル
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
      guideRatio: this.isOnboarding ? 1.0 : this.params.guideRatio
    });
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

    if (this.done) return;

    if (this.orderBannerTimer > 0) {
      this.orderBannerTimer = Math.max(0, this.orderBannerTimer - dt);
      return;
    }

    // 玉の発射管理（画面上の玉は最大1個＝5歳・7歳が集中して軌道予測しやすい設計）
    if (this.balls.length === 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this._spawnBall();
        this.spawnTimer = 0.55;
      }
    }

    const bounds = { left: this.wallMargin + 22, right: this.loop.width - this.wallMargin - 22 };

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.rot += dt * 3.2;

      // 左右エネルギー壁の反射
      if (b.x <= bounds.left && b.vx < 0) {
        b.x = bounds.left;
        b.vx = -b.vx;
        this.wallFlashLeft = 1;
        this.fx.burst(bounds.left, b.y, { count: 7, colors: ["#38bdf8", "#ffffff"], speed: 120, size: 3.5, gravity: 40 });
        this.synth.playBounce();
      } else if (b.x >= bounds.right && b.vx > 0) {
        b.x = bounds.right;
        b.vx = -b.vx;
        this.wallFlashRight = 1;
        this.fx.burst(bounds.right, b.y, { count: 7, colors: ["#38bdf8", "#ffffff"], speed: 120, size: 3.5, gravity: 40 });
        this.synth.playBounce();
      }

      // キャッチャー衝突判定
      const inY = b.y + b.radius >= this.catcherY - 14 && b.y - b.radius <= this.catcherY + 18;
      const inX = Math.abs(b.x - this.catcherX) <= this.catcherW / 2 + b.radius * 0.72;

      if (inY && inX) {
        const res = evaluateBallCatch(b.type, this.order, this.orderIndex);
        const reactionMs = performance.now() - b.spawnTime;
        this.balls.splice(i, 1);
        this.sessionAttempts += 1;

        if (res.outcome === "hit") {
          this.sessionHits += 1;
          this.combo += 1;
          this.bestCombo = Math.max(this.bestCombo, this.combo);
          this.catcherSquash = 1;
          this.isOnboarding = false;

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

          this.storage.recordAttempt("orbitCatch", {
            success: true,
            reactionMs,
            targetMs: this.params.targetReactionMs
          });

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
              this._startOrder(false);
            }
          } else {
            this._emitProgress();
          }
        } else {
          // 邪魔玉・順番違いをキャッチしてしまった（優しいフィードバック）
          this.combo = 0;
          this.catcherSquash = -0.6;
          this.fx.shake(5, 0.16);
          this.fx.ring(this.catcherX, this.catcherY, { color: "#fb7185", startR: 12, endR: 66 });
          this.synth.playGentleMiss();
          this.memoryPeekTimer = 1.6; // 忘れていた可能性があるので優しくオーダーを再表示

          this.storage.recordAttempt("orbitCatch", {
            success: false,
            reactionMs,
            targetMs: this.params.targetReactionMs
          });
          this._emitProgress();
        }
        continue;
      }

      // 下端を通過
      if (b.y > this.loop.height + 30) {
        const passRes = evaluateBallPass(b.type, this.order, this.orderIndex);
        this.balls.splice(i, 1);

        if (passRes.outcome === "avoided") {
          // 邪魔玉を上手に避けた！
          this.fx.floatSymbol(this.catcherX, this.catcherY - 30, "✦", "#34d399", 0.9);
          this.synth.playTap();
        } else {
          // 必要な玉を落とした
          this.combo = 0;
          this.sessionAttempts += 1;
          this.fx.shake(3.5, 0.12);
          this.synth.playGentleMiss();
          this.storage.recordAttempt("orbitCatch", {
            success: false,
            reactionMs: this.params.targetReactionMs * 1.2,
            targetMs: this.params.targetReactionMs
          });
          this._emitProgress();
        }
      }
    }
  }

  _finishSession() {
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

    // 上部おたからオーダーバー
    this._renderOrderBar(ctx, w);

    // 玉＆予測点線軌道
    for (const b of this.balls) {
      this._renderTrajectoryGuide(ctx, b);
      this._renderBall(ctx, b, tSec);

      // オンボーディング時は着地点に左右スライド指ガイドを表示
      if (this.isOnboarding) {
        this._renderSlideGuide(ctx, b.traj.landingX, this.catcherY, tSec);
      }
    }

    // 光のキャッチャー（パドル）
    this._renderCatcher(ctx);

    // ラウンド開始時の大きなオーダーお披露目フラッシュ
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

  _renderOrderBar(ctx, w) {
    const cy = 36;
    const spacing = 48;
    const startX = w / 2 - ((this.order.length - 1) * spacing) / 2;
    const shouldHide = this.params.memoryFade &&
      this.orderBannerTimer <= 0 &&
      this.memoryPeekTimer <= 0 &&
      !this.isOnboarding;

    ctx.save();
    const pillW = Math.max(82, this.order.length * spacing + 28);
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.strokeStyle = "rgba(125, 211, 252, 0.45)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(w / 2 - pillW / 2, 12, pillW, 48, 24);
    ctx.fill();
    ctx.stroke();

    for (let i = 0; i < this.order.length; i++) {
      const x = startX + i * spacing;
      const done = i < this.orderIndex;
      const current = i === this.orderIndex;

      if (current) {
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x, cy, 19, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (done) {
        ctx.fillStyle = "#34d399";
        ctx.font = "900 20px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("✓", x, cy + 1);
      } else if (shouldHide) {
        ctx.fillStyle = "rgba(148, 163, 184, 0.7)";
        ctx.font = "900 20px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("?", x, cy + 1);
      } else {
        this._drawSymbolIcon(ctx, this.order[i], x, cy, 13);
      }
    }
    ctx.restore();
  }

  _renderOrderShowcase(ctx, w, h) {
    const cy = h * 0.42;
    const spacing = 74;
    const startX = w / 2 - ((this.order.length - 1) * spacing) / 2;

    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 3.5;
    const boxW = Math.max(130, this.order.length * spacing + 46);
    ctx.beginPath();
    ctx.roundRect(w / 2 - boxW / 2, cy - 48, boxW, 96, 28);
    ctx.fill();
    ctx.stroke();

    for (let i = 0; i < this.order.length; i++) {
      const x = startX + i * spacing;
      this._drawSymbolIcon(ctx, this.order[i], x, cy, 24);
      if (i < this.order.length - 1) {
        ctx.fillStyle = "#94a3b8";
        ctx.font = "900 20px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("▶", x + spacing / 2, cy);
      }
    }
    ctx.restore();
  }

  _renderTrajectoryGuide(ctx, b) {
    const pts = b.traj.points;
    if (pts.length < 2) return;

    // 軌道の全長を計算し、guideRatio 分だけ光る点線を描画
    let totalLen = 0;
    const segLens = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const d = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      segLens.push(d);
      totalLen += d;
    }

    const drawLen = totalLen * b.guideRatio;
    let remaining = drawLen;

    ctx.save();
    ctx.strokeStyle = b.type === HAZARD_TYPE
      ? "rgba(251, 113, 133, 0.35)"
      : "rgba(125, 211, 252, 0.48)";
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 8]);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);

    for (let i = 0; i < segLens.length && remaining > 0; i++) {
      const seg = segLens[i];
      if (remaining >= seg) {
        ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
        remaining -= seg;
      } else {
        const ratio = remaining / seg;
        const nx = pts[i].x + (pts[i + 1].x - pts[i].x) * ratio;
        const ny = pts[i].y + (pts[i + 1].y - pts[i].y) * ratio;
        ctx.lineTo(nx, ny);
        remaining = 0;
      }
    }
    ctx.stroke();

    // 低スキル・オンボーディング時は着地点に小さな着地ターゲット光を表示
    if (b.guideRatio >= 0.85 && b.type !== HAZARD_TYPE) {
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(253, 224, 71, 0.6)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(b.traj.landingX, this.catcherY, 18, 0, Math.PI * 2);
      ctx.stroke();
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
      // 外周オーラ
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
    // 低DDA時（5歳向け）はパドル中央に次にキャッチすべきシンボルを小さく補助表示
    if (!this.params.memoryFade && this.order[this.orderIndex]) {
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
