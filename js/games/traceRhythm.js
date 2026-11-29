/**
 * Game 4/5: HiraganaBeat & KanjiSlash
 * ひらがな・漢字の「書き順なぞり書き × リズム × モンスター撃退アクション」Canvas エンジン
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX, drawMiniStar } from "../core/particles.js";
import { renderLumiCharacter } from "../core/lumiRenderer.js";
import { getTraceRhythmParams } from "../core/dda.js";
import { HIRAGANA_GLYPHS, KANJI_GLYPHS, getStrokeEndType } from "./glyphData.js";
import {
  TRACE_SAMPLE_COUNT,
  CORNER_COS_THRESHOLD,
  dist,
  polylineLength,
  extractStrokeCorners,
  prepareStrokeTemplate,
  advanceTraceProgress,
  advanceTraceProgressAlongSegment,
  evaluateStrokeTrace,
  canAutoCompleteTrace,
  detectEarlyTraceMistake,
  computeEffectiveReactionMs,
  selectTraceDeck,
  buildStrokeDemoTimeline,
  sampleStrokeDemoTimeline,
  toPoints
} from "./traceLogic.js";

const TOTAL_CHARS = 4;
const RECENT_CHAR_HISTORY = {
  hiragana: [],
  kanji: []
};

const STAR_ALPHA_PALETTE = Array.from(
  { length: 10 },
  (_, i) => `rgba(226, 232, 240, ${(0.22 + (i / 9) * 0.5).toFixed(2)})`
);

const END_TYPE_META = {
  stop: { label: "とめ", icon: "●", color: "#34d399" },
  sweep: { label: "はらい", icon: "↗", color: "#38bdf8" },
  hook: { label: "はね", icon: "⤴", color: "#fbbf24" }
};

function interpolatePolylineAt(pts, u) {
  if (!pts || pts.length === 0) return { x: 0.5, y: 0.5 };
  if (pts.length === 1 || u <= 0) return pts[0];
  if (u >= 1) return pts[pts.length - 1];
  const f = u * (pts.length - 1);
  const idx = Math.floor(f);
  const frac = f - idx;
  const a = pts[idx];
  const b = pts[Math.min(pts.length - 1, idx + 1)];
  return {
    x: a.x + (b.x - a.x) * frac,
    y: a.y + (b.y - a.y) * frac
  };
}

function computeBadgeScale(startScreen, endScreen) {
  const strokePx = Math.hypot(endScreen.x - startScreen.x, endScreen.y - startScreen.y);
  return Math.max(0.72, Math.min(1.0, 0.72 + ((strokePx - 44) / 92) * 0.28));
}

function getNextStrokeBadgePoint(activeStart, nextDenseStroke) {
  if (!nextDenseStroke || nextDenseStroke.length === 0) return null;
  const nextStart = nextDenseStroke[0];
  if (!activeStart || dist(nextStart, activeStart) >= 0.09) {
    return nextStart;
  }
  // 始点共有時は線中腹へ退避し、それでも近接する極短画では非表示にする
  for (const u of [0.36, 0.52, 0.68]) {
    const candidate = interpolatePolylineAt(nextDenseStroke, u);
    if (dist(candidate, activeStart) >= 0.13) {
      return candidate;
    }
  }
  return null;
}

/**
 * 移動速度（px/sec）と書き始め経過時間から毛筆の線幅を算出する。
 * ゆっくり丁寧な運筆は太く力強く、素早いはらい・スラッシュは鋭く細くなる。
 */
export function computeBrushWidthFromSpeed(speedPxPerSec, baseWidth, elapsedFromDrawStart = 100) {
  const safeBase = Math.max(2, Number(baseWidth) || 14);
  const speed = Math.max(0, Number.isFinite(speedPxPerSec) ? speedPxPerSec : 120);
  const vNorm = Math.max(0, Math.min(1, (speed - 110) / (950 - 110)));
  const ease = Math.pow(vNorm, 0.72);
  let scale = 1.42 - (1.42 - 0.40) * ease;
  // 書き始め0〜75msは「筆の入り（タメ）」として一定の太さを保証
  if (Number.isFinite(elapsedFromDrawStart) && elapsedFromDrawStart < 75) {
    scale = Math.max(1.15, scale);
  }
  return safeBase * scale;
}

export class TraceRhythmGame {
  constructor(canvas, { mode, storage, synth, onProgress, onComplete, onSoundNudge = null }) {
    this.canvas = canvas;
    this.mode = mode === "kanji" ? "kanji" : "hiragana";
    this.gameId = this.mode === "kanji" ? "kanjiSlash" : "hiraganaBeat";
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
    this.done = false;

    this.charIndex = 0;
    this.deck = [];
    this.currentGlyph = null;
    this.currentStrokes = [];
    this.denseStrokes = [];
    this.resampledStrokes = [];
    this.strokeCorners = [];
    this.denseScreenStrokes = [];
    this.resampledScreenStrokes = [];
    this.strokeCornersScreen = [];
    this.denseModelStrokes = [];
    this._traceScreenPts = [];
    this._traceSegments = [];
    this._bgCanvas = null;
    this._bgCtx = null;
    this._bgCacheKey = "";
    this._completedCanvas = null;
    this._completedCtx = null;
    this._completedCacheKey = "";
    this._clearGradCache = null;
    this.strokeIndex = 0;
    this.denseCurrent = [];
    this.resampledCurrent = [];
    this.currentEndType = "stop";

    this.sessionHits = 0;
    this.sessionAttempts = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.starsEarned = 0;

    // リズムビート管理
    this.params = getTraceRhythmParams(this.storage.getActiveProfile().games[this.gameId].skill);
    this.beatClock = 0;
    this.lastBeatNum = -1;
    this.strokeStartTime = 0;
    this.drawStartTime = 0;

    // なぞり状態 & ガイドアニメーション（各画ローカル経過時間で常に位相0から再生）
    this.isDrawing = false;
    this.waitForLift = false;
    this.activePointerId = null;
    this.userPoints = [];
    this.trailLastScreen = null;
    this.trailLastTime = 0;
    this.trailSmoothedSpeed = 120;
    this.liveProgress = 0;
    this.showFingerDemo = true;
    this.fingerDemoTimer = 0;
    this.guideAnimElapsed = 0;
    this.idleElapsed = 0;
    this.reverseWarningTimer = 0;
    this.startBounceTimer = 0;
    this.wordListenPulseTimer = 0;
    this._wordListenMuted = false;
    this.nextStrokePulseTimer = 0;
    this.missFeedback = null;
    this.endCompleteFlash = null;

    // 高DDA「心眼（フラッシュ記憶）」フェーズ状態
    this.memoryPhaseTimer = 0;
    this.memoryPhaseMax = 0;
    this.memoryReviewTimer = 0;
    this.memoryReviewDuration = 0.85;
    this.memoryTimeline = null;

    // 光の筆フルおてほん再生状態
    this.demoPlayback = {
      active: false,
      elapsed: 0,
      timeline: null,
      lastCueStrokeIndex: -1,
      lastPhase: null,
      sparkles: []
    };

    // アクション演出（敵・斬撃・文字クリア・ボス戦）
    this.enemyShake = 0;
    this.enemyDefeated = false;
    this.heroLunge = 0;
    this.slashEffect = null; // { life, maxLife, color, isPerfect, angle, isBoss }
    this.padSlashes = [];
    this.flyingSlashes = [];
    this.charClearTimer = 0;
    this.charClearMaxTimer = 1.18;
    this.wordListenPulseTimer = 0;
    this._wordListenMuted = false;

    // レイアウト
    this.arenaH = 132;
    this.modelBarY = 138;
    this.modelBarH = 52;
    this.demoBtnX = 40;
    this.demoBtnY = 196;
    this.demoBtnW = 280;
    this.demoBtnH = 44;
    this.demoBtnHitX = 36;
    this.demoBtnHitY = 196;
    this.demoBtnHitW = 288;
    this.demoBtnHitH = 44;
    this.padX = 40;
    this.padY = 244;
    this.padSize = 280;

    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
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
    this.canvas.addEventListener("pointercancel", this._onPointerUp);
    this.canvas.addEventListener("lostpointercapture", this._onLostPointerCapture);
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("pointerup", this._onPointerUp);
      window.addEventListener("pointercancel", this._onPointerUp);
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

  _schedule(fn, ms) {
    const id = setTimeout(() => {
      if (!this.destroyed) fn();
    }, ms);
    this.timers.push(id);
  }

  _computeLayout(w, h) {
    const safeW = Math.max(120, Number.isFinite(w) && w > 0 ? w : 360);
    const safeH = Math.max(120, Number.isFinite(h) && h > 0 ? h : 600);
    const isCompactH = safeH < 420;
    this.arenaH = isCompactH
      ? Math.max(66, Math.min(90, Math.round(safeH * 0.21)))
      : Math.max(106, Math.min(148, Math.round(safeH * 0.22)));
    this.modelBarH = isCompactH
      ? Math.max(34, Math.min(42, Math.round(safeH * 0.11)))
      : Math.max(46, Math.min(58, Math.round(safeH * 0.088)));
    this.modelBarY = this.arenaH + (isCompactH ? 4 : 6);

    let demoGapTop = 8;
    let demoBtnH = 44;
    let demoGapBottom = 8;
    let bottomPad = isCompactH ? 6 : 14;
    const hitPadY = 0;

    let demoBarY = this.modelBarY + this.modelBarH + demoGapTop;
    let topUsed = demoBarY + demoBtnH + demoGapBottom;
    let availH = safeH - topUsed - bottomPad;
    const availW = Math.max(48, safeW - (safeW < 260 ? 16 : 32));

    // 極小画面（例: 200x200）で availH < 120 となる場合はヘッダ・余白を優先圧縮して padSize <= availH を保証
    if (availH < 120) {
      this.arenaH = Math.max(24, Math.round(safeH * 0.15));
      this.modelBarH = Math.max(22, Math.round(safeH * 0.11));
      demoGapTop = 2;
      demoGapBottom = 2;
      bottomPad = 2;
      demoBtnH = Math.min(44, Math.max(28, Math.round(safeH * 0.16)));
      this.modelBarY = this.arenaH + 2;
      demoBarY = this.modelBarY + this.modelBarH + demoGapTop;
      topUsed = demoBarY + demoBtnH + demoGapBottom;
      availH = Math.max(36, safeH - topUsed - bottomPad);
    }

    const targetMin = isCompactH ? 120 : 200;
    const minPad = Math.min(targetMin, availW, availH);
    this.padSize = Math.max(minPad, Math.min(availW, availH, 340));
    this.padX = (safeW - this.padSize) / 2;
    this.padY = topUsed + Math.max(0, (availH - this.padSize) / 2);

    this.demoBtnX = this.padX;
    this.demoBtnY = demoBarY;
    this.demoBtnW = this.padSize;
    this.demoBtnH = demoBtnH;
    this.demoBtnHitX = Math.max(0, this.demoBtnX - 4);
    this.demoBtnHitW = Math.min(safeW - this.demoBtnHitX, this.demoBtnW + 8);
    this.demoBtnHitY = demoBarY - hitPadY;
    this.demoBtnHitH = demoBtnH + hitPadY * 2;

    this._rebuildStrokeScreenCache();
  }

  _createOffscreenCanvas(w, h, dpr = 1) {
    if (typeof document === "undefined" || typeof document.createElement !== "function") {
      return null;
    }
    const canvas = document.createElement("canvas");
    const ctx = canvas?.getContext?.("2d");
    if (!ctx) return null;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { canvas, ctx };
  }

  _rebuildStrokeScreenCache() {
    this._completedCacheKey = "";
    if (!this.denseStrokes || this.denseStrokes.length === 0) {
      this.denseScreenStrokes = [];
      this.resampledScreenStrokes = [];
      this.strokeCornersScreen = [];
      this.denseModelStrokes = [];
      return;
    }
    this.denseScreenStrokes = this.denseStrokes.map((stroke) =>
      stroke.map((pt) => this._padToScreen(pt))
    );
    this.resampledScreenStrokes = this.resampledStrokes.map((stroke) =>
      stroke.map((pt) => this._padToScreen(pt))
    );
    this.strokeCornersScreen = this.strokeCorners.map((corners) =>
      corners.map((pt) => this._padToScreen(pt))
    );
    const boxSize = this.modelBarH - 10;
    const mPadX = this.padX + 6 + 2;
    const mPadY = this.modelBarY + 5 + 2;
    const mPadSize = Math.max(8, boxSize - 4);
    this.denseModelStrokes = this.denseStrokes.map((stroke) =>
      stroke.map((pt) => this._padToScreen(pt, mPadX, mPadY, mPadSize))
    );
  }

  /**
   * パッド上部『👀 おてほん再生』ボタンの描画＆ヒット領域矩形（単一ソース）。
   */
  getDemoButtonRect() {
    return {
      x: this.demoBtnX,
      y: this.demoBtnY,
      w: this.demoBtnW,
      h: this.demoBtnH,
      hitX: this.demoBtnHitX,
      hitY: this.demoBtnHitY,
      hitW: this.demoBtnHitW,
      hitH: this.demoBtnHitH
    };
  }

  /**
   * バナー内のことば再聴タップ領域矩形（デモボタンやパッドと独立、最小44px高さを保証）。
   */
  getWordListenRect() {
    const bx = this.padX;
    const by = this.modelBarY;
    const bw = this.padSize;
    const bh = this.modelBarH;
    const pillW = Math.min(116, Math.max(78, Math.round(bw * 0.36)));
    const pillX = bx + bw - pillW - 6;
    const w = Math.max(44, pillX - bx - 4);
    const hitH = Math.max(44, bh);
    const hitY = Math.max(0, by + bh - hitH);
    return {
      x: bx,
      y: by,
      w,
      h: bh,
      hitX: bx,
      hitY,
      hitW: w,
      hitH
    };
  }

  _handleWordListenTap() {
    if (this.destroyed || this.done || !this.currentGlyph || this.enemyDefeated || this.charClearTimer > 0) return;
    this.wordListenPulseTimer = 0.72;
    const rect = this.getWordListenRect();
    const cx = rect.x + rect.w * 0.5;
    const cy = rect.y + rect.h * 0.5;
    const isMuted = Boolean(this.synth?.isMuted?.());
    this._wordListenMuted = isMuted;
    if (isMuted) {
      this.onSoundNudge?.(null, "🔊 うえの「🔇」で おとON！");
      this.fx.ring(cx, cy, {
        color: "#f59e0b",
        startR: 12,
        endR: 42,
        lineWidth: 3,
        life: 0.34
      });
      return;
    }
    this.synth.playTap?.();
    this._speakGlyphIntro(this.currentGlyph);
    this.fx.ring(cx, cy, {
      color: "#38bdf8",
      startR: 12,
      endR: 42,
      lineWidth: 3,
      life: 0.34
    });
  }

  _padToScreen(pt, padX = this.padX, padY = this.padY, padSize = this.padSize) {
    return {
      x: padX + pt.x * padSize,
      y: padY + pt.y * padSize
    };
  }

  _screenToPad(clientX, clientY) {
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
    if (!(this.padSize > 0)) return null;
    const rect = this.canvas?.getBoundingClientRect?.();
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null;
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) return null;
    return {
      x: (sx - this.padX) / this.padSize,
      y: (sy - this.padY) / this.padSize,
      sx,
      sy
    };
  }

  _buildDeck() {
    const source = this.mode === "kanji" ? KANJI_GLYPHS : HIRAGANA_GLYPHS;
    const skill = this.storage.getActiveProfile().games[this.gameId].skill;
    this.params = getTraceRhythmParams(skill);
    const recentList = RECENT_CHAR_HISTORY[this.mode] || [];
    this.deck = selectTraceDeck(source, {
      maxTier: this.params.maxTier,
      count: TOTAL_CHARS,
      recentChars: recentList
    });

    // セッション間の出題偏りを防ぐため直近履歴をローリング保持（localStorageスキーマ不変）
    const eligibleCount = source.filter((g) => (g.tier || 1) <= this.params.maxTier).length || source.length;
    const maxHistory = Math.max(TOTAL_CHARS, Math.floor(eligibleCount * 0.65));
    const merged = [...recentList.filter((ch) => !this.deck.some((g) => g.char === ch)), ...this.deck.map((g) => g.char)];
    RECENT_CHAR_HISTORY[this.mode] = merged.slice(-maxHistory);
  }

  _speakGlyphIntro(glyph) {
    if (!glyph || !this.synth || this.synth.isMuted?.() || typeof this.synth.speakJapanese !== "function") {
      return;
    }
    const text =
      this.mode === "hiragana" && glyph.word && glyph.word !== glyph.reading
        ? `${glyph.reading}、${glyph.word}`
        : glyph.reading;
    if (text) {
      this.synth.speakJapanese(text);
    }
  }

  _speakGlyphClear(glyph) {
    if (!glyph || !this.synth || this.synth.isMuted?.() || typeof this.synth.speakJapanese !== "function") {
      return;
    }
    if (glyph.reading) {
      this.synth.speakJapanese(`${glyph.reading}！`);
    }
  }

  _isBossChar() {
    return this.charIndex === TOTAL_CHARS - 1;
  }

