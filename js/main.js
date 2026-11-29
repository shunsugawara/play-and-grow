/**
 * LumiHop メインエントリーポイント
 * 画面遷移・ゲームインスタンスの安全な生成と解放・結果/孵化演出・PWA登録を統括。
 */
import { StorageManager, EGG_GOAL } from "./core/storage.js";
import { CREATURE_IDS, getCreatureById, renderCreatureSVG } from "./core/creatures.js";
import { SoundSynth } from "./audio/synth.js";
import { StarStepGame } from "./games/starStep.js";
import { SpinGateGame } from "./games/spinGate.js";
import { OrbitCatchGame } from "./games/orbitCatch.js";
import { HiraganaBeatGame, KanjiSlashGame } from "./games/traceRhythm.js";
import { ReadHopGame } from "./games/readHop.js";
import { NumBeamGame } from "./games/numBeam.js";
import { HomeView, renderEggDots, renderEggSVG } from "./ui/homeView.js";
import { CollectionView } from "./ui/collectionView.js";
import { ParentDashboard } from "./ui/parentDashboard.js";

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
    this.resultStars = document.querySelectorAll("#result-stars-row .result-star");
    this.resultMessageEl = document.getElementById("result-message");
    this.hatchBox = document.getElementById("hatch-box");
    this.hatchBadgeEl = document.getElementById("hatch-badge");
    this.hatchWrap = document.getElementById("hatch-creature-wrap");
    this.hatchNameEl = document.getElementById("hatch-creature-name");
    this.hatchDescEl = document.getElementById("hatch-creature-desc");
    this.resultEggIcon = document.getElementById("result-egg-icon");
    this.resultEggDots = document.getElementById("result-egg-dots");
    this.resultEggRemaining = document.getElementById("result-egg-remaining");
    this.resultCollectionBtn = document.getElementById("btn-result-collection");

    this.homeView = new HomeView({
      storage: this.storage,
      synth: this.synth,
      onSelectGame: (id) => this.launchGame(id),
      onOpenCollection: () => this.showScreen("collection"),
      onProfileChanged: () => this._syncSoundUI()
    });

    this.collectionView = new CollectionView({
      storage: this.storage,
      synth: this.synth,
      onBack: () => this.showScreen("home")
    });

    this.parentDashboard = new ParentDashboard({
      storage: this.storage,
      synth: this.synth,
      onReset: () => this.homeView.render()
    });

    this._bindGlobalEvents();
    this._syncSoundUI();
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
          this.synth.unlock();
          this.synth.playTap();
        }
      });
    });

    // iOS Safari等でバックグラウンド復帰時に音声状態を復帰させる
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && !this.synth.isMuted()) {
        this.synth.unlock();
      }
    });

    document.getElementById("btn-game-back").addEventListener("click", () => {
      this.synth.playTap();
      this.stopActiveGame();
      this.activeGameId = null;
      this.showScreen("home");
    });

    document.getElementById("btn-result-home").addEventListener("click", () => {
      this.synth.playTap();
      this._clearResultTimers();
      this.resultOverlay.hidden = true;
      this.stopActiveGame();
      this.activeGameId = null;
      this.showScreen("home");
    });

    this.resultCollectionBtn.addEventListener("click", () => {
      this.synth.playTap();
      this._clearResultTimers();
      this.resultOverlay.hidden = true;
      this.stopActiveGame();
      this.activeGameId = null;
      this.showScreen("collection");
    });

    document.getElementById("btn-result-replay").addEventListener("click", () => {
      this.synth.playTap();
      this._clearResultTimers();
      this.resultOverlay.hidden = true;
      if (this.activeGameId) {
        this.launchGame(this.activeGameId);
      }
    });

    // ピンチズーム・ダブルタップズーム抑止の念押し
    document.addEventListener("gesturestart", (e) => e.preventDefault(), { passive: false });
  }

  _clearResultTimers() {
    this._resultTimers.forEach((id) => clearTimeout(id));
    this._resultTimers = [];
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
    this._clearSoundNudges();
    Object.entries(this.screens).forEach(([key, el]) => {
      el.classList.toggle("active", key === name);
    });
    if (name === "home") {
      this.homeView.render();
    } else if (name === "collection") {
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
    if (!GameClass) return;

    this.stopActiveGame();
    this._clearResultTimers();
    this.resultOverlay.hidden = true;
    this.activeGameId = gameId;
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
          this._handleGameComplete(gameId, summary);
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
  }

  _updateGameHud({ current, total, combo }) {
    this.hudProgress.innerHTML = "";
    for (let i = 0; i < total; i++) {
      const pip = document.createElement("span");
      pip.className = `hud-star-pip ${i < current ? "done" : ""}`;
      pip.textContent = i < current ? "★" : "";
      this.hudProgress.appendChild(pip);
    }
    this.hudCombo.textContent = combo >= 2 ? `🔥${combo}` : "";
  }

  _handleGameComplete(gameId, summary) {
    const reward = this.storage.recordSessionComplete(
      gameId,
      summary.starsEarned,
      summary.accuracyPct,
      CREATURE_IDS
    );

    this._clearResultTimers();

    // 星の順次ポップ演出（無音でも順番に弾けて祝福感を伝える）
    this.resultStars.forEach((starEl) => starEl.classList.remove("lit"));
    void this.resultOverlay.offsetWidth;

    const earned = Math.max(1, Math.min(3, reward.starsEarned));
    this.resultMessageEl.textContent = summary.customMessage || RESULT_MESSAGES[earned] || RESULT_MESSAGES[1];

    for (let i = 0; i < earned; i++) {
      const t = setTimeout(() => {
        this.resultStars[i].classList.add("lit");
        this.synth.playStepCue(i + 1);
      }, 120 + i * 220);
      this._resultTimers.push(t);
    }

    // たまご進捗＆残りスター
    this.resultEggIcon.innerHTML = renderEggSVG(reward.eggProgress, EGG_GOAL);
    renderEggDots(this.resultEggDots, reward.eggProgress);
    const remaining = Math.max(1, EGG_GOAL - (reward.eggProgress % EGG_GOAL));
    this.resultEggRemaining.textContent = remaining === 1
      ? "あと ★1こで たまごが うまれるよ！"
      : `つぎの たまごまで あと ★${remaining}こ！`;

    // たまご孵化演出（新規／重複出し分け＋キャラ名＆図鑑導線）
    if (reward.hatchedCreatureId) {
      const creature = getCreatureById(reward.hatchedCreatureId);
      this.hatchBadgeEl.textContent = reward.isNewCreature
        ? "🎉 あたらしい なかま！"
        : "✨ また あえたね！";
      this.hatchWrap.innerHTML = renderCreatureSVG(creature, true);
      this.hatchNameEl.textContent = creature.name;
      this.hatchDescEl.textContent = reward.isNewCreature
        ? creature.desc
        : "なかよし パワーが アップしたよ！";
      this.hatchBox.hidden = false;
      this.resultCollectionBtn.classList.add("is-hatched");
      const hatchTimer = setTimeout(() => this.synth.playHatch(), 360);
      this._resultTimers.push(hatchTimer);
    } else {
      this.hatchBox.hidden = true;
      this.resultCollectionBtn.classList.remove("is-hatched");
    }

    this.resultOverlay.hidden = false;
  }

  _registerServiceWorker() {
    if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => {
    new App();
  });
}
