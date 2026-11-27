/**
 * Game 1: StarStep（記憶 × リズム空間ホップ）Canvas エンジン
 * 60fps・高DPI・無音ビジュアルビート・回転ツイスト・ノンバーバルオンボーディング完備。
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX, drawMiniStar } from "../core/particles.js";
import { getStarStepParams } from "../core/dda.js";
import {
  generateStarSequence,
  transformSequence,
  evaluateStarTap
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

    this.round = 0;
    this.sessionHits = 0;
    this.sessionAttempts = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.starsEarned = 0;

    // フェーズ: "watch" | "twist" | "play" | "clearRound" | "done"
    this.phase = "watch";
    this.phaseTimer = 0;

    this.params = getStarStepParams(this.storage.getActiveProfile().games.starStep.skill);
    this.sequence = [];
    this.playSequence = [];
    this.watchIndex = 0;
    this.playIndex = 0;
    this.stepStartTime = 0;
    this.beatClock = 0;
    this.lastBeatCount = -1;

    // 盤面回転アニメーション（DDA高レベル時）
    this.willTwist = false;
    this.boardAngle = 0;

    // ルミ（主人公）アニメーション状態
    this.lumi = {
      x: 0, y: 0,
      fromX: 0, fromY: 0,
      toX: 0, toY: 0,
      jumpT: 1,
      scaleX: 1, scaleY: 1,
      bounceBackT: 0
    };

    // ヒント・オンボーディング
    this.showOnboardingHand = true;
    this.hintCell = null;
    this.hintTimer = 0;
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
    const usableW = w - 32;
    const usableH = h - 130;
    const side = Math.min(usableW, usableH, 380);
    this.gridTotalSize = side;
    this.cellStep = side / gridN;
    this.padRadius = Math.max(26, Math.min(44, this.cellStep * 0.37));
    this.gridOriginX = (w - side) / 2;
    this.gridOriginY = (h - side) / 2 + 16;

    // リサイズ時にルミ位置を中央付近に収める
    if (this.lumi.x === 0 && this.lumi.y === 0) {
      this.lumi.x = w / 2;
      this.lumi.y = this.gridOriginY - 34;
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

  start() {
    this._startRound();
    this.loop.start();
  }

  destroy() {
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    this.loop.destroy();
  }

  _startRound() {
    const profile = this.storage.getActiveProfile();
    this.params = getStarStepParams(profile.games.starStep.skill);
    this._computeLayout(this.loop.width, this.loop.height);

    const isFirstEver = this.round === 0 && profile.games.starStep.plays === 0;
    const seqLen = isFirstEver ? Math.min(2, this.params.sequenceLength) : this.params.sequenceLength;

    this.sequence = generateStarSequence(this.params.gridSize, seqLen);
    this.willTwist = this.round > 0 && this.params.rotateTwist && Math.random() < this.params.rotateChance;
    this.playSequence = this.willTwist
      ? transformSequence(this.sequence, this.params.gridSize, 1)
      : this.sequence.slice();

    this.phase = "watch";
    this.phaseTimer = 0;
    this.watchIndex = -1;
    this.playIndex = 0;
    this.boardAngle = 0;
    this.hintCell = null;
    this.hintTimer = 0;
    this.showOnboardingHand = this.round === 0;

    // ルミを盤面の上端に待機させる
    const waitX = this.loop.width / 2;
    const waitY = Math.max(58, this.gridOriginY - 36);
    this.lumi.x = waitX;
    this.lumi.y = waitY;
    this.lumi.fromX = waitX;
    this.lumi.fromY = waitY;
    this.lumi.toX = waitX;
    this.lumi.toY = waitY;
    this.lumi.jumpT = 1;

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

  _update(dt, now) {
    this.fx.update(dt);

    // ビートクロック進行（無音ビジュアルビートの核）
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
      v.alpha -= dt * 2.4;
      if (v.alpha <= 0) this.padFlash.delete(k);
    }

    if (this.hintTimer > 0) {
      this.hintTimer = Math.max(0, this.hintTimer - dt);
      if (this.hintTimer === 0) this.hintCell = null;
    }

    // ルミのジャンプ補間
    if (this.lumi.jumpT < 1) {
      this.lumi.jumpT = Math.min(1, this.lumi.jumpT + dt * 4.6);
      const t = this.lumi.jumpT;
      const ease = 1 - (1 - t) * (1 - t);
      this.lumi.x = this.lumi.fromX + (this.lumi.toX - this.lumi.fromX) * ease;
      const arc = Math.sin(t * Math.PI) * 38;
      this.lumi.y = this.lumi.fromY + (this.lumi.toY - this.lumi.fromY) * ease - arc;
      // スクワッシュ＆ストレッチ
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
      const cueInterval = Math.max(0.46, beatSec * 0.92);
      const expectedIdx = Math.floor((this.phaseTimer - 0.45) / cueInterval);

      if (expectedIdx > this.watchIndex && expectedIdx < this.sequence.length) {
        this.watchIndex = expectedIdx;
        const cell = this.sequence[this.watchIndex];
        const pos = this._cellCenter(cell);
        this.padFlash.set(`${cell.r},${cell.c}`, { color: "#38bdf8", alpha: 1 });
        this.fx.ring(pos.x, pos.y, { color: "#38bdf8", startR: this.padRadius * 0.7, endR: this.padRadius * 1.6 });
        this.synth.playStepCue(this.watchIndex);
      }

      const endTime = 0.45 + this.sequence.length * cueInterval + 0.42;
      if (this.phaseTimer >= endTime) {
        if (this.willTwist) {
          this.phase = "twist";
          this.phaseTimer = 0;
          this.synth.playTwistWhoosh();
        } else {
          this.phase = "play";
          this.phaseTimer = 0;
          this.stepStartTime = now;
        }
      }
    } else if (this.phase === "twist") {
      const twistDuration = 0.78;
      const t = Math.min(1, this.phaseTimer / twistDuration);
      // スムーズイージングで90度回転
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      this.boardAngle = ease * (Math.PI / 2);

      if (t >= 1) {
        this.boardAngle = 0;
        this.phase = "play";
        this.phaseTimer = 0;
        this.stepStartTime = now;
      }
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
    e.preventDefault();
    this.synth.unlock();
    if (this.phase !== "play") return;

    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    // 最も近いセルを検索（ヒット判定を少し大きめにして5歳児の誤タップを防ぐ）
    let tapped = null;
    let bestDist = this.cellStep * 0.56;

    for (let r = 0; r < this.params.gridSize; r++) {
      for (let c = 0; c < this.params.gridSize; c++) {
        const pos = this._cellCenter({ r, c });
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
    const reactionMs = performance.now() - this.stepStartTime;

    this.sessionAttempts += 1;
    const pos = this._cellCenter(tapped);

    if (result.hit) {
      this.sessionHits += 1;
      this.combo += 1;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.showOnboardingHand = false;
      this.hintCell = null;

      // ルミをジャンプさせる
      this.lumi.fromX = this.lumi.x;
      this.lumi.fromY = this.lumi.y;
      this.lumi.toX = pos.x;
      this.lumi.toY = pos.y;
      this.lumi.jumpT = 0;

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
        // ラウンドクリア時にDDAを更新
        this.storage.recordAttempt("starStep", {
          success: true,
          reactionMs,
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
      // 優しいミス演出（罰せず、正解セルをほのかに光らせて誘導）
      this.combo = 0;
      this.lumi.bounceBackT = 1;
      const ddaRes = this.storage.recordAttempt("starStep", {
        success: false,
        reactionMs,
        targetMs: this.params.targetReactionMs
      });

      this.padFlash.set(`${tapped.r},${tapped.c}`, { color: "#fb7185", alpha: 0.7 });
      this.fx.shake(4, 0.14);
      this.synth.playGentleMiss();

      this.hintCell = expected;
      this.hintTimer = 1.6;
      if (ddaRes && ddaRes.safetyTriggered) {
        this.showOnboardingHand = true;
      }
      this._emitProgress();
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

    // ビジュアルビート・オーラ（無音でもリズムを感じる！）
    const beatFrac = this.beatClock % 1;
    const pulse = Math.pow(1 - beatFrac, 2);
    const centerX = this.gridOriginX + this.gridTotalSize / 2;
    const centerY = this.gridOriginY + this.gridTotalSize / 2;

    ctx.save();
    ctx.strokeStyle = this.phase === "play"
      ? `rgba(56, 189, 248, ${(0.12 + pulse * 0.35).toFixed(2)})`
      : `rgba(167, 139, 250, ${(0.1 + pulse * 0.2).toFixed(2)})`;
    ctx.lineWidth = 3 + pulse * 4;
    ctx.beginPath();
    ctx.arc(centerX, centerY, this.gridTotalSize * (0.56 + (1 - beatFrac) * 0.08), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 上部フェーズアイコン（完全ノンバーバル: 目 / 回転矢印 / 進捗ドット）
    this._renderPhaseIndicator(ctx, w);

    // 盤面コンテナ（回転ツイスト時は全体が回る）
    ctx.save();
    if (this.phase === "twist") {
      ctx.translate(centerX, centerY);
      ctx.rotate(this.boardAngle);
      ctx.translate(-centerX, -centerY);
    }

    // 星座の軌跡ライン（Watch中またはPlay中）
    this._renderConstellationLines(ctx);

    // 星パッドグリッド
    const gridN = this.params.gridSize;
    for (let r = 0; r < gridN; r++) {
      for (let c = 0; c < gridN; c++) {
        this._renderPad(ctx, r, c, pulse, tSec);
      }
    }
    ctx.restore();

    // 回転ツイスト中の大きな回転アークアイコン
    if (this.phase === "twist") {
      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, 48, -Math.PI * 0.7, Math.PI * 0.45);
      ctx.stroke();
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.moveTo(16, 46);
      ctx.lineTo(2, 34);
      ctx.lineTo(2, 58);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 主人公「ルミ」の描画
    this._renderLumi(ctx, tSec);

    // 初回オンボーディング指アイコン
    if (this.phase === "play" && this.showOnboardingHand && this.playIndex < this.playSequence.length) {
      const targetPos = this._cellCenter(this.playSequence[this.playIndex]);
      this._renderFingerGuide(ctx, targetPos.x, targetPos.y, tSec);
    }

    // パーティクル・波紋・フラッシュ
    this.fx.render(ctx, w, h);
    ctx.restore();
  }

  _renderPhaseIndicator(ctx, w) {
    const y = 34;
    const seqLen = this.playSequence.length;
    const gap = 22;
    const startX = w / 2 - ((seqLen - 1) * gap) / 2;

    // 左側にフェーズ象徴アイコン（完全ノンバーバル: 見る / 回転 / タップOK）
    const icon = this.phase === "watch" ? "👀" : (this.phase === "twist" ? "↻" : "✨");
    ctx.save();
    ctx.font = "22px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(icon, startX - 28, y);
    ctx.restore();

    for (let i = 0; i < seqLen; i++) {
      const x = startX + i * gap;
      let fill = "rgba(148, 163, 184, 0.35)";
      let r = 6;

      if (this.phase === "watch" && i <= this.watchIndex) {
        fill = "#38bdf8";
        r = i === this.watchIndex ? 9 : 7;
      } else if (this.phase === "play" && i < this.playIndex) {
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

  _renderConstellationLines(ctx) {
    const activeList = this.phase === "watch"
      ? this.sequence.slice(0, Math.max(0, this.watchIndex + 1))
      : (this.phase === "play" || this.phase === "clearRound"
        ? this.playSequence.slice(0, this.playIndex)
        : []);

    if (activeList.length < 2) return;

    ctx.save();
    ctx.strokeStyle = this.phase === "watch" ? "rgba(56, 189, 248, 0.55)" : "rgba(253, 224, 71, 0.72)";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.setLineDash(this.phase === "watch" ? [8, 8] : []);
    ctx.beginPath();
    activeList.forEach((cell, idx) => {
      const p = this._cellCenter(cell);
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    ctx.restore();
  }

  _renderPad(ctx, r, c, pulse, tSec) {
    const pos = this._cellCenter({ r, c });
    const key = `${r},${c}`;
    const flash = this.padFlash.get(key);
    const isHint = this.hintCell && this.hintCell.r === r && this.hintCell.c === c;
    const isNextInPlay = this.phase === "play" &&
      this.playIndex < this.playSequence.length &&
      this.playSequence[this.playIndex].r === r &&
      this.playSequence[this.playIndex].c === c;

    ctx.save();
    // ベースパッド
    const radius = this.padRadius + (flash ? flash.alpha * 5 : 0);
    ctx.fillStyle = "rgba(30, 41, 82, 0.9)";
    ctx.strokeStyle = "rgba(125, 211, 252, 0.35)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // ヒント脈動（ミス後、または5歳向け低skill時のほのかな補助）
    if (isHint) {
      const glow = 0.45 + 0.45 * Math.sin(tSec * 9);
      ctx.strokeStyle = `rgba(56, 189, 248, ${glow.toFixed(2)})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius + 5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (isNextInPlay && this.params.hintPulse > 0.35 && this.showOnboardingHand) {
      // ビート収縮リング（オンボーディング時）
      const ringR = radius + 22 * (1 - (this.beatClock % 1));
      ctx.strokeStyle = "rgba(253, 224, 71, 0.65)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, ringR, 0, Math.PI * 2);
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
    ctx.fillStyle = flash && flash.alpha > 0.3
      ? "#ffffff"
      : `rgba(186, 230, 253, ${(0.32 + pulse * 0.22).toFixed(2)})`;
    drawMiniStar(ctx, pos.x, pos.y, 5, this.padRadius * 0.36, this.padRadius * 0.17);
    ctx.restore();
  }

  _renderLumi(ctx, tSec) {
    const bob = this.lumi.jumpT >= 1 ? Math.sin(tSec * 5) * 3 : 0;
    const wobble = this.lumi.bounceBackT > 0 ? Math.sin(this.lumi.bounceBackT * Math.PI * 4) * 7 : 0;

    ctx.save();
    ctx.translate(this.lumi.x + wobble, this.lumi.y + bob);
    ctx.scale(this.lumi.scaleX, this.lumi.scaleY);

    // やわらかいグロー
    ctx.fillStyle = "rgba(253, 224, 71, 0.24)";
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