  _isMemoryConcealed() {
    return Boolean(
      this.params.ghostGuide &&
      !this.enemyDefeated &&
      !this.demoPlayback?.active &&
      this.memoryPhaseTimer <= 0 &&
      this.memoryReviewTimer <= 0
    );
  }

  _getArenaEnemyPos(w) {
    return {
      x: w * 0.76,
      y: this.arenaH * (this._isBossChar() ? 0.40 : 0.42)
    };
  }

  _releasePointer(pointerId = this.activePointerId) {
    if (pointerId !== null && pointerId !== undefined) {
      try {
        if (this.canvas.hasPointerCapture?.(pointerId)) {
          this.canvas.releasePointerCapture?.(pointerId);
        }
      } catch (_) {}
    }
    this.activePointerId = null;
  }

  _handleLostPointerCapture(e) {
    const pointerId = e?.pointerId;
    if (this.activePointerId !== null && (pointerId === undefined || pointerId === this.activePointerId)) {
      this._handleInterruptReset();
    }
  }

  _handleInterruptReset() {
    this.isDrawing = false;
    this.waitForLift = false;
    this.userPoints = [];
    this.trailLastScreen = null;
    this.liveProgress = 0;
    this._releasePointer();
  }

  start() {
    if (this.destroyed) return;
    if (this.loop && this.loop.width > 0 && this.loop.height > 0) {
      this._computeLayout(this.loop.width, this.loop.height);
    }
    this.storage.resetSessionMissStreak?.(this.gameId);
    this._buildDeck();
    this._loadChar(0);
    this.loop.start();
  }

