/**
 * Game 1: StarStep（記憶 × リズム空間ホップ）Canvas エンジン
 * 60fps・高DPI・無音ビジュアルビート・回転ツイスト・ノンバーバルオンボーディング完備。
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX, drawMiniStar } from "../core/particles.js";
import { getStarStepParams } from "../core/dda.js";
import {
  STARSTEP_TIMING,
  generateStarSequence,
  transformSequence,
  evaluateStarTap,
  getWatchStateAtBeat,
  computeTwistState,
  computeAssistState,
  computeRoundReactionMs,
  computeClockwiseArrowHead
} from "./starStepLogic.js";

const TOTAL_ROUNDS = 5;

export class StarStepGame {
  constructor(canvas, { storage, synth, onProgress, onComplete }) {
    this.canvas = canvas;
    this.storage = storage;
    this.synth = synth;
    this.onProgress = onProgress;
    this.onComplete = onComplete;

    this.fx = new JuiceFX();
    this.bgStars = this._createBgStars(55);
    this.destroyed = false;
    this._layoutInitialized = false;

    this.round = 0;
    this.sessionHits = 0;
    this.sessionAttempts = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.starsEarned = 0;

    // フェーズ: "watch" | "twist" | "go" | "play" | "clearRound" | "done"
    this.phase = "watch";
    this.phaseTimer = 0;

    this.params = getStarStepParams(this.storage.getActiveProfile().games.starStep.skill);
    this.sequence = [];
    this.playSequence = [];
    this.watchIndex = -1;
    this.playIndex = 0;
    this.stepStartTime = 0;
    this.stepReactionTimes = [];
    this.beatClock = 0;
    this.lastBeatCount = 0;

    // 盤面回転アニメーション（DDA高レベル時）
    this.willTwist = false;
    this.boardAngle = 0;
    this.twistState = computeTwistState(0);

    // ルミ（主人公）アニメーション状態
    this.lumi = {
      x: 0, y: 0,
      fromX: 0, fromY: 0,
      toX: 0, toY: 0,
      jumpT: 1,
      scaleX: 1, scaleY: 1,
      bounceBackT: 0
    };

    // 視覚誘導・無操作救済・早期タップフィードバック
    this.isFirstEverStep = false;
    this.idleTimer = 0;
    this.consecutiveMisses = 0;
    this.safetyTriggered = false;
    this.assistState = { showPulseHint: false, showHandGuide: false };
    this.hintCell = null;
    this.earlyTapTimer = 0;
    this.padFlash = new Map(); // key -> { color, alpha }

    // レイアウト計算値
    this.gridOriginX = 0;
    this.gridOriginY = 0;
    this.gridTotalSize = 280;
    this.cellStep = 90;
    this.padRadius = 36;

    this._onPointerDown = this._handlePointerDown.bind(this);
    this.canvas.addEventListener("pointerdown", this._onPointerDown);

    this.loop = new GameLoop(canvas, {
      onUpdate: (dt, now) => this._update(dt, now),
      onRender: (ctx, w, h, now) => this._render(ctx, w, h, now),
      onResize: (w, h) => this._computeLayout(w, h)
    });
  }

  _createBgStars(count) {
    const arr = [];
    for (let i = 0; i < count; i++) {
      arr.push({
        x: Math.random(),
        y: Math.random(),
        r: 0.8 + Math.random() * 1.8,
        phase: Math.random() * Math.PI * 2,
        speed: 1 + Math.random() * 2
      });
    }
    return arr;
  }

  _computeLayout(w, h) {
    const gridN = this.params.gridSize;
    // 盤面プレート＋太陽ランドマーク突起が回転時も収まる安全マージンを確保
    const usableW = w - 56;
    const isCompactH = h < 420;
    const usableH = h - (isCompactH ? 112 : 150);
    const minSide = isCompactH ? 150 : 200;
    const side = Math.max(minSide, Math.min(usableW, usableH, 360));
    this.gridTotalSize = side;
    this.cellStep = side / gridN;
    this.padRadius = Math.max(isCompactH ? 20 : 26, Math.min(44, this.cellStep * 0.37));
    this.gridOriginX = (w - side) / 2;
    this.gridOriginY = isCompactH
      ? Math.max(66, (h - side) / 2 + 12)
      : (h - side) / 2 + 18;

    this._syncLumiForResize(w);
  }

  _getWaitPerch(w = this.loop ? this.loop.width : this.canvas.clientWidth || 360) {
    return {
      x: w / 2,
      y: Math.max(54, this.gridOriginY - 38)
    };
  }

  _getLumiAnchorForPhase(w) {
    if (this.phase === "watch" && this.watchIndex >= 0 && this.watchIndex < this.sequence.length) {
      const pos = this._cellCenter(this.sequence[this.watchIndex], 0);
      return { x: pos.x, y: pos.y - 6 };
    }
    if ((this.phase === "play" || this.phase === "clearRound" || this.phase === "done") &&
        this.playIndex > 0 && this.playIndex <= this.playSequence.length) {
      return this._cellCenter(this.playSequence[this.playIndex - 1], 0);
    }
    return this._getWaitPerch(w);
  }

  _getLumiPrevAnchorForResize(w) {
    if (this.phase === "watch") {
      if (this.watchIndex > 0 && this.watchIndex - 1 < this.sequence.length) {
        const pos = this._cellCenter(this.sequence[this.watchIndex - 1], 0);
        return { x: pos.x, y: pos.y - 6 };
      }
      return this._getWaitPerch(w);
    }
    if (this.phase === "twist" && this.sequence.length > 0) {
      const pos = this._cellCenter(this.sequence[this.sequence.length - 1], 0);
      return { x: pos.x, y: pos.y - 6 };
    }
    if (this.phase === "play" && this.playIndex > 1 && this.playIndex - 2 < this.playSequence.length) {
      return this._cellCenter(this.playSequence[this.playIndex - 2], 0);
    }
    return this._getWaitPerch(w);
  }

  _syncLumiForResize(w) {
    const target = this._getLumiAnchorForPhase(w);
    if (!this._layoutInitialized || (this.lumi.x === 0 && this.lumi.y === 0)) {
      this._layoutInitialized = true;
      this.lumi.x = target.x;
      this.lumi.y = target.y;
      this.lumi.fromX = target.x;
      this.lumi.fromY = target.y;
      this.lumi.toX = target.x;
      this.lumi.toY = target.y;
      this.lumi.jumpT = 1;
      return;
    }
    if (this.lumi.jumpT < 1) {
      const prev = this._getLumiPrevAnchorForResize(w);
      this.lumi.fromX = prev.x;
      this.lumi.fromY = prev.y;
      this.lumi.toX = target.x;
      this.lumi.toY = target.y;
      const t = this.lumi.jumpT;
      const ease = 1 - (1 - t) * (1 - t);
      this.lumi.x = this.lumi.fromX + (this.lumi.toX - this.lumi.fromX) * ease;
      const arc = Math.sin(t * Math.PI) * 34;
      this.lumi.y = this.lumi.fromY + (this.lumi.toY - this.lumi.fromY) * ease - arc;
    } else {
      this.lumi.x = target.x;
      this.lumi.y = target.y;
      this.lumi.fromX = target.x;
      this.lumi.fromY = target.y;
      this.lumi.toX = target.x;
      this.lumi.toY = target.y;
    }
  }

  _cellCenter(cell, angle = 0) {
    const cx = this.gridOriginX + this.gridTotalSize / 2;
    const cy = this.gridOriginY + this.gridTotalSize / 2;
    const localX = this.gridOriginX + (cell.c + 0.5) * this.cellStep - cx;
    const localY = this.gridOriginY + (cell.r + 0.5) * this.cellStep - cy;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return {
      x: cx + localX * cos - localY * sin,
      y: cy + localX * sin + localY * cos
    };
  }

  _hopLumiTo(x, y) {
    this.lumi.fromX = this.lumi.x;
    this.lumi.fromY = this.lumi.y;
    this.lumi.toX = x;
    this.lumi.toY = y;
    this.lumi.jumpT = 0;
  }

  start() {
    if (this.destroyed) return;
    this.storage.resetSessionMissStreak?.("starStep");
    this._startRound();
    this.loop.start();
  }

  destroy() {
    this.destroyed = true;
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    this.loop.destroy();
  }

  _startRound() {
    const profile = this.storage.getActiveProfile();
    this.params = getStarStepParams(profile.games.starStep.skill);
    this._computeLayout(this.loop.width, this.loop.height);

    const isFirstEver = this.round === 0 && profile.games.starStep.plays === 0;
    const seqLen = isFirstEver ? Math.min(2, this.params.sequenceLength) : this.params.sequenceLength;

    this.willTwist = this.round > 0 && this.params.rotateTwist && Math.random() < this.params.rotateChance;
    this.sequence = generateStarSequence(this.params.gridSize, seqLen, Math.random, {
      preferAsymmetric: this.willTwist
    });
    this.playSequence = this.willTwist
      ? transformSequence(this.sequence, this.params.gridSize, 1)
      : this.sequence.slice();

    this.phase = "watch";
    this.phaseTimer = 0;
    this.watchIndex = -1;
    this.playIndex = 0;
    this.boardAngle = 0;
    this.twistState = computeTwistState(0);

    // ビートクロックをラウンド開始で拍境界にリセット
    this.beatClock = 0;
    this.lastBeatCount = 0;

    this.stepReactionTimes = [];
    this.isFirstEverStep = isFirstEver;
    this.idleTimer = 0;
    this.consecutiveMisses = 0;
    this.safetyTriggered = false;
    this.assistState = computeAssistState({ isFirstEver: this.isFirstEverStep });
    this.hintCell = null;
    this.earlyTapTimer = 0;
    this.padFlash.clear();

    const wait = this._getWaitPerch();
    this.lumi.x = wait.x;
    this.lumi.y = wait.y;
    this.lumi.fromX = wait.x;
    this.lumi.fromY = wait.y;
    this.lumi.toX = wait.x;
    this.lumi.toY = wait.y;
    this.lumi.jumpT = 1;
    this.lumi.scaleX = 1;
    this.lumi.scaleY = 1;

    this._emitProgress();
  }

  _emitProgress() {
    if (this.onProgress) {
      this.onProgress({
        current: this.round,
        total: TOTAL_ROUNDS,
        combo: this.combo,
        skill: this.storage.getActiveProfile().games.starStep.skill
      });
    }
  }

  _enterGoPhase() {
    this.phase = "go";
    this.phaseTimer = 0;
    const wait = this._getWaitPerch();
    this._hopLumiTo(wait.x, wait.y);
    this.lumi.scaleX = 0.84;
    this.lumi.scaleY = 1.24;

    const cx = this.gridOriginX + this.gridTotalSize / 2;
    const cy = this.gridOriginY + this.gridTotalSize / 2;
    this.fx.ring(cx, cy, {
      color: "#38bdf8",
      startR: 16,
      endR: this.gridTotalSize * 0.62,
      lineWidth: 6,
      life: STARSTEP_TIMING.goTransitionSec
    });
    this.fx.burst(cx, cy, {
      count: 10,
      colors: ["#38bdf8", "#fde047", "#7dd3fc"],
      speed: 145,
      gravity: 30
    });
    this.synth.playTap();
  }

  _update(dt) {
    if (this.destroyed) return;
    this.fx.update(dt);

    // ビートクロック進行（Watch・Twist・Go・Playを通して同一拍位相を維持）
    const beatSec = this.params.beatIntervalMs / 1000;
    this.beatClock += dt / beatSec;
    const beatNum = Math.floor(this.beatClock);
    if (beatNum !== this.lastBeatCount) {
      this.lastBeatCount = beatNum;
      if (this.phase === "play") {
        this.synth.playBeatTick(beatNum % 2 === 0);
      }
    }

    // パッド発光減衰
    for (const [k, v] of this.padFlash.entries()) {
      v.alpha -= dt * 2.2;
      if (v.alpha <= 0) this.padFlash.delete(k);
    }

    if (this.earlyTapTimer > 0) {
      this.earlyTapTimer = Math.max(0, this.earlyTapTimer - dt);
    }

    // ルミのジャンプ補間
    if (this.lumi.jumpT < 1) {
      this.lumi.jumpT = Math.min(1, this.lumi.jumpT + dt * 4.8);
      const t = this.lumi.jumpT;
      const ease = 1 - (1 - t) * (1 - t);
      this.lumi.x = this.lumi.fromX + (this.lumi.toX - this.lumi.fromX) * ease;
      const arc = Math.sin(t * Math.PI) * 34;
      this.lumi.y = this.lumi.fromY + (this.lumi.toY - this.lumi.fromY) * ease - arc;
      if (t < 0.5) {
        this.lumi.scaleX = 0.88;
        this.lumi.scaleY = 1.15;
      } else if (t < 0.88) {
        this.lumi.scaleX = 1.05;
        this.lumi.scaleY = 0.95;
      } else {
        this.lumi.scaleX = 1.16;
        this.lumi.scaleY = 0.84;
      }
    } else {
      this.lumi.scaleX += (1 - this.lumi.scaleX) * Math.min(1, dt * 12);
      this.lumi.scaleY += (1 - this.lumi.scaleY) * Math.min(1, dt * 12);
    }

    if (this.lumi.bounceBackT > 0) {
      this.lumi.bounceBackT = Math.max(0, this.lumi.bounceBackT - dt * 3.5);
    }

    // フェーズ進行
    this.phaseTimer += dt;

    if (this.phase === "watch") {
      const watchState = getWatchStateAtBeat(this.beatClock, this.sequence.length);

      if (watchState.cueIndex > this.watchIndex && watchState.cueIndex < this.sequence.length) {
        this.watchIndex = watchState.cueIndex;
        const cell = this.sequence[this.watchIndex];
        const pos = this._cellCenter(cell, 0);
        this.padFlash.set(`${cell.r},${cell.c}`, { color: "#38bdf8", alpha: 1 });
        this.fx.ring(pos.x, pos.y, {
          color: "#38bdf8",
          startR: this.padRadius * 0.7,
          endR: this.padRadius * 1.65
        });
        // ルミが1拍ごとにお手本ホップ
        this._hopLumiTo(pos.x, pos.y - 6);
        this.synth.playStepCue(this.watchIndex);
      }

      if (watchState.finished) {
        if (this.willTwist) {
          this.phase = "twist";
          this.phaseTimer = 0;
          this.twistState = computeTwistState(0);
          const wait = this._getWaitPerch();
          this._hopLumiTo(wait.x, wait.y);
          this.synth.playTwistWhoosh();
        } else {
          this._enterGoPhase();
        }
      }
    } else if (this.phase === "twist") {
      this.twistState = computeTwistState(this.phaseTimer);
      this.boardAngle = this.twistState.angle;

      if (this.twistState.finished) {
        // 回転後もランドマーク（90°右位置）を保持したままGO!→Playへ進む
        this.boardAngle = Math.PI / 2;
        this._enterGoPhase();
      }
    } else if (this.phase === "go") {
      if (this.phaseTimer >= STARSTEP_TIMING.goTransitionSec) {
        this.phase = "play";
        this.phaseTimer = 0;
        this.stepStartTime = performance.now();
        this.idleTimer = 0;
        this.assistState = computeAssistState({
          isFirstEver: this.isFirstEverStep,
          idleSec: 0,
          consecutiveMisses: this.consecutiveMisses,
          safetyTriggered: this.safetyTriggered
        });
        this.hintCell = this.assistState.showPulseHint && this.playIndex < this.playSequence.length
          ? this.playSequence[this.playIndex]
          : null;
      }
    } else if (this.phase === "play") {
      this.idleTimer += dt;
      this.assistState = computeAssistState({
        isFirstEver: this.isFirstEverStep,
        idleSec: this.idleTimer,
        consecutiveMisses: this.consecutiveMisses,
        safetyTriggered: this.safetyTriggered
      });
      this.hintCell = this.assistState.showPulseHint && this.playIndex < this.playSequence.length
        ? this.playSequence[this.playIndex]
        : null;
    } else if (this.phase === "clearRound") {
      if (this.phaseTimer >= 0.72) {
        this.round += 1;
        if (this.round >= TOTAL_ROUNDS) {
          this.phase = "done";
          this._finishSession();
        } else {
          this._startRound();
        }
      }
    }
  }

  _handlePointerDown(e) {
    if (this.destroyed || this.phase === "done") return;
    e.preventDefault();
    this.synth.unlock();

    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    // Watch / Twist / GO! 中の早期タップにも非言語の優しいフィードバックを返す
    if (this.phase === "watch" || this.phase === "twist" || this.phase === "go") {
      this.earlyTapTimer = STARSTEP_TIMING.earlyTapFeedbackSec;
      this.lumi.bounceBackT = 0.65;
      this.fx.ring(px, py, {
        color: "#a78bfa",
        startR: 10,
        endR: 38,
        lineWidth: 3,
        life: 0.35
      });
      this.fx.floatSymbol(px, py - 18, this.phase === "twist" ? "↻" : "👀", "#c4b5fd", 0.95);
      return;
    }

    if (this.phase !== "play") return;

    // 最も近いセルを検索（ヒット判定を大きめにして5歳児の誤タップを防ぐ）
    let tapped = null;
    let bestDist = this.cellStep * 0.56;

    for (let r = 0; r < this.params.gridSize; r++) {
      for (let c = 0; c < this.params.gridSize; c++) {
        const pos = this._cellCenter({ r, c }, 0);
        const d = Math.hypot(px - pos.x, py - pos.y);
        if (d < bestDist) {
          bestDist = d;
          tapped = { r, c };
        }
      }
    }

    if (!tapped) return;

    const expected = this.playSequence[this.playIndex];
    const beatPhase = this.beatClock % 1;
    const result = evaluateStarTap(expected, tapped, beatPhase);
    const stepElapsedMs = performance.now() - this.stepStartTime;

    this.sessionAttempts += 1;
    const pos = this._cellCenter(tapped, 0);

    if (result.hit) {
      this.sessionHits += 1;
      this.combo += 1;
      this.bestCombo = Math.max(this.bestCombo, this.combo);

      this.stepReactionTimes.push(stepElapsedMs);
      this.isFirstEverStep = false;
      this.idleTimer = 0;
      this.consecutiveMisses = 0;
      this.safetyTriggered = false;
      this.hintCell = null;
      this.assistState = { showPulseHint: false, showHandGuide: false };

      this._hopLumiTo(pos.x, pos.y);

      const isPerfect = result.grade === "perfect";
      this.padFlash.set(`${tapped.r},${tapped.c}`, {
        color: isPerfect ? "#fde047" : "#34d399",
        alpha: 1
      });

      this.fx.burst(pos.x, pos.y, {
        count: isPerfect ? 18 : 11,
        colors: isPerfect ? ["#fde047", "#38bdf8", "#f472b6"] : ["#34d399", "#7dd3fc"],
        speed: isPerfect ? 220 : 165
      });
      this.fx.ring(pos.x, pos.y, {
        color: isPerfect ? "#fde047" : "#34d399",
        startR: this.padRadius * 0.6,
        endR: this.padRadius * (isPerfect ? 2.1 : 1.6)
      });
      this.fx.floatSymbol(pos.x, pos.y - 26, isPerfect ? "★" : "✦", isPerfect ? "#fde047" : "#6ee7b7", isPerfect ? 1.25 : 1);

      if (isPerfect) {
        this.loop.triggerHitStop(0.035);
      }

      this.synth.playHop(this.playIndex, isPerfect);

      this.playIndex += 1;
      this.stepStartTime = performance.now();

      if (this.playIndex >= this.playSequence.length) {
        const roundReactionMs = computeRoundReactionMs(this.stepReactionTimes, {
          targetMs: this.params.targetReactionMs
        });
        this.storage.recordAttempt("starStep", {
          success: true,
          reactionMs: roundReactionMs,
          targetMs: this.params.targetReactionMs
        });
        this.starsEarned += 1;
        this.fx.flash("#fde047", 0.14);
        this.phase = "clearRound";
        this.phaseTimer = 0;
        this._emitProgress();
      } else {
        this._emitProgress();
      }
    } else {
      // 優しいミス演出（罰せず、正解セルを光らせて段階的に誘導）
      this.combo = 0;
      this.consecutiveMisses += 1;
      this.lumi.bounceBackT = 1;
      const ddaRes = this.storage.recordAttempt("starStep", {
        success: false,
        reactionMs: stepElapsedMs,
        targetMs: this.params.targetReactionMs
      });
      if (ddaRes) {
        const prevGridSize = this.params.gridSize;
        this.params = getStarStepParams(ddaRes.skill);
        // ラウンド途中で gridSize が変わると playSequence と不整合になるため次ラウンドで反映
        this.params.gridSize = prevGridSize;
        if (ddaRes.safetyTriggered) {
          this.safetyTriggered = true;
        }
      }

      this.padFlash.set(`${tapped.r},${tapped.c}`, { color: "#fb7185", alpha: 0.7 });
      this.fx.shake(4, 0.14);
      this.synth.playGentleMiss();

      this.assistState = computeAssistState({
        isFirstEver: false,
        idleSec: this.idleTimer,
        consecutiveMisses: this.consecutiveMisses,
        safetyTriggered: this.safetyTriggered
      });
      this.hintCell = this.assistState.showPulseHint ? expected : null;
      this._emitProgress();
    }
  }

  _finishSession() {
    this.loop.stop();
    this.synth.playFanfare();
    const accuracyPct = this.sessionAttempts > 0
      ? Math.round((this.sessionHits / this.sessionAttempts) * 100)
      : 100;
    if (this.onComplete) {
      this.onComplete({
        starsEarned: Math.max(1, Math.min(3, Math.ceil(this.starsEarned / 2))),
        accuracyPct,
        bestCombo: this.bestCombo,
        skill: this.storage.getActiveProfile().games.starStep.skill
      });
    }
  }

  _render(ctx, w, h, now) {
    // 深宇宙背景
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#090d24");
    grad.addColorStop(1, "#141d46");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    this.fx.applyShake(ctx);

    // 瞬く背景星
    const tSec = now / 1000;
    for (const s of this.bgStars) {
      const alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(tSec * s.speed + s.phase));
      ctx.fillStyle = `rgba(226, 232, 240, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // ビジュアルビート・オーラ
    const beatFrac = this.beatClock % 1;
    const pulse = Math.pow(1 - beatFrac, 2);
    const centerX = this.gridOriginX + this.gridTotalSize / 2;
    const centerY = this.gridOriginY + this.gridTotalSize / 2;

    ctx.save();
    ctx.strokeStyle = this.phase === "play" || this.phase === "go"
      ? `rgba(56, 189, 248, ${(0.14 + pulse * 0.36).toFixed(2)})`
      : `rgba(167, 139, 250, ${(0.12 + pulse * 0.24).toFixed(2)})`;
    ctx.lineWidth = 3 + pulse * 4;
    ctx.beginPath();
    ctx.arc(centerX, centerY, this.gridTotalSize * (0.58 + (1 - beatFrac) * 0.08), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 上部フェーズアイコン
    this._renderPhaseIndicator(ctx, w, tSec);

    // 非対称ランドマーク付き「星座ボードプレート」描画（回転角 this.boardAngle を維持）
    this._renderBoardPlate(ctx, centerX, centerY, tSec);

    // 盤面上の星座ライン・星パッド描画
    const gridN = this.params.gridSize;
    const activeAngle = this.phase === "twist" ? this.boardAngle : 0;

    this._renderConstellationLines(ctx, activeAngle);

    for (let r = 0; r < gridN; r++) {
      for (let c = 0; c < gridN; c++) {
        this._renderPad(ctx, r, c, pulse, tSec, activeAngle);
      }
    }

    // 回転ツイスト中の大きな時計回り回転アーク＋正しい接線矢印
    if (this.phase === "twist") {
      this._renderTwistOverlay(ctx, centerX, centerY, tSec);
    }

    // GO! バウンス遷移の中央スター波紋＆合図
    if (this.phase === "go") {
      this._renderGoOverlay(ctx, centerX, centerY);
    }

    // 主人公「ルミ」の描画
    this._renderLumi(ctx, tSec);

    // オンボーディング／無操作救済の指ガイド
    if (this.phase === "play" && this.assistState.showHandGuide && this.playIndex < this.playSequence.length) {
      const targetPos = this._cellCenter(this.playSequence[this.playIndex], 0);
      this._renderFingerGuide(ctx, targetPos.x, targetPos.y, tSec);
    }

    // パーティクル・波紋・フラッシュ
    this.fx.render(ctx, w, h);
    ctx.restore();
  }

  _renderBoardPlate(ctx, centerX, centerY, tSec) {
    const pad = 12;
    const plateSize = this.gridTotalSize + pad * 2;
    const half = plateSize / 2;
    const cornerR = 24;

    // 定着ステージの着地バウンススケール、早期タップ時の優しい揺れ
    let scale = 1;
    if (this.phase === "twist" && this.twistState.stage === "settle") {
      scale = 1 + 0.035 * Math.sin(this.twistState.stageProgress * Math.PI);
    } else if (this.phase === "go") {
      const gt = Math.min(1, this.phaseTimer / STARSTEP_TIMING.goTransitionSec);
      scale = 1 + 0.028 * Math.sin(gt * Math.PI);
    }

    const wobbleRot = this.earlyTapTimer > 0
      ? Math.sin(tSec * 42) * 0.025 * (this.earlyTapTimer / STARSTEP_TIMING.earlyTapFeedbackSec)
      : 0;

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate(this.boardAngle + wobbleRot);
    ctx.scale(scale, scale);

    // プレート本体（角丸）
    ctx.beginPath();
    ctx.roundRect(-half, -half, plateSize, plateSize, cornerR);
    ctx.fillStyle = "rgba(15, 23, 56, 0.78)";
    ctx.fill();

    // 状態に応じた外枠発光
    if (this.phase === "go") {
      const gt = Math.min(1, this.phaseTimer / STARSTEP_TIMING.goTransitionSec);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 5;
      ctx.shadowColor = "rgba(56, 189, 248, 0.85)";
      ctx.shadowBlur = 18 * (1 - gt * 0.4);
    } else if (this.phase === "twist") {
      ctx.strokeStyle = `rgba(253, 224, 71, ${(0.55 + 0.45 * this.twistState.plateGlow).toFixed(2)})`;
      ctx.lineWidth = 4.5;
      ctx.shadowColor = "rgba(253, 224, 71, 0.7)";
      ctx.shadowBlur = 16;
    } else if (this.earlyTapTimer > 0) {
      ctx.strokeStyle = "#c4b5fd";
      ctx.lineWidth = 4;
      ctx.shadowColor = "rgba(167, 139, 250, 0.7)";
      ctx.shadowBlur = 12;
    } else if (this.phase === "play") {
      ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
      ctx.lineWidth = 3;
    } else {
      ctx.strokeStyle = "rgba(167, 139, 250, 0.42)";
      ctx.lineWidth = 2.5;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 非対称ランドマーク1：上辺中央の太陽タブ突起（回転後は右辺等へ移動し向きを明示）
    ctx.save();
    ctx.translate(0, -half);
    ctx.fillStyle = "#1e295a";
    ctx.strokeStyle = this.phase === "twist" ? "#fde047" : "#fbbf24";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, -2, 13, Math.PI, 0, false);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 太陽マーク（ベクター描画で環境非依存）
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(0, -4, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 7.2, -4 + Math.sin(a) * 7.2);
      ctx.lineTo(Math.cos(a) * 9.5, -4 + Math.sin(a) * 9.5);
      ctx.stroke();
    }
    ctx.restore();

    // 非対称ランドマーク2：左上角のコーナーアンカーマーク（90°/180°非対称を強調）
    ctx.save();
    const cornerOffset = -half + 11;
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cornerOffset, cornerOffset + 12);
    ctx.lineTo(cornerOffset, cornerOffset);
    ctx.lineTo(cornerOffset + 12, cornerOffset);
    ctx.stroke();
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(cornerOffset + 4, cornerOffset + 4, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  _renderTwistOverlay(ctx, centerX, centerY, tSec) {
    const startAngle = -Math.PI * 0.7;
    const endAngle = Math.PI * 0.45;
    const arcRadius = 48;
    const arrow = computeClockwiseArrowHead(0, 0, arcRadius, endAngle, 16);
    const alpha = this.twistState.stage === "settle"
      ? Math.max(0, 1 - this.twistState.stageProgress)
      : 0.95;

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.globalAlpha = alpha;
    const pulseScale = 1 + 0.04 * Math.sin(tSec * 12);
    ctx.scale(pulseScale, pulseScale);

    // 視認性を高める暗い背景リング
    ctx.strokeStyle = "rgba(15, 23, 42, 0.55)";
    ctx.lineWidth = 11;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, 0, arcRadius, startAngle, endAngle);
    ctx.stroke();

    // 時計回り弧（金色）
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, arcRadius, startAngle, endAngle);
    ctx.stroke();

    // 時計回り接線方向に一致する矢印ヘッド
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.moveTo(arrow.tip.x, arrow.tip.y);
    ctx.lineTo(arrow.left.x, arrow.left.y);
    ctx.lineTo(arrow.right.x, arrow.right.y);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  _renderGoOverlay(ctx, centerX, centerY) {
    const t = Math.min(1, this.phaseTimer / STARSTEP_TIMING.goTransitionSec);
    // 弾むように拡大し、終盤でスッと抜ける
    const pop = t < 0.45
      ? (t / 0.45) * 1.15
      : 1.15 - 0.15 * ((t - 0.45) / 0.55);
    const alpha = t < 0.72 ? 1 : Math.max(0, 1 - (t - 0.72) / 0.28);

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.scale(pop, pop);
    ctx.globalAlpha = alpha;

    ctx.fillStyle = "rgba(14, 116, 144, 0.88)";
    ctx.strokeStyle = "#7dd3fc";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(-58, -26, 116, 52, 26);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#fde047";
    drawMiniStar(ctx, -34, 0, 5, 11, 5);
    drawMiniStar(ctx, 34, 0, 5, 11, 5);

    ctx.fillStyle = "#ffffff";
    ctx.font = "900 24px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("GO!", 0, 1);

    ctx.restore();
  }

  _renderPhaseIndicator(ctx, w, tSec) {
    const y = 34;
    const seqLen = this.playSequence.length;
    const gap = 22;
    const startX = w / 2 - ((seqLen - 1) * gap) / 2;

    const icon = this.phase === "watch"
      ? "👀"
      : (this.phase === "twist" ? "↻" : "✨");

    ctx.save();
    const iconX = startX - 30;
    const emphasizeEarly = this.earlyTapTimer > 0 &&
      (this.phase === "watch" || this.phase === "twist" || this.phase === "go");
    const iconScale = emphasizeEarly ? 1.32 + 0.12 * Math.sin(tSec * 24) : 1;

    if (emphasizeEarly) {
      ctx.strokeStyle = "rgba(196, 181, 253, 0.85)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(iconX, y, 18 * iconScale, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.translate(iconX, y);
    ctx.scale(iconScale, iconScale);
    ctx.font = "22px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(icon, 0, 0);
    ctx.restore();

    for (let i = 0; i < seqLen; i++) {
      const x = startX + i * gap;
      let fill = "rgba(148, 163, 184, 0.35)";
      let r = 6;

      if (this.phase === "watch" && i <= this.watchIndex) {
        fill = "#38bdf8";
        r = i === this.watchIndex ? 9 : 7;
      } else if (this.phase === "twist") {
        fill = "#fde047";
        r = 7;
      } else if ((this.phase === "play" || this.phase === "go") && i < this.playIndex) {
        fill = "#fde047";
        r = 7.5;
      } else if (this.phase === "clearRound") {
        fill = "#34d399";
        r = 8;
      }

      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _renderConstellationLines(ctx, angle) {
    let activeList = [];
    let strokeStyle = "rgba(56, 189, 248, 0.55)";
    let lineDash = [];
    let alpha = 1;

    if (this.phase === "watch") {
      activeList = this.sequence.slice(0, Math.max(0, this.watchIndex + 1));
      strokeStyle = "rgba(56, 189, 248, 0.65)";
      lineDash = [8, 8];
    } else if (this.phase === "twist") {
      activeList = this.sequence;
      alpha = this.twistState.afterimageAlpha;
      strokeStyle = "rgba(253, 224, 71, 0.72)";
      lineDash = [8, 6];
    } else if (this.phase === "play" || this.phase === "clearRound") {
      activeList = this.playSequence.slice(0, this.playIndex);
      strokeStyle = "rgba(253, 224, 71, 0.78)";
    }

    if (activeList.length < 2 || alpha <= 0.02) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.setLineDash(lineDash);
    ctx.beginPath();
    activeList.forEach((cell, idx) => {
      const p = this._cellCenter(cell, angle);
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    ctx.restore();
  }

  _renderPad(ctx, r, c, pulse, tSec, angle) {
    const pos = this._cellCenter({ r, c }, angle);
    const key = `${r},${c}`;
    const flash = this.padFlash.get(key);
    const isHint = this.hintCell && this.hintCell.r === r && this.hintCell.c === c;

    // 踏破済み（Play/ClearRound）・おてほん点灯済み（Watch）・回転残像（Twist）判定
    let watchOrder = -1;
    if (this.phase === "watch") {
      for (let i = 0; i <= this.watchIndex; i++) {
        if (this.sequence[i] && this.sequence[i].r === r && this.sequence[i].c === c) {
          watchOrder = i;
          break;
        }
      }
    }

    let twistOrder = -1;
    if (this.phase === "twist" && this.twistState.afterimageAlpha > 0.02) {
      for (let i = 0; i < this.sequence.length; i++) {
        if (this.sequence[i].r === r && this.sequence[i].c === c) {
          twistOrder = i;
          break;
        }
      }
    }

    const isVisitedPlay = (this.phase === "play" || this.phase === "clearRound") &&
      this.playSequence.slice(0, this.playIndex).some((cell) => cell.r === r && cell.c === c);

    const isNextInPlay = this.phase === "play" &&
      this.playIndex < this.playSequence.length &&
      this.playSequence[this.playIndex].r === r &&
      this.playSequence[this.playIndex].c === c;

    ctx.save();
    // ベースパッド
    const radius = this.padRadius + (flash ? flash.alpha * 5 : 0);
    ctx.fillStyle = isVisitedPlay
      ? "rgba(22, 78, 72, 0.92)"
      : "rgba(30, 41, 82, 0.9)";
    ctx.strokeStyle = isVisitedPlay
      ? "rgba(253, 224, 71, 0.85)"
      : "rgba(125, 211, 252, 0.35)";
    ctx.lineWidth = isVisitedPlay ? 3.5 : 3;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Watch中の点灯保持＆始点パッド強調
    if (watchOrder >= 0) {
      ctx.fillStyle = "rgba(56, 189, 248, 0.25)";
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
      ctx.fill();

      if (watchOrder === 0) {
        ctx.strokeStyle = "rgba(253, 224, 71, 0.9)";
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, radius + 6, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Twist中の淡い星点灯残像（プレートと一緒に90°回転）
    if (twistOrder >= 0) {
      const a = this.twistState.afterimageAlpha;
      ctx.fillStyle = `rgba(253, 224, 71, ${(a * 0.26).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
      ctx.fill();
      if (twistOrder === 0) {
        ctx.strokeStyle = `rgba(253, 224, 71, ${(a * 0.78).toFixed(2)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, radius + 5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Play中の常時ビート収縮リング（DDA hintPulse に応じて全未踏破パッドで同期、位置ネタバレなし）
    const beatFrac = this.beatClock % 1;
    if (this.phase === "play" && !isVisitedPlay && this.params.hintPulse > 0.05) {
      const ringR = radius + (18 + 8 * this.params.hintPulse) * (1 - beatFrac);
      const baseAlpha = 0.16 + 0.30 * this.params.hintPulse;
      ctx.strokeStyle = `rgba(125, 211, 252, ${baseAlpha.toFixed(2)})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, ringR, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 無操作救済・ミス後のヒント脈動＋強調収縮リング
    if (isHint || (isNextInPlay && this.assistState.showPulseHint)) {
      const glow = 0.5 + 0.45 * Math.sin(tSec * 9);
      ctx.strokeStyle = `rgba(56, 189, 248, ${glow.toFixed(2)})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius + 5, 0, Math.PI * 2);
      ctx.stroke();

      const targetRingR = radius + 22 * (1 - beatFrac);
      ctx.strokeStyle = "rgba(253, 224, 71, 0.85)";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, targetRingR, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 発光エフェクト
    if (flash && flash.alpha > 0) {
      ctx.fillStyle = flash.color;
      ctx.globalAlpha = flash.alpha * 0.78;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 中央の星マーク
    ctx.fillStyle = (flash && flash.alpha > 0.3) || isVisitedPlay
      ? "#fde047"
      : `rgba(186, 230, 253, ${(0.34 + pulse * 0.22).toFixed(2)})`;
    drawMiniStar(ctx, pos.x, pos.y, 5, this.padRadius * 0.36, this.padRadius * 0.17);

    // Watch中・Twist残像中の順番番号ドット（始点と順番の記銘支援）
    const orderIdx = watchOrder >= 0 ? watchOrder : twistOrder;
    if (orderIdx >= 0) {
      const badgeAlpha = twistOrder >= 0 ? this.twistState.afterimageAlpha : 1;
      this._renderOrderDot(ctx, pos.x - radius * 0.65, pos.y - radius * 0.65, orderIdx + 1, orderIdx === 0, badgeAlpha);
    }

    ctx.restore();
  }

  _renderOrderDot(ctx, x, y, num, isStart, alpha = 1) {
    if (alpha <= 0.05) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = isStart ? "#fde047" : "#38bdf8";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 10.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#0f172a";
    ctx.font = "900 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(num), x, y + 0.5);
    ctx.restore();
  }

  _renderLumi(ctx, tSec) {
    const bob = this.lumi.jumpT >= 1 ? Math.sin(tSec * 5) * 3 : 0;
    const wobble = this.lumi.bounceBackT > 0 ? Math.sin(this.lumi.bounceBackT * Math.PI * 4) * 7 : 0;

    ctx.save();
    ctx.translate(this.lumi.x + wobble, this.lumi.y + bob);
    ctx.scale(this.lumi.scaleX, this.lumi.scaleY);

    // Watch中はお手本ゴースト的なシアン×ゴールドのオーラを纏う
    ctx.fillStyle = this.phase === "watch"
      ? "rgba(56, 189, 248, 0.30)"
      : "rgba(253, 224, 71, 0.24)";
    ctx.beginPath();
    ctx.arc(0, 0, 27, 0, Math.PI * 2);
    ctx.fill();

    // ボディ
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(0, 0, 19, 0, Math.PI * 2);
    ctx.fill();

    // 耳
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.ellipse(-9, -18, 4.5, 9, -0.2, 0, Math.PI * 2);
    ctx.ellipse(9, -18, 4.5, 9, 0.2, 0, Math.PI * 2);
    ctx.fill();

    // 目とほっぺ
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(-6, -1, 2.8, 0, Math.PI * 2);
    ctx.arc(6, -1, 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fb7185";
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.ellipse(-11, 4, 3.2, 2, 0, 0, Math.PI * 2);
    ctx.ellipse(11, 4, 3.2, 2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _renderFingerGuide(ctx, x, y, tSec) {
    const tapOffset = Math.abs(Math.sin(tSec * 4.5)) * 14;
    ctx.save();
    ctx.translate(x + 12, y + 26 + tapOffset);
    ctx.font = "34px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = 8;
    ctx.fillText("👆", 0, 0);
    ctx.restore();
  }
}
