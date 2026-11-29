/**
 * LumiHop メインエントリーポイント
 * 画面遷移・ゲームインスタンスの安全な生成と解放・結果/孵化演出・PWA登録を統括。
 */
import { StorageManager, EGG_GOAL, MAX_PLAY_ELAPSED_STEP_MS } from "./core/storage.js";
import { CREATURE_IDS, getCreatureById, renderCreatureSVG } from "./core/creatures.js";
import { SoundSynth } from "./audio/synth.js";
import { StarStepGame } from "./games/starStep.js";
import { SpinGateGame } from "./games/spinGate.js";
import { OrbitCatchGame } from "./games/orbitCatch.js";
import { HiraganaBeatGame, KanjiSlashGame } from "./games/traceRhythm.js";
import { ReadHopGame } from "./games/readHop.js";
import { NumBeamGame } from "./games/numBeam.js";
import { HomeView, renderEggDots, renderEggSVG, getGameCardIconSVG } from "./ui/homeView.js";
import { CollectionView, renderBadgeSVG } from "./ui/collectionView.js";
import { ParentDashboard } from "./ui/parentDashboard.js";
import { spawnTapReaction, spawnBadgeJoyBurst, spawnPetHeartBurst } from "./ui/visualFeedback.js";

const PLAY_TIME_TICK_MS = 1000;
const PLAY_TIME_FLUSH_MS = 10000;
const REST_HOLD_MS = 1400;
const REST_RING_CIRCUMFERENCE = 145;
const SW_UPDATE_THROTTLE_MS = 30 * 60 * 1000;
const GAME_THEME_COLOR = "#090d24";

const GAME_CONSTRUCTORS = {
  starStep: StarStepGame,
  spinGate: SpinGateGame,
  orbitCatch: OrbitCatchGame,
  hiraganaBeat: HiraganaBeatGame,
  kanjiSlash: KanjiSlashGame,
  readHop: ReadHopGame,
  numBeam: NumBeamGame
};

const RESULT_MESSAGES = {
  3: "パーフェクト！ すごーい！！",
  2: "やったね！ とても じょうず！",
  1: "よく がんばったね！"
};

export class App {
  constructor() {
    this.storage = new StorageManager();
    this.synth = new SoundSynth(this.storage.isMuted());

    this.activeGameId = null;
    this.activeGame = null;
    this._completedGames = new WeakSet();
    this._resultTimers = [];
    this._launchRafId = null;

    this.screens = {
      home: document.getElementById("screen-home"),
      game: document.getElementById("screen-game"),
      collection: document.getElementById("screen-collection")
    };

    this.gameCanvas = document.getElementById("game-canvas");
    this.hudProgress = document.getElementById("hud-progress");
    this.hudCombo = document.getElementById("hud-combo");

    this.soundBtns = [
      document.getElementById("btn-sound"),
      document.getElementById("btn-game-sound")
    ];
    this.soundToastEl = document.getElementById("sound-toast");
    this._soundToastTimer = null;
    this._soundPulseTimer = null;
    this._nudgeTimer = null;
    this._nudgedEls = new Set();

    this.resultOverlay = document.getElementById("overlay-result");
    this.resultPanel = document.getElementById("result-panel") || this.resultOverlay?.querySelector?.(".result-panel") || null;
    this.resultStars = document.querySelectorAll("#result-stars-row .result-star");
    this.resultMessageEl = document.getElementById("result-message");
    this.resultDailyBadge = document.getElementById("result-daily-badge");
    this.resultBadgeToast = document.getElementById("result-badge-toast");
    this.hatchStage = document.getElementById("hatch-stage");
    this.hatchPromptEl = document.getElementById("hatch-prompt");
    this.hatchStepDotsEl = document.getElementById("hatch-step-dots");
    this.hatchCountBadgeEl = document.getElementById("hatch-count-badge");
    this.hatchEggBtn = document.getElementById("btn-hatch-egg");
    this.hatchEggVisualEl = document.getElementById("hatch-egg-visual");
    this.hatchOnomatopoeiaEl = document.getElementById("hatch-onomatopoeia");
    this.hatchHandHintEl = document.getElementById("hatch-hand-hint");
    this.hatchBurstLayerEl = document.getElementById("hatch-burst-layer");
    this.hatchBox = document.getElementById("hatch-box");
    this.hatchBadgeEl = document.getElementById("hatch-badge");
    this.hatchWrap = document.getElementById("hatch-creature-wrap");
    this.hatchNameEl = document.getElementById("hatch-creature-name");
    this.hatchDescEl = document.getElementById("hatch-creature-desc");
    this.hatchBondBadgeEl = document.getElementById("hatch-bond-badge");
    this.resultEggProgress = document.getElementById("result-egg-progress");
    this.resultEggIcon = document.getElementById("result-egg-icon");
    this.resultEggDots = document.getElementById("result-egg-dots");
    this.resultEggRemaining = document.getElementById("result-egg-remaining");
    this.resultHomeBtn = document.getElementById("btn-result-home");
    this.resultCollectionBtn = document.getElementById("btn-result-collection");
    this.resultReplayBtn = document.getElementById("btn-result-replay");
    this.resultRestBtn = document.getElementById("btn-result-rest");
    this.resultRestNote = document.getElementById("result-rest-note");
    this.restOverlay = document.getElementById("overlay-rest");
    this.restPanel = document.getElementById("rest-panel");
    this.restBubbleEl = document.getElementById("rest-bubble");
    this.restLumiBtn = document.getElementById("btn-rest-lumi");
    this.restLumiHintEl = document.getElementById("rest-lumi-hint");
    this.restHeadingEl = document.getElementById("rest-heading");
    this.restSummaryEl = document.getElementById("rest-summary");
    this.restHomeBtn = document.getElementById("btn-rest-home");
    this.restParentHoldBtn = document.getElementById("btn-rest-parent-hold");
    this.restParentHoldRing = document.getElementById("rest-parent-hold-ring");

    this._resultEggProgress = null;
    this._hatchState = null;
    this._pendingDailyCelebration = null;
    this._resultLimitReached = false;
    this._restSleepTaps = 0;
    this._restHoldStart = 0;
    this._restHoldRaf = null;
    this._restHoldPointerId = null;
    this._onRestHoldCancel = null;
    this._onRestHoldVisibility = null;
    this._lastPlayTickMs = this._nowMs();
    this._pendingElapsedMs = 0;
    this._playTimerId = null;
    this._swRegistration = null;
    this._lastSwUpdateCheckAt = 0;
    this._pendingSwReload = false;
    this._swReloading = false;
    this._onSwControllerChange = null;

    this.homeView = new HomeView({
      storage: this.storage,
      synth: this.synth,
      onSelectGame: (id) => this.launchGame(id),
      onOpenCollection: () => this.showScreen("collection"),
      onProfileChanged: () => this._syncSoundUI(),
      onOpenRest: () => this.openRestOverlay({ reason: "home" })
    });

    this.collectionView = new CollectionView({
      storage: this.storage,
      synth: this.synth,
      onBack: () => this.showScreen("home")
    });

    this.parentDashboard = new ParentDashboard({
      storage: this.storage,
      synth: this.synth,
      onReset: () => this.homeView.render(),
      onPlayLimitChanged: () => this._handleParentPlayTimeChanged(),
      onClose: () => this._handleParentClosed()
    });

    this._bindGlobalEvents();
    this._startPlayTimeTracker();
    this._syncSoundUI();
    if (typeof document !== "undefined" && document.documentElement?.dataset) {
      document.documentElement.dataset.screen = "home";
    }
    this.homeView.render();
    this._registerServiceWorker();
  }