  destroy() {
    this.destroyed = true;
    this._stopDemoPlayback({ silent: true });
    this.isDrawing = false;
    this.waitForLift = false;
    this.charClearTimer = 0;
    this.charClearMaxTimer = 1.18;
    this.wordListenPulseTimer = 0;
    this._wordListenMuted = false;
    this.trailLastScreen = null;
    this.trailLastTime = 0;
    this.trailSmoothedSpeed = 120;
    this._bgCanvas = null;
    this._bgCtx = null;
    this._completedCanvas = null;
    this._completedCtx = null;
    this._clearGradCache = null;
    this._releasePointer();
    this.synth.stopSpeech?.();
    this.timers.forEach((id) => clearTimeout(id));
    this.timers.length = 0;
    this.onSoundNudge = null;
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    this.canvas.removeEventListener("pointermove", this._onPointerMove);
    this.canvas.removeEventListener("pointerup", this._onPointerUp);
    this.canvas.removeEventListener("pointercancel", this._onPointerUp);
    this.canvas.removeEventListener("lostpointercapture", this._onLostPointerCapture);
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("pointerup", this._onPointerUp);
      window.removeEventListener("pointercancel", this._onPointerUp);
      window.removeEventListener("blur", this._onWindowBlur);
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", this._onVisibilityChange);
    }
    this.loop.destroy();
  }

  _loadChar(idx) {
    this._stopDemoPlayback({ silent: true });
    this.waitForLift = false;
    this._releasePointer();
    this.charIndex = idx;
    this.params = getTraceRhythmParams(this.storage.getActiveProfile().games[this.gameId].skill);
    this.currentGlyph = this.deck[idx % this.deck.length];
    this.currentStrokes = this.currentGlyph.strokes.map(toPoints);

    const templates = this.currentStrokes.map((s) =>
      prepareStrokeTemplate(s, TRACE_SAMPLE_COUNT, 5)
    );
    this.denseStrokes = templates.map((t) => t.dense);
    this.resampledStrokes = templates.map((t) => t.resampled);
    this.strokeCorners = this.currentStrokes.map((s) => extractStrokeCorners(s));
    const endTypes = this.denseStrokes.map((_, i) => getStrokeEndType(this.currentGlyph, i));
    this.memoryTimeline = buildStrokeDemoTimeline(this.denseStrokes, endTypes);
    this._rebuildStrokeScreenCache();

    this.strokeIndex = 0;
    this.enemyDefeated = false;
    this.charClearTimer = 0;
    this.charClearMaxTimer = 1.18;
    this.wordListenPulseTimer = 0;
    this._wordListenMuted = false;
    this.missFeedback = null;
    this.endCompleteFlash = null;
    this.reverseWarningTimer = 0;
    this.startBounceTimer = 0;
    this.wordListenPulseTimer = 0;
    this._wordListenMuted = false;
    this.memoryReviewTimer = 0;
    this.memoryReviewDuration = 0.85;
    this.padSlashes = [];
    this.flyingSlashes = [];

    if (this.params.ghostGuide) {
      // 高DDA（心眼スラッシュ）：まずは 1.5s + 画数*0.25s で筆順を焼き付ける記憶フェーズ
      this.memoryPhaseMax = 1.5 + this.currentStrokes.length * 0.25;
      this.memoryPhaseTimer = this.memoryPhaseMax;
      this.showFingerDemo = false;
      this.fingerDemoTimer = 0;
    } else {
      this.memoryPhaseMax = 0;
      this.memoryPhaseTimer = 0;
      // 通常DDA：開始時に指デモを自然に表示（1文字目は長め、2文字目以降は初回1〜2サイクル）
      this.showFingerDemo = true;
      this.fingerDemoTimer = idx === 0 ? 7.5 : 3.2;
    }

    this._prepareStroke();
    this._emitProgress();
    this._speakGlyphIntro(this.currentGlyph);
  }

  _prepareStroke() {
    this.isDrawing = false;
    this.userPoints = [];
    this.trailLastScreen = null;
    this.trailLastTime = 0;
    this.trailSmoothedSpeed = 120;
    this.liveProgress = 0;
    this.denseCurrent = this.denseStrokes[this.strokeIndex] || [];
    this.resampledCurrent = this.resampledStrokes[this.strokeIndex] || [];
    this.currentEndType = getStrokeEndType(this.currentGlyph, this.strokeIndex);
    this.strokeStartTime = performance.now();
    this.drawStartTime = 0;
    this.guideAnimElapsed = 0;
    this.idleElapsed = 0;

    // 2画目以降に切り替わった直後も「つぎはここ！」の位相0デモ＆始点パルスを出す（記憶モード除く）
    if (this.strokeIndex > 0) {
      this.nextStrokePulseTimer = 0.55;
      if (!this.params.ghostGuide) {
        this.showFingerDemo = true;
        this.fingerDemoTimer = Math.max(this.fingerDemoTimer, 2.4);
      }
    }
  }

  _emitProgress() {
    if (this.onProgress) {
      this.onProgress({
        current: this.charIndex,
        total: TOTAL_CHARS,
        combo: this.combo,
        skill: this.storage.getActiveProfile().games[this.gameId].skill
      });
    }
  }

  _startDemoPlayback() {
    if (this.destroyed || this.done || this.enemyDefeated || this.charClearTimer > 0) return;
    if (!this.denseStrokes || this.denseStrokes.length === 0) return;

    const endTypes = this.denseStrokes.map((_, i) => getStrokeEndType(this.currentGlyph, i));
    const timeline = buildStrokeDemoTimeline(this.denseStrokes, endTypes);
    if (!timeline || timeline.totalDuration <= 0) return;

    this.isDrawing = false;
    this.waitForLift = false;
    this._releasePointer();
    this.userPoints = [];
    this.liveProgress = 0;
    this.missFeedback = null;
    this.reverseWarningTimer = 0;
    this.startBounceTimer = 0;
    this.wordListenPulseTimer = 0;
    this._wordListenMuted = false;

    this.fx.clearTrail("demoBrush");
    this.demoPlayback = {
      active: true,
      elapsed: 0,
      timeline,
      lastCueStrokeIndex: 0,
      lastPhase: "holdStart",
      sparkles: []
    };

    this.synth.playStepCue?.(0);
    const firstPt = this.denseStrokes[0]?.[0];
    if (firstPt) {
      const sp = this._padToScreen(firstPt);
      this.fx.ring(sp.x, sp.y, {
        color: "#fde047",
        startR: 10,
        endR: 38,
        lineWidth: 3,
        life: 0.28
      });
    }
  }

  _stopDemoPlayback({ silent = false } = {}) {
    if (!this.demoPlayback) return;
    const wasActive = this.demoPlayback.active;
    this.demoPlayback.active = false;
    this.demoPlayback.elapsed = 0;
    this.demoPlayback.timeline = null;
    this.demoPlayback.lastCueStrokeIndex = -1;
    this.demoPlayback.lastPhase = null;
    this.demoPlayback.sparkles = [];
    this.fx.clearTrail("demoBrush");

    if (wasActive) {
      // おてほん視聴時間が反応時間・DDA計測に混入しないよう基準時刻を必ずリセット
      this.strokeStartTime = performance.now();
      this.drawStartTime = 0;
      this.idleElapsed = 0;
      this.guideAnimElapsed = 0;
      if (!silent) {
        this.synth.playTap?.();
      }
    }
  }

  _toggleDemoPlayback() {
    if (this.destroyed || this.done || this.enemyDefeated || this.charClearTimer > 0) return;
    if (this.demoPlayback?.active) {
      this._stopDemoPlayback();
    } else {
      this._startDemoPlayback();
    }
  }

  _handlePointerDown(e) {
    if (this.destroyed || this.done || this.enemyDefeated || this.charClearTimer > 0) return;
    if (this.loop && (this.loop.width <= 0 || this.loop.height <= 0)) return;
    const p = this._screenToPad(e?.clientX, e?.clientY);
    if (!p) return;
    e.preventDefault();
    this.synth.unlock();
    if (this.activePointerId !== null || this.waitForLift) return;

    const pointerId = e.pointerId ?? 0;

    // パッド周辺ヒット判定（-0.15..1.15）および memoryPhaseTimer スキップより前段でボタンを最優先判定
    const btn = this.getDemoButtonRect();
    if (
      p.sx >= btn.hitX &&
      p.sx <= btn.hitX + btn.hitW &&
      p.sy >= btn.hitY &&
      p.sy <= btn.hitY + btn.hitH
    ) {
      this._toggleDemoPlayback();
      return;
    }

    // バナー内のことば再聴領域も独立判定（記憶フェーズのスキップや描画開始に誤反応させない）
    const wordRect = this.getWordListenRect();
    if (
      p.sx >= wordRect.hitX &&
      p.sx <= wordRect.hitX + wordRect.hitW &&
      p.sy >= wordRect.hitY &&
      p.sy <= wordRect.hitY + wordRect.hitH
    ) {
      this._handleWordListenTap();
      return;
    }

    const inPadZone = p.x >= -0.15 && p.x <= 1.15 && p.y >= -0.15 && p.y <= 1.15;

    // 再生中にパッド本体がタッチされた場合は「すぐ書きたい」意図を尊重し再生を終了して書字へ移行
    if (this.demoPlayback?.active && inPadZone) {
      this._stopDemoPlayback({ silent: true });
    }

    // 記憶フラッシュフェーズ中のタップは即座に想起（なぞり）フェーズへ移行可能
    if (this.memoryPhaseTimer > 0) {
      this.memoryPhaseTimer = 0;
      this.strokeStartTime = performance.now();
      this.guideAnimElapsed = 0;
      this.idleElapsed = 0;
      const startPt = this.resampledCurrent[0];
      const nearStart =
        startPt &&
        inPadZone &&
        dist(p, startPt) <= this.params.tolerance * 1.35;
      if (!nearStart) {
        this.waitForLift = true;
        this.activePointerId = pointerId;
        try {
          this.canvas.setPointerCapture?.(pointerId);
        } catch (_) {}
        this.synth.playTap();
        this.fx.ring(this.padX + this.padSize / 2, this.padY + this.padSize / 2, {
          color: "#a78bfa",
          startR: 18,
          endR: this.padSize * 0.42,
          lineWidth: 3.5,
          life: 0.28
        });
        return;
      }
    }

    // パッド付近でタッチされたら描画開始（少し余裕を持たせる）
    if (!inPadZone) return;

    this.activePointerId = pointerId;
    try {
      this.canvas.setPointerCapture?.(pointerId);
    } catch (_) {}

    // やり直し誘導中にすぐ描き始めた場合は残像・復習フラッシュを閉じて即リトライを受け付ける
    this.missFeedback = null;
    this.memoryReviewTimer = 0;
    this.isDrawing = true;
    const nowMs = performance.now();
    this.drawStartTime = nowMs;
    this.idleElapsed = 0;
    this.trailLastScreen = { x: p.sx, y: p.sy };
    this.trailLastTime = nowMs;
    this.trailSmoothedSpeed = 120;
    const baseWidth = Math.max(4, this.padSize * 0.064);
    const entryWidth = baseWidth * 1.28;
    this.userPoints = [{ x: p.x, y: p.y, t: nowMs, width: entryWidth }];
    this.fx.clearTrail("userTrace");
    this.fx.emitTrail("userTrace", p.sx, p.sy, {
      color: this._isMemoryConcealed() ? "#a78bfa" : "#38bdf8",
      width: Math.max(5, Math.min(18, entryWidth * 0.72)),
      life: 0.22,
      spark: true
    });
    this.liveProgress = advanceTraceProgress(
      this.resampledCurrent,
      { x: p.x, y: p.y },
      0,
      this.params.tolerance
    );

    if (this.liveProgress > 0) {
      this.synth.playTap();
      this.fingerDemoTimer = Math.min(this.fingerDemoTimer, 0.35);
    }
  }

  _handlePointerMove(e) {
    const pointerId = e?.pointerId ?? 0;
    if (this.destroyed || !this.isDrawing || this.done || this.enemyDefeated) return;
    if (this.activePointerId === null || pointerId !== this.activePointerId) return;
    const p = this._screenToPad(e?.clientX, e?.clientY);
    if (!p) return;
    e.preventDefault();

    const prev = this.userPoints[this.userPoints.length - 1];
    if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 0.012) return;

    const nowMs = performance.now();
    const lastScreen = this.trailLastScreen || { x: p.sx, y: p.sy };
    const distPx = Math.hypot(p.sx - lastScreen.x, p.sy - lastScreen.y);
    const dtSec = Math.max(0.008, (nowMs - (this.trailLastTime || nowMs)) / 1000);
    const rawSpeed = distPx / dtSec;
    const clampedSpeed = Math.max(0, Math.min(2200, rawSpeed));
    this.trailSmoothedSpeed = this.trailSmoothedSpeed * 0.62 + clampedSpeed * 0.38;

    const baseWidth = Math.max(4, this.padSize * 0.064);
    const elapsedFromDrawStart = nowMs - (this.drawStartTime || nowMs);
    let brushWidth = computeBrushWidthFromSpeed(this.trailSmoothedSpeed, baseWidth, elapsedFromDrawStart);
    if (prev && Number.isFinite(prev.width)) {
      // 隣接頂点間の急激な太さ段差を防ぎ、なめらかな毛筆の強弱を保つ
      const maxStepDelta = baseWidth * 0.36;
      brushWidth = Math.max(prev.width - maxStepDelta, Math.min(prev.width + maxStepDelta, brushWidth));
    }
    this.trailLastScreen = { x: p.sx, y: p.sy };
    this.trailLastTime = nowMs;

    this.userPoints.push({ x: p.x, y: p.y, t: nowMs, width: brushWidth });
    this.fx.emitTrail("userTrace", p.sx, p.sy, {
      color: this._isMemoryConcealed() ? "#a78bfa" : "#38bdf8",
      width: Math.max(5, Math.min(18, brushWidth * 0.72)),
      life: 0.22,
      spark: this.trailSmoothedSpeed > 280 || Math.random() < 0.5
    });

    // 描き始め初期段階の逆向き・始点外れをリアルタイム検知し優しく始点へ誘導
    const earlyMistake = detectEarlyTraceMistake(
      this.resampledCurrent,
      this.userPoints,
      this.params.tolerance
    );
    if (earlyMistake) {
      this.isDrawing = false;
      this.waitForLift = true;
      const trailSnapshot = this.userPoints.slice();
      const rawMs = performance.now() - (this.drawStartTime || this.strokeStartTime);
      this._applyStrokeMiss(
        { hit: false, grade: "miss", reason: earlyMistake.reason, harmless: false, progress: 0 },
        rawMs,
        trailSnapshot,
        this.liveProgress
      );
      return;
    }

    const nextProg = advanceTraceProgressAlongSegment(
      this.resampledCurrent,
      prev,
      { x: p.x, y: p.y },
      this.liveProgress,
      this.params.tolerance
    );

    if (nextProg > this.liveProgress) {
      this.liveProgress = nextProg;
      // 指先から小さな星屑パーティクルを散らす
      if (nextProg % 3 === 0) {
        this.fx.burst(p.sx, p.sy, {
          count: 3,
          colors: [this.currentGlyph.color, "#fde047", "#ffffff"],
          speed: 70,
          size: 3.5,
          gravity: 80
        });
      }
    }

    // 終点（92%以上）到達時の自動確定は、evaluateStrokeTraceと完全一致する条件でのみ発火
    const { canComplete, result } = canAutoCompleteTrace(
      this.resampledCurrent,
      this.userPoints,
      this.liveProgress,
      {
        tolerance: this.params.tolerance,
        beatPhase: this.beatClock % 1
      }
    );
    if (canComplete) {
      this.isDrawing = false;
      this.waitForLift = true;
      this._applyStrokeHit(result);
    }
  }

  _handlePointerUp(e) {
    const pointerId = e?.pointerId ?? 0;
    if (this.activePointerId === null || pointerId !== this.activePointerId) return;
    this._releasePointer(pointerId);
    if (this.waitForLift) {
      this.waitForLift = false;
      if (!this.missFeedback) this.guideAnimElapsed = 0;
      return;
    }
    if (!this.isDrawing) return;
    this.isDrawing = false;
    if (!this.destroyed) {
      this._resolveStroke();
    }
  }

  _resolveStroke() {
    if (this.done || this.enemyDefeated) return;
    const template = this.currentStrokes[this.strokeIndex];
    const beatPhase = this.beatClock % 1;
    const res = evaluateStrokeTrace(template, this.userPoints, {
      resampledTemplate: this.resampledCurrent,
      tolerance: this.params.tolerance,
      beatPhase
    });

    const rawMs = performance.now() - (this.drawStartTime || this.strokeStartTime);

    if (res.hit) {
      this._applyStrokeHit(res);
    } else if (res.harmless || res.reason === "too_short") {
      // うっかり触り・極端な短タップはミス扱いせず（コンボ維持・DDA低下なし・画面揺れなし）始点バウンス＆指デモ再点灯
      this.userPoints = [];
      this.liveProgress = 0;
      this.guideAnimElapsed = 0;
      this.startBounceTimer = 0.70;
      if (!this.params.ghostGuide) {
        this.showFingerDemo = true;
        this.fingerDemoTimer = Math.max(this.fingerDemoTimer, 2.8);
      }
      const startScreen = this._padToScreen(this.resampledCurrent[0]);
      this.fx.ring(startScreen.x, startScreen.y, {
        color: "#fde047",
        startR: 12,
        endR: 44,
        lineWidth: 3.5
      });
    } else {
      this._applyStrokeMiss(res, rawMs, this.userPoints.slice(), this.liveProgress);
    }
  }

  _applyStrokeHit(res) {
    this.sessionAttempts += 1;
    this.sessionHits += 1;
    this.combo += 1;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.fx.setCombo(this.combo);
    this.showFingerDemo = false;
    this.fingerDemoTimer = 0;
    this.reverseWarningTimer = 0;
    this.startBounceTimer = 0;
    this.wordListenPulseTimer = 0;
    this._wordListenMuted = false;
    this.missFeedback = null;
    this.memoryReviewTimer = 0;

    const isPerfect = res.grade === "perfect";
    const isBoss = this._isBossChar();
    const drawDurationMs = performance.now() - (this.drawStartTime || this.strokeStartTime);
    const effectiveReactionMs = computeEffectiveReactionMs({
      drawDurationMs,
      targetMs: this.params.targetReactionMs,
      accuracy: res.accuracy,
      isPerfect
    });

    this.storage.recordAttempt(this.gameId, {
      success: true,
      reactionMs: effectiveReactionMs,
      targetMs: this.params.targetReactionMs
    });

    const s0 = this.resampledCurrent[0] || this.userPoints[0] || { x: 0.2, y: 0.5 };
    const s1 =
      this.resampledCurrent[this.resampledCurrent.length - 1] ||
      this.userPoints[this.userPoints.length - 1] ||
      { x: 0.8, y: 0.5 };
    const startScreen = this._padToScreen(s0);
    const endScreen = this._padToScreen(s1);
    const spanPx = Math.hypot(endScreen.x - startScreen.x, endScreen.y - startScreen.y);
    const strokeAngle = spanPx > 1 ? Math.atan2(endScreen.y - startScreen.y, endScreen.x - startScreen.x) : 0;
    const slashColor = isPerfect ? "#fde047" : this.currentGlyph.color;

    // 終点確定フラッシュ＋パッド上の光剣スラッシュ軌跡＆火花
    if (this.resampledCurrent.length > 0) {
      this.endCompleteFlash = {
        x: endScreen.x,
        y: endScreen.y,
        color: isPerfect ? "#fde047" : "#34d399",
        timer: isPerfect ? 0.48 : 0.36,
        maxTimer: isPerfect ? 0.48 : 0.36
      };
      if (isPerfect) {
        // PERFECT: 二重衝撃波リング（ゴールド内輪＋ホワイト外輪）＋手元王冠バッジ
        this.fx.ring(endScreen.x, endScreen.y, {
          color: "#fde047",
          startR: 10,
          endR: 56,
          lineWidth: 5,
          life: 0.38
        });
        this.fx.ring(endScreen.x, endScreen.y, {
          color: "#ffffff",
          startR: 16,
          endR: 74,
          lineWidth: 3,
          life: 0.48
        });
        this.fx.burst(endScreen.x, endScreen.y, {
          count: 18,
          colors: ["#fde047", "#ffffff", "#38bdf8", "#f472b6"],
          speed: 165,
          size: 4.8,
          gravity: 60
        });
        const handBadge = this.combo >= 2 ? `👑★×${this.combo}` : "👑★";
        const handBadgeY = Math.max(this.padY + 24, endScreen.y - 26);
        this.fx.floatSymbol(endScreen.x, handBadgeY, handBadge, "#fde047", 1.15);
      } else {
        // GOOD: エメラルド単発リング＋控えめ手元バッジ
        this.fx.ring(endScreen.x, endScreen.y, {
          color: "#34d399",
          startR: 10,
          endR: 42,
          lineWidth: 3.5,
          life: 0.32
        });
        this.fx.burst(endScreen.x, endScreen.y, {
          count: 8,
          colors: ["#34d399", "#7dd3fc"],
          speed: 115,
          size: 3.8,
          gravity: 60
        });
        const handBadgeY = Math.max(this.padY + 24, endScreen.y - 22);
        this.fx.floatSymbol(endScreen.x, handBadgeY, "✦ いいね", "#6ee7b7", 0.82);
      }

      const midPt = interpolatePolylineAt(this.denseCurrent, 0.5);
      const midScreen = this._padToScreen(midPt);
      this.fx.burst(midScreen.x, midScreen.y, {
        count: isPerfect ? 8 : 5,
        colors: [slashColor, "#ffffff"],
        speed: isPerfect ? 115 : 85,
        size: 3.2,
        gravity: 40
      });

      this.padSlashes.push({
        points: this.denseCurrent.slice(),
        startScreen,
        endScreen,
        angle: strokeAngle,
        color: isPerfect ? "#fde047" : (this.mode === "kanji" ? "#38bdf8" : "#f472b6"),
        isPerfect,
        life: 0.36,
        maxLife: 0.36
      });
    }

    // アクション発動：味方ダッシュ＋パッドから敵へ向かう飛翔斬撃トレイル＋角度連動斬撃！
    const w = this.loop.width;
    const enemyPos = this._getArenaEnemyPos(w);
    const enemyX = enemyPos.x;
    const enemyY = enemyPos.y;
    this.heroLunge = 1;
    this.enemyShake = isBoss ? 1.25 : 1;
    this.slashEffect = {
      life: isBoss ? 0.42 : 0.34,
      maxLife: isBoss ? 0.42 : 0.34,
      color: slashColor,
      isPerfect,
      angle: strokeAngle,
      isBoss
    };
    this.flyingSlashes.push({
      fromX: endScreen.x,
      fromY: endScreen.y,
      toX: enemyX,
      toY: enemyY,
      angle: strokeAngle,
      color: slashColor,
      isPerfect,
      life: 0.26,
      maxLife: 0.26
    });

    this.loop.triggerHitStop(isPerfect ? 0.048 : 0.020);
    if (isPerfect) {
      this.fx.pulseVignette("#fde047", 0.28);
      if (this.combo >= 3 && this.strokeIndex + 1 < this.currentStrokes.length) {
        this.fx.confetti(endScreen.x, endScreen.y, {
          count: 9,
          spreadX: 130,
          vyMin: -180,
          vyMax: -80,
          life: 0.8
        });
      }
      this.fx.burst(enemyX, enemyY, {
        count: 24 + (isBoss ? 8 : 0),
        colors: ["#fde047", "#ffffff", "#38bdf8", "#f472b6"],
        speed: 270
      });
      this.fx.ring(enemyX, enemyY, {
        color: "#fde047",
        startR: isBoss ? 22 : 16,
        endR: 98 + (isBoss ? 18 : 0),
        lineWidth: isBoss ? 6 : 5
      });
      this.fx.ring(enemyX, enemyY, {
        color: "#ffffff",
        startR: isBoss ? 28 : 22,
        endR: 122 + (isBoss ? 20 : 0),
        lineWidth: 3.2,
        life: 0.5
      });
      this.fx.floatSymbol(
        enemyX,
        enemyY - (isBoss ? 34 : 26),
        this.combo >= 2 ? `👑★×${this.combo}` : "👑★",
        "#fde047",
        1.28
      );
    } else {
      this.fx.burst(enemyX, enemyY, {
        count: 11 + (isBoss ? 5 : 0),
        colors: ["#34d399", this.currentGlyph.color],
        speed: 175
      });
      this.fx.ring(enemyX, enemyY, {
        color: "#34d399",
        startR: isBoss ? 20 : 14,
        endR: 68 + (isBoss ? 14 : 0),
        lineWidth: isBoss ? 4.5 : 3.5
      });
      this.fx.floatSymbol(
        enemyX,
        enemyY - (isBoss ? 34 : 26),
        this.combo >= 2 ? `✦×${this.combo}` : "✦",
        "#34d399",
        0.95
      );
    }
    this.synth.playSlash(this.combo, isPerfect);

    this.strokeIndex += 1;

    if (this.strokeIndex >= this.currentStrokes.length) {
      // 文字コンプリート！敵（4文字目はボス）を浄化！
      this.enemyDefeated = true;
      this.waitForLift = false;
      this._releasePointer();
      this.starsEarned += 1;

      if (isBoss) {
        this.charClearMaxTimer = 1.45;
        this.charClearTimer = 1.45;
        this.fx.shake(7, 0.28);
        this.fx.flash("#fde047", 0.28);
        this.fx.burst(enemyX, enemyY, {
          count: 38,
          colors: ["#fde047", "#ffffff", "#38bdf8", "#f472b6", "#34d399"],
          speed: 310,
          size: 6.5
        });
        this.fx.confetti(enemyX, enemyY, {
          count: 34,
          spreadX: 240
        });
        this.fx.pulseVignette("#fde047", 0.34);
        this.fx.ring(enemyX, enemyY, {
          color: "#fde047",
          startR: 20,
          endR: 130,
          lineWidth: 6,
          life: 0.55
        });
        this.fx.burst(this.padX + this.padSize / 2, this.padY + this.padSize / 2, {
          count: 34,
          colors: ["#fde047", "#38bdf8", "#f472b6", "#34d399"],
          speed: 270,
          size: 6
        });
        this._schedule(() => {
          const pos = this._getArenaEnemyPos(this.loop.width);
          this.fx.burst(pos.x, pos.y, {
            count: 24,
            colors: ["#fde047", "#34d399", "#ffffff"],
            speed: 240,
            size: 5.5
          });
          this.fx.ring(this.padX + this.padSize / 2, this.padY + this.padSize / 2, {
            color: "#34d399",
            startR: 24,
            endR: this.padSize * 0.48,
            lineWidth: 5,
            life: 0.48
          });
        }, 180);
      } else {
        this.charClearMaxTimer = 1.18;
        this.charClearTimer = 1.18;
        this.fx.flash(this.currentGlyph.color, 0.16);
        this.fx.burst(this.padX + this.padSize / 2, this.padY + this.padSize / 2, {
          count: 26,
          colors: ["#fde047", "#38bdf8", "#f472b6", "#34d399"],
          speed: 240
        });
        this.fx.confetti(this.padX + this.padSize / 2, this.padY + this.padSize / 2, {
          count: 22,
          spreadX: 200
        });
      }
      this.synth.playCharClear();
      this._speakGlyphClear(this.currentGlyph);
      this._emitProgress();
    } else {
      this._prepareStroke();
      this._emitProgress();
    }
  }

  _applyStrokeMiss(res, rawReactionMs, trailSnapshot, progressSnapshot) {
    this.sessionAttempts += 1;
    this.combo = 0;
    this.fx.setCombo(0);
    const wasGhostGuide = Boolean(this.params.ghostGuide);
    const ddaRes = this.storage.recordAttempt(this.gameId, {
      success: false,
      reactionMs: rawReactionMs,
      targetMs: this.params.targetReactionMs
    });
    if (ddaRes) {
      this.params = getTraceRhythmParams(ddaRes.skill);
    }

    this.userPoints = [];
    this.liveProgress = 0;
    this.guideAnimElapsed = 0;
    this.idleElapsed = 0;
    this.startBounceTimer = 0.85;
    this.fx.shake(3.5, 0.12);
    this.synth.playGentleMiss();

    // 原因別の視覚フィードバックを0.72〜0.75秒残す（0ms即消ししない）
    const duration = res.reason === "incomplete" ? 0.72 : 0.75;
    this.missFeedback = {
      reason: res.reason,
      tpl: this.resampledCurrent,
      denseTpl: this.denseCurrent,
      endType: this.currentEndType,
      userPoints: trailSnapshot || [],
      liveProgress: progressSnapshot || 0,
      timer: duration,
      maxTimer: duration
    };

    const safety = Boolean(ddaRes && ddaRes.safetyTriggered);
    if (this.params.ghostGuide) {
      // 高DDA記憶モード：通常ミスは0.85秒、3連続ミス救済時は2.2秒延長＋一時指ガイド再点灯
      const reviewDur = safety ? 2.2 : 0.85;
      this.memoryReviewDuration = reviewDur;
      this.memoryReviewTimer = Math.max(this.memoryReviewTimer, reviewDur);
      if (safety) {
        this.reverseWarningTimer = 1.6;
        this.showFingerDemo = true;
        this.fingerDemoTimer = Math.max(this.fingerDemoTimer, 3.2);
      } else {
        this.reverseWarningTimer = 0;
        this.showFingerDemo = false;
        this.fingerDemoTimer = 0;
      }
    } else {
      if (wasGhostGuide) {
        // セーフティ発動で記憶モードから通常モードへ緩和された場合は隠蔽を即解除
        this.memoryPhaseTimer = 0;
        this.memoryReviewTimer = 0;
      }
      if (res.reason === "reverse" || res.reason === "wrong_start" || safety) {
        this.reverseWarningTimer = 1.6;
        this.showFingerDemo = true;
        this.fingerDemoTimer = Math.max(this.fingerDemoTimer, 3.2);
      }
    }

    const startScreen = this._padToScreen(this.resampledCurrent[0]);
    this.fx.ring(startScreen.x, startScreen.y, {
      color: "#fde047",
      startR: 12,
      endR: 50,
      lineWidth: 4
    });
    this._emitProgress();
  }

  _update(dt) {
    if (this.destroyed) return;
    this.fx.update(dt);

    // リズムビート更新
    const beatSec = this.params.beatIntervalMs / 1000;
    this.beatClock += dt / beatSec;
    const beatNum = Math.floor(this.beatClock);
    if (beatNum !== this.lastBeatNum) {
      this.lastBeatNum = beatNum;
      if (!this.done && !this.enemyDefeated && !this.demoPlayback?.active) {
        this.synth.playBeatTick(beatNum % 2 === 0);
      }
    }
    const beatFrac = ((this.beatClock % 1) + 1) % 1;
    const distToBeat = Math.min(beatFrac, 1 - beatFrac);
    const beatActive = !this.done && !this.enemyDefeated && !this.demoPlayback?.active;
    this.fx.setBeatSync(beatFrac, {
      active: beatActive,
      inWindow: beatActive && distToBeat <= 0.28
    });

    if (this.enemyShake > 0) this.enemyShake = Math.max(0, this.enemyShake - dt * 3.8);
    if (this.heroLunge > 0) this.heroLunge = Math.max(0, this.heroLunge - dt * 4.5);
    if (this.reverseWarningTimer > 0) this.reverseWarningTimer = Math.max(0, this.reverseWarningTimer - dt);
    if (this.startBounceTimer > 0) this.startBounceTimer = Math.max(0, this.startBounceTimer - dt);
    if (this.nextStrokePulseTimer > 0) this.nextStrokePulseTimer = Math.max(0, this.nextStrokePulseTimer - dt);
    if (this.wordListenPulseTimer > 0) this.wordListenPulseTimer = Math.max(0, this.wordListenPulseTimer - dt);

    // 光の筆フルおてほん再生のタイムライン進行（トレイル＆微細スパークをJuiceFXへ統合）
    if (this.demoPlayback?.active && this.demoPlayback.timeline) {
      this.demoPlayback.elapsed += dt;
      const sample = sampleStrokeDemoTimeline(this.demoPlayback.timeline, this.demoPlayback.elapsed);
      if (sample.done) {
        this._stopDemoPlayback({ silent: true });
      } else {
        if (sample.strokeIndex !== this.demoPlayback.lastCueStrokeIndex) {
          this.demoPlayback.lastCueStrokeIndex = sample.strokeIndex;
          this.synth.playStepCue?.(sample.strokeIndex);
          this.fx.clearTrail("demoBrush");
        }
        if (sample.phase === "glide") {
          const dense = this.denseStrokes[sample.strokeIndex];
          if (dense && dense.length >= 2) {
            const pt = this._padToScreen(interpolatePolylineAt(dense, sample.u));
            this.fx.emitTrail("demoBrush", pt.x, pt.y, {
              color: "#fde047",
              width: 11,
              life: 0.28,
              spark: true
            });
          }
        } else if (sample.phase === "gap") {
          this.fx.clearTrail("demoBrush");
        }
        this.demoPlayback.lastPhase = sample.phase;
      }
    }

    if (this.memoryPhaseTimer > 0 && !this.demoPlayback?.active) {
      this.memoryPhaseTimer = Math.max(0, this.memoryPhaseTimer - dt);
      if (this.memoryPhaseTimer === 0) {
        this.strokeStartTime = performance.now();
        this.guideAnimElapsed = 0;
        this.idleElapsed = 0;
      }
    }
    if (this.memoryReviewTimer > 0 && !this.demoPlayback?.active) {
      this.memoryReviewTimer = Math.max(0, this.memoryReviewTimer - dt);
    }

    for (let i = this.padSlashes.length - 1; i >= 0; i--) {
      this.padSlashes[i].life -= dt;
      if (this.padSlashes[i].life <= 0) this.padSlashes.splice(i, 1);
    }
    for (let i = this.flyingSlashes.length - 1; i >= 0; i--) {
      this.flyingSlashes[i].life -= dt;
      if (this.flyingSlashes[i].life <= 0) this.flyingSlashes.splice(i, 1);
    }

    if (this.missFeedback) {
      this.missFeedback.timer -= dt;
      if (this.missFeedback.timer <= 0) this.missFeedback = null;
    }

    if (this.endCompleteFlash) {
      this.endCompleteFlash.timer -= dt;
      if (this.endCompleteFlash.timer <= 0) this.endCompleteFlash = null;
    }

    if (
      !this.isDrawing &&
      !this.done &&
      !this.enemyDefeated &&
      !this.demoPlayback?.active &&
      this.charClearTimer <= 0 &&
      this.memoryPhaseTimer <= 0
    ) {
      this.guideAnimElapsed += dt;
      this.idleElapsed += dt;
      if (this.fingerDemoTimer > 0) {
        this.fingerDemoTimer = Math.max(0, this.fingerDemoTimer - dt);
        if (this.fingerDemoTimer === 0 && this.reverseWarningTimer <= 0) {
          this.showFingerDemo = false;
        }
      } else if (!this.params.ghostGuide && this.idleElapsed > 4.0) {
        // 迷って手が止まっている時は自然に指デモを再表示（記憶モードでは出さない）
        this.showFingerDemo = true;
        this.fingerDemoTimer = 2.6;
        this.guideAnimElapsed = 0;
        this.idleElapsed = 0;
      }
    }

    if (this.slashEffect) {
      this.slashEffect.life -= dt;
      if (this.slashEffect.life <= 0) this.slashEffect = null;
    }

    if (this.charClearTimer > 0) {
      this.charClearTimer -= dt;
      if (this.charClearTimer <= 0) {
        if (this.charIndex + 1 >= TOTAL_CHARS) {
          this.done = true;
          this._finishSession();
        } else {
          this._loadChar(this.charIndex + 1);
        }
      }
    }
  }

  _finishSession() {
    this._stopDemoPlayback({ silent: true });
    this.loop.stop();
    this.waitForLift = false;
    this._releasePointer();
    this.synth.stopSpeech?.();
    this.synth.playFanfare();
    const accuracyPct = this.sessionAttempts > 0
      ? Math.round((this.sessionHits / this.sessionAttempts) * 100)
      : 100;
    if (this.onComplete) {
      this.onComplete({
        starsEarned: Math.max(1, Math.min(3, Math.ceil(this.starsEarned / 1.5))),
        accuracyPct,
        bestCombo: this.bestCombo,
        skill: this.storage.getActiveProfile().games[this.gameId].skill
      });
    }
  }

  _renderBackground(ctx, w, h) {
    const dpr = this.loop?.dpr || 1;
    const key = `${w}:${h}:${this.mode}:${dpr}`;
    if (this._bgCacheKey !== key || !this._bgCanvas) {
      const off = this._createOffscreenCanvas(w, h, dpr);
      if (off) {
        const g = off.ctx.createLinearGradient(0, 0, 0, h);
        if (this.mode === "kanji") {
          g.addColorStop(0, "#120c2e");
          g.addColorStop(1, "#1e164a");
        } else {
          g.addColorStop(0, "#0c1736");
          g.addColorStop(1, "#1a2554");
        }
        off.ctx.fillStyle = g;
        off.ctx.fillRect(0, 0, w, h);
        this._bgCanvas = off.canvas;
        this._bgCtx = off.ctx;
        this._bgCacheKey = key;
      } else {
        this._bgCanvas = null;
      }
    }
    if (this._bgCanvas) {
      ctx.drawImage(this._bgCanvas, 0, 0, w, h);
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      if (this.mode === "kanji") {
        grad.addColorStop(0, "#120c2e");
        grad.addColorStop(1, "#1e164a");
      } else {
        grad.addColorStop(0, "#0c1736");
        grad.addColorStop(1, "#1a2554");
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  _render(ctx, w, h, now) {
    const tSec = now / 1000;
    const beatFrac = this.beatClock % 1;
    const pulse = Math.pow(1 - beatFrac, 2);

    // 背景グラデーション（オフスクリーンキャッシュ）
    this._renderBackground(ctx, w, h);

    ctx.save();
    this.fx.applyShake(ctx);

    // 背景の星（固定アルファパレットで毎フレーム文字列生成を回避）
    for (let i = 0; i < this.bgStars.length; i++) {
      const s = this.bgStars[i];
      const norm = 0.5 + 0.5 * Math.sin(tSec * 2.2 + s.phase);
      const palIdx = Math.min(9, Math.max(0, Math.round(norm * 9)));
      ctx.fillStyle = STAR_ALPHA_PALETTE[palIdx];
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 1. 上部アクションアリーナ（味方 vs 敵モンスター ＋ ビジュアルビートバー）
    this._renderBattleArena(ctx, w, beatFrac, pulse, tSec);

    // 2. いま書く文字のお手本バナー（完成形プレビュー＋文字＋よみ＋絵文字＋筆遣いバッジ）
    this._renderModelBanner(ctx);

    // 2.5. パッド上部ワンタップ『👀 おてほん再生』ボタン
    this._renderDemoButton(ctx, tSec);

    // 3. 書字パッド（なぞり書きフィールド）
    this._renderTracePad(ctx, beatFrac, pulse, tSec);

    // 4. パッドから上部アリーナへ向かう飛翔斬撃トレイル
    this._renderFlyingSlashes(ctx);

    // 5. 文字完成時の画面中央祝福オーバーレイ（完成文字＋意味絵文字＋ことば＋ボス浄化バッジ）
    if (this.charClearTimer > 0 && this.currentGlyph) {
      this._renderCharClearOverlay(ctx, w, h, tSec);
    }

    this.fx.render(ctx, w, h);
    ctx.restore();
  }

  _renderBattleArena(ctx, w, beatFrac, pulse, tSec) {
    const isBoss = this._isBossChar();
    const enemyPos = this._getArenaEnemyPos(w);
    const cy = enemyPos.y;
    const heroX = w * 0.22 + this.heroLunge * 26;
    const enemyBaseX = enemyPos.x;
    const enemyWobble = this.enemyShake > 0 ? Math.sin(this.enemyShake * Math.PI * 7) * (isBoss ? 13 : 10) : 0;
    const enemyX = enemyBaseX + enemyWobble;
    const bob = Math.sin(tSec * (isBoss ? 5.2 : 4.5)) * 4;

    // アリーナパネル背景
    ctx.save();
    ctx.fillStyle = isBoss ? "rgba(30, 14, 48, 0.64)" : "rgba(15, 23, 42, 0.52)";
    ctx.beginPath();
    ctx.roundRect(14, 8, w - 28, this.arenaH - 10, 20);
    ctx.fill();
    ctx.strokeStyle = this.enemyDefeated && isBoss
      ? "rgba(253, 224, 71, 0.9)"
      : isBoss
        ? `rgba(251, 113, 133, ${(0.42 + pulse * 0.38).toFixed(2)})`
        : `rgba(125, 211, 252, ${(0.22 + pulse * 0.3).toFixed(2)})`;
    ctx.lineWidth = isBoss ? 2.5 : 2;
    ctx.stroke();

    if (isBoss && !this.enemyDefeated) {
      ctx.fillStyle = "rgba(251, 113, 133, 0.92)";
      ctx.font = "900 11px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(this.mode === "hiragana" ? "👑 ぼす" : "👑 ボス", 24, 15);
    }

    // 味方マスコット（統一ルミ表情レンダラ＋筆/剣）
    const isMiss = Boolean(this.missFeedback && this.missFeedback.timer > 0);
    const lumiScale = this.arenaH < 92 ? 0.86 : 1.0;
    renderLumiCharacter(ctx, {
      x: heroX,
      y: cy + bob,
      scale: lumiScale,
      combo: this.combo,
      isMiss,
      beatFrac,
      tSec,
      propEmoji: this.mode === "kanji" ? "⚔️" : "🖌️"
    });

    // 敵モンスター（4文字目は巨大オーラ＆段階シールド付きのボス！）
    const totalHP = this.currentStrokes.length;
    const remainHP = Math.max(0, totalHP - this.strokeIndex);
    const enemyR = isBoss ? 27 : 21;

    ctx.save();
    ctx.translate(enemyX, cy - bob);
    if (this.enemyDefeated) {
      if (isBoss) {
        ctx.save();
        ctx.rotate(tSec * 0.8);
        ctx.fillStyle = "rgba(253, 224, 71, 0.22)";
        drawMiniStar(ctx, 0, 0, 8, 42, 22);
        ctx.restore();
      }
      ctx.font = `${isBoss ? 44 : 40}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(this.currentGlyph.emoji, 0, -2);
    } else {
      if (isBoss) {
        // ボス回転オーラシルエット
        ctx.save();
        ctx.rotate(tSec * 1.35);
        ctx.fillStyle = this.enemyShake > 0.3 ? "rgba(255,255,255,0.45)" : "rgba(244, 63, 94, 0.32)";
        drawMiniStar(ctx, 0, 0, 8, 37 + pulse * 4, 25);
        ctx.restore();
      }

      ctx.fillStyle = this.enemyShake > 0.3 ? "#ffffff" : (isBoss ? "#fb7185" : this.currentGlyph.color);
      ctx.globalAlpha = isBoss ? 0.32 : 0.25;
      ctx.beginPath();
      ctx.arc(0, 0, enemyR + 8 + pulse * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.fillStyle = this.enemyShake > 0.3 ? "#fca5a5" : (isBoss ? "#4c1d95" : "#334155");
      ctx.strokeStyle = isBoss ? "#fb7185" : this.currentGlyph.color;
      ctx.lineWidth = isBoss ? 3.5 : 3;
      ctx.beginPath();
      ctx.arc(0, 0, enemyR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = `${isBoss ? 29 : 24}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(this.currentGlyph.emoji, 0, 1);

      if (isBoss) {
        ctx.font = "16px system-ui, sans-serif";
        ctx.fillText("👑", 0, -enemyR - 4);
      }
    }

    if (isBoss) {
      // ボス専用：段数シールドバー
      const barW = Math.min(112, Math.max(76, totalHP * 20));
      const segGap = 3;
      const segW = (barW - segGap * Math.max(0, totalHP - 1)) / Math.max(1, totalHP);
      const startX = -barW / 2;
      const sy = enemyR + 7;

      ctx.font = "11px system-ui, sans-serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText("🛡️", startX - 3, sy + 4);

      for (let i = 0; i < totalHP; i++) {
        const sx = startX + i * (segW + segGap);
        const active = i < remainHP;
        ctx.fillStyle = active ? "#38bdf8" : "rgba(51, 65, 85, 0.55)";
        ctx.strokeStyle = active ? "#fde047" : "rgba(148, 163, 184, 0.3)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(sx, sy, segW, 7.5, 3);
        ctx.fill();
        ctx.stroke();
      }
    } else {
      // 通常敵HPドット（残りの画数を直感表示）
      const hpGap = 13;
      const hpStartX = -((totalHP - 1) * hpGap) / 2;
      for (let i = 0; i < totalHP; i++) {
        ctx.fillStyle = i < remainHP ? "#fb7185" : "rgba(148, 163, 184, 0.28)";
        ctx.beginPath();
        ctx.arc(hpStartX + i * hpGap, 31, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 筆画ベクトル連動の斬撃／魔法エフェクト（横斬り・縦斬り・袈裟斬りを角度で描き分け）
    if (this.slashEffect) {
      const se = this.slashEffect;
      const t = 1 - se.life / se.maxLife;
      const easeOut = 1 - (1 - t) * (1 - t);
      const alpha = Math.max(0, 1 - t * t);
      const slashLen = (se.isBoss ? 54 : 40) * (0.75 + 0.45 * easeOut);
      const slashY = cy - bob;

      ctx.save();
      ctx.lineCap = "round";

      if (this.mode !== "kanji") {
        // ひらがなモード：味方からの魔法筆ビームも併せて飛ばす（2パス発光）
        ctx.strokeStyle = se.color;
        ctx.globalAlpha = alpha * 0.28;
        ctx.lineWidth = (se.isPerfect ? 7 : 5) * 1.9;
        ctx.beginPath();
        ctx.moveTo(heroX + 20, cy);
        ctx.lineTo(enemyX - 18, slashY);
        ctx.stroke();

        ctx.globalAlpha = alpha;
        ctx.lineWidth = se.isPerfect ? 7 : 5;
        ctx.beginPath();
        ctx.moveTo(heroX + 20, cy);
        ctx.lineTo(enemyX - 18, slashY);
        ctx.stroke();
      }

      ctx.translate(enemyX, slashY);
      ctx.rotate(se.angle || 0);

      // 外側光刃クレセント（2パス発光）
      const mainW = (se.isPerfect ? 11 : 7.5) * (1 - t * 0.45);
      ctx.strokeStyle = se.color;
      ctx.globalAlpha = alpha * 0.28;
      ctx.lineWidth = mainW * (se.isBoss ? 2.0 : 1.75);
      ctx.beginPath();
      ctx.moveTo(-slashLen, 4 * (1 - t));
      ctx.quadraticCurveTo(0, -8 * (1 - t), slashLen, 0);
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.lineWidth = mainW;
      ctx.beginPath();
      ctx.moveTo(-slashLen, 4 * (1 - t));
      ctx.quadraticCurveTo(0, -8 * (1 - t), slashLen, 0);
      ctx.stroke();

      // 白熱コア閃光
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = (se.isPerfect ? 4.2 : 2.8) * (1 - t * 0.4);
      ctx.beginPath();
      ctx.moveTo(-slashLen * 0.88, 2 * (1 - t));
      ctx.quadraticCurveTo(0, -4 * (1 - t), slashLen * 0.92, 0);
      ctx.stroke();

      // パーフェクト／ボス戦時の十字衝撃フラッシュ
      if (se.isPerfect || se.isBoss) {
        const crossR = (se.isBoss ? 20 : 14) * (1 - t * 0.5);
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(0, -crossR);
        ctx.lineTo(0, crossR);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 下段：ビジュアル・リズムビートバー（無音でも拍が見える！）
    const barY = this.arenaH - 15;
    const barMid = w / 2;
    const barHalfW = Math.min(125, w * 0.33);

    ctx.strokeStyle = "rgba(148, 163, 184, 0.3)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(barMid - barHalfW, barY);
    ctx.lineTo(barMid + barHalfW, barY);
    ctx.stroke();

    ctx.strokeStyle = pulse > 0.45 ? "#fde047" : "#38bdf8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(barMid, barY, 8.5 + pulse * 4.5, 0, Math.PI * 2);
    ctx.stroke();

    const offset = (1 - beatFrac) * barHalfW;
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(barMid - offset, barY, 5, 0, Math.PI * 2);
    ctx.arc(barMid + offset, barY, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _renderFlyingSlashes(ctx) {
    if (this.flyingSlashes.length === 0) return;
    for (const fs of this.flyingSlashes) {
      const t = 1 - fs.life / fs.maxLife;
      const ease = 1 - Math.pow(1 - t, 2);
      const tTail = Math.max(0, ease - 0.36);
      const ctrlX = (fs.fromX + fs.toX) / 2 + Math.cos(fs.angle + Math.PI / 2) * 28;
      const ctrlY = (fs.fromY + fs.toY) / 2 + Math.sin(fs.angle + Math.PI / 2) * 14;

      const evalArc = (u) => {
        const inv = 1 - u;
        return {
          x: inv * inv * fs.fromX + 2 * inv * u * ctrlX + u * u * fs.toX,
          y: inv * inv * fs.fromY + 2 * inv * u * ctrlY + u * u * fs.toY
        };
      };

      const head = evalArc(ease);
      const mid = evalArc((ease + tTail) / 2);
      const tail = evalArc(tTail);
      const travelAng = Math.atan2(head.y - mid.y, head.x - mid.x);
      const alpha = Math.max(0, 1 - t * 0.85);

      ctx.save();
      ctx.lineCap = "round";

      const baseLineW = fs.isPerfect ? 7.5 : 5.5;
      ctx.strokeStyle = fs.color;
      ctx.globalAlpha = alpha * 0.28;
      ctx.lineWidth = baseLineW * 1.85;
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.quadraticCurveTo(mid.x, mid.y, head.x, head.y);
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.lineWidth = baseLineW;
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.quadraticCurveTo(mid.x, mid.y, head.x, head.y);
      ctx.stroke();

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(mid.x, mid.y);
      ctx.lineTo(head.x, head.y);
      ctx.stroke();

      ctx.translate(head.x, head.y);
      ctx.rotate(travelAng);
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-5, -5.5);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-5, 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  _renderModelBanner(ctx) {
    if (!this.currentGlyph) return;
    const bx = this.padX;
    const by = this.modelBarY;
    const bw = this.padSize;
    const bh = this.modelBarH;
    const concealed = this._isMemoryConcealed();
    const isDemoActive = Boolean(this.demoPlayback?.active && this.demoPlayback.timeline && !this.enemyDefeated);
    const demoSample = isDemoActive
      ? sampleStrokeDemoTimeline(this.demoPlayback.timeline, this.demoPlayback.elapsed)
      : null;
    const isFlashPhase = Boolean(!isDemoActive && this.params.ghostGuide && this.memoryPhaseTimer > 0);
    const isReviewPhase = Boolean(!isDemoActive && this.params.ghostGuide && this.memoryReviewTimer > 0);

    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
    ctx.strokeStyle = isDemoActive
      ? "rgba(253, 224, 71, 0.75)"
      : concealed
        ? "rgba(167, 139, 250, 0.55)"
        : "rgba(148, 163, 184, 0.35)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 16);
    ctx.fill();
    ctx.stroke();

    // 左：完成見本のミニ書字マス（記憶想起フェーズ中は「？」シルエットに伏せる）
    const boxSize = bh - 10;
    const boxX = bx + 6;
    const boxY = by + 5;
    ctx.fillStyle = concealed ? "rgba(49, 46, 129, 0.78)" : "rgba(30, 41, 59, 0.95)";
    ctx.strokeStyle = concealed ? "#a78bfa" : this.currentGlyph.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxSize, boxSize, 10);
    ctx.fill();
    ctx.stroke();

    if (concealed) {
      ctx.fillStyle = "#e9d5ff";
      ctx.font = `900 ${Math.round(boxSize * 0.58)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("？", boxX + boxSize / 2, boxY + boxSize / 2 + 1);
    } else {
      for (let i = 0; i < this.denseStrokes.length; i++) {
        const done = isDemoActive
          ? i < demoSample.completedCount
          : i < this.strokeIndex || this.enemyDefeated;
        const isActive = isDemoActive
          ? i === demoSample.strokeIndex && demoSample.phase !== "gap"
          : i === this.strokeIndex && !this.enemyDefeated;
        const modelPts = this.denseModelStrokes[i];
        this._drawBrushStroke(ctx, modelPts || this.denseStrokes[i], {
          color: done ? this.currentGlyph.color : isActive ? "#fde047" : "rgba(226, 232, 240, 0.45)",
          width: Math.max(2.4, boxSize * 0.095),
          endType: getStrokeEndType(this.currentGlyph, i),
          taper: true,
          isScreen: Boolean(modelPts),
          padX: boxX + 2,
          padY: boxY + 2,
          padSize: boxSize - 4
        });
      }
    }

    // 中央：文字（記憶想起中は伏せる）＋絵文字＋よみ（タップでことば再聴）
    const textX = boxX + boxSize + 8;
    const cy = by + bh / 2;
    const displayChar = concealed ? "？" : this.currentGlyph.char;
    const assocLabel = this.currentGlyph.word || this.currentGlyph.reading;
    const subText = `🔊 ${this.currentGlyph.emoji} ${assocLabel}`;

    const pillW = Math.min(116, Math.max(78, Math.round(bw * 0.36)));
    const pillH = bh - 14;
    const pillX = bx + bw - pillW - 6;
    const pillY = by + 7;

    // バナー内ことば再聴チップ背景（タップ可能であることを視覚明示＋再生/無音パルス）
    const wordChipX = textX - 4;
    const wordChipW = Math.max(28, pillX - wordChipX - 4);
    const wordPulse = this.wordListenPulseTimer > 0 ? Math.min(1, this.wordListenPulseTimer / 0.72) : 0;
    ctx.save();
    ctx.fillStyle = wordPulse > 0
      ? (this._wordListenMuted ? `rgba(245, 158, 11, ${(0.22 * wordPulse).toFixed(2)})` : `rgba(56, 189, 248, ${(0.24 * wordPulse).toFixed(2)})`)
      : "rgba(30, 41, 59, 0.48)";
    ctx.strokeStyle = wordPulse > 0
      ? (this._wordListenMuted ? "#f59e0b" : "#38bdf8")
      : "rgba(125, 211, 252, 0.28)";
    ctx.lineWidth = wordPulse > 0 ? 2 : 1.2;
    ctx.beginPath();
    ctx.roundRect(wordChipX, by + 5, wordChipW, bh - 10, 10);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = concealed ? "#c4b5fd" : "#ffffff";
    ctx.font = `900 ${Math.round(bh * 0.48)}px system-ui, sans-serif`;
    ctx.fillText(displayChar, textX, cy + 1);

    const charW = ctx.measureText(displayChar).width;

    // 右：画数＋筆遣い（とめ・はね・はらい）／おてほん再生／記憶フェーズピル
    const total = this.currentStrokes.length;
    const curNum = Math.min(this.strokeIndex + 1, total);
    const meta = END_TYPE_META[this.currentEndType] || END_TYPE_META.stop;

    const subX = textX + charW + 6;
    const maxSubW = Math.max(24, pillX - subX - 8);
    ctx.font = `800 ${Math.round(bh * 0.30)}px system-ui, sans-serif`;
    ctx.fillStyle = wordPulse > 0 ? (this._wordListenMuted ? "#fde047" : "#7dd3fc") : "#e2e8f0";
    ctx.fillText(subText, subX, cy + 1, maxSubW);

    let pillBorder = meta.color;
    let pillTextColor = meta.color;
    let pillLabel = `${curNum}/${total} ${meta.icon}${meta.label}`;
    if (this.enemyDefeated) {
      pillBorder = "#fde047";
      pillTextColor = "#fde047";
      pillLabel = this._isBossChar() ? "👑 じょうか！" : "✨ クリア！";
    } else if (isDemoActive && demoSample) {
      const demoMeta = END_TYPE_META[demoSample.endType] || END_TYPE_META.stop;
      pillBorder = "#fde047";
      pillTextColor = "#fde047";
      pillLabel = `👀 ${demoSample.strokeIndex + 1}/${total} ${demoMeta.icon}${demoMeta.label}`;
    } else if (isFlashPhase) {
      pillBorder = "#fde047";
      pillTextColor = "#fde047";
      pillLabel = `👁️ おぼえて ${Math.ceil(this.memoryPhaseTimer)}`;
    } else if (isReviewPhase) {
      pillBorder = "#38bdf8";
      pillTextColor = "#38bdf8";
      pillLabel = "💡 かくにん！";
    } else if (concealed) {
      pillBorder = "#a78bfa";
      pillTextColor = "#e9d5ff";
      pillLabel = `⚡ ${curNum}/${total} ${meta.icon}${meta.label}`;
    }

    ctx.fillStyle = "rgba(30, 41, 59, 0.9)";
    ctx.strokeStyle = pillBorder;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 12);
    ctx.fill();
    ctx.stroke();

    if (isFlashPhase && this.memoryPhaseMax > 0) {
      const ratio = Math.max(0, Math.min(1, this.memoryPhaseTimer / this.memoryPhaseMax));
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(pillX + 2, pillY + pillH - 5, (pillW - 4) * ratio, 3, 2);
      ctx.fillStyle = "#fde047";
      ctx.fill();
      ctx.restore();
    }

    ctx.textAlign = "center";
    ctx.fillStyle = pillTextColor;
    ctx.font = `900 ${Math.round(pillH * 0.36)}px system-ui, sans-serif`;
    ctx.fillText(pillLabel, pillX + pillW / 2, pillY + pillH / 2 + 1, pillW - 10);

    ctx.restore();
  }

  _renderDemoButton(ctx, tSec) {
    if (!this.currentGlyph) return;
    const rect = this.getDemoButtonRect();
    const isPlaying = Boolean(this.demoPlayback?.active && this.demoPlayback.timeline && !this.enemyDefeated);
    const disabled = Boolean(this.done || this.enemyDefeated || this.charClearTimer > 0);
    const sample = isPlaying
      ? sampleStrokeDemoTimeline(this.demoPlayback.timeline, this.demoPlayback.elapsed)
      : null;

    const radius = Math.min(16, Math.round(rect.h / 2));
    const pulse = isPlaying ? 0.5 + 0.5 * Math.sin(tSec * 8) : 0;

    ctx.save();
    if (disabled) {
      ctx.globalAlpha = 0.45;
    }

    ctx.fillStyle = isPlaying ? "rgba(69, 39, 12, 0.92)" : "rgba(23, 37, 74, 0.92)";
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, radius);
    ctx.fill();
    if (isPlaying) {
      ctx.strokeStyle = "rgba(253, 224, 71, 0.24)";
      ctx.lineWidth = 7;
      ctx.stroke();
    }
    ctx.strokeStyle = isPlaying
      ? `rgba(253, 224, 71, ${(0.78 + pulse * 0.22).toFixed(2)})`
      : "rgba(56, 189, 248, 0.85)";
    ctx.lineWidth = isPlaying ? 2.4 : 2;
    ctx.stroke();

    // 再生中はボタン下縁に細めの進捗バーを重ねて無音環境でも残り量を直感表示
    if (isPlaying && sample) {
      const barPad = Math.max(8, radius * 0.7);
      const barW = Math.max(12, rect.w - barPad * 2);
      ctx.fillStyle = "rgba(15, 23, 42, 0.7)";
      ctx.beginPath();
      ctx.roundRect(rect.x + barPad, rect.y + rect.h - 5.5, barW, 3, 1.5);
      ctx.fill();
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.roundRect(rect.x + barPad, rect.y + rect.h - 5.5, barW * sample.progressRatio, 3, 1.5);
      ctx.fill();
    }

    const fontPx = Math.max(12, Math.min(16, Math.round(rect.h * 0.43)));
    ctx.font = `900 ${fontPx}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = isPlaying ? "#fde047" : "#e0f2fe";
    const idleLabel = this.mode === "hiragana" ? "👀 おてほん" : "👀 おてほん再生";
    const label = isPlaying ? "⏹️ とめる" : idleLabel;
    ctx.fillText(label, rect.x + rect.w / 2, rect.y + rect.h / 2 + (isPlaying ? -1 : 0.5), rect.w - 18);

    ctx.restore();
  }

  _renderTracePad(ctx, beatFrac, pulse, tSec) {
    const x = this.padX;
    const y = this.padY;
    const size = this.padSize;
    const isDemoActive = Boolean(this.demoPlayback?.active && this.demoPlayback.timeline && !this.enemyDefeated);
    const isFlashPhase = Boolean(!isDemoActive && this.params.ghostGuide && this.memoryPhaseTimer > 0 && !this.enemyDefeated);
    const isReviewFlash = Boolean(!isDemoActive && this.params.ghostGuide && this.memoryReviewTimer > 0 && !this.enemyDefeated);
    const concealed = this._isMemoryConcealed();

    const distToBeat = Math.min(beatFrac, 1 - beatFrac);
    const inBeatWindow = !this.enemyDefeated && !isDemoActive && !isFlashPhase && distToBeat <= 0.28;
    const winGlow = inBeatWindow ? Math.max(0, 1 - distToBeat / 0.28) : 0;

    ctx.save();
    // パッド本体（視認性の高い深宇宙ガラスボード＋2パスビート同期外枠発光）
    ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, 28);
    ctx.fill();
    if (this.enemyDefeated) {
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 5;
      ctx.stroke();
    } else if (isDemoActive) {
      ctx.strokeStyle = `rgba(253, 224, 71, ${(0.55 + pulse * 0.35).toFixed(2)})`;
      ctx.lineWidth = 3.5;
      ctx.stroke();
    } else if (inBeatWindow) {
      ctx.strokeStyle = `rgba(253, 224, 71, ${(0.18 + winGlow * 0.16).toFixed(2)})`;
      ctx.lineWidth = 11 + winGlow * 4;
      ctx.stroke();
      ctx.strokeStyle = `rgba(253, 224, 71, ${(0.72 + winGlow * 0.28).toFixed(2)})`;
      ctx.lineWidth = 4.5 + winGlow * 2;
      ctx.stroke();
    } else if (concealed) {
      ctx.strokeStyle = `rgba(167, 139, 250, ${(0.40 + pulse * 0.38).toFixed(2)})`;
      ctx.lineWidth = 3.2 + pulse * 1.6;
      ctx.stroke();
    } else {
      ctx.strokeStyle = `rgba(125, 211, 252, ${(0.38 + pulse * 0.42).toFixed(2)})`;
      ctx.lineWidth = 3.2 + pulse * 1.6;
      ctx.stroke();
    }

    // 学校ノートの十字ガイド線（空間バランスの基準）
    ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(x + size / 2, y + 16);
    ctx.lineTo(x + size / 2, y + size - 16);
    ctx.moveTo(x + 16, y + size / 2);
    ctx.lineTo(x + size - 16, y + size / 2);
    ctx.stroke();
    ctx.setLineDash([]);

    if (isDemoActive) {
      this._renderDemoPlaybackPad(ctx, size, beatFrac, tSec);
      ctx.restore();
      return;
    }

    if (isFlashPhase) {
      this._renderMemoryFlashPad(ctx, size, beatFrac, tSec);
      ctx.restore();
      return;
    }

    // 0. 完成文字全体の薄透かしシルエット（記憶モードの想起中・復習時は隠す）
    if (!concealed && !isReviewFlash) {
      for (let i = 0; i < this.denseStrokes.length; i++) {
        const sPts = this.denseScreenStrokes[i];
        this._drawBrushStroke(ctx, sPts || this.denseStrokes[i], {
          color: "rgba(226, 232, 240, 0.085)",
          width: size * 0.08,
          endType: getStrokeEndType(this.currentGlyph, i),
          taper: true,
          isScreen: Boolean(sPts)
        });
      }
    }

    // 1. まだ書いていない未来の画（番号バッジは「次の1画」のみ表示。始点共有時は中腹へ退避）
    if (!concealed && !isReviewFlash) {
      const activeStart = this.resampledCurrent[0] || this.denseCurrent[0] || null;
      const futureColor = `rgba(148, 163, 184, ${(this.params.guideOpacity * 0.30).toFixed(2)})`;
      for (let i = this.strokeIndex + 1; i < this.denseStrokes.length; i++) {
        const sPts = this.denseScreenStrokes[i];
        this._drawBrushStroke(ctx, sPts || this.denseStrokes[i], {
          color: futureColor,
          width: size * 0.06,
          endType: getStrokeEndType(this.currentGlyph, i),
          taper: true,
          isScreen: Boolean(sPts)
        });
      }

      if (!this.params.ghostGuide && this.strokeIndex + 1 < this.denseStrokes.length) {
        const nextIdx = this.strokeIndex + 1;
        const nextDense = this.denseStrokes[nextIdx];
        const nextScreen = this.denseScreenStrokes[nextIdx];
        const badgePt = getNextStrokeBadgePoint(activeStart, nextDense);
        if (badgePt) {
          const sp = this._padToScreen(badgePt);
          const nextStartS = nextScreen ? nextScreen[0] : this._padToScreen(nextDense[0]);
          const nextEndS = nextScreen ? nextScreen[nextScreen.length - 1] : this._padToScreen(nextDense[nextDense.length - 1]);
          const nextScale = computeBadgeScale(nextStartS, nextEndS);
          const r = 10.5 * nextScale;
          ctx.save();
          ctx.fillStyle = "rgba(30, 41, 59, 0.90)";
          ctx.strokeStyle = "rgba(148, 163, 184, 0.65)";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#e2e8f0";
          ctx.font = `900 ${Math.round(11 * nextScale)}px system-ui, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(nextIdx + 1), sp.x, sp.y + 0.5);
          ctx.restore();
        }
      }
    }

    // 2. 書き終えた画（確定時に専用オフスクリーンCanvasへベイクし、毎フレーム drawImage 1回で描画）
    if (this.strokeIndex > 0) {
      const dpr = this.loop?.dpr || 1;
      const doneKey = `${this.charIndex}:${this.strokeIndex}:${this.enemyDefeated ? 1 : 0}:${size}:${dpr}`;
      let baked = false;
      if (this._completedCacheKey === doneKey && this._completedCanvas) {
        ctx.drawImage(this._completedCanvas, x, y, size, size);
        baked = true;
      } else {
        const off = this._completedCanvas && this._completedCtx && this._completedCanvas.width === Math.max(1, Math.round(size * dpr))
          ? { canvas: this._completedCanvas, ctx: this._completedCtx }
          : this._createOffscreenCanvas(size, size, dpr);
        if (off) {
          off.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          off.ctx.clearRect(0, 0, size, size);
          const doneColor = this.enemyDefeated ? "#fde047" : this.currentGlyph.color;
          for (let i = 0; i < this.strokeIndex; i++) {
            this._drawBrushStroke(off.ctx, this.denseStrokes[i], {
              color: doneColor,
              width: size * 0.085,
              glow: true,
              endType: getStrokeEndType(this.currentGlyph, i),
              taper: true,
              padX: 0,
              padY: 0,
              padSize: size
            });
          }
          this._completedCanvas = off.canvas;
          this._completedCtx = off.ctx;
          this._completedCacheKey = doneKey;
          ctx.drawImage(this._completedCanvas, x, y, size, size);
          baked = true;
        }
      }
      if (!baked) {
        const doneColor = this.enemyDefeated ? "#fde047" : this.currentGlyph.color;
        for (let i = 0; i < this.strokeIndex; i++) {
          const sPts = this.denseScreenStrokes[i];
          this._drawBrushStroke(ctx, sPts || this.denseStrokes[i], {
            color: doneColor,
            width: size * 0.085,
            glow: true,
            endType: getStrokeEndType(this.currentGlyph, i),
            taper: true,
            isScreen: Boolean(sPts)
          });
        }
      }
    }

    // 3. 今なぞるべきアクティブ画
    if (!this.enemyDefeated && this.strokeIndex < this.currentStrokes.length) {
      const tpl = this.resampledCurrent;
      const denseTpl = this.denseCurrent;
      const tplScreen = this.resampledScreenStrokes[this.strokeIndex];
      const denseScreen = this.denseScreenStrokes[this.strokeIndex];
      const startPos = tplScreen ? tplScreen[0] : this._padToScreen(tpl[0]);
      const endPos = tplScreen ? tplScreen[tplScreen.length - 1] : this._padToScreen(tpl[tpl.length - 1]);
      const badgeScale = computeBadgeScale(startPos, endPos);

      if (!concealed) {
        const guideAlpha = (this.reverseWarningTimer > 0 || isReviewFlash) ? 0.95 : this.params.guideOpacity;
        const activePts = denseScreen || denseTpl;
        const activeIsScreen = Boolean(denseScreen);

        // 既筆画と重なる交差点で進路が埋もれないよう下地アウトライン（#0f172a）を敷く
        this._drawBrushStroke(ctx, activePts, {
          color: "rgba(15, 23, 42, 0.90)",
          width: size * 0.125,
          endType: this.currentEndType,
          taper: true,
          isScreen: activeIsScreen
        });

        // お手本ベースライン（曲線補間＋はらい先細り）
        this._drawBrushStroke(ctx, activePts, {
          color: isReviewFlash
            ? `rgba(56, 189, 248, ${(0.72 + 0.25 * Math.abs(Math.sin(tSec * 14))).toFixed(2)})`
            : `rgba(226, 232, 240, ${(guideAlpha * 0.50).toFixed(2)})`,
          width: size * 0.085,
          endType: this.currentEndType,
          taper: true,
          isScreen: activeIsScreen
        });

        // 折れ点マーカー（事前キャッシュしたスクリーン座標を使用）
        const cornersScreen = this.strokeCornersScreen[this.strokeIndex];
        if (cornersScreen && cornersScreen.length > 0) {
          const cr = 4.6 * badgeScale;
          for (let ci = 0; ci < cornersScreen.length; ci++) {
            const cp = cornersScreen[ci];
            ctx.save();
            ctx.translate(cp.x, cp.y);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = "#fde047";
            ctx.strokeStyle = "#0f172a";
            ctx.lineWidth = 2;
            ctx.fillRect(-cr, -cr, cr * 2, cr * 2);
            ctx.strokeRect(-cr, -cr, cr * 2, cr * 2);
            ctx.restore();
          }
        }

        // 書き方向が一目でわかる矢印マーカー（▶）
        this._drawDirectionArrows(ctx, tplScreen || tpl, guideAlpha, badgeScale, Boolean(tplScreen));
      }

      // ミス原因別の視覚フィードバック残像（0.7秒間「どこまで合っていたか・あとどこ」を表示）
      if (this.missFeedback && this.missFeedback.tpl === tpl) {
        this._renderMissFeedback(ctx, size, tSec);
      }

      // なぞり済み進捗（配列スライスせず maxCount でゼロGC描画）
      if (!concealed && this.liveProgress > 0 && denseTpl.length >= 2) {
        const frac = this.liveProgress / Math.max(1, tpl.length - 1);
        const sliceCount = Math.max(2, Math.round(frac * (denseTpl.length - 1)) + 1);
        const activePts = denseScreen || denseTpl;
        this._drawBrushStroke(ctx, activePts, {
          color: "#fde047",
          width: size * 0.09,
          glow: true,
          endType: this.liveProgress >= tpl.length - 2 ? this.currentEndType : "stop",
          taper: this.liveProgress >= tpl.length - 2,
          isScreen: Boolean(denseScreen),
          maxCount: sliceCount
        });
      }

      // 描画中：指で隠れない「進行方向先行マーカー（Ahead Guide）」
      if (!concealed && this.isDrawing && tpl.length >= 2 && this.liveProgress < tpl.length - 1) {
        this._renderAheadMarker(ctx, tpl, tSec);
      }

      // 待機中：各画開始・ミス後のローカル経過時間で「始点タメ→滑走→終点余韻」再生
      if (!concealed && !this.isDrawing && denseTpl.length >= 2) {
        if (isReviewFlash) {
          const dur = Math.max(0.1, this.memoryReviewDuration || 0.85);
          const u = Math.max(0, Math.min(1, 1 - this.memoryReviewTimer / dur));
          const flashPos = this._padToScreen(interpolatePolylineAt(denseTpl, u));
          ctx.save();
          ctx.fillStyle = "#fde047";
          ctx.globalAlpha = 0.28;
          drawMiniStar(ctx, flashPos.x, flashPos.y, 4, 17, 7.8);
          ctx.globalAlpha = 1;
          drawMiniStar(ctx, flashPos.x, flashPos.y, 4, 11, 5);
          if (this.showFingerDemo) {
            ctx.font = "32px system-ui, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("👆", flashPos.x + 12, flashPos.y + 22);
          }
          ctx.restore();
        } else {
          this._renderLocalPhaseGuide(ctx, tpl, denseTpl, tSec);
        }
      }

      if (!concealed) {
        // 強化された終点ターゲット（画長スケール＋外側オフセットでハネ・ハライを隠さない）
        if (tpl.length >= 2) {
          this._drawEndpointTarget(ctx, denseTpl, beatFrac, tSec, badgeScale);
        }

        // 始点の「書き順番号バッジ（①②③…）」＋画長連動スケール
        const bounceScale =
          this.startBounceTimer > 0
            ? 1 + Math.abs(Math.sin((0.85 - this.startBounceTimer) * 14)) * 0.28
            : this.nextStrokePulseTimer > 0
              ? 1 + (this.nextStrokePulseTimer / 0.55) * 0.18
              : 1;
        const totalScale = bounceScale * badgeScale;
        const ringR = (18 + (1 - beatFrac) * 16) * totalScale;

        ctx.save();
        ctx.strokeStyle =
          this.reverseWarningTimer > 0
            ? "#fb7185"
            : this.startBounceTimer > 0
              ? "#fde047"
              : "rgba(253, 224, 71, 0.85)";
        ctx.lineWidth = (this.startBounceTimer > 0 ? 4.5 : 3.5) * badgeScale;
        ctx.beginPath();
        ctx.arc(startPos.x, startPos.y, ringR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.translate(startPos.x, startPos.y);
        ctx.scale(totalScale, totalScale);
        ctx.fillStyle = "#fde047";
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, 15.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#0f172a";
        ctx.font = "900 17px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(this.strokeIndex + 1), 0, 1);
        ctx.restore();
      } else if (!this.params.memoryNoHint && this.strokeIndex === 0) {
        // 高DDA（6.0 <= skill < 8.0）：①の微弱な始点ドットのみ表示
        const dotR = 5.5 + (1 - beatFrac) * 2.5;
        ctx.save();
        ctx.fillStyle = "rgba(253, 224, 71, 0.48)";
        ctx.beginPath();
        ctx.arc(startPos.x, startPos.y, dotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // ユーザーの指トレイル（速度連動の毛筆・光剣）
      if (this.isDrawing && this.userPoints.length >= 2) {
        this._drawVariableWidthTrace(ctx, this.userPoints, {
          color: concealed ? "#a78bfa" : "#38bdf8",
          fallbackWidth: size * 0.064,
          glow: true
        });
      }
    }

    // パッド上の光剣スラッシュ軌跡
    this._renderPadSlashes(ctx, size);

    // 終点確定時のスパークルフラッシュ
    if (this.endCompleteFlash) {
      const f = this.endCompleteFlash;
      const ratio = f.timer / f.maxTimer;
      ctx.save();
      ctx.globalAlpha = ratio;
      ctx.fillStyle = f.color;
      drawMiniStar(ctx, f.x, f.y, 5, 16 * (1.2 - ratio * 0.4), 7);
      ctx.restore();
    }

    ctx.restore();
  }

  _renderDemoPlaybackPad(ctx, size, beatFrac, tSec) {
    const timeline = this.demoPlayback?.timeline;
    if (!timeline) return;
    const sample = sampleStrokeDemoTimeline(timeline, this.demoPlayback.elapsed);
    this._renderTimelineStrokeSequence(ctx, size, tSec, timeline, sample, {
      barRatio: sample.progressRatio,
      barColor: "#38bdf8",
      showStrokeTicks: true,
      showEndEffect: true,
      showGapArc: true
    });
  }

  _renderMemoryFlashPad(ctx, size, beatFrac, tSec) {
    const timeline = this.memoryTimeline || buildStrokeDemoTimeline(
      this.denseStrokes,
      this.denseStrokes.map((_, i) => getStrokeEndType(this.currentGlyph, i))
    );
    const maxSec = Math.max(0.1, this.memoryPhaseMax);
    const elapsedRatio = Math.max(0, Math.min(1, (maxSec - this.memoryPhaseTimer) / maxSec));
    const sample = sampleStrokeDemoTimeline(timeline, elapsedRatio * timeline.totalDuration);
    const remainRatio = Math.max(0, Math.min(1, this.memoryPhaseTimer / maxSec));

    this._renderTimelineStrokeSequence(ctx, size, tSec, timeline, sample, {
      barRatio: remainRatio,
      barColor: "#fde047",
      showStrokeTicks: false,
      showEndEffect: true,
      showGapArc: true
    });
  }

  _renderTimelineStrokeSequence(ctx, size, tSec, timeline, sample, options = {}) {
    const total = this.denseStrokes.length;
    if (total === 0) return;

    const activeIdx = Math.min(total - 1, Math.max(0, sample.strokeIndex));
    const inGap = sample.phase === "gap";
    const focusIdx = inGap && activeIdx + 1 < total ? activeIdx + 1 : activeIdx;

    // パッド上端の進捗／カウントダウンバー
    const barW = size - 48;
    const barX = this.padX + 24;
    const barY = this.padY + 10;
    const barRatio = Math.max(0, Math.min(1, options.barRatio ?? sample.progressRatio ?? 0));

    ctx.save();
    ctx.fillStyle = "rgba(30, 41, 59, 0.85)";
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, 6, 3);
    ctx.fill();

    ctx.fillStyle = options.barColor || "#fde047";
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW * barRatio, 6, 3);
    ctx.fill();

    if (options.showStrokeTicks && timeline.totalDuration > 0 && timeline.strokes.length > 1) {
      ctx.fillStyle = "rgba(15, 23, 42, 0.75)";
      for (let i = 1; i < timeline.strokes.length; i++) {
        const tickX = barX + barW * (timeline.strokes[i].startTime / timeline.totalDuration);
        ctx.fillRect(tickX - 1, barY, 2, 6);
      }
    }
    ctx.restore();

    // 各画の描画（未筆→既筆→現在画）
    for (let i = 0; i < total; i++) {
      const dense = this.denseStrokes[i];
      const denseScreen = this.denseScreenStrokes[i];
      const tpl = this.resampledStrokes[i];
      const tplScreen = this.resampledScreenStrokes[i];
      if (!dense || dense.length < 2) continue;
      const endType = getStrokeEndType(this.currentGlyph, i);
      const isCompleted = i < activeIdx || (i === activeIdx && inGap) || sample.done;
      const isCurrent = i === activeIdx && !inGap && !sample.done;
      const sPts = denseScreen || dense;
      const isScreen = Boolean(denseScreen);

      if (isCompleted) {
        this._drawBrushStroke(ctx, sPts, {
          color: this.currentGlyph.color,
          width: size * 0.084,
          glow: true,
          endType,
          taper: true,
          isScreen
        });
      } else if (!isCurrent) {
        this._drawBrushStroke(ctx, sPts, {
          color: "rgba(148, 163, 184, 0.26)",
          width: size * 0.062,
          endType,
          taper: true,
          isScreen
        });
      } else {
        // 現在画：下地＋ベースガイド＋方向矢印＋進行中の金色光筆トレイル
        this._drawBrushStroke(ctx, sPts, {
          color: "rgba(15, 23, 42, 0.88)",
          width: size * 0.125,
          endType,
          taper: true,
          isScreen
        });
        this._drawBrushStroke(ctx, sPts, {
          color: "rgba(226, 232, 240, 0.38)",
          width: size * 0.082,
          endType,
          taper: true,
          isScreen
        });

        const sp = denseScreen ? denseScreen[0] : this._padToScreen(dense[0]);
        const ep = denseScreen ? denseScreen[denseScreen.length - 1] : this._padToScreen(dense[dense.length - 1]);
        const bScale = computeBadgeScale(sp, ep);
        if (tpl) {
          this._drawDirectionArrows(ctx, tplScreen || tpl, 0.82, bScale, Boolean(tplScreen));
        }

        const u = Math.max(0, Math.min(1, sample.u));
        if (u > 0.01) {
          const sliceCount = Math.max(2, Math.round(u * (dense.length - 1)) + 1);
          this._drawBrushStroke(ctx, sPts, {
            color: "#fde047",
            width: size * 0.092,
            glow: true,
            endType: u > 0.82 ? endType : "stop",
            taper: u > 0.82,
            isScreen,
            maxCount: sliceCount
          });
          this._drawBrushStroke(ctx, sPts, {
            color: "#ffffff",
            width: size * 0.03,
            endType: u > 0.82 ? endType : "stop",
            taper: u > 0.82,
            isScreen,
            maxCount: sliceCount
          });
        }

        // 先端に輝く筆先スター＆入筆タメ演出
        const head = this._padToScreen(interpolatePolylineAt(dense, u));
        const holdPulse = sample.phase === "holdStart"
          ? 1 + 0.28 * Math.sin(sample.phaseProgress * Math.PI)
          : sample.phase === "endHold"
            ? 1.15
            : 1.0;

        if (sample.phase === "holdStart") {
          ctx.save();
          ctx.strokeStyle = "rgba(253, 224, 71, 0.85)";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(head.x, head.y, 20 - sample.phaseProgress * 8, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        ctx.save();
        ctx.fillStyle = "#fde047";
        ctx.globalAlpha = 0.30;
        drawMiniStar(ctx, head.x, head.y, 4, 18 * holdPulse, 8 * holdPulse);
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#ffffff";
        drawMiniStar(ctx, head.x, head.y, 4, 12.5 * holdPulse, 5.5 * holdPulse);
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.arc(head.x, head.y, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // 終端筆遣い表現（とめ・はらい・はね）
        if (options.showEndEffect && (sample.phase === "endHold" || (sample.phase === "glide" && u > 0.84))) {
          const tEnd = sample.phase === "endHold"
            ? sample.phaseProgress
            : Math.max(0, Math.min(1, (u - 0.84) / 0.16));
          this._renderStrokeEndEffect(ctx, dense, endType, tEnd, size);
        }
      }
    }

    // 画間ジャンプ：現画終点から次画始点へ飛ぶガイド弧
    if (options.showGapArc && inGap && activeIdx + 1 < total) {
      const curDense = this.denseStrokes[activeIdx];
      const nextDense = this.denseStrokes[activeIdx + 1];
      if (curDense?.length > 0 && nextDense?.length > 0) {
        this._renderStrokeGapArc(
          ctx,
          curDense[curDense.length - 1],
          nextDense[0],
          sample.phaseProgress
        );
      }
    }

    // 書き順番号バッジ（非フォーカス画を先に、フォーカス画を大きく発光表示で最後に描画）
    const badgeQueue = [];
    for (let i = 0; i < total; i++) {
      const dense = this.denseStrokes[i];
      if (!dense || dense.length < 2) continue;
      const sp = this._padToScreen(dense[0]);
      const ep = this._padToScreen(dense[dense.length - 1]);
      const bScale = computeBadgeScale(sp, ep);
      const prevStart = i > 0 ? this.denseStrokes[i - 1][0] : null;
      const badgePt = i === focusIdx
        ? (i > 0 ? (getNextStrokeBadgePoint(prevStart, dense) || dense[0]) : dense[0])
        : (i > 0 ? getNextStrokeBadgePoint(prevStart, dense) : dense[0]);
      if (!badgePt) continue;
      badgeQueue.push({ i, badgePt, bScale, isFocus: i === focusIdx });
    }
    badgeQueue.sort((a, b) => Number(a.isFocus) - Number(b.isFocus));

    for (const item of badgeQueue) {
      const bp = this._padToScreen(item.badgePt);
      const pulseR = item.isFocus ? 1 + 0.08 * Math.sin(tSec * 10) : 1;
      const r = (item.isFocus ? 14.5 : 9.5) * item.bScale * pulseR;
      ctx.save();
      if (item.isFocus) {
        ctx.strokeStyle = "rgba(253, 224, 71, 0.24)";
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, r + 4, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = "rgba(253, 224, 71, 0.65)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, r + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = item.isFocus ? "#fde047" : "rgba(30, 41, 59, 0.88)";
      ctx.strokeStyle = item.isFocus ? "#0f172a" : "rgba(226, 232, 240, 0.55)";
      ctx.lineWidth = item.isFocus ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = item.isFocus ? "#0f172a" : "#e2e8f0";
      ctx.font = `900 ${Math.round((item.isFocus ? 14.5 : 9.5) * item.bScale)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(item.i + 1), bp.x, bp.y + 0.5);
      ctx.restore();
    }
  }

  _renderStrokeEndEffect(ctx, dense, endType, tEnd, size) {
    const endPos = this._padToScreen(dense[dense.length - 1]);
    const prevPos = this._padToScreen(dense[Math.max(0, dense.length - 4)]);
    const dx = endPos.x - prevPos.x;
    const dy = endPos.y - prevPos.y;
    const ang = Math.hypot(dx, dy) > 1e-4 ? Math.atan2(dy, dx) : 0;
    const meta = END_TYPE_META[endType] || END_TYPE_META.stop;
    const fade = 1 - tEnd * 0.35;

    ctx.save();
    const baseAlpha = Math.max(0.2, fade);
    ctx.globalAlpha = baseAlpha;

    if (endType === "stop") {
      // とめ：終点へキュッと締まる収束リング＋確かな丸点（2パス発光）
      const ringR = Math.max(6, 22 - tEnd * 12);
      ctx.strokeStyle = meta.color;
      ctx.globalAlpha = baseAlpha * 0.28;
      ctx.lineWidth = 7.2;
      ctx.beginPath();
      ctx.arc(endPos.x, endPos.y, ringR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = baseAlpha;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(endPos.x, endPos.y, ringR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = meta.color;
      ctx.beginPath();
      ctx.arc(endPos.x, endPos.y, 6.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (endType === "sweep") {
      // はらい：出口方向へ細く抜ける流星尾
      const tailLen = Math.max(14, size * 0.065) + tEnd * 22;
      const halfW = Math.max(1.8, 5.2 * (1 - tEnd * 0.55));
      ctx.save();
      ctx.translate(endPos.x, endPos.y);
      ctx.rotate(ang);
      ctx.fillStyle = meta.color;
      ctx.globalAlpha = baseAlpha * 0.28;
      ctx.beginPath();
      ctx.moveTo(tailLen * 1.15, 0);
      ctx.lineTo(-2, -halfW * 1.6);
      ctx.lineTo(-2, halfW * 1.6);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = baseAlpha;
      ctx.beginPath();
      ctx.moveTo(tailLen, 0);
      ctx.lineTo(0, -halfW);
      ctx.lineTo(0, halfW);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(tailLen * 0.72, 0);
      ctx.lineTo(0, -halfW * 0.45);
      ctx.lineTo(0, halfW * 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      // はね：跳ね方向への元気なスパーク＋矢頭
      const hopDist = 10 + tEnd * 18;
      ctx.save();
      ctx.translate(endPos.x, endPos.y);
      ctx.rotate(ang);
      ctx.strokeStyle = meta.color;
      ctx.lineCap = "round";
      ctx.globalAlpha = baseAlpha * 0.28;
      ctx.lineWidth = 7.2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(hopDist, 0);
      ctx.stroke();

      ctx.globalAlpha = baseAlpha;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(hopDist, 0);
      ctx.stroke();

      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.moveTo(hopDist + 8, 0);
      ctx.lineTo(hopDist - 2, -5.5);
      ctx.lineTo(hopDist - 2, 5.5);
      ctx.closePath();
      ctx.fill();

      for (const side of [-1, 1]) {
        ctx.fillStyle = meta.color;
        ctx.beginPath();
        ctx.arc(hopDist * 0.6, side * (6 + tEnd * 6), 2.4 * (1 - tEnd * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 筆遣いミニラベル（とめ／はらい／はね）をパッド内安全座標へ表示
    const labelOffset = 22;
    const lx = Math.max(this.padX + 26, Math.min(this.padX + this.padSize - 26, endPos.x + Math.cos(ang) * labelOffset));
    const ly = Math.max(this.padY + 28, Math.min(this.padY + this.padSize - 16, endPos.y + Math.sin(ang) * labelOffset));
    ctx.globalAlpha = baseAlpha;
    ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(lx - 22, ly - 10, 44, 20, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = meta.color;
    ctx.font = "900 10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(meta.label, lx, ly + 0.5);

    ctx.restore();
  }

  _renderStrokeGapArc(ctx, fromPt, toPt, phaseProgress) {
    const from = this._padToScreen(fromPt);
    const to = this._padToScreen(toPt);
    const jumpPx = Math.hypot(to.x - from.x, to.y - from.y);
    const u = Math.max(0, Math.min(1, phaseProgress));

    if (jumpPx < 4) return;

    const midX = (from.x + to.x) / 2;
    const midY = (from.y + to.y) / 2;
    const lift = Math.min(36, Math.max(14, jumpPx * 0.24));
    const ctrlX = midX;
    const ctrlY = midY - lift < this.padY + 20 ? midY + lift : midY - lift;

    ctx.save();
    ctx.strokeStyle = "rgba(253, 224, 71, 0.48)";
    ctx.lineWidth = 2.4;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.quadraticCurveTo(ctrlX, ctrlY, to.x, to.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const inv = 1 - u;
    const hx = inv * inv * from.x + 2 * inv * u * ctrlX + u * u * to.x;
    const hy = inv * inv * from.y + 2 * inv * u * ctrlY + u * u * to.y;
    ctx.fillStyle = "#fde047";
    ctx.globalAlpha = 0.28;
    drawMiniStar(ctx, hx, hy, 4, 14.5, 6.5);
    ctx.globalAlpha = 1;
    drawMiniStar(ctx, hx, hy, 4, 9.5, 4.2);
    ctx.restore();
  }

  _renderPadSlashes(ctx, size) {
    if (this.padSlashes.length === 0) return;
    for (const ps of this.padSlashes) {
      const t = 1 - ps.life / ps.maxLife;
      const alpha = Math.max(0, 1 - t * t);
      ctx.save();
      ctx.globalAlpha = alpha;
      this._drawBrushStroke(ctx, ps.points, {
        color: ps.color,
        width: size * (ps.isPerfect ? 0.095 : 0.072) * (1 - t * 0.4),
        glow: true
      });
      this._drawBrushStroke(ctx, ps.points, {
        color: "#ffffff",
        width: size * 0.028 * (1 - t * 0.5)
      });

      // 終点から書字ベクトル方向へ突き抜ける剣閃フレア
      const tipDist = 10 + t * 28;
      const tx = ps.endScreen.x + Math.cos(ps.angle) * tipDist;
      const ty = ps.endScreen.y + Math.sin(ps.angle) * tipDist;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = (ps.isPerfect ? 4.5 : 3) * (1 - t);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(ps.endScreen.x, ps.endScreen.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.restore();
    }
  }

  _renderCharClearOverlay(ctx, w, h, tSec) {
    const glyph = this.currentGlyph;
    if (!glyph) return;

    const isBoss = this._isBossChar();
    const maxDur = Math.max(0.2, this.charClearMaxTimer || (isBoss ? 1.45 : 1.18), this.charClearTimer);
    const remain = Math.max(0, this.charClearTimer);
    const elapsed = Math.max(0, maxDur - remain);

    // 登場オーバーシュート・バウンスイン（0.45 → 1.12 → 1.00）と終了直前フェード
    let scale;
    if (elapsed < 0.16) {
      const u = elapsed / 0.16;
      const easeOut = 1 - Math.pow(1 - u, 2);
      scale = 0.45 + (1.12 - 0.45) * easeOut;
    } else if (elapsed < 0.26) {
      const u = (elapsed - 0.16) / 0.10;
      const smooth = u * u * (3 - 2 * u);
      scale = 1.12 + (1.0 - 1.12) * smooth;
    } else {
      scale = 1.0 + Math.sin((elapsed - 0.26) * 5.2) * 0.015;
    }

    let alpha = 1;
    if (remain < 0.18) {
      const outU = Math.max(0, remain / 0.18);
      alpha = outU;
      scale *= 0.86 + 0.14 * outU;
    }

    const isCompactH = h < 420;
    const cx = w / 2;
    const cy = isCompactH ? h * 0.52 : Math.min(h * 0.50, this.padY + this.padSize * 0.36);
    const medR = Math.max(56, Math.min(128, Math.min(w, h) * (isCompactH ? 0.28 : 0.25)));
    const themeColor = glyph.color || "#38bdf8";
    const glowColor = isBoss ? "#fde047" : themeColor;

    ctx.save();
    ctx.globalAlpha = alpha;

    // 画面中央へのフォーカス強調＆背面放射光輪（グラデーションキャッシュ）
    let gc = this._clearGradCache;
    if (!gc || gc.ctx !== ctx || gc.w !== w || gc.h !== h || gc.medR !== medR || gc.isBoss !== isBoss) {
      const backdrop = ctx.createRadialGradient(cx, cy, medR * 0.3, cx, cy, Math.max(w, h) * 0.72);
      backdrop.addColorStop(0, "rgba(15, 23, 42, 0.26)");
      backdrop.addColorStop(0.55, "rgba(15, 23, 42, 0.54)");
      backdrop.addColorStop(1, "rgba(15, 23, 42, 0.72)");

      const haloGrad = ctx.createRadialGradient(0, 0, medR * 0.12, 0, 0, medR * 1.65);
      haloGrad.addColorStop(0, isBoss ? "rgba(253, 224, 71, 0.44)" : "rgba(56, 189, 248, 0.34)");
      haloGrad.addColorStop(0.55, isBoss ? "rgba(244, 114, 182, 0.20)" : "rgba(253, 224, 71, 0.18)");
      haloGrad.addColorStop(1, "rgba(15, 23, 42, 0)");

      gc = { ctx, w, h, medR, isBoss, backdrop, haloGrad };
      this._clearGradCache = gc;
    }

    ctx.fillStyle = gc.backdrop;
    ctx.fillRect(0, 0, w, h);

    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // 背面放射光輪（グラデーション後光＋回転する12芒星）
    const pulse = Math.sin(tSec * 6.5) * 0.05;
    ctx.fillStyle = gc.haloGrad;
    ctx.beginPath();
    ctx.arc(0, 0, medR * 1.65, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.rotate(tSec * 0.85);
    ctx.fillStyle = isBoss ? "rgba(253, 224, 71, 0.28)" : "rgba(253, 224, 71, 0.20)";
    drawMiniStar(ctx, 0, 0, 12, medR * (1.38 + pulse), medR * 0.78);
    ctx.restore();

    ctx.save();
    ctx.rotate(-tSec * 0.55);
    ctx.fillStyle = isBoss ? "rgba(244, 114, 182, 0.18)" : "rgba(125, 211, 252, 0.16)";
    drawMiniStar(ctx, 0, 0, 10, medR * 1.24, medR * 0.86);
    ctx.restore();

    // メダル本体（ガラス調ダークサークル＋2パス輝きリング）
    ctx.fillStyle = isBoss ? "rgba(30, 16, 58, 0.88)" : "rgba(15, 23, 42, 0.86)";
    ctx.beginPath();
    ctx.arc(0, 0, medR, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.strokeStyle = glowColor;
    ctx.globalAlpha = alpha * 0.24;
    ctx.lineWidth = 11;
    ctx.stroke();
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = isBoss ? "rgba(52, 211, 153, 0.85)" : "rgba(253, 224, 71, 0.72)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, medR * 0.90, 0, Math.PI * 2);
    ctx.stroke();

    // ボス撃破時は最上部に「👑 💮 じょうか！」ゴールドリボンを統合表示
    if (isBoss) {
      const badgeW = medR * 1.56;
      const badgeH = Math.max(24, Math.round(medR * 0.30));
      const badgeY = -medR * 0.96 - badgeH * 0.35;
      ctx.fillStyle = "#fde047";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-badgeW / 2, badgeY, badgeW, badgeH, badgeH / 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#0f172a";
      ctx.font = `900 ${Math.max(12, Math.round(badgeH * 0.56))}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("👑 💮 じょうか！", 0, badgeY + badgeH / 2 + 0.5, badgeW - 14);
    }

    // 主役：大きな完成文字（左寄り）＋ 弾む意味絵文字（右寄り）
    const charFontPx = Math.round(medR * 0.92);
    const emojiFontPx = Math.round(medR * 0.62);
    const emojiBounce = Math.abs(Math.sin(tSec * 9.5)) * (medR * 0.08);
    const rowY = -medR * 0.09;

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    ctx.save();
    ctx.font = `900 ${charFontPx}px system-ui, sans-serif`;
    ctx.fillStyle = glowColor;
    ctx.globalAlpha = alpha * 0.28;
    ctx.fillText(glyph.char, -medR * 0.32, rowY + 2);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(glyph.char, -medR * 0.32, rowY);
    ctx.restore();

    ctx.save();
    ctx.font = `${emojiFontPx}px system-ui, sans-serif`;
    ctx.fillText(glyph.emoji || "✨", medR * 0.34, rowY - emojiBounce);
    ctx.restore();

    // 下部ピル：ことばラベル（絵文字＋ことば／よみ）
    const assocLabel = glyph.word || glyph.reading || "";
    const pillText = `${glyph.emoji || ""} ${assocLabel}`.trim();
    const pillW = Math.max(medR * 1.48, Math.min(w * 0.78, medR * 1.92));
    const pillH = Math.max(28, Math.round(medR * 0.36));
    const pillY = medR * 0.54;

    ctx.fillStyle = "rgba(15, 23, 42, 0.94)";
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-pillW / 2, pillY - pillH / 2, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isBoss ? "#fde047" : "#ffffff";
    ctx.font = `900 ${Math.max(13, Math.round(pillH * 0.56))}px system-ui, sans-serif`;
    ctx.fillText(pillText, 0, pillY + 1, pillW - 18);

    // メダル外周のきらめき星
    const sparkleAngles = [0.65, 2.5, 3.8, 5.65];
    for (let i = 0; i < sparkleAngles.length; i++) {
      const ang = sparkleAngles[i] + Math.sin(tSec * 2.5 + i) * 0.08;
      const sr = medR * (1.14 + 0.06 * Math.sin(tSec * 7 + i * 1.4));
      const sx = Math.cos(ang) * sr;
      const sy = Math.sin(ang) * sr;
      const starSize = medR * (0.11 + 0.03 * Math.sin(tSec * 8 + i));
      ctx.fillStyle = i % 2 === 0 ? "#fde047" : "#ffffff";
      drawMiniStar(ctx, sx, sy, 4, starSize, starSize * 0.44);
    }

    ctx.restore();
  }

  _renderLocalPhaseGuide(ctx, tpl, denseTpl, tSec) {
    const strokeLen = polylineLength(tpl);
    const holdStart = 0.25;
    const glideDur = Math.max(0.55, Math.min(1.35, strokeLen * 1.15));
    const holdEnd = 0.25;
    const cycleDur = holdStart + glideDur + holdEnd;
    const phaseTime = this.guideAnimElapsed % cycleDur;

    let u = 0;
    let isHoldingStart = false;
    let isHoldingEnd = false;

    if (phaseTime < holdStart) {
      u = 0;
      isHoldingStart = true;
    } else if (phaseTime < holdStart + glideDur) {
      const raw = (phaseTime - holdStart) / glideDur;
      // 滑らかな加減速（ease-in-out）
      u = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
    } else {
      u = 1;
      isHoldingEnd = true;
    }

    const pt = interpolatePolylineAt(denseTpl, u);
    const flowPos = this._padToScreen(pt);
    const starScale = isHoldingStart
      ? 1 + 0.22 * Math.sin((phaseTime / holdStart) * Math.PI)
      : isHoldingEnd
        ? 1.15
        : 1;

    ctx.save();
    const starColor = isHoldingEnd ? END_TYPE_META[this.currentEndType].color : "#38bdf8";
    ctx.fillStyle = starColor;
    ctx.globalAlpha = 0.28;
    drawMiniStar(ctx, flowPos.x, flowPos.y, 4, 16 * starScale, 7.5 * starScale);
    ctx.globalAlpha = 1;
    drawMiniStar(ctx, flowPos.x, flowPos.y, 4, 10.5 * starScale, 4.8 * starScale);
    ctx.restore();

    if (this.showFingerDemo || this.reverseWarningTimer > 0) {
      const tapOffset = isHoldingStart ? Math.sin((phaseTime / holdStart) * Math.PI) * 3 : 0;
      ctx.save();
      ctx.font = "32px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("👆", flowPos.x + 12, flowPos.y + 22 - tapOffset);
      ctx.restore();
    }
  }

  _renderAheadMarker(ctx, tpl, tSec) {
    // 指の腹（半径~32px）より先の地点に先行マーカーを出す
    const aheadIdx = Math.min(tpl.length - 1, this.liveProgress + 4);
    const prevIdx = Math.max(0, aheadIdx - 1);

    // 現在位置から先行マーカーまでのパンくず光点
    ctx.save();
    for (let i = this.liveProgress + 1; i < aheadIdx; i++) {
      const bp = this._padToScreen(tpl[i]);
      ctx.fillStyle = "rgba(125, 211, 252, 0.72)";
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    const p0 = this._padToScreen(tpl[prevIdx]);
    const p1 = this._padToScreen(tpl[aheadIdx]);
    const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    const pulseR = 11 + Math.sin(tSec * 12) * 2.5;

    ctx.translate(p1.x, p1.y);
    ctx.strokeStyle = "#38bdf8";
    ctx.fillStyle = "rgba(56, 189, 248, 0.25)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.rotate(ang);
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.moveTo(7, 0);
    ctx.lineTo(-4, -5);
    ctx.lineTo(-4, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _renderMissFeedback(ctx, size, tSec) {
    const fb = this.missFeedback;
    const fade = Math.min(1, fb.timer / 0.28);

    // ユーザーの直前軌跡を速度の強弱付きで薄く残す
    if (fb.userPoints.length >= 2) {
      this._drawVariableWidthTrace(ctx, fb.userPoints, {
        color: fb.reason === "incomplete" ? "#7dd3fc" : "#fb7185",
        fallbackWidth: size * 0.048,
        glow: false,
        alpha: (fb.reason === "incomplete" ? 0.42 : 0.52) * fade,
        coreAlpha: 0.32
      });
    }

    if (fb.reason === "incomplete" && fb.denseTpl.length >= 2) {
      const frac = fb.liveProgress / Math.max(1, fb.tpl.length - 1);
      const splitIdx = Math.max(1, Math.min(fb.denseTpl.length - 2, Math.round(frac * (fb.denseTpl.length - 1))));
      // なぞれた範囲（金色で称える）
      if (splitIdx >= 1) {
        this._drawBrushStroke(ctx, fb.denseTpl, {
          color: `rgba(253, 224, 71, ${(0.9 * fade).toFixed(2)})`,
          width: size * 0.088,
          glow: true,
          maxCount: splitIdx + 1
        });
      }
      // 足りなかった残りルート（点滅ガイド＋終点拡大リング）
      const blink = 0.45 + 0.55 * Math.abs(Math.sin(tSec * 12));
      this._drawBrushStroke(ctx, fb.denseTpl, {
        color: `rgba(56, 189, 248, ${(blink * fade).toFixed(2)})`,
        width: size * 0.078,
        dashed: true,
        startIndex: splitIdx
      });
      const endPos = this._padToScreen(fb.tpl[fb.tpl.length - 1]);
      ctx.save();
      ctx.strokeStyle = `rgba(52, 211, 153, ${(blink * fade).toFixed(2)})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(endPos.x, endPos.y, 22 + blink * 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if ((fb.reason === "reverse" || fb.reason === "wrong_start") && fb.userPoints.length >= 1) {
      // 間違えた始点に破線波紋＋「✕」マークを出して正解始点①との混同をゼロにする
      const wrongPos = this._padToScreen(fb.userPoints[0]);
      ctx.save();
      ctx.strokeStyle = `rgba(251, 146, 60, ${(0.9 * fade).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(wrongPos.x, wrongPos.y, 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      const xr = 7;
      ctx.globalAlpha = 0.95 * fade;
      ctx.lineCap = "round";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(wrongPos.x - xr, wrongPos.y - xr);
      ctx.lineTo(wrongPos.x + xr, wrongPos.y + xr);
      ctx.moveTo(wrongPos.x + xr, wrongPos.y - xr);
      ctx.lineTo(wrongPos.x - xr, wrongPos.y + xr);
      ctx.stroke();

      ctx.strokeStyle = "#fb923c";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(wrongPos.x - xr, wrongPos.y - xr);
      ctx.lineTo(wrongPos.x + xr, wrongPos.y + xr);
      ctx.moveTo(wrongPos.x + xr, wrongPos.y - xr);
      ctx.lineTo(wrongPos.x - xr, wrongPos.y + xr);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawEndpointTarget(ctx, denseTpl, beatFrac, tSec, badgeScale = 1) {
    const endPt = denseTpl[denseTpl.length - 1];
    const prevPt = denseTpl[Math.max(0, denseTpl.length - 4)];
    const endPos = this._padToScreen(endPt);
    const prevPos = this._padToScreen(prevPt);
    const dx = endPos.x - prevPos.x;
    const dy = endPos.y - prevPos.y;
    const ang = Math.hypot(dx, dy) > 1e-4 ? Math.atan2(dy, dx) : 0;

    const endType = this.currentEndType;
    const meta = END_TYPE_META[endType] || END_TYPE_META.stop;
    const nearEnd = this.isDrawing && this.liveProgress >= this.resampledCurrent.length - 6;
    const distToBeat = Math.min(beatFrac, 1 - beatFrac);
    const inBeatWindow = distToBeat <= 0.28;
    const winStrength = inBeatWindow ? Math.max(0, 1 - distToBeat / 0.28) : 0;
    const baseR = (this.isDrawing ? (nearEnd ? 21 : 18) : 14) * badgeScale;
    const pulseR = baseR + (Math.sin(tSec * 6) * 2.5 + (1 - beatFrac) * 3) * badgeScale;

    // 終点ターゲット中心を進行ベクトルの外側へオフセットし、ハネ・ハライの線形状を隠さない
    const offsetPx = (endType === "hook" ? 13 : endType === "sweep" ? 11 : 5) * badgeScale;
    const tx = Math.max(
      this.padX + 16,
      Math.min(this.padX + this.padSize - 16, endPos.x + Math.cos(ang) * offsetPx)
    );
    const ty = Math.max(
      this.padY + 16,
      Math.min(this.padY + this.padSize - 16, endPos.y + Math.sin(ang) * offsetPx)
    );

    ctx.save();
    // 手元終点の拍同期収縮ガイド＆ジャスト拍帯ゴールド脈動リング
    const beatApproachR = baseR + (1 - beatFrac) * 14 * badgeScale;
    ctx.strokeStyle = inBeatWindow
      ? `rgba(253, 224, 71, ${(0.62 + 0.38 * winStrength).toFixed(2)})`
      : "rgba(125, 211, 252, 0.36)";
    ctx.lineWidth = (inBeatWindow ? 3.2 + 1.4 * winStrength : 2) * badgeScale;
    ctx.beginPath();
    ctx.arc(tx, ty, inBeatWindow ? pulseR + 5.5 * badgeScale : beatApproachR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = inBeatWindow ? "#fde047" : meta.color;
    ctx.fillStyle = inBeatWindow ? "rgba(253, 224, 71, 0.16)" : "rgba(15, 23, 42, 0.36)";
    ctx.lineWidth = (nearEnd ? 4 : 3) * badgeScale;
    ctx.beginPath();
    ctx.arc(tx, ty, pulseR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.translate(tx, ty);
    ctx.scale(badgeScale, badgeScale);
    if (endType === "stop") {
      // とめ：くっきり丸止めマーカー
      ctx.fillStyle = meta.color;
      ctx.beginPath();
      ctx.arc(0, 0, 6.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (endType === "hook") {
      // はね：跳ね方向への元気な矢印
      ctx.rotate(ang);
      const hop = Math.abs(Math.sin(tSec * 7)) * 4;
      ctx.strokeStyle = meta.color;
      ctx.fillStyle = meta.color;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.lineTo(8 + hop, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(12 + hop, 0);
      ctx.lineTo(4 + hop, -5.5);
      ctx.lineTo(4 + hop, 5.5);
      ctx.closePath();
      ctx.fill();
    } else {
      // はらい：出口方向へスーッと抜ける流線矢印
      ctx.rotate(ang);
      const glide = (tSec * 14) % 7;
      ctx.fillStyle = meta.color;
      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      ctx.moveTo(12 + glide * 0.4, 0);
      ctx.lineTo(-3 + glide * 0.4, -5.5);
      ctx.lineTo(0 + glide * 0.4, 0);
      ctx.lineTo(-3 + glide * 0.4, 5.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  _drawDirectionArrows(ctx, tpl, alpha, badgeScale = 1, isScreen = false) {
    if (!tpl || tpl.length < 5) return;
    const idx0 = Math.floor(tpl.length * 0.38);
    const idx1 = Math.floor(tpl.length * 0.72);
    const count = badgeScale < 0.82 ? 1 : 2;
    ctx.save();
    ctx.fillStyle = `rgba(125, 211, 252, ${(alpha * 0.82).toFixed(2)})`;
    for (let k = 0; k < count; k++) {
      const idx = count === 1 ? Math.floor(tpl.length * 0.55) : (k === 0 ? idx0 : idx1);
      const raw0 = tpl[Math.max(0, idx - 1)];
      const raw1 = tpl[Math.min(tpl.length - 1, idx + 1)];
      const rawM = tpl[idx];
      const p0x = isScreen ? raw0.x : this.padX + raw0.x * this.padSize;
      const p0y = isScreen ? raw0.y : this.padY + raw0.y * this.padSize;
      const p1x = isScreen ? raw1.x : this.padX + raw1.x * this.padSize;
      const p1y = isScreen ? raw1.y : this.padY + raw1.y * this.padSize;
      const mx = isScreen ? rawM.x : this.padX + rawM.x * this.padSize;
      const my = isScreen ? rawM.y : this.padY + rawM.y * this.padSize;
      const ang = Math.atan2(p1y - p0y, p1x - p0x);
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(ang);
      ctx.scale(badgeScale, badgeScale);
      ctx.beginPath();
      ctx.moveTo(7, 0);
      ctx.lineTo(-5, -5.5);
      ctx.lineTo(-5, 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * 速度連動で記録された幅（pt.width）を用いて、毛筆の緩急と剣閃のキレを持つ2層トレイルを描画する。
   * width 未付与の点列に対しては fallbackWidth へフォールバックする。
   */
  _drawVariableWidthTrace(
    ctx,
    pts,
    {
      color = "#38bdf8",
      fallbackWidth = this.padSize * 0.064,
      glow = true,
      alpha = 1,
      coreColor = "#ffffff",
      coreAlpha = 0.78,
      padX = this.padX,
      padY = this.padY,
      padSize = this.padSize
    } = {}
  ) {
    if (!pts || pts.length < 2) return;
    const safeFallback = Math.max(2, Number(fallbackWidth) || 12);

    const screenPts = this._traceScreenPts;
    const ptCount = pts.length;
    for (let i = 0; i < ptCount; i++) {
      const pt = pts[i];
      const sx = padX + pt.x * padSize;
      const sy = padY + pt.y * padSize;
      const w = Number.isFinite(pt?.width) && pt.width > 0 ? pt.width : safeFallback;
      if (i < screenPts.length) {
        screenPts[i].x = sx;
        screenPts[i].y = sy;
        screenPts[i].w = w;
      } else {
        screenPts.push({ x: sx, y: sy, w });
      }
    }

    const segments = this._traceSegments;
    let segCount = 0;
    for (let i = 0; i < ptCount - 1; i++) {
      const a = screenPts[i];
      const b = screenPts[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (segLen < 0.2) continue;
      const widthDiff = Math.abs(b.w - a.w);
      const steps = widthDiff >= 1.5 ? Math.min(4, Math.max(2, Math.ceil(widthDiff / 1.4))) : 1;
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const w0 = a.w + (b.w - a.w) * t0;
        const w1 = a.w + (b.w - a.w) * t1;
        const x0 = a.x + (b.x - a.x) * t0;
        const y0 = a.y + (b.y - a.y) * t0;
        const x1 = a.x + (b.x - a.x) * t1;
        const y1 = a.y + (b.y - a.y) * t1;
        const w = (w0 + w1) * 0.5;
        if (segCount < segments.length) {
          const seg = segments[segCount];
          seg.x0 = x0;
          seg.y0 = y0;
          seg.x1 = x1;
          seg.y1 = y1;
          seg.w = w;
        } else {
          segments.push({ x0, y0, x1, y1, w });
        }
        segCount += 1;
      }
    }
    if (segCount === 0) return;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // 1. 外側発光オーラ層（2パス通常描画でshadowBlur完全置換）
    ctx.strokeStyle = color;
    if (glow) {
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha * 0.25));
      for (let i = 0; i < segCount; i++) {
        const seg = segments[i];
        ctx.lineWidth = Math.max(2.5, seg.w * 1.72);
        ctx.beginPath();
        ctx.moveTo(seg.x0, seg.y0);
        ctx.lineTo(seg.x1, seg.y1);
        ctx.stroke();
      }
    }

    // 2. インク輪郭本体層
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha * 0.92));
    for (let i = 0; i < segCount; i++) {
      const seg = segments[i];
      ctx.lineWidth = Math.max(1.5, seg.w);
      ctx.beginPath();
      ctx.moveTo(seg.x0, seg.y0);
      ctx.lineTo(seg.x1, seg.y1);
      ctx.stroke();
    }

    // 3. 内側白熱コア層
    ctx.strokeStyle = coreColor;
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha * coreAlpha));
    for (let i = 0; i < segCount; i++) {
      const seg = segments[i];
      ctx.lineWidth = Math.max(1.1, seg.w * 0.38);
      ctx.beginPath();
      ctx.moveTo(seg.x0, seg.y0);
      ctx.lineTo(seg.x1, seg.y1);
      ctx.stroke();
    }

    // 4. ペン先終端の穂先先端ドット／シャープチップ
    const tip = screenPts[ptCount - 1];
    const prevTip = screenPts[ptCount - 2];
    const dx = tip.x - prevTip.x;
    const dy = tip.y - prevTip.y;
    const dLen = Math.hypot(dx, dy);
    if (dLen > 0.5) {
      const ux = dx / dLen;
      const uy = dy / dLen;
      const ratio = tip.w / safeFallback;
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha * 0.95));
      ctx.fillStyle = coreColor;
      if (ratio < 0.72) {
        const tipLen = Math.max(4, tip.w * 1.15);
        ctx.beginPath();
        ctx.moveTo(tip.x + ux * tipLen, tip.y + uy * tipLen);
        ctx.lineTo(tip.x - uy * (tip.w * 0.28), tip.y + ux * (tip.w * 0.28));
        ctx.lineTo(tip.x + uy * (tip.w * 0.28), tip.y - ux * (tip.w * 0.28));
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, Math.max(1.6, tip.w * 0.26), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  _drawBrushStroke(
    ctx,
    pts,
    {
      color,
      width,
      glow = false,
      dashed = false,
      endType = "stop",
      taper = false,
      isScreen = false,
      startIndex = 0,
      maxCount = Infinity,
      padX = this.padX,
      padY = this.padY,
      padSize = this.padSize
    } = {}
  ) {
    if (!pts) return;
    const start = Math.max(0, startIndex);
    const end = Math.min(pts.length, start + maxCount);
    const count = end - start;
    if (count < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (dashed) {
      ctx.lineWidth = width;
      ctx.setLineDash([8, 10]);
      ctx.beginPath();
      for (let i = start; i < end; i++) {
        const pt = pts[i];
        const sx = isScreen ? pt.x : padX + pt.x * padSize;
        const sy = isScreen ? pt.y : padY + pt.y * padSize;
        if (i === start) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (glow) {
      const prevAlpha = ctx.globalAlpha ?? 1;
      ctx.globalAlpha = prevAlpha * 0.25;
      ctx.lineWidth = width * 1.65;
      ctx.beginPath();
      for (let i = start; i < end; i++) {
        const pt = pts[i];
        const sx = isScreen ? pt.x : padX + pt.x * padSize;
        const sy = isScreen ? pt.y : padY + pt.y * padSize;
        if (i === start) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.globalAlpha = prevAlpha;
    }

    if (taper && endType === "sweep" && count >= 4) {
      // はらい：終盤に向けて筆先が自然に細くなる表現
      const n = count - 1;
      for (let k = 0; k < n; k++) {
        const u = k / n;
        const wFactor = u < 0.62 ? 1.0 : 1.0 - 0.82 * ((u - 0.62) / 0.38);
        const p0 = pts[start + k];
        const p1 = pts[start + k + 1];
        const x0 = isScreen ? p0.x : padX + p0.x * padSize;
        const y0 = isScreen ? p0.y : padY + p0.y * padSize;
        const x1 = isScreen ? p1.x : padX + p1.x * padSize;
        const y1 = isScreen ? p1.y : padY + p1.y * padSize;
        ctx.lineWidth = Math.max(1.5, width * wFactor);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    } else {
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = start; i < end; i++) {
        const pt = pts[i];
        const sx = isScreen ? pt.x : padX + pt.x * padSize;
        const sy = isScreen ? pt.y : padY + pt.y * padSize;
        if (i === start) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }

    ctx.restore();
  }
}

export class HiraganaBeatGame extends TraceRhythmGame {
  constructor(canvas, opts) {
    super(canvas, { ...opts, mode: "hiragana" });
  }
}

export class KanjiSlashGame extends TraceRhythmGame {
  constructor(canvas, opts) {
    super(canvas, { ...opts, mode: "kanji" });
  }
}
