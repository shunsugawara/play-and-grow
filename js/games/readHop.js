/**
 * Game 6: ReadHop（よんで ぴょん！）音読 × 読解アクション
 * 上部ルミのジャンプ＆パーティクル＆読解星バブルは60fps Canvasで描画し、
 * 音読文章はHTML標準の <ruby> タグを用いた絵本シート型高コントラストカードで鮮明表示する。
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX, drawMiniStar } from "../core/particles.js";
import { getReadHopParams } from "../core/dda.js";
import {
  selectReadDeck,
  buildReadQuizChoices,
  evaluateReadChoice,
  chunkToReadingText,
  splitReadingTokens,
  splitChunkMoras,
  computeReadSessionStars,
  storyToFullReading,
  computeChunkSpeechDurationMs,
  evaluateReadRhythm,
  computeReadSessionSummary
} from "./readHopLogic.js";

const TOTAL_STORIES = 4;
const CLEAR_STORY_DURATION_SEC = 1.05;
const FINALE_DURATION_SEC = 1.6;
const DEFAULT_QUIZ_PROMPT = "✨ おはなしに あうのは どれかな？ ✨";
const STAR_ALPHA_PALETTE = Array.from(
  { length: 10 },
  (_, i) => `rgba(226, 232, 240, ${(0.22 + (i / 9) * 0.5).toFixed(2)})`
);

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = Math.min(1, Math.max(0, t)) - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

const COMPACT_RHYTHM_BADGES = {
  "♪ ぴったりリズム！": "♪ ぴったり",
  "⚡ すらすら！": "⚡ すらすら",
  "🐢 じっくりていねい！": "🐢 ていねい"
};

function buildChunkMoraHTML(chunk, showRuby = true, interactiveMoras = true) {
  let moraIdx = 0;
  return chunk
    .map((seg) => {
      if (seg.ruby && showRuby) {
        const count = Math.max(1, splitChunkMoras([seg]).length);
        const start = moraIdx;
        const end = moraIdx + count - 1;
        moraIdx += count;
        const rubyTag = `<ruby>${seg.base}<rt>${seg.ruby}</rt></ruby>`;
        return interactiveMoras
          ? `<span class="readhop-mora-unit" data-mora-start="${start}" data-mora-end="${end}">${rubyTag}</span>`
          : rubyTag;
      }
      if (!interactiveMoras) {
        return seg.base;
      }
      return splitReadingTokens(seg.base)
        .map((tok) => {
          if (tok.type === "punct") {
            return `<span class="readhop-punct">${tok.text}</span>`;
          }
          const idx = moraIdx;
          moraIdx += 1;
          return `<span class="readhop-mora-unit" data-mora-start="${idx}" data-mora-end="${idx}">${tok.text}</span>`;
        })
        .join("");
    })
    .join("");
}

function buildMoraDotsHTML(moraCount) {
  let html = `<span class="readhop-mora-dots" aria-hidden="true">`;
  for (let i = 0; i < moraCount; i++) {
    html += `<span class="readhop-mora-dot" data-dot-idx="${i}"></span>`;
  }
  html += `</span>`;
  return html;
}

export class ReadHopGame {
  constructor(canvas, { storage, synth, onProgress, onComplete, onSoundNudge = null }) {
    this.canvas = canvas;
    this.storage = storage;
    this.synth = synth;
    this.onProgress = onProgress;
    this.onComplete = onComplete;
    this.onSoundNudge = onSoundNudge;

    this.fx = new JuiceFX();
    this.bgStars = Array.from({ length: 42 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.8 + Math.random() * 1.6,
      phase: Math.random() * Math.PI * 2
    }));
    this._bgCanvas = null;
    this._bgCtx = null;
    this._bgCacheKey = "";
    this._bubbleGradCache = null;
    this._auraGradCache = null;

    this.destroyed = false;
    this.timers = [];
    this.speechTimers = [];
    this.hintTimer = null;
    this.done = false;

    this.storyIndex = 0;
    this.deck = [];
    this.currentStory = null;
    this.chunkIndex = 0;
    this.isStepping = false;
    this._enteringQuizPending = false;
    this.storyMissed = false;
    this.safetyAssistActive = false;

    // フェーズ: "reading" | "transitioning" | "quiz" | "clearStory" | "finale" | "done"
    this.phase = "reading";
    this._enteringQuizPending = false;
    this.activePointerId = null;
    this.clearTimer = 0;
    this.clearCelebration = null;
    this.justHoppedChunkIdx = -1;
    this.finaleTimer = 0;
    this.finaleElapsed = 0;

    this.sessionHits = 0;
    this.sessionAttempts = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.starsEarned = 0;

    this.storyChunkDeltas = [];
    this.storyRhythms = [];
    this.currentStoryRhythm = null;
    this.totalMorasRead = 0;
    this.sessionSummary = null;
    this._speechSyncSeq = 0;
    this.isListeningSample = false;
    this._listenPreElapsedMs = 0;
    this._listenStartMs = 0;
    this._listenReadyTimer = null;

    const initialStats = this.storage.getGameStats("readHop");
    const initialSkill = initialStats.skill;
    this.isFirstSession = (initialStats?.plays ?? 0) === 0;
    this.params = getReadHopParams(initialSkill);
    this.stepStartTime = 0;
    this.readingIdleTimer = 0;
    this.showReadingIdleHint = false;
    this.quizIdleTimer = 0;
    this._idleHandHintEl = null;

    // 主人公ルミのステップジャンプ状態
    this.stageH = 118;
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
    this.bookCardEl = null;
    this.meterBarEl = null;
    this.meterStoryEl = null;
    this.meterFillEl = null;
    this.meterStarsEl = null;
    this.meterBadgeEl = null;
    this.cardMainEl = null;
    this.chunksFlowEl = null;
    this.controlsEl = null;
    this.quizPromptEl = null;
    this.cardListenBtnEl = null;
    this.finaleViewEl = null;
    this.finaleMorasEl = null;
    this.finaleStarsEl = null;
    this.finaleLabelEl = null;
    this.soundHintEl = null;
    this.listenBtnEl = null;
    this.nextBtnEl = null;
    this._mountOverlay();

    this._onPointerDown = this._handleCanvasPointerDown.bind(this);
    this._onPointerEnd = this._handleCanvasPointerEnd.bind(this);
    this._onLostPointerCapture = this._handleLostPointerCapture.bind(this);
    this._onWindowBlur = this._resetActivePointer.bind(this);
    this._onVisibilityChange = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        this._resetActivePointer();
      }
    };

    this.canvas.addEventListener("pointerdown", this._onPointerDown);
    this.canvas.addEventListener("pointerup", this._onPointerEnd);
    this.canvas.addEventListener("pointercancel", this._onPointerEnd);
    this.canvas.addEventListener("lostpointercapture", this._onLostPointerCapture);
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("pointerup", this._onPointerEnd);
      window.addEventListener("pointercancel", this._onPointerEnd);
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

  _mountOverlay() {
    const parent = this.canvas.parentElement;
    if (!parent) return;

    const wrap = document.createElement("div");
    wrap.className = "readhop-overlay";
    wrap.innerHTML = `
      <div class="readhop-sound-hint" hidden>🔊 うえの「🔇」で おとON！</div>
      <div class="readhop-book-card">
        <div class="readhop-meter-bar" aria-label="おんどくメーター">
          <span class="readhop-meter-story">1/${TOTAL_STORIES}</span>
          <div class="readhop-meter-track" aria-hidden="true">
            <div class="readhop-meter-ideal-band"></div>
            <div class="readhop-meter-fill"></div>
          </div>
          <span class="readhop-meter-stars" aria-label="おんどくリズムぼし">☆☆☆</span>
          <span class="readhop-meter-badge">おんどく</span>
        </div>
        <div class="readhop-card-main">
          <div class="readhop-chunks-flow"></div>
          <button type="button" class="readhop-card-listen" aria-label="おはなしを ぜんぶ きく">
            <span class="readhop-card-listen-icon" aria-hidden="true">🔊</span>
            <span class="readhop-card-listen-label">ぜんぶ</span>
          </button>
        </div>
        <div class="readhop-finale-view" hidden>
          <div class="readhop-finale-title">🎉 ${TOTAL_STORIES}わ ぜんぶ よめたよ！</div>
          <div class="readhop-finale-stats">
            <span class="readhop-finale-stat">よんだ もじ：<strong class="readhop-finale-moras">0</strong>もじ</span>
            <span class="readhop-finale-stat">おんどくリズム：<span class="readhop-finale-stars">★★★</span></span>
          </div>
          <div class="readhop-finale-sub">
            <span class="readhop-finale-label"></span>
            <span class="readhop-finale-tap">タップで つぎへ ▶</span>
          </div>
        </div>
      </div>
      <div class="readhop-quiz-prompt" hidden>✨ おはなしに あうのは どれかな？ ✨</div>
      <div class="readhop-controls">
        <button type="button" class="readhop-btn-listen">🔊 きく</button>
        <button type="button" class="readhop-btn-next">🐾 よんだよ！ ▶</button>
      </div>
    `;

    parent.appendChild(wrap);
    this.overlayEl = wrap;
    this.soundHintEl = wrap.querySelector(".readhop-sound-hint");
    this.bookCardEl = wrap.querySelector(".readhop-book-card");
    this.meterBarEl = wrap.querySelector(".readhop-meter-bar");
    this.meterStoryEl = wrap.querySelector(".readhop-meter-story");
    this.meterFillEl = wrap.querySelector(".readhop-meter-fill");
    this.meterStarsEl = wrap.querySelector(".readhop-meter-stars");
    this.meterBadgeEl = wrap.querySelector(".readhop-meter-badge");
    this.cardMainEl = wrap.querySelector(".readhop-card-main");
    this.cardListenBtnEl = wrap.querySelector(".readhop-card-listen");
    this.chunksFlowEl = wrap.querySelector(".readhop-chunks-flow");
    this.finaleViewEl = wrap.querySelector(".readhop-finale-view");
    this.finaleMorasEl = wrap.querySelector(".readhop-finale-moras");
    this.finaleStarsEl = wrap.querySelector(".readhop-finale-stars");
    this.finaleLabelEl = wrap.querySelector(".readhop-finale-label");
    this.quizPromptEl = wrap.querySelector(".readhop-quiz-prompt");
    this.controlsEl = wrap.querySelector(".readhop-controls");
    this.listenBtnEl = wrap.querySelector(".readhop-btn-listen");
    this.nextBtnEl = wrap.querySelector(".readhop-btn-next");

    this.listenBtnEl.addEventListener("click", (e) => {
      this._handleListenTap(e.currentTarget, false);
    });

    this.cardListenBtnEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this._handleListenTap(e.currentTarget, true);
    });

    this.bookCardEl.addEventListener("click", () => {
      if (this.destroyed || this.done) return;
      if (this.phase === "quiz") {
        this._handleListenTap(this.cardListenBtnEl, true);
      } else if (this.phase === "finale") {
        this._completeFinale();
      }
    });

    this.nextBtnEl.addEventListener("click", () => {
      if (this.destroyed || this.done || this.isStepping || this._enteringQuizPending || this.phase !== "reading") return;
      this.synth.unlock();
      this._advanceChunk();
    });
  }

  _clearTimers() {
    this.timers.forEach((id) => clearTimeout(id));
    this.timers.length = 0;
  }

  clearSoundHint() {
    if (this.hintTimer !== null) {
      clearTimeout(this.hintTimer);
      this.hintTimer = null;
    }
    if (this.soundHintEl) {
      this.soundHintEl.hidden = true;
    }
    if (this.listenBtnEl) this.listenBtnEl.classList.remove("is-muted-nudge");
    if (this.cardListenBtnEl) this.cardListenBtnEl.classList.remove("is-muted-nudge");
  }

  _resetWaveClasses(preserveDone = false) {
    if (!this.chunksFlowEl) return;
    const chunkEls = [...this.chunksFlowEl.children];
    chunkEls.forEach((el) => {
      el.classList.remove("is-speaking");
      const isDoneChunk = preserveDone && el.classList.contains("is-done");
      el.querySelectorAll(".readhop-mora-dot").forEach((d) => {
        d.classList.remove("is-active");
        if (!isDoneChunk) d.classList.remove("is-beat-done");
      });
      el.querySelectorAll(".readhop-mora-unit").forEach((u) => {
        u.classList.remove("is-wave-bounce");
      });
    });
  }

  _schedule(fn, ms) {
    const id = setTimeout(() => {
      if (!this.destroyed) fn();
    }, ms);
    this.timers.push(id);
    return id;
  }

  _clearSpeechTimers() {
    this._speechSyncSeq += 1;
    this.speechTimers.forEach((id) => clearTimeout(id));
    this.speechTimers.length = 0;
  }

  _clearListenReadyTimer() {
    if (this._listenReadyTimer !== null) {
      clearTimeout(this._listenReadyTimer);
      this._listenReadyTimer = null;
    }
  }

  _triggerListenReadyBounce() {
    if (!this.nextBtnEl || this.destroyed || this.phase !== "reading") return;
    this._clearListenReadyTimer();
    this._triggerAnimClass(this.nextBtnEl, "is-listen-ready", ["is-idle-nudge"]);
    this._listenReadyTimer = setTimeout(() => {
      this._listenReadyTimer = null;
      if (!this.destroyed) {
        this.nextBtnEl?.classList?.remove("is-listen-ready");
      }
    }, 900);
    if (typeof this._listenReadyTimer?.unref === "function") {
      this._listenReadyTimer.unref();
    }
  }

  _scheduleSpeech(fn, ms) {
    const id = setTimeout(() => {
      if (!this.destroyed) fn();
    }, ms);
    if (typeof id?.unref === "function") id.unref();
    this.speechTimers.push(id);
    return id;
  }

  _showMutedNudge(triggerBtn) {
    if (this.onSoundNudge) {
      this.onSoundNudge(triggerBtn, "🔊 うえの「🔇」で おとON！");
      return;
    }
    if (triggerBtn) {
      triggerBtn.classList.remove("is-muted-nudge");
      void triggerBtn.offsetWidth;
      triggerBtn.classList.add("is-muted-nudge");
    }
    if (this.soundHintEl) {
      this.soundHintEl.hidden = false;
    }
    if (this.hintTimer !== null) {
      clearTimeout(this.hintTimer);
    }
    this.hintTimer = setTimeout(() => {
      this.hintTimer = null;
      if (this.destroyed) return;
      if (this.soundHintEl) this.soundHintEl.hidden = true;
      if (triggerBtn) triggerBtn.classList.remove("is-muted-nudge");
    }, 2000);
  }

  _handleListenTap(triggerBtn, fullStory = false) {
    if (!this.currentStory || this.destroyed || this.done || this.isStepping || this._enteringQuizPending || this.phase === "finale") return;
    this.readingIdleTimer = 0;
    this.showReadingIdleHint = false;
    if (this._idleHandHintEl) {
      this._idleHandHintEl.remove?.();
      this._idleHandHintEl = null;
    }
    this.nextBtnEl?.classList?.remove("is-idle-nudge");
    const isMuted = this.synth.isMuted();
    if (isMuted) {
      this._showMutedNudge(triggerBtn);
    } else {
      this.clearSoundHint();
      this.synth.unlock();
      this.synth.playTap();
    }

    const playFull = fullStory || this.phase !== "reading" || this.chunkIndex >= this.currentStory.chunks.length;
    const startIdx = playFull ? 0 : this.chunkIndex;
    this._playStoryChunkSync(startIdx, { singleChunk: !playFull });
  }

  _animateChunkMoraStep(chunkEl, chunk, stepMs, syncSeq) {
    if (!chunkEl || !chunk) return;
    const moras = splitChunkMoras(chunk);
    if (moras.length === 0) return;

    const dots = [...chunkEl.querySelectorAll(".readhop-mora-dot")];
    const units = [...chunkEl.querySelectorAll(".readhop-mora-unit")];
    for (let i = 0; i < moras.length; i++) {
      this._scheduleSpeech(() => {
        if (this._speechSyncSeq !== syncSeq) return;
        dots.forEach((d, dIdx) => {
          d.classList.toggle("is-active", dIdx === i);
          d.classList.toggle("is-beat-done", dIdx < i);
        });
        units.forEach((u) => {
          const start = Number(u.dataset.moraStart);
          const end = Number(u.dataset.moraEnd);
          u.classList.toggle("is-wave-bounce", i >= start && i <= end);
        });
      }, i * stepMs);
    }

    this._scheduleSpeech(() => {
      if (this._speechSyncSeq !== syncSeq) return;
      dots.forEach((d) => {
        d.classList.remove("is-active");
        d.classList.add("is-beat-done");
      });
      units.forEach((u) => u.classList.remove("is-wave-bounce"));
    }, moras.length * stepMs);
  }

  _playChunkMoraWave(chunkIdx, stepMs = 110, onDone = null) {
    if (!this.chunksFlowEl || !this.currentStory) {
      if (onDone) onDone();
      return;
    }
    const chunk = this.currentStory.chunks[chunkIdx];
    const chunkEl = this.chunksFlowEl.children[chunkIdx];
    const moras = chunk ? splitChunkMoras(chunk) : [];
    if (!chunkEl || moras.length === 0) {
      if (onDone) onDone();
      return;
    }

    if (!onDone) {
      this._clearSpeechTimers();
    }

    const dots = [...chunkEl.querySelectorAll(".readhop-mora-dot")];
    const units = [...chunkEl.querySelectorAll(".readhop-mora-unit")];
    const pushTimer = (fn, ms) => (onDone ? this._schedule(fn, ms) : this._scheduleSpeech(fn, ms));

    for (let i = 0; i < moras.length; i++) {
      pushTimer(() => {
        dots.forEach((d, dIdx) => {
          d.classList.toggle("is-active", dIdx === i);
          d.classList.toggle("is-beat-done", dIdx < i);
        });
        units.forEach((u) => {
          const start = Number(u.dataset.moraStart);
          const end = Number(u.dataset.moraEnd);
          u.classList.toggle("is-wave-bounce", i >= start && i <= end);
        });
        if (onDone && !this.synth.isMuted()) {
          this.synth.playBeatTick(i === 0);
        }
      }, i * stepMs);
    }

    pushTimer(() => {
      dots.forEach((d) => {
        d.classList.remove("is-active");
        d.classList.add("is-beat-done");
      });
      units.forEach((u) => u.classList.remove("is-wave-bounce"));
      if (onDone) onDone();
    }, moras.length * stepMs);
  }

  /**
   * 音読中・クイズ中共通のお手本ハイライト同期再生。
   * SpeechSynthesisのonStartを起点に（無音・非対応環境では視覚フォールバックで）
   * モーラ拍＋句読点ポーズを考慮して文節ごとの .is-speaking とモーラウェーブを点灯する。
   */
  _playStoryChunkSync(startIdx = 0, { singleChunk = false } = {}) {
    if (!this.chunksFlowEl || !this.currentStory || this.destroyed || this.done) return;
    if (this.phase === "reading") {
      if (!this.isListeningSample) {
        const nowMs = performance.now();
        this._listenPreElapsedMs = Math.max(0, nowMs - this.stepStartTime);
        this._listenStartMs = nowMs;
      }
      this.isListeningSample = true;
      this._clearListenReadyTimer();
      this.nextBtnEl?.classList?.remove("is-listen-ready");
    }
    this._clearSpeechTimers();
    this._resetWaveClasses(true);

    const chunks = this.currentStory.chunks;
    if (!chunks.length) {
      this.isListeningSample = false;
      return;
    }
    const safeStart = Math.max(0, Math.min(startIdx, chunks.length - 1));
    const endIdx = singleChunk ? safeStart : chunks.length - 1;
    const targetIndices = [];
    for (let i = safeStart; i <= endIdx; i++) {
      targetIndices.push(i);
    }

    const syncSeq = this._speechSyncSeq;
    const speechText = singleChunk
      ? chunkToReadingText(chunks[safeStart])
      : (safeStart === 0
        ? storyToFullReading(this.currentStory)
        : targetIndices.map((i) => chunkToReadingText(chunks[i])).join(" "));

    let timelineStarted = false;
    let timelineStartMs = 0;
    let finished = false;

    const finishSync = () => {
      if (finished || this.destroyed || this._speechSyncSeq !== syncSeq) return;
      finished = true;
      this.isListeningSample = false;
      this._listenPreElapsedMs = 0;
      this._listenStartMs = 0;
      this._clearSpeechTimers();
      this._resetWaveClasses(true);
      if (this.phase === "reading" && !this.isStepping && !this._enteringQuizPending) {
        this.stepStartTime = performance.now();
        this.readingIdleTimer = 0;
        this._triggerListenReadyBounce();
      }
    };

    const beginTimeline = () => {
      if (timelineStarted || finished || this.destroyed || this._speechSyncSeq !== syncSeq) return;
      timelineStarted = true;
      timelineStartMs = performance.now();
      const chunkEls = [...this.chunksFlowEl.children];
      let elapsed = 0;

      for (const cIdx of targetIndices) {
        const chunk = chunks[cIdx];
        const timing = computeChunkSpeechDurationMs(chunk);
        const activateChunk = () => {
          if (this._speechSyncSeq !== syncSeq) return;
          chunkEls.forEach((el, elIdx) => el.classList.toggle("is-speaking", elIdx === cIdx));
          if (this.phase === "reading") {
            this._animateChunkMoraStep(chunkEls[cIdx], chunk, timing.moraStepMs, syncSeq);
          }
        };
        if (elapsed === 0) {
          activateChunk();
        } else {
          this._scheduleSpeech(activateChunk, elapsed);
        }
        elapsed += timing.totalMs;
      }

      this._scheduleSpeech(() => {
        finishSync();
      }, elapsed + 160);
    };

    const hasSpeechApi = typeof window !== "undefined" && "speechSynthesis" in window;
    if (this.synth.isMuted() || !hasSpeechApi) {
      beginTimeline();
      return;
    }

    // OSのTTS立ち上がり遅延やonstart未発火環境でも確実に視覚同期を走らせる安全タイマー
    this._scheduleSpeech(() => {
      beginTimeline();
    }, 220);

    this.synth.speakJapanese(speechText, {
      onStart: () => {
        if (this._speechSyncSeq !== syncSeq) return;
        beginTimeline();
      },
      onEnd: () => {
        if (this._speechSyncSeq !== syncSeq) return;
        if (!timelineStarted) {
          beginTimeline();
          return;
        }
        if (performance.now() - timelineStartMs >= 160) {
          finishSync();
        }
      }
    });
  }

  _computeLayout(w, h) {
    this.stageH = h < 420
      ? Math.max(76, Math.min(96, Math.round(h * 0.22)))
      : Math.max(104, Math.min(132, Math.round(h * 0.2)));
    if (this.overlayEl) {
      this.overlayEl.style.setProperty("--readhop-stage-h", `${this.stageH}px`);
    }
    this._syncLumiPositionForResize(w);
    if (this.phase === "quiz" || this.phase === "clearStory") {
      this._layoutQuizBubbles(false, w, h);
    }
  }

  _lumiOffsetY() {
    return Math.min(22, Math.max(12, Math.round(this.stageH * 0.19)));
  }

  _stonePos(stepIdx, w = this.loop ? this.loop.width : 360) {
    const count = this.currentStory ? this.currentStory.chunks.length : 4;
    const totalNodes = count + 1;
    const margin = 38;
    const span = Math.max(120, w - margin * 2);
    const x = margin + (span * Math.min(stepIdx, totalNodes - 1)) / Math.max(1, totalNodes - 1);
    const yRatio = this.stageH < 100 ? 0.76 : 0.72;
    const y = this.stageH * yRatio;
    return { x, y };
  }

  _jumpArcH() {
    const yRatio = this.stageH < 100 ? 0.76 : 0.72;
    const restLumiY = this.stageH * yRatio - this._lumiOffsetY();
    const maxSafeArc = Math.max(6, restLumiY - 28);
    return Math.min(34, this.stageH * 0.28, maxSafeArc);
  }

  _syncLumiPositionForResize(w) {
    const offsetY = this._lumiOffsetY();
    if (this.lumi.jumpT < 1) {
      const fromPos = this._stonePos(Math.max(0, this.chunkIndex - 1), w);
      const toPos = this._stonePos(this.chunkIndex, w);
      this.lumi.fromX = fromPos.x;
      this.lumi.fromY = fromPos.y - offsetY;
      this.lumi.toX = toPos.x;
      this.lumi.toY = toPos.y - offsetY;
      const t = this.lumi.jumpT;
      const ease = 1 - (1 - t) * (1 - t);
      this.lumi.x = this.lumi.fromX + (this.lumi.toX - this.lumi.fromX) * ease;
      const arc = Math.sin(t * Math.PI) * this._jumpArcH();
      this.lumi.y = this.lumi.fromY + (this.lumi.toY - this.lumi.fromY) * ease - arc;
    } else {
      this._syncLumiPosition(false, w);
    }
  }

  _syncLumiPosition(animate = false, w = this.loop ? this.loop.width : 360) {
    const pos = this._stonePos(this.chunkIndex, w);
    const offsetY = this._lumiOffsetY();
    if (!animate) {
      this.lumi.x = pos.x;
      this.lumi.y = pos.y - offsetY;
      this.lumi.fromX = this.lumi.x;
      this.lumi.fromY = this.lumi.y;
      this.lumi.toX = this.lumi.x;
      this.lumi.toY = this.lumi.y;
      this.lumi.jumpT = 1;
    } else {
      this.lumi.fromX = this.lumi.x;
      this.lumi.fromY = this.lumi.y;
      this.lumi.toX = pos.x;
      this.lumi.toY = pos.y - offsetY;
      this.lumi.jumpT = 0;
    }
  }

  _resetActivePointer() {
    const pid = this.activePointerId;
    this.activePointerId = null;
    if (pid !== null && pid !== undefined) {
      try {
        if (this.canvas?.hasPointerCapture?.(pid)) {
          this.canvas.releasePointerCapture?.(pid);
        }
      } catch (_) {}
    }
  }

  _handleCanvasPointerEnd(e) {
    const pointerId = e?.pointerId ?? 0;
    if (this.activePointerId !== null && pointerId === this.activePointerId) {
      this._resetActivePointer();
    }
  }

  _handleLostPointerCapture(e) {
    const pointerId = e?.pointerId;
    if (this.activePointerId !== null && (pointerId === undefined || pointerId === this.activePointerId)) {
      this._resetActivePointer();
    }
  }

  start() {
    if (this.destroyed) return;
    if (this.loop && this.loop.width > 0 && this.loop.height > 0) {
      this._computeLayout(this.loop.width, this.loop.height);
    }
    this.storage.resetSessionMissStreak?.("readHop");
    this.params = getReadHopParams(this.storage.getGameStats("readHop").skill);
    this.deck = selectReadDeck(this.params.maxTier, TOTAL_STORIES);
    this._loadStory(0);
    this.loop.start();
  }

  stop() {
    this._enteringQuizPending = false;
    this.isListeningSample = false;
    this._listenPreElapsedMs = 0;
    this._listenStartMs = 0;
    this._clearListenReadyTimer();
    this._resetActivePointer();
    this._clearTimers();
    this._clearSpeechTimers();
    this.synth.stopSpeech();
    this.loop.stop();
  }

  destroy() {
    this.destroyed = true;
    this._enteringQuizPending = false;
    this.isListeningSample = false;
    this._listenPreElapsedMs = 0;
    this._listenStartMs = 0;
    this._clearListenReadyTimer();
    this._resetActivePointer();
    this._clearTimers();
    this._clearSpeechTimers();
    this.clearSoundHint();
    this.synth.stopSpeech();
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    this.canvas.removeEventListener("pointerup", this._onPointerEnd);
    this.canvas.removeEventListener("pointercancel", this._onPointerEnd);
    this.canvas.removeEventListener("lostpointercapture", this._onLostPointerCapture);
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("pointerup", this._onPointerEnd);
      window.removeEventListener("pointercancel", this._onPointerEnd);
      window.removeEventListener("blur", this._onWindowBlur);
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", this._onVisibilityChange);
    }
    if (this.overlayEl && this.overlayEl.parentNode) {
      this.overlayEl.remove();
    }
    this.overlayEl = null;
    this.bookCardEl = null;
    this.meterBarEl = null;
    this.meterStoryEl = null;
    this.meterFillEl = null;
    this.meterStarsEl = null;
    this.meterBadgeEl = null;
    this.cardMainEl = null;
    this.chunksFlowEl = null;
    this.controlsEl = null;
    this.quizPromptEl = null;
    this.cardListenBtnEl = null;
    this.finaleViewEl = null;
    this.finaleMorasEl = null;
    this.finaleStarsEl = null;
    this.finaleLabelEl = null;
    this.soundHintEl = null;
    this.listenBtnEl = null;
    this.nextBtnEl = null;
    this.onSoundNudge = null;
    this.clearCelebration = null;
    this.justHoppedChunkIdx = -1;
    this._bgCanvas = null;
    this._bgCtx = null;
    this._bubbleGradCache = null;
    this._auraGradCache = null;
    this.loop.destroy();
  }

  _triggerAnimClass(el, className, clearClasses = []) {
    if (!el) return;
    el.classList.remove(className, ...clearClasses);
    void el.offsetWidth;
    el.classList.add(className);
  }

  _loadStory(idx) {
    if (this.destroyed) return;
    this.synth.stopSpeech();
    this._clearSpeechTimers();
    this._clearTimers();
    this._clearListenReadyTimer();
    this.isListeningSample = false;
    this._listenPreElapsedMs = 0;
    this._listenStartMs = 0;
    this.clearSoundHint();
    this.storyIndex = idx;
    this.params = getReadHopParams(this.storage.getGameStats("readHop").skill);
    this.currentStory = this.deck[idx % this.deck.length];
    this.chunkIndex = 0;
    this.isStepping = false;
    this._enteringQuizPending = false;
    this.storyMissed = false;
    this.safetyAssistActive = false;
    this.phase = "reading";
    this.clearTimer = 0;
    this.clearCelebration = null;
    this.justHoppedChunkIdx = -1;
    this.bubbles = [];
    this.storyChunkDeltas = [];
    this.currentStoryRhythm = null;
    this.stepStartTime = performance.now();
    this.readingIdleTimer = 0;
    this.showReadingIdleHint = false;
    this.quizIdleTimer = 0;
    this._idleHandHintEl = null;
    if (this.bookCardEl) {
      this.bookCardEl.classList.remove("is-hop-tap", "is-hop-bounce", "is-story-clear-pop");
    }

    this._renderOverlayDOM();
    this._syncLumiPosition(false);
    this._emitProgress();
  }

  _updateMeterUI(rhythm = this.currentStoryRhythm, { pulse = false, isStoryComplete = false } = {}) {
    if (!this.meterBarEl) return;
    if (this.meterStoryEl) {
      this.meterStoryEl.textContent = `${Math.min(TOTAL_STORIES, this.storyIndex + 1)}/${TOTAL_STORIES}`;
    }
    if (this.meterFillEl) {
      const totalChunks = this.currentStory ? Math.max(1, this.currentStory.chunks.length) : 1;
      const doneChunks = this.phase === "quiz" || this.phase === "clearStory"
        ? totalChunks
        : Math.min(totalChunks, this.storyChunkDeltas.length);
      const pct = Math.round((doneChunks / totalChunks) * 100);
      this.meterFillEl.style.width = `${pct}%`;
    }

    const zoneClasses = ["is-zone-ideal", "is-zone-fast", "is-zone-slow", "is-zone-mash"];
    this.meterBarEl.classList.remove(...zoneClasses);
    this.meterBarEl.classList.toggle("is-reading-active", this.phase === "reading");
    this.meterBarEl.classList.toggle("is-story-complete", Boolean(isStoryComplete));

    if (rhythm) {
      if (rhythm.isMash) {
        this.meterBarEl.classList.add("is-zone-mash");
      } else if (rhythm.zone === "ideal") {
        this.meterBarEl.classList.add("is-zone-ideal");
      } else if (rhythm.zone === "fast") {
        this.meterBarEl.classList.add("is-zone-fast");
      } else {
        this.meterBarEl.classList.add("is-zone-slow");
      }
    }

    if (this.meterStarsEl) {
      const stars = rhythm ? Math.max(1, Math.min(3, rhythm.stars)) : 0;
      this.meterStarsEl.textContent = `${"★".repeat(stars)}${"☆".repeat(3 - stars)}`;
    }
    if (this.meterBadgeEl) {
      if (!rhythm) {
        this.meterBadgeEl.textContent = "おんどく";
      } else if (isStoryComplete || this.phase === "quiz" || this.phase === "clearStory") {
        this.meterBadgeEl.textContent = rhythm.label;
      } else {
        this.meterBadgeEl.textContent = COMPACT_RHYTHM_BADGES[rhythm.label] || rhythm.label;
      }
    }

    if (pulse) {
      this.meterBarEl.classList.remove("is-pulsing");
      void this.meterBarEl.offsetWidth;
      this.meterBarEl.classList.add("is-pulsing");
    }
  }

  _renderOverlayDOM() {
    if (!this.chunksFlowEl || !this.currentStory) return;
    const isQuiz = this.phase === "quiz" || this.phase === "clearStory";
    const isFinale = this.phase === "finale";

    this.overlayEl.style.setProperty("--ruby-opacity", String(this.params.rubyOpacity));
    this.overlayEl.classList.toggle("is-quiz", isQuiz);
    this.overlayEl.classList.toggle("is-finale", isFinale);
    if (this.meterBarEl) this.meterBarEl.hidden = isFinale;
    if (this.cardMainEl) this.cardMainEl.hidden = isFinale;
    if (this.finaleViewEl) this.finaleViewEl.hidden = !isFinale;
    this.controlsEl.hidden = isQuiz || isFinale;
    this.quizPromptEl.hidden = !isQuiz;
    this.quizPromptEl.textContent = this.currentStory.prompt || DEFAULT_QUIZ_PROMPT;

    this._updateMeterUI(this.currentStoryRhythm, {
      pulse: false,
      isStoryComplete: isQuiz && Boolean(this.currentStoryRhythm)
    });

    this.chunksFlowEl.innerHTML = "";
    this._idleHandHintEl = null;
    this.nextBtnEl?.classList?.remove("is-idle-nudge");
    if (Array.isArray(this.chunksFlowEl.children) && this.chunksFlowEl.children.length > 0) {
      this.chunksFlowEl.children.length = 0;
    }
    this.currentStory.chunks.forEach((chunk, idx) => {
      const el = document.createElement(isQuiz ? "span" : "button");
      if (!isQuiz) el.type = "button";

      const isDone = idx < this.chunkIndex;
      const isCurrent = this.phase === "reading" && idx === this.chunkIndex;
      const isJustDone = this.phase === "reading" && this.justHoppedChunkIdx >= 0 && idx === this.justHoppedChunkIdx;
      const isJustCurrent = isCurrent && this.justHoppedChunkIdx >= 0 && idx === this.justHoppedChunkIdx + 1;
      el.className = [
        "readhop-chunk",
        isCurrent ? "is-current" : "",
        isDone ? "is-done" : "",
        isJustDone ? "is-just-done" : "",
        isJustCurrent ? "is-just-current" : ""
      ].filter(Boolean).join(" ");
      el.classList.add("readhop-chunk");
      if (isCurrent) el.classList.add("is-current");
      if (isDone) el.classList.add("is-done");
      if (isJustDone) el.classList.add("is-just-done");
      if (isJustCurrent) el.classList.add("is-just-current");

      if (isQuiz) {
        el.innerHTML = `<span class="readhop-chunk-text">${buildChunkMoraHTML(chunk, true, false)}</span>`;
      } else {
        const moraCount = splitChunkMoras(chunk).length;
        const showHandHint = isCurrent && ((this.storyIndex === 0 && idx === 0) || this.showReadingIdleHint);
        el.innerHTML = `
          <span class="readhop-chunk-text">${buildChunkMoraHTML(chunk, true, true)}</span>
          ${buildMoraDotsHTML(moraCount)}
          ${isDone ? `<span class="readhop-star-mark" aria-hidden="true">✓★</span>` : ""}
          ${showHandHint ? `<span class="readhop-hand-hint" aria-hidden="true">👆</span>` : ""}
        `;

        el.addEventListener("click", () => {
          if (this.destroyed || this.done || this.phase !== "reading" || this.isStepping || this._enteringQuizPending) return;
          this.synth.unlock();
          if (idx === this.chunkIndex) {
            this._advanceChunk();
          } else if (idx < this.chunkIndex) {
            this.synth.playTap();
            this._playStoryChunkSync(idx, { singleChunk: true });
          }
        });
      }

      this.chunksFlowEl.appendChild(el);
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
    if (this.destroyed || this.phase !== "reading" || this.done || !this.currentStory || this.isStepping || this._enteringQuizPending) return;
    const readingIdx = this.chunkIndex;
    if (readingIdx < 0 || readingIdx >= this.currentStory.chunks.length) return;
    this.isStepping = true;
    this.readingIdleTimer = 0;
    this.showReadingIdleHint = false;
    if (this._idleHandHintEl) {
      this._idleHandHintEl.remove?.();
      this._idleHandHintEl = null;
    }
    this.nextBtnEl?.classList?.remove("is-idle-nudge", "is-listen-ready");
    const wasListeningSample = this.isListeningSample;
    this.isListeningSample = false;
    this._clearListenReadyTimer();
    this.synth.stopSpeech();
    this._clearSpeechTimers();
    this._resetWaveClasses(true);

    if (wasListeningSample) {
      // お手本再生中の割り込みタップ時は視聴時間を除外した公平な基準時刻へフォールバック
      const nowMs = performance.now();
      const moraCount = Math.max(1, splitChunkMoras(this.currentStory.chunks[readingIdx]).length);
      const fairMsPerMora = this.params.maxTier >= 2 ? 420 : 560;
      const preElapsed = Math.max(0, this._listenPreElapsedMs || 0);
      const fallbackElapsed = Math.max(preElapsed, moraCount * fairMsPerMora);
      this.stepStartTime = nowMs - fallbackElapsed;
    }
    this._listenPreElapsedMs = 0;
    this._listenStartMs = 0;

    const activeChunkEl = this.chunksFlowEl ? this.chunksFlowEl.children[readingIdx] : null;
    if (activeChunkEl) {
      this._triggerAnimClass(activeChunkEl, "is-hopping");
    }
    this._triggerAnimClass(this.bookCardEl, "is-hop-tap", ["is-hop-bounce", "is-story-clear-pop"]);

    const readDeltaMs = Math.max(50, performance.now() - this.stepStartTime);
    this.storyChunkDeltas.push(readDeltaMs);
    this.totalMorasRead += splitChunkMoras(this.currentStory.chunks[readingIdx]).length;
    const liveRhythm = evaluateReadRhythm(this.storyChunkDeltas, this.currentStory, this.params.maxTier);
    this.currentStoryRhythm = liveRhythm;
    this._updateMeterUI(liveRhythm, { pulse: true, isStoryComplete: false });

    this._playChunkMoraWave(readingIdx, 105, () => {
      if (this.destroyed || this.phase !== "reading" || this.done || this._enteringQuizPending) return;
      this.isStepping = false;
      this.stepStartTime = performance.now();
      this.chunkIndex += 1;
      this._syncLumiPosition(true);
      this.synth.playHop(this.chunkIndex - 1, true, this.combo);

      const pos = this._stonePos(this.chunkIndex);
      this.fx.burst(pos.x, pos.y - 16, {
        count: 12,
        colors: [this.currentStory.color, "#fde047", "#38bdf8"],
        speed: 155,
        size: 4.5
      });
      this.fx.ring(pos.x, pos.y - 12, { color: "#fde047", startR: 12, endR: 54, lineWidth: 4 });

      this.justHoppedChunkIdx = readingIdx;
      this._renderOverlayDOM();
      this.justHoppedChunkIdx = -1;

      const isStoryComplete = this.chunkIndex >= this.currentStory.chunks.length;
      this._triggerAnimClass(
        this.bookCardEl,
        isStoryComplete ? "is-story-clear-pop" : "is-hop-bounce",
        ["is-hop-tap", "is-hop-bounce", "is-story-clear-pop"]
      );

      if (isStoryComplete) {
        this._enteringQuizPending = true;
        this.phase = "transitioning";
        this.storyRhythms.push(liveRhythm);
        this._updateMeterUI(liveRhythm, { pulse: true, isStoryComplete: true });
        this.lumi.cheerTimer = 0.65;
        this.synth.playCharClear();
        this._schedule(() => {
          if (!this.destroyed && (this.phase === "transitioning" || this.phase === "reading") && !this.done) {
            this._enterQuizPhase();
          }
        }, 680);
      }
    });
  }

  _getQuizSafeZone(w, h) {
    const canvasRect = this.canvas.getBoundingClientRect ? this.canvas.getBoundingClientRect() : { top: 0, height: 0 };
    const promptRect = this.quizPromptEl && this.quizPromptEl.getBoundingClientRect
      ? this.quizPromptEl.getBoundingClientRect()
      : null;

    let topSafe;
    if (promptRect && promptRect.height > 0 && canvasRect && canvasRect.height > 0) {
      topSafe = Math.max(this.stageH + 56, (promptRect.bottom - canvasRect.top) + 8);
    } else {
      topSafe = Math.min(h * 0.48, this.stageH + 92);
    }

    const maxTopSafe = Math.max(this.stageH + 12, h - 56);
    topSafe = Math.min(topSafe, maxTopSafe);
    if (h < 260) {
      topSafe = Math.min(topSafe, Math.max(this.stageH + 6, Math.round(h * 0.42)));
    }
    const bottomSafe = Math.max(topSafe + 24, h - 6);
    const availH = Math.max(24, bottomSafe - topSafe);
    return { topSafe, bottomSafe, availH };
  }

  _layoutQuizBubbles(animateEntry = false, wArg = null, hArg = null) {
    if (!this.bubbles.length) return;
    const w = wArg ?? (this.loop ? this.loop.width : 360);
    const h = hArg ?? (this.loop ? this.loop.height : 600);
    const { topSafe, bottomSafe, availH } = this._getQuizSafeZone(w, h);

    // 狭高画面（横向きスマホ・極小画面等）では横1列3並びへ自動切替し、縦2段の画面外見切れ・重なりを防止
    const useSingleRow = availH < 136 || (w >= 420 && availH < 176);

    let coords;
    let radius;

    if (useSingleRow) {
      const maxRByH = Math.floor((availH - 6) / 2);
      const maxRByW = Math.floor((w - 24) / 6.8);
      const capR = Math.max(12, Math.min(48, maxRByH, maxRByW));
      const minR = Math.min(24, capR);
      radius = Math.max(minR, capR);
      const cy = topSafe + availH * 0.5;
      coords = [
        { x: w * 0.21, y: cy },
        { x: w * 0.50, y: cy },
        { x: w * 0.79, y: cy }
      ];
    } else {
      const maxRByH = Math.floor((availH - 22) / 4.2);
      const maxRByW = Math.floor((w * 0.46 - 12) / 2);
      const capR = Math.max(12, Math.min(54, Math.floor(w * 0.142), Math.floor(availH * 0.205), maxRByH, maxRByW));
      const minR = Math.min(28, capR);
      radius = Math.max(minR, capR);
      const maxBandH = Math.min(availH, Math.max(radius * 4.2 + 12, Math.min(availH, 270)));
      const worstFloatShift = 2 * Math.hypot(2.5, 5);
      while (radius > minR) {
        const dy = Math.max(0, maxBandH - 2 * radius - 12);
        const diagGap = Math.hypot(w * 0.23, dy) - 2 * radius - worstFloatShift;
        const horizGap = w * 0.46 - 2 * radius - 5;
        if (diagGap >= 18 && horizGap >= 18) break;
        radius -= 1;
      }

      const bandTop = topSafe + Math.max(0, (availH - maxBandH) * 0.35);
      const yTop = bandTop + radius + 5;
      const yBot = Math.min(bottomSafe - radius - 5, bandTop + maxBandH - radius - 5);

      coords = [
        { x: w * 0.27, y: yTop },
        { x: w * 0.73, y: yTop },
        { x: w * 0.50, y: Math.max(yTop + radius * 1.4, yBot) }
      ];
    }

    this.bubbles.forEach((b, idx) => {
      const pos = coords[idx % coords.length];
      const padX = Math.min(8, Math.max(2, w / 2 - radius - 2));
      const padY = Math.min(8, Math.max(2, h / 2 - radius - 2));
      const clampedX = Math.max(radius + padX, Math.min(w - radius - padX, pos.x));
      const clampedY = Math.max(radius + padY, Math.min(h - radius - padY, pos.y));
      b.baseX = clampedX;
      b.baseY = clampedY;
      b.radius = radius;
      b.x = clampedX;
      b.y = animateEntry ? h + 60 : clampedY;
    });
  }

  _enterQuizPhase() {
    if (this.destroyed || this.done) return;
    this._enteringQuizPending = false;
    this.isListeningSample = false;
    this._listenPreElapsedMs = 0;
    this._listenStartMs = 0;
    this._clearListenReadyTimer();
    this.nextBtnEl?.classList?.remove("is-listen-ready");
    this.phase = "quiz";
    this.clearCelebration = null;
    this.clearTimer = 0;
    this.justHoppedChunkIdx = -1;
    this.synth.stopSpeech();
    this._clearSpeechTimers();
    if (this.bookCardEl) {
      this.bookCardEl.classList.remove("is-hop-tap", "is-hop-bounce", "is-story-clear-pop");
    }
    this._renderOverlayDOM();

    const choices = buildReadQuizChoices(this.currentStory);
    this.bubbles = choices.map((ch, idx) => ({
      ...ch,
      baseX: 0,
      baseY: 0,
      x: 0,
      y: 0,
      radius: 48,
      phase: idx * 2.1,
      eliminated: false,
      popScale: 1,
      wobble: 0
    }));

    this._layoutQuizBubbles(true);
    this.quizIdleTimer = 0;
    this.stepStartTime = performance.now();
  }

  _handleCanvasPointerDown(e) {
    if (this.destroyed || this.done) return;
    if (this.loop && (this.loop.width <= 0 || this.loop.height <= 0)) return;
    const pointerId = e?.pointerId ?? 0;
    if (this.activePointerId !== null && pointerId !== this.activePointerId) return;

    if (this.phase === "finale") {
      e?.preventDefault?.();
      this.synth.unlock();
      this._completeFinale();
      return;
    }
    if (this.phase !== "quiz") return;
    if (!Number.isFinite(e?.clientX) || !Number.isFinite(e?.clientY)) return;
    const rect = this.canvas?.getBoundingClientRect?.();
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return;

    e?.preventDefault?.();
    this.activePointerId = pointerId;
    try {
      this.canvas.setPointerCapture?.(pointerId);
    } catch (_) {}
    this.synth.unlock();

    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    // ヒット半径（radius + 6）内で中心に最も近い1バブルのみ判定し、誤爆を防ぐ
    let nearest = null;
    let nearestDist = Infinity;
    for (const b of this.bubbles) {
      if (b.eliminated) continue;
      const dist = Math.hypot(px - b.x, py - b.y);
      if (dist <= b.radius + 6 && dist < nearestDist) {
        nearest = b;
        nearestDist = dist;
      }
    }
    if (!nearest) return;

    const res = evaluateReadChoice(nearest.id, this.currentStory);
    const reactionMs = performance.now() - this.stepStartTime;
    this.sessionAttempts += 1;

    if (res.correct) {
      this.sessionHits += 1;
      this.combo += 1;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.fx.setCombo(this.combo);
      if (!this.storyMissed) {
        this.starsEarned += 1;
      }

      const storyColor = this.currentStory.color || "#fde047";
      this.clearCelebration = {
        x: nearest.x,
        y: nearest.y,
        baseRadius: nearest.radius,
        answerEmoji: nearest.emoji,
        answerLabel: nearest.label,
        sceneEmoji: this.currentStory.sceneEmoji,
        color: storyColor,
        elapsed: 0,
        duration: CLEAR_STORY_DURATION_SEC
      };

      const ddaRes = this.storage.recordAttempt("readHop", {
        success: true,
        reactionMs,
        targetMs: this.params.targetReactionMs
      });
      if (ddaRes) {
        this.params = getReadHopParams(ddaRes.skill);
      }

      this.loop.triggerHitStop(0.04);
      this.fx.burst(nearest.x, nearest.y, {
        count: 24,
        colors: [storyColor, "#fde047", "#34d399", "#38bdf8", "#f472b6"],
        speed: 240
      });
      this.fx.confetti(nearest.x, nearest.y, {
        count: 24,
        spreadX: 190
      });
      this.fx.ring(nearest.x, nearest.y, {
        color: "#ffffff",
        startR: Math.max(14, nearest.radius * 0.35),
        endR: Math.max(88, nearest.radius * 2.15),
        lineWidth: 6,
        life: 0.30
      });
      this.fx.ring(nearest.x, nearest.y, {
        color: storyColor,
        startR: Math.max(20, nearest.radius * 0.48),
        endR: Math.max(122, nearest.radius * 2.75),
        lineWidth: 5,
        life: 0.45
      });
      this.fx.pulseVignette(storyColor, 0.34);
      this.fx.floatSymbol(nearest.x, nearest.y - 34, "★", "#fde047", 1.4);
      this.fx.flash("#fde047", 0.16);
      this.synth.playCatch(this.combo);
      this.lumi.cheerTimer = CLEAR_STORY_DURATION_SEC;

      this.phase = "clearStory";
      this.clearTimer = CLEAR_STORY_DURATION_SEC;
      this._emitProgress();
    } else {
      this.storyMissed = true;
      this.quizIdleTimer = 0;
      this.combo = 0;
      this.fx.setCombo(0);
      nearest.eliminated = true;
      nearest.wobble = 1;
      const ddaRes = this.storage.recordAttempt("readHop", {
        success: false,
        reactionMs,
        targetMs: this.params.targetReactionMs
      });
      if (ddaRes) {
        this.params = getReadHopParams(ddaRes.skill);
        if (this.overlayEl) {
          this.overlayEl.style.setProperty(
            "--ruby-opacity",
            String(ddaRes.safetyTriggered ? 1 : this.params.rubyOpacity)
          );
        }
        if (ddaRes.safetyTriggered) {
          this.safetyAssistActive = true;
        }
      }
      this.fx.shake(4.5, 0.14);
      this.fx.ring(nearest.x, nearest.y, { color: "#fb7185", startR: 14, endR: 60, lineWidth: 3.5 });
      this.synth.playGentleMiss();
      this._emitProgress();
    }
  }

  _update(dt, now) {
    if (this.destroyed) return;
    this.fx.update(dt);
    const tSec = now / 1000;

    if (this.lumi.jumpT < 1) {
      this.lumi.jumpT = Math.min(1, this.lumi.jumpT + dt * 4.2);
      const t = this.lumi.jumpT;
      const ease = 1 - (1 - t) * (1 - t);
      this.lumi.x = this.lumi.fromX + (this.lumi.toX - this.lumi.fromX) * ease;
      const arc = Math.sin(t * Math.PI) * this._jumpArcH();
      this.lumi.y = this.lumi.fromY + (this.lumi.toY - this.lumi.fromY) * ease - arc;
      this.fx.emitTrail("lumi", this.lumi.x, this.lumi.y, {
        color: "#fde047",
        width: 11,
        life: 0.24,
        spark: true
      });
      this.lumi.scaleX = t < 0.5 ? 0.86 : 1.12;
      this.lumi.scaleY = t < 0.5 ? 1.16 : 0.88;
    } else {
      this.lumi.scaleX += (1 - this.lumi.scaleX) * Math.min(1, dt * 12);
      this.lumi.scaleY += (1 - this.lumi.scaleY) * Math.min(1, dt * 12);
    }

    if (this.lumi.cheerTimer > 0) {
      this.lumi.cheerTimer = Math.max(0, this.lumi.cheerTimer - dt);
    }

    if (
      this.phase === "reading" &&
      !this.isStepping &&
      !this.isListeningSample &&
      !this.done &&
      this.currentStory &&
      this.chunkIndex < this.currentStory.chunks.length
    ) {
      this.readingIdleTimer += dt;
      if (this.isFirstSession && !this.showReadingIdleHint && this.readingIdleTimer >= 2.5) {
        this.showReadingIdleHint = true;
        const isAlreadyHinted = this.storyIndex === 0 && this.chunkIndex === 0;
        if (!isAlreadyHinted && this.chunksFlowEl) {
          const activeEl = this.chunksFlowEl.children?.[this.chunkIndex];
          if (activeEl && typeof document !== "undefined" && document.createElement) {
            const hintSpan = document.createElement("span");
            hintSpan.className = "readhop-hand-hint";
            hintSpan.setAttribute("aria-hidden", "true");
            hintSpan.textContent = "👆";
            activeEl.appendChild(hintSpan);
            this._idleHandHintEl = hintSpan;
          }
        }
        this.nextBtnEl?.classList?.add("is-idle-nudge");
      }
    } else if (this.phase === "quiz") {
      this.quizIdleTimer += dt;
    }

    if (this.phase !== "clearStory") {
      for (const b of this.bubbles) {
        const floatY = Math.sin(tSec * this.params.bubbleFloatSpeed + b.phase) * 5;
        const floatX = Math.cos(tSec * 1.1 + b.phase) * 2.5;
        b.x += (b.baseX + floatX - b.x) * Math.min(1, dt * 10);
        b.y += (b.baseY + floatY - b.y) * Math.min(1, dt * 8);
        if (b.wobble > 0) b.wobble = Math.max(0, b.wobble - dt * 4);
      }
    }

    if (this.phase === "clearStory") {
      if (this.clearCelebration) {
        this.clearCelebration.elapsed = Math.min(
          this.clearCelebration.duration,
          this.clearCelebration.elapsed + dt
        );
      }
      this.clearTimer -= dt;
      if (this.clearTimer <= 0) {
        this.clearCelebration = null;
        if (this.storyIndex + 1 >= TOTAL_STORIES) {
          this._enterFinalePhase();
        } else {
          this._loadStory(this.storyIndex + 1);
        }
      }
    } else if (this.phase === "finale") {
      this.finaleElapsed += dt;
      this.finaleTimer -= dt;
      this._updateFinaleCountUp();
      if (this.finaleTimer <= 0) {
        this._completeFinale();
      }
    }
  }

  _enterFinalePhase() {
    if (this.destroyed || this.done || this.phase === "finale") return;
    this._enteringQuizPending = false;
    this.isListeningSample = false;
    this._listenPreElapsedMs = 0;
    this._listenStartMs = 0;
    this._clearListenReadyTimer();
    this.nextBtnEl?.classList?.remove("is-listen-ready");
    this._resetActivePointer();
    this.phase = "finale";
    this.clearCelebration = null;
    this.justHoppedChunkIdx = -1;
    this.synth.stopSpeech();
    this._clearSpeechTimers();
    this._clearTimers();
    this.clearSoundHint();
    this.bubbles = [];
    this.finaleTimer = FINALE_DURATION_SEC;
    this.finaleElapsed = 0;

    this.sessionSummary = computeReadSessionSummary({
      firstTryHits: this.starsEarned,
      storyRhythms: this.storyRhythms,
      totalMoras: this.totalMorasRead
    });

    if (this.overlayEl) {
      this.overlayEl.classList.remove("is-quiz");
      this.overlayEl.classList.add("is-finale");
    }
    if (this.meterBarEl) this.meterBarEl.hidden = true;
    if (this.cardMainEl) this.cardMainEl.hidden = true;
    if (this.quizPromptEl) this.quizPromptEl.hidden = true;
    if (this.controlsEl) this.controlsEl.hidden = true;
    if (this.finaleViewEl) this.finaleViewEl.hidden = false;

    if (this.finaleStarsEl) {
      const s = this.sessionSummary.avgRhythmStars;
      this.finaleStarsEl.textContent = `${"★".repeat(s)}${"☆".repeat(3 - s)}`;
    }
    if (this.finaleLabelEl) {
      this.finaleLabelEl.textContent = this.sessionSummary.rhythmLabel;
    }
    this._updateFinaleCountUp();

    const w = this.loop ? this.loop.width : 360;
    const h = this.loop ? this.loop.height : 600;
    this.lumi.cheerTimer = FINALE_DURATION_SEC;
    this.synth.playHatch();
    this.fx.burst(w * 0.5, this.stageH * 0.55, {
      count: 30,
      colors: ["#fde047", "#34d399", "#38bdf8", "#f472b6", "#c084fc"],
      speed: 240,
      gravity: 140
    });
    this.fx.confetti(w * 0.5, this.stageH * 0.48, {
      count: 34,
      spreadX: Math.min(260, w * 0.65)
    });
    this.fx.pulseVignette("#fde047", 0.3);
    this.fx.burst(w * 0.5, h * 0.45, {
      count: 20,
      colors: ["#fde047", "#fb7185", "#38bdf8", "#34d399"],
      speed: 190,
      gravity: 110
    });
    this.fx.ring(w * 0.5, this.stageH * 0.55, { color: "#fde047", startR: 18, endR: 130, lineWidth: 5 });
    this.fx.flash("#fde047", 0.14);

    this._schedule(() => {
      if (this.phase === "finale" && !this.destroyed && !this.done) {
        this.fx.burst(w * 0.3, h * 0.36, {
          count: 14,
          colors: ["#fde047", "#f472b6", "#38bdf8"],
          speed: 170,
          gravity: 130
        });
        this.fx.burst(w * 0.7, h * 0.36, {
          count: 14,
          colors: ["#34d399", "#fde047", "#a78bfa"],
          speed: 170,
          gravity: 130
        });
      }
    }, 460);
  }

  _updateFinaleCountUp() {
    if (!this.finaleMorasEl || !this.sessionSummary) return;
    const progress = Math.min(1, Math.max(0, this.finaleElapsed / 0.72));
    const eased = 1 - (1 - progress) * (1 - progress);
    const shownMoras = Math.round(this.sessionSummary.totalMoras * eased);
    this.finaleMorasEl.textContent = String(shownMoras);
  }

  _completeFinale() {
    if (this.destroyed || this.done) return;
    this.done = true;
    this.phase = "done";
    this._finishSession();
  }

  _finishSession() {
    this.isListeningSample = false;
    this._listenPreElapsedMs = 0;
    this._listenStartMs = 0;
    this._clearListenReadyTimer();
    this.loop.stop();
    this.synth.stopSpeech();
    this._clearSpeechTimers();
    this._clearTimers();
    this.clearSoundHint();
    this.synth.playFanfare();
    const accuracyPct = this.sessionAttempts > 0
      ? Math.round((this.sessionHits / this.sessionAttempts) * 100)
      : 100;
    const summary = this.sessionSummary || computeReadSessionSummary({
      firstTryHits: this.starsEarned,
      storyRhythms: this.storyRhythms,
      totalMoras: this.totalMorasRead
    });
    if (this.onComplete) {
      this.onComplete({
        starsEarned: summary.starsEarned,
        accuracyPct,
        bestCombo: this.bestCombo,
        skill: this.storage.getGameStats("readHop").skill,
        totalMoras: summary.totalMoras,
        avgRhythmStars: summary.avgRhythmStars,
        rhythmLabel: summary.rhythmLabel,
        customMessage: summary.customMessage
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
          grad.addColorStop(0, "#0b1636");
          grad.addColorStop(1, "#172554");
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
      grad.addColorStop(0, "#0b1636");
      grad.addColorStop(1, "#172554");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  _render(ctx, w, h, now) {
    const tSec = now / 1000;

    this._renderBackground(ctx, w, h);

    ctx.save();
    this.fx.applyShake(ctx);

    for (let i = 0; i < this.bgStars.length; i++) {
      const s = this.bgStars[i];
      const norm = 0.5 + 0.5 * Math.sin(tSec * 2 + s.phase);
      const palIdx = Math.min(9, Math.max(0, Math.round(norm * 9)));
      ctx.fillStyle = STAR_ALPHA_PALETTE[palIdx];
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    this._renderHopStage(ctx, w, tSec);

    if (this.phase === "quiz" || this.phase === "clearStory") {
      this._renderQuizBubbles(ctx, tSec);
    }
    if (this.phase === "clearStory" && this.clearCelebration) {
      this._renderClearCelebration(ctx, w, h, tSec);
    }

    this.fx.render(ctx, w, h);
    ctx.restore();
  }

  _drawLumi(ctx, x, y, scaleX = 1, scaleY = 1, withCrown = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scaleX, scaleY);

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

    if (withCrown) {
      ctx.fillStyle = "#fde047";
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-10, -20);
      ctx.lineTo(-11, -30);
      ctx.lineTo(-4, -24);
      ctx.lineTo(0, -33);
      ctx.lineTo(4, -24);
      ctx.lineTo(11, -30);
      ctx.lineTo(10, -20);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#f43f5e";
      ctx.beginPath();
      ctx.arc(0, -24, 2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(-5.5, -1, 2.5, 0, Math.PI * 2);
    ctx.arc(5.5, -1, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _renderFinaleStage(ctx, w, tSec) {
    const medalR = Math.min(18, Math.max(12, Math.round(this.stageH * 0.16)));
    const xRatios = [0.17, 0.36, 0.64, 0.83];
    const stories = this.deck.slice(0, TOTAL_STORIES);

    stories.forEach((story, i) => {
      const popT = Math.min(1, Math.max(0, (this.finaleElapsed - i * 0.1) / 0.25));
      const scale = popT < 1 ? 0.35 + 0.65 * popT : 1 + Math.sin(tSec * 4 + i) * 0.05;
      const archLift = (i === 1 || i === 2) ? Math.round(this.stageH * 0.08) : 0;
      const mx = w * xRatios[i % xRatios.length];
      const my = this.stageH * 0.42 - archLift + Math.sin(tSec * 3.2 + i * 1.1) * 2;

      ctx.save();
      ctx.translate(mx, my);
      ctx.scale(scale, scale);

      ctx.fillStyle = "rgba(253, 224, 71, 0.24)";
      ctx.beginPath();
      ctx.arc(0, 0, medalR + 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, medalR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = `${Math.round(medalR * 1.15)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(story.sceneEmoji, 0, 1);

      ctx.font = "10px sans-serif";
      ctx.fillStyle = "#fde047";
      ctx.fillText("★", 0, -medalR - 4);
      ctx.restore();
    });

    const jumpH = Math.abs(Math.sin(tSec * 7.5)) * Math.min(14, this.stageH * 0.16);
    const lumiY = this.stageH * 0.74 - jumpH;
    const stretch = jumpH > 6 ? 1.08 : 0.96;
    this._drawLumi(ctx, w * 0.5, lumiY, 2 - stretch, stretch, true);
  }

  _renderHopStage(ctx, w, tSec) {
    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.56)";
    ctx.beginPath();
    ctx.roundRect(14, 8, w - 28, this.stageH - 12, 22);
    ctx.fill();
    ctx.strokeStyle = this.phase === "finale" ? "rgba(253, 224, 71, 0.7)" : "rgba(125, 211, 252, 0.28)";
    ctx.lineWidth = 2;
    ctx.stroke();

    if (this.phase === "finale") {
      this._renderFinaleStage(ctx, w, tSec);
      ctx.restore();
      return;
    }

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

    const isClearing = this.phase === "clearStory" && Boolean(this.clearCelebration);
    const goalBounce = isClearing
      ? Math.abs(Math.sin(tSec * 12)) * 11
      : -Math.sin(tSec * 3) * 3;
    const goalScale = isClearing
      ? 1.18 + Math.abs(Math.sin(tSec * 12)) * 0.16
      : 1;
    ctx.save();
    ctx.translate(pLast.x, pLast.y - 26 - goalBounce);
    ctx.scale(goalScale, goalScale);
    if (isClearing) {
      ctx.fillStyle = "rgba(253, 224, 71, 0.36)";
      ctx.beginPath();
      ctx.arc(0, 0, 21, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.font = "30px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(this.currentStory.sceneEmoji, 0, 0);
    ctx.restore();

    const maxCheerH = Math.min(16, Math.max(4, (this.stageH * (this.stageH < 100 ? 0.76 : 0.72) - this._lumiOffsetY()) - 26));
    const cheerBounce = this.lumi.cheerTimer > 0
      ? Math.abs(Math.sin(tSec * 14)) * maxCheerH
      : Math.sin(tSec * 4.5) * Math.min(3, maxCheerH * 0.35);
    this._drawLumi(ctx, this.lumi.x, this.lumi.y - cheerBounce, this.lumi.scaleX, this.lumi.scaleY, false);

    ctx.restore();
  }

  _drawSingleBubble(ctx, b, tSec = 0) {
    if (this.safetyAssistActive && b.isCorrect && !b.eliminated && this.phase === "quiz") {
      const pulse = 0.55 + 0.45 * Math.sin(tSec * 6);
      ctx.save();
      ctx.strokeStyle = `rgba(253, 224, 71, ${pulse.toFixed(2)})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius + 7 + pulse * 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (
      this.phase === "quiz" &&
      !b.eliminated &&
      (this.storyIndex === 0 || this.isFirstSession || this.quizIdleTimer >= 2.5)
    ) {
      const tapPulse = 0.5 + 0.5 * Math.sin(tSec * 4.5 + b.phase);
      ctx.save();
      ctx.strokeStyle = `rgba(125, 211, 252, ${(0.36 + 0.42 * tapPulse).toFixed(2)})`;
      ctx.lineWidth = 2.6 + tapPulse * 1.2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, b.radius + 6 + tapPulse * 3.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    const qr = Math.max(12, Math.round(b.radius));
    let bgc = this._bubbleGradCache;
    if (!bgc || bgc.ctx !== ctx || bgc.r !== qr) {
      const bGrad = ctx.createRadialGradient(-qr * 0.3, -qr * 0.3, 6, 0, 0, qr);
      bGrad.addColorStop(0, "rgba(255, 255, 255, 0.38)");
      bGrad.addColorStop(0.55, "rgba(56, 189, 248, 0.32)");
      bGrad.addColorStop(1, "rgba(109, 40, 217, 0.58)");
      bgc = { ctx, r: qr, grad: bGrad };
      this._bubbleGradCache = bgc;
    }

    ctx.fillStyle = bgc.grad;
    ctx.strokeStyle = b.isCorrect && this.phase === "clearStory" ? "#fde047" : "#7dd3fc";
    ctx.lineWidth = b.isCorrect && this.phase === "clearStory" ? 5 : 3;
    ctx.beginPath();
    ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 絵文字
    ctx.font = `${Math.round(b.radius * 0.78)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(b.emoji, 0, -b.radius * 0.22);

    // 不透明白ピル上に高コントラストでラベルを描画（measureText結果をバブル単位でキャッシュ）
    const fontSize = Math.max(12, Math.round(b.radius * 0.27));
    ctx.font = `900 ${fontSize}px "Hiragino Maru Gothic ProN", "Hiragino Sans", sans-serif`;
    if (b._cachedFontSize !== fontSize || b._cachedLabel !== b.label) {
      b._cachedTextW = ctx.measureText(b.label).width;
      b._cachedFontSize = fontSize;
      b._cachedLabel = b.label;
    }
    const textW = b._cachedTextW;
    const pillW = Math.min(b.radius * 1.88, Math.max(b.radius * 1.16, textW + 18));
    const pillH = Math.max(22, fontSize + 9);
    const pillY = b.radius * 0.44;

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(-pillW / 2, pillY - pillH / 2, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.strokeStyle = b.isCorrect && this.phase === "clearStory" ? "#f59e0b" : "rgba(56, 189, 248, 0.75)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#0f172a";
    ctx.fillText(b.label, 0, pillY + 0.5, pillW - 10);

    // バブルのハイライト
    ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
    ctx.beginPath();
    ctx.ellipse(-b.radius * 0.36, -b.radius * 0.42, b.radius * 0.16, b.radius * 0.08, -0.6, 0, Math.PI * 2);
    ctx.fill();

    // 誤答消去済み（eliminated）バブルへの高コントラスト「✕」オーバーレイ
    if (b.eliminated) {
      const xr = b.radius * 0.44;
      ctx.save();
      ctx.globalAlpha = Math.min(0.92, (ctx.globalAlpha || 1) * 3.5);
      ctx.lineCap = "round";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = Math.max(5, b.radius * 0.20);
      ctx.beginPath();
      ctx.moveTo(-xr, -xr);
      ctx.lineTo(xr, xr);
      ctx.moveTo(xr, -xr);
      ctx.lineTo(-xr, xr);
      ctx.stroke();

      ctx.strokeStyle = "#fb923c";
      ctx.lineWidth = Math.max(2.6, b.radius * 0.10);
      ctx.beginPath();
      ctx.moveTo(-xr, -xr);
      ctx.lineTo(xr, xr);
      ctx.moveTo(xr, -xr);
      ctx.lineTo(-xr, xr);
      ctx.stroke();
      ctx.restore();
    }
  }

  _renderQuizBubbles(ctx, tSec = 0) {
    const isClearing = this.phase === "clearStory" && Boolean(this.clearCelebration);
    const clearElapsed = isClearing ? this.clearCelebration.elapsed : 0;

    for (const b of this.bubbles) {
      if (isClearing) {
        if (b.isCorrect) {
          // 正解バブル殻は 0.20s でパチンと膨張・フェード破裂させて主役絵文字へ引き渡す
          const shellT = Math.min(1, clearElapsed / 0.2);
          if (shellT >= 1) continue;
          const easeOut = 1 - (1 - shellT) * (1 - shellT);
          const burstScale = 1 + 0.52 * easeOut;
          const burstAlpha = (1 - shellT) * (1 - shellT);

          ctx.save();
          ctx.translate(b.x, b.y);
          ctx.scale(burstScale, burstScale);
          ctx.globalAlpha = burstAlpha;

          ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
          ctx.strokeStyle = shellT < 0.45 ? "#ffffff" : (this.clearCelebration.color || "#fde047");
          ctx.lineWidth = Math.max(1.5, 5.5 * (1 - shellT));
          ctx.beginPath();
          ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
          ctx.beginPath();
          ctx.ellipse(-b.radius * 0.36, -b.radius * 0.42, b.radius * 0.16, b.radius * 0.08, -0.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          continue;
        }

        // 不正解バブルは 0.18s で迅速縮小フェードアウトし、画面主役の視認性を最大化
        const fadeT = Math.min(1, clearElapsed / 0.18);
        if (fadeT >= 1) continue;
        const shrinkScale = b.popScale * (1 - 0.52 * fadeT);
        const baseAlpha = b.eliminated ? 0.25 : 1;
        ctx.save();
        const wobbleX = b.wobble > 0 ? Math.sin(b.wobble * Math.PI * 5) * 8 : 0;
        ctx.translate(b.x + wobbleX, b.y);
        ctx.scale(shrinkScale, shrinkScale);
        ctx.globalAlpha = baseAlpha * (1 - fadeT);
        this._drawSingleBubble(ctx, b, tSec);
        ctx.restore();
        continue;
      }

      ctx.save();
      const wobbleX = b.wobble > 0 ? Math.sin(b.wobble * Math.PI * 5) * 8 : 0;
      ctx.translate(b.x + wobbleX, b.y);
      ctx.scale(b.popScale, b.popScale);
      ctx.globalAlpha = b.eliminated ? 0.25 : 1;
      this._drawSingleBubble(ctx, b, tSec);
      ctx.restore();
    }

    if (this.phase === "quiz" && !isClearing) {
      const showQuizHand =
        ((this.storyIndex === 0 || this.isFirstSession || this.safetyAssistActive) && this.quizIdleTimer >= 1.5) ||
        this.quizIdleTimer >= 2.5;
      if (showQuizHand) {
        const uneliminated = this.bubbles.filter((b) => !b.eliminated);
        if (uneliminated.length > 0) {
          const rep = this.safetyAssistActive
            ? (uneliminated.find((b) => b.isCorrect) || uneliminated[0])
            : uneliminated[0];
          const bob = Math.abs(Math.sin(tSec * 4.5)) * 8;
          const w = this.loop ? this.loop.width : 360;
          const h = this.loop ? this.loop.height : 600;
          const hx = Math.max(20, Math.min(w - 20, rep.x + rep.radius * 0.62));
          const hy = Math.max(this.stageH + 20, Math.min(h - 18, rep.y + rep.radius * 0.56 + bob));
          ctx.save();
          ctx.fillStyle = "rgba(15, 23, 42, 0.42)";
          ctx.beginPath();
          ctx.arc(hx, hy + 2, 14, 0, Math.PI * 2);
          ctx.fill();
          ctx.font = "30px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("👆", hx, hy);
          ctx.restore();
        }
      }
    }
  }

  _renderClearCelebration(ctx, w, h, tSec = 0) {
    const c = this.clearCelebration;
    if (!c) return;

    const { topSafe, bottomSafe, availH } = this._getQuizSafeZone(w, h);
    const pillH = Math.max(18, Math.min(28, Math.round(availH * 0.19)));
    const heroR = Math.max(20, Math.min(54, (availH - pillH - 10) * 0.44, w * 0.145));
    const isDuplicate = !c.sceneEmoji || c.sceneEmoji === c.answerEmoji;

    const targetX = w * 0.5;
    const targetY = topSafe + Math.max(heroR * 0.85, (availH - pillH * 0.65) * 0.46);

    const el = Math.max(0, c.elapsed);
    const dur = Math.max(0.2, c.duration);
    const posT = Math.min(1, el / 0.30);
    const posEase = 1 - Math.pow(1 - posT, 3);
    const dampBounce = Math.abs(Math.sin(el * Math.PI * 3.6)) * Math.exp(-el * 3.2) * Math.min(15, availH * 0.12);

    const minCenterX = (isDuplicate ? heroR * 1.15 : heroR * 1.45) + 10;
    const maxCenterX = Math.max(minCenterX, w - minCenterX);
    const minCenterY = topSafe + heroR * 0.82;
    const maxCenterY = Math.max(minCenterY, bottomSafe - heroR * 0.82 - pillH - 2);

    const rawX = c.x + (targetX - c.x) * posEase;
    const rawY = c.y + (targetY - c.y) * posEase - dampBounce;
    const curX = Math.max(minCenterX, Math.min(maxCenterX, rawX));
    const curY = Math.max(minCenterY, Math.min(maxCenterY, rawY));

    const popT = Math.min(1, el / 0.36);
    const springScale = Math.max(
      0.28,
      (0.34 + 0.76 * easeOutBack(popT)) * (1 + Math.sin(el * 11) * 0.035 * Math.exp(-el * 2.2))
    );
    const fadeAlpha = el > dur - 0.14 ? Math.max(0, (dur - el) / 0.14) : 1;
    const storyColor = c.color || "#fde047";

    ctx.save();
    ctx.globalAlpha = fadeAlpha;

    // 1. 放射サンバースト（安全領域内に収まる光輪）
    const rayCount = 12;
    const rayLen = Math.min(heroR * 2.15, Math.max(heroR * 1.3, availH * 0.48));
    ctx.save();
    ctx.translate(curX, curY);
    let ag = this._auraGradCache;
    if (!ag || ag.ctx !== ctx || ag.heroR !== heroR || ag.rayLen !== rayLen) {
      const auraGrad = ctx.createRadialGradient(0, 0, heroR * 0.2, 0, 0, rayLen);
      auraGrad.addColorStop(0, "rgba(253, 224, 71, 0.42)");
      auraGrad.addColorStop(0.55, "rgba(253, 224, 71, 0.16)");
      auraGrad.addColorStop(1, "rgba(253, 224, 71, 0)");
      ag = { ctx, heroR, rayLen, grad: auraGrad };
      this._auraGradCache = ag;
    }
    ctx.fillStyle = ag.grad;
    ctx.beginPath();
    ctx.arc(0, 0, rayLen, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(el * 1.35 + tSec * 0.15);
    for (let i = 0; i < rayCount; i++) {
      const a0 = (Math.PI * 2 * i) / rayCount;
      const a1 = a0 + Math.PI / (rayCount * 1.45);
      ctx.fillStyle = i % 2 === 0 ? storyColor : "#fde047";
      ctx.globalAlpha = fadeAlpha * 0.24;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a0) * rayLen, Math.sin(a0) * rayLen);
      ctx.lineTo(Math.cos(a1) * rayLen, Math.sin(a1) * rayLen);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 2. スプリング拡大するヒーロー挿絵メダル（重複時は単一ヒーロー、異絵文字時は挿絵＋正解の主役タッグ）
    ctx.save();
    ctx.translate(curX, curY);
    ctx.scale(springScale, springScale);

    if (isDuplicate) {
      const medR = heroR * 0.92;
      ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = Math.max(2.5, heroR * 0.085);
      ctx.beginPath();
      ctx.arc(0, 0, medR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = storyColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, medR + 4, 0, Math.PI * 2);
      ctx.stroke();

      ctx.font = `${Math.round(heroR * 1.18)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(c.answerEmoji, 0, 2);
    } else {
      const medW = Math.min(w - 36, heroR * 2.45);
      const medH = heroR * 1.44;
      ctx.fillStyle = "rgba(15, 23, 42, 0.8)";
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = Math.max(2.5, heroR * 0.08);
      ctx.beginPath();
      ctx.roundRect(-medW / 2, -medH / 2, medW, medH, medH / 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = storyColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-medW / 2 - 4, -medH / 2 - 4, medW + 8, medH + 8, (medH + 8) / 2);
      ctx.stroke();

      const offsetX = medW * 0.24;
      const bounceOffset = Math.sin(el * 10) * 2;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      ctx.font = `${Math.round(heroR * 1.02)}px sans-serif`;
      ctx.fillText(c.sceneEmoji, -offsetX, -1 + bounceOffset);

      ctx.font = `${Math.round(heroR * 0.96)}px sans-serif`;
      ctx.fillText(c.answerEmoji, offsetX, 1 - bounceOffset);
    }
    ctx.restore();

    // 3. 回転星マーク（5つが安全範囲で周回）
    const starCount = 5;
    const orbitRx = Math.min(w * 0.42, isDuplicate ? heroR * 1.24 : heroR * 1.48);
    const orbitRy = Math.min(heroR * 1.05, availH * 0.36);
    const starOuter = Math.max(5.5, Math.min(10, heroR * 0.2));
    for (let i = 0; i < starCount; i++) {
      const ang = el * 2.6 + (Math.PI * 2 * i) / starCount;
      const sx = curX + Math.cos(ang) * orbitRx;
      const sy = Math.max(topSafe + starOuter + 2, Math.min(bottomSafe - starOuter - 2, curY + Math.sin(ang) * orbitRy));
      const pulse = 0.78 + 0.28 * Math.sin(el * 10 + i * 1.4);
      ctx.fillStyle = i % 2 === 0 ? "#fde047" : "#ffffff";
      drawMiniStar(ctx, sx, sy, 5, starOuter * pulse, starOuter * 0.44 * pulse, ang * 1.4);
    }

    // 4. 高コントラスト白ピルラベル（正解言葉を物語色で縁取り）
    const labelText = `✨ ${c.answerLabel}！`;
    const fontSize = Math.max(12, Math.min(20, Math.round(heroR * 0.36)));
    ctx.font = `900 ${fontSize}px "Hiragino Maru Gothic ProN", "Hiragino Sans", sans-serif`;
    const measuredW = ctx.measureText(labelText).width;
    const pillW = Math.min(w - 24, Math.max(heroR * 1.7, measuredW + 24));
    const pillOffsetY = (isDuplicate ? heroR * 0.94 : heroR * 0.78) * Math.min(1.08, springScale) + pillH * 0.56;
    const pillY = Math.min(bottomSafe - pillH * 0.5 - 2, curY + pillOffsetY);

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(curX - pillW / 2, pillY - pillH / 2, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.strokeStyle = storyColor;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = "#0f172a";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(labelText, curX, pillY + 0.5, pillW - 14);

    ctx.restore();
  }
}
