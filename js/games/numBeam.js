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
const WOBBLE_TAP_MAX_DIST = 34;
const WOBBLE_TAP_MAX_DX = 24;
const CANCEL_DRAG_DOWN_DY = 14;
const LONG_PRESS_SPLIT_SEC = 0.55;
const WAVE_CLEAR_DURATION = 0.58;
const BEAM_AFTERGLOW_SEC = 0.28;
const CELL_POP_DURATION = 0.34;
const MUZZLE_FLASH_SEC = 0.22;

const STAR_ALPHA_PALETTE = Array.from(
  { length: 10 },
  (_, i) => `rgba(226, 232, 240, ${(0.22 + (i / 9) * 0.55).toFixed(2)})`
);

const NO_POP_STATE = Object.freeze({ scale: 1, glow: 0 });

export class NumBeamGame {
  constructor(canvas, { storage, synth, onProgress, onComplete } = {}) {
    this.canvas = canvas;
    this.storage = storage;
    this.synth = synth;
    this.onProgress = onProgress || null;
    this.onComplete = onComplete || null;

    this.fx = new JuiceFX();
    this.bgStars = this._createBgStars(52);
    this._bgCanvas = null;
    this._bgCtx = null;
    this._bgCacheKey = "";
    this._plateGradCache = null;
    this._orbGradCache = new WeakMap();
    this._hintPlanCache = null;
    this._hintPlanKey = "";
    this._hintVersion = 0;
    this.destroyed = false;

    // セッション進捗
    this.waveIndex = 0;
    this.firstTryClears = 0;
    this.hadMissInWave = false;
    this.sessionHits = 0;
    this.sessionAttempts = 0;
    this.combo = 0;
    this.fx.setCombo(0);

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
    this.prevSubtrahend = null;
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

    // 発射中のレーザービーム & 着弾アフターグロー & 戻りバウンスオーブ
    this.activeBeam = null;
    this.beamAfterglow = [];
    this.muzzleFlash = null;
    this.bouncingOrbs = [];
    this.beamTrailGlow = 0;
    this.dockRecoilT = 0;

    // ソケット着火ポップ演出タイマー
    this.cellPopTimer = 0;
    this.cellPopDuration = CELL_POP_DURATION;
    this.cellPopFrom = 0;
    this.cellPopTo = 0;

    // 演出タイマー
    this.step10Timer = 0;
    this.overshootTimer = 0;
    this.overshootHintValue = 0;
    this.waveStartTime = 0;

    // 段階アシスト・初回指ガイド・メカニズム別初回誘導
    this.isFirstEverStep = false;
    this.isFirstSession = false;
    this.hasCompletedMergeIntro = false;
    this.hasSeenCarryIntro = false;
    this.isMergeIntroStep = false;
    this.isCarryIntroStep = false;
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
    this.canvas.addEventListener("pointercancel", this._onPointerCancel);
    this.canvas.addEventListener("lostpointercapture", this._onLostPointerCapture);
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("pointerup", this._onPointerUp);
      window.addEventListener("pointercancel", this._onPointerCancel);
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
    const safeW = Math.max(120, Number.isFinite(w) && w > 0 ? w : 375);
    const safeH = Math.max(120, Number.isFinite(h) && h > 0 ? h : 600);
    this.isCompactH = safeH < 420;
    const isTinyW = safeW < 280;
    const isTinyH = safeH < 260;

    const orbCount = Math.max(3, this.handOrbs.length || this.params.orbCount || 4);
    const gapBetweenOrbs = isTinyW
      ? 2
      : (this.isCompactH
        ? (orbCount >= 5 ? 12 : 10)
        : (orbCount >= 6 ? 13 : orbCount === 5 ? 14 : 12));
    const sidePad = isTinyW ? 8 : (this.isCompactH ? 20 : 18);
    const maxRadiusByW = Math.max(
      8,
      Math.floor((safeW - sidePad - Math.max(0, orbCount - 1) * gapBetweenOrbs) / (orbCount * 2))
    );
    const preferredR = this.isCompactH
      ? 25
      : (orbCount <= 4 ? 34 : orbCount === 5 ? 28 : 24);
    // 通常幅では最小タッチ径 48px (半径 24px) を保証し、極狭幅(200px等)では重なり防止のため maxRadiusByW を上限にする
    const minR = isTinyW ? Math.min(24, maxRadiusByW) : 24;
    this.orbRadius = Math.max(minR, Math.min(preferredR, maxRadiusByW));

    const bottomPad = isTinyH ? 6 : (this.isCompactH ? 10 : 18);
    this.dockY = safeH - this.orbRadius - bottomPad;
    const dockTop = this.dockY - this.orbRadius;

    // 発射ラインと星雲ブロック下降下限（縦画面では合体ドラッグ誤発射防止のため十分離す）
    this.blockStartY = isTinyH ? 6 : (this.isCompactH ? 10 : 22);
    this.launchLineY = Math.max(this.blockStartY + 52, dockTop - (isTinyH ? 12 : (this.isCompactH ? 18 : 48)));

    const isTwoFrame = this._isTwoTenFrameMode();
    const maxBlockSpace = Math.max(40, this.launchLineY - this.blockStartY - (isTinyH ? 8 : (this.isCompactH ? 16 : 36)));
    if (this.isCompactH) {
      this.blockH = Math.min(maxBlockSpace, isTwoFrame ? 124 : 96);
    } else {
      // 縦画面の中央余白を活用し、テンフレームのセルが正方形寄り(1.4:1以内)になるよう拡大
      this.blockH = Math.min(maxBlockSpace, isTwoFrame ? 230 : 164);
    }
    this.blockW = Math.max(80, Math.min(safeW - (isTinyW ? 16 : 28), this.isCompactH ? 336 : 348));

    const beamClearance = isTinyH ? 8 : (this.isCompactH ? 14 : 30);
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

    const safeW = Number.isFinite(w) && w > 0 ? w : 375;
    const isTinyW = safeW < 280;
    const sideMargin = isTinyW ? 4 : Math.max(8, Math.min(24, safeW * (n >= 6 ? 0.024 : 0.035)));
    const maxR = n > 1
      ? Math.max(8, Math.floor((safeW - sideMargin * 2 - (n - 1) * 2) / (n * 2)))
      : this.orbRadius;
    const r = Math.min(this.orbRadius, maxR);
    this.orbRadius = r;

    const usableW = Math.max(r * 2, safeW - sideMargin * 2);
    const maxSpan = n > 1 ? (usableW - r * 2) / (n - 1) : 0;
    const idealGap = isTinyW ? 4 : (this.isCompactH ? 12 : 14);
    const idealSpacing = r * 2 + idealGap;
    const spacing = n > 1 ? Math.min(idealSpacing, Math.max(r * 2 + 2, maxSpan)) : 0;
    const totalW = spacing * (n - 1);
    const startX = (safeW - totalW) / 2;
    const edgePad = isTinyW ? sideMargin : 8;

    for (let i = 0; i < n; i++) {
      const orb = this.handOrbs[i];
      const hx = Math.max(r + edgePad, Math.min(safeW - r - edgePad, startX + i * spacing));
      const hy = this.dockY;
      orb.homeX = hx;
      orb.homeY = hy;
      orb.radius = r;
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
    this.fx.setCombo(0);
    this.prevTarget = null;
    this.prevBase = null;
    this.prevAddend = null;
    this.prevSubtrahend = null;
    this.hasCompletedMergeIntro = false;
    this.hasSeenCarryIntro = false;
    this.isMergeIntroStep = false;
    this.isCarryIntroStep = false;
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
    this.canvas.removeEventListener("lostpointercapture", this._onLostPointerCapture);
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("pointerup", this._onPointerUp);
      window.removeEventListener("pointercancel", this._onPointerCancel);
      window.removeEventListener("blur", this._onWindowBlur);
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", this._onVisibilityChange);
    }
    this._bgCanvas = null;
    this._bgCtx = null;
    this._plateGradCache = null;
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
    const isFirstSession = plays === 0;
    this.isFirstSession = isFirstSession;
    const isFirstEver = this.waveIndex === 0 && isFirstSession;

    this.wave = generateNumBeamWave(
      this.params,
      {
        isOnboarding: isFirstEver,
        prevTarget: this.prevTarget,
        prevBase: this.prevBase,
        prevAddend: this.prevAddend,
        prevSubtrahend: this.prevSubtrahend
      },
      Math.random
    );

    this.prevTarget = this.wave.target;
    this.prevBase = this.wave.base;
    this.prevAddend = this.wave.addend;
    this.prevSubtrahend = this.wave.subtrahend;

    this.handOrbs = this.wave.handOrbs.map((raw, idx) => this._createVisualOrb(raw, idx));
    this.phase = "play";
    this.phaseTimer = 0;
    this.hadMissInWave = false;
    this.activeBeam = null;
    this.beamAfterglow = [];
    this.muzzleFlash = null;
    this.bouncingOrbs = [];
    this.beamTrailGlow = 0;
    this.dockRecoilT = 0;
    this.cellPopTimer = 0;
    this.cellPopFrom = 0;
    this.cellPopTo = 0;
    this.step10Timer = 0;
    this.overshootTimer = 0;
    this.overshootHintValue = 0;
    this.waveStartTime = performance.now();

    const initialHintPlan = this._resolveHintPlan();
    this.isFirstEverStep = isFirstEver;
    this.isMergeIntroStep = Boolean(
      isFirstSession &&
      !this.hasCompletedMergeIntro &&
      initialHintPlan?.type === "merge"
    );
    this.isCarryIntroStep = Boolean(
      isFirstSession &&
      !this.hasSeenCarryIntro &&
      this.wave.mode === NUMBEAM_MODES.CARRY_ADD
    );
    if (this.isCarryIntroStep) {
      this.hasSeenCarryIntro = true;
    }
    this.idleTimer = 0;
    this.consecutiveMisses = 0;
    this.safetyTriggered = false;
    this.assistState = computeNumBeamAssist({
      isFirstEver: this.isFirstEverStep,
      isMechanicIntro: this.isMergeIntroStep || this.isCarryIntroStep,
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
    const spawnValueSet = new Set(spawnValues);
    const protectedIds = new Set();
    for (const val of spawnValues) {
      while (this.handOrbs.length >= 6) {
        // 今回追加した解構成オーブや必要値は除外してダミーオーブを入れ替える
        let dummyIdx = this.handOrbs.findIndex(
          (o) => !protectedIds.has(o.id) && o.value !== needed && !spawnValueSet.has(o.value)
        );
        if (dummyIdx < 0) {
          dummyIdx = this.handOrbs.findIndex((o) => !protectedIds.has(o.id) && o.value !== needed);
        }
        if (dummyIdx < 0) {
          dummyIdx = this.handOrbs.findIndex((o) => !protectedIds.has(o.id));
        }
        if (dummyIdx >= 0) {
          this.handOrbs.splice(dummyIdx, 1);
        } else {
          break;
        }
      }
      const orb = this._createVisualOrb(
        { id: `nb_replenish_${this._orbSeq++}`, value: val, parts: [val], isMerged: false },
        this._orbSeq
      );
      orb.x = (this.loop?.width || 375) / 2;
      orb.y = this.dockY + 24;
      orb.scale = 0.25;
      orb._positioned = true;
      protectedIds.add(orb.id);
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
      x: orb.x + orb.radius * 0.56,
      y: orb.y - orb.radius * (this.isCompactH ? 0.88 : 0.98),
      r: 13,
      hitR: 22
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

  _handleLostPointerCapture(e) {
    const pointerId = e?.pointerId;
    if (this.activePointerId !== null && (pointerId === undefined || pointerId === this.activePointerId)) {
      this._releasePointer(this.activePointerId);
    }
  }

  _handleInterruptReset() {
    if (this.activePointerId !== null) {
      this._releasePointer(this.activePointerId);
    } else {
      this._resetDragState();
    }
  }

  _handlePointerDown(e) {
    if (this.destroyed || this.phase !== "play") return;
    if (this.loop && (this.loop.width <= 0 || this.loop.height <= 0)) return;
    if (!Number.isFinite(e?.clientX) || !Number.isFinite(e?.clientY)) return;
    const rect = this.canvas?.getBoundingClientRect?.();
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return;

    e.preventDefault();
    this.synth?.unlock?.();

    // マルチタッチ隔離：既に別の指で操作中なら完全無視
    if (this.activePointerId !== null) return;
    // ビーム飛翔中・step10祝福演出中は二重発射を防止
    if (this.activeBeam || this.step10Timer > 0) return;

    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // 1. 手元オーブのヒット候補を先に探索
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

    // 2. 合体オーブの手動分解バッジ（✂）タップ判定（44px直径=半径22pxを保証、オーブ中心コア直撃時のみ発射/ドラッグ優先）
    let bestBadgeOrb = null;
    let bestBadgeDist = Infinity;
    for (const orb of this.handOrbs) {
      if (!orb.isMerged || orb.parts.length <= 1) continue;
      const badge = this._getSplitBadgePos(orb);
      const dBadge = Math.hypot(x - badge.x, y - badge.y);
      const hitR = badge.hitR || 22;
      if (dBadge > hitR) continue;
      const dOrb = Math.hypot(x - orb.x, y - orb.y);
      const isDeepOrbCore = dOrb <= orb.radius * 0.52 && dBadge > badge.r + 2 && dBadge > dOrb;
      if (!isDeepOrbCore && dBadge < bestBadgeDist) {
        bestBadgeDist = dBadge;
        bestBadgeOrb = orb;
      }
    }
    if (bestBadgeOrb) {
      this.idleTimer = 0;
      this._splitMergedOrb(bestBadgeOrb.id);
      return;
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
    this.fx.clearTrail("dragOrb");

    try {
      this.canvas.setPointerCapture?.(pointerId);
    } catch (_) {}

    this.synth?.playTap?.();
  }

  _handlePointerMove(e) {
    const pointerId = e?.pointerId ?? 0;
    if (this.destroyed || this.activePointerId === null || pointerId !== this.activePointerId) return;
    if (!Number.isFinite(e?.clientX) || !Number.isFinite(e?.clientY)) return;
    const rect = this.canvas?.getBoundingClientRect?.();
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return;
    e.preventDefault();

    const orb = this.handOrbs.find((o) => o.id === this.dragOrbId);
    if (!orb) return;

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
    this.fx.emitTrail("dragOrb", orb.x, orb.y, {
      color: orb.isMerged ? "#fde047" : "#38bdf8",
      width: 10,
      life: 0.22,
      spark: true
    });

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
    const startX = this.dragStartX;
    const startY = this.dragStartY;
    const rect = this.canvas?.getBoundingClientRect?.();
    const hasFinite = rect && rect.width > 0 && rect.height > 0 && Number.isFinite(e?.clientX) && Number.isFinite(e?.clientY);
    const endX = hasFinite ? e.clientX - rect.left : this.dragCurrentX;
    const endY = hasFinite ? e.clientY - rect.top : this.dragCurrentY;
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

    // 2. 短タップ (< 14px)・揺れを伴うタップ (< 34px, 横ズレ小, 下キャンセル以外)・上向きフリックでビーム発射
    //    合体ドラッグ中の横弧移動や明確な横・下キャンセルドラッグは誤発射させない
    const isShortTap = movedDist < TAP_MAX_DIST;
    const dyUp = startY - endY;
    const dxAbs = Math.abs(endX - startX);
    const isWobblyTap =
      !candidateId &&
      movedDist < WOBBLE_TAP_MAX_DIST &&
      dxAbs < WOBBLE_TAP_MAX_DX &&
      dyUp >= -CANCEL_DRAG_DOWN_DY;
    const minFlickDy = this.isCompactH ? 32 : 34;
    const isVerticalDominant = dyUp >= minFlickDy && dyUp >= dxAbs * 1.25;
    const isClearAboveLaunch = endY <= this.launchLineY - (this.isCompactH ? 12 : 24) && dyUp >= minFlickDy && dyUp >= dxAbs * 0.85;
    const isUpwardFlick = isVerticalDominant || isClearAboveLaunch;
    if (isShortTap || isWobblyTap || isUpwardFlick) {
      this._fireBeamFromOrb(orb);
      return;
    }
    // 明確な横・下キャンセル帰還時は弾性フィードバックを与えて無反応感を防ぐ（_update で補間）
    orb.scale = 1.16;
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

    this.hasCompletedMergeIntro = true;
    this.isMergeIntroStep = false;
    this.idleTimer = 0;
    this.assistState = computeNumBeamAssist({
      isFirstEver: this.isFirstEverStep,
      isMechanicIntro: this.isCarryIntroStep,
      idleSec: 0,
      consecutiveMisses: this.consecutiveMisses,
      safetyTriggered: this.safetyTriggered
    });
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

  _triggerSocketPop(fromIdx, toIdx) {
    if (toIdx <= fromIdx) return;
    this.cellPopTimer = this.cellPopDuration;
    this.cellPopFrom = fromIdx;
    this.cellPopTo = toIdx;
  }

  _getSocketPop(orderIdx) {
    if (this.cellPopTimer <= 0 || orderIdx < this.cellPopFrom || orderIdx >= this.cellPopTo) {
      return NO_POP_STATE;
    }
    const span = Math.max(1, this.cellPopTo - this.cellPopFrom);
    const localIdx = orderIdx - this.cellPopFrom;
    const elapsed = Math.max(0, Math.min(1, 1 - this.cellPopTimer / this.cellPopDuration));
    const stagger = span > 1 ? (localIdx / span) * 0.24 : 0;
    const u = Math.max(0, Math.min(1, (elapsed - stagger) / (1 - stagger)));
    const pulse = Math.sin(u * Math.PI);
    const out = this._popActive || (this._popActive = { scale: 1, glow: 0 });
    out.scale = 1 + 0.34 * pulse;
    out.glow = pulse;
    return out;
  }

  _fireBeamFromOrb(orb) {
    if (this.activeBeam || !this.wave) return;

    const idx = this.handOrbs.indexOf(orb);
    if (idx === -1) return;
    this.handOrbs.splice(idx, 1);

    const pal = orb.isMerged ? MERGED_PALETTE : ORB_PALETTE[orb.paletteIndex % ORB_PALETTE.length];
    const targetX = this.block.x + this.block.w / 2;
    const targetY = this.block.y + this.block.h * 0.78;
    const isMerged = Boolean(orb.isMerged);

    this.activeBeam = {
      orb,
      value: orb.value,
      isMerged,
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
    this.dockRecoilT = 1;
    this.muzzleFlash = {
      x: orb.x,
      y: orb.y,
      color: pal.fill,
      stroke: pal.stroke,
      isMerged,
      life: MUZZLE_FLASH_SEC,
      maxLife: MUZZLE_FLASH_SEC
    };
    this.idleTimer = 0;
    this.fx.clearTrail("activeBeam");

    // 発射元マズルフラッシュ＆リコイルリング
    this.fx.ring(orb.x, orb.y, {
      color: pal.fill,
      startR: orb.radius * 0.45,
      endR: orb.radius * (isMerged ? 2.1 : 1.7),
      lineWidth: isMerged ? 5 : 4,
      life: 0.28
    });
    this.fx.burst(orb.x, orb.y, {
      count: isMerged ? 12 : 8,
      colors: [pal.fill, "#ffffff", pal.stroke],
      speed: isMerged ? 160 : 120,
      gravity: 0,
      size: isMerged ? 4.5 : 3.5,
      life: 0.24
    });
    this.synth?.playBeamFire?.(Math.max(1, this.combo + 1), isMerged);
  }

  _resolveBeamImpact(beam) {
    if (!this.wave || this.destroyed) return;
    const prevCharged = this.wave.charged;
    const evalRes = evaluateBeamShot(this.wave, beam.value);
    const reactionMs = Math.max(150, performance.now() - this.waveStartTime);
    const ix = beam.targetX;
    const iy = beam.targetY;

    // 発射元から着弾点までの貫通残光（beamAfterglow）と受光グローを統合
    const isMiss = evalRes.outcome === "miss";
    const afterLife = isMiss ? 0.20 : BEAM_AFTERGLOW_SEC;
    this.beamAfterglow.push({
      startX: beam.startX,
      startY: beam.startY,
      targetX: ix,
      targetY: iy,
      color: isMiss ? "#fb7185" : beam.color,
      stroke: isMiss ? "#fecdd3" : beam.stroke,
      isMerged: Boolean(beam.isMerged),
      outcome: evalRes.outcome,
      life: afterLife,
      maxLife: afterLife
    });
    this.beamTrailGlow = isMiss ? 0.65 : 1;

    if (evalRes.outcome === "clear") {
      this.wave.charged = evalRes.nextCharged;
      this._triggerSocketPop(prevCharged, evalRes.nextCharged);
      this.sessionAttempts += 1;
      this.sessionHits += 1;
      this.combo += 1;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.fx.setCombo(this.combo);
      if (!this.hadMissInWave) {
        this.firstTryClears += 1;
      }

      this.isFirstEverStep = false;
      this.isMergeIntroStep = false;
      this.isCarryIntroStep = false;
      this.idleTimer = 0;
      this.consecutiveMisses = 0;
      this.safetyTriggered = false;
      this.assistState = computeNumBeamAssist({ isFirstEver: false, isMechanicIntro: false, idleSec: 0, consecutiveMisses: 0, safetyTriggered: false });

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
      this.fx.confetti(ix, iy, {
        count: 28,
        spreadX: 220
      });
      this.fx.pulseVignette("#fde047", 0.28);
      this.fx.floatSymbol(ix, iy - 16, this.combo >= 3 ? `★×${this.combo}` : "★", "#fde047", 1.35);
      this.synth?.playGateClear?.(this.combo);

      this.phase = "waveClear";
      this.phaseTimer = 0;
      this._emitProgress();
      return;
    }

    if (evalRes.outcome === "step10") {
      this.wave.charged = evalRes.nextCharged;
      this._triggerSocketPop(prevCharged, evalRes.nextCharged);
      this.isFirstEverStep = false;
      this.isMergeIntroStep = false;
      this.isCarryIntroStep = false;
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
      this.fx.confetti(ix, iy, {
        count: 20,
        spreadX: 180,
        colors: ["#fde047", "#f59e0b", "#ffffff", "#38bdf8"]
      });
      this.fx.floatSymbol(ix, iy - 16, "★10!", "#fde047", 1.32);
      this.synth?.playCatch?.(Math.min(7, this.combo + 2));

      this._computeLayout(this.loop.width, this.loop.height);
      this._ensureSolvableHand();
      return;
    }

    if (evalRes.outcome === "charge") {
      this.wave.charged = evalRes.nextCharged;
      this._triggerSocketPop(prevCharged, evalRes.nextCharged);
      this.isFirstEverStep = false;
      this.isMergeIntroStep = false;
      this.isCarryIntroStep = false;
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
    this.fx.setCombo(0);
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
      isMechanicIntro: this.isMergeIntroStep || this.isCarryIntroStep,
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
    if (this.dockRecoilT > 0) this.dockRecoilT = Math.max(0, this.dockRecoilT - dt * 5.0);
    if (this.cellPopTimer > 0) this.cellPopTimer = Math.max(0, this.cellPopTimer - dt);
    if (this.step10Timer > 0) this.step10Timer = Math.max(0, this.step10Timer - dt);
    if (this.overshootTimer > 0) this.overshootTimer = Math.max(0, this.overshootTimer - dt);

    if (this.muzzleFlash) {
      this.muzzleFlash.life -= dt;
      if (this.muzzleFlash.life <= 0) this.muzzleFlash = null;
    }

    for (let i = this.beamAfterglow.length - 1; i >= 0; i--) {
      this.beamAfterglow[i].life -= dt;
      if (this.beamAfterglow[i].life <= 0) {
        this.beamAfterglow.splice(i, 1);
      }
    }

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

    // 手元オーブの弾性帰還・ポップスケール補間（Set/map生成をゼロ化）
    const bouncingCount = this.bouncingOrbs.length;
    for (let i = 0; i < this.handOrbs.length; i++) {
      const orb = this.handOrbs[i];
      orb.scale += (1 - orb.scale) * Math.min(1, dt * 12);
      if (orb.id === this.dragOrbId) continue;
      let isBouncing = false;
      if (bouncingCount > 0) {
        for (let bi = 0; bi < bouncingCount; bi++) {
          if (this.bouncingOrbs[bi].orb.id === orb.id) {
            isBouncing = true;
            break;
          }
        }
      }
      if (!isBouncing) {
        orb.x += (orb.homeX - orb.x) * Math.min(1, dt * 14);
        orb.y += (orb.homeY - orb.y) * Math.min(1, dt * 14);
      }
    }

    // 発射中ビーム進行
    if (this.activeBeam) {
      this.activeBeam.progress = Math.min(1, this.activeBeam.progress + dt / this.activeBeam.duration);
      const ease = 1 - Math.pow(1 - this.activeBeam.progress, 2);
      const bx = this.activeBeam.startX + (this.activeBeam.targetX - this.activeBeam.startX) * ease;
      const by = this.activeBeam.startY + (this.activeBeam.targetY - this.activeBeam.startY) * ease;
      this.fx.emitTrail("activeBeam", bx, by, {
        color: this.activeBeam.color,
        width: 12,
        life: 0.22,
        spark: true
      });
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
        isMechanicIntro: this.isMergeIntroStep || this.isCarryIntroStep,
        idleSec: this.idleTimer,
        consecutiveMisses: this.consecutiveMisses,
        safetyTriggered: this.safetyTriggered
      });

      // 星雲ブロックのゆっくり降下（初回1手目・初メカニズム1手目・ビーム飛翔中・step10祝福中は一時停止、初回セッションWave1〜2は0.65倍スロー）
      const isIntroPaused = this.isFirstEverStep || this.isMergeIntroStep || this.isCarryIntroStep;
      const canDescend = !isIntroPaused && !this.activeBeam && this.step10Timer <= 0 && this.overshootTimer <= 0;
      if (canDescend) {
        const heightScale = Math.max(0.35, Math.min(1.0, (this.loop.height || 600) / 640));
        const waveSlowFactor = (this.isFirstSession && this.waveIndex <= 1) ? 0.65 : 1;
        this.block.y += this.params.fallSpeed * waveSlowFactor * heightScale * dt;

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

  _getCachedHintPlan() {
    if (!this.wave || this.handOrbs.length === 0) {
      this._hintPlanCache = null;
      return null;
    }
    const orbIdsKey = this.handOrbs.map((o) => o.id).join(",");
    const key = `${this.waveIndex}:${this.wave.mode}:${this.wave.charged}:${this.wave.target}:${orbIdsKey}`;
    if (this._hintPlanKey !== key) {
      this._hintPlanKey = key;
      this._hintPlanCache = this._resolveHintPlan();
    }
    return this._hintPlanCache;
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
          const bg = octx.createLinearGradient(0, 0, 0, h);
          bg.addColorStop(0, "#080d23");
          bg.addColorStop(0.55, "#111a42");
          bg.addColorStop(1, "#182454");
          octx.fillStyle = bg;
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
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#080d23");
      bg.addColorStop(0.55, "#111a42");
      bg.addColorStop(1, "#182454");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
    }
  }

  _render(ctx, w, h, now) {
    const tSec = (now || 0) / 1000;

    // 深宇宙ネビュラ背景（オフスクリーンキャッシュ）
    this._renderBackground(ctx, w, h);

    ctx.save();
    this.fx.applyShake(ctx);

    // 背景の星々（10段階固定パレットで毎フレーム文字列生成ゼロ）
    for (let i = 0; i < this.bgStars.length; i++) {
      const s = this.bgStars[i];
      const norm = 0.5 + 0.5 * Math.sin(tSec * s.speed + s.phase);
      const palIdx = Math.min(9, Math.max(0, Math.round(norm * 9)));
      ctx.fillStyle = STAR_ALPHA_PALETTE[palIdx];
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

    // 着弾後の残光アフターグロー & 発射元マズルフラッシュ
    if (this.beamAfterglow.length > 0) {
      this._renderBeamAfterglow(ctx, tSec);
    }
    if (this.muzzleFlash) {
      this._renderMuzzleFlash(ctx);
    }

    // 発射中の連続レーザー光柱
    if (this.activeBeam) {
      this._renderActiveBeam(ctx, tSec);
    }

    // 合体プレビューテザー（ドラッグ中に他オーブ近接時）
    if (this.dragOrbId && this.mergeCandidateId) {
      this._renderMergeTether(ctx, tSec);
    }

    // 下部手元オーブ（ドラッグ中のオーブは最前面に描画、ヒントプランは状態変化時のみ再計算）
    const hintPlan = this.phase === "play" ? this._getCachedHintPlan() : null;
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
    // 発射ライン（点線ネオン：レーザー発射余韻 beamTrailGlow でも反応）
    const pulse = 0.25 + 0.16 * Math.sin(tSec * 3.2);
    const trailBoost = this.beamTrailGlow * 0.35;
    ctx.save();
    ctx.strokeStyle = this.dragOrbId
      ? `rgba(253, 224, 71, ${Math.min(1, pulse + 0.28).toFixed(2)})`
      : `rgba(125, 211, 252, ${Math.min(1, pulse + trailBoost).toFixed(2)})`;
    ctx.lineWidth = this.beamTrailGlow > 0.1 ? 2.5 : 2;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(18, this.launchLineY);
    ctx.lineTo(w - 18, this.launchLineY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 下部オーブドック台座（発射リコイルで軽く沈んで弾み戻る）
    const recoilOffset = this.dockRecoilT > 0 ? Math.sin(this.dockRecoilT * Math.PI) * 3.5 : 0;
    const dockTop = this.dockY - this.orbRadius - 8 + recoilOffset;
    const dockH = Math.max(this.orbRadius * 2 + 12, h - dockTop - 4);
    ctx.fillStyle = "rgba(15, 23, 56, 0.72)";
    ctx.strokeStyle = this.beamTrailGlow > 0.15
      ? `rgba(125, 211, 252, ${(0.26 + this.beamTrailGlow * 0.32).toFixed(2)})`
      : "rgba(148, 163, 184, 0.26)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(10, dockTop, w - 20, dockH, 20);
    ctx.fill();
    ctx.stroke();

    // 発射ライン中央の上向き小シェブロン（非言語で「上へ撃つ」を示唆）
    const cx = w / 2;
    const cy = this.launchLineY - 7;
    ctx.strokeStyle = `rgba(186, 230, 253, ${Math.min(1, 0.28 + 0.22 * Math.sin(tSec * 4) + trailBoost).toFixed(2)})`;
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

    // 外枠ネビュラプレート（グラデーションキャッシュ）
    let pg = this._plateGradCache;
    if (!pg || pg.ctx !== ctx || pg.halfH !== halfH) {
      const plateGrad = ctx.createLinearGradient(0, -halfH, 0, halfH);
      plateGrad.addColorStop(0, "rgba(30, 41, 94, 0.94)");
      plateGrad.addColorStop(1, "rgba(15, 23, 58, 0.96)");
      pg = { ctx, halfH, grad: plateGrad };
      this._plateGradCache = pg;
    }
    ctx.fillStyle = pg.grad;
    ctx.beginPath();
    ctx.roundRect(-halfW, -halfH, bw, bh, 22);
    ctx.fill();

    // モード・状態に応じたボーダー発光（2パス通常描画でshadowBlur撤廃）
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

    const isHitOrStep10 = this.block.hitFlash > 0.2 || this.step10Timer > 0;
    ctx.strokeStyle = borderColor;
    ctx.globalAlpha = clearAlpha * (isHitOrStep10 ? 0.26 : 0.16);
    ctx.lineWidth = isHitOrStep10 ? 11 : 7.5;
    ctx.stroke();

    ctx.globalAlpha = clearAlpha;
    ctx.lineWidth = isHitOrStep10 ? 4.5 : 3;
    ctx.stroke();

    // ヒットフラッシュ内光
    if (this.block.hitFlash > 0.02) {
      ctx.fillStyle = `rgba(253, 224, 71, ${(this.block.hitFlash * 0.28).toFixed(2)})`;
      ctx.beginPath();
      ctx.roundRect(-halfW, -halfH, bw, bh, 22);
      ctx.fill();
    }

    // モード・状態記号バッジ（色だけでなく記号で現在モードを識別可能に）
    {
      let badgeSymbol = "::";
      if (this.overshootTimer > 0) badgeSymbol = "✕";
      else if (wave.mode === NUMBEAM_MODES.MAKE10) badgeSymbol = "★10";
      else if (wave.mode === NUMBEAM_MODES.CARRY_ADD) badgeSymbol = "10+";
      else if (wave.mode === NUMBEAM_MODES.BORROW_SUB) badgeSymbol = "−";

      ctx.save();
      ctx.fillStyle = "#0f172a";
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(-halfW + 8, -halfH + 6, 30, 16, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = borderColor;
      ctx.font = "900 10px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeSymbol, -halfW + 23, -halfH + 14.5);
      ctx.restore();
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

    // ブロック下部のビーム受光ターゲットクリスタル（beamTrailGlow と着弾発光に連動）
    if (this.beamTrailGlow > 0.05) {
      ctx.fillStyle = `rgba(253, 224, 71, ${(this.beamTrailGlow * 0.42).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(0, halfH + 3, 10 + this.beamTrailGlow * 8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = borderColor;
    ctx.beginPath();
    ctx.moveTo(-10, halfH - 2);
    ctx.lineTo(10, halfH - 2);
    ctx.lineTo(0, halfH + 8);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  _getTenFrameMetrics(bw = this.blockW, bh = this.blockH, isTwoFrame = this._isTwoTenFrameMode()) {
    const headerH = this.isCompactH ? 20 : 26;
    const frameW = Math.min(bw - (isTwoFrame ? 28 : 24), 272);
    const padX = 8;
    const padY = this.isCompactH ? 5 : 6;
    const colGap = this.isCompactH ? 5 : 6;
    const rowGap = this.isCompactH ? 4 : 6;
    let frameH;
    let gapBetween = 0;
    if (isTwoFrame) {
      gapBetween = this.isCompactH ? 5 : 8;
      frameH = Math.max(36, (bh - headerH - 14 - gapBetween) / 2);
    } else {
      frameH = Math.max(54, bh - headerH - 16);
    }
    const cellW = (frameW - padX * 2 - colGap * 4) / 5;
    const cellH = (frameH - padY * 2 - rowGap) / 2;
    return { headerH, frameW, frameH, gapBetween, padX, padY, colGap, rowGap, cellW, cellH };
  }

  _renderSubitizeContent(ctx, bw, bh, tSec) {
    const wave = this.wave;
    const dots = wave.promptDots || getSubitizeDotLayout(wave.target);
    const isFivePlus = dots.length >= 6;
    const boxH = Math.min(bw * 0.62, bh - 24);
    const boxW = isFivePlus ? Math.min(bw * 0.78, Math.max(boxH * 1.45, 130)) : boxH;
    const left = -boxW / 2;
    const top = -boxH / 2;
    const pulse = 0.5 + 0.5 * Math.sin(tSec * 6.5);
    const highlightSockets = this.overshootTimer > 0 || this.assistState.showPulseHint || this.assistState.showTenFrameAssist;

    // サイコロカード / 5フレーム内枠
    ctx.fillStyle = "rgba(9, 13, 36, 0.72)";
    ctx.strokeStyle = highlightSockets ? "rgba(253, 224, 71, 0.85)" : "rgba(125, 211, 252, 0.45)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(left, top, boxW, boxH, 16);
    ctx.fill();
    ctx.stroke();

    if (isFivePlus) {
      const sepY = top + boxH * 0.5;
      ctx.strokeStyle = "rgba(148, 163, 184, 0.36)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(left + 10, sepY);
      ctx.lineTo(left + boxW - 10, sepY);
      ctx.stroke();
    }

    const dotR = isFivePlus
      ? Math.max(5.5, Math.min(11, boxW * 0.068, boxH * 0.16))
      : Math.max(7, Math.min(13, boxH * 0.125));
    for (let i = 0; i < dots.length; i++) {
      const dx = left + dots[i].x * boxW;
      const dy = top + dots[i].y * boxH;
      const isCharged = i < wave.charged;
      const pop = this._getSocketPop(i);

      ctx.save();
      if (pop.scale !== 1) {
        ctx.translate(dx, dy);
        ctx.scale(pop.scale, pop.scale);
        ctx.translate(-dx, -dy);
      }

      if (isCharged) {
        if (pop.glow > 0.05) {
          ctx.fillStyle = `rgba(253, 224, 71, ${(pop.glow * 0.5).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(dx, dy, dotR * 1.45, 0, Math.PI * 2);
          ctx.fill();
        }
        // 充電済み：実線枠＋塗りつぶし星（★）
        ctx.fillStyle = "#0284c7";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(dx, dy, dotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fde047";
        drawMiniStar(ctx, dx, dy, 5, dotR * 0.78, dotR * 0.36);
      } else {
        // 未充電：破線／中空リング（○）
        const glowR = dotR + (highlightSockets ? 2.2 * pulse : 1.0 * pulse);
        ctx.strokeStyle = "rgba(253, 224, 71, 0.9)";
        ctx.lineWidth = highlightSockets ? 2.4 : 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(dx, dy, glowR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(dx, dy, dotR * 0.58, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawTenFrameBase(ctx, x, y, w, h, showFiveBand = true) {
    const padX = 8;
    const padY = this.isCompactH ? 5 : 6;
    const colGap = this.isCompactH ? 5 : 6;
    const rowGap = this.isCompactH ? 4 : 6;
    const cols = 5;
    const cellW = (w - padX * 2 - colGap * (cols - 1)) / cols;
    const cellH = (h - padY * 2 - rowGap) / 2;
    const r = Math.max(5, Math.min(cellW, cellH) * 0.36);

    if (showFiveBand) {
      const bandW = cellW * 5 + colGap * 4;
      ctx.save();
      ctx.fillStyle = "rgba(255, 255, 255, 0.055)";
      ctx.beginPath();
      ctx.roundRect(x + padX - 3, y + padY - 2, bandW + 6, cellH + 4, 7);
      ctx.fill();

      const sepY = y + padY + cellH + rowGap / 2;
      ctx.strokeStyle = "rgba(148, 163, 184, 0.30)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + padX, sepY);
      ctx.lineTo(x + padX + bandW, sepY);
      ctx.stroke();
      ctx.restore();
    }

    const layout = this._tenFrameLayout || (this._tenFrameLayout = { padX: 0, padY: 0, colGap: 0, rowGap: 0, cellW: 0, cellH: 0, r: 0 });
    layout.padX = padX;
    layout.padY = padY;
    layout.colGap = colGap;
    layout.rowGap = rowGap;
    layout.cellW = cellW;
    layout.cellH = cellH;
    layout.r = r;
    return layout;
  }

  _beginPopCell(ctx, cx, cy, pop) {
    if (pop.scale === 1 && pop.glow <= 0.05) return false;
    ctx.save();
    if (pop.scale !== 1) {
      ctx.translate(cx, cy);
      ctx.scale(pop.scale, pop.scale);
      ctx.translate(-cx, -cy);
    }
    return true;
  }

  _endPopCell(ctx, saved, sx, sy, cellW, cellH, radius, pop) {
    if (pop.glow > 0.05) {
      ctx.strokeStyle = `rgba(255, 255, 255, ${(pop.glow * 0.85).toFixed(2)})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.roundRect(sx - 1.5, sy - 1.5, cellW + 3, cellH + 3, radius + 1);
      ctx.stroke();
    }
    if (saved) ctx.restore();
  }

  _renderMake10Content(ctx, bw, bh, tSec) {
    const wave = this.wave;
    const { headerH, frameW, frameH } = this._getTenFrameMetrics(bw, bh, false);
    const fx = -frameW / 2;
    const fy = -bh / 2 + headerH + 4;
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

    const m = this._drawTenFrameBase(ctx, fx, fy, frameW, frameH, true);
    const emptyAlpha = emphasizeEmpty ? (0.5 + 0.45 * pulse) : (0.35 + 0.3 * pulse);
    const emptyStroke = `rgba(253, 224, 71, ${emptyAlpha.toFixed(2)})`;
    const emptyInner = `rgba(255, 255, 255, ${Math.min(1, emptyAlpha + 0.15).toFixed(2)})`;

    for (let idx = 0; idx < 10; idx++) {
      const col = idx % 5;
      const row = (idx / 5) | 0;
      const sx = fx + m.padX + col * (m.cellW + m.colGap);
      const sy = fy + m.padY + row * (m.cellH + m.rowGap);
      const cx = sx + m.cellW / 2;
      const cy = sy + m.cellH / 2;
      const isBaseLit = idx < wave.base;
      const isNewlyCharged = idx >= wave.base && idx < wave.charged;
      const pop = this._getSocketPop(idx);

      const saved = this._beginPopCell(ctx, cx, cy, pop);
      ctx.beginPath();
      ctx.roundRect(sx, sy, m.cellW, m.cellH, 7);

      if (isBaseLit) {
        ctx.fillStyle = "rgba(56, 189, 248, 0.22)";
        ctx.strokeStyle = "rgba(56, 189, 248, 0.65)";
        ctx.lineWidth = 1.5;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#38bdf8";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, m.r * 0.72, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (isNewlyCharged) {
        ctx.fillStyle = "rgba(2, 132, 199, 0.42)";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2.2;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fde047";
        drawMiniStar(ctx, cx, cy, 5, m.r * 1.04, m.r * 0.48);
      } else {
        ctx.strokeStyle = emptyStroke;
        ctx.lineWidth = emphasizeEmpty ? 2.6 : 1.8;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = emptyInner;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(cx, cy, m.r * (0.55 + 0.12 * pulse), 0, Math.PI * 2);
        ctx.stroke();
      }
      this._endPopCell(ctx, saved, sx, sy, m.cellW, m.cellH, 7, pop);
    }
  }

  _renderCarryAddContent(ctx, bw, bh, tSec) {
    const wave = this.wave;
    const { headerH, frameW, frameH: singleH, gapBetween } = this._getTenFrameMetrics(bw, bh, true);
    const fx = -frameW / 2;
    const f1Y = -bh / 2 + headerH + 4;
    const f2Y = f1Y + singleH + gapBetween;

    const pulse = 0.5 + 0.5 * Math.sin(tSec * 7);
    const madeTen = wave.charged >= 10;
    const emphasize = this.overshootTimer > 0 || this.assistState.showPulseHint || this.assistState.showTenFrameAssist;

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 ${this.isCompactH ? 13 : 16}px system-ui, sans-serif`;
    ctx.fillStyle = madeTen ? "#fde047" : "#bae6fd";
    const headerText = madeTen
      ? `★10  +  ?  ➔  ${wave.target}`
      : `${wave.charged}  +  ?  ➔  ${wave.target}`;
    ctx.fillText(headerText, 0, -bh / 2 + headerH * 0.56);

    // 1段目テンフレーム
    ctx.fillStyle = madeTen ? "rgba(250, 204, 21, 0.16)" : "rgba(9, 13, 36, 0.75)";
    ctx.strokeStyle = madeTen ? "#fde047" : "rgba(253, 224, 71, 0.65)";
    ctx.lineWidth = madeTen ? 2.8 : 2;
    ctx.beginPath();
    ctx.roundRect(fx, f1Y, frameW, singleH, 10);
    ctx.fill();
    ctx.stroke();

    const m1 = this._drawTenFrameBase(ctx, fx, f1Y, frameW, singleH, true);
    const a1 = emphasize ? (0.6 + 0.4 * pulse) : (0.45 + 0.4 * pulse);
    const s1 = `rgba(253, 224, 71, ${a1.toFixed(2)})`;
    const i1 = `rgba(255, 255, 255, ${Math.min(1, a1 + 0.1).toFixed(2)})`;

    for (let idx = 0; idx < 10; idx++) {
      const col = idx % 5;
      const row = (idx / 5) | 0;
      const sx = fx + m1.padX + col * (m1.cellW + m1.colGap);
      const sy = f1Y + m1.padY + row * (m1.cellH + m1.rowGap);
      const cx = sx + m1.cellW / 2;
      const cy = sy + m1.cellH / 2;
      const isLit = idx < wave.charged;
      const pop = this._getSocketPop(idx);

      const saved = this._beginPopCell(ctx, cx, cy, pop);
      ctx.beginPath();
      ctx.roundRect(sx, sy, m1.cellW, m1.cellH, 5);
      if (isLit) {
        if (idx < (wave.base ?? 0)) {
          ctx.fillStyle = madeTen ? "rgba(253, 224, 71, 0.24)" : "rgba(56, 189, 248, 0.24)";
          ctx.strokeStyle = madeTen ? "#fde047" : "rgba(56, 189, 248, 0.65)";
          ctx.lineWidth = 1.4;
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = madeTen ? "#fde047" : "#38bdf8";
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(cx, cy, m1.r * 0.72, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillStyle = madeTen ? "rgba(253, 224, 71, 0.34)" : "rgba(2, 132, 199, 0.42)";
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2;
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#fde047";
          drawMiniStar(ctx, cx, cy, 5, m1.r * 1.02, m1.r * 0.48);
        }
      } else {
        ctx.strokeStyle = s1;
        ctx.lineWidth = emphasize ? 2.6 : 2;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = i1;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, m1.r * 0.68, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, m1.r * 0.32, 0, Math.PI * 2);
        ctx.stroke();
      }
      this._endPopCell(ctx, saved, sx, sy, m1.cellW, m1.cellH, 5, pop);
    }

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

    // 2段目テンフレーム
    ctx.fillStyle = "rgba(9, 13, 36, 0.65)";
    ctx.strokeStyle = madeTen ? "#38bdf8" : "rgba(56, 189, 248, 0.45)";
    ctx.lineWidth = madeTen ? 2.5 : 1.6;
    ctx.beginPath();
    ctx.roundRect(fx, f2Y, frameW, singleH, 10);
    ctx.fill();
    ctx.stroke();

    const remTarget = Math.max(0, wave.target - 10);
    const remCharged = Math.max(0, wave.charged - 10);
    const m2 = this._drawTenFrameBase(ctx, fx, f2Y, frameW, singleH, true);
    const boost2 = madeTen || emphasize ? 1 : 0.65;
    const a2 = (0.42 + 0.48 * pulse) * boost2;
    const s2 = `rgba(56, 189, 248, ${Math.min(1, a2 + 0.2).toFixed(2)})`;
    const i2 = `rgba(255, 255, 255, ${Math.min(1, a2 + 0.15).toFixed(2)})`;

    for (let idx = 0; idx < 10; idx++) {
      const col = idx % 5;
      const row = (idx / 5) | 0;
      const sx = fx + m2.padX + col * (m2.cellW + m2.colGap);
      const sy = f2Y + m2.padY + row * (m2.cellH + m2.rowGap);
      if (idx >= remTarget) {
        ctx.fillStyle = "rgba(148, 163, 184, 0.06)";
        ctx.beginPath();
        ctx.roundRect(sx, sy, m2.cellW, m2.cellH, 5);
        ctx.fill();
        continue;
      }

      const cx = sx + m2.cellW / 2;
      const cy = sy + m2.cellH / 2;
      const pop = this._getSocketPop(10 + idx);
      const saved = this._beginPopCell(ctx, cx, cy, pop);
      ctx.beginPath();
      ctx.roundRect(sx, sy, m2.cellW, m2.cellH, 5);
      if (idx < remCharged) {
        ctx.fillStyle = "rgba(2, 132, 199, 0.42)";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fde047";
        drawMiniStar(ctx, cx, cy, 5, m2.r * 1.0, m2.r * 0.48);
      } else {
        ctx.strokeStyle = s2;
        ctx.lineWidth = madeTen || emphasize ? 2.5 : 1.8;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = i2;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, m2.r * 0.65, 0, Math.PI * 2);
        ctx.stroke();

        const pr = Math.max(2.5, m2.r * 0.38);
        ctx.beginPath();
        ctx.moveTo(cx - pr, cy);
        ctx.lineTo(cx + pr, cy);
        ctx.moveTo(cx, cy - pr);
        ctx.lineTo(cx, cy + pr);
        ctx.stroke();
      }
      this._endPopCell(ctx, saved, sx, sy, m2.cellW, m2.cellH, 5, pop);
    }
  }

  _renderBorrowSubContent(ctx, bw, bh, tSec) {
    const wave = this.wave;
    const showFrame = this.params.showTenFrame || this.assistState.showTenFrameAssist || this.overshootTimer > 0;
    const { headerH, frameW, frameH: singleH, gapBetween, padX, colGap, cellW } = this._getTenFrameMetrics(bw, bh, true);
    const pulse = 0.5 + 0.5 * Math.sin(tSec * 7);
    const emphasize = this.overshootTimer > 0 || this.assistState.showPulseHint || this.assistState.showTenFrameAssist;

    const fromTen = wave.cherrySplit?.fromTen ?? Math.max(0, 10 - wave.subtrahend);
    const ones = wave.cherrySplit?.ones ?? Math.max(0, wave.minuend - 10);
    const phase1Done = fromTen > 0 && wave.charged >= fromTen;
    const step1Filled = Math.min(wave.charged, fromTen);
    const step2Filled = Math.max(0, wave.charged - fromTen);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = wave.charged > 0 ? (phase1Done ? "#fde047" : "#bae6fd") : "#f5d0fe";
    ctx.font = `900 ${showFrame ? (this.isCompactH ? 13 : 16) : (this.isCompactH ? 22 : 26)}px system-ui, sans-serif`;
    const eqY = showFrame ? (-bh / 2 + headerH * 0.56) : (wave.charged > 0 ? -18 : 0);
    const headerText = wave.charged > 0
      ? `${wave.minuend}  −  ${wave.subtrahend}  =  ${phase1Done ? "★" : ""}${wave.charged} + ?`
      : `${wave.minuend}  −  ${wave.subtrahend}  =  ?`;
    ctx.fillText(headerText, 0, eqY, bw - 16);

    if (!showFrame) {
      if (wave.charged > 0) {
        // 高DDA（フレーム非表示）でも減加法の2段階進捗を答えネタバレなしで可視化
        const barGap = 14;
        const totalGaugeW = Math.min(bw - 32, 180);
        const segW = Math.max(36, (totalGaugeW - barGap) / 2);
        const barH = 7;
        const barY = 4;
        const leftX = -totalGaugeW / 2;
        const rightX = leftX + segW + barGap;
        const s1Ratio = fromTen > 0 ? Math.max(0, Math.min(1, step1Filled / fromTen)) : 1;
        const s2Ratio = ones > 0 ? Math.max(0, Math.min(1, step2Filled / ones)) : 0;

        ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
        ctx.strokeStyle = phase1Done ? "#fde047" : "rgba(56, 189, 248, 0.65)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(leftX, barY, segW, barH, 4);
        ctx.fill();
        ctx.stroke();
        if (s1Ratio > 0) {
          ctx.fillStyle = phase1Done ? "#fde047" : "#38bdf8";
          ctx.beginPath();
          ctx.roundRect(leftX, barY, segW * s1Ratio, barH, 4);
          ctx.fill();
        }

        ctx.fillStyle = phase1Done ? "#fde047" : "#94a3b8";
        ctx.font = "900 11px system-ui, sans-serif";
        ctx.fillText("+", 0, barY + barH / 2);

        ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
        ctx.strokeStyle = phase1Done ? "rgba(56, 189, 248, 0.85)" : "rgba(148, 163, 184, 0.4)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(rightX, barY, segW, barH, 4);
        ctx.fill();
        ctx.stroke();
        if (s2Ratio > 0) {
          ctx.fillStyle = "#34d399";
          ctx.beginPath();
          ctx.roundRect(rightX, barY, segW * s2Ratio, barH, 4);
          ctx.fill();
        }

        ctx.fillStyle = phase1Done ? "#fde047" : "#34d399";
        ctx.font = "900 13px system-ui, sans-serif";
        const stepLabel = phase1Done
          ? `✦ ${wave.charged} / ? · ★あと 1のくらい！`
          : `✦ ${wave.charged} / ? · 10−${wave.subtrahend} のぶん`;
        ctx.fillText(stepLabel, 0, 24, bw - 20);
      }
      return;
    }

    const fx = -frameW / 2;
    const f1Y = -bh / 2 + headerH + 4;
    const f2Y = f1Y + singleH + gapBetween;

    ctx.fillStyle = phase1Done ? "rgba(250, 204, 21, 0.16)" : "rgba(9, 13, 36, 0.72)";
    ctx.strokeStyle = phase1Done
      ? "#fde047"
      : (wave.charged > 0 ? "rgba(56, 189, 248, 0.78)" : "rgba(192, 132, 252, 0.58)");
    ctx.lineWidth = phase1Done ? 2.6 : (wave.charged > 0 ? 2.2 : 1.8);
    ctx.beginPath();
    ctx.roundRect(fx, f1Y, frameW, singleH, 10);
    ctx.fill();
    ctx.stroke();

    const m1 = this._drawTenFrameBase(ctx, fx, f1Y, frameW, singleH, true);
    const emphasizeActive = emphasize || wave.charged > 0;
    const a = emphasizeActive ? (0.62 + 0.38 * pulse) : (0.48 + 0.38 * pulse);
    const dashStroke = `rgba(253, 224, 71, ${a.toFixed(2)})`;
    const ringStroke = `rgba(255, 255, 255, ${Math.min(1, a + 0.16).toFixed(2)})`;

    for (let idx = 0; idx < 10; idx++) {
      const col = idx % 5;
      const row = (idx / 5) | 0;
      const sx = fx + m1.padX + col * (m1.cellW + m1.colGap);
      const sy = f1Y + m1.padY + row * (m1.cellH + m1.rowGap);
      if (idx >= fromTen) {
        ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
        ctx.strokeStyle = "rgba(148, 163, 184, 0.42)";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.roundRect(sx, sy, m1.cellW, m1.cellH, 5);
        ctx.fill();
        ctx.stroke();

        const px = Math.max(4, m1.cellW * 0.24);
        const py = Math.max(3, m1.cellH * 0.24);
        ctx.lineCap = "round";
        ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(sx + px, sy + py);
        ctx.lineTo(sx + m1.cellW - px, sy + m1.cellH - py);
        ctx.moveTo(sx + m1.cellW - px, sy + py);
        ctx.lineTo(sx + px, sy + m1.cellH - py);
        ctx.stroke();

        ctx.strokeStyle = "#fb923c";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(sx + px, sy + py);
        ctx.lineTo(sx + m1.cellW - px, sy + m1.cellH - py);
        ctx.moveTo(sx + m1.cellW - px, sy + py);
        ctx.lineTo(sx + px, sy + m1.cellH - py);
        ctx.stroke();
        continue;
      }

      const cx = sx + m1.cellW / 2;
      const cy = sy + m1.cellH / 2;
      const pop = this._getSocketPop(idx);
      const isFilled = idx < wave.charged;
      const saved = this._beginPopCell(ctx, cx, cy, pop);
      ctx.beginPath();
      ctx.roundRect(sx, sy, m1.cellW, m1.cellH, 5);
      if (isFilled) {
        ctx.fillStyle = "rgba(2, 132, 199, 0.42)";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fde047";
        drawMiniStar(ctx, cx, cy, 5, m1.r * 1.0, m1.r * 0.48);
      } else {
        ctx.strokeStyle = dashStroke;
        ctx.lineWidth = emphasizeActive ? 2.5 : 2;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = ringStroke;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy, m1.r * 0.56, 0, Math.PI * 2);
        ctx.stroke();
      }
      this._endPopCell(ctx, saved, sx, sy, m1.cellW, m1.cellH, 5, pop);
    }

    if (fromTen > 0 && ones > 0) {
      const spanCols = Math.max(1, Math.min(5, Math.min(fromTen, ones)));
      const bridgeLeft = fx + padX + 4;
      const bridgeW = Math.max(24, spanCols * cellW + (spanCols - 1) * colGap - 8);
      const bridgeY = f1Y + singleH;
      ctx.save();
      ctx.fillStyle = `rgba(253, 224, 71, ${((phase1Done ? 0.34 : 0.22) + 0.16 * pulse).toFixed(2)})`;
      ctx.fillRect(bridgeLeft, bridgeY - 1, bridgeW, gapBetween + 2);

      const midX = bridgeLeft + bridgeW / 2;
      const midY = bridgeY + gapBetween / 2;
      ctx.fillStyle = phase1Done ? "#fde047" : "#1e293b";
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(midX, midY, this.isCompactH ? 6 : 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = phase1Done ? "#0f172a" : "#fde047";
      ctx.font = `900 ${this.isCompactH ? 9 : 11}px system-ui, sans-serif`;
      ctx.fillText("+", midX, midY + 0.5);
      ctx.restore();
    }

    ctx.fillStyle = "rgba(9, 13, 36, 0.64)";
    ctx.strokeStyle = phase1Done ? "#38bdf8" : "rgba(253, 224, 71, 0.45)";
    ctx.lineWidth = phase1Done ? 2.5 : 1.6;
    ctx.beginPath();
    ctx.roundRect(fx, f2Y, frameW, singleH, 10);
    ctx.fill();
    ctx.stroke();

    const m2 = this._drawTenFrameBase(ctx, fx, f2Y, frameW, singleH, true);
    for (let idx = 0; idx < 10; idx++) {
      const col = idx % 5;
      const row = (idx / 5) | 0;
      const sx = fx + m2.padX + col * (m2.cellW + m2.colGap);
      const sy = f2Y + m2.padY + row * (m2.cellH + m2.rowGap);
      if (idx >= ones) {
        ctx.fillStyle = "rgba(15, 23, 42, 0.35)";
        ctx.beginPath();
        ctx.roundRect(sx, sy, m2.cellW, m2.cellH, 5);
        ctx.fill();
        continue;
      }

      const cx = sx + m2.cellW / 2;
      const cy = sy + m2.cellH / 2;
      const targetOrderIdx = fromTen + idx;
      const isFilled = targetOrderIdx < wave.charged;
      const pop = this._getSocketPop(targetOrderIdx);
      const saved = this._beginPopCell(ctx, cx, cy, pop);
      ctx.beginPath();
      ctx.roundRect(sx, sy, m2.cellW, m2.cellH, 5);
      if (isFilled) {
        ctx.fillStyle = "rgba(2, 132, 199, 0.42)";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fde047";
        drawMiniStar(ctx, cx, cy, 5, m2.r * 1.0, m2.r * 0.48);
      } else {
        ctx.strokeStyle = phase1Done ? `rgba(56, 189, 248, ${Math.min(1, a + 0.18).toFixed(2)})` : dashStroke;
        ctx.lineWidth = (emphasizeActive || phase1Done) ? 2.5 : 2;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = ringStroke;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy, m2.r * 0.56, 0, Math.PI * 2);
        ctx.stroke();
      }
      this._endPopCell(ctx, saved, sx, sy, m2.cellW, m2.cellH, 5, pop);
    }
  }

  _drawBeamArcSparks(ctx, x0, y0, x1, y1, color, alpha, tSec, widthScale = 1) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 12) return;
    const nx = -dy / len;
    const ny = dx / len;
    const segs = 14;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const sign of [-1, 1]) {
      ctx.strokeStyle = sign === 1 ? "#ffffff" : color;
      ctx.lineWidth = 2.2 * widthScale;
      ctx.globalAlpha = alpha * (sign === 1 ? 0.78 : 0.65);
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const env = Math.sin(u * Math.PI);
        const wave = Math.sin(u * Math.PI * 4 - tSec * 36 + (sign > 0 ? 0 : Math.PI));
        const offset = wave * 7 * env * widthScale;
        const px = x0 + dx * u + nx * offset;
        const py = y0 + dy * u + ny * offset;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderMuzzleFlash(ctx) {
    const mf = this.muzzleFlash;
    if (!mf || mf.life <= 0) return;
    const frac = Math.max(0, mf.life / mf.maxLife);
    const radius = (mf.isMerged ? 26 : 19) * (1.35 - frac * 0.55);

    ctx.save();
    ctx.globalAlpha = frac;
    ctx.fillStyle = mf.color;
    ctx.beginPath();
    ctx.arc(mf.x, mf.y, radius * 0.65, 0, Math.PI * 2);
    ctx.fill();

    // 十字閃光スパイク
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = mf.isMerged ? 3.5 : 2.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(mf.x - radius, mf.y);
    ctx.lineTo(mf.x + radius, mf.y);
    ctx.moveTo(mf.x, mf.y - radius * 1.15);
    ctx.lineTo(mf.x, mf.y + radius * 0.65);
    ctx.stroke();
    ctx.restore();
  }

  _renderBeamAfterglow(ctx, tSec) {
    for (const ag of this.beamAfterglow) {
      const frac = Math.max(0, ag.life / ag.maxLife);
      const glowBoost = 0.75 + this.beamTrailGlow * 0.25;
      const widthScale = (ag.isMerged ? 1.38 : 1.0) * (0.45 + 0.55 * frac);

      ctx.save();
      ctx.lineCap = "round";
      // 外側アフターグロー光柱
      ctx.strokeStyle = ag.color;
      ctx.lineWidth = 20 * widthScale;
      ctx.globalAlpha = frac * 0.34 * glowBoost;
      ctx.beginPath();
      ctx.moveTo(ag.startX, ag.startY);
      ctx.lineTo(ag.targetX, ag.targetY);
      ctx.stroke();

      // コア残光光柱
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 7 * widthScale;
      ctx.globalAlpha = frac * 0.78 * glowBoost;
      ctx.beginPath();
      ctx.moveTo(ag.startX, ag.startY);
      ctx.lineTo(ag.targetX, ag.targetY);
      ctx.stroke();

      // 着弾点インパクトクロス
      const starR = (ag.isMerged ? 28 : 20) * (0.6 + 0.5 * (1 - frac));
      ctx.strokeStyle = ag.outcome === "miss" ? "#fb7185" : "#fde047";
      ctx.lineWidth = 3 * frac;
      ctx.globalAlpha = frac * 0.85;
      ctx.beginPath();
      ctx.moveTo(ag.targetX - starR, ag.targetY);
      ctx.lineTo(ag.targetX + starR, ag.targetY);
      ctx.moveTo(ag.targetX, ag.targetY - starR);
      ctx.lineTo(ag.targetX, ag.targetY + starR);
      ctx.stroke();
      ctx.restore();

      if (ag.isMerged && ag.outcome !== "miss") {
        this._drawBeamArcSparks(ctx, ag.startX, ag.startY, ag.targetX, ag.targetY, ag.color, frac * 0.7, tSec, 0.9);
      }
    }
  }

  _renderActiveBeam(ctx, tSec) {
    const b = this.activeBeam;
    const t = b.progress;
    const ease = 1 - Math.pow(1 - t, 2);
    const headX = b.startX + (b.targetX - b.startX) * ease;
    const headY = b.startY + (b.targetY - b.startY) * ease;
    const isMerged = Boolean(b.isMerged);
    const widthMul = isMerged ? 1.42 : 1.0;

    ctx.save();
    ctx.lineCap = "round";

    // 発射元から先端への連続貫通光柱（外側ネオングロー）
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 20 * widthMul;
    ctx.globalAlpha = 0.36 + this.beamTrailGlow * 0.14;
    ctx.beginPath();
    ctx.moveTo(b.startX, b.startY);
    ctx.lineTo(headX, headY);
    ctx.stroke();

    // 中間エネルギー層
    ctx.strokeStyle = b.stroke;
    ctx.lineWidth = 11 * widthMul;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.moveTo(b.startX, b.startY);
    ctx.lineTo(headX, headY);
    ctx.stroke();

    // 高輝度コアビーム（2パス発光でshadowBlur撤廃）
    ctx.strokeStyle = b.color;
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = (isMerged ? 15 : 12) * widthMul;
    ctx.beginPath();
    ctx.moveTo(b.startX, b.startY);
    ctx.lineTo(headX, headY);
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 6 * widthMul;
    ctx.beginPath();
    ctx.moveTo(b.startX, b.startY);
    ctx.lineTo(headX, headY);
    ctx.stroke();

    // 発射元の連続供給エネルギーコア
    ctx.fillStyle = "#ffffff";
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(b.startX, b.startY, isMerged ? 10 : 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 合体オーブ時は二重スパークアークを光柱に沿って放射
    if (isMerged) {
      this._drawBeamArcSparks(ctx, b.startX, b.startY, headX, headY, b.color, 0.95, tSec, 1.05);
    }

    // ビーム先端のエネルギー球＋数字
    ctx.save();
    const r = Math.max(14, this.orbRadius * (isMerged ? 0.74 : 0.66));
    ctx.fillStyle = b.color;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = isMerged ? 3 : 2.5;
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
    const color = isOverflow ? "#fb923c" : "#fde047";
    const mx = (dragged.x + target.x) / 2;
    const my = (dragged.y + target.y) / 2 - this.orbRadius - 12;

    ctx.save();
    // 磁力テザーライン（オーバーフロー時は短い警戒点線）
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.setLineDash(isOverflow ? [3, 4] : [6, 5]);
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

    // 融合プレビューバブル（記号アイコン併記）
    ctx.fillStyle = isOverflow ? "#0f172a" : "#fef08a";
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(mx - 32, my - 13, 64, 26, 13);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isOverflow ? "#ffffff" : "#0f172a";
    ctx.font = "900 12.5px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(isOverflow ? "✕ MAX!" : `⊕ =${previewSum}`, mx, my + 0.5);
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

    // オーブ本体（量子化半径＋パレット別グラデーションキャッシュ）
    const qr = Math.max(8, Math.round(r));
    const palKey = orb.isMerged ? "merged" : (orb.paletteIndex % ORB_PALETTE.length);
    let orbMap = this._orbGradCache.get(ctx);
    if (!orbMap) {
      orbMap = new Map();
      this._orbGradCache.set(ctx, orbMap);
    }
    const gradKey = `${palKey}:${qr}`;
    let grad = orbMap.get(gradKey);
    if (!grad) {
      grad = ctx.createRadialGradient(qr * 0.25, qr * 0.35, qr * 0.08, 0, 0, qr);
      grad.addColorStop(0, pal.fill);
      grad.addColorStop(0.68, pal.fill);
      grad.addColorStop(1, pal.core);
      if (orbMap.size > 24) orbMap.clear();
      orbMap.set(gradKey, grad);
    }
    ctx.fillStyle = grad;
    ctx.strokeStyle = isDragged ? "#ffffff" : pal.stroke;
    ctx.lineWidth = isDragged ? 3.5 : 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 合体オーブには二重外枠リング（ギア風破線外輪）を付与して単独オーブと形状分離
    if (orb.isMerged) {
      ctx.save();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, r + 4.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 外周上端の極細グロス弧（ドット領域とは干渉しない外縁リム光沢）
    ctx.strokeStyle = "rgba(255, 255, 255, 0.38)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r - 2.5, -Math.PI * 0.78, -Math.PI * 0.22);
    ctx.stroke();

    // サブタイジング用ドット表示（DDA showDotsOnOrb / dotOpacity に応じて段階フェード）
    const dotAlpha = this.assistState.showTenFrameAssist
      ? Math.max(0.75, this.params.dotOpacity)
      : this.params.dotOpacity;
    const showDots = orb.value <= 10 && dotAlpha > 0.05 && orb.dots && orb.dots.length > 0;

    if (showDots) {
      // 上部に暗いコントラストウィンドウ＋高コントラスト発光ドット（5+k分離）、下部に縁取り数字
      const dotBoxW = r * 1.44;
      const dotBoxH = r * 0.74;
      const dotLeft = -dotBoxW / 2;
      const dotTop = -r * 0.72;
      const dotR = Math.max(2.1, Math.min(3.2, r * 0.088));

      ctx.save();
      ctx.globalAlpha = dotAlpha;
      // 暗い座布団ウィンドウでオーブ背景色・外周カーブからドット群を分離
      ctx.fillStyle = "rgba(8, 13, 36, 0.62)";
      ctx.strokeStyle = "rgba(255, 255, 255, 0.20)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(dotLeft - 2, dotTop - 1, dotBoxW + 4, dotBoxH + 2, 7);
      ctx.fill();
      ctx.stroke();

      const isFivePlus = orb.dots.length >= 6;
      if (isFivePlus) {
        // 上段5個と下段k個の間に水平区切り線（divider bar）を描画して5+k構造を色覚非依存化
        const sepY = dotTop + dotBoxH * 0.5;
        ctx.strokeStyle = "rgba(255, 255, 255, 0.68)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(dotLeft + 2, sepY);
        ctx.lineTo(dotLeft + dotBoxW - 2, sepY);
        ctx.stroke();
      }
      for (let i = 0; i < orb.dots.length; i++) {
        const pt = orb.dots[i];
        const dx = dotLeft + pt.x * dotBoxW;
        const dy = dotTop + pt.y * dotBoxH;
        const isTopFive = isFivePlus && i < 5;
        ctx.fillStyle = isTopFive ? "#fde047" : "#ffffff";
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 1.2;
        if (isFivePlus && !isTopFive) {
          // 下段k個は菱形ドットにして上段5個の丸ドットと形状でも分離
          const dr = dotR * 1.08;
          ctx.beginPath();
          ctx.moveTo(dx, dy - dr);
          ctx.lineTo(dx + dr, dy);
          ctx.lineTo(dx, dy + dr);
          ctx.lineTo(dx - dr, dy);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(dx, dy, dotR, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();

      ctx.font = `900 ${Math.round(r * 0.80)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      if (typeof ctx.strokeText === "function") {
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 3.2;
        ctx.strokeText(String(orb.value), 0, r * 0.39);
      }
      ctx.fillStyle = "#ffffff";
      ctx.fillText(String(orb.value), 0, r * 0.39);
    } else {
      ctx.font = `900 ${Math.round(r * 1.02)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      if (typeof ctx.strokeText === "function") {
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 3.5;
        ctx.strokeText(String(orb.value), 0, 1);
      }
      ctx.fillStyle = "#ffffff";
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

    // 合体オーブの手動分解バッジ（✂）＆左上の合体「＋」ミニバッジ
    if (orb.isMerged && orb.parts.length > 1 && !isDragged) {
      const plusX = orb.x - orb.radius * 0.56;
      const plusY = orb.y - orb.radius * (this.isCompactH ? 0.84 : 0.90);
      ctx.save();
      ctx.fillStyle = "#0f172a";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(plusX, plusY, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#fde047";
      ctx.font = "900 12px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("+", plusX, plusY + 0.5);
      ctx.restore();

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
      ctx.font = "900 12px system-ui, sans-serif";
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
      ctx.fillStyle = "rgba(15, 23, 42, 0.42)";
      ctx.beginPath();
      ctx.arc(gx + 8, gy + 26, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText("👆", gx + 8, gy + 24);
    } else if (hintPlan.type === "split" && hintPlan.orb) {
      const badge = this._getSplitBadgePos(hintPlan.orb);
      const bob = Math.abs(Math.sin(tSec * 4.5)) * 10;
      ctx.fillStyle = "rgba(15, 23, 42, 0.42)";
      ctx.beginPath();
      ctx.arc(badge.x + 8, badge.y + 24 + bob, 15, 0, Math.PI * 2);
      ctx.fill();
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

      ctx.fillStyle = "rgba(15, 23, 42, 0.42)";
      ctx.beginPath();
      ctx.arc(ox + 10, oy + 28 - slideUp, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText("👆", ox + 10, oy + 26 - slideUp);
    }

    ctx.restore();
  }
}
