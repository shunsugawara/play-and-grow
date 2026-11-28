/**
 * LumiHop メインエントリーポイント
 * 画面遷移・ゲームインスタンスの安全な生成と解放・結果/孵化演出・PWA登録を統括。
 */
import { StorageManager } from "./core/storage.js";
import { CREATURE_IDS, getCreatureById, renderCreatureSVG } from "./core/creatures.js";
import { SoundSynth } from "./audio/synth.js";
import { StarStepGame } from "./games/starStep.js";
import { SpinGateGame } from "./games/spinGate.js";
import { OrbitCatchGame } from "./games/orbitCatch.js";
import { HiraganaBeatGame, KanjiSlashGame } from "./games/traceRhythm.js";
import { ReadHopGame } from "./games/readHop.js?v=7";
import { HomeView, renderEggDots } from "./ui/homeView.js";
import { CollectionView } from "./ui/collectionView.js";
import { ParentDashboard } from "./ui/parentDashboard.js";

const GAME_CONSTRUCTORS = {
  starStep: StarStepGame,
  spinGate: SpinGateGame,
  orbitCatch: OrbitCatchGame,
  hiraganaBeat: HiraganaBeatGame,
  kanjiSlash: KanjiSlashGame,
  readHop: ReadHopGame
};

class App {
  constructor() {
    this.storage = new StorageManager();
    this.synth = new SoundSynth(this.storage.isMuted());

    this.activeGameId = null;
    this.activeGame = null;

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

    this.resultOverlay = document.getElementById("overlay-result");
    this.resultStars = document.querySelectorAll("#result-stars-row .result-star");
    this.hatchBox = document.getElementById("hatch-box");
    this.hatchWrap = document.getElementById("hatch-creature-wrap");
    this.resultEggDots = document.getElementById("result-egg-dots");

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
    // 音ON/OFFワンタップ切替（ホーム・ゲーム画面で同期）
    this.soundBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextMuted = !this.storage.isMuted();
        this.storage.setMuted(nextMuted);
        this.synth.setMuted(nextMuted);
        this._syncSoundUI();
        if (!nextMuted) {
          this.synth.unlock();
          this.synth.playTap();
        }
      });
    });

    document.getElementById("btn-game-back").addEventListener("click", () => {
      this.synth.playTap();
      this.stopActiveGame();
      this.showScreen("home");
    });

    document.getElementById("btn-result-home").addEventListener("click", () => {
      this.synth.playTap();
      this.resultOverlay.hidden = true;
      this.stopActiveGame();
      this.showScreen("home");
    });

    document.getElementById("btn-result-replay").addEventListener("click", () => {
      this.synth.playTap();
      this.resultOverlay.hidden = true;
      if (this.activeGameId) {
        this.launchGame(this.activeGameId);
      }
    });

    // ピンチズーム・ダブルタップズーム抑止の念押し
    document.addEventListener("gesturestart", (e) => e.preventDefault(), { passive: false });
  }

  _syncSoundUI() {
    const muted = this.storage.isMuted();
    this.soundBtns.forEach((btn) => {
      btn.textContent = muted ? "🔇" : "🔊";
      btn.classList.toggle("is-muted", muted);
    });
  }

  showScreen(name) {
    Object.entries(this.screens).forEach(([key, el]) => {
      el.classList.toggle("active", key === name);
    });
    if (name === "home") {
      this.homeView.render();
    } else if (name === "collection") {
      this.collectionView.render();
    }
  }

  stopActiveGame() {
    if (this.activeGame) {
      this.activeGame.destroy();
      this.activeGame = null;
    }
  }

  launchGame(gameId) {
    const GameClass = GAME_CONSTRUCTORS[gameId];
    if (!GameClass) return;

    this.stopActiveGame();
    this.resultOverlay.hidden = true;
    this.activeGameId = gameId;
    this.showScreen("game");

    this.activeGame = new GameClass(this.gameCanvas, {
      storage: this.storage,
      synth: this.synth,
      onProgress: (info) => this._updateGameHud(info),
      onComplete: (summary) => this._handleGameComplete(gameId, summary)
    });

    // DOMレイアウト確定後にリサイズ＆スタート
    requestAnimationFrame(() => {
      if (this.activeGame) {
        this.activeGame.loop.resize();
        this.activeGame.start();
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

    // 星獲得演出
    this.resultStars.forEach((starEl, idx) => {
      starEl.classList.toggle("lit", idx < reward.starsEarned);
    });

    renderEggDots(this.resultEggDots, reward.eggProgress);

    // たまご孵化演出！
    if (reward.hatchedCreatureId) {
      const creature = getCreatureById(reward.hatchedCreatureId);
      this.hatchWrap.innerHTML = renderCreatureSVG(creature, true);
      this.hatchBox.hidden = false;
      setTimeout(() => this.synth.playHatch(), 280);
    } else {
      this.hatchBox.hidden = true;
    }

    this.resultOverlay.hidden = false;
  }

  _registerServiceWorker() {
    if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }
}

window.addEventListener("DOMContentLoaded", () => {
  new App();
});
