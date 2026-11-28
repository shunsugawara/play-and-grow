/**
 * Game 6: ReadHop（よんで ぴょん！）音読 × 読解アクション Canvas エンジン
 * 小学1年生レベルの分かち書き文章（小1漢字ふりがな付き）を1文節ずつ音読してホップし、
 * 読み終えたらお話に合う星バブルをキャッチする統合型ゲーム。
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX, drawMiniStar } from "../core/particles.js";
import { getReadHopParams } from "../core/dda.js";
import {
  selectReadDeck,
  buildReadQuizChoices,
  evaluateReadChoice,
  chunkToReadingText,
  storyToFullReading
} from "./readHopLogic.js";

const TOTAL_STORIES = 4;

export class ReadHopGame {
  constructor(canvas, { storage, synth, onProgress, onComplete }) {
    this.canvas = canvas;
    this.storage = storage;
    this.synth = synth;
    this.onProgress = onProgress;
    this.onComplete = onComplete;

    this.fx = new JuiceFX();
    this.bgStars = Array.from({ length: 42 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.8 + Math.random() * 1.6,
      phase: Math.random() * Math.PI * 2
    }));

    this.destroyed = false;
    this.timers = [];
    this.done = false;

    this.storyIndex = 0;
    this.deck = [];
    this.currentStory = null;
    this.chunkIndex = 0;

    // フェーズ: "reading" | "quiz" | "clearStory" | "done"
    this.phase = "reading";
    this.clearTimer = 0;

    this.sessionHits = 0;
    this.sessionAttempts = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.starsEarned = 0;

    this.params = getReadHopParams(this.storage.getActiveProfile().games.readHop.skill);
    this.stepStartTime = 0;
    this.showOnboardingHand = true;

    // 主人公ルミのステップジャンプ状態
    this.lumi = {
      x: 60, y: 70,
      fromX: 60, fromY: 70,
      toX: 60, toY: 70,
      jumpT: 1,
      scaleX: 1, scaleY: 1,
      cheerTimer: 0
    };

    // 読解クイズバブル配列
    this.bubbles = [];

    // レイアウトキャッシュ
    this.stageH = 128;
    this.chunkRects = [];
    this.btnListenRect = { x: 0, y: 0, w: 0, h: 0 };
    this.btnReadRect = { x: 0, y: 0, w: 0, h: 0 };

    this._onPointerDown = this._handlePointerDown.bind(this);
    this.canvas.addEventListener("pointerdown", this._onPointerDown);

    this.loop = new GameLoop(canvas, {
      onUpdate: (dt, now) => this._update(dt, now),
      onRender: (ctx, w, h, now) => this._render(ctx, w, h, now),
      onResize: (w, h) => this._computeLayout(w, h)
    });
  }

  _schedule(fn, ms) {
    const id = setTimeout(() => {
      if (!this.destroyed) fn();
    }, ms);
    this.timers.push(id);
  }

  _computeLayout(w, h) {
    this.stageH = Math.max(108, Math.min(138, Math.round(h * 0.21)));

    // 下部コントロールバー
    const barH = 60;
    const barY = h - barH - 18;
    const padX = 16;
    const listenW = Math.max(76, Math.round((w - padX * 2) * 0.25));
    const gap = 12;
    this.btnListenRect = { x: padX, y: barY, w: listenW, h: barH };
    this.btnReadRect = {
      x: padX + listenW + gap,
      y: barY,
      w: w - padX * 2 - listenW - gap,
      h: barH
    };

    this._layoutChunkRects(w, h);
    this._syncLumiPosition(false, w);
  }

  _layoutChunkRects(w, h) {
    if (!this.currentStory) {
      this.chunkRects = [];
      return;
    }
    const count = this.currentStory.chunks.length;
    const cols = 2;
    const rows = Math.ceil(count / cols);
    const padX = 16;
    const gapX = 12;
    const gapY = 12;

    if (this.phase === "quiz" || this.phase === "clearStory") {
      // クイズ中は文章をコンパクトに上へ寄せて見返せるようにする
      const topY = this.stageH + 10;
      const boxH = Math.min(46, Math.floor((h * 0.24) / rows));
      const boxW = (w - padX * 2 - gapX) / cols;
      this.chunkRects = this.currentStory.chunks.map((_, i) => {
        const r = Math.floor(i / cols);
        const c = i % cols;
        return {
          x: padX + c * (boxW + gapX),
          y: topY + r * (boxH + 8),
          w: boxW,
          h: boxH
        };
      });
      return;
    }

    const availTop = this.stageH + 16;
    const availBottom = this.btnReadRect.y - 16;
    const availH = Math.max(180, availBottom - availTop);
    const boxW = (w - padX * 2 - gapX) / cols;
    const boxH = Math.min(92, Math.max(66, Math.floor((availH - gapY * (rows - 1)) / rows)));
    const totalH = rows * boxH + (rows - 1) * gapY;
    const startY = availTop + Math.max(0, (availH - totalH) / 2);

    this.chunkRects = this.currentStory.chunks.map((_, i) => {
      const r = Math.floor(i / cols);
      const c = i % cols;
      return {
        x: padX + c * (boxW + gapX),
        y: startY + r * (boxH + gapY),
        w: boxW,
        h: boxH
      };
    });
  }

  _stonePos(stepIdx, w = this.loop ? this.loop.width : 360) {
    const count = this.currentStory ? this.currentStory.chunks.length : 4;
    const totalNodes = count + 1; // スタート + 各文節の足場
    const margin = 38;
    const span = Math.max(120, w - margin * 2);
    const x = margin + (span * Math.min(stepIdx, totalNodes - 1)) / Math.max(1, totalNodes - 1);
    const y = this.stageH * 0.68;
    return { x, y };
  }

  _syncLumiPosition(animate = false, w = this.loop ? this.loop.width : 360) {
    const pos = this._stonePos(this.chunkIndex, w);
    if (!animate) {
      this.lumi.x = pos.x;
      this.lumi.y = pos.y - 24;
      this.lumi.fromX = this.lumi.x;
      this.lumi.fromY = this.lumi.y;
      this.lumi.toX = this.lumi.x;
      this.lumi.toY = this.lumi.y;
      this.lumi.jumpT = 1;
    } else {
      this.lumi.fromX = this.lumi.x;
      this.lumi.fromY = this.lumi.y;
      this.lumi.toX = pos.x;
      this.lumi.toY = pos.y - 24;
      this.lumi.jumpT = 0;
    }
  }

  start() {
    this.params = getReadHopParams(this.storage.getActiveProfile().games.readHop.skill);
    this.deck = selectReadDeck(this.params.maxTier, TOTAL_STORIES);
    this._loadStory(0);
    this.loop.start();
  }

  destroy() {
    this.destroyed = true;
    this.timers.forEach((id) => clearTimeout(id));
    this.timers.length = 0;
    this.synth.stopSpeech();
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    this.loop.destroy();
  }

  _loadStory(idx) {
    this.storyIndex = idx;
    this.params = getReadHopParams(this.storage.getActiveProfile().games.readHop.skill);
    this.currentStory = this.deck[idx % this.deck.length];
    this.chunkIndex = 0;
    this.phase = "reading";
    this.bubbles = [];
    this.showOnboardingHand = idx === 0;
    this.stepStartTime = performance.now();

    this._layoutChunkRects(this.loop.width, this.loop.height);
    this._syncLumiPosition(false);
    this._emitProgress();
  }

  _emitProgress() {
    if (this.onProgress) {
      this.onProgress({
        current: this.storyIndex,
        total: TOTAL_STORIES,
        combo: this.combo,
        skill: this.storage.getActiveProfile().games.readHop.skill
      });
    }
  }

  _enterQuizPhase() {
    this.phase = "quiz";
    this._layoutChunkRects(this.loop.width, this.loop.height);

    const w = this.loop.width;
    const h = this.loop.height;
    const choices = buildReadQuizChoices(this.currentStory);

    const lastRect = this.chunkRects[this.chunkRects.length - 1];
    const quizTop = (lastRect ? lastRect.y + lastRect.h : this.stageH + 100) + 34;
    const quizCenterY = quizTop + Math.max(76, (h - quizTop - 26) * 0.48);
    const radius = Math.min(54, Math.max(44, Math.floor((w - 52) / 6.3)));

    const xs = [w * 0.22, w * 0.50, w * 0.78];
    this.bubbles = choices.map((ch, idx) => ({
      ...ch,
      baseX: xs[idx],
      baseY: quizCenterY + (idx === 1 ? -18 : 14),
      x: xs[idx],
      y: h + 80, // 下からふわっと浮上！
      radius,
      phase: idx * 2.1,
      eliminated: false,
      popScale: 1,
      wobble: 0
    }));

    this.stepStartTime = performance.now();
  }

  _advanceChunk() {
    if (this.phase !== "reading" || this.done) return;
    const rect = this.chunkRects[this.chunkIndex];
    const spoken = chunkToReadingText(this.currentStory.chunks[this.chunkIndex]);

    this.showOnboardingHand = false;
    this.chunkIndex += 1;
    this._syncLumiPosition(true);
    this.synth.playHop(this.chunkIndex - 1, true);

    if (rect) {
      const cx = rect.x + rect.w / 2;
      const cy = rect.y + rect.h / 2;
      this.fx.burst(cx, cy, {
        count: 10,
        colors: [this.currentStory.color, "#fde047", "#38bdf8"],
        speed: 150,
        size: 4.5
      });
      this.fx.ring(cx, cy, { color: "#fde047", startR: 16, endR: 68, lineWidth: 4 });
    }

    // 音ON時は読んだ文節の心地よい確認読み上げではなく、自分の声の邪魔をしないよう効果音のみ
    // （「🔊 きく」ボタンでお手本を聴ける！）
    void spoken;

    if (this.chunkIndex >= this.currentStory.chunks.length) {
      // 全文節を読み終えた！読解アクションへ！
      this.lumi.cheerTimer = 0.6;
      this.synth.playCharClear();
      this._schedule(() => {
        if (this.phase === "reading" && !this.done) {
          this._enterQuizPhase();
        }
      }, 420);
    }
  }

  _hitRect(px, py, r) {
    return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
  }

  _handlePointerDown(e) {
    e.preventDefault();
    this.synth.unlock();
    if (this.done || this.phase === "clearStory") return;

    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    if (this.phase === "reading") {
      // 1. 「🔊 きく」お手本読み上げボタン
      if (this._hitRect(px, py, this.btnListenRect)) {
        this.synth.playTap();
        const text = this.chunkIndex < this.currentStory.chunks.length
          ? chunkToReadingText(this.currentStory.chunks[this.chunkIndex])
          : storyToFullReading(this.currentStory);
        this.synth.speakJapanese(text);
        const curRect = this.chunkRects[this.chunkIndex];
        if (curRect) {
          this.fx.ring(curRect.x + curRect.w / 2, curRect.y + curRect.h / 2, {
            color: "#38bdf8",
            startR: 14,
            endR: 64,
            lineWidth: 3.5
          });
        }
        return;
      }

      // 2. 大きな「🐾 よんだよ！」ボタン または 現在アクティブな文節タイル直接タップ
      const activeChunkRect = this.chunkRects[this.chunkIndex];
      if (this._hitRect(px, py, this.btnReadRect) || (activeChunkRect && this._hitRect(px, py, activeChunkRect))) {
        this._advanceChunk();
        return;
      }

      // 3. 既に読んだ文節をタップしたらその文節を読み上げ
      for (let i = 0; i < this.chunkIndex; i++) {
        if (this._hitRect(px, py, this.chunkRects[i])) {
          this.synth.playTap();
          this.synth.speakJapanese(chunkToReadingText(this.currentStory.chunks[i]));
          return;
        }
      }
      return;
    }

    if (this.phase === "quiz") {
      // 上の文章エリアをタップしたら全文をお手本読み上げ
      const lastRect = this.chunkRects[this.chunkRects.length - 1];
      if (lastRect && py < lastRect.y + lastRect.h + 10) {
        this.synth.playTap();
        this.synth.speakJapanese(storyToFullReading(this.currentStory));
        return;
      }

      // 3つの星バブル判定
      for (const b of this.bubbles) {
        if (b.eliminated) continue;
        if (Math.hypot(px - b.x, py - b.y) <= b.radius + 10) {
          const res = evaluateReadChoice(b.id, this.currentStory);
          const reactionMs = performance.now() - this.stepStartTime;
          this.sessionAttempts += 1;

          if (res.correct) {
            this.sessionHits += 1;
            this.combo += 1;
            this.bestCombo = Math.max(this.bestCombo, this.combo);
            this.starsEarned += 1;
            b.popScale = 1.35;

            this.storage.recordAttempt("readHop", {
              success: true,
              reactionMs,
              targetMs: this.params.targetReactionMs
            });

            this.loop.triggerHitStop(0.04);
            this.fx.burst(b.x, b.y, {
              count: 24,
              colors: ["#fde047", "#34d399", "#38bdf8", "#f472b6"],
              speed: 240
            });
            this.fx.ring(b.x, b.y, { color: "#fde047", startR: 20, endR: 115, lineWidth: 6 });
            this.fx.floatSymbol(b.x, b.y - 34, "★", "#fde047", 1.4);
            this.fx.flash("#fde047", 0.16);
            this.synth.playCatch(this.combo);
            this.lumi.cheerTimer = 0.85;

            this.phase = "clearStory";
            this.clearTimer = 0.92;
            this._emitProgress();
          } else {
            this.combo = 0;
            b.eliminated = true;
            b.wobble = 1;
            this.storage.recordAttempt("readHop", {
              success: false,
              reactionMs,
              targetMs: this.params.targetReactionMs
            });
            this.fx.shake(4.5, 0.14);
            this.fx.ring(b.x, b.y, { color: "#fb7185", startR: 14, endR: 60, lineWidth: 3.5 });
            this.synth.playGentleMiss();
            this._emitProgress();
          }
          return;
        }
      }
    }
  }

  _update(dt, now) {
    this.fx.update(dt);
    const tSec = now / 1000;

    // ルミのジャンプアニメーション
    if (this.lumi.jumpT < 1) {
      this.lumi.jumpT = Math.min(1, this.lumi.jumpT + dt * 4.2);
      const t = this.lumi.jumpT;
      const ease = 1 - (1 - t) * (1 - t);
      this.lumi.x = this.lumi.fromX + (this.lumi.toX - this.lumi.fromX) * ease;
      const arc = Math.sin(t * Math.PI) * 34;
      this.lumi.y = this.lumi.fromY + (this.lumi.toY - this.lumi.fromY) * ease - arc;
      this.lumi.scaleX = t < 0.5 ? 0.86 : 1.12;
      this.lumi.scaleY = t < 0.5 ? 1.16 : 0.88;
    } else {
      this.lumi.scaleX += (1 - this.lumi.scaleX) * Math.min(1, dt * 12);
      this.lumi.scaleY += (1 - this.lumi.scaleY) * Math.min(1, dt * 12);
    }

    if (this.lumi.cheerTimer > 0) {
      this.lumi.cheerTimer = Math.max(0, this.lumi.cheerTimer - dt);
    }

    // 星バブルのぷかぷか浮遊アニメーション
    for (const b of this.bubbles) {
      const floatY = Math.sin(tSec * this.params.bubbleFloatSpeed + b.phase) * 9;
      const floatX = Math.cos(tSec * 1.1 + b.phase) * 5;
      b.x += (b.baseX + floatX - b.x) * Math.min(1, dt * 10);
      b.y += (b.baseY + floatY - b.y) * Math.min(1, dt * 8);
      if (b.wobble > 0) b.wobble = Math.max(0, b.wobble - dt * 4);
    }

    if (this.phase === "clearStory") {
      this.clearTimer -= dt;
      if (this.clearTimer <= 0) {
        if (this.storyIndex + 1 >= TOTAL_STORIES) {
          this.done = true;
          this.phase = "done";
          this._finishSession();
        } else {
          this._loadStory(this.storyIndex + 1);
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
        starsEarned: Math.max(1, Math.min(3, Math.ceil(this.starsEarned / 1.5))),
        accuracyPct,
        bestCombo: this.bestCombo,
        skill: this.storage.getActiveProfile().games.readHop.skill
      });
    }
  }

  _render(ctx, w, h, now) {
    const tSec = now / 1000;

    // 星空の絵本背景
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#0b1636");
    grad.addColorStop(1, "#172554");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    this.fx.applyShake(ctx);

    // 瞬く星
    for (const s of this.bgStars) {
      const a = 0.2 + 0.5 * (0.5 + 0.5 * Math.sin(tSec * 2 + s.phase));
      ctx.fillStyle = `rgba(226, 232, 240, ${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 1. 上部：ルミのステップレーン
    this._renderHopStage(ctx, w, tSec);

    // 2. 中央：ふりがな付き文節タイル群
    this._renderChunks(ctx, tSec);

    // 3. 下部：音読ボタン または 読解星バブル
    if (this.phase === "reading") {
      this._renderReadingControls(ctx, tSec);
    } else if (this.phase === "quiz" || this.phase === "clearStory") {
      this._renderQuizBubbles(ctx, w, tSec);
    }

    this.fx.render(ctx, w, h);
    ctx.restore();
  }

  _renderHopStage(ctx, w, tSec) {
    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.56)";
    ctx.beginPath();
    ctx.roundRect(14, 8, w - 28, this.stageH - 12, 22);
    ctx.fill();
    ctx.strokeStyle = "rgba(125, 211, 252, 0.28)";
    ctx.lineWidth = 2;
    ctx.stroke();

    if (!this.currentStory) {
      ctx.restore();
      return;
    }

    const count = this.currentStory.chunks.length;
    // 足場をつなぐ光の道
    const pFirst = this._stonePos(0, w);
    const pLast = this._stonePos(count, w);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.3)";
    ctx.lineWidth = 4;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(pFirst.x, pFirst.y);
    ctx.lineTo(pLast.x, pLast.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // 足場（ステッピングストーン）
    for (let i = 0; i <= count; i++) {
      const p = this._stonePos(i, w);
      const reached = i <= this.chunkIndex;
      ctx.fillStyle = reached ? "#fde047" : "rgba(51, 65, 85, 0.9)";
      ctx.strokeStyle = reached ? "#ffffff" : "rgba(148, 163, 184, 0.45)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, i === count ? 20 : 15, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // ゴール情景アイコン
    ctx.font = "30px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(this.currentStory.sceneEmoji, pLast.x, pLast.y - 28 + Math.sin(tSec * 3) * 3);

    // ルミ本体
    const cheerBounce = this.lumi.cheerTimer > 0 ? Math.abs(Math.sin(tSec * 14)) * 16 : Math.sin(tSec * 4.5) * 3;
    ctx.save();
    ctx.translate(this.lumi.x, this.lumi.y - cheerBounce);
    ctx.scale(this.lumi.scaleX, this.lumi.scaleY);

    ctx.fillStyle = "rgba(253, 224, 71, 0.25)";
    ctx.beginPath();
    ctx.arc(0, 0, 24, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.ellipse(-7, -16, 4, 8, -0.2, 0, Math.PI * 2);
    ctx.ellipse(7, -16, 4, 8, 0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(-5.5, -1, 2.5, 0, Math.PI * 2);
    ctx.arc(5.5, -1, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  _renderChunks(ctx, tSec) {
    if (!this.currentStory) return;
    const compact = this.phase === "quiz" || this.phase === "clearStory";

    this.currentStory.chunks.forEach((chunk, idx) => {
      const r = this.chunkRects[idx];
      if (!r) return;

      const isDone = idx < this.chunkIndex;
      const isCurrent = this.phase === "reading" && idx === this.chunkIndex;
      const pulse = isCurrent ? 0.5 + 0.5 * Math.sin(tSec * 5.5) : 0;

      ctx.save();
      if (isCurrent) {
        ctx.fillStyle = "rgba(30, 58, 138, 0.95)";
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 3.5 + pulse * 1.5;
        ctx.shadowColor = "rgba(253, 224, 71, 0.45)";
        ctx.shadowBlur = 12;
      } else if (isDone) {
        ctx.fillStyle = compact ? "rgba(24, 36, 78, 0.88)" : "rgba(16, 185, 129, 0.22)";
        ctx.strokeStyle = compact ? "rgba(125, 211, 252, 0.45)" : "#34d399";
        ctx.lineWidth = 2;
      } else {
        ctx.fillStyle = "rgba(15, 23, 42, 0.65)";
        ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
        ctx.lineWidth = 2;
      }

      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, compact ? 14 : 20);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // テキスト＋ふりがな描画（くっきり高コントラスト＆整数px指定）
      const fontSize = Math.round(compact ? Math.min(16, r.h * 0.42) : Math.min(24, Math.max(19, r.w / 6.2)));
      const rubySize = Math.max(10, Math.round(fontSize * 0.48));
      const textColor = isCurrent ? "#ffffff" : (isDone ? "#f8fafc" : "#cbd5e1");

      this._drawRubyChunk(ctx, chunk, r.x + r.w / 2, r.y + r.h / 2 + (compact ? 4 : 6), {
        fontSize,
        rubySize,
        textColor,
        rubyAlpha: isCurrent || isDone ? this.params.rubyOpacity : 0.72
      });

      // 読み終わった文節の星マーク
      if (isDone && !compact) {
        ctx.fillStyle = "#fde047";
        drawMiniStar(ctx, r.x + r.w - 16, r.y + 16, 5, 7, 3.5);
      }

      // 初回オンボーディング指アイコン
      if (isCurrent && this.showOnboardingHand) {
        ctx.font = "30px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("👆", r.x + r.w - 22, r.y + r.h - 4 + Math.sin(tSec * 5) * 6);
      }

      ctx.restore();
    });
  }

  _drawRubyChunk(ctx, segments, centerX, baseY, { fontSize, rubySize, textColor, rubyAlpha }) {
    const mainFont = `bold ${fontSize}px "Hiragino Maru Gothic ProN", "Hiragino Sans", "Yu Gothic", sans-serif`;
    const rubyFont = `bold ${rubySize}px "Hiragino Maru Gothic ProN", "Hiragino Sans", "Yu Gothic", sans-serif`;
    ctx.save();
    ctx.font = mainFont;
    const widths = segments.map((seg) => ctx.measureText(seg.base).width);
    const totalW = widths.reduce((a, b) => a + b, 0);
    let curX = centerX - totalW / 2;

    ctx.textBaseline = "middle";
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const sw = widths[i];

      ctx.font = mainFont;
      ctx.fillStyle = textColor;
      ctx.textAlign = "left";
      ctx.fillText(seg.base, curX, baseY);

      if (seg.ruby) {
        ctx.save();
        ctx.font = rubyFont;
        ctx.fillStyle = "#7dd3fc";
        ctx.globalAlpha = rubyAlpha;
        ctx.textAlign = "center";
        ctx.fillText(seg.ruby, curX + sw / 2, baseY - fontSize * 0.72);
        ctx.restore();
      }
      curX += sw;
    }
    ctx.restore();
  }

  _renderReadingControls(ctx, tSec) {
    // 左：お手本読み上げボタン
    const lb = this.btnListenRect;
    ctx.save();
    ctx.fillStyle = "rgba(56, 189, 248, 0.22)";
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(lb.x, lb.y, lb.w, lb.h, 20);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#e0f2fe";
    ctx.font = "900 18px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("🔊 きく", lb.x + lb.w / 2, lb.y + lb.h / 2 + 1);
    ctx.restore();

    // 右：大きな「よんだよ！🐾」ボタン
    const rb = this.btnReadRect;
    const bounce = Math.sin(tSec * 4) * 2;
    ctx.save();
    const grad = ctx.createLinearGradient(rb.x, rb.y, rb.x, rb.y + rb.h);
    grad.addColorStop(0, "#34d399");
    grad.addColorStop(1, "#059669");
    ctx.fillStyle = grad;
    ctx.strokeStyle = "#a7f3d0";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(rb.x, rb.y + bounce, rb.w, rb.h, 22);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.font = 'bold 21px "Hiragino Maru Gothic ProN", "Hiragino Sans", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("🐾 よんだよ！ ▶", rb.x + rb.w / 2, rb.y + rb.h / 2 + bounce + 1);
    ctx.restore();
  }

  _renderQuizBubbles(ctx, w, tSec) {
    const lastRect = this.chunkRects[this.chunkRects.length - 1];
    const promptY = (lastRect ? lastRect.y + lastRect.h : this.stageH + 100) + 20;

    // 短い読解プロンプト
    ctx.save();
    ctx.fillStyle = "#fde047";
    ctx.font = 'bold 17px "Hiragino Maru Gothic ProN", "Hiragino Sans", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("✨ おはなしに あうのは どれかな？ ✨", w / 2, promptY);
    ctx.restore();

    // 3つの浮遊星バブル
    for (const b of this.bubbles) {
      ctx.save();
      const wobbleX = b.wobble > 0 ? Math.sin(b.wobble * Math.PI * 5) * 8 : 0;
      ctx.translate(b.x + wobbleX, b.y);
      ctx.scale(b.popScale, b.popScale);
      ctx.globalAlpha = b.eliminated ? 0.25 : 1;

      const bGrad = ctx.createRadialGradient(-b.radius * 0.3, -b.radius * 0.3, 6, 0, 0, b.radius);
      bGrad.addColorStop(0, "rgba(255, 255, 255, 0.32)");
      bGrad.addColorStop(0.6, "rgba(56, 189, 248, 0.24)");
      bGrad.addColorStop(1, "rgba(139, 92, 246, 0.42)");

      ctx.fillStyle = bGrad;
      ctx.strokeStyle = b.isCorrect && this.phase === "clearStory" ? "#fde047" : "#7dd3fc";
      ctx.lineWidth = b.isCorrect && this.phase === "clearStory" ? 5 : 3;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 絵文字
      ctx.font = `${Math.round(b.radius * 0.85)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(b.emoji, 0, -8);

      // ひらがなラベル
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold ${Math.max(12, Math.round(b.radius * 0.26))}px "Hiragino Maru Gothic ProN", "Hiragino Sans", sans-serif`;
      ctx.fillText(b.label, 0, b.radius * 0.52);

      // きらめきハイライト
      ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
      ctx.beginPath();
      ctx.ellipse(-b.radius * 0.36, -b.radius * 0.4, b.radius * 0.16, b.radius * 0.08, -0.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
    void tSec;
  }
}
