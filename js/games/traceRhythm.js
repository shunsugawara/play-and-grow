/**
 * Game 4/5: HiraganaBeat & KanjiSlash
 * ひらがな・漢字の「書き順なぞり書き × リズム × モンスター撃退アクション」Canvas エンジン
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX, drawMiniStar } from "../core/particles.js";
import { getTraceRhythmParams } from "../core/dda.js";
import { HIRAGANA_GLYPHS, KANJI_GLYPHS } from "./glyphData.js";
import {
  resamplePolyline,
  advanceTraceProgress,
  evaluateStrokeTrace,
  toPoints
} from "./traceLogic.js";

const TOTAL_CHARS = 4;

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
    this.strokeIndex = 0;
    this.resampledCurrent = [];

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

    // なぞり状態
    this.isDrawing = false;
    this.waitForLift = false;
    this.userPoints = [];
    this.liveProgress = 0;
    this.showFingerDemo = true;
    this.reverseWarningTimer = 0;

    // アクション演出（敵・斬撃・文字クリア）
    this.enemyShake = 0;
    this.enemyDefeated = false;
    this.heroLunge = 0;
    this.slashEffect = null; // { life, maxLife, color, isPerfect }
    this.charClearTimer = 0;

    // レイアウト
    this.arenaH = 148;
    this.padX = 40;
    this.padY = 180;
    this.padSize = 280;

    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);

    this.canvas.addEventListener("pointerdown", this._onPointerDown);
    this.canvas.addEventListener("pointermove", this._onPointerMove);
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
    this.arenaH = Math.max(118, Math.min(164, Math.round(h * 0.25)));
    const availH = h - this.arenaH - 42;
    const availW = w - 32;
    this.padSize = Math.max(210, Math.min(availW, availH, 340));
    this.padX = (w - this.padSize) / 2;
    this.padY = this.arenaH + Math.max(18, (availH - this.padSize) / 2);
  }

  _padToScreen(pt) {
    return {
      x: this.padX + pt.x * this.padSize,
      y: this.padY + pt.y * this.padSize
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
    const eligible = source.filter((g) => g.tier <= this.params.maxTier);
    const pool = (eligible.length >= TOTAL_CHARS ? eligible : source).slice();

    // シャッフルして重複なしで選出
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    // 1文字目は必ずTier 1の描きやすい文字を優先（導入ストレスゼロ）
    const firstTier1Idx = pool.findIndex((g) => g.tier === 1);
    if (firstTier1Idx > 0) {
      [pool[0], pool[firstTier1Idx]] = [pool[firstTier1Idx], pool[0]];
    }
    this.deck = pool.slice(0, TOTAL_CHARS);
  }

  start() {
    this._buildDeck();
    this._loadChar(0);
    this.loop.start();
  }

  destroy() {
    this.destroyed = true;
    this.timers.forEach((id) => clearTimeout(id));
    this.timers.length = 0;
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    this.canvas.removeEventListener("pointermove", this._onPointerMove);
    window.removeEventListener("pointerup", this._onPointerUp);
    window.removeEventListener("pointercancel", this._onPointerUp);
    this.loop.destroy();
  }

  _loadChar(idx) {
    this.charIndex = idx;
    this.params = getTraceRhythmParams(this.storage.getActiveProfile().games[this.gameId].skill);
    this.currentGlyph = this.deck[idx % this.deck.length];
    this.currentStrokes = this.currentGlyph.strokes.map(toPoints);
    this.strokeIndex = 0;
    this.enemyDefeated = false;
    this.charClearTimer = 0;
    this.showFingerDemo = idx === 0;
    this._prepareStroke();
    this._emitProgress();
  }

  _prepareStroke() {
    this.isDrawing = false;
    this.userPoints = [];
    this.liveProgress = 0;
    const raw = this.currentStrokes[this.strokeIndex] || [];
    this.resampledCurrent = resamplePolyline(raw, 22);
    this.strokeStartTime = performance.now();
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
    e.preventDefault();
    this.synth.unlock();
    if (this.done || this.enemyDefeated || this.charClearTimer > 0 || this.waitForLift) return;

    const p = this._screenToPad(e.clientX, e.clientY);
    // パッド付近でタッチされたら描画開始（少し余裕を持たせる）
    if (p.x < -0.15 || p.x > 1.15 || p.y < -0.15 || p.y > 1.15) return;

    try {
      this.canvas.setPointerCapture?.(e.pointerId);
    } catch (_) {}

    this.isDrawing = true;
    this.userPoints = [{ x: p.x, y: p.y }];
    this.liveProgress = advanceTraceProgress(
      this.resampledCurrent,
      { x: p.x, y: p.y },
      0,
      this.params.tolerance
    );

    if (this.liveProgress > 0) {
      this.synth.playTap();
    }
  }

  _handlePointerMove(e) {
    if (!this.isDrawing || this.done || this.enemyDefeated) return;
    e.preventDefault();

    const p = this._screenToPad(e.clientX, e.clientY);
    const prev = this.userPoints[this.userPoints.length - 1];
    if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 0.012) return;

    this.userPoints.push({ x: p.x, y: p.y });
    const nextProg = advanceTraceProgress(
      this.resampledCurrent,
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

    // 終点（92%以上）まで正しく到達した瞬間に気持ちよく自動確定！
    if (this.resampledCurrent.length > 1 && this.liveProgress >= this.resampledCurrent.length - 2) {
      this.isDrawing = false;
      this.waitForLift = true;
      this._resolveStroke();
    }
  }

  _handlePointerUp() {
    this.waitForLift = false;
    if (!this.isDrawing) return;
    this.isDrawing = false;
    this._resolveStroke();
  }

  _resolveStroke() {
    if (this.done || this.enemyDefeated) return;
    const template = this.currentStrokes[this.strokeIndex];
    const beatPhase = this.beatClock % 1;
    const res = evaluateStrokeTrace(template, this.userPoints, {
      tolerance: this.params.tolerance,
      beatPhase
    });

    this.sessionAttempts += 1;
    const reactionMs = performance.now() - this.strokeStartTime;

    if (res.hit) {
      this.sessionHits += 1;
      this.combo += 1;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.showFingerDemo = false;
      this.reverseWarningTimer = 0;

      const isPerfect = res.grade === "perfect";
      this.storage.recordAttempt(this.gameId, {
        success: true,
        reactionMs,
        targetMs: this.params.targetReactionMs
      });

      // アクション発動：味方ダッシュ＆光剣/魔法斬撃が敵へヒット！
      const w = this.loop.width;
      const enemyX = w * 0.74;
      const enemyY = this.arenaH * 0.48;
      this.heroLunge = 1;
      this.enemyShake = 1;
      this.slashEffect = {
        life: 0.34,
        maxLife: 0.34,
        color: isPerfect ? "#fde047" : this.currentGlyph.color,
        isPerfect
      };

      this.loop.triggerHitStop(isPerfect ? 0.045 : 0.03);
      this.fx.burst(enemyX, enemyY, {
        count: isPerfect ? 22 : 14,
        colors: isPerfect ? ["#fde047", "#ffffff", "#38bdf8", "#f472b6"] : [this.currentGlyph.color, "#fde047"],
        speed: isPerfect ? 250 : 185
      });
      this.fx.ring(enemyX, enemyY, {
        color: isPerfect ? "#fde047" : this.currentGlyph.color,
        startR: 16,
        endR: isPerfect ? 96 : 72,
        lineWidth: 5
      });
      this.fx.floatSymbol(
        enemyX,
        enemyY - 26,
        isPerfect ? `★×${this.combo}` : "✦",
        isPerfect ? "#fde047" : "#34d399",
        isPerfect ? 1.25 : 1.0
      );
      this.synth.playSlash(this.combo, isPerfect);

      this.strokeIndex += 1;

      if (this.strokeIndex >= this.currentStrokes.length) {
        // 文字コンプリート！敵を浄化！
        this.enemyDefeated = true;
        this.starsEarned += 1;
        this.charClearTimer = 0.95;
        this.fx.flash(this.currentGlyph.color, 0.16);
        this.fx.burst(this.padX + this.padSize / 2, this.padY + this.padSize / 2, {
          count: 26,
          colors: ["#fde047", "#38bdf8", "#f472b6", "#34d399"],
          speed: 240
        });
        this.synth.playCharClear();
        this._emitProgress();
      } else {
        this._prepareStroke();
        this._emitProgress();
      }
    } else {
      // 優しいミス誘導（逆書き・途中切れ）
      this.combo = 0;
      const ddaRes = this.storage.recordAttempt(this.gameId, {
        success: false,
        reactionMs,
        targetMs: this.params.targetReactionMs
      });

      this.userPoints = [];
      this.liveProgress = 0;
      this.fx.shake(4, 0.13);
      this.synth.playGentleMiss();

      if (res.reason === "reverse" || res.reason === "wrong_start" || (ddaRes && ddaRes.safetyTriggered)) {
        this.reverseWarningTimer = 1.6;
        this.showFingerDemo = true;
      }

      const startScreen = this._padToScreen(this.resampledCurrent[0]);
      this.fx.ring(startScreen.x, startScreen.y, {
        color: "#fde047",
        startR: 10,
        endR: 48,
        lineWidth: 4
      });
      this._emitProgress();
    }
  }

  _update(dt) {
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

    // 2. 書字パッド（なぞり書きフィールド）
    this._renderTracePad(ctx, beatFrac, pulse, tSec);

    this.fx.render(ctx, w, h);
    ctx.restore();
  }

  _renderBattleArena(ctx, w, beatFrac, pulse, tSec) {
    const cy = this.arenaH * 0.44;
    const heroX = w * 0.22 + this.heroLunge * 26;
    const enemyBaseX = w * 0.76;
    const enemyWobble = this.enemyShake > 0 ? Math.sin(this.enemyShake * Math.PI * 6) * 10 : 0;
    const enemyX = enemyBaseX + enemyWobble;
    const bob = Math.sin(tSec * 4.5) * 4;

    // アリーナパネル背景
    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.52)";
    ctx.beginPath();
    ctx.roundRect(14, 8, w - 28, this.arenaH - 12, 22);
    ctx.fill();
    ctx.strokeStyle = `rgba(125, 211, 252, ${(0.22 + pulse * 0.3).toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.stroke();

    // 味方マスコット（🌟ぽぽ＋筆/剣）
    ctx.save();
    ctx.translate(heroX, cy + bob);
    ctx.fillStyle = "rgba(253, 224, 71, 0.2)";
    ctx.beginPath();
    ctx.arc(0, 0, 28 + pulse * 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(-6, -1, 2.8, 0, Math.PI * 2);
    ctx.arc(6, -1, 2.8, 0, Math.PI * 2);
    ctx.fill();
    // 武器アイコン（ひらがな＝魔法筆🖌️ / 漢字＝光剣⚔️）
    ctx.font = "22px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(this.mode === "kanji" ? "⚔️" : "🖌️", 22, -10);
    ctx.restore();

    // 敵モンスター（残り画数＝HP！）
    const totalHP = this.currentStrokes.length;
    const remainHP = Math.max(0, totalHP - this.strokeIndex);

    ctx.save();
    ctx.translate(enemyX, cy - bob);
    if (this.enemyDefeated) {
      // 浄化されてニコニコ＆連想絵文字が飛び出す！
      ctx.font = "44px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(this.currentGlyph.emoji, 0, -2);
    } else {
      // モンスターボディ
      ctx.fillStyle = this.enemyShake > 0.3 ? "#ffffff" : this.currentGlyph.color;
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.arc(0, 0, 32 + pulse * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.fillStyle = this.enemyShake > 0.3 ? "#fca5a5" : "#334155";
      ctx.strokeStyle = this.currentGlyph.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = "26px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(this.currentGlyph.emoji, 0, 1);
    }

    // 敵HPドット（残りの画数を直感表示）
    const hpGap = 14;
    const hpStartX = -((totalHP - 1) * hpGap) / 2;
    for (let i = 0; i < totalHP; i++) {
      ctx.fillStyle = i < remainHP ? "#fb7185" : "rgba(148, 163, 184, 0.28)";
      ctx.beginPath();
      ctx.arc(hpStartX + i * hpGap, 35, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 斬撃／魔法ビームエフェクト
    if (this.slashEffect) {
      const t = 1 - this.slashEffect.life / this.slashEffect.maxLife;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.strokeStyle = this.slashEffect.color;
      ctx.lineWidth = this.slashEffect.isPerfect ? 10 : 6;
      ctx.lineCap = "round";
      ctx.shadowColor = this.slashEffect.color;
      ctx.shadowBlur = 16;

      if (this.mode === "kanji") {
        // 斜め剣閃スラッシュ！
        ctx.beginPath();
        ctx.moveTo(enemyX - 36, cy - 32);
        ctx.lineTo(enemyX + 36, cy + 32);
        ctx.stroke();
      } else {
        // 味方から敵への魔法筆ビーム！
        ctx.beginPath();
        ctx.moveTo(heroX + 20, cy);
        ctx.lineTo(enemyX - 18, cy);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 下段：ビジュアル・リズムビートバー（無音でも拍が見える！）
    const barY = this.arenaH - 18;
    const barMid = w / 2;
    const barHalfW = Math.min(130, w * 0.34);

    ctx.strokeStyle = "rgba(148, 163, 184, 0.3)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(barMid - barHalfW, barY);
    ctx.lineTo(barMid + barHalfW, barY);
    ctx.stroke();

    // 中央のジャストビートターゲットリング
    ctx.strokeStyle = pulse > 0.45 ? "#fde047" : "#38bdf8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(barMid, barY, 9 + pulse * 5, 0, Math.PI * 2);
    ctx.stroke();

    // 左右から中央へ流れ込むビートノーツ
    const offset = (1 - beatFrac) * barHalfW;
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(barMid - offset, barY, 5.5, 0, Math.PI * 2);
    ctx.arc(barMid + offset, barY, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _renderTracePad(ctx, beatFrac, pulse, tSec) {
    const x = this.padX;
    const y = this.padY;
    const size = this.padSize;

    ctx.save();
    // パッド本体（視認性の高い深宇宙ガラスボード）
    ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
    ctx.strokeStyle = this.enemyDefeated
      ? "#fde047"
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

    // 1. まだ書いていない未来の画（全体の形と控えめな書き順番号が見える）
    for (let i = this.strokeIndex + 1; i < this.currentStrokes.length; i++) {
      this._drawPolyline(ctx, this.currentStrokes[i], {
        color: `rgba(148, 163, 184, ${(this.params.guideOpacity * 0.34).toFixed(2)})`,
        width: size * 0.065
      });
      if (!this.params.ghostGuide && this.currentStrokes[i].length > 0) {
        const sp = this._padToScreen(this.currentStrokes[i][0]);
        ctx.save();
        ctx.fillStyle = "rgba(51, 65, 85, 0.85)";
        ctx.strokeStyle = "rgba(148, 163, 184, 0.6)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "900 11px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1), sp.x, sp.y + 0.5);
        ctx.restore();
      }
    }

    // 2. 書き終えた画（光り輝く完成筆跡）
    for (let i = 0; i < this.strokeIndex; i++) {
      this._drawPolyline(ctx, this.currentStrokes[i], {
        color: this.enemyDefeated ? "#fde047" : this.currentGlyph.color,
        width: size * 0.085,
        glow: true
      });
    }

    // 3. 今なぞるべきアクティブ画
    if (!this.enemyDefeated && this.strokeIndex < this.currentStrokes.length) {
      const tpl = this.resampledCurrent;
      const guideAlpha = this.reverseWarningTimer > 0 ? 0.95 : this.params.guideOpacity;

      // お手本ベースライン
      this._drawPolyline(ctx, tpl, {
        color: `rgba(226, 232, 240, ${(guideAlpha * 0.42).toFixed(2)})`,
        width: size * 0.085,
        dashed: this.params.ghostGuide && this.reverseWarningTimer <= 0
      });

      // 書き方向が一目でわかる矢印マーカー（▶）
      this._drawDirectionArrows(ctx, tpl, guideAlpha);

      // なぞり済み進捗（リアルタイムに虹色・黄金に塗られる！）
      if (this.liveProgress > 0) {
        this._drawPolyline(ctx, tpl.slice(0, this.liveProgress + 1), {
          color: "#fde047",
          width: size * 0.09,
          glow: true
        });
      }

      // 始点→終点へ流れる「光のガイド星」（言葉なしで書き方向を誘導！）
      if (!this.isDrawing && tpl.length >= 2) {
        const flowT = (tSec * 0.95) % 1;
        const flowIdx = Math.min(tpl.length - 1, Math.floor(flowT * (tpl.length - 1)));
        const flowPos = this._padToScreen(tpl[flowIdx]);
        ctx.save();
        ctx.fillStyle = "#38bdf8";
        ctx.shadowColor = "#38bdf8";
        ctx.shadowBlur = 12;
        drawMiniStar(ctx, flowPos.x, flowPos.y, 4, 10, 4.5);
        ctx.restore();

        // 初回オンボーディングまたは逆書きミス後の指アイコンデモ
        if (this.showFingerDemo) {
          ctx.save();
          ctx.font = "34px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("👆", flowPos.x + 12, flowPos.y + 22);
          ctx.restore();
        }
      }

      // 始点の「書き順番号バッジ（①②③…）」＋ビート収縮リング
      const startPos = this._padToScreen(tpl[0]);
      const ringR = 18 + (1 - beatFrac) * 18;
      ctx.save();
      ctx.strokeStyle = this.reverseWarningTimer > 0 ? "#fb7185" : "rgba(253, 224, 71, 0.85)";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(startPos.x, startPos.y, ringR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = "#fde047";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(startPos.x, startPos.y, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#0f172a";
      ctx.font = "900 18px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(this.strokeIndex + 1), startPos.x, startPos.y + 1);
      ctx.restore();

      // 終点の小さなターゲット星
      const endPos = this._padToScreen(tpl[tpl.length - 1]);
      ctx.save();
      ctx.fillStyle = "rgba(52, 211, 153, 0.85)";
      drawMiniStar(ctx, endPos.x, endPos.y, 5, 9, 4.5);
      ctx.restore();

      // ユーザーの指トレイル（キラキラ光筆）
      if (this.isDrawing && this.userPoints.length >= 2) {
        this._drawPolyline(ctx, this.userPoints, {
          color: "#38bdf8",
          width: size * 0.05,
          glow: true
        });
      }
    }

    // 右下に小さく文字の読み・絵文字ヒント（漢字・ひらがなの意味定着）
    ctx.save();
    ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
    ctx.beginPath();
    ctx.roundRect(x + 12, y + size - 36, 74, 26, 13);
    ctx.fill();
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "900 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${this.currentGlyph.emoji} ${this.currentGlyph.reading}`, x + 49, y + size - 23);
    ctx.restore();

    ctx.restore();
  }

  _drawDirectionArrows(ctx, tpl, alpha) {
    if (!tpl || tpl.length < 5) return;
    const indices = [Math.floor(tpl.length * 0.38), Math.floor(tpl.length * 0.72)];
    ctx.save();
    ctx.fillStyle = `rgba(125, 211, 252, ${(alpha * 0.78).toFixed(2)})`;
    for (const idx of indices) {
      const p0 = this._padToScreen(tpl[Math.max(0, idx - 1)]);
      const p1 = this._padToScreen(tpl[Math.min(tpl.length - 1, idx + 1)]);
      const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const mid = this._padToScreen(tpl[idx]);
      ctx.save();
      ctx.translate(mid.x, mid.y);
      ctx.rotate(ang);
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

  _drawPolyline(ctx, pts, { color, width, glow = false, dashed = false }) {
    if (!pts || pts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (dashed) ctx.setLineDash([8, 10]);
    if (glow) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 14;
    }
    ctx.beginPath();
    pts.forEach((pt, idx) => {
      const sp = this._padToScreen(pt);
      if (idx === 0) ctx.moveTo(sp.x, sp.y);
      else ctx.lineTo(sp.x, sp.y);
    });
    ctx.stroke();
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
