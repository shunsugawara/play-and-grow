/**
 * Game 7: NumBeam（かずの びーむ！）60fps Canvas アクションエンジン
 * 5歳向けサブタイジング、7歳向け10の補数・くり上がり（さくらんぼ二段階＆合体一撃）・
 * くり下がり（減加法）を「光る数字オーブの合体＆レーザー発射」で体感するノンバーバルUI。
 */
import { GameLoop } from "../core/gameLoop.js";
import { JuiceFX, drawMiniStar } from "../core/particles.js";
import { getNumBeamParams } from "../core/dda.js";
import {
  NUMBEAM_MODES,
  NUMBEAM_ORB_MAX_VALUE,
  NUMBEAM_SESSION_WAVES,
  NUMBEAM_TIMING,
  getSubitizeDotLayout,
  generateNumBeamWave,
  mergeOrbs,
  evaluateBeamShot,
  computeNumBeamAssist,
  computeNumBeamStars
} from "./numBeamLogic.js";

const ORB_PALETTE = [
  { fill: "#38bdf8", stroke: "#bae6fd", glow: "rgba(56, 189, 248, 0.45)", core: "#0284c7" },
  { fill: "#34d399", stroke: "#a7f3d0", glow: "rgba(52, 211, 153, 0.45)", core: "#059669" },
  { fill: "#a78bfa", stroke: "#ddd6fe", glow: "rgba(167, 139, 250, 0.45)", core: "#7c3aed" },
  { fill: "#fb923c", stroke: "#fed7aa", glow: "rgba(251, 146, 60, 0.45)", core: "#ea580c" },
  { fill: "#f472b6", stroke: "#fbcfe8", glow: "rgba(244, 114, 182, 0.45)", core: "#db2777" },
  { fill: "#2dd4bf", stroke: "#99f6e4", glow: "rgba(45, 212, 191, 0.45)", core: "#0d9488" }
];

const MERGED_PALETTE = {
  fill: "#fde047",
  stroke: "#fef9c3",
  glow: "rgba(253, 224, 71, 0.65)",
  core: "#ca8a04"
};

const TAP_MAX_DIST = 14;
const LONG_PRESS_SPLIT_SEC = 0.55;
const WAVE_CLEAR_DURATION = 0.58;

