/**
 * Game 6: ReadHop（よんで ぴょん！）音読 × 読解アクション
 * 上部ルミのジャンプ＆パーティクル＆読解星バブルは60fps Canvasで描画し、
 * 音読文章はHTML標準の <ruby> タグを用いた高コントラスト絵本カードで確実に鮮明表示する。
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX } from "../core/particles.js";
import { getReadHopParams } from "../core/dda.js";
import {
  selectReadDeck,
  buildReadQuizChoices,
  evaluateReadChoice,
  chunkToReadingText,
  storyToFullReading
} from "./readHopLogic.js";

const TOTAL_STORIES = 4;

function buildChunkHTML(segments, showRuby = true) {
  return segments
    .map((seg) => {
      if (seg.ruby && showRuby) {
        return `<ruby>${seg.base}<rt>${seg.ruby}</rt></ruby>`;
      }
      return seg.base;
    })
    .join("");
}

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

    const initialSkill = this.storage.getGameStats("readHop").skill;
    this.params = getReadHopParams(initialSkill);
    this.stepStartTime = 0;

    // 主人公ルミのステップジャンプ状態
    this.stageH = 122;
    this.lumi = {
      x: 60, y: 70,
      fromX: 60, fromY: 70,
      toX: 60, toY: 70,
      jumpT: 1,
      scaleX: 1, scaleY: 1,
      cheerTimer: 0
    };

    // 読解クイズバブル配列（Canvas描画）
    this.bubbles = [];

    // 絵本文章＆操作ボタンのDOMオーバーレイを生成
    this.overlayEl = null;
    this.chunksGridEl = null;
    this.controlsEl = null;
    this.quizPromptEl = null;
    this._mountOverlay();

    this._onPointerDown = this._handleCanvasPointerDown.bind(this);
    this.canvas.addEventListener("pointerdown", this._onPointerDown);

    this.loop = new GameLoop(canvas, {
      onUpdate: (dt, now) => this._update(dt, now),
      onRender: (ctx, w, h, now) => this._render(ctx, w, h, now),
      onResize: (w, h) => this._computeLayout(w, h)
    });
  }

  _mountOverlay() {
    const parent = this.canvas.parentElement;
    if (!parent) return;

    const wrap = document.createElement("div");
    wrap.className = "readhop-overlay";
    wrap.innerHTML = `
      <div class="readhop-chunks-grid"></div>
      <div class="readhop-quiz-prompt" hidden>✨ おはなしに あうのは どれかな？ ✨</div>
      <div class="readhop-controls">
        <button type="button" class="readhop-btn-listen">🔊 きく</button>
        <button type="button" class="readhop-btn-next">🐾 よんだよ！ ▶</button>
      </div>
    `;

    parent.appendChild(wrap);
    this.overlayEl = wrap;
    this.chunksGridEl = wrap.querySelector(".readhop-chunks-grid");
    this.quizPromptEl = wrap.querySelector(".readhop-quiz-prompt");
    this.controlsEl = wrap.querySelector(".readhop-controls");

    wrap.querySelector(".readhop-btn-listen").addEventListener("click", () => {
      this.synth.unlock();
      this.synth.playTap();
      if (!this.currentStory) return;
      const text = this.chunkIndex < this.currentStory.chunks.length
        ? chunkToReadingText(this.currentStory.chunks[this.chunkIndex])
        : storyToFullReading(this.currentStory);
      this.synth.speakJapanese(text);
    });

    wrap.querySelector(".readhop-btn-next").addEventListener("click", () => {
      this.synth.unlock();
      this._advanceChunk();
    });
  }

  _schedule(fn, ms) {
    const id = setTimeout(() => {
      if (!this.destroyed) fn();
    }, ms);
    this.timers.push(id);
  }

  _computeLayout(w, h) {
    this.stageH = Math.max(106, Math.min(132, Math.round(h * 0.2)));
    if (this.overlayEl) {
      this.overlayEl.style.paddingTop = `${this.stageH + 10}px`;
    }
    this._syncLumiPosition(false, w);
  }

  _stonePos(stepIdx, w = this.loop ? this.loop.width : 360) {
    const count = this.currentStory ? this.currentStory.chunks.length : 4;
    const totalNodes = count + 1;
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
    this.params = getReadHopParams(this.storage.getGameStats("readHop").skill);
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
    if (this.overlayEl && this.overlayEl.parentNode) {
      this.overlayEl.remove();
      this.overlayEl = null;
    }
    this.loop.destroy();
  }

  _loadStory(idx) {
    this.storyIndex = idx;
    this.params = getReadHopParams(this.storage.getGameStats("readHop").skill);
    this.currentStory = this.deck[idx % this.deck.length];
    this.chunkIndex = 0;
    this.phase = "reading";
    this.bubbles = [];
    this.stepStartTime = performance.now();

    this._renderOverlayDOM();
    this._syncLumiPosition(false);
    this._emitProgress();
  }

  _renderOverlayDOM() {
    if (!this.chunksGridEl || !this.currentStory) return;
    const isQuiz = this.phase === "quiz" || this.phase === "clearStory";

    this.overlayEl.classList.toggle("is-quiz", isQuiz);
    this.controlsEl.hidden = isQuiz;
    this.quizPromptEl.hidden = !isQuiz;

    this.chunksGridEl.innerHTML = "";
    this.currentStory.chunks.forEach((chunk, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const isDone = idx < this.chunkIndex;
      const isCurrent = this.phase === "reading" && idx === this.chunkIndex;
      btn.className = `readhop-chunk ${isCurrent ? "is-current" : ""} ${isDone ? "is-done" : ""}`;
      btn.innerHTML = `
        <span class="readhop-chunk-text">${buildChunkHTML(chunk, true)}</span>
        ${isDone && !isQuiz ? `<span class="readhop-star-mark" aria-hidden="true">★</span>` : ""}
        ${isCurrent && this.storyIndex === 0 && idx === 0 ? `<span class="readhop-hand-hint" aria-hidden="true">👆</span>` : ""}
      `;

      btn.addEventListener("click", () => {
        this.synth.unlock();
        if (this.phase === "reading") {
          if (idx === this.chunkIndex) {
            this._advanceChunk();
          } else if (idx < this.chunkIndex) {
            this.synth.playTap();
            this.synth.speakJapanese(chunkToReadingText(chunk));
          }
        } else if (this.phase === "quiz") {
          this.synth.playTap();
          this.synth.speakJapanese(storyToFullReading(this.currentStory));
        }
      });

      this.chunksGridEl.appendChild(btn);
    });
  }

  _emitProgress() {
    if (this.onProgress) {
      this.onProgress({
        current: this.storyIndex,
        total: TOTAL_STORIES,
        combo: this.combo,
        skill: this.storage.getGameStats("readHop").skill
      });
    }
  }

  _advanceChunk() {
    if (this.phase !== "reading" || this.done || !this.currentStory) return;

    this.chunkIndex += 1;
    this._syncLumiPosition(true);
    this.synth.playHop(this.chunkIndex - 1, true);

    const pos = this._stonePos(this.chunkIndex);
    this.fx.burst(pos.x, pos.y - 16, {
      count: 12,
      colors: [this.currentStory.color, "#fde047", "#38bdf8"],
      speed: 155,
      size: 4.5
    });
    this.fx.ring(pos.x, pos.y - 12, { color: "#fde047", startR: 12, endR: 54, lineWidth: 4 });

    this._renderOverlayDOM();

    if (this.chunkIndex >= this.currentStory.chunks.length) {
      this.lumi.cheerTimer = 0.6;
      this.synth.playCharClear();
      this._schedule(() => {
        if (this.phase === "reading" && !this.done) {
          this._enterQuizPhase();
        }
      }, 420);
    }
  }

  _enterQuizPhase() {
    this.phase = "quiz";
    this._renderOverlayDOM();

    const w = this.loop.width;
    const h = this.loop.height;
    const choices = buildReadQuizChoices(this.currentStory);

    // オーバーレイの文章カード下端を取得して、バブルが絶対に文章と重ならないY座標へ配置
    const canvasRect = this.canvas.getBoundingClientRect();
    const promptRect = this.quizPromptEl ? this.quizPromptEl.getBoundingClientRect() : null;
    const topSafe = promptRect && promptRect.bottom > 0
      ? (promptRect.bottom - canvasRect.top) + 22
      : h * 0.56;

    const availH = Math.max(120, h - topSafe - 16);
    const quizCenterY = topSafe + availH * 0.5;
    const radius = Math.min(54, Math.max(42, Math.floor(Math.min((w - 44) / 6.2, availH * 0.42))));

    const xs = [w * 0.21, w * 0.50, w * 0.79];
    this.bubbles = choices.map((ch, idx) => ({
      ...ch,
      baseX: xs[idx],
      baseY: quizCenterY + (idx === 1 ? -10 : 8),
      x: xs[idx],
      y: h + 80,
      radius,
      phase: idx * 2.1,
      eliminated: false,
      popScale: 1,
      wobble: 0
    }));

    this.stepStartTime = performance.now();
  }

  _handleCanvasPointerDown(e) {
    if (this.phase !== "quiz" || this.done) return;
    e.preventDefault();
    this.synth.unlock();

    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    for (const b of this.bubbles) {
      if (b.eliminated) continue;
      if (Math.hypot(px - b.x, py - b.y) <= b.radius + 12) {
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

  _update(dt, now) {
    this.fx.update(dt);
    const tSec = now / 1000;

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

    for (const b of this.bubbles) {
      const floatY = Math.sin(tSec * this.params.bubbleFloatSpeed + b.phase) * 8;
      const floatX = Math.cos(tSec * 1.1 + b.phase) * 4;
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
        skill: this.storage.getGameStats("readHop").skill
      });
    }
  }

  _render(ctx, w, h, now) {
    const tSec = now / 1000;

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#0b1636");
    grad.addColorStop(1, "#172554");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    this.fx.applyShake(ctx);

    for (const s of this.bgStars) {
      const a = 0.22 + 0.5 * (0.5 + 0.5 * Math.sin(tSec * 2 + s.phase));
      ctx.fillStyle = `rgba(226, 232, 240, ${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    this._renderHopStage(ctx, w, tSec);

    if (this.phase === "quiz" || this.phase === "clearStory") {
      this._renderQuizBubbles(ctx);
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

    ctx.font = "30px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(this.currentStory.sceneEmoji, pLast.x, pLast.y - 26 + Math.sin(tSec * 3) * 3);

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

  _renderQuizBubbles(ctx) {
    for (const b of this.bubbles) {
      ctx.save();
      const wobbleX = b.wobble > 0 ? Math.sin(b.wobble * Math.PI * 5) * 8 : 0;
      ctx.translate(b.x + wobbleX, b.y);
      ctx.scale(b.popScale, b.popScale);
      ctx.globalAlpha = b.eliminated ? 0.25 : 1;

      const bGrad = ctx.createRadialGradient(-b.radius * 0.3, -b.radius * 0.3, 6, 0, 0, b.radius);
      bGrad.addColorStop(0, "rgba(255, 255, 255, 0.36)");
      bGrad.addColorStop(0.6, "rgba(56, 189, 248, 0.26)");
      bGrad.addColorStop(1, "rgba(139, 92, 246, 0.48)");

      ctx.fillStyle = bGrad;
      ctx.strokeStyle = b.isCorrect && this.phase === "clearStory" ? "#fde047" : "#7dd3fc";
      ctx.lineWidth = b.isCorrect && this.phase === "clearStory" ? 5 : 3;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = `${Math.round(b.radius * 0.85)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(b.emoji, 0, -8);

      ctx.fillStyle = "#ffffff";
      ctx.font = `bold ${Math.max(12, Math.round(b.radius * 0.26))}px "Hiragino Maru Gothic ProN", "Hiragino Sans", sans-serif`;
      ctx.fillText(b.label, 0, b.radius * 0.52);

      ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
      ctx.beginPath();
      ctx.ellipse(-b.radius * 0.36, -b.radius * 0.4, b.radius * 0.16, b.radius * 0.08, -0.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }
}
