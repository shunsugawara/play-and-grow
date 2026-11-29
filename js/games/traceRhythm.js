/**
 * Game 4/5: HiraganaBeat & KanjiSlash
 * ひらがな・漢字の「書き順なぞり書き × リズム × モンスター撃退アクション」Canvas エンジン
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX, drawMiniStar } from "../core/particles.js";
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
  toPoints
} from "./traceLogic.js";

const TOTAL_CHARS = 4;
const RECENT_CHAR_HISTORY = {
  hiragana: [],
  kanji: []
};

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

export class TraceRhythmGame {
  constructor(canvas, { mode, storage, synth, onProgress, onComplete }) {
    this.canvas = canvas;
    this.mode = mode === "kanji" ? "kanji" : "hiragana";
    this.gameId = this.mode === "kanji" ? "kanjiSlash" : "hiraganaBeat";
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

    this.charIndex = 0;
    this.deck = [];
    this.currentGlyph = null;
    this.currentStrokes = [];
    this.denseStrokes = [];
    this.resampledStrokes = [];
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
    this.liveProgress = 0;
    this.showFingerDemo = true;
    this.fingerDemoTimer = 0;
    this.guideAnimElapsed = 0;
    this.idleElapsed = 0;
    this.reverseWarningTimer = 0;
    this.startBounceTimer = 0;
    this.nextStrokePulseTimer = 0;
    this.missFeedback = null;
    this.endCompleteFlash = null;

    // 高DDA「心眼（フラッシュ記憶）」フェーズ状態
    this.memoryPhaseTimer = 0;
    this.memoryPhaseMax = 0;
    this.memoryReviewTimer = 0;
    this.memoryReviewDuration = 0.85;

    // アクション演出（敵・斬撃・文字クリア・ボス戦）
    this.enemyShake = 0;
    this.enemyDefeated = false;
    this.heroLunge = 0;
    this.slashEffect = null; // { life, maxLife, color, isPerfect, angle, isBoss }
    this.padSlashes = [];
    this.flyingSlashes = [];
    this.charClearTimer = 0;
    this.bossPurifyStampTimer = 0;

    // レイアウト
    this.arenaH = 132;
    this.modelBarY = 138;
    this.modelBarH = 52;
    this.padX = 40;
    this.padY = 200;
    this.padSize = 280;

    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);

    this.canvas.addEventListener("pointerdown", this._onPointerDown);
    this.canvas.addEventListener("pointermove", this._onPointerMove);
    this.canvas.addEventListener("pointerup", this._onPointerUp);
    this.canvas.addEventListener("pointercancel", this._onPointerUp);
    window.addEventListener("pointerup", this._onPointerUp);
    window.addEventListener("pointercancel", this._onPointerUp);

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
    const isCompactH = h < 420;
    this.arenaH = isCompactH
      ? Math.max(76, Math.min(104, Math.round(h * 0.23)))
      : Math.max(106, Math.min(148, Math.round(h * 0.22)));
    this.modelBarH = isCompactH
      ? Math.max(38, Math.min(46, Math.round(h * 0.12)))
      : Math.max(46, Math.min(58, Math.round(h * 0.088)));
    this.modelBarY = this.arenaH + 6;
    const topUsed = this.modelBarY + this.modelBarH + 8;
    const availH = h - topUsed - (isCompactH ? 10 : 16);
    const availW = w - 32;
    this.padSize = Math.max(isCompactH ? 120 : 200, Math.min(availW, availH, 340));
    this.padX = (w - this.padSize) / 2;
    this.padY = topUsed + Math.max(4, (availH - this.padSize) / 2);
  }

  _padToScreen(pt, padX = this.padX, padY = this.padY, padSize = this.padSize) {
    return {
      x: padX + pt.x * padSize,
      y: padY + pt.y * padSize
    };
  }

  _screenToPad(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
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

  start() {
    if (this.destroyed) return;
    this.storage.resetSessionMissStreak?.(this.gameId);
    this._buildDeck();
    this._loadChar(0);
    this.loop.start();
  }

  destroy() {
    this.destroyed = true;
    this.isDrawing = false;
    this.waitForLift = false;
    this._releasePointer();
    this.synth.stopSpeech?.();
    this.timers.forEach((id) => clearTimeout(id));
    this.timers.length = 0;
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    this.canvas.removeEventListener("pointermove", this._onPointerMove);
    this.canvas.removeEventListener("pointerup", this._onPointerUp);
    this.canvas.removeEventListener("pointercancel", this._onPointerUp);
    window.removeEventListener("pointerup", this._onPointerUp);
    window.removeEventListener("pointercancel", this._onPointerUp);
    this.loop.destroy();
  }

  _loadChar(idx) {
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

    this.strokeIndex = 0;
    this.enemyDefeated = false;
    this.charClearTimer = 0;
    this.bossPurifyStampTimer = 0;
    this.missFeedback = null;
    this.endCompleteFlash = null;
    this.reverseWarningTimer = 0;
    this.startBounceTimer = 0;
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

  _handlePointerDown(e) {
    if (this.destroyed || this.done || this.enemyDefeated || this.charClearTimer > 0) return;
    e.preventDefault();
    this.synth.unlock();
    if (this.activePointerId !== null || this.waitForLift) return;

    const pointerId = e.pointerId ?? 0;
    const p = this._screenToPad(e.clientX, e.clientY);

    // 記憶フラッシュフェーズ中のタップは即座に想起（なぞり）フェーズへ移行可能
    if (this.memoryPhaseTimer > 0) {
      this.memoryPhaseTimer = 0;
      this.strokeStartTime = performance.now();
      this.guideAnimElapsed = 0;
      this.idleElapsed = 0;
      const startPt = this.resampledCurrent[0];
      const nearStart =
        startPt &&
        p.x >= -0.15 && p.x <= 1.15 && p.y >= -0.15 && p.y <= 1.15 &&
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
    if (p.x < -0.15 || p.x > 1.15 || p.y < -0.15 || p.y > 1.15) return;

    this.activePointerId = pointerId;
    try {
      this.canvas.setPointerCapture?.(pointerId);
    } catch (_) {}

    // やり直し誘導中にすぐ描き始めた場合は残像・復習フラッシュを閉じて即リトライを受け付ける
    this.missFeedback = null;
    this.memoryReviewTimer = 0;
    this.isDrawing = true;
    this.drawStartTime = performance.now();
    this.idleElapsed = 0;
    this.userPoints = [{ x: p.x, y: p.y }];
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
    const pointerId = e.pointerId ?? 0;
    if (this.destroyed || !this.isDrawing || this.done || this.enemyDefeated) return;
    if (this.activePointerId === null || pointerId !== this.activePointerId) return;
    e.preventDefault();

    const p = this._screenToPad(e.clientX, e.clientY);
    const prev = this.userPoints[this.userPoints.length - 1];
    if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 0.012) return;

    this.userPoints.push({ x: p.x, y: p.y });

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
      // うっかり触り・極端な短タップはミス扱いせず（コンボ維持・DDA低下なし・画面揺れなし）始点バウンス誘導のみ
      this.userPoints = [];
      this.liveProgress = 0;
      this.guideAnimElapsed = 0;
      this.startBounceTimer = 0.70;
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
    this.showFingerDemo = false;
    this.fingerDemoTimer = 0;
    this.reverseWarningTimer = 0;
    this.startBounceTimer = 0;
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
        timer: 0.42,
        maxTimer: 0.42
      };
      this.fx.ring(endScreen.x, endScreen.y, {
        color: isPerfect ? "#fde047" : "#34d399",
        startR: 10,
        endR: 48,
        lineWidth: 4,
        life: 0.34
      });
      this.fx.burst(endScreen.x, endScreen.y, {
        count: isPerfect ? 14 : 10,
        colors: [isPerfect ? "#fde047" : "#34d399", "#ffffff", slashColor],
        speed: 135,
        size: 4.2,
        gravity: 60
      });

      const midPt = interpolatePolylineAt(this.denseCurrent, 0.5);
      const midScreen = this._padToScreen(midPt);
      this.fx.burst(midScreen.x, midScreen.y, {
        count: 6,
        colors: [slashColor, "#ffffff"],
        speed: 95,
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

    this.loop.triggerHitStop(isPerfect ? 0.048 : 0.032);
    this.fx.burst(enemyX, enemyY, {
      count: (isPerfect ? 22 : 14) + (isBoss ? 8 : 0),
      colors: isPerfect ? ["#fde047", "#ffffff", "#38bdf8", "#f472b6"] : [this.currentGlyph.color, "#fde047"],
      speed: isPerfect ? 260 : 195
    });
    this.fx.ring(enemyX, enemyY, {
      color: slashColor,
      startR: isBoss ? 22 : 16,
      endR: (isPerfect ? 96 : 72) + (isBoss ? 18 : 0),
      lineWidth: isBoss ? 6 : 5
    });
    this.fx.floatSymbol(
      enemyX,
      enemyY - (isBoss ? 34 : 26),
      isPerfect ? `★×${this.combo}` : "✦",
      isPerfect ? "#fde047" : "#34d399",
      isPerfect ? 1.25 : 1.0
    );
    this.synth.playSlash(this.combo, isPerfect);

    this.strokeIndex += 1;

    if (this.strokeIndex >= this.currentStrokes.length) {
      // 文字コンプリート！敵（4文字目はボス）を浄化！
      this.enemyDefeated = true;
      this.waitForLift = false;
      this._releasePointer();
      this.starsEarned += 1;

      if (isBoss) {
        this.charClearTimer = 1.45;
        this.bossPurifyStampTimer = 1.45;
        this.fx.shake(7, 0.28);
        this.fx.flash("#fde047", 0.28);
        this.fx.burst(enemyX, enemyY, {
          count: 38,
          colors: ["#fde047", "#ffffff", "#38bdf8", "#f472b6", "#34d399"],
          speed: 310,
          size: 6.5
        });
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
        this.charClearTimer = 0.95;
        this.fx.flash(this.currentGlyph.color, 0.16);
        this.fx.burst(this.padX + this.padSize / 2, this.padY + this.padSize / 2, {
          count: 26,
          colors: ["#fde047", "#38bdf8", "#f472b6", "#34d399"],
          speed: 240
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
      if (!this.done && !this.enemyDefeated) {
        this.synth.playBeatTick(beatNum % 2 === 0);
      }
    }

    if (this.enemyShake > 0) this.enemyShake = Math.max(0, this.enemyShake - dt * 3.8);
    if (this.heroLunge > 0) this.heroLunge = Math.max(0, this.heroLunge - dt * 4.5);
    if (this.reverseWarningTimer > 0) this.reverseWarningTimer = Math.max(0, this.reverseWarningTimer - dt);
    if (this.startBounceTimer > 0) this.startBounceTimer = Math.max(0, this.startBounceTimer - dt);
    if (this.nextStrokePulseTimer > 0) this.nextStrokePulseTimer = Math.max(0, this.nextStrokePulseTimer - dt);
    if (this.bossPurifyStampTimer > 0) this.bossPurifyStampTimer = Math.max(0, this.bossPurifyStampTimer - dt);

    if (this.memoryPhaseTimer > 0) {
      this.memoryPhaseTimer = Math.max(0, this.memoryPhaseTimer - dt);
      if (this.memoryPhaseTimer === 0) {
        this.strokeStartTime = performance.now();
        this.guideAnimElapsed = 0;
        this.idleElapsed = 0;
      }
    }
    if (this.memoryReviewTimer > 0) {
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

  _render(ctx, w, h, now) {
    const tSec = now / 1000;
    const beatFrac = this.beatClock % 1;
    const pulse = Math.pow(1 - beatFrac, 2);

    // 背景グラデーション（ひらがな＝夕暮れ星座・漢字＝深宇宙侍道場）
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

    ctx.save();
    this.fx.applyShake(ctx);

    // 背景の星
    for (const s of this.bgStars) {
      const a = 0.22 + 0.5 * (0.5 + 0.5 * Math.sin(tSec * 2.2 + s.phase));
      ctx.fillStyle = `rgba(226, 232, 240, ${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 1. 上部アクションアリーナ（味方 vs 敵モンスター ＋ ビジュアルビートバー）
    this._renderBattleArena(ctx, w, beatFrac, pulse, tSec);

    // 2. いま書く文字のお手本バナー（完成形プレビュー＋文字＋よみ＋絵文字＋筆遣いバッジ）
    this._renderModelBanner(ctx);

    // 3. 書字パッド（なぞり書きフィールド）
    this._renderTracePad(ctx, beatFrac, pulse, tSec);

    // 4. パッドから上部アリーナへ向かう飛翔斬撃トレイル
    this._renderFlyingSlashes(ctx);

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
      ctx.fillText("👑 BOSS", 24, 15);
    }

    // 味方マスコット（🌟ぽぽ＋筆/剣）
    ctx.save();
    ctx.translate(heroX, cy + bob);
    ctx.fillStyle = "rgba(253, 224, 71, 0.2)";
    ctx.beginPath();
    ctx.arc(0, 0, 25 + pulse * 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(-5.5, -1, 2.5, 0, Math.PI * 2);
    ctx.arc(5.5, -1, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = "20px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(this.mode === "kanji" ? "⚔️" : "🖌️", 20, -10);
    ctx.restore();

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
      ctx.globalAlpha = alpha;
      ctx.lineCap = "round";
      ctx.shadowColor = se.color;
      ctx.shadowBlur = se.isBoss ? 22 : 16;

      if (this.mode !== "kanji") {
        // ひらがなモード：味方からの魔法筆ビームも併せて飛ばす
        ctx.strokeStyle = se.color;
        ctx.lineWidth = se.isPerfect ? 7 : 5;
        ctx.beginPath();
        ctx.moveTo(heroX + 20, cy);
        ctx.lineTo(enemyX - 18, slashY);
        ctx.stroke();
      }

      ctx.translate(enemyX, slashY);
      ctx.rotate(se.angle || 0);

      // 外側光刃クレセント
      ctx.strokeStyle = se.color;
      ctx.lineWidth = (se.isPerfect ? 11 : 7.5) * (1 - t * 0.45);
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
      ctx.globalAlpha = alpha;
      ctx.lineCap = "round";
      ctx.shadowColor = fs.color;
      ctx.shadowBlur = 14;

      ctx.strokeStyle = fs.color;
      ctx.lineWidth = fs.isPerfect ? 7.5 : 5.5;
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
    const isFlashPhase = Boolean(this.params.ghostGuide && this.memoryPhaseTimer > 0);
    const isReviewPhase = Boolean(this.params.ghostGuide && this.memoryReviewTimer > 0);

    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
    ctx.strokeStyle = concealed ? "rgba(167, 139, 250, 0.55)" : "rgba(148, 163, 184, 0.35)";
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
        const done = i < this.strokeIndex || this.enemyDefeated;
        const isActive = i === this.strokeIndex && !this.enemyDefeated;
        this._drawBrushStroke(ctx, this.denseStrokes[i], {
          color: done ? this.currentGlyph.color : isActive ? "#fde047" : "rgba(226, 232, 240, 0.45)",
          width: Math.max(2.4, boxSize * 0.095),
          endType: getStrokeEndType(this.currentGlyph, i),
          taper: true,
          padX: boxX + 2,
          padY: boxY + 2,
          padSize: boxSize - 4
        });
      }
    }

    // 中央：文字（記憶想起中は伏せる）＋絵文字＋よみ
    const textX = boxX + boxSize + 8;
    const cy = by + bh / 2;
    const displayChar = concealed ? "？" : this.currentGlyph.char;
    const assocLabel = this.currentGlyph.word || this.currentGlyph.reading;
    const subText = `${this.currentGlyph.emoji} ${assocLabel}`;

    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = concealed ? "#c4b5fd" : "#ffffff";
    ctx.font = `900 ${Math.round(bh * 0.48)}px system-ui, sans-serif`;
    ctx.fillText(displayChar, textX, cy + 1);

    const charW = ctx.measureText(displayChar).width;

    // 右：画数＋筆遣い（とめ・はね・はらい）／記憶フェーズピル
    const total = this.currentStrokes.length;
    const curNum = Math.min(this.strokeIndex + 1, total);
    const meta = END_TYPE_META[this.currentEndType] || END_TYPE_META.stop;
    const pillW = Math.min(116, Math.max(78, Math.round(bw * 0.36)));
    const pillH = bh - 14;
    const pillX = bx + bw - pillW - 6;
    const pillY = by + 7;

    const subX = textX + charW + 6;
    const maxSubW = Math.max(24, pillX - subX - 6);
    ctx.font = `800 ${Math.round(bh * 0.32)}px system-ui, sans-serif`;
    ctx.fillStyle = "#e2e8f0";
    ctx.fillText(subText, subX, cy + 1, maxSubW);

    let pillBorder = meta.color;
    let pillTextColor = meta.color;
    let pillLabel = `${curNum}/${total} ${meta.icon}${meta.label}`;
    if (this.enemyDefeated) {
      pillBorder = "#fde047";
      pillTextColor = "#fde047";
      pillLabel = this._isBossChar() ? "👑 じょうか！" : "✨ クリア！";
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

  _renderTracePad(ctx, beatFrac, pulse, tSec) {
    const x = this.padX;
    const y = this.padY;
    const size = this.padSize;
    const isFlashPhase = Boolean(this.params.ghostGuide && this.memoryPhaseTimer > 0 && !this.enemyDefeated);
    const isReviewFlash = Boolean(this.params.ghostGuide && this.memoryReviewTimer > 0 && !this.enemyDefeated);
    const concealed = this._isMemoryConcealed();

    ctx.save();
    // パッド本体（視認性の高い深宇宙ガラスボード）
    ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
    ctx.strokeStyle = this.enemyDefeated
      ? "#fde047"
      : concealed
        ? `rgba(167, 139, 250, ${(0.45 + pulse * 0.35).toFixed(2)})`
        : `rgba(125, 211, 252, ${(0.42 + pulse * 0.35).toFixed(2)})`;
    ctx.lineWidth = this.enemyDefeated ? 5 : 3.5;
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, 28);
    ctx.fill();
    ctx.stroke();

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

    if (isFlashPhase) {
      this._renderMemoryFlashPad(ctx, size, beatFrac, tSec);
      ctx.restore();
      return;
    }

    // 0. 完成文字全体の薄透かしシルエット（記憶モードの想起中・復習時は隠す）
    if (!concealed && !isReviewFlash) {
      for (let i = 0; i < this.denseStrokes.length; i++) {
        this._drawBrushStroke(ctx, this.denseStrokes[i], {
          color: "rgba(226, 232, 240, 0.085)",
          width: size * 0.08,
          endType: getStrokeEndType(this.currentGlyph, i),
          taper: true
        });
      }
    }

    // 1. まだ書いていない未来の画（番号バッジは「次の1画」のみ表示。始点共有時は中腹へ退避）
    if (!concealed && !isReviewFlash) {
      const activeStart = this.resampledCurrent[0] || this.denseCurrent[0] || null;
      for (let i = this.strokeIndex + 1; i < this.denseStrokes.length; i++) {
        this._drawBrushStroke(ctx, this.denseStrokes[i], {
          color: `rgba(148, 163, 184, ${(this.params.guideOpacity * 0.30).toFixed(2)})`,
          width: size * 0.06,
          endType: getStrokeEndType(this.currentGlyph, i),
          taper: true
        });
      }

      if (!this.params.ghostGuide && this.strokeIndex + 1 < this.denseStrokes.length) {
        const nextIdx = this.strokeIndex + 1;
        const nextDense = this.denseStrokes[nextIdx];
        const badgePt = getNextStrokeBadgePoint(activeStart, nextDense);
        if (badgePt) {
          const sp = this._padToScreen(badgePt);
          const nextEnd = this._padToScreen(nextDense[nextDense.length - 1]);
          const nextScale = computeBadgeScale(this._padToScreen(nextDense[0]), nextEnd);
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

    // 2. 書き終えた画（光り輝く完成筆跡・とめ/はね/はらい反映）
    for (let i = 0; i < this.strokeIndex; i++) {
      this._drawBrushStroke(ctx, this.denseStrokes[i], {
        color: this.enemyDefeated ? "#fde047" : this.currentGlyph.color,
        width: size * 0.085,
        glow: true,
        endType: getStrokeEndType(this.currentGlyph, i),
        taper: true
      });
    }

    // 3. 今なぞるべきアクティブ画
    if (!this.enemyDefeated && this.strokeIndex < this.currentStrokes.length) {
      const tpl = this.resampledCurrent;
      const denseTpl = this.denseCurrent;
      const startPos = this._padToScreen(tpl[0]);
      const endPos = this._padToScreen(tpl[tpl.length - 1]);
      const badgeScale = computeBadgeScale(startPos, endPos);

      if (!concealed) {
        const guideAlpha = (this.reverseWarningTimer > 0 || isReviewFlash) ? 0.95 : this.params.guideOpacity;

        // 既筆画と重なる交差点で進路が埋もれないよう下地アウトライン（#0f172a）を敷く
        this._drawBrushStroke(ctx, denseTpl, {
          color: "rgba(15, 23, 42, 0.90)",
          width: size * 0.125,
          endType: this.currentEndType,
          taper: true
        });

        // お手本ベースライン（曲線補間＋はらい先細り）
        this._drawBrushStroke(ctx, denseTpl, {
          color: isReviewFlash
            ? `rgba(56, 189, 248, ${(0.72 + 0.25 * Math.abs(Math.sin(tSec * 14))).toFixed(2)})`
            : `rgba(226, 232, 240, ${(guideAlpha * 0.50).toFixed(2)})`,
          width: size * 0.085,
          endType: this.currentEndType,
          taper: true
        });

        // 折れ点マーカー（内積閾値 <= 0.12 の「折れ」を明確表示）
        const corners = extractStrokeCorners(this.currentStrokes[this.strokeIndex]);
        for (const cPt of corners) {
          const cp = this._padToScreen(cPt);
          const cr = 4.6 * badgeScale;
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

        // 書き方向が一目でわかる矢印マーカー（▶）
        this._drawDirectionArrows(ctx, tpl, guideAlpha, badgeScale);
      }

      // ミス原因別の視覚フィードバック残像（0.7秒間「どこまで合っていたか・あとどこ」を表示）
      if (this.missFeedback && this.missFeedback.tpl === tpl) {
        this._renderMissFeedback(ctx, size, tSec);
      }

      // なぞり済み進捗（記憶モード想起中は完成線を出さずユーザー軌跡で描く）
      if (!concealed && this.liveProgress > 0 && denseTpl.length >= 2) {
        const frac = this.liveProgress / Math.max(1, tpl.length - 1);
        const sliceCount = Math.max(2, Math.round(frac * (denseTpl.length - 1)) + 1);
        this._drawBrushStroke(ctx, denseTpl.slice(0, sliceCount), {
          color: "#fde047",
          width: size * 0.09,
          glow: true,
          endType: this.liveProgress >= tpl.length - 2 ? this.currentEndType : "stop",
          taper: this.liveProgress >= tpl.length - 2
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
          ctx.shadowColor = "#fde047";
          ctx.shadowBlur = 14;
          drawMiniStar(ctx, flashPos.x, flashPos.y, 4, 11, 5);
          if (this.showFingerDemo) {
            ctx.shadowBlur = 0;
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

      // ユーザーの指トレイル（キラキラ光筆）
      if (this.isDrawing && this.userPoints.length >= 2) {
        this._drawBrushStroke(ctx, this.userPoints, {
          color: concealed ? "#a78bfa" : "#38bdf8",
          width: size * 0.048,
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

    // ボス撃破時の浄化スタンプ演出
    if (this.enemyDefeated && this._isBossChar() && this.bossPurifyStampTimer > 0) {
      this._renderBossPurifyStamp(ctx, size, tSec);
    }

    ctx.restore();
  }

  _renderMemoryFlashPad(ctx, size, beatFrac, tSec) {
    const total = this.currentStrokes.length;
    const elapsed = Math.max(0, this.memoryPhaseMax - this.memoryPhaseTimer);
    const slice = this.memoryPhaseMax / Math.max(1, total);
    const activeFlashIdx = Math.min(total - 1, Math.floor(elapsed / slice));
    const localU = Math.max(0, Math.min(1, (elapsed - activeFlashIdx * slice) / slice));

    // 上端カウントダウンバー
    const barW = size - 48;
    const remainRatio = Math.max(0, Math.min(1, this.memoryPhaseTimer / Math.max(0.1, this.memoryPhaseMax)));
    ctx.save();
    ctx.fillStyle = "rgba(30, 41, 59, 0.85)";
    ctx.beginPath();
    ctx.roundRect(this.padX + 24, this.padY + 10, barW, 6, 3);
    ctx.fill();
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.roundRect(this.padX + 24, this.padY + 10, barW * remainRatio, 6, 3);
    ctx.fill();
    ctx.restore();

    for (let i = 0; i < total; i++) {
      const dense = this.denseStrokes[i];
      const tpl = this.resampledStrokes[i];
      if (!dense || dense.length < 2) continue;
      const endType = getStrokeEndType(this.currentGlyph, i);
      const sp = this._padToScreen(dense[0]);
      const ep = this._padToScreen(dense[dense.length - 1]);
      const bScale = computeBadgeScale(sp, ep);

      if (i < activeFlashIdx) {
        this._drawBrushStroke(ctx, dense, {
          color: this.currentGlyph.color,
          width: size * 0.082,
          glow: true,
          endType,
          taper: true
        });
      } else if (i === activeFlashIdx) {
        this._drawBrushStroke(ctx, dense, {
          color: "rgba(15, 23, 42, 0.85)",
          width: size * 0.12,
          endType,
          taper: true
        });
        this._drawBrushStroke(ctx, dense, {
          color: "rgba(226, 232, 240, 0.35)",
          width: size * 0.08,
          endType,
          taper: true
        });
        const sliceCount = Math.max(2, Math.round(localU * (dense.length - 1)) + 1);
        this._drawBrushStroke(ctx, dense.slice(0, sliceCount), {
          color: "#fde047",
          width: size * 0.09,
          glow: true,
          endType: localU > 0.85 ? endType : "stop",
          taper: localU > 0.85
        });
        const head = this._padToScreen(interpolatePolylineAt(dense, localU));
        ctx.save();
        ctx.fillStyle = "#ffffff";
        ctx.shadowColor = "#fde047";
        ctx.shadowBlur = 14;
        drawMiniStar(ctx, head.x, head.y, 4, 11, 5);
        ctx.restore();
      } else {
        this._drawBrushStroke(ctx, dense, {
          color: "rgba(148, 163, 184, 0.28)",
          width: size * 0.065,
          endType,
          taper: true
        });
      }

      // フラッシュ中に順番番号バッジを重ならない位置へ表示
      const prevStart = i > 0 ? this.denseStrokes[i - 1][0] : null;
      const badgePt = i > 0 ? getNextStrokeBadgePoint(prevStart, dense) : dense[0];
      if (badgePt) {
        const bp = this._padToScreen(badgePt);
        const r = (i === activeFlashIdx ? 13 : 10) * bScale;
        ctx.save();
        ctx.fillStyle = i === activeFlashIdx ? "#fde047" : "rgba(30, 41, 59, 0.9)";
        ctx.strokeStyle = i === activeFlashIdx ? "#0f172a" : "rgba(226, 232, 240, 0.55)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = i === activeFlashIdx ? "#0f172a" : "#e2e8f0";
        ctx.font = `900 ${Math.round((i === activeFlashIdx ? 13 : 10) * bScale)}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1), bp.x, bp.y + 0.5);
        ctx.restore();
      }

      if (i === activeFlashIdx && tpl) {
        this._drawDirectionArrows(ctx, tpl, 0.85, bScale);
      }
    }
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

  _renderBossPurifyStamp(ctx, size, tSec) {
    const cx = this.padX + size / 2;
    const cy = this.padY + size / 2;
    const elapsed = 1.45 - this.bossPurifyStampTimer;
    const pop = Math.min(1, elapsed / 0.22);
    const scale = pop < 1 ? 0.5 + 0.68 * Math.sin(pop * Math.PI * 0.65) : 1.0;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    ctx.save();
    ctx.rotate(tSec * 1.1);
    ctx.fillStyle = "rgba(253, 224, 71, 0.24)";
    drawMiniStar(ctx, 0, 0, 10, size * 0.34, size * 0.18);
    ctx.restore();

    ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = "#34d399";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.185, 0, Math.PI * 2);
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `${Math.round(size * 0.13)}px system-ui, sans-serif`;
    ctx.fillText("💮", 0, -size * 0.045);

    ctx.fillStyle = "#fde047";
    ctx.font = `900 ${Math.round(size * 0.075)}px system-ui, sans-serif`;
    ctx.fillText("じょうか！", 0, size * 0.075);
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
    ctx.fillStyle = isHoldingEnd ? END_TYPE_META[this.currentEndType].color : "#38bdf8";
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 12;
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

    // ユーザーの直前軌跡を薄く残す
    if (fb.userPoints.length >= 2) {
      this._drawBrushStroke(ctx, fb.userPoints, {
        color:
          fb.reason === "incomplete"
            ? `rgba(125, 211, 252, ${(0.38 * fade).toFixed(2)})`
            : `rgba(251, 113, 133, ${(0.48 * fade).toFixed(2)})`,
        width: size * 0.042
      });
    }

    if (fb.reason === "incomplete" && fb.denseTpl.length >= 2) {
      const frac = fb.liveProgress / Math.max(1, fb.tpl.length - 1);
      const splitIdx = Math.max(1, Math.min(fb.denseTpl.length - 2, Math.round(frac * (fb.denseTpl.length - 1))));
      // なぞれた範囲（金色で称える）
      if (splitIdx >= 1) {
        this._drawBrushStroke(ctx, fb.denseTpl.slice(0, splitIdx + 1), {
          color: `rgba(253, 224, 71, ${(0.9 * fade).toFixed(2)})`,
          width: size * 0.088,
          glow: true
        });
      }
      // 足りなかった残りルート（点滅ガイド＋終点拡大リング）
      const blink = 0.45 + 0.55 * Math.abs(Math.sin(tSec * 12));
      this._drawBrushStroke(ctx, fb.denseTpl.slice(splitIdx), {
        color: `rgba(56, 189, 248, ${(blink * fade).toFixed(2)})`,
        width: size * 0.078,
        dashed: true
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
      // 間違えた始点に優しいコーラル波紋を出して①との違いを明示
      const wrongPos = this._padToScreen(fb.userPoints[0]);
      ctx.save();
      ctx.strokeStyle = `rgba(251, 113, 133, ${(0.85 * fade).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(wrongPos.x, wrongPos.y, 16, 0, Math.PI * 2);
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
    ctx.strokeStyle = meta.color;
    ctx.fillStyle = "rgba(15, 23, 42, 0.36)";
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

  _drawDirectionArrows(ctx, tpl, alpha, badgeScale = 1) {
    if (!tpl || tpl.length < 5) return;
    const indices = badgeScale < 0.82
      ? [Math.floor(tpl.length * 0.55)]
      : [Math.floor(tpl.length * 0.38), Math.floor(tpl.length * 0.72)];
    ctx.save();
    ctx.fillStyle = `rgba(125, 211, 252, ${(alpha * 0.82).toFixed(2)})`;
    for (const idx of indices) {
      const p0 = this._padToScreen(tpl[Math.max(0, idx - 1)]);
      const p1 = this._padToScreen(tpl[Math.min(tpl.length - 1, idx + 1)]);
      const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const mid = this._padToScreen(tpl[idx]);
      ctx.save();
      ctx.translate(mid.x, mid.y);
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
      padX = this.padX,
      padY = this.padY,
      padSize = this.padSize
    }
  ) {
    if (!pts || pts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (dashed) {
      ctx.lineWidth = width;
      ctx.setLineDash([8, 10]);
      ctx.beginPath();
      pts.forEach((pt, idx) => {
        const sp = this._padToScreen(pt, padX, padY, padSize);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (glow) {
      ctx.save();
      ctx.lineWidth = width * 0.95;
      ctx.shadowColor = color;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      pts.forEach((pt, idx) => {
        const sp = this._padToScreen(pt, padX, padY, padSize);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      ctx.stroke();
      ctx.restore();
    }

    if (taper && endType === "sweep" && pts.length >= 4) {
      // はらい：終盤に向けて筆先が自然に細くなる表現
      const n = pts.length - 1;
      for (let i = 0; i < n; i++) {
        const u = i / n;
        const wFactor = u < 0.62 ? 1.0 : 1.0 - 0.82 * ((u - 0.62) / 0.38);
        const p0 = this._padToScreen(pts[i], padX, padY, padSize);
        const p1 = this._padToScreen(pts[i + 1], padX, padY, padSize);
        ctx.lineWidth = Math.max(1.5, width * wFactor);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
    } else {
      ctx.lineWidth = width;
      ctx.beginPath();
      pts.forEach((pt, idx) => {
        const sp = this._padToScreen(pt, padX, padY, padSize);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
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