export class NumBeamGame {
  constructor(canvas, { storage, synth, onProgress, onComplete } = {}) {
    this.canvas = canvas;
    this.storage = storage;
    this.synth = synth;
    this.onProgress = onProgress || null;
    this.onComplete = onComplete || null;

    this.fx = new JuiceFX();
    this.bgStars = this._createBgStars(52);
    this.destroyed = false;

    // セッション進捗
    this.waveIndex = 0;
    this.firstTryClears = 0;
    this.hadMissInWave = false;
    this.sessionHits = 0;
    this.sessionAttempts = 0;
    this.combo = 0;
    this.bestCombo = 0;

    // フェーズ: "play" | "waveClear" | "done"
    this.phase = "play";
    this.phaseTimer = 0;

    const initialSkill = this.storage?.getActiveProfile?.()?.games?.numBeam?.skill ?? 1.5;
    this.params = getNumBeamParams(initialSkill);

    // 現在のウェーブと手元オーブ
    this.wave = null;
    this.prevTarget = null;
    this.prevBase = null;
    this.prevAddend = null;
    this.handOrbs = [];
    this._orbSeq = 1;

    // 星雲ブロック座標・アニメーション
    this.block = {
      x: 0,
      y: 24,
      w: 280,
      h: 120,
      hitFlash: 0,
      shakeT: 0,
      pushBackT: 0,
      clearScale: 1
    };

    // 発射中のレーザービーム & 戻りバウンスオーブ
    this.activeBeam = null;
    this.bouncingOrbs = [];
    this.beamTrailGlow = 0;

    // 演出タイマー
    this.step10Timer = 0;
    this.overshootTimer = 0;
    this.overshootHintValue = 0;
    this.waveStartTime = 0;

    // 段階アシスト・初回指ガイド
    this.isFirstEverStep = false;
    this.idleTimer = 0;
    this.consecutiveMisses = 0;
    this.safetyTriggered = false;
    this.assistState = { showPulseHint: false, showHandGuide: false, showTenFrameAssist: false };

    // マルチタッチ隔離ポインター＆ドラッグ合体状態
    this.activePointerId = null;
    this.dragOrbId = null;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.dragCurrentX = 0;
    this.dragCurrentY = 0;
    this.dragMovedDist = 0;
    this.dragHoldTimer = 0;
    this.mergeCandidateId = null;
    this.dragDidLongSplit = false;

    // レスポンシブレイアウト値
    this.isCompactH = false;
    this.orbRadius = 28;
    this.dockY = 520;
    this.launchLineY = 460;
    this.blockStartY = 24;
    this.blockLimitY = 390;
    this.blockW = 280;
    this.blockH = 120;

    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onPointerCancel = this._handlePointerCancel.bind(this);

    this.canvas.addEventListener("pointerdown", this._onPointerDown);
    this.canvas.addEventListener("pointermove", this._onPointerMove);
    this.canvas.addEventListener("pointerup", this._onPointerUp);
    this.canvas.addEventListener("pointercancel", this._onPointerCancel);
    if (typeof window !== "undefined" && window.addEventListener) {
      window.addEventListener("pointerup", this._onPointerUp);
      window.addEventListener("pointercancel", this._onPointerCancel);
    }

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
        r: 0.7 + Math.random() * 1.7,
        phase: Math.random() * Math.PI * 2,
        speed: 0.9 + Math.random() * 1.8
      });
    }
    return arr;
  }

  _isTwoTenFrameMode(mode = this.wave?.mode) {
    return mode === NUMBEAM_MODES.CARRY_ADD || mode === NUMBEAM_MODES.BORROW_SUB;
  }

  _computeLayout(w, h) {
    const safeW = Math.max(200, w || 375);
    const safeH = Math.max(200, h || 600);
    this.isCompactH = safeH < 420;

    const orbCount = Math.max(3, this.handOrbs.length || this.params.orbCount || 4);
    const maxRadiusByW = Math.floor((safeW - 24 - Math.max(0, orbCount - 1) * 8) / (orbCount * 2));
    const preferredR = this.isCompactH ? 25 : 31;
    // 最小タッチ径 48px (半径 24px) を常に保証
    this.orbRadius = Math.max(24, Math.min(preferredR, Math.max(24, maxRadiusByW)));

    const bottomPad = this.isCompactH ? 10 : 20;
    this.dockY = safeH - this.orbRadius - bottomPad;
    const dockTop = this.dockY - this.orbRadius;

    // 発射ラインと星雲ブロック下降下限（横向き狭高315pxでもオーブと一切重ならない）
    this.launchLineY = dockTop - (this.isCompactH ? 12 : 24);
    this.blockStartY = this.isCompactH ? 10 : 28;

    const isTwoFrame = this._isTwoTenFrameMode();
    const maxBlockSpace = Math.max(88, this.launchLineY - this.blockStartY - (this.isCompactH ? 16 : 36));
    if (this.isCompactH) {
      this.blockH = Math.min(maxBlockSpace, isTwoFrame ? 124 : 96);
    } else {
      this.blockH = Math.min(maxBlockSpace, isTwoFrame ? 182 : 132);
    }
    this.blockW = Math.min(safeW - 28, this.isCompactH ? 336 : 348);

    const beamClearance = this.isCompactH ? 14 : 30;
    this.blockLimitY = Math.max(this.blockStartY + this.blockH, this.launchLineY - beamClearance);

    this.block.w = this.blockW;
    this.block.h = this.blockH;
    this.block.x = (safeW - this.blockW) / 2;
    const maxTop = Math.max(this.blockStartY, this.blockLimitY - this.blockH);
    this.block.y = Math.max(this.blockStartY, Math.min(this.block.y, maxTop));

    this._layoutHandOrbs(safeW);
  }

  _layoutHandOrbs(w = this.loop?.width || 375) {
    const n = this.handOrbs.length;
    if (n === 0) return;

    const sideMargin = Math.max(12, Math.min(24, w * 0.04));
    const usableW = Math.max(this.orbRadius * 2, w - sideMargin * 2);
    const maxSpan = n > 1 ? (usableW - this.orbRadius * 2) / (n - 1) : 0;
    const idealSpacing = this.orbRadius * 2 + (this.isCompactH ? 12 : 16);
    const spacing = n > 1 ? Math.min(idealSpacing, Math.max(this.orbRadius * 2 + 2, maxSpan)) : 0;
    const totalW = spacing * (n - 1);
    const startX = (w - totalW) / 2;

    for (let i = 0; i < n; i++) {
      const orb = this.handOrbs[i];
      const hx = Math.max(this.orbRadius + 4, Math.min(w - this.orbRadius - 4, startX + i * spacing));
      const hy = this.dockY;
      orb.homeX = hx;
      orb.homeY = hy;
      orb.radius = this.orbRadius;
      if (orb.id !== this.dragOrbId) {
        if (!orb._positioned) {
          orb.x = hx;
          orb.y = hy;
          orb._positioned = true;
        } else if (Math.abs(orb.x - hx) > 120 || Math.abs(orb.y - hy) > 120) {
          // 画面回転等の大きなリサイズ時は即座に画面内へ追従
          orb.x = hx;
          orb.y = hy;
        }
      }
    }
  }

  start() {
    if (this.destroyed) return;
    this.storage?.resetSessionMissStreak?.("numBeam");
    this.waveIndex = 0;
    this.firstTryClears = 0;
    this.sessionHits = 0;
    this.sessionAttempts = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.prevTarget = null;
    this.prevBase = null;
    this.prevAddend = null;
    this._startWave();
    this.loop.start();
  }

  destroy() {
    this.destroyed = true;
    if (this.activePointerId !== null) {
      this._releasePointer(this.activePointerId);
    } else {
      this._resetDragState();
    }
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    this.canvas.removeEventListener("pointermove", this._onPointerMove);
    this.canvas.removeEventListener("pointerup", this._onPointerUp);
    this.canvas.removeEventListener("pointercancel", this._onPointerCancel);
    if (typeof window !== "undefined" && window.removeEventListener) {
      window.removeEventListener("pointerup", this._onPointerUp);
      window.removeEventListener("pointercancel", this._onPointerCancel);
    }
    this.loop.destroy();
  }

  _createVisualOrb(rawOrb, paletteIndex) {
    const val = Math.round(Number(rawOrb.value) || 1);
    const parts = Array.isArray(rawOrb.parts) && rawOrb.parts.length > 0 ? [...rawOrb.parts] : [val];
    const isMerged = Boolean(rawOrb.isMerged || parts.length > 1);
    return {
      id: rawOrb.id || `nb_orb_${this._orbSeq++}`,
      value: val,
      parts,
      isMerged,
      dots: Array.isArray(rawOrb.dots) ? rawOrb.dots : (val <= 10 ? getSubitizeDotLayout(val) : []),
      paletteIndex: paletteIndex % ORB_PALETTE.length,
      x: 0,
      y: 0,
      homeX: 0,
      homeY: 0,
      radius: this.orbRadius,
      scale: 0.2,
      popAnim: 1,
      _positioned: false
    };
  }

  _startWave() {
    const stats = this.storage?.getActiveProfile?.()?.games?.numBeam;
    const skill = stats?.skill ?? this.params.skill ?? 1.5;
    const plays = stats?.plays ?? 0;

    this.params = getNumBeamParams(skill);
    const isFirstEver = this.waveIndex === 0 && plays === 0;

    this.wave = generateNumBeamWave(
      this.params,
      {
        isOnboarding: isFirstEver,
        prevTarget: this.prevTarget,
        prevBase: this.prevBase,
        prevAddend: this.prevAddend
      },
      Math.random
    );

    this.prevTarget = this.wave.target;
    this.prevBase = this.wave.base;
    this.prevAddend = this.wave.addend;

    this.handOrbs = this.wave.handOrbs.map((raw, idx) => this._createVisualOrb(raw, idx));
    this.phase = "play";
    this.phaseTimer = 0;
    this.hadMissInWave = false;
    this.activeBeam = null;
    this.bouncingOrbs = [];
    this.step10Timer = 0;
    this.overshootTimer = 0;
    this.overshootHintValue = 0;
    this.waveStartTime = performance.now();

    this.isFirstEverStep = isFirstEver;
    this.idleTimer = 0;
    this.consecutiveMisses = 0;
    this.safetyTriggered = false;
    this.assistState = computeNumBeamAssist({
      isFirstEver: this.isFirstEverStep,
      idleSec: 0,
      consecutiveMisses: 0,
      safetyTriggered: false
    });

    this._resetDragState();
    this._computeLayout(this.loop.width, this.loop.height);
    this.block.y = this.blockStartY;
    this.block.hitFlash = 0;
    this.block.shakeT = 0;
    this.block.pushBackT = 0;
    this.block.clearScale = 1;
    // 新規オーブを初期位置に確定
    for (const orb of this.handOrbs) {
      orb.x = orb.homeX;
      orb.y = orb.homeY;
      orb._positioned = true;
    }

    this._emitProgress();
  }

  _emitProgress() {
    if (this.onProgress) {
      const skill = this.storage?.getActiveProfile?.()?.games?.numBeam?.skill ?? this.params.skill;
      this.onProgress({
        current: this.waveIndex,
        total: NUMBEAM_SESSION_WAVES,
        combo: this.combo,
        skill
      });
    }
  }

  _getCurrentNeeded() {
    if (!this.wave) return 0;
    const isBorrow = this.wave.mode === NUMBEAM_MODES.BORROW_SUB;
    const goal = isBorrow ? this.wave.answerValue : this.wave.target;
    return Math.max(0, goal - this.wave.charged);
  }

  /**
   * 現在の手元オーブ（＋戻りバウンス中オーブ）の部分和で現在 needed を構成できるかを判定する。
   * CARRY_ADD で単発合体済み [b] が存在する場合も正しく可解と判定する。
   */
  _isHandSolvableForCurrentState(orbs = this.handOrbs) {
    const needed = this._getCurrentNeeded();
    if (needed <= 0) return true;
    const vals = orbs.map((o) => Math.round(Number(o.value) || 0)).filter((v) => v > 0);
    if (vals.length === 0) return false;

    const count = vals.length;
    const maskLimit = 1 << Math.min(count, 10);
    for (let mask = 1; mask < maskLimit; mask++) {
      let sum = 0;
      for (let i = 0; i < Math.min(count, 10); i++) {
        if (mask & (1 << i)) sum += vals[i];
      }
      if (sum === needed) return true;
    }
    return false;
  }

  /**
   * 合体オーブを安全に元の parts へ分解復元する（手動分解・オーバーシュート復元・デッドロック防止共通）。
   */
  _splitMergedOrb(orbId, { silent = false } = {}) {
    const idx = this.handOrbs.findIndex((o) => o.id === orbId);
    if (idx === -1) return false;
    const target = this.handOrbs[idx];
    if (!target.isMerged || !Array.isArray(target.parts) || target.parts.length <= 1) {
      return false;
    }

    const sx = target.x;
    const sy = target.y;
    const replacements = target.parts.map((partVal, pIdx) => {
      const created = this._createVisualOrb(
        { id: `nb_split_${this._orbSeq++}`, value: partVal, parts: [partVal], isMerged: false },
        target.paletteIndex + pIdx
      );
      created.x = sx + (pIdx - (target.parts.length - 1) / 2) * 18;
      created.y = sy;
      created.scale = 0.72;
      created._positioned = true;
      return created;
    });

    this.handOrbs.splice(idx, 1, ...replacements);
    this._computeLayout(this.loop.width, this.loop.height);

    this.fx.ring(sx, sy, { color: "#fde047", startR: 12, endR: 54, lineWidth: 3.5, life: 0.34 });
    this.fx.burst(sx, sy, { count: 10, colors: ["#fde047", "#38bdf8", "#a78bfa"], speed: 120, gravity: 80 });
    if (!silent) {
      this.synth?.playBounce?.();
    }
    return true;
  }

  /**
   * 誤合体や途中チャージ消費によって手元から現在 needed を生成不能になった場合、
   * 1) 合体オーブを parts に安全分解復元
   * 2) それでも解不能なら必要値の光の粒オーブを優しく補充
   * により100%ソフトロックを防止する。
   */
  _ensureSolvableHand() {
    if (!this.wave || this._getCurrentNeeded() <= 0) return;

    const allAvailable = [
      ...this.handOrbs,
      ...this.bouncingOrbs.map((b) => b.orb)
    ];
    if (this._isHandSolvableForCurrentState(allAvailable)) return;

    // 1. 手元に合体オーブがあればすべて元パーツへ安全分解
    const mergedIds = this.handOrbs.filter((o) => o.isMerged && o.parts.length > 1).map((o) => o.id);
    if (mergedIds.length > 0) {
      for (const id of mergedIds) {
        this._splitMergedOrb(id, { silent: true });
      }
      this.synth?.playBounce?.();
      const recheck = [
        ...this.handOrbs,
        ...this.bouncingOrbs.map((b) => b.orb)
      ];
      if (this._isHandSolvableForCurrentState(recheck)) return;
    }

    // 2. 途中チャージ等で必要オーブが枯渇した場合は光の粒を優しく再補充
    const needed = this._getCurrentNeeded();
    if (needed <= 0) return;
    const spawnValues = needed <= 9 ? [needed] : [Math.min(9, Math.ceil(needed / 2)), needed - Math.min(9, Math.ceil(needed / 2))];
    for (const val of spawnValues) {
      if (this.handOrbs.length >= 6) {
        // 最も使われないダミーオーブを1つ入れ替える
        const dummyIdx = this.handOrbs.findIndex((o) => o.value !== needed);
        if (dummyIdx >= 0) this.handOrbs.splice(dummyIdx, 1);
      }
      const orb = this._createVisualOrb(
        { id: `nb_replenish_${this._orbSeq++}`, value: val, parts: [val], isMerged: false },
        this._orbSeq
      );
      orb.x = (this.loop?.width || 375) / 2;
      orb.y = this.dockY + 24;
      orb.scale = 0.25;
      orb._positioned = true;
      this.handOrbs.push(orb);
    }
    this._computeLayout(this.loop.width, this.loop.height);
    this.fx.ring((this.loop?.width || 375) / 2, this.dockY, {
      color: "#7dd3fc",
      startR: 16,
      endR: 64,
      lineWidth: 3,
      life: 0.36
    });
  }

  /**
   * 現在の盤面と手元オーブから、最適な非言語ガイド対象（単発発射 / 合体 / 分解）を動的解決する。
   */
  _resolveHintPlan() {
    if (!this.wave || this.handOrbs.length === 0) return null;
    const needed = this._getCurrentNeeded();
    if (needed <= 0) return null;

    // くり上がり未10突破時はまず10を作る補数 (toTen) の単発発射、または一撃合体済み [needed] を優先
    if (this.wave.mode === NUMBEAM_MODES.CARRY_ADD && this.wave.charged < 10) {
      const toTen = 10 - this.wave.charged;
      const toTenOrb = this.handOrbs.find((o) => o.value === toTen);
      if (toTenOrb) {
        return { type: "fire", orb: toTenOrb };
      }
      const directCarry = this.handOrbs.find((o) => o.value === needed);
      if (directCarry) {
        return { type: "fire", orb: directCarry };
      }
    }

    // 単発一致オーブ
    const exactOrb = this.handOrbs.find((o) => o.value === needed);
    if (exactOrb) {
      return { type: "fire", orb: exactOrb };
    }

    // 2オーブ合体または2段階ペア（hintOrbValues を優先）
    const hintVals = Array.isArray(this.wave.hintOrbValues) ? this.wave.hintOrbValues : [];
    if (hintVals.length === 2 && hintVals[0] + hintVals[1] === needed) {
      const o1 = this.handOrbs.find((o) => o.value === hintVals[0]);
      const o2 = this.handOrbs.find((o) => o !== o1 && o.value === hintVals[1]);
      if (o1 && o2) {
        return this.wave.allowMerge
          ? { type: "merge", fromOrb: o1, toOrb: o2 }
          : { type: "fire", orb: o1 };
      }
    }

    for (let i = 0; i < this.handOrbs.length; i++) {
      for (let j = i + 1; j < this.handOrbs.length; j++) {
        if (this.handOrbs[i].value + this.handOrbs[j].value === needed) {
          return this.wave.allowMerge
            ? { type: "merge", fromOrb: this.handOrbs[i], toOrb: this.handOrbs[j] }
            : { type: "fire", orb: this.handOrbs[i] };
        }
      }
    }

    // 誤合体オーブが残っていれば分解バッジを案内
    const mergedOrb = this.handOrbs.find((o) => o.isMerged && o.parts.length > 1);
    if (mergedOrb) {
      return { type: "split", orb: mergedOrb };
    }

    // 最後に needed 未満の最大オーブ（分割チャージ）
    const smaller = this.handOrbs
      .filter((o) => o.value < needed)
      .sort((a, b) => b.value - a.value)[0];
    if (smaller) {
      return { type: "fire", orb: smaller };
    }
    return null;
  }

  _getSplitBadgePos(orb) {
    return {
      x: orb.x + orb.radius * 0.74,
      y: orb.y - orb.radius * 0.74,
      r: 12
    };
  }

  _resetDragState() {
    this.activePointerId = null;
    this.dragOrbId = null;
    this.dragMovedDist = 0;
    this.dragHoldTimer = 0;
    this.mergeCandidateId = null;
    this.dragDidLongSplit = false;
  }

  _releasePointer(pointerId) {
    this._resetDragState();
    try {
      if (this.canvas.hasPointerCapture?.(pointerId)) {
        this.canvas.releasePointerCapture?.(pointerId);
      }
    } catch (_) {}
  }

  _handlePointerDown(e) {
    if (this.destroyed || this.phase !== "play") return;
    e.preventDefault();
    this.synth?.unlock?.();

    // マルチタッチ隔離：既に別の指で操作中なら完全無視
    if (this.activePointerId !== null) return;
    // ビーム飛翔中・step10祝福演出中は二重発射を防止
    if (this.activeBeam || this.step10Timer > 0) return;

    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // 1. 合体オーブの手動分解バッジ（✂）タップ判定
    for (const orb of this.handOrbs) {
      if (!orb.isMerged || orb.parts.length <= 1) continue;
      const badge = this._getSplitBadgePos(orb);
      if (Math.hypot(x - badge.x, y - badge.y) <= badge.r + 8) {
        this.idleTimer = 0;
        this._splitMergedOrb(orb.id);
        return;
      }
    }

    // 2. 手元オーブのヒット判定（5歳児にも優しい余裕付きヒット半径）
    let picked = null;
    let bestDist = Infinity;
    for (const orb of this.handOrbs) {
      const hitR = Math.max(orb.radius + 10, 28);
      const d = Math.hypot(x - orb.x, y - orb.y);
      if (d <= hitR && d < bestDist) {
        bestDist = d;
        picked = orb;
      }
    }
    if (!picked) return;

    const pointerId = e.pointerId ?? 0;
    this.activePointerId = pointerId;
    this.dragOrbId = picked.id;
    this.dragStartX = x;
    this.dragStartY = y;
    this.dragCurrentX = x;
    this.dragCurrentY = y;
    this.dragMovedDist = 0;
    this.dragHoldTimer = 0;
    this.mergeCandidateId = null;
    this.dragDidLongSplit = false;
    this.idleTimer = 0;

    try {
      this.canvas.setPointerCapture?.(pointerId);
    } catch (_) {}

    this.synth?.playTap?.();
  }

  _handlePointerMove(e) {
    const pointerId = e.pointerId ?? 0;
    if (this.destroyed || this.activePointerId === null || pointerId !== this.activePointerId) return;
    e.preventDefault();

    const orb = this.handOrbs.find((o) => o.id === this.dragOrbId);
    if (!orb) return;

    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const dx = x - this.dragCurrentX;
    const dy = y - this.dragCurrentY;
    this.dragMovedDist += Math.hypot(dx, dy);
    this.dragCurrentX = x;
    this.dragCurrentY = y;

    // キャンバス内にクランプしつつオーブを指へ追従
    const w = this.loop.width || 375;
    const h = this.loop.height || 600;
    orb.x = Math.max(orb.radius + 4, Math.min(w - orb.radius - 4, x));
    orb.y = Math.max(this.block.y + this.block.h * 0.5, Math.min(h - orb.radius - 4, y));

    // 合体候補オーブの磁力吸着探索
    this.mergeCandidateId = null;
    if (this.wave?.allowMerge && this.dragMovedDist >= 10) {
      let best = null;
      let bestD = this.orbRadius * 2.15;
      for (const other of this.handOrbs) {
        if (other.id === orb.id) continue;
        const d = Math.hypot(orb.x - other.x, orb.y - other.y);
        if (d < bestD) {
          bestD = d;
          best = other;
        }
      }
      if (best) {
        this.mergeCandidateId = best.id;
      }
    }
  }

  _handlePointerUp(e) {
    const pointerId = e?.pointerId ?? 0;
    if (this.destroyed || this.activePointerId === null || pointerId !== this.activePointerId) return;

    const orbId = this.dragOrbId;
    const movedDist = this.dragMovedDist;
    const startY = this.dragStartY;
    const endY = typeof e.clientY === "number"
      ? e.clientY - this.canvas.getBoundingClientRect().top
      : this.dragCurrentY;
    const candidateId = this.mergeCandidateId;
    const didLongSplit = this.dragDidLongSplit;

    this._releasePointer(pointerId);

    if (didLongSplit || this.phase !== "play") return;

    const orb = this.handOrbs.find((o) => o.id === orbId);
    if (!orb) return;

    // 1. 他オーブへのドラッグ合体
    if (candidateId && this.wave?.allowMerge) {
      const targetOrb = this.handOrbs.find((o) => o.id === candidateId);
      if (targetOrb) {
        this._attemptMerge(orb, targetOrb);
        return;
      }
    }

    // 2. 短タップ (< 14px) または発射ライン上／上向きフリックでビーム発射
    const isShortTap = movedDist < TAP_MAX_DIST;
    const isUpwardFlick = endY <= this.launchLineY || (startY - endY) >= 34;
    if (isShortTap || isUpwardFlick) {
      this._fireBeamFromOrb(orb);
    }
    // それ以外はドック定位置へ弾性帰還（_update で補間）
  }

  _handlePointerCancel(e) {
    const pointerId = e?.pointerId ?? 0;
    if (this.activePointerId === null || pointerId !== this.activePointerId) return;
    this._releasePointer(pointerId);
  }

  _attemptMerge(draggedOrb, targetOrb) {
    const res = mergeOrbs(draggedOrb, targetOrb, { maxValue: NUMBEAM_ORB_MAX_VALUE });
    const mx = (draggedOrb.x + targetOrb.x) / 2;
    const my = (draggedOrb.y + targetOrb.y) / 2;

    if (!res.merged) {
      // 上限超過 (overflow) などは無罰で優しく弾く
      this.synth?.playBounce?.();
      this.fx.ring(mx, my, { color: "#fb7185", startR: 14, endR: 52, lineWidth: 3.5, life: 0.32 });
      this.fx.floatSymbol(mx, my - 18, "↩", "#fda4af", 0.95);
      return;
    }

    const insertIdx = Math.min(
      this.handOrbs.indexOf(draggedOrb),
      this.handOrbs.indexOf(targetOrb)
    );
    const mergedVisual = this._createVisualOrb(res.orb, targetOrb.paletteIndex);
    mergedVisual.x = targetOrb.x;
    mergedVisual.y = targetOrb.y;
    mergedVisual.scale = 1.32;
    mergedVisual._positioned = true;

    this.handOrbs = this.handOrbs.filter((o) => o.id !== draggedOrb.id && o.id !== targetOrb.id);
    this.handOrbs.splice(Math.max(0, insertIdx), 0, mergedVisual);
    this._computeLayout(this.loop.width, this.loop.height);

    this.idleTimer = 0;
    this.fx.ring(targetOrb.x, targetOrb.y, { color: "#fde047", startR: 12, endR: 68, lineWidth: 4.5, life: 0.38 });
    this.fx.burst(targetOrb.x, targetOrb.y, {
      count: 14,
      colors: ["#fde047", "#38bdf8", "#ffffff"],
      speed: 160,
      gravity: 60
    });
    this.fx.floatSymbol(targetOrb.x, targetOrb.y - 24, `✦${res.value}`, "#fde047", 1.12);
    this.synth?.playCatch?.(Math.min(6, Math.max(1, res.parts.length)));
  }

  _fireBeamFromOrb(orb) {
    if (this.activeBeam || !this.wave) return;

    const idx = this.handOrbs.indexOf(orb);
    if (idx === -1) return;
    this.handOrbs.splice(idx, 1);

    const pal = orb.isMerged ? MERGED_PALETTE : ORB_PALETTE[orb.paletteIndex % ORB_PALETTE.length];
    const targetX = this.block.x + this.block.w / 2;
    const targetY = this.block.y + this.block.h * 0.78;

    this.activeBeam = {
      orb,
      value: orb.value,
      startX: orb.x,
      startY: orb.y,
      targetX,
      targetY,
      progress: 0,
      duration: NUMBEAM_TIMING.beamTravelSec,
      color: pal.fill,
      stroke: pal.stroke
    };
    this.beamTrailGlow = 1;
    this.idleTimer = 0;

    this.fx.ring(orb.x, orb.y, {
      color: pal.fill,
      startR: orb.radius * 0.5,
      endR: orb.radius * 1.65,
      lineWidth: 4,
      life: 0.28
    });
    this.synth?.playSlash?.(Math.max(1, this.combo + 1), orb.isMerged);
  }

  _resolveBeamImpact(beam) {
    if (!this.wave || this.destroyed) return;
    const evalRes = evaluateBeamShot(this.wave, beam.value);
    const reactionMs = Math.max(150, performance.now() - this.waveStartTime);
    const ix = beam.targetX;
    const iy = beam.targetY;

    if (evalRes.outcome === "clear") {
      this.wave.charged = evalRes.nextCharged;
      this.sessionAttempts += 1;
      this.sessionHits += 1;
      this.combo += 1;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      if (!this.hadMissInWave) {
        this.firstTryClears += 1;
      }

      this.isFirstEverStep = false;
      this.idleTimer = 0;
      this.consecutiveMisses = 0;
      this.safetyTriggered = false;
      this.assistState = computeNumBeamAssist({ isFirstEver: false, idleSec: 0, consecutiveMisses: 0, safetyTriggered: false });

      const ddaRes = this.storage?.recordAttempt?.("numBeam", {
        success: true,
        reactionMs,
        targetMs: this.params.targetReactionMs
      });
      if (ddaRes) {
        this.params = getNumBeamParams(ddaRes.skill);
      }

      this.block.hitFlash = 1;
      this.loop.triggerHitStop(0.045);
      this.fx.shake(5, 0.16);
      this.fx.flash("#fde047", 0.16);
      this.fx.ring(ix, iy, { color: "#fde047", startR: 18, endR: 125, lineWidth: 6, life: 0.45 });
      this.fx.ring(ix, iy, { color: "#38bdf8", startR: 10, endR: 88, lineWidth: 4, life: 0.36 });
      this.fx.burst(ix, iy, {
        count: 24,
        colors: ["#fde047", "#38bdf8", "#34d399", "#f472b6"],
        speed: 240,
        size: 6
      });
      this.fx.floatSymbol(ix, iy - 16, this.combo >= 3 ? `★×${this.combo}` : "★", "#fde047", 1.35);
      this.synth?.playGateClear?.(this.combo);

      this.phase = "waveClear";
      this.phaseTimer = 0;
      this._emitProgress();
      return;
    }

    if (evalRes.outcome === "step10") {
      this.wave.charged = evalRes.nextCharged;
      this.isFirstEverStep = false;
      this.idleTimer = 0;
      this.step10Timer = NUMBEAM_TIMING.step10CelebrationSec;
      this.block.hitFlash = 1;
      // 10到達のご褒美としてブロックを少し上へ押し戻して余裕を作る
      this.block.y = Math.max(this.blockStartY, this.block.y - 26);

      this.loop.triggerHitStop(0.04);
      this.fx.shake(4, 0.13);
      this.fx.flash("#fde047", 0.12);
      this.fx.ring(ix, iy, { color: "#fde047", startR: 18, endR: 118, lineWidth: 6, life: 0.46 });
      this.fx.burst(ix, iy, {
        count: 20,
        colors: ["#fde047", "#f59e0b", "#ffffff"],
        speed: 220,
        size: 5.5
      });
      this.fx.floatSymbol(ix, iy - 16, "★10!", "#fde047", 1.32);
      this.synth?.playCatch?.(Math.min(7, this.combo + 2));

      this._computeLayout(this.loop.width, this.loop.height);
      this._ensureSolvableHand();
      return;
    }

    if (evalRes.outcome === "charge") {
      this.wave.charged = evalRes.nextCharged;
      this.isFirstEverStep = false;
      this.idleTimer = 0;
      this.block.hitFlash = 0.75;
      this.block.y = Math.max(this.blockStartY, this.block.y - 16);

      this.loop.triggerHitStop(0.035);
      this.fx.ring(ix, iy, { color: "#38bdf8", startR: 14, endR: 78, lineWidth: 4.5, life: 0.36 });
      this.fx.burst(ix, iy, {
        count: 12,
        colors: ["#38bdf8", "#7dd3fc", "#fde047"],
        speed: 170,
        size: 5
      });
      this.fx.floatSymbol(ix, iy - 12, `+${beam.value}`, "#7dd3fc", 1.08);
      this.synth?.playStepCue?.(Math.min(7, this.wave.charged));

      this._computeLayout(this.loop.width, this.loop.height);
      this._ensureSolvableHand();
      return;
    }

    // "miss"（オーバーシュート）：無罰バウンス返却＋合体オーブ安全分解＋段階アシスト点灯
    this._applyMissFeedback({
      reactionMs,
      hitX: ix,
      hitY: iy,
      hintValue: evalRes.hintValue,
      bouncedOrb: beam.orb
    });
  }

  _applyMissFeedback({ reactionMs, hitX, hitY, hintValue, bouncedOrb = null }) {
    this.hadMissInWave = true;
    this.sessionAttempts += 1;
    this.combo = 0;
    this.consecutiveMisses += 1;
    this.overshootTimer = NUMBEAM_TIMING.overshootBounceSec;
    this.overshootHintValue = hintValue ?? this._getCurrentNeeded();
    this.block.shakeT = 1;

    const ddaRes = this.storage?.recordAttempt?.("numBeam", {
      success: false,
      reactionMs: reactionMs ?? this.params.targetReactionMs,
      targetMs: this.params.targetReactionMs
    });
    if (ddaRes) {
      this.params = getNumBeamParams(ddaRes.skill);
      if (ddaRes.safetyTriggered) {
        this.safetyTriggered = true;
      }
    }

    // オーバーシュートしたオーブを無罰で手元へ返却（合体オーブは元パーツへ安全分解してデッドロックを根絶）
    if (bouncedOrb) {
      if (bouncedOrb.isMerged && Array.isArray(bouncedOrb.parts) && bouncedOrb.parts.length > 1) {
        const parts = bouncedOrb.parts;
        for (let i = 0; i < parts.length; i++) {
          const partOrb = this._createVisualOrb(
            { id: `nb_return_${this._orbSeq++}`, value: parts[i], parts: [parts[i]], isMerged: false },
            bouncedOrb.paletteIndex + i
          );
          partOrb.x = hitX + (i - (parts.length - 1) / 2) * 24;
          partOrb.y = hitY;
          partOrb.scale = 0.9;
          partOrb._positioned = true;
          this.handOrbs.push(partOrb);
          this.bouncingOrbs.push({
            orb: partOrb,
            fromX: partOrb.x,
            fromY: partOrb.y,
            progress: 0,
            duration: NUMBEAM_TIMING.overshootBounceSec
          });
        }
      } else {
        bouncedOrb.x = hitX;
        bouncedOrb.y = hitY;
        bouncedOrb._positioned = true;
        this.handOrbs.push(bouncedOrb);
        this.bouncingOrbs.push({
          orb: bouncedOrb,
          fromX: hitX,
          fromY: hitY,
          progress: 0,
          duration: NUMBEAM_TIMING.overshootBounceSec
        });
      }
      this._computeLayout(this.loop.width, this.loop.height);
    }

    this._ensureSolvableHand();

    this.assistState = computeNumBeamAssist({
      isFirstEver: false,
      idleSec: this.idleTimer,
      consecutiveMisses: this.consecutiveMisses,
      safetyTriggered: this.safetyTriggered
    });

    this.fx.shake(4, 0.14);
    this.fx.ring(hitX, hitY, { color: "#fb7185", startR: 16, endR: 68, lineWidth: 4, life: 0.36 });
    this.fx.floatSymbol(hitX, hitY - 12, "↩", "#fda4af", 1.1);
    this.synth?.playGentleMiss?.();
    this._emitProgress();
  }

  _update(dt) {
    if (this.destroyed) return;
    this.fx.update(dt);

    if (this.block.hitFlash > 0) this.block.hitFlash = Math.max(0, this.block.hitFlash - dt * 2.8);
    if (this.block.shakeT > 0) this.block.shakeT = Math.max(0, this.block.shakeT - dt * 3.4);
    if (this.block.pushBackT > 0) this.block.pushBackT = Math.max(0, this.block.pushBackT - dt * 2.6);
    if (this.beamTrailGlow > 0) this.beamTrailGlow = Math.max(0, this.beamTrailGlow - dt * 3.2);
    if (this.step10Timer > 0) this.step10Timer = Math.max(0, this.step10Timer - dt);
    if (this.overshootTimer > 0) this.overshootTimer = Math.max(0, this.overshootTimer - dt);

    // 長押しによる合体オーブの手動分解
    if (this.activePointerId !== null && this.dragOrbId && !this.dragDidLongSplit && this.dragMovedDist < TAP_MAX_DIST) {
      const heldOrb = this.handOrbs.find((o) => o.id === this.dragOrbId);
      if (heldOrb && heldOrb.isMerged && heldOrb.parts.length > 1) {
        this.dragHoldTimer += dt;
        if (this.dragHoldTimer >= LONG_PRESS_SPLIT_SEC) {
          this.dragDidLongSplit = true;
          const pid = this.activePointerId;
          this._splitMergedOrb(heldOrb.id);
          this._releasePointer(pid);
        }
      }
    }

    // オーバーシュート戻りバウンス更新
    for (let i = this.bouncingOrbs.length - 1; i >= 0; i--) {
      const b = this.bouncingOrbs[i];
      b.progress = Math.min(1, b.progress + dt / b.duration);
      const t = b.progress;
      const ease = 1 - Math.pow(1 - t, 3);
      const arc = Math.sin(t * Math.PI) * 32;
      b.orb.x = b.fromX + (b.orb.homeX - b.fromX) * ease;
      b.orb.y = b.fromY + (b.orb.homeY - b.fromY) * ease - arc;
      if (t >= 1) {
        b.orb.x = b.orb.homeX;
        b.orb.y = b.orb.homeY;
        this.bouncingOrbs.splice(i, 1);
      }
    }

    // 手元オーブの弾性帰還・ポップスケール補間
    const bouncingSet = new Set(this.bouncingOrbs.map((b) => b.orb.id));
    for (const orb of this.handOrbs) {
      orb.scale += (1 - orb.scale) * Math.min(1, dt * 12);
      if (orb.id !== this.dragOrbId && !bouncingSet.has(orb.id)) {
        orb.x += (orb.homeX - orb.x) * Math.min(1, dt * 14);
        orb.y += (orb.homeY - orb.y) * Math.min(1, dt * 14);
      }
    }

    // 発射中ビーム進行
    if (this.activeBeam) {
      this.activeBeam.progress = Math.min(1, this.activeBeam.progress + dt / this.activeBeam.duration);
      if (this.activeBeam.progress >= 1) {
        const landed = this.activeBeam;
        this.activeBeam = null;
        this._resolveBeamImpact(landed);
      }
    }

    if (this.phase === "play") {
      // アイドル時間と段階アシスト更新
      if (this.activePointerId === null && !this.activeBeam) {
        this.idleTimer += dt;
      }
      this.assistState = computeNumBeamAssist({
        isFirstEver: this.isFirstEverStep,
        idleSec: this.idleTimer,
        consecutiveMisses: this.consecutiveMisses,
        safetyTriggered: this.safetyTriggered
      });

      // 星雲ブロックのゆっくり降下（初回1手目・ビーム飛翔中・step10祝福中は一時停止）
      const canDescend = !this.isFirstEverStep && !this.activeBeam && this.step10Timer <= 0 && this.overshootTimer <= 0;
      if (canDescend) {
        const heightScale = Math.max(0.35, Math.min(1.0, (this.loop.height || 600) / 640));
        this.block.y += this.params.fallSpeed * heightScale * dt;

        // 下限ライン到達時はゲームオーバーにせず、優しく上空へ押し戻して段階アシストを点灯
        if (this.block.y + this.block.h >= this.blockLimitY) {
          this.block.y = this.blockStartY;
          this.block.pushBackT = 1;
          this._applyMissFeedback({
            reactionMs: performance.now() - this.waveStartTime,
            hitX: this.block.x + this.block.w / 2,
            hitY: this.blockLimitY - 12,
            hintValue: this._getCurrentNeeded(),
            bouncedOrb: null
          });
        }
      }
    } else if (this.phase === "waveClear") {
      this.phaseTimer += dt;
      this.block.clearScale = Math.max(0, 1 - (this.phaseTimer / WAVE_CLEAR_DURATION) * 0.65);
      if (this.phaseTimer >= WAVE_CLEAR_DURATION) {
        this.waveIndex += 1;
        if (this.waveIndex >= NUMBEAM_SESSION_WAVES) {
          this.phase = "done";
          this._finishSession();
        } else {
          this._startWave();
        }
      }
    }
  }

  _finishSession() {
    this.loop.stop();
    this.synth?.playFanfare?.();
    const starsEarned = computeNumBeamStars(this.firstTryClears, NUMBEAM_SESSION_WAVES);
    const accuracyPct = this.sessionAttempts > 0
      ? Math.round((this.sessionHits / this.sessionAttempts) * 100)
      : 100;
    const skill = this.storage?.getActiveProfile?.()?.games?.numBeam?.skill ?? this.params.skill;
    if (this.onComplete) {
      this.onComplete({
        starsEarned,
        accuracyPct,
        bestCombo: this.bestCombo,
        skill
      });
    }
  }

  _render(ctx, w, h, now) {
    const tSec = (now || 0) / 1000;

    // 深宇宙ネビュラ背景
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#080d23");
    bg.addColorStop(0.55, "#111a42");
    bg.addColorStop(1, "#182454");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    this.fx.applyShake(ctx);

    // 背景の星々
    for (const s of this.bgStars) {
      const alpha = 0.22 + 0.55 * (0.5 + 0.5 * Math.sin(tSec * s.speed + s.phase));
      ctx.fillStyle = `rgba(226, 232, 240, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // ビーム空間ガイド（発射ライン & ドックベース）
    this._renderArenaGuides(ctx, w, h, tSec);

    // 上部星雲ブロック（4ティア対応テンフレーム）
    if (this.wave) {
      this._renderNebulaBlock(ctx, tSec);
    }

    // 発射中のレーザービーム
    if (this.activeBeam) {
      this._renderActiveBeam(ctx, tSec);
    }

    // 合体プレビューテザー（ドラッグ中に他オーブ近接時）
    if (this.dragOrbId && this.mergeCandidateId) {
      this._renderMergeTether(ctx, tSec);
    }

    // 下部手元オーブ（ドラッグ中のオーブは最前面に描画）
    const hintPlan = this.phase === "play" ? this._resolveHintPlan() : null;
    for (const orb of this.handOrbs) {
      if (orb.id === this.dragOrbId) continue;
      this._renderHandOrb(ctx, orb, tSec, hintPlan);
    }
    if (this.dragOrbId) {
      const dragged = this.handOrbs.find((o) => o.id === this.dragOrbId);
      if (dragged) this._renderHandOrb(ctx, dragged, tSec, hintPlan);
    }

    // 初回1手目 / 無操作 / ミス時のノンバーバル指ガイド（👆）
    if (this.phase === "play" && this.assistState.showHandGuide && !this.activeBeam && this.activePointerId === null && hintPlan) {
      this._renderHandGuide(ctx, hintPlan, tSec);
    }

    // JuiceFX（衝撃波・スターパーティクル・フローティング記号・フラッシュ）
    this.fx.render(ctx, w, h);
    ctx.restore();
  }

  _renderArenaGuides(ctx, w, h, tSec) {
    // 発射ライン（点線ネオン）
    const pulse = 0.25 + 0.16 * Math.sin(tSec * 3.2);
    ctx.save();
    ctx.strokeStyle = this.dragOrbId
      ? `rgba(253, 224, 71, ${(pulse + 0.28).toFixed(2)})`
      : `rgba(125, 211, 252, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(18, this.launchLineY);
    ctx.lineTo(w - 18, this.launchLineY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 下部オーブドック台座
    const dockTop = this.dockY - this.orbRadius - 8;
    const dockH = Math.max(this.orbRadius * 2 + 12, h - dockTop - 4);
    ctx.fillStyle = "rgba(15, 23, 56, 0.72)";
    ctx.strokeStyle = "rgba(148, 163, 184, 0.26)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(10, dockTop, w - 20, dockH, 20);
    ctx.fill();
    ctx.stroke();

    // 発射ライン中央の上向き小シェブロン（非言語で「上へ撃つ」を示唆）
    const cx = w / 2;
    const cy = this.launchLineY - 7;
    ctx.strokeStyle = `rgba(186, 230, 253, ${(0.28 + 0.22 * Math.sin(tSec * 4)).toFixed(2)})`;
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy + 4);
    ctx.lineTo(cx, cy - 3);
    ctx.lineTo(cx + 8, cy + 4);
    ctx.stroke();
    ctx.restore();
  }

  _renderNebulaBlock(ctx, tSec) {
    const wave = this.wave;
    const bx = this.block.x;
    const by = this.block.y;
    const bw = this.block.w;
    const bh = this.block.h;
    const cx = bx + bw / 2;
    const cy = by + bh / 2;

    const wobbleX = this.block.shakeT > 0 ? Math.sin(tSec * 46) * 7 * this.block.shakeT : 0;
    const step10Pulse = this.step10Timer > 0 ? 1 + 0.05 * Math.sin((this.step10Timer / NUMBEAM_TIMING.step10CelebrationSec) * Math.PI) : 1;
    const clearAlpha = this.phase === "waveClear" ? Math.max(0, 1 - this.phaseTimer / WAVE_CLEAR_DURATION) : 1;
    const scale = this.block.clearScale * step10Pulse;

    ctx.save();
    ctx.globalAlpha = clearAlpha;
    ctx.translate(cx + wobbleX, cy);
    ctx.scale(scale, scale);

    const halfW = bw / 2;
    const halfH = bh / 2;

    // 外枠ネビュラプレート
    const plateGrad = ctx.createLinearGradient(0, -halfH, 0, halfH);
    plateGrad.addColorStop(0, "rgba(30, 41, 94, 0.94)");
    plateGrad.addColorStop(1, "rgba(15, 23, 58, 0.96)");
    ctx.fillStyle = plateGrad;
    ctx.beginPath();
    ctx.roundRect(-halfW, -halfH, bw, bh, 22);
    ctx.fill();

    // モード・状態に応じたボーダー発光
    let borderColor = "#38bdf8";
    if (this.step10Timer > 0 || (wave.mode === NUMBEAM_MODES.CARRY_ADD && wave.charged >= 10)) {
      borderColor = "#fde047";
    } else if (this.overshootTimer > 0) {
      borderColor = "#fb7185";
    } else if (wave.mode === NUMBEAM_MODES.BORROW_SUB) {
      borderColor = "#c084fc";
    } else if (wave.mode === NUMBEAM_MODES.MAKE10) {
      borderColor = "#34d399";
    }

    ctx.strokeStyle = borderColor;
    ctx.lineWidth = this.block.hitFlash > 0.2 || this.step10Timer > 0 ? 4.5 : 3;
    ctx.shadowColor = borderColor;
    ctx.shadowBlur = this.block.hitFlash > 0.2 || this.step10Timer > 0 ? 18 : 8;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // ヒットフラッシュ内光
    if (this.block.hitFlash > 0.02) {
      ctx.fillStyle = `rgba(253, 224, 71, ${(this.block.hitFlash * 0.28).toFixed(2)})`;
      ctx.beginPath();
      ctx.roundRect(-halfW, -halfH, bw, bh, 22);
      ctx.fill();
    }

    // 4ティア別のテンフレーム／ドット描画
    if (wave.mode === NUMBEAM_MODES.SUBITIZE) {
      this._renderSubitizeContent(ctx, bw, bh, tSec);
    } else if (wave.mode === NUMBEAM_MODES.MAKE10) {
      this._renderMake10Content(ctx, bw, bh, tSec);
    } else if (wave.mode === NUMBEAM_MODES.CARRY_ADD) {
      this._renderCarryAddContent(ctx, bw, bh, tSec);
    } else {
      this._renderBorrowSubContent(ctx, bw, bh, tSec);
    }

    // ブロック下部のビーム受光ターゲットクリスタル
    ctx.fillStyle = borderColor;
    ctx.beginPath();
    ctx.moveTo(-10, halfH - 2);
    ctx.lineTo(10, halfH - 2);
    ctx.lineTo(0, halfH + 8);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  _renderSubitizeContent(ctx, bw, bh, tSec) {
    const wave = this.wave;
    const boxSize = Math.min(bw * 0.62, bh - 24);
    const left = -boxSize / 2;
    const top = -boxSize / 2;
    const pulse = 0.5 + 0.5 * Math.sin(tSec * 6.5);
    const highlightSockets = this.overshootTimer > 0 || this.assistState.showPulseHint || this.assistState.showTenFrameAssist;

    // サイコロカード内枠
    ctx.fillStyle = "rgba(9, 13, 36, 0.72)";
    ctx.strokeStyle = highlightSockets ? "rgba(253, 224, 71, 0.85)" : "rgba(125, 211, 252, 0.45)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(left, top, boxSize, boxSize, 16);
    ctx.fill();
    ctx.stroke();

    const dotR = Math.max(7, Math.min(13, boxSize * 0.125));
    const dots = wave.promptDots || getSubitizeDotLayout(wave.target);
    for (let i = 0; i < dots.length; i++) {
      const dx = left + dots[i].x * boxSize;
      const dy = top + dots[i].y * boxSize;
      const isCharged = i < wave.charged;

      if (isCharged) {
        ctx.fillStyle = "#34d399";
        ctx.beginPath();
        ctx.arc(dx, dy, dotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        drawMiniStar(ctx, dx, dy, 5, dotR * 0.55, dotR * 0.25);
      } else {
        const glowR = dotR + (highlightSockets ? 2.5 * pulse : 1.2 * pulse);
        ctx.fillStyle = "rgba(253, 224, 71, 0.25)";
        ctx.beginPath();
        ctx.arc(dx, dy, glowR + 3, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.arc(dx, dy, dotR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(dx - dotR * 0.26, dy - dotR * 0.26, dotR * 0.26, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  _drawTenFrameGrid(ctx, x, y, w, h, slotRenderer) {
    const padX = 8;
    const padY = 6;
    const gap = 5;
    const cols = 5;
    const rows = 2;
    const cellW = (w - padX * 2 - gap * (cols - 1)) / cols;
    const cellH = (h - padY * 2 - gap * (rows - 1)) / rows;
    const r = Math.max(5, Math.min(cellW, cellH) * 0.36);

    for (let idx = 0; idx < 10; idx++) {
      const col = idx % 5;
      const row = Math.floor(idx / 5);
      const sx = x + padX + col * (cellW + gap);
      const sy = y + padY + row * (cellH + gap);
      const cx = sx + cellW / 2;
      const cy = sy + cellH / 2;
      slotRenderer(idx, { sx, sy, cellW, cellH, cx, cy, r });
    }
  }

  _renderMake10Content(ctx, bw, bh, tSec) {
    const wave = this.wave;
    const headerH = this.isCompactH ? 20 : 26;
    const frameW = Math.min(bw - 24, 276);
    const frameH = Math.max(54, bh - headerH - 18);
    const fx = -frameW / 2;
    const fy = -bh / 2 + headerH + 6;
    const pulse = 0.5 + 0.5 * Math.sin(tSec * 6.5);
    const emphasizeEmpty = this.overshootTimer > 0 || this.assistState.showPulseHint || this.assistState.showTenFrameAssist;

    // コンパクト目標ヘッダー（例: 7 + ? → ★10）
    ctx.fillStyle = "#e2e8f0";
    ctx.font = `900 ${this.isCompactH ? 13 : 16}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${wave.charged}  +  ?  ➔  ★10`, 0, -bh / 2 + headerH * 0.58);

    // 2×5 テンフレーム外枠
    ctx.fillStyle = "rgba(9, 13, 36, 0.72)";
    ctx.strokeStyle = "rgba(52, 211, 153, 0.65)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(fx, fy, frameW, frameH, 13);
    ctx.fill();
    ctx.stroke();

    this._drawTenFrameGrid(ctx, fx, fy, frameW, frameH, (idx, cell) => {
      const isBaseLit = idx < wave.base;
      const isNewlyCharged = idx >= wave.base && idx < wave.charged;
      const isEmptyTarget = idx >= wave.charged;

      ctx.beginPath();
      ctx.roundRect(cell.sx, cell.sy, cell.cellW, cell.cellH, 7);

      if (isBaseLit) {
        ctx.fillStyle = "rgba(56, 189, 248, 0.22)";
        ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
        ctx.lineWidth = 1.5;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#38bdf8";
        drawMiniStar(ctx, cell.cx, cell.cy, 5, cell.r * 1.02, cell.r * 0.48);
      } else if (isNewlyCharged) {
        ctx.fillStyle = "rgba(52, 211, 153, 0.28)";
        ctx.strokeStyle = "#34d399";
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fde047";
        drawMiniStar(ctx, cell.cx, cell.cy, 5, cell.r * 1.06, cell.r * 0.5);
      } else if (isEmptyTarget) {
        const a = emphasizeEmpty ? (0.45 + 0.45 * pulse) : (0.28 + 0.28 * pulse);
        ctx.fillStyle = `rgba(253, 224, 71, ${(a * 0.35).toFixed(2)})`;
        ctx.strokeStyle = `rgba(253, 224, 71, ${a.toFixed(2)})`;
        ctx.lineWidth = emphasizeEmpty ? 2.6 : 1.8;
        ctx.setLineDash([4, 3]);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = `rgba(253, 224, 71, ${(a * 0.9).toFixed(2)})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(cell.cx, cell.cy, cell.r * (0.55 + 0.14 * pulse), 0, Math.PI * 2);
        ctx.stroke();
      }
    });
  }

  _renderCarryAddContent(ctx, bw, bh, tSec) {
    const wave = this.wave;
    const headerH = this.isCompactH ? 20 : 26;
    const frameW = Math.min(bw - 26, 286);
    const gapBetween = this.isCompactH ? 5 : 8;
    const singleH = Math.max(36, (bh - headerH - 16 - gapBetween) / 2);
    const fx = -frameW / 2;
    const f1Y = -bh / 2 + headerH + 4;
    const f2Y = f1Y + singleH + gapBetween;

    const pulse = 0.5 + 0.5 * Math.sin(tSec * 7);
    const madeTen = wave.charged >= 10;
    const emphasize = this.overshootTimer > 0 || this.assistState.showPulseHint || this.assistState.showTenFrameAssist;

    // 上部シンボルヘッダー（現在チャージ → 目標合計：文字なしで「あと何個？」を示す）
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 ${this.isCompactH ? 13 : 16}px system-ui, sans-serif`;
    ctx.fillStyle = madeTen ? "#fde047" : "#bae6fd";
    const headerText = madeTen
      ? `★10  +  ?  ➔  ${wave.target}`
      : `${wave.charged}  +  ?  ➔  ${wave.target}`;
    ctx.fillText(headerText, 0, -bh / 2 + headerH * 0.56);

    // 1段目テンフレーム（10の壁：ゴールドロック演出）
    ctx.fillStyle = madeTen ? "rgba(250, 204, 21, 0.16)" : "rgba(9, 13, 36, 0.75)";
    ctx.strokeStyle = madeTen ? "#fde047" : "rgba(253, 224, 71, 0.65)";
    ctx.lineWidth = madeTen ? 2.8 : 2;
    ctx.beginPath();
    ctx.roundRect(fx, f1Y, frameW, singleH, 10);
    ctx.fill();
    ctx.stroke();

    this._drawTenFrameGrid(ctx, fx, f1Y, frameW, singleH, (idx, cell) => {
      const isLit = idx < wave.charged;
      ctx.beginPath();
      ctx.roundRect(cell.sx, cell.sy, cell.cellW, cell.cellH, 5);
      if (isLit) {
        ctx.fillStyle = madeTen ? "rgba(253, 224, 71, 0.28)" : "rgba(56, 189, 248, 0.24)";
        ctx.strokeStyle = madeTen ? "#fde047" : "rgba(56, 189, 248, 0.6)";
        ctx.lineWidth = 1.4;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = madeTen ? "#fde047" : "#38bdf8";
        drawMiniStar(ctx, cell.cx, cell.cy, 5, cell.r * 1.02, cell.r * 0.48);
      } else {
        // 10を作るための金色ターゲットソケット (toTen)
        const a = emphasize ? (0.55 + 0.45 * pulse) : (0.4 + 0.4 * pulse);
        ctx.fillStyle = `rgba(253, 224, 71, ${(a * 0.34).toFixed(2)})`;
        ctx.strokeStyle = `rgba(253, 224, 71, ${a.toFixed(2)})`;
        ctx.lineWidth = emphasize ? 2.6 : 2;
        ctx.setLineDash([3, 3]);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });

    // 1段目右端に「10」ゴールドロックバッジ
    ctx.save();
    const badgeX = fx + frameW + 2;
    const badgeY = f1Y + singleH / 2;
    ctx.fillStyle = madeTen ? "#fde047" : "#1e293b";
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = madeTen ? "#0f172a" : "#fde047";
    ctx.font = "900 10px system-ui, sans-serif";
    ctx.fillText("10", badgeX, badgeY + 0.5);
    ctx.restore();

    // 2段目テンフレーム（10を超えた端数 remainder をシアン枠で視覚化）
    ctx.fillStyle = "rgba(9, 13, 36, 0.65)";
    ctx.strokeStyle = madeTen ? "#38bdf8" : "rgba(56, 189, 248, 0.45)";
    ctx.lineWidth = madeTen ? 2.5 : 1.6;
    ctx.beginPath();
    ctx.roundRect(fx, f2Y, frameW, singleH, 10);
    ctx.fill();
    ctx.stroke();

    const remTarget = Math.max(0, wave.target - 10);
    const remCharged = Math.max(0, wave.charged - 10);
    this._drawTenFrameGrid(ctx, fx, f2Y, frameW, singleH, (idx, cell) => {
      if (idx >= remTarget) {
        // 目標外の空きガイド（極薄）
        ctx.fillStyle = "rgba(148, 163, 184, 0.06)";
        ctx.beginPath();
        ctx.roundRect(cell.sx, cell.sy, cell.cellW, cell.cellH, 5);
        ctx.fill();
        return;
      }

      ctx.beginPath();
      ctx.roundRect(cell.sx, cell.sy, cell.cellW, cell.cellH, 5);
      if (idx < remCharged) {
        ctx.fillStyle = "rgba(52, 211, 153, 0.3)";
        ctx.strokeStyle = "#34d399";
        ctx.lineWidth = 1.6;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#34d399";
        drawMiniStar(ctx, cell.cx, cell.cy, 5, cell.r * 1.0, cell.r * 0.48);
      } else {
        // 2段目のシアンターゲットソケット (remainder)
        const boost = madeTen || emphasize ? 1 : 0.65;
        const a = (0.38 + 0.48 * pulse) * boost;
        ctx.fillStyle = `rgba(56, 189, 248, ${(a * 0.35).toFixed(2)})`;
        ctx.strokeStyle = `rgba(56, 189, 248, ${Math.min(1, a + 0.15).toFixed(2)})`;
        ctx.lineWidth = madeTen || emphasize ? 2.5 : 1.8;
        ctx.setLineDash([3, 3]);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });
  }

  _renderBorrowSubContent(ctx, bw, bh, tSec) {
    const wave = this.wave;
    const headerH = this.isCompactH ? 20 : 26;
    const showFrame = this.params.showTenFrame || this.assistState.showTenFrameAssist || this.overshootTimer > 0;
    const pulse = 0.5 + 0.5 * Math.sin(tSec * 7);
    const emphasize = this.overshootTimer > 0 || this.assistState.showPulseHint || this.assistState.showTenFrameAssist;

    // 式のシンボルヘッダー（例: 13 − 5 = ?）
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f5d0fe";
    ctx.font = `900 ${showFrame ? (this.isCompactH ? 14 : 17) : (this.isCompactH ? 24 : 30)}px system-ui, sans-serif`;
    const eqY = showFrame ? (-bh / 2 + headerH * 0.56) : (wave.charged > 0 ? -12 : 0);
    ctx.fillText(`${wave.minuend}  −  ${wave.subtrahend}  =  ?`, 0, eqY);

    if (!showFrame) {
      // 高DDA暗算モード（テンフレーム非表示時でも途中チャージ進捗のみドット表示）
      if (wave.charged > 0) {
        ctx.fillStyle = "#34d399";
        ctx.font = "900 14px system-ui, sans-serif";
        ctx.fillText(`✦ ${wave.charged} / ?`, 0, 22);
      }
      return;
    }

    const frameW = Math.min(bw - 24, 286);
    const gapBetween = this.isCompactH ? 5 : 8;
    const singleH = Math.max(36, (bh - headerH - 16 - gapBetween) / 2);
    const fx = -frameW / 2;
    const f1Y = -bh / 2 + headerH + 4;
    const f2Y = f1Y + singleH + gapBetween;

    const fromTen = wave.cherrySplit?.fromTen ?? Math.max(0, 10 - wave.subtrahend);
    const ones = wave.cherrySplit?.ones ?? Math.max(0, wave.minuend - 10);

    // 1段目テンフレーム（10個のうち subtrahend 個をレーザー切断し、残り fromTen 個を強調）
    ctx.fillStyle = "rgba(9, 13, 36, 0.72)";
    ctx.strokeStyle = "rgba(192, 132, 252, 0.65)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(fx, f1Y, frameW, singleH, 10);
    ctx.fill();
    ctx.stroke();

    this._drawTenFrameGrid(ctx, fx, f1Y, frameW, singleH, (idx, cell) => {
      const isSlicedOut = idx >= fromTen; // 1段目から引かれた subtrahend 個
      ctx.beginPath();
      ctx.roundRect(cell.sx, cell.sy, cell.cellW, cell.cellH, 5);

      if (isSlicedOut) {
        // レーザー切断済み（半透明＋破線枠＋斜線カット）
        ctx.fillStyle = "rgba(251, 113, 133, 0.12)";
        ctx.strokeStyle = "rgba(251, 113, 133, 0.45)";
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = "rgba(251, 113, 133, 0.78)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cell.sx + 4, cell.sy + cell.cellH - 4);
        ctx.lineTo(cell.sx + cell.cellW - 4, cell.sy + 4);
        ctx.stroke();
      } else {
        // 残ったターゲットソケット（fromTen の一部）
        const isFilled = idx < wave.charged;
        if (isFilled) {
          ctx.fillStyle = "rgba(52, 211, 153, 0.3)";
          ctx.strokeStyle = "#34d399";
          ctx.lineWidth = 1.8;
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#34d399";
          drawMiniStar(ctx, cell.cx, cell.cy, 5, cell.r * 1.0, cell.r * 0.48);
        } else {
          const a = emphasize ? (0.55 + 0.45 * pulse) : (0.42 + 0.42 * pulse);
          ctx.fillStyle = `rgba(253, 224, 71, ${(a * 0.34).toFixed(2)})`;
          ctx.strokeStyle = `rgba(253, 224, 71, ${a.toFixed(2)})`;
          ctx.lineWidth = emphasize ? 2.5 : 2;
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = `rgba(253, 224, 71, ${Math.min(1, a + 0.15).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(cell.cx, cell.cy, cell.r * 0.56, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    });

    // 2段目テンフレーム（元の端数 ones 個も残存ターゲットソケットとして強調）
    ctx.fillStyle = "rgba(9, 13, 36, 0.64)";
    ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(fx, f2Y, frameW, singleH, 10);
    ctx.fill();
    ctx.stroke();

    this._drawTenFrameGrid(ctx, fx, f2Y, frameW, singleH, (idx, cell) => {
      if (idx >= ones) {
        ctx.fillStyle = "rgba(148, 163, 184, 0.06)";
        ctx.beginPath();
        ctx.roundRect(cell.sx, cell.sy, cell.cellW, cell.cellH, 5);
        ctx.fill();
        return;
      }

      const targetOrderIdx = fromTen + idx;
      const isFilled = targetOrderIdx < wave.charged;
      ctx.beginPath();
      ctx.roundRect(cell.sx, cell.sy, cell.cellW, cell.cellH, 5);

      if (isFilled) {
        ctx.fillStyle = "rgba(52, 211, 153, 0.3)";
        ctx.strokeStyle = "#34d399";
        ctx.lineWidth = 1.8;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#34d399";
        drawMiniStar(ctx, cell.cx, cell.cy, 5, cell.r * 1.0, cell.r * 0.48);
      } else {
        const a = emphasize ? (0.55 + 0.45 * pulse) : (0.42 + 0.42 * pulse);
        ctx.fillStyle = `rgba(56, 189, 248, ${(a * 0.34).toFixed(2)})`;
        ctx.strokeStyle = `rgba(56, 189, 248, ${a.toFixed(2)})`;
        ctx.lineWidth = emphasize ? 2.5 : 2;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = `rgba(125, 211, 252, ${Math.min(1, a + 0.15).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(cell.cx, cell.cy, cell.r * 0.56, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  _renderActiveBeam(ctx, tSec) {
    const b = this.activeBeam;
    const t = b.progress;
    const ease = 1 - Math.pow(1 - t, 2);
    const headX = b.startX + (b.targetX - b.startX) * ease;
    const headY = b.startY + (b.targetY - b.startY) * ease;
    const tailT = Math.max(0, ease - 0.55);
    const tailX = b.startX + (b.targetX - b.startX) * tailT;
    const tailY = b.startY + (b.targetY - b.startY) * tailT;

    ctx.save();
    // 外側レーザーグロー
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 16;
    ctx.lineCap = "round";
    ctx.globalAlpha = 0.42;
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(headX, headY);
    ctx.stroke();

    // コアビーム
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 6.5;
    ctx.shadowColor = b.color;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(headX, headY);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // ビーム先端のエネルギー球＋数字
    const r = Math.max(14, this.orbRadius * 0.68);
    ctx.fillStyle = b.color;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(headX, headY, r + Math.sin(tSec * 40) * 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#0f172a";
    ctx.font = `900 ${Math.round(r * 1.05)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(b.value), headX, headY + 1);
    ctx.restore();
  }

  _renderMergeTether(ctx, tSec) {
    const dragged = this.handOrbs.find((o) => o.id === this.dragOrbId);
    const target = this.handOrbs.find((o) => o.id === this.mergeCandidateId);
    if (!dragged || !target) return;

    const previewSum = dragged.value + target.value;
    const isOverflow = previewSum > NUMBEAM_ORB_MAX_VALUE;
    const color = isOverflow ? "#fb7185" : "#fde047";
    const mx = (dragged.x + target.x) / 2;
    const my = (dragged.y + target.y) / 2 - this.orbRadius - 12;

    ctx.save();
    // 磁力テザーライン
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(dragged.x, dragged.y);
    ctx.lineTo(target.x, target.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // ターゲット側の磁力融合リング
    const pulse = 1 + 0.12 * Math.sin(tSec * 14);
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(target.x, target.y, (target.radius + 7) * pulse, 0, Math.PI * 2);
    ctx.stroke();

    // 融合プレビューバブル
    ctx.fillStyle = isOverflow ? "#881337" : "#fef08a";
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(mx - 28, my - 13, 56, 26, 13);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isOverflow ? "#fecdd3" : "#0f172a";
    ctx.font = "900 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(isOverflow ? "MAX!" : `=${previewSum}`, mx, my + 0.5);
    ctx.restore();
  }

  _renderHandOrb(ctx, orb, tSec, hintPlan) {
    const isDragged = orb.id === this.dragOrbId;
    const isMergeTarget = orb.id === this.mergeCandidateId;
    const pal = orb.isMerged ? MERGED_PALETTE : ORB_PALETTE[orb.paletteIndex % ORB_PALETTE.length];

    const isHinted = this.assistState.showPulseHint && hintPlan && (
      hintPlan.orb?.id === orb.id ||
      hintPlan.fromOrb?.id === orb.id ||
      hintPlan.toOrb?.id === orb.id
    );
    const pulse = 0.5 + 0.5 * Math.sin(tSec * 7.5);
    const r = orb.radius * orb.scale * (isDragged ? 1.09 : 1);

    ctx.save();
    ctx.translate(orb.x, orb.y);

    // ヒント脈動リング
    if (isHinted && !isDragged) {
      ctx.strokeStyle = `rgba(253, 224, 71, ${(0.45 + 0.5 * pulse).toFixed(2)})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, r + 5 + pulse * 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 外側オーラ
    ctx.fillStyle = pal.glow;
    ctx.beginPath();
    ctx.arc(0, 0, r + (isDragged || isMergeTarget ? 7 : 3), 0, Math.PI * 2);
    ctx.fill();

    // オーブ本体（立体グラデーション）
    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.32, r * 0.15, 0, 0, r);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.28, pal.fill);
    grad.addColorStop(1, pal.core);
    ctx.fillStyle = grad;
    ctx.strokeStyle = isDragged ? "#ffffff" : pal.stroke;
    ctx.lineWidth = isDragged ? 3.5 : 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // サブタイジング用ドット表示（DDA showDotsOnOrb / dotOpacity に応じて段階フェード）
    const dotAlpha = this.assistState.showTenFrameAssist
      ? Math.max(0.75, this.params.dotOpacity)
      : this.params.dotOpacity;
    const showDots = orb.value <= 10 && dotAlpha > 0.05 && orb.dots && orb.dots.length > 0;

    if (showDots) {
      // 上部にミニドット、下部に数字のハイブリッド表示（数と量を直結）
      const dotBoxW = r * 1.15;
      const dotBoxH = r * 0.56;
      const dotLeft = -dotBoxW / 2;
      const dotTop = -r * 0.68;
      const dotR = Math.max(2, Math.min(3.3, r * 0.105));
      ctx.save();
      ctx.globalAlpha = dotAlpha;
      ctx.fillStyle = "#0f172a";
      for (const pt of orb.dots) {
        ctx.beginPath();
        ctx.arc(dotLeft + pt.x * dotBoxW, dotTop + pt.y * dotBoxH, dotR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      ctx.fillStyle = "#0f172a";
      ctx.font = `900 ${Math.round(r * 0.86)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(orb.value), 0, r * 0.3);
    } else {
      ctx.fillStyle = "#0f172a";
      ctx.font = `900 ${Math.round(r * 1.02)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(orb.value), 0, 1);
    }

    // 長押し分解プログレスリング
    if (isDragged && orb.isMerged && this.dragHoldTimer > 0.08 && this.dragMovedDist < TAP_MAX_DIST) {
      const holdFrac = Math.min(1, this.dragHoldTimer / LONG_PRESS_SPLIT_SEC);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, r + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * holdFrac);
      ctx.stroke();
    }

    ctx.restore();

    // 合体オーブの手動分解バッジ（✂）
    if (orb.isMerged && orb.parts.length > 1 && !isDragged) {
      const badge = this._getSplitBadgePos(orb);
      const isSplitHint = hintPlan?.type === "split" && hintPlan.orb?.id === orb.id;
      ctx.save();
      ctx.fillStyle = isSplitHint ? "#fde047" : "#1e293b";
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = isSplitHint ? 2.5 : 1.8;
      ctx.beginPath();
      ctx.arc(badge.x, badge.y, badge.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isSplitHint ? "#0f172a" : "#fde047";
      ctx.font = "900 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("✂", badge.x, badge.y + 0.5);
      ctx.restore();
    }
  }

  _renderHandGuide(ctx, hintPlan, tSec) {
    ctx.save();
    ctx.font = "32px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = 8;

    if (hintPlan.type === "merge" && hintPlan.fromOrb && hintPlan.toOrb) {
      const cycle = (tSec * 0.85) % 1;
      const ease = cycle < 0.75 ? (cycle / 0.75) : 1;
      const smooth = ease * ease * (3 - 2 * ease);
      const fx = hintPlan.fromOrb.x;
      const fy = hintPlan.fromOrb.y;
      const tx = hintPlan.toOrb.x;
      const ty = hintPlan.toOrb.y;
      const arcH = 34;

      // ドラッグ軌道の点線アーチ（2次ベジェを折れ線近似してCanvasモック互換性も確保）
      const cpX = (fx + tx) / 2;
      const cpY = Math.min(fy, ty) - arcH - 12;
      ctx.strokeStyle = "rgba(253, 224, 71, 0.75)";
      ctx.lineWidth = 3;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      const segs = 12;
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const inv = 1 - u;
        const px = inv * inv * fx + 2 * inv * u * cpX + u * u * tx;
        const py = inv * inv * (fy - 4) + 2 * inv * u * cpY + u * u * (ty - 4);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      const gx = fx + (tx - fx) * smooth;
      const gy = fy + (ty - fy) * smooth - Math.sin(smooth * Math.PI) * arcH;
      ctx.fillText("👆", gx + 8, gy + 24);
    } else if (hintPlan.type === "split" && hintPlan.orb) {
      const badge = this._getSplitBadgePos(hintPlan.orb);
      const bob = Math.abs(Math.sin(tSec * 4.5)) * 10;
      ctx.fillText("👆", badge.x + 8, badge.y + 22 + bob);
    } else if (hintPlan.orb) {
      const ox = hintPlan.orb.x;
      const oy = hintPlan.orb.y;
      const cycle = (tSec * 1.1) % 1;
      const slideUp = Math.sin(cycle * Math.PI) * 32;

      // 上方向ビーム軌道ガイド
      ctx.strokeStyle = "rgba(253, 224, 71, 0.62)";
      ctx.lineWidth = 3;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(ox, oy - this.orbRadius - 4);
      ctx.lineTo(this.block.x + this.block.w / 2, this.block.y + this.block.h + 6);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillText("👆", ox + 10, oy + 26 - slideUp);
    }

    ctx.restore();
  }
}
