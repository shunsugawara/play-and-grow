/**
 * Game 1: StarStep（記憶 × リズム空間ホップ）Canvas エンジン
 * 60fps・高DPI・無音ビジュアルビート・回転ツイスト・ノンバーバルオンボーディング完備。
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX, drawMiniStar } from "../core/particles.js";
import { renderLumiCharacter } from "../core/lumiRenderer.js";
import { getStarStepParams } from "../core/dda.js";
import {
  STARSTEP_TIMING,
  generateStarSequence,
  transformSequence,
  evaluateStarTap,
  getWatchStateAtBeat,
  computeTwistPreviewState,
  computeTwistState,
  computeAssistState,
  computeRoundReactionMs,
  computeClockwiseArrowHead,
  computeConstellationCentroid,
  samplePolylinePoint
} from "./starStepLogic.js";

const TOTAL_ROUNDS = 5;
const RAINBOW_PALETTE = ["#fde047", "#38bdf8", "#f472b6", "#34d399", "#a78bfa"];
const STAR_ALPHA_PALETTE = Array.from(
  { length: 10 },
  (_, i) => `rgba(226, 232, 240, ${(0.25 + (i / 9) * 0.55).toFixed(2)})`
);

export class StarStepGame {
  constructor(canvas, { storage, synth, onProgress, onComplete }) {
    this.canvas = canvas;
    this.storage = storage;
    this.synth = synth;
    this.onProgress = onProgress;
    this.onComplete = onComplete;

    this.fx = new JuiceFX();
    this.bgStars = this._createBgStars(55);
    this._bgCanvas = null;
    this._bgCtx = null;
    this._bgCacheKey = "";
    this.destroyed = false;
    this._layoutInitialized = false;

    this.round = 0;
    this.sessionHits = 0;
    this.sessionAttempts = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.starsEarned = 0;

    // フェーズ: "watch" | "twistPreview" | "twist" | "go" | "play" | "clearRound" | "done"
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
    this._twistEntryAngle = 0;
    this.twistPreviewState = computeTwistPreviewState(0);
    this.twistState = computeTwistState(0);
    this.clearSparkQueue = [];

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
    this.isFirstEverRound = false;
    this.idleTimer = 0;
    this.consecutiveMisses = 0;
    this.safetyTriggered = false;
    this.assistState = { showPulseHint: false, showHandGuide: false };
    this.hintCell = null;
    this.earlyTapTimer = 0;
    this.lumiMissTimer = 0;
    this.padFlash = Array.from({ length: 16 }, () => ({ color: "#38bdf8", alpha: 0 }));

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
    const safeW = Math.max(120, Number.isFinite(w) && w > 0 ? w : 360);
    const safeH = Math.max(120, Number.isFinite(h) && h > 0 ? h : 600);
    const gridN = this.params.gridSize;
    // 盤面プレート＋太陽ランドマーク突起＋待機ルミが収まる安全マージンを確保
    const usableW = Math.max(64, safeW - (safeW < 260 ? 24 : 56));
    const isCompactH = safeH < 420;
    const headerReserve = isCompactH ? (safeH < 260 ? Math.round(safeH * 0.28) : 104) : 176;
    const usableH = Math.max(64, safeH - headerReserve);
    const targetMin = isCompactH ? 184 : 200;
    const maxFit = Math.max(48, Math.min(usableW, usableH));
    const minSide = Math.min(targetMin, maxFit);
    const side = Math.max(minSide, Math.min(usableW, usableH, 360));
    this.gridTotalSize = side;
    this.cellStep = side / gridN;
    const maxPadR = Math.max(10, this.cellStep * 0.37);
    const minPadR = Math.min(isCompactH ? 22 : 26, maxPadR);
    this.padRadius = Math.max(minPadR, Math.min(44, maxPadR));
    this.gridOriginX = (safeW - side) / 2;
    const compactFloor = safeH < 260 ? Math.max(16, Math.round((safeH - side) * 0.5)) : 66;
    this.gridOriginY = isCompactH
      ? Math.max(compactFloor, Math.min(safeH - side - 4, (safeH - side) / 2 + 12))
      : Math.max(104, (safeH - side) / 2 + 26);

    this._syncLumiForResize(safeW);
  }

  _getWaitPerch(w = this.loop ? this.loop.width : this.canvas.clientWidth || 360) {
    const h = this.loop ? this.loop.height : this.canvas.clientHeight || 600;
    if (h < 420 && this.gridOriginX >= 72) {
      return {
        x: Math.max(36, this.gridOriginX - 48),
        y: this.gridOriginY + this.gridTotalSize * 0.35
      };
    }
    return {
      x: w / 2,
      y: Math.max(72, this.gridOriginY - 58)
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
    if ((this.phase === "twist" || this.phase === "twistPreview") && this.sequence.length > 0) {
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
    this._bgCanvas = null;
    this._bgCtx = null;
    this.loop.destroy();
  }

  _setPadFlash(r, c, color, alpha) {
    const idx = r * this.params.gridSize + c;
    const slot = this.padFlash[idx];
    if (slot) {
      slot.color = color;
      slot.alpha = alpha;
    }
  }

  _clearPadFlashes() {
    for (let i = 0; i < this.padFlash.length; i++) {
      this.padFlash[i].alpha = 0;
    }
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
    this._twistEntryAngle = 0;
    this.twistPreviewState = computeTwistPreviewState(0);
    this.twistState = computeTwistState(0);
    this.clearSparkQueue = [];

    // ビートクロックをラウンド開始で拍境界にリセット
    this.beatClock = 0;
    this.lastBeatCount = 0;

    this.stepReactionTimes = [];
    this.isFirstEverStep = isFirstEver;
    this.isFirstEverRound = isFirstEver;
    this.idleTimer = 0;
    this.consecutiveMisses = 0;
    this.safetyTriggered = false;
    this.assistState = computeAssistState({ isFirstEver: this.isFirstEverStep });
    this.hintCell = null;
    this.earlyTapTimer = 0;
    this.lumiMissTimer = 0;
    this._clearPadFlashes();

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

    // ビートクロック進行（Watch・Twist・Go・Playを通して同一拍位相を維持。完全初回Round 0は1.2倍スロー）
    const effectiveBeatMs = this.isFirstEverRound
      ? Math.round(this.params.beatIntervalMs * 1.2)
      : this.params.beatIntervalMs;
    const beatSec = effectiveBeatMs / 1000;
    this.beatClock += dt / beatSec;
    const beatNum = Math.floor(this.beatClock);
    if (beatNum !== this.lastBeatCount) {
      this.lastBeatCount = beatNum;
      if (this.phase === "play") {
        this.synth.playBeatTick(beatNum % 2 === 0);
      }
    }
    const beatFrac = ((this.beatClock % 1) + 1) % 1;
    const distToBeat = Math.min(beatFrac, 1 - beatFrac);
    const beatActive = this.phase === "watch" || this.phase === "go" || this.phase === "play";
    this.fx.setBeatSync(beatFrac, {
      active: beatActive,
      inWindow: this.phase === "play" && distToBeat <= 0.26
    });

    // パッド発光減衰（1D固定長配列でMap/文字列生成をゼロ化）
    for (let i = 0; i < this.padFlash.length; i++) {
      if (this.padFlash[i].alpha > 0) {
        this.padFlash[i].alpha = Math.max(0, this.padFlash[i].alpha - dt * 2.2);
      }
    }

    if (this.earlyTapTimer > 0) {
      this.earlyTapTimer = Math.max(0, this.earlyTapTimer - dt);
    }
    if (this.lumiMissTimer > 0) {
      this.lumiMissTimer = Math.max(0, this.lumiMissTimer - dt);
    }

    // ルミのジャンプ補間
    if (this.lumi.jumpT < 1) {
      this.lumi.jumpT = Math.min(1, this.lumi.jumpT + dt * 4.8);
      const t = this.lumi.jumpT;
      const ease = 1 - (1 - t) * (1 - t);
      this.lumi.x = this.lumi.fromX + (this.lumi.toX - this.lumi.fromX) * ease;
      const arc = Math.sin(t * Math.PI) * 34;
      this.lumi.y = this.lumi.fromY + (this.lumi.toY - this.lumi.fromY) * ease - arc;
      this.fx.emitTrail("lumi", this.lumi.x, this.lumi.y, {
        color: "#fde047",
        width: 11,
        life: 0.24,
        spark: true
      });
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
        this._setPadFlash(cell.r, cell.c, "#38bdf8", 1);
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
          this.phase = "twistPreview";
          this.phaseTimer = 0;
          this.twistPreviewState = computeTwistPreviewState(0);
          this.boardAngle = 0;
          this._twistEntryAngle = 0;
          const wait = this._getWaitPerch();
          this._hopLumiTo(wait.x, wait.y);
          this.synth.playRotate?.();
        } else {
          this._enterGoPhase();
        }
      }
    } else if (this.phase === "twistPreview") {
      this.twistPreviewState = computeTwistPreviewState(this.phaseTimer);
      this.boardAngle = this.twistPreviewState.windupAngle;

      if (this.twistPreviewState.finished) {
        this._twistEntryAngle = this.boardAngle;
        this.phase = "twist";
        this.phaseTimer = 0;
        this.twistState = computeTwistState(0);
        this.synth.playTwistWhoosh();
      }
    } else if (this.phase === "twist") {
      this.twistState = computeTwistState(this.phaseTimer);
      if (this.twistState.stage === "anticipation") {
        this.boardAngle = this._twistEntryAngle * (1 - this.twistState.stageProgress);
      } else {
        this.boardAngle = this.twistState.angle;
      }

      if (this.twistState.finished) {
        // 回転後もランドマーク（90°右位置）を保持したままGO!→Playへ進む
        this.boardAngle = Math.PI / 2;
        this._twistEntryAngle = 0;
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
      for (const item of this.clearSparkQueue) {
        if (!item.fired && this.phaseTimer >= item.triggerAt) {
          item.fired = true;
          const pos = this._cellCenter(item.cell, 0);
          const color = RAINBOW_PALETTE[item.idx % RAINBOW_PALETTE.length];
          this._setPadFlash(item.cell.r, item.cell.c, color, 0.95);
          this.fx.burst(pos.x, pos.y, {
            count: 8,
            colors: [color, "#ffffff", "#fde047"],
            speed: 155,
            size: 4.5,
            gravity: 55
          });
          this.fx.ring(pos.x, pos.y, {
            color,
            startR: this.padRadius * 0.45,
            endR: this.padRadius * 1.85,
            lineWidth: 3.5,
            life: 0.4
          });
        }
      }

      // クリア中はルミが喜び小ジャンプを繰り返す
      if (this.lumi.jumpT >= 1 && this.phaseTimer < STARSTEP_TIMING.clearRoundSec - 0.18 && this.playSequence.length > 0) {
        const lastPos = this._cellCenter(this.playSequence[this.playSequence.length - 1], 0);
        this._hopLumiTo(lastPos.x, lastPos.y);
      }

      if (this.phaseTimer >= STARSTEP_TIMING.clearRoundSec) {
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

  _triggerConstellationCompleteFX() {
    const seq = this.playSequence;

    // (a) つないだ全星パッドへ色相をずらした虹色パレットでリング＆バーストを発火
    seq.forEach((cell, idx) => {
      const pos = this._cellCenter(cell, 0);
      const shifted = RAINBOW_PALETTE.map((_, k) => RAINBOW_PALETTE[(idx + k) % RAINBOW_PALETTE.length]);
      const primary = RAINBOW_PALETTE[idx % RAINBOW_PALETTE.length];
      this._setPadFlash(cell.r, cell.c, primary, 1);
      this.fx.ring(pos.x, pos.y, {
        color: primary,
        startR: this.padRadius * 0.55,
        endR: this.padRadius * 2.15,
        lineWidth: 4,
        life: 0.52
      });
      this.fx.burst(pos.x, pos.y, {
        count: 9,
        colors: shifted,
        speed: 175,
        size: 5,
        gravity: 75
      });
    });

    // (b) 星座重心のスクリーン座標へ大きめのスター爆発＋紙吹雪＋二重波紋リング＋🌟を発火
    const centroidCell = computeConstellationCentroid(seq);
    const cPos = this._cellCenter(centroidCell, 0);
    this.fx.burst(cPos.x, cPos.y, {
      count: 26,
      colors: RAINBOW_PALETTE,
      speed: 260,
      size: 6.5,
      gravity: 65
    });
    this.fx.confetti(cPos.x, cPos.y, {
      count: 30,
      spreadX: 240,
      colors: RAINBOW_PALETTE
    });
    this.fx.pulseVignette("#fde047", 0.28);
    this.fx.ring(cPos.x, cPos.y, {
      color: "#fde047",
      startR: 14,
      endR: this.gridTotalSize * 0.68,
      lineWidth: 6,
      life: 0.65
    });
    this.fx.ring(cPos.x, cPos.y, {
      color: "#f472b6",
      startR: 8,
      endR: this.gridTotalSize * 0.48,
      lineWidth: 4.5,
      life: 0.52
    });
    this.fx.floatSymbol(cPos.x, cPos.y - 24, "🌟", "#fde047", 1.45);
    this.fx.flash("#fde047", 0.16);

    // (c) 全ステップ順に0.06s刻みで星連鎖スパークを遅延発火
    this.clearSparkQueue = seq.map((cell, idx) => ({
      cell,
      idx,
      triggerAt: 0.06 * (idx + 1),
      fired: false
    }));

    this.synth.playRoundClear?.();
  }

  _handlePointerDown(e) {
    if (this.destroyed || this.phase === "done") return;
    if (this.loop && (this.loop.width <= 0 || this.loop.height <= 0)) return;
    if (!Number.isFinite(e?.clientX) || !Number.isFinite(e?.clientY)) return;
    const rect = this.canvas?.getBoundingClientRect?.();
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return;
    e.preventDefault();
    this.synth.unlock();

    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    // Watch / TwistPreview / Twist / GO! 中の早期タップにも非言語の優しいフィードバックを返す
    if (this.phase === "watch" || this.phase === "twistPreview" || this.phase === "twist" || this.phase === "go") {
      this.earlyTapTimer = STARSTEP_TIMING.earlyTapFeedbackSec;
      this.lumi.bounceBackT = 0.65;
      this.fx.ring(px, py, {
        color: "#a78bfa",
        startR: 10,
        endR: 38,
        lineWidth: 3,
        life: 0.35
      });
      const sym = (this.phase === "twist" || this.phase === "twistPreview") ? "↻" : "👀";
      this.fx.floatSymbol(px, py - 18, sym, "#c4b5fd", 0.95);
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
      this.fx.setCombo(this.combo);

      this.stepReactionTimes.push(stepElapsedMs);
      this.isFirstEverStep = false;
      this.idleTimer = 0;
      this.consecutiveMisses = 0;
      this.safetyTriggered = false;
      this.hintCell = null;
      this.assistState = { showPulseHint: false, showHandGuide: false };
      this.lumiMissTimer = 0;

      this._hopLumiTo(pos.x, pos.y);

      const isPerfect = result.grade === "perfect";
      this._setPadFlash(tapped.r, tapped.c, isPerfect ? "#fde047" : "#34d399", 1);

      if (isPerfect) {
        this.fx.burst(pos.x, pos.y, {
          count: 22,
          colors: ["#fde047", "#ffffff", "#38bdf8", "#f472b6"],
          speed: 245,
          size: 6
        });
        // 二重衝撃波リング（ゴールド内輪＋ホワイト外輪）
        this.fx.ring(pos.x, pos.y, {
          color: "#fde047",
          startR: this.padRadius * 0.55,
          endR: this.padRadius * 2.15,
          lineWidth: 5.5,
          life: 0.42
        });
        this.fx.ring(pos.x, pos.y, {
          color: "#ffffff",
          startR: this.padRadius * 0.85,
          endR: this.padRadius * 2.75,
          lineWidth: 3.2,
          life: 0.52
        });
        this.fx.pulseVignette("#fde047", 0.28);
        this.fx.floatSymbol(
          pos.x,
          pos.y - 28,
          this.combo >= 2 ? `👑★×${this.combo}` : "👑★",
          "#fde047",
          1.32
        );
        if (this.combo >= 3) {
          this.fx.confetti(pos.x, pos.y, {
            count: 10,
            spreadX: 150,
            vyMin: -200,
            vyMax: -90,
            life: 0.85
          });
        }
        this.loop.triggerHitStop(0.035);
      } else {
        this.fx.burst(pos.x, pos.y, {
          count: 9,
          colors: ["#34d399", "#7dd3fc"],
          speed: 145,
          size: 4.5
        });
        this.fx.ring(pos.x, pos.y, {
          color: "#34d399",
          startR: this.padRadius * 0.55,
          endR: this.padRadius * 1.55,
          lineWidth: 3.5,
          life: 0.36
        });
        this.fx.floatSymbol(pos.x, pos.y - 24, "✦ いいね", "#6ee7b7", 0.86);
      }

      this.synth.playHop(this.playIndex, isPerfect, this.combo);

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
        this._triggerConstellationCompleteFX();
        this.phase = "clearRound";
        this.phaseTimer = 0;
        this._emitProgress();
      } else {
        this._emitProgress();
      }
    } else {
      // 優しいミス演出（罰せず、正解セルを光らせて段階的に誘導）
      this.combo = 0;
      this.fx.setCombo(0);
      this.consecutiveMisses += 1;
      this.lumi.bounceBackT = 1;
      this.lumiMissTimer = 0.72;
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

      this._setPadFlash(tapped.r, tapped.c, "#fb7185", 0.7);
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
          grad.addColorStop(0, "#090d24");
          grad.addColorStop(1, "#141d46");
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
      grad.addColorStop(0, "#090d24");
      grad.addColorStop(1, "#141d46");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  _render(ctx, w, h, now) {
    // 深宇宙背景（オフスクリーンキャッシュ）
    this._renderBackground(ctx, w, h);

    ctx.save();
    this.fx.applyShake(ctx);

    // 瞬く背景星（10段階固定パレットで毎フレーム文字列生成を回避）
    const tSec = now / 1000;
    for (let i = 0; i < this.bgStars.length; i++) {
      const s = this.bgStars[i];
      const norm = 0.5 + 0.5 * Math.sin(tSec * s.speed + s.phase);
      const palIdx = Math.min(9, Math.max(0, Math.round(norm * 9)));
      ctx.fillStyle = STAR_ALPHA_PALETTE[palIdx];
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
    const activeAngle = (this.phase === "twist" || this.phase === "twistPreview") ? this.boardAngle : 0;

    this._renderConstellationLines(ctx, activeAngle, tSec);

    for (let r = 0; r < gridN; r++) {
      for (let c = 0; c < gridN; c++) {
        this._renderPad(ctx, r, c, pulse, tSec, activeAngle);
      }
    }

    // 回転ツイスト前の「くるっと回るよ！」予兆プレビュー
    if (this.phase === "twistPreview") {
      this._renderTwistPreviewOverlay(ctx, centerX, centerY, tSec);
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

    // 状態に応じた外枠発光（2パス通常描画でshadowBlur撤廃）
    let borderStroke = "";
    let borderWidth = 3;
    let glowWidth = 0;
    let glowAlpha = 0;
    if (this.phase === "go") {
      const gt = Math.min(1, this.phaseTimer / STARSTEP_TIMING.goTransitionSec);
      borderStroke = "#38bdf8";
      borderWidth = 5;
      glowWidth = 11 * (1 - gt * 0.35);
      glowAlpha = 0.28;
    } else if (this.phase === "twistPreview") {
      const glow = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(tSec * 14));
      borderStroke = `rgba(253, 224, 71, ${(0.45 + 0.35 * glow).toFixed(2)})`;
      borderWidth = 4;
      glowWidth = 9;
      glowAlpha = 0.22;
    } else if (this.phase === "twist") {
      borderStroke = `rgba(253, 224, 71, ${(0.55 + 0.45 * this.twistState.plateGlow).toFixed(2)})`;
      borderWidth = 4.5;
      glowWidth = 10.5;
      glowAlpha = 0.25;
    } else if (this.earlyTapTimer > 0) {
      borderStroke = "#c4b5fd";
      borderWidth = 4;
      glowWidth = 9;
      glowAlpha = 0.24;
    } else if (this.phase === "play") {
      const beatFrac = ((this.beatClock % 1) + 1) % 1;
      const pulse = Math.pow(1 - beatFrac, 2);
      const distToBeat = Math.min(beatFrac, 1 - beatFrac);
      const inWindow = distToBeat <= 0.26;
      if (inWindow) {
        borderStroke = "#fde047";
        borderWidth = 4 + pulse * 2.2;
        glowWidth = 10 + pulse * 3;
        glowAlpha = 0.26;
      } else {
        borderStroke = `rgba(56, 189, 248, ${(0.45 + pulse * 0.42).toFixed(2)})`;
        borderWidth = 2.8 + pulse * 2.0;
        glowWidth = 7 + pulse * 3;
        glowAlpha = 0.16;
      }
    } else {
      const beatFrac = ((this.beatClock % 1) + 1) % 1;
      const pulse = Math.pow(1 - beatFrac, 2);
      borderStroke = `rgba(167, 139, 250, ${(0.36 + pulse * 0.36).toFixed(2)})`;
      borderWidth = 2.5 + pulse * 1.5;
    }

    if (glowWidth > 0) {
      ctx.save();
      ctx.strokeStyle = borderStroke;
      ctx.globalAlpha = glowAlpha;
      ctx.lineWidth = glowWidth;
      ctx.stroke();
      ctx.restore();
    }
    ctx.strokeStyle = borderStroke;
    ctx.lineWidth = borderWidth;
    ctx.stroke();

    // 非対称ランドマーク1：上辺中央の太陽タブ突起（回転後は右辺等へ移動し向きを明示）
    this._drawSunTab(ctx, half, {
      borderColor: (this.phase === "twist" || this.phase === "twistPreview") ? "#fde047" : "#fbbf24"
    });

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

  _drawSunTab(ctx, half, { isGhost = false, alpha = 1, borderColor = "#fbbf24" } = {}) {
    ctx.save();
    ctx.translate(0, -half);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = isGhost ? "rgba(253, 224, 71, 0.16)" : "#1e295a";
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 2.5;
    if (isGhost) {
      ctx.setLineDash([4, 3]);
    }
    ctx.beginPath();
    ctx.arc(0, -2, 13, Math.PI, 0, false);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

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
  }

  _renderTwistPreviewOverlay(ctx, centerX, centerY, tSec) {
    const { sweepProgress, ghostAlpha } = this.twistPreviewState;
    const half = (this.gridTotalSize + 24) / 2;
    const guideR = half + 9;
    const tabStartAngle = -Math.PI / 2;
    const tabEndAngle = tabStartAngle + (Math.PI / 2) * sweepProgress;

    ctx.save();
    ctx.translate(centerX, centerY);

    // 1. 盤面外側の太陽タブ移動予兆：上辺中央(-PI/2) → 右辺中央(0) への破線ガイド弧＋ゴースト太陽タブ
    ctx.save();
    ctx.strokeStyle = "rgba(253, 224, 71, 0.22)";
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, guideR, tabStartAngle, 0);
    ctx.stroke();

    if (sweepProgress > 0.02) {
      ctx.strokeStyle = "rgba(253, 224, 71, 0.9)";
      ctx.lineWidth = 3.5;
      ctx.lineCap = "round";
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, guideR, tabStartAngle, tabEndAngle);
      ctx.stroke();
      ctx.setLineDash([]);

      const tipArrow = computeClockwiseArrowHead(0, 0, guideR, tabEndAngle, 10);
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.moveTo(tipArrow.tip.x, tipArrow.tip.y);
      ctx.lineTo(tipArrow.left.x, tipArrow.left.y);
      ctx.lineTo(tipArrow.right.x, tipArrow.right.y);
      ctx.closePath();
      ctx.fill();
    }

    // 90°時計回り先（3時位置）のゴースト太陽タブ
    ctx.save();
    ctx.rotate(Math.PI / 2);
    this._drawSunTab(ctx, half, {
      isGhost: true,
      alpha: ghostAlpha,
      borderColor: "#fde047"
    });
    ctx.restore();
    ctx.restore();

    // 2. 中央スイープ予兆アーク（徐々に伸びる回転アーク＋先端矢印＋きらめき星）
    const startAngle = -Math.PI * 0.7;
    const targetEndAngle = Math.PI * 0.45;
    const curEndAngle = startAngle + (targetEndAngle - startAngle) * sweepProgress;
    const arcRadius = 48;
    const pulseScale = 1 + 0.035 * Math.sin(tSec * 14);

    ctx.save();
    ctx.scale(pulseScale, pulseScale);

    // 予定軌道の薄い背景トラック
    ctx.strokeStyle = "rgba(253, 224, 71, 0.18)";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, 0, arcRadius, startAngle, targetEndAngle);
    ctx.stroke();

    if (sweepProgress > 0.02) {
      ctx.strokeStyle = "rgba(15, 23, 42, 0.55)";
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.arc(0, 0, arcRadius, startAngle, curEndAngle);
      ctx.stroke();

      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.arc(0, 0, arcRadius, startAngle, curEndAngle);
      ctx.stroke();

      const arrow = computeClockwiseArrowHead(0, 0, arcRadius, curEndAngle, 15);
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.moveTo(arrow.tip.x, arrow.tip.y);
      ctx.lineTo(arrow.left.x, arrow.left.y);
      ctx.lineTo(arrow.right.x, arrow.right.y);
      ctx.closePath();
      ctx.fill();

      // 先端に追従するきらめき星
      const sparkX = Math.cos(curEndAngle) * arcRadius;
      const sparkY = Math.sin(curEndAngle) * arcRadius;
      ctx.fillStyle = "#ffffff";
      drawMiniStar(ctx, sparkX, sparkY, 4, 6.5, 2.8);
    }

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
    ctx.fillText("ゴー！", 0, 1);

    ctx.restore();
  }

  _renderPhaseIndicator(ctx, w, tSec) {
    const y = 34;
    const seqLen = this.playSequence.length;
    const gap = 22;
    const startX = w / 2 - ((seqLen - 1) * gap) / 2;

    const icon = this.phase === "watch"
      ? "👀"
      : ((this.phase === "twist" || this.phase === "twistPreview") ? "↻" : "✨");

    ctx.save();
    const iconX = startX - 30;
    const emphasizeEarly = this.earlyTapTimer > 0 &&
      (this.phase === "watch" || this.phase === "twistPreview" || this.phase === "twist" || this.phase === "go");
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
      } else if (this.phase === "twist" || this.phase === "twistPreview") {
        fill = "#fde047";
        r = this.phase === "twistPreview" ? 7 + 0.8 * Math.sin(tSec * 12 + i * 0.5) : 7;
      } else if ((this.phase === "play" || this.phase === "go") && i < this.playIndex) {
        fill = "#fde047";
        r = 7.5;
      } else if (this.phase === "clearRound") {
        const dotHue = Math.round((tSec * 280 + i * 48) % 360);
        fill = `hsl(${dotHue}, 95%, 66%)`;
        r = 8.5 + 1.2 * Math.sin(tSec * 16 + i * 0.8);
      }

      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _renderConstellationLines(ctx, angle, tSec = 0) {
    if (this.phase === "clearRound") {
      const activeList = this.playSequence.slice(0, this.playIndex);
      if (activeList.length < 2) return;

      const pts = activeList.map((cell) => this._cellCenter(cell, angle));
      const coreWidth = 5.5 + 2 * Math.sin(tSec * 18);

      for (let idx = 0; idx < pts.length - 1; idx++) {
        const p0 = pts[idx];
        const p1 = pts[idx + 1];
        const hueA = Math.round((tSec * 260 + idx * 35) % 360);
        const hueB = Math.round((tSec * 260 + (idx + 1) * 55) % 360);
        const auraPulse = 0.5 + 0.5 * Math.sin(tSec * 14 + idx * 0.9);

        // (a) 半透明の虹色オーラ線
        ctx.save();
        ctx.globalAlpha = 0.36 + 0.16 * auraPulse;
        ctx.strokeStyle = `hsl(${hueA}, 95%, 68%)`;
        ctx.lineWidth = 11 + 4 * auraPulse;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
        ctx.restore();

        // (b) グラデーションによる鮮明な虹色脈動コア線
        const segGrad = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
        segGrad.addColorStop(0, `hsl(${hueA}, 98%, 72%)`);
        segGrad.addColorStop(1, `hsl(${hueB}, 98%, 72%)`);
        ctx.save();
        ctx.strokeStyle = segGrad;
        ctx.lineWidth = coreWidth;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
        ctx.restore();
      }

      // (c) 全辺を周回する光のスパーク粒（白光円 + drawMiniStar）
      for (let k = 0; k < 2; k++) {
        const u = ((this.phaseTimer * 1.45 + tSec * 0.35 + k * 0.5) % 1 + 1) % 1;
        const sp = samplePolylinePoint(pts, u);
        ctx.save();
        ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        drawMiniStar(ctx, sp.x, sp.y, 4, 6.5, 2.8);
        ctx.restore();
      }
      return;
    }

    let activeList = null;
    let activeCount = 0;
    let strokeStyle = "rgba(56, 189, 248, 0.55)";
    let lineDash = [];
    let alpha = 1;

    if (this.phase === "watch") {
      activeList = this.sequence;
      activeCount = Math.min(this.sequence.length, Math.max(0, this.watchIndex + 1));
      strokeStyle = "rgba(56, 189, 248, 0.65)";
      lineDash = [8, 8];
    } else if (this.phase === "twistPreview") {
      activeList = this.sequence;
      activeCount = this.sequence.length;
      alpha = 0.65 + 0.30 * Math.sin(tSec * 12);
      strokeStyle = "rgba(253, 224, 71, 0.85)";
      lineDash = [8, 6];
    } else if (this.phase === "twist") {
      activeList = this.sequence;
      activeCount = this.sequence.length;
      alpha = this.twistState.afterimageAlpha;
      strokeStyle = "rgba(253, 224, 71, 0.72)";
      lineDash = [8, 6];
    } else if (this.phase === "play") {
      activeList = this.playSequence;
      activeCount = Math.min(this.playSequence.length, this.playIndex);
      strokeStyle = "rgba(253, 224, 71, 0.78)";
    }

    if (!activeList || activeCount < 2 || alpha <= 0.02) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.setLineDash(lineDash);
    ctx.beginPath();
    for (let idx = 0; idx < activeCount; idx++) {
      const p = this._cellCenter(activeList[idx], angle);
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  _renderPad(ctx, r, c, pulse, tSec, angle) {
    const pos = this._cellCenter({ r, c }, angle);
    const slot = this.padFlash[r * this.params.gridSize + c];
    const flash = slot && slot.alpha > 0 ? slot : null;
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
    let twistOrderAlpha = 0;
    if (this.phase === "twistPreview") {
      twistOrderAlpha = 0.68 + 0.30 * Math.sin(tSec * 12);
    } else if (this.phase === "twist" && this.twistState.afterimageAlpha > 0.02) {
      twistOrderAlpha = this.twistState.afterimageAlpha;
    }
    if (twistOrderAlpha > 0.02) {
      for (let i = 0; i < this.sequence.length; i++) {
        if (this.sequence[i].r === r && this.sequence[i].c === c) {
          twistOrder = i;
          break;
        }
      }
    }

    let visitedOrder = -1;
    if (this.phase === "play" || this.phase === "clearRound") {
      for (let i = 0; i < this.playIndex && i < this.playSequence.length; i++) {
        if (this.playSequence[i].r === r && this.playSequence[i].c === c) {
          visitedOrder = i;
          break;
        }
      }
    }
    const isVisitedPlay = visitedOrder >= 0;

    const isNextInPlay = this.phase === "play" &&
      this.playIndex < this.playSequence.length &&
      this.playSequence[this.playIndex].r === r &&
      this.playSequence[this.playIndex].c === c;

    ctx.save();
    // ベースパッド（踏破済みは二重実線外枠＋明度差で未踏破と分離）
    const radius = this.padRadius + (flash ? flash.alpha * 5 : 0);
    ctx.fillStyle = isVisitedPlay
      ? "rgba(14, 116, 144, 0.92)"
      : "rgba(30, 41, 82, 0.9)";
    ctx.strokeStyle = isVisitedPlay
      ? "rgba(253, 224, 71, 0.92)"
      : "rgba(125, 211, 252, 0.35)";
    ctx.lineWidth = isVisitedPlay ? 3.5 : 3;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (isVisitedPlay) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, Math.max(6, radius - 5), 0, Math.PI * 2);
      ctx.stroke();
    }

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

    // TwistPreview / Twist中の淡い星点灯残像（プレートと一緒に回転）
    if (twistOrder >= 0) {
      const a = twistOrderAlpha;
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

    // ラウンドクリア時：全踏破星の外周に虹色パルスリングを描画
    if (this.phase === "clearRound" && isVisitedPlay) {
      const padHue = Math.round((tSec * 260 + visitedOrder * 45) % 360);
      const ringPulse = 0.5 + 0.5 * Math.sin(tSec * 15 + visitedOrder * 0.8);
      ctx.strokeStyle = `hsl(${padHue}, 95%, 68%)`;
      ctx.lineWidth = 3.5 + 1.5 * ringPulse;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius + 5 + 4 * ringPulse, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Play中の常時ビート収縮リング（高DDA hintPulse=0 時も全未踏破パッドでリズム脈動を維持しネタバレなし）
    const beatFrac = ((this.beatClock % 1) + 1) % 1;
    const distToBeat = Math.min(beatFrac, 1 - beatFrac);
    if (this.phase === "play" && !isVisitedPlay) {
      const inWin = distToBeat <= 0.26;
      const strength = Math.max(0.28, this.params.hintPulse);
      const ringR = radius + (14 + 10 * strength) * (1 - beatFrac);
      const baseAlpha = inWin
        ? 0.42 + 0.35 * (1 - distToBeat / 0.26)
        : 0.14 + 0.26 * strength;
      ctx.strokeStyle = inWin
        ? `rgba(253, 224, 71, ${baseAlpha.toFixed(2)})`
        : `rgba(125, 211, 252, ${baseAlpha.toFixed(2)})`;
      ctx.lineWidth = inWin ? 3 : 2.0;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, ringR, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 無操作救済・ミス後のヒント脈動＋回転破線ターゲット照準（外周4点クロスヘア刻み＋太破線リング）
    if (isHint || (isNextInPlay && this.assistState.showPulseHint)) {
      const glow = 0.55 + 0.45 * Math.sin(tSec * 9);
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate(tSec * 1.8);

      ctx.strokeStyle = `rgba(253, 224, 71, ${glow.toFixed(2)})`;
      ctx.lineWidth = 3.8;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, radius + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // 外周4点クロスヘア刻み（常時ビート収縮リングと形状で完全分離）
      const tickIn = radius + 3;
      const tickOut = radius + 13;
      ctx.lineCap = "round";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 4.6;
      for (let k = 0; k < 4; k++) {
        const a = (Math.PI / 2) * k;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * tickIn, Math.sin(a) * tickIn);
        ctx.lineTo(Math.cos(a) * tickOut, Math.sin(a) * tickOut);
        ctx.stroke();
      }
      ctx.strokeStyle = "#0284c7";
      ctx.lineWidth = 2.2;
      for (let k = 0; k < 4; k++) {
        const a = (Math.PI / 2) * k;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * tickIn, Math.sin(a) * tickIn);
        ctx.lineTo(Math.cos(a) * tickOut, Math.sin(a) * tickOut);
        ctx.stroke();
      }
      ctx.restore();

      const targetRingR = radius + 22 * (1 - beatFrac);
      ctx.strokeStyle = "rgba(56, 189, 248, 0.85)";
      ctx.lineWidth = 3;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, targetRingR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 発光エフェクト（誤タップ時はパッド中央に「✕」を重ねて正解発光と明確分離）
    if (flash && flash.alpha > 0) {
      ctx.fillStyle = flash.color;
      ctx.globalAlpha = flash.alpha * 0.78;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
      ctx.fill();

      if (flash.color === "#fb7185") {
        const xr = radius * 0.44;
        ctx.save();
        ctx.globalAlpha = Math.min(1, flash.alpha * 1.1);
        ctx.lineCap = "round";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 5.4;
        ctx.beginPath();
        ctx.moveTo(pos.x - xr, pos.y - xr);
        ctx.lineTo(pos.x + xr, pos.y + xr);
        ctx.moveTo(pos.x + xr, pos.y - xr);
        ctx.lineTo(pos.x - xr, pos.y + xr);
        ctx.stroke();

        ctx.strokeStyle = "#fb923c";
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(pos.x - xr, pos.y - xr);
        ctx.lineTo(pos.x + xr, pos.y + xr);
        ctx.moveTo(pos.x + xr, pos.y - xr);
        ctx.lineTo(pos.x - xr, pos.y + xr);
        ctx.stroke();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }

    // 中央の星マーク
    ctx.fillStyle = (flash && flash.alpha > 0.3 && flash.color !== "#fb7185") || isVisitedPlay
      ? "#fde047"
      : `rgba(186, 230, 253, ${(0.34 + pulse * 0.22).toFixed(2)})`;
    drawMiniStar(ctx, pos.x, pos.y, 5, this.padRadius * 0.36, this.padRadius * 0.17);

    // 踏破済みパッド（Play/ClearRound中）の右上「✓」チェックバッジ
    if (isVisitedPlay) {
      const cx = pos.x + radius * 0.62;
      const cy = pos.y - radius * 0.62;
      ctx.save();
      ctx.fillStyle = "#0f172a";
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#fde047";
      ctx.font = "900 10.5px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("✓", cx, cy + 0.5);
      ctx.restore();
    }

    // Watch中・TwistPreview・Twist残像中の順番番号ドット（始点と順番の記銘支援）
    const orderIdx = watchOrder >= 0 ? watchOrder : twistOrder;
    if (orderIdx >= 0) {
      const badgeAlpha = twistOrder >= 0 ? twistOrderAlpha : 1;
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
    const beatFrac = ((this.beatClock % 1) + 1) % 1;
    const isMiss = this.lumiMissTimer > 0 || (this.phase === "play" && this.lumi.bounceBackT > 0);
    renderLumiCharacter(ctx, {
      x: this.lumi.x + wobble,
      y: this.lumi.y + bob,
      scaleX: this.lumi.scaleX,
      scaleY: this.lumi.scaleY,
      combo: this.combo,
      isMiss,
      beatFrac,
      tSec,
      isWatch: this.phase === "watch"
    });
  }

  _renderFingerGuide(ctx, x, y, tSec) {
    const tapOffset = Math.abs(Math.sin(tSec * 4.5)) * 14;
    ctx.save();
    ctx.translate(x + 12, y + 26 + tapOffset);
    ctx.fillStyle = "rgba(15, 23, 42, 0.42)";
    ctx.beginPath();
    ctx.arc(0, 2, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = "34px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("👆", 0, 0);
    ctx.restore();
  }
}