  _bindGlobalEvents() {
    // 音ON/OFFワンタップ切替（ホーム・ゲーム画面で同期＋視覚フィードバック）
    this.soundBtns.forEach((btn) => {
      btn?.addEventListener("click", () => {
        const nextMuted = !this.storage.isMuted();
        this.storage.setMuted(nextMuted);
        this.synth.setMuted(nextMuted);
        this._syncSoundUI();
        this._clearSoundNudges();
        this._triggerSoundToggleFeedback(nextMuted);
        if (!nextMuted) {
          this.synth.unlock({ userGesture: true });
          this.synth.primeSpeech?.();
          this.synth.playTap();
        }
      });
    });

    // iOS Safari等でバックグラウンド復帰時に音声状態を復帰＋非表示遷移時に実時間保存
    this._onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        this.flushPlayTime();
      } else {
        this._lastPlayTickMs = this._nowMs();
        if (!this.synth.isMuted()) {
          this.synth.unlock();
        }
        this._checkForSwUpdate();
      }
    };
    document.addEventListener("visibilitychange", this._onVisibilityChange);

    this._onPageHide = () => {
      this.flushPlayTime();
    };
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("pagehide", this._onPageHide);
    }

    document.getElementById("btn-game-back")?.addEventListener?.("click", () => {
      this.synth.playTap();
      this.flushPlayTime();
      this.stopActiveGame();
      this.activeGameId = null;
      this.showScreen("home");
    });

    this.resultHomeBtn?.addEventListener("click", () => {
      if (this._isHatchPending()) return;
      this.synth.playTap();
      this._clearResultTimers();
      if (this.resultOverlay) this.resultOverlay.hidden = true;
      this.stopActiveGame();
      this.activeGameId = null;
      if (this._resultLimitReached || this.storage.getPlayTimeStatus?.().reached) {
        this.openRestOverlay({ reason: "result_home" });
        return;
      }
      this.showScreen("home");
    });

    this.resultCollectionBtn?.addEventListener("click", () => {
      if (this._isHatchPending()) return;
      this.synth.playTap();
      this._clearResultTimers();
      if (this.resultOverlay) this.resultOverlay.hidden = true;
      this.stopActiveGame();
      this.activeGameId = null;
      this.showScreen("collection");
    });

    this.resultReplayBtn?.addEventListener("click", () => {
      if (this._isHatchPending()) return;
      if (this._resultLimitReached || this.storage.getPlayTimeStatus?.().reached) {
        this.synth.playTap();
        this._clearResultTimers();
        if (this.resultOverlay) this.resultOverlay.hidden = true;
        this.stopActiveGame();
        this.activeGameId = null;
        this.openRestOverlay({ reason: "result_replay" });
        return;
      }
      this.synth.playTap();
      this._clearResultTimers();
      if (this.resultOverlay) this.resultOverlay.hidden = true;
      if (this.activeGameId) {
        this.launchGame(this.activeGameId);
      }
    });

    this.resultRestBtn?.addEventListener("click", () => {
      if (this._isHatchPending()) return;
      this.synth.playTap();
      this._clearResultTimers();
      if (this.resultOverlay) this.resultOverlay.hidden = true;
      this.stopActiveGame();
      this.activeGameId = null;
      this.openRestOverlay({ reason: "result_rest" });
    });

    this.restLumiBtn?.addEventListener("click", () => {
      this._handleRestLumiTap();
    });

    this.restHomeBtn?.addEventListener("click", () => {
      this.synth.playTap();
      this.closeRestOverlay();
      this.stopActiveGame();
      this.activeGameId = null;
      this.showScreen("home");
    });

    this._bindRestHoldEvents();

    this.hatchEggBtn?.addEventListener("click", () => {
      this._handleHatchEggTap();
    });

    this.resultEggIcon?.addEventListener("click", () => {
      const progress = this._resultEggProgress ?? this.storage.getActiveProfile().eggProgress;
      this.synth.unlock({ userGesture: true });
      this.synth.playEggTap(progress, EGG_GOAL);
      this.resultEggIcon?.classList?.remove("is-knocked");
      void this.resultEggIcon?.offsetWidth;
      this.resultEggIcon?.classList?.add("is-knocked");
      spawnTapReaction(this.resultEggIcon, { muted: this.synth.isMuted() });
    });

    // ピンチズーム・ダブルタップズーム抑止の念押し
    document.addEventListener("gesturestart", (e) => e.preventDefault(), { passive: false });
  }

  _nowMs() {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
      return performance.now();
    }
    return Date.now();
  }

  _isPlayTimeCounting() {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      return false;
    }
    if (this.restOverlay && !this.restOverlay.hidden) {
      return false;
    }
    if (this.parentDashboard?.isOpen?.()) {
      return false;
    }
    return true;
  }

  _startPlayTimeTracker() {
    if (this._playTimerId !== null || typeof setInterval !== "function") return;
    this._lastPlayTickMs = this._nowMs();
    this._playTimerId = setInterval(() => {
      this.tickPlayTime(this._nowMs());
    }, PLAY_TIME_TICK_MS);
    if (typeof this._playTimerId?.unref === "function") {
      this._playTimerId.unref();
    }
  }

  tickPlayTime(now = this._nowMs()) {
    const delta = now - this._lastPlayTickMs;
    this._lastPlayTickMs = now;
    if (!this._isPlayTimeCounting() || !Number.isFinite(delta) || delta <= 0) {
      return;
    }
    const capped = Math.min(MAX_PLAY_ELAPSED_STEP_MS, delta);
    this._pendingElapsedMs += capped;
    if (this._pendingElapsedMs >= PLAY_TIME_FLUSH_MS) {
      this.flushPlayTime({ syncDelta: false });
    }
  }

  flushPlayTime({ syncDelta = true } = {}) {
    if (syncDelta) {
      this.tickPlayTime(this._nowMs());
    }
    if (this._pendingElapsedMs > 0 && typeof this.storage.recordPlayElapsedMs === "function") {
      const elapsed = this._pendingElapsedMs;
      this._pendingElapsedMs = 0;
      return this.storage.recordPlayElapsedMs(elapsed);
    }
    return typeof this.storage.getPlayTimeStatus === "function"
      ? this.storage.getPlayTimeStatus()
      : null;
  }

  _bindRestHoldEvents() {
    const btn = this.restParentHoldBtn;
    if (!btn || typeof btn.addEventListener !== "function") return;

    const startHold = (e) => {
      e?.preventDefault?.();
      if (this._restHoldPointerId !== null) return;
      const pointerId = e?.pointerId ?? 0;
      this._cancelRestHold();
      this._restHoldPointerId = pointerId;
      try {
        btn.setPointerCapture?.(pointerId);
      } catch (_) {}
      this._restHoldStart = this._nowMs();
      const tick = (now) => {
        if (this._restHoldPointerId !== pointerId) return;
        const elapsed = now - this._restHoldStart;
        const t = Math.min(1, elapsed / REST_HOLD_MS);
        if (this.restParentHoldRing?.style) {
          this.restParentHoldRing.style.strokeDashoffset = String(REST_RING_CIRCUMFERENCE * (1 - t));
        }
        if (t >= 1) {
          this._cancelRestHold();
          this.parentDashboard?.open?.();
          return;
        }
        this._restHoldRaf = requestAnimationFrame(tick);
      };
      if (typeof requestAnimationFrame === "function") {
        this._restHoldRaf = requestAnimationFrame(tick);
      } else {
        this._cancelRestHold();
        this.parentDashboard?.open?.();
      }
    };

    const cancelMatchingHold = (e) => {
      const pid = e?.pointerId;
      if (this._restHoldPointerId !== null && pid !== undefined && pid !== this._restHoldPointerId) {
        return;
      }
      this._cancelRestHold();
    };
    const cancelAllHold = () => this._cancelRestHold();
    this._onRestHoldCancel = cancelAllHold;
    this._onRestHoldVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        this._cancelRestHold();
      }
    };

    btn.addEventListener("pointerdown", startHold);
    btn.addEventListener("pointerup", cancelMatchingHold);
    btn.addEventListener("pointerleave", cancelMatchingHold);
    btn.addEventListener("pointercancel", cancelMatchingHold);
    btn.addEventListener("lostpointercapture", cancelMatchingHold);
    btn.addEventListener("contextmenu", (e) => e?.preventDefault?.());
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("blur", this._onRestHoldCancel);
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", this._onRestHoldVisibility);
    }
  }

  _cancelRestHold() {
    const pid = this._restHoldPointerId;
    this._restHoldPointerId = null;
    if (pid !== null && pid !== undefined) {
      try {
        if (this.restParentHoldBtn?.hasPointerCapture?.(pid)) {
          this.restParentHoldBtn.releasePointerCapture?.(pid);
        }
      } catch (_) {}
    }
    if (this._restHoldRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this._restHoldRaf);
    }
    this._restHoldRaf = null;
    if (this.restParentHoldRing?.style) {
      this.restParentHoldRing.style.strokeDashoffset = String(REST_RING_CIRCUMFERENCE);
    }
  }

  _handleRestLumiTap() {
    this._restSleepTaps += 1;
    this.synth?.unlock?.({ userGesture: true });
    if (this._restSleepTaps === 1) {
      if (this.restBubbleEl) {
        this.restBubbleEl.textContent = "なでなで… もうすぐ ねむれるよ 💤";
      }
      if (this.restLumiHintEl) {
        this.restLumiHintEl.textContent = "👆 もう1かい なでて あげよう";
      }
      this.synth?.playRestSleepTap?.(false);
      spawnPetHeartBurst(this.restLumiBtn, {
        level: 1,
        muted: Boolean(this.synth?.isMuted?.()),
        leveledUp: false
      });
      return;
    }

    this.restLumiBtn?.classList?.add("is-sleeping");
    if (this.restBubbleEl) {
      this.restBubbleEl.textContent = "すやすや… おやすみ 💤";
    }
    if (this.restLumiHintEl) {
      this.restLumiHintEl.textContent = "🌙 ルミは ぐっすり ねむったよ！";
    }
    this.synth?.playRestSleepTap?.(true);
    spawnPetHeartBurst(this.restLumiBtn, {
      level: 3,
      muted: Boolean(this.synth?.isMuted?.()),
      leveledUp: false
    });
  }

  openRestOverlay() {
    this.flushPlayTime();
    this._restSleepTaps = 0;
    this.restLumiBtn?.classList?.remove("is-sleeping");
    if (this.restBubbleEl) {
      this.restBubbleEl.textContent = "ふわぁ… 💤";
    }
    if (this.restLumiHintEl) {
      this.restLumiHintEl.textContent = "👆 ルミを タップして ねかしつけよう";
    }
    if (this.restHeadingEl) {
      this.restHeadingEl.textContent = "🌙 きょうは たくさん がんばったね！ めを やすめよう";
    }
    if (this.restSummaryEl) {
      const todaySummary = typeof this.storage.getTodayPlaySummary === "function"
        ? this.storage.getTodayPlaySummary()
        : null;
      const todayStars = todaySummary?.activeStars || todaySummary?.totalStarsToday || 0;
      this.restSummaryEl.textContent = todayStars > 0
        ? `きょうは ★${todayStars}こ あつめたよ！`
        : "きょうも よく がんばったね！";
    }
    if (this.restOverlay) {
      this.restOverlay.hidden = false;
    }
    this.synth?.playRestChime?.();
  }

  closeRestOverlay() {
    this._cancelRestHold();
    if (this.restOverlay) {
      this.restOverlay.hidden = true;
    }
    this._lastPlayTickMs = this._nowMs();
  }

  _syncResultLimitUI(limitReached) {
    const isReached = Boolean(limitReached);
    if (this.resultRestNote) {
      this.resultRestNote.hidden = !isReached;
    }
    if (this.resultReplayBtn) {
      this.resultReplayBtn.hidden = isReached;
      if (isReached) {
        this.resultReplayBtn.disabled = true;
        this.resultReplayBtn.setAttribute?.("aria-disabled", "true");
      }
    }
    if (this.resultRestBtn) {
      this.resultRestBtn.hidden = !isReached;
    }
  }

  _handleParentPlayTimeChanged() {
    this._pendingElapsedMs = 0;
    this._lastPlayTickMs = this._nowMs();
    const status = typeof this.storage.getPlayTimeStatus === "function"
      ? this.storage.getPlayTimeStatus()
      : null;
    const isReached = Boolean(status?.reached);
    if (!isReached) {
      this._resultLimitReached = false;
      this.closeRestOverlay();
      if (this.resultOverlay && !this.resultOverlay.hidden) {
        this._syncResultLimitUI(false);
        const hatchBlocking = Boolean(
          this._hatchState && (!this._hatchState.revealed || (this._hatchState.completed && !this._hatchState.revealed))
        );
        this._setResultButtonsDisabled(hatchBlocking);
      }
    } else if (this.resultOverlay && !this.resultOverlay.hidden) {
      this._resultLimitReached = true;
      this._syncResultLimitUI(true);
    }
    this.homeView.render();
  }

  _handleParentClosed() {
    this._lastPlayTickMs = this._nowMs();
    const status = typeof this.storage.getPlayTimeStatus === "function"
      ? this.storage.getPlayTimeStatus()
      : null;
    if (!status?.reached && this.restOverlay && !this.restOverlay.hidden) {
      this.closeRestOverlay();
    }
    this.homeView.render();
    this._maybeApplyPendingSwReload();
  }

  _isHatchPending() {
    return Boolean(this._hatchState && !this._hatchState.revealed);
  }

  _setResultButtonsDisabled(disabled) {
    const isDisabled = Boolean(disabled);
    [this.resultHomeBtn, this.resultCollectionBtn, this.resultReplayBtn, this.resultRestBtn].forEach((btn) => {
      if (!btn) return;
      const forceDisabled = btn === this.resultReplayBtn && this._resultLimitReached;
      const finalDisabled = isDisabled || forceDisabled;
      btn.disabled = finalDisabled;
      btn.setAttribute("aria-disabled", String(finalDisabled));
    });
  }

  _clearHatchBurst() {
    if (!this.hatchBurstLayerEl) return;
    if (Array.isArray(this.hatchBurstLayerEl.children)) {
      for (const child of [...this.hatchBurstLayerEl.children]) {
        child?.remove?.();
      }
    }
    this.hatchBurstLayerEl.innerHTML = "";
  }

  _clearResultTimers() {
    this._resultTimers.forEach((id) => clearTimeout(id));
    this._resultTimers = [];
    this._hatchState = null;
    this._clearHatchBurst();
    if (this.hatchStage) {
      this.hatchStage.hidden = true;
      if (this.hatchStage.dataset) {
        this.hatchStage.dataset.hatchStep = "0";
      }
    }
    if (this.hatchOnomatopoeiaEl) {
      this.hatchOnomatopoeiaEl.hidden = true;
      this.hatchOnomatopoeiaEl.textContent = "";
      this.hatchOnomatopoeiaEl.classList.remove("is-pop");
    }
    if (this.hatchBondBadgeEl) {
      this.hatchBondBadgeEl.hidden = true;
      this.hatchBondBadgeEl.textContent = "";
    }
    this.resultPanel?.classList.remove("is-hatch-pending", "is-hatch-revealed");
    this.resultCollectionBtn?.classList.remove("is-hatched");
    if (this.resultDailyBadge) {
      this.resultDailyBadge.hidden = true;
      this.resultDailyBadge.innerHTML = "";
      this.resultDailyBadge.classList.remove("is-all-clear", "is-pop");
    }
    if (this.resultBadgeToast) {
      this.resultBadgeToast.hidden = true;
      this.resultBadgeToast.innerHTML = "";
      this.resultBadgeToast.classList?.remove("is-pop", "is-muted");
    }
    this._setResultButtonsDisabled(false);
  }

  _renderHatchStepDots(step, maxSteps = 3) {
    if (!this.hatchStepDotsEl) return;
    this.hatchStepDotsEl.innerHTML = "";
    for (let i = 0; i < maxSteps; i++) {
      const dot = document.createElement("span");
      dot.className = `hatch-step-dot ${i < step ? "is-done" : ""}`.trim();
      this.hatchStepDotsEl.appendChild(dot);
    }
  }

  _renderHatchEggSVG(step = 0) {
    if (step >= 3) {
      return `
        <span class="hatch-shell-half is-left">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <path d="M60 16 C35 16 22 44 22 68 C22 92 38 106 60 106 L53 84 L64 66 L52 48 L62 32 Z" fill="#fffbeb" stroke="#f59e0b" stroke-width="4" stroke-linejoin="round"/>
            <ellipse cx="41" cy="45" rx="6" ry="12" transform="rotate(-18 41 45)" fill="#ffffff" opacity="0.92"/>
            <circle cx="38" cy="82" r="5" fill="#fbcfe8" opacity="0.9"/>
          </svg>
        </span>
        <span class="hatch-shell-half is-right">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <path d="M60 16 C85 16 98 44 98 68 C98 92 82 106 60 106 L53 84 L64 66 L52 48 L62 32 Z" fill="#fffbeb" stroke="#f59e0b" stroke-width="4" stroke-linejoin="round"/>
            <circle cx="77" cy="74" r="6.5" fill="#fde047" opacity="0.88"/>
            <circle cx="78" cy="44" r="4.5" fill="#bae6fd" opacity="0.9"/>
          </svg>
        </span>
      `;
    }

    const crackSmall = step >= 1
      ? `<path class="hatch-crack hatch-crack-1" d="M58 36 L52 50 L62 60 L56 71" fill="none" stroke="#92400e" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`
      : "";
    const crackBig = step >= 2
      ? `
        <path class="hatch-crack-glow" d="M58 26 L51 48 L66 62 L53 80 L61 92 M40 54 L52 50 M66 62 L82 57" fill="none" stroke="#fef08a" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" opacity="0.92"/>
        <path class="hatch-crack hatch-crack-2" d="M58 26 L51 48 L66 62 L53 80 L61 92 M40 54 L52 50 M66 62 L82 57" fill="none" stroke="#78350f" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"/>
      `
      : "";
    const sparkles = step === 0
      ? `<circle cx="24" cy="30" r="3.5" fill="#f59e0b" opacity="0.8"/><circle cx="96" cy="34" r="3" fill="#ec4899" opacity="0.85"/><path d="M92 78 L95 85 L102 88 L95 91 L92 98 L89 91 L82 88 L89 85 Z" fill="#facc15"/>`
      : step === 1
        ? `<path d="M22 36 L25 41 L30 43 L25 45 L22 50 L19 45 L14 43 L19 41 Z" fill="#fbbf24"/><circle cx="96" cy="38" r="3.5" fill="#f43f5e" opacity="0.85"/>`
        : `<path d="M20 28 L24 36 L32 39 L24 42 L20 50 L16 42 L8 39 L16 36 Z" fill="#fef08a"/><path d="M96 26 L99 33 L106 36 L99 39 L96 46 L93 39 L86 36 L93 33 Z" fill="#fde047"/><circle cx="95" cy="84" r="4" fill="#f472b6"/>`;

    return `
      <svg viewBox="0 0 120 120" class="hatch-egg-svg" aria-hidden="true">
        <defs>
          <radialGradient id="hatchEggGrad" cx="42%" cy="35%" r="65%">
            <stop offset="0%" stop-color="#ffffff"/>
            <stop offset="55%" stop-color="#fffbeb"/>
            <stop offset="100%" stop-color="#fef3c7"/>
          </radialGradient>
        </defs>
        <ellipse cx="60" cy="64" rx="34" ry="42" fill="url(#hatchEggGrad)" stroke="#f59e0b" stroke-width="4.2"/>
        <ellipse cx="46" cy="46" rx="7.5" ry="14" transform="rotate(-18 46 46)" fill="#ffffff" opacity="0.95"/>
        <circle cx="76" cy="76" r="6.5" fill="#fde047" opacity="0.85"/>
        <circle cx="42" cy="82" r="5" fill="#fbcfe8" opacity="0.9"/>
        <circle cx="76" cy="44" r="4" fill="#bae6fd" opacity="0.85"/>
        ${crackBig}
        ${crackSmall}
        ${sparkles}
      </svg>
    `;
  }

  _showHatchOnomatopoeia(text) {
    if (!this.hatchOnomatopoeiaEl) return;
    this.hatchOnomatopoeiaEl.textContent = text;
    this.hatchOnomatopoeiaEl.hidden = false;
    this.hatchOnomatopoeiaEl.classList.remove("is-pop");
    void this.hatchOnomatopoeiaEl.offsetWidth;
    this.hatchOnomatopoeiaEl.classList.add("is-pop");
  }

  _spawnHatchParticles(count = 14, kind = "burst") {
    if (!this.hatchBurstLayerEl || typeof document === "undefined") return;
    const colors = ["#facc15", "#f472b6", "#38bdf8", "#a78bfa", "#34d399", "#fb923c"];
    for (let i = 0; i < count; i++) {
      const p = document.createElement("span");
      const angle = (Math.PI * 2 * i) / count + ((i % 2) * 0.14 - 0.07);
      const dist = kind === "burst"
        ? 58 + (i % 4) * 16
        : kind === "crack"
          ? 42 + (i % 3) * 10
          : 34 + (i % 2) * 10;
      const tx = Math.round(Math.cos(angle) * dist);
      const ty = Math.round(Math.sin(angle) * dist - (kind === "burst" ? 12 : 6));
      const rot = `${(i % 2 === 0 ? 1 : -1) * (90 + i * 24)}deg`;
      const pType = kind === "burst"
        ? (i % 3 === 0 ? "is-star" : "is-confetti")
        : (i % 2 === 0 ? "is-chip" : "is-star");

      p.className = `hatch-particle ${pType}`;
      if (pType === "is-star") {
        p.textContent = i % 2 === 0 ? "★" : "✦";
      }
      if (p.style?.setProperty) {
        p.style.setProperty("--tx", `${tx}px`);
        p.style.setProperty("--ty", `${ty}px`);
        p.style.setProperty("--rot", rot);
        p.style.setProperty("--p-color", colors[i % colors.length]);
        p.style.setProperty("--p-delay", `${(i % 4) * 20}ms`);
        p.style.setProperty("--p-dur", kind === "burst" ? "0.45s" : "0.36s");
      }

      const cleanup = () => p.remove?.();
      p.addEventListener?.("animationend", cleanup, { once: true });
      const tid = setTimeout(cleanup, 650);
      this._resultTimers.push(tid);
      this.hatchBurstLayerEl.appendChild(p);
    }
  }

  _updateHatchStageUI(step) {
    if (this.hatchStage?.dataset) {
      this.hatchStage.dataset.hatchStep = String(step);
    }
    this._renderHatchStepDots(step, 3);
    if (this.hatchEggVisualEl) {
      this.hatchEggVisualEl.innerHTML = this._renderHatchEggSVG(step);
    }
    if (this.hatchHandHintEl) {
      this.hatchHandHintEl.hidden = step > 0;
    }
    if (step === 0) {
      if (this.hatchPromptEl) this.hatchPromptEl.textContent = "🥚 たまごを 3かい タップして わろう！";
      if (this.hatchCountBadgeEl) this.hatchCountBadgeEl.textContent = "あと 3かい！";
    } else if (step === 1) {
      if (this.hatchPromptEl) this.hatchPromptEl.textContent = "いいぞ！ もうひとおし！";
      if (this.hatchCountBadgeEl) this.hatchCountBadgeEl.textContent = "あと 2かい！";
    } else if (step === 2) {
      if (this.hatchPromptEl) this.hatchPromptEl.textContent = "あともう 1かい！ なかから ひかってるよ！";
      if (this.hatchCountBadgeEl) this.hatchCountBadgeEl.textContent = "あと 1かい！";
    } else {
      if (this.hatchPromptEl) this.hatchPromptEl.textContent = "🎉 パカッ！ なかまが うまれたよ！";
      if (this.hatchCountBadgeEl) this.hatchCountBadgeEl.textContent = "うまれた！！";
    }
  }

  _handleHatchEggTap() {
    const state = this._hatchState;
    if (!state || state.completed) return;

    const now = typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
    if (now - state.lastTapAt < 180) return;
    state.lastTapAt = now;

    const nextStep = Math.min(state.maxSteps, state.step + 1);
    state.step = nextStep;
    this.synth.unlock({ userGesture: true });

    if (nextStep === 1) {
      this.synth.playEggTap(Math.max(1, EGG_GOAL - 2), EGG_GOAL);
      this._updateHatchStageUI(1);
      this._showHatchOnomatopoeia("コン！");
      this._spawnHatchParticles(5, "tap");
    } else if (nextStep === 2) {
      this.synth.playEggTap(Math.max(1, EGG_GOAL - 1), EGG_GOAL);
      this._updateHatchStageUI(2);
      this._showHatchOnomatopoeia("ピキッ！");
      this._spawnHatchParticles(8, "crack");
    } else {
      this._completeHatchReveal(state);
    }
  }

  _completeHatchReveal(state) {
    state.completed = true;
    this._updateHatchStageUI(3);
    this._showHatchOnomatopoeia("パカッ！");
    this._clearHatchBurst();
    this._spawnHatchParticles(14, "burst");
    this.synth.playHatch({ isNew: Boolean(state.reward.isNewCreature) });

    const revealTimer = setTimeout(() => {
      if (this._hatchState !== state) return;
      state.revealed = true;
      if (this.hatchStage) this.hatchStage.hidden = true;
      this._clearHatchBurst();
      if (this.hatchBox) this.hatchBox.hidden = false;
      if (this.resultEggProgress) this.resultEggProgress.hidden = false;
      this.resultPanel?.classList.remove("is-hatch-pending");
      this.resultPanel?.classList.add("is-hatch-revealed");
      this._setResultButtonsDisabled(false);
      this.resultCollectionBtn?.classList.add("is-hatched");
    }, 420);
    this._resultTimers.push(revealTimer);
  }

  _syncSoundUI() {
    const muted = this.storage.isMuted();
    this.soundBtns.forEach((btn) => {
      if (!btn) return;
      btn.textContent = muted ? "🔇" : "🔊";
      btn.classList.toggle("is-muted", muted);
      btn.setAttribute("aria-pressed", String(!muted));
      btn.setAttribute("aria-label", muted ? "おと オフ（タップでオン）" : "おと オン（タップでオフ）");
    });
  }

  _showSoundToast(message, kind = "on", durationMs = 1300) {
    if (!this.soundToastEl) return;
    if (this._soundToastTimer !== null) {
      clearTimeout(this._soundToastTimer);
      this._soundToastTimer = null;
    }
    this.soundToastEl.textContent = message;
    if (this.soundToastEl.dataset) {
      this.soundToastEl.dataset.kind = kind;
    }
    this.soundToastEl.hidden = false;
    this.soundToastEl.classList.remove("is-visible");
    void this.soundToastEl.offsetWidth;
    this.soundToastEl.classList.add("is-visible");

    this._soundToastTimer = setTimeout(() => {
      this._soundToastTimer = null;
      if (!this.soundToastEl) return;
      this.soundToastEl.classList.remove("is-visible");
      this.soundToastEl.hidden = true;
    }, durationMs);
    if (typeof this._soundToastTimer?.unref === "function") {
      this._soundToastTimer.unref();
    }
  }

  _triggerSoundToggleFeedback(muted) {
    if (this._soundPulseTimer !== null) {
      clearTimeout(this._soundPulseTimer);
      this._soundPulseTimer = null;
    }
    const animClasses = ["is-sound-pop-on", "is-sound-pop-off", "is-sound-ripple"];
    this.soundBtns.forEach((btn) => {
      if (!btn) return;
      btn.classList.remove(...animClasses);
      void btn.offsetWidth;
      btn.classList.add(muted ? "is-sound-pop-off" : "is-sound-pop-on");
      if (!muted) {
        btn.classList.add("is-sound-ripple");
      }
    });

    this._soundPulseTimer = setTimeout(() => {
      this._soundPulseTimer = null;
      this.soundBtns.forEach((btn) => btn?.classList.remove(...animClasses));
    }, 560);
    if (typeof this._soundPulseTimer?.unref === "function") {
      this._soundPulseTimer.unref();
    }

    this._showSoundToast(muted ? "🔇 しずかモード" : "🔊 おとが でるよ！", muted ? "off" : "on", 1300);
  }

  nudgeSoundToggle(triggerEl = null, message = "🔊 うえの「🔇」で おとON！") {
    this._clearSoundNudges();
    if (triggerEl && triggerEl.classList) {
      triggerEl.classList.remove("is-muted-nudge");
      void triggerEl.offsetWidth;
      triggerEl.classList.add("is-muted-nudge");
      this._nudgedEls.add(triggerEl);
    }
    this.soundBtns.forEach((btn) => {
      if (!btn) return;
      btn.classList.remove("is-nudge");
      void btn.offsetWidth;
      btn.classList.add("is-nudge");
    });
    this._showSoundToast(message, "nudge", 1900);

    this._nudgeTimer = setTimeout(() => {
      this._nudgeTimer = null;
      this._clearSoundNudges();
    }, 1900);
    if (typeof this._nudgeTimer?.unref === "function") {
      this._nudgeTimer.unref();
    }
  }

  showScreen(name) {
    if (typeof document !== "undefined" && document.documentElement?.dataset) {
      document.documentElement.dataset.screen = name;
    }
    this._clearSoundNudges();
    Object.entries(this.screens).forEach(([key, el]) => {
      el?.classList?.toggle?.("active", key === name);
    });
    if (name === "game") {
      const themeMeta = typeof document !== "undefined"
        ? document.querySelector?.('meta[name="theme-color"]')
        : null;
      if (themeMeta && typeof themeMeta.setAttribute === "function") {
        themeMeta.setAttribute("content", GAME_THEME_COLOR);
      }
    } else if (name === "home") {
      const dailyCelebration = this._pendingDailyCelebration;
      this._pendingDailyCelebration = null;
      this.homeView.render(dailyCelebration ? { dailyCelebration } : {});
      this.homeView.syncTimeOfDayTheme?.();
      this._maybeApplyPendingSwReload();
    } else if (name === "collection") {
      this.homeView.syncTimeOfDayTheme?.();
      this.collectionView.render();
    }
  }

  _clearSoundNudges() {
    if (this._nudgeTimer !== null) {
      clearTimeout(this._nudgeTimer);
      this._nudgeTimer = null;
    }
    if (this.activeGame && typeof this.activeGame.clearSoundHint === "function") {
      this.activeGame.clearSoundHint();
    }
    this.soundBtns.forEach((btn) => btn?.classList.remove("is-nudge"));
    this._nudgedEls.forEach((el) => el?.classList?.remove("is-muted-nudge"));
    this._nudgedEls.clear();
    if (this.soundToastEl && this.soundToastEl.dataset?.kind === "nudge") {
      if (this._soundToastTimer !== null) {
        clearTimeout(this._soundToastTimer);
        this._soundToastTimer = null;
      }
      this.soundToastEl.classList.remove("is-visible");
      this.soundToastEl.hidden = true;
    }
  }

  stopActiveGame() {
    if (this._launchRafId !== null) {
      cancelAnimationFrame(this._launchRafId);
      this._launchRafId = null;
    }
    if (this.activeGame) {
      this.activeGame.destroy();
      this.activeGame = null;
    }
    this.synth.stopSpeech();
    this._clearSoundNudges();
    if (this.hudProgress) this.hudProgress.innerHTML = "";
    if (this.hudCombo) this.hudCombo.textContent = "";
  }

  launchGame(gameId) {
    const GameClass = GAME_CONSTRUCTORS[gameId];
    if (!GameClass) return false;

    const playStatus = this.flushPlayTime();
    if (playStatus?.reached) {
      this.openRestOverlay();
      return false;
    }

    this.stopActiveGame();
    this._clearResultTimers();
    if (this.resultOverlay) this.resultOverlay.hidden = true;
    this.activeGameId = gameId;
    this.synth?.unlock?.({ userGesture: true });
    this.showScreen("game");

    const game = new GameClass(this.gameCanvas, {
      storage: this.storage,
      synth: this.synth,
      onSoundNudge: (triggerEl, msg) => this.nudgeSoundToggle(triggerEl, msg),
      onProgress: (info) => {
        if (this.activeGame === game && !game.destroyed) {
          this._updateGameHud(info);
        }
      },
      onComplete: (summary) => {
        if (this.activeGame === game && !game.destroyed) {
          this._handleGameComplete(gameId, summary, game);
        }
      }
    });
    this.activeGame = game;

    // DOMレイアウト確定後にリサイズ＆スタート（1フレーム内の連打・即戻るによる二重起動防止）
    this._launchRafId = requestAnimationFrame(() => {
      this._launchRafId = null;
      if (this.activeGame === game && !game.destroyed) {
        game.loop.resize();
        game.start();
      }
    });
    return true;
  }

  _updateGameHud({ current, total, combo } = {}) {
    if (this.hudProgress) {
      this.hudProgress.innerHTML = "";
      for (let i = 0; i < total; i++) {
        const pip = document.createElement("span");
        pip.className = `hud-star-pip ${i < current ? "done" : ""}`;
        pip.textContent = i < current ? "★" : "";
        this.hudProgress.appendChild(pip);
      }
    }
    if (this.hudCombo) {
      this.hudCombo.textContent = combo >= 2 ? `🔥${combo}` : "";
    }
  }

  _renderResultDailyBadge({ newlyCompleted, bonusAwarded, bonusStars }) {
    if (!this.resultDailyBadge) return;
    if (!bonusAwarded && newlyCompleted.length === 0) {
      this.resultDailyBadge.hidden = true;
      this.resultDailyBadge.innerHTML = "";
      this.resultDailyBadge.classList.remove("is-all-clear", "is-pop");
      return;
    }

    const iconsHtml = newlyCompleted
      .map((m) => `<span class="result-daily-icon" aria-hidden="true">${getGameCardIconSVG(m.gameId)}</span>`)
      .join("");
    const iconsWrap = iconsHtml ? `<span class="result-daily-icons">${iconsHtml}</span>` : "";
    const text = bonusAwarded
      ? `👑 3つ ぜんぶ クリア！ +⭐${bonusStars || 3}`
      : "ミッション クリア！ ★";

    this.resultDailyBadge.innerHTML = `${iconsWrap}<span class="result-daily-text">${text}</span>`;
    this.resultDailyBadge.classList.toggle("is-all-clear", Boolean(bonusAwarded));
    this.resultDailyBadge.classList.remove("is-pop");
    void this.resultDailyBadge.offsetWidth;
    this.resultDailyBadge.classList.add("is-pop");
    this.resultDailyBadge.hidden = false;
  }

  _renderResultBadgeToast(newlyUnlockedBadges) {
    if (!this.resultBadgeToast) return;
    const list = Array.isArray(newlyUnlockedBadges) ? newlyUnlockedBadges : [];
    if (list.length === 0) {
      this.resultBadgeToast.hidden = true;
      this.resultBadgeToast.innerHTML = "";
      this.resultBadgeToast.classList?.remove("is-pop", "is-muted");
      return;
    }

    const muted = Boolean(this.synth?.isMuted?.());
    const heading = list.length > 1
      ? `🏅 きらきらバッジ ${list.length}こ ゲット！`
      : "🏅 きらきらバッジ ゲット！";
    const itemsHtml = list.map((b) => `
      <div class="result-badge-item" data-badge-id="${b.id}">
        <span class="result-badge-icon" aria-hidden="true">${renderBadgeSVG(b, true)}</span>
        <div class="result-badge-copy">
          <span class="result-badge-title">${b.title}</span>
          <span class="result-badge-hint">${b.hint}</span>
        </div>
      </div>
    `).join("");

    this.resultBadgeToast.innerHTML = `
      <div class="result-badge-head">${heading}</div>
      <div class="result-badge-list">${itemsHtml}</div>
    `;
    this.resultBadgeToast.classList?.toggle("is-muted", muted);
    this.resultBadgeToast.classList?.remove("is-pop");
    void this.resultBadgeToast.offsetWidth;
    this.resultBadgeToast.classList?.add("is-pop");
    this.resultBadgeToast.hidden = false;

    if (typeof this.synth?.playBondLevelUp === "function") {
      this.synth.playBondLevelUp(3);
    }
    spawnBadgeJoyBurst(this.resultBadgeToast, list[0], {
      muted,
      variant: "result"
    });
  }

  _handleGameComplete(gameId, summary = {}, sourceGame = this.activeGame) {
    const sessionGame = sourceGame || this.activeGame;
    if (sessionGame) {
      if (this.activeGame && sessionGame !== this.activeGame) return false;
      if (this._completedGames.has(sessionGame)) return false;
      this._completedGames.add(sessionGame);
    }

    const playStatus = this.flushPlayTime();
    const limitReached = Boolean(playStatus?.reached);
    const prevStreak = this.storage.getStreakSummary?.() || null;
    const playedBeforeToday = Boolean(prevStreak?.playedToday);
    const prevStreakCurrent = prevStreak?.current ?? 0;

    const safeSummary = summary && typeof summary === "object" ? summary : {};
    const reward = this.storage.recordSessionComplete(
      gameId,
      safeSummary.starsEarned,
      safeSummary.accuracyPct,
      CREATURE_IDS,
      Math.random,
      { bestCombo: safeSummary.bestCombo ?? 0 }
    );

    this._clearResultTimers();

    const dailyInfo = reward.daily || null;
    const newlyCompleted = Array.isArray(dailyInfo?.newlyCompletedMissions)
      ? dailyInfo.newlyCompletedMissions
      : [];
    const bonusAwarded = Boolean(dailyInfo?.bonusAwarded);
    const bonusStars = Number(reward.bonusStars ?? dailyInfo?.bonusStars ?? (bonusAwarded ? 3 : 0)) || 0;
    const streakInfo = reward.streak || null;
    const streakUpdated = Boolean(
      streakInfo && (!playedBeforeToday || streakInfo.current > prevStreakCurrent)
    );

    this._renderResultDailyBadge({ newlyCompleted, bonusAwarded, bonusStars });
    this._renderResultBadgeToast(reward.newlyUnlockedBadges);

    if (newlyCompleted.length > 0 || bonusAwarded || streakUpdated) {
      const prevPending = this._pendingDailyCelebration;
      this._pendingDailyCelebration = {
        completedMissionIds: [
          ...new Set([...(prevPending?.completedMissionIds || []), ...newlyCompleted.map((m) => m.id)])
        ],
        completedGameIds: [
          ...new Set([...(prevPending?.completedGameIds || []), ...newlyCompleted.map((m) => m.gameId)])
        ],
        allCompleted: Boolean(dailyInfo?.allCompleted),
        bonusAwarded: Boolean(prevPending?.bonusAwarded || bonusAwarded),
        bonusStars: (prevPending?.bonusStars || 0) + bonusStars,
        streakUpdated: Boolean(prevPending?.streakUpdated || streakUpdated),
        streakCurrent: streakInfo?.current ?? prevPending?.streakCurrent ?? 0,
        isHatchPending: false
      };
    }

    // 星の順次ポップ演出（無音でも順番に弾けて祝福感を伝える）
    this.resultStars?.forEach?.((starEl) => starEl?.classList?.remove?.("lit"));
    if (this.resultOverlay) {
      void this.resultOverlay.offsetWidth;
    }

    const earned = Math.max(1, Math.min(3, reward.starsEarned));
    if (this.resultMessageEl) {
      this.resultMessageEl.textContent = safeSummary.customMessage || RESULT_MESSAGES[earned] || RESULT_MESSAGES[1];
    }

    for (let i = 0; i < earned; i++) {
      const t = setTimeout(() => {
        this.resultStars?.[i]?.classList?.add?.("lit");
        this.synth.playStepCue(i + 1);
      }, 120 + i * 220);
      this._resultTimers.push(t);
    }

    // たまご進捗＆残りスター
    this._resultEggProgress = reward.eggProgress;
    if (this.resultEggIcon) {
      this.resultEggIcon.innerHTML = renderEggSVG(reward.eggProgress, EGG_GOAL);
      this.resultEggIcon.classList?.toggle("is-almost", (EGG_GOAL - (reward.eggProgress % EGG_GOAL)) === 1);
    }
    if (this.resultEggDots) {
      renderEggDots(this.resultEggDots, reward.eggProgress);
    }
    const remaining = Math.max(1, EGG_GOAL - (reward.eggProgress % EGG_GOAL));
    if (this.resultEggRemaining) {
      this.resultEggRemaining.textContent = remaining === 1
        ? "あと ★1こで たまごが うまれるよ！"
        : `つぎの たまごまで あと ★${remaining}こ！`;
    }

    // たまご孵化演出（満タン時は3タップ孵化ステージから段階解放、複数体孵化時も全ID連携）
    const hatchedEvents = Array.isArray(reward.hatchedEvents) && reward.hatchedEvents.length > 1
      ? reward.hatchedEvents
      : (reward.hatchedCreatureId
        ? [{
            creatureId: reward.hatchedCreatureId,
            isNewCreature: Boolean(reward.isNewCreature),
            bondResult: reward.bondResult || null
          }]
        : []);

    if (hatchedEvents.length > 0) {
      const primaryEvent = hatchedEvents.find((ev) => ev.isNewCreature) || hatchedEvents[hatchedEvents.length - 1];
      const creature = getCreatureById(primaryEvent.creatureId);
      const isNew = Boolean(primaryEvent.isNewCreature);
      const hasMulti = hatchedEvents.length > 1;
      if (this.hatchBadgeEl) {
        this.hatchBadgeEl.textContent = hasMulti
          ? `🎉 ${hatchedEvents.length}たい うまれたよ！`
          : (isNew ? "🎉 あたらしい なかま！" : "💖 また あえたね！");
      }
      if (this.hatchWrap) {
        this.hatchWrap.innerHTML = hasMulti
          ? hatchedEvents.map((ev) => renderCreatureSVG(getCreatureById(ev.creatureId), true)).join("")
          : renderCreatureSVG(creature, true);
      }
      if (this.hatchNameEl) {
        this.hatchNameEl.textContent = hasMulti
          ? hatchedEvents.map((ev) => getCreatureById(ev.creatureId).name).join(" ・ ")
          : creature.name;
      }
      if (this.hatchDescEl) {
        this.hatchDescEl.textContent = hasMulti
          ? "ずかんで なかまを みてみよう！"
          : (isNew ? creature.desc : "なかよし パワーアップ！");
      }
      if (this.hatchBondBadgeEl) {
        const bondEvent = hatchedEvents.find((ev) => !ev.isNewCreature && ev.bondResult?.accepted) || (!isNew ? primaryEvent : null);
        if (bondEvent && bondEvent.bondResult?.accepted) {
          const b = bondEvent.bondResult;
          this.hatchBondBadgeEl.textContent = b.leveledUp
            ? `👑 なかよし Lv.${b.level} アップ！ (+${b.added})`
            : `💗 なかよし +${b.added}！ (Lv.${b.level})`;
          this.hatchBondBadgeEl.hidden = false;
        } else {
          this.hatchBondBadgeEl.hidden = true;
          this.hatchBondBadgeEl.textContent = "";
        }
      }
      this.hatchBox?.classList?.toggle("is-new", isNew);
      this.hatchBox?.classList?.toggle("is-reunion", !isNew);
      if (this.hatchBox) this.hatchBox.hidden = true;
      if (this.resultEggProgress) this.resultEggProgress.hidden = true;

      this._hatchState = {
        step: 0,
        maxSteps: 3,
        reward,
        creature,
        hatchedEvents,
        lastTapAt: -Infinity,
        completed: false,
        revealed: false
      };

      if (this.hatchStage) {
        this.hatchStage.hidden = false;
      }
      this._updateHatchStageUI(0);
      this.resultPanel?.classList?.add("is-hatch-pending");
      this.resultPanel?.classList?.remove("is-hatch-revealed");
      this._setResultButtonsDisabled(true);
      this.resultCollectionBtn?.classList?.remove("is-hatched");
    } else {
      this._hatchState = null;
      if (this.hatchStage) this.hatchStage.hidden = true;
      this.hatchBox?.classList?.remove("is-new", "is-reunion");
      if (this.hatchBox) this.hatchBox.hidden = true;
      if (this.hatchBondBadgeEl) {
        this.hatchBondBadgeEl.hidden = true;
        this.hatchBondBadgeEl.textContent = "";
      }
      if (this.resultEggProgress) this.resultEggProgress.hidden = false;
      this.resultPanel?.classList?.remove("is-hatch-pending", "is-hatch-revealed");
      this._setResultButtonsDisabled(false);
      this.resultCollectionBtn?.classList?.remove("is-hatched");
    }

    this._resultLimitReached = limitReached;
    this._syncResultLimitUI(limitReached);
    if (this.resultOverlay) this.resultOverlay.hidden = false;
    return true;
  }

  destroy() {
    this._clearResultTimers();
    this._cancelRestHold();
    if (this._onRestHoldCancel && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("blur", this._onRestHoldCancel);
      this._onRestHoldCancel = null;
    }
    if (this._onRestHoldVisibility && typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", this._onRestHoldVisibility);
      this._onRestHoldVisibility = null;
    }
    if (this._playTimerId !== null) {
      clearInterval(this._playTimerId);
      this._playTimerId = null;
    }
    if (this._onVisibilityChange && typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", this._onVisibilityChange);
      this._onVisibilityChange = null;
    }
    if (this._onPageHide && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("pagehide", this._onPageHide);
      this._onPageHide = null;
    }
    if (
      this._onSwControllerChange &&
      typeof navigator !== "undefined" &&
      typeof navigator.serviceWorker?.removeEventListener === "function"
    ) {
      navigator.serviceWorker.removeEventListener("controllerchange", this._onSwControllerChange);
      this._onSwControllerChange = null;
    }
    this.parentDashboard?.destroy?.();
    this.homeView?.destroy?.();
  }

  _areAllOverlaysClosed() {
    const resultOpen = Boolean(this.resultOverlay && !this.resultOverlay.hidden);
    const restOpen = Boolean(this.restOverlay && !this.restOverlay.hidden);
    const parentOpen = Boolean(this.parentDashboard?.isOpen?.());
    const creatureOverlay = this.collectionView?.modalOverlay
      || (typeof document !== "undefined" ? document.getElementById?.("overlay-creature") : null);
    const creatureOpen = Boolean(creatureOverlay && !creatureOverlay.hidden);
    return !resultOpen && !restOpen && !parentOpen && !creatureOpen && !this._isHatchPending();
  }

  _isSafeForSwReload() {
    const currentScreen = typeof document !== "undefined" ? document.documentElement?.dataset?.screen : null;
    const onHome = currentScreen
      ? currentScreen === "home"
      : Boolean(this.screens?.home?.classList?.contains?.("active"));
    if (!onHome) return false;
    if (this.activeGame || this.activeGameId) return false;
    return this._areAllOverlaysClosed();
  }

  _reloadForSwUpdate() {
    if (this._swReloading) return false;
    this._pendingSwReload = false;
    this._swReloading = true;
    if (typeof window !== "undefined" && typeof window.location?.reload === "function") {
      window.location.reload();
      return true;
    }
    return false;
  }

  _maybeApplyPendingSwReload() {
    if (!this._pendingSwReload) return false;
    if (!this._isSafeForSwReload()) return false;
    return this._reloadForSwUpdate();
  }

  _checkForSwUpdate(now = Date.now()) {
    if (!this._swRegistration || typeof this._swRegistration.update !== "function") {
      return false;
    }
    if (now - this._lastSwUpdateCheckAt < SW_UPDATE_THROTTLE_MS) {
      return false;
    }
    this._lastSwUpdateCheckAt = now;
    Promise.resolve(this._swRegistration.update()).catch(() => {});
    return true;
  }

  _registerServiceWorker() {
    if (
      typeof navigator === "undefined" ||
      !("serviceWorker" in navigator) ||
      typeof navigator.serviceWorker?.register !== "function" ||
      typeof window === "undefined" ||
      window.location?.protocol === "file:"
    ) {
      return;
    }

    let hasController = Boolean(navigator.serviceWorker.controller);
    if (typeof navigator.serviceWorker.addEventListener === "function") {
      this._onSwControllerChange = () => {
        // 初回インストール時の clients.claim() ではリロードしない
        if (!hasController) {
          hasController = true;
          return;
        }
        if (this._isSafeForSwReload()) {
          this._reloadForSwUpdate();
        } else {
          this._pendingSwReload = true;
        }
      };
      navigator.serviceWorker.addEventListener("controllerchange", this._onSwControllerChange);
    }

    Promise.resolve(navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }))
      .then((reg) => {
        this._swRegistration = reg || null;
        this._lastSwUpdateCheckAt = Date.now();
      })
      .catch(() => {});
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => {
    new App();
  });
}
