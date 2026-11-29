/**
 * Game 6: ReadHop（よんで ぴょん！）音読 × 読解アクション
 * 上部ルミのジャンプ＆パーティクル＆読解星バブルは60fps Canvasで描画し、
 * 音読文章はHTML標準の <ruby> タグを用いた絵本シート型高コントラストカードで鮮明表示する。
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX } from "../core/particles.js";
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
const FINALE_DURATION_SEC = 1.6;
const DEFAULT_QUIZ_PROMPT = "✨ おはなしに あうのは どれかな？ ✨";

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
    this.storyMissed = false;
    this.safetyAssistActive = false;

    // フェーズ: "reading" | "quiz" | "clearStory" | "finale" | "done"
    this.phase = "reading";
    this.clearTimer = 0;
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

    const initialSkill = this.storage.getGameStats("readHop").skill;
    this.params = getReadHopParams(initialSkill);
    this.stepStartTime = 0;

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
      if (this.destroyed || this.done || this.isStepping || this.phase !== "reading") return;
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
    if (!this.currentStory || this.destroyed || this.done || this.isStepping || this.phase === "finale") return;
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
    this._clearSpeechTimers();
    this._resetWaveClasses(true);

    const chunks = this.currentStory.chunks;
    if (!chunks.length) return;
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
      this._clearSpeechTimers();
      this._resetWaveClasses(true);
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
    return Math.min(24, Math.max(16, Math.round(this.stageH * 0.22)));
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
      const arc = Math.sin(t * Math.PI) * 34;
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

  start() {
    this.storage.resetSessionMissStreak?.("readHop");
    this.params = getReadHopParams(this.storage.getGameStats("readHop").skill);
    this.deck = selectReadDeck(this.params.maxTier, TOTAL_STORIES);
    this._loadStory(0);
    this.loop.start();
  }

  destroy() {
    this.destroyed = true;
    this._clearTimers();
    this._clearSpeechTimers();
    this.clearSoundHint();
    this.synth.stopSpeech();
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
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
    this.loop.destroy();
  }

  _loadStory(idx) {
    if (this.destroyed) return;
    this.synth.stopSpeech();
    this._clearSpeechTimers();
    this._clearTimers();
    this.clearSoundHint();
    this.storyIndex = idx;
    this.params = getReadHopParams(this.storage.getGameStats("readHop").skill);
    this.currentStory = this.deck[idx % this.deck.length];
    this.chunkIndex = 0;
    this.isStepping = false;
    this.storyMissed = false;
    this.safetyAssistActive = false;
    this.phase = "reading";
    this.bubbles = [];
    this.storyChunkDeltas = [];
    this.currentStoryRhythm = null;
    this.stepStartTime = performance.now();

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
    this.currentStory.chunks.forEach((chunk, idx) => {
      const el = document.createElement(isQuiz ? "span" : "button");
      if (!isQuiz) el.type = "button";

      const isDone = idx < this.chunkIndex;
      const isCurrent = this.phase === "reading" && idx === this.chunkIndex;
      el.className = `readhop-chunk ${isCurrent ? "is-current" : ""} ${isDone ? "is-done" : ""}`;

      if (isQuiz) {
        el.innerHTML = `<span class="readhop-chunk-text">${buildChunkMoraHTML(chunk, true, false)}</span>`;
      } else {
        const moraCount = splitChunkMoras(chunk).length;
        el.innerHTML = `
          <span class="readhop-chunk-text">${buildChunkMoraHTML(chunk, true, true)}</span>
          ${buildMoraDotsHTML(moraCount)}
          ${isDone ? `<span class="readhop-star-mark" aria-hidden="true">★</span>` : ""}
          ${isCurrent && this.storyIndex === 0 && idx === 0 ? `<span class="readhop-hand-hint" aria-hidden="true">👆</span>` : ""}
        `;

        el.addEventListener("click", () => {
          if (this.destroyed || this.done || this.phase !== "reading" || this.isStepping) return;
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
    if (this.destroyed || this.phase !== "reading" || this.done || !this.currentStory || this.isStepping) return;
    this.isStepping = true;
    this.synth.stopSpeech();
    this._clearSpeechTimers();
    this._resetWaveClasses(true);

    const readingIdx = this.chunkIndex;
    const readDeltaMs = Math.max(50, performance.now() - this.stepStartTime);
    this.storyChunkDeltas.push(readDeltaMs);
    this.totalMorasRead += splitChunkMoras(this.currentStory.chunks[readingIdx]).length;
    const liveRhythm = evaluateReadRhythm(this.storyChunkDeltas, this.currentStory, this.params.maxTier);
    this.currentStoryRhythm = liveRhythm;
    this._updateMeterUI(liveRhythm, { pulse: true, isStoryComplete: false });

    this._playChunkMoraWave(readingIdx, 105, () => {
      if (this.destroyed || this.phase !== "reading" || this.done) return;
      this.isStepping = false;
      this.stepStartTime = performance.now();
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
        this.storyRhythms.push(liveRhythm);
        this._updateMeterUI(liveRhythm, { pulse: true, isStoryComplete: true });
        this.lumi.cheerTimer = 0.65;
        this.synth.playCharClear();
        this._schedule(() => {
          if (this.phase === "reading" && !this.done) {
            this._enterQuizPhase();
          }
        }, 680);
      }
    });
  }

  _layoutQuizBubbles(animateEntry = false, wArg = null, hArg = null) {
    if (!this.bubbles.length) return;
    const w = wArg ?? (this.loop ? this.loop.width : 360);
    const h = hArg ?? (this.loop ? this.loop.height : 600);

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

    const bottomSafe = Math.max(topSafe + 60, h - 8);
    const availH = Math.max(56, bottomSafe - topSafe);

    // 狭高画面（横向きスマホ等）では横1列3並びへ自動切替し、縦2段の画面外見切れを防止
    const useSingleRow = availH < 136 || (w >= 420 && availH < 176);

    let coords;
    let radius;

    if (useSingleRow) {
      const maxRByH = Math.floor((availH - 8) / 2);
      const maxRByW = Math.floor((w - 56) / 6.8);
      radius = Math.max(24, Math.min(48, maxRByH, maxRByW));
      const cy = topSafe + availH * 0.5;
      coords = [
        { x: w * 0.21, y: cy },
        { x: w * 0.50, y: cy },
        { x: w * 0.79, y: cy }
      ];
    } else {
      const maxRByH = Math.floor((availH - 22) / 4.2);
      radius = Math.min(54, Math.max(28, Math.floor(Math.min(w * 0.142, availH * 0.205, maxRByH))));
      const maxBandH = Math.min(availH, Math.max(radius * 4.2 + 12, Math.min(availH, 270)));
      const worstFloatShift = 2 * Math.hypot(2.5, 5);
      while (radius > 28) {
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
        { x: w * 0.50, y: Math.max(yTop, yBot) }
      ];
    }

    this.bubbles.forEach((b, idx) => {
      const pos = coords[idx % coords.length];
      const clampedX = Math.max(radius + 8, Math.min(w - radius - 8, pos.x));
      const clampedY = Math.max(radius + 8, Math.min(h - radius - 6, pos.y));
      b.baseX = clampedX;
      b.baseY = clampedY;
      b.radius = radius;
      b.x = clampedX;
      b.y = animateEntry ? h + 60 : clampedY;
    });
  }

  _enterQuizPhase() {
    if (this.destroyed || this.done) return;
    this.phase = "quiz";
    this.synth.stopSpeech();
    this._clearSpeechTimers();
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
    this.stepStartTime = performance.now();
  }

  _handleCanvasPointerDown(e) {
    if (this.destroyed || this.done) return;
    if (this.phase === "finale") {
      e.preventDefault();
      this.synth.unlock();
      this._completeFinale();
      return;
    }
    if (this.phase !== "quiz") return;
    e.preventDefault();
    this.synth.unlock();

    const rect = this.canvas.getBoundingClientRect();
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
      if (!this.storyMissed) {
        this.starsEarned += 1;
      }
      nearest.popScale = 1.35;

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
        colors: ["#fde047", "#34d399", "#38bdf8", "#f472b6"],
        speed: 240
      });
      this.fx.ring(nearest.x, nearest.y, { color: "#fde047", startR: 20, endR: 115, lineWidth: 6 });
      this.fx.floatSymbol(nearest.x, nearest.y - 34, "★", "#fde047", 1.4);
      this.fx.flash("#fde047", 0.16);
      this.synth.playCatch(this.combo);
      this.lumi.cheerTimer = 0.85;

      this.phase = "clearStory";
      this.clearTimer = 0.92;
      this._emitProgress();
    } else {
      this.storyMissed = true;
      this.combo = 0;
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
      const floatY = Math.sin(tSec * this.params.bubbleFloatSpeed + b.phase) * 5;
      const floatX = Math.cos(tSec * 1.1 + b.phase) * 2.5;
      b.x += (b.baseX + floatX - b.x) * Math.min(1, dt * 10);
      b.y += (b.baseY + floatY - b.y) * Math.min(1, dt * 8);
      if (b.wobble > 0) b.wobble = Math.max(0, b.wobble - dt * 4);
    }

    if (this.phase === "clearStory") {
      this.clearTimer -= dt;
      if (this.clearTimer <= 0) {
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
    this.phase = "finale";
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
      this._renderQuizBubbles(ctx, tSec);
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

    ctx.font = "30px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(this.currentStory.sceneEmoji, pLast.x, pLast.y - 26 + Math.sin(tSec * 3) * 3);

    const cheerBounce = this.lumi.cheerTimer > 0 ? Math.abs(Math.sin(tSec * 14)) * 16 : Math.sin(tSec * 4.5) * 3;
    this._drawLumi(ctx, this.lumi.x, this.lumi.y - cheerBounce, this.lumi.scaleX, this.lumi.scaleY, false);

    ctx.restore();
  }

  _renderQuizBubbles(ctx, tSec = 0) {
    for (const b of this.bubbles) {
      ctx.save();
      const wobbleX = b.wobble > 0 ? Math.sin(b.wobble * Math.PI * 5) * 8 : 0;
      ctx.translate(b.x + wobbleX, b.y);
      ctx.scale(b.popScale, b.popScale);
      ctx.globalAlpha = b.eliminated ? 0.25 : 1;

      if (this.safetyAssistActive && b.isCorrect && !b.eliminated && this.phase === "quiz") {
        const pulse = 0.55 + 0.45 * Math.sin(tSec * 6);
        ctx.save();
        ctx.strokeStyle = `rgba(253, 224, 71, ${pulse.toFixed(2)})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, b.radius + 7 + pulse * 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const bGrad = ctx.createRadialGradient(-b.radius * 0.3, -b.radius * 0.3, 6, 0, 0, b.radius);
      bGrad.addColorStop(0, "rgba(255, 255, 255, 0.38)");
      bGrad.addColorStop(0.55, "rgba(56, 189, 248, 0.32)");
      bGrad.addColorStop(1, "rgba(109, 40, 217, 0.58)");

      ctx.fillStyle = bGrad;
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

      // 不透明白ピル上に高コントラストでラベルを描画（星空干渉ゼロ）
      const fontSize = Math.max(12, Math.round(b.radius * 0.27));
      ctx.font = `900 ${fontSize}px "Hiragino Maru Gothic ProN", "Hiragino Sans", sans-serif`;
      const textW = ctx.measureText(b.label).width;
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

      ctx.restore();
    }
  }
}
