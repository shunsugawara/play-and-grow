/**
 * ホーム画面ビュー（完全ノンバーバルUI）
 * プロファイル切替・たまご進捗・3ゲームの直感ビジュアルカードを描画。
 */
import { PROFILES, EGG_GOAL } from "../core/storage.js";
import { CREATURES } from "../core/creatures.js";

const GAME_CARDS_META = [
  {
    id: "starStep",
    cardClass: "card-star",
    symbols: "✨ ➔ 🐾",
    ariaLabel: "ホシノミチ（記憶とリズムホップ）",
    svg: `
      <svg viewBox="0 0 80 80" class="card-visual-svg" aria-hidden="true">
        <line x1="22" y1="56" x2="40" y2="24" stroke="#38bdf8" stroke-width="3.5" stroke-dasharray="4 4"/>
        <line x1="40" y1="24" x2="60" y2="48" stroke="#fde047" stroke-width="3.5"/>
        <circle cx="22" cy="56" r="10" fill="#1e293b" stroke="#38bdf8" stroke-width="3"/>
        <circle cx="40" cy="24" r="11" fill="#38bdf8"/>
        <circle cx="60" cy="48" r="11" fill="#fde047"/>
      </svg>
    `
  },
  {
    id: "spinGate",
    cardClass: "card-spin",
    symbols: "↻ ➔ 🧩",
    ariaLabel: "クルクルゲート（空間回転アクション）",
    svg: `
      <svg viewBox="0 0 80 80" class="card-visual-svg" aria-hidden="true">
        <rect x="10" y="14" width="60" height="16" rx="6" fill="#334155" stroke="#f472b6" stroke-width="2.5"/>
        <path d="M30 58 L30 40 L44 40 L44 48 L38 48 L38 58 Z" fill="#fde047" stroke="#ffffff" stroke-width="2"/>
        <path d="M52 38 A18 18 0 0 1 52 64" fill="none" stroke="#f472b6" stroke-width="3.5" stroke-linecap="round"/>
        <polygon points="56,64 46,66 52,57" fill="#f472b6"/>
      </svg>
    `
  },
  {
    id: "orbitCatch",
    cardClass: "card-orbit",
    symbols: "☄️ ➔ 🛸",
    ariaLabel: "ワープキャッチ（軌道予測キャッチ）",
    svg: `
      <svg viewBox="0 0 80 80" class="card-visual-svg" aria-hidden="true">
        <polyline points="24,14 66,38 38,60" fill="none" stroke="#38bdf8" stroke-width="3" stroke-dasharray="5 5"/>
        <circle cx="24" cy="14" r="8" fill="#fde047"/>
        <rect x="20" y="60" width="36" height="10" rx="5" fill="#34d399"/>
      </svg>
    `
  }
];

export function renderEggDots(container, progress) {
  container.innerHTML = "";
  for (let i = 0; i < EGG_GOAL; i++) {
    const dot = document.createElement("span");
    dot.className = `egg-dot ${i < progress ? "filled" : ""}`;
    dot.textContent = i < progress ? "★" : "";
    container.appendChild(dot);
  }
}

export class HomeView {
  constructor({ storage, synth, onSelectGame, onOpenCollection, onProfileChanged }) {
    this.storage = storage;
    this.synth = synth;
    this.onSelectGame = onSelectGame;
    this.onOpenCollection = onOpenCollection;
    this.onProfileChanged = onProfileChanged;

    this.profileBar = document.getElementById("profile-bar");
    this.eggDots = document.getElementById("home-egg-dots");
    this.totalStarsEl = document.getElementById("home-total-stars");
    this.creatureCountEl = document.getElementById("home-creature-count");
    this.gameCardsEl = document.getElementById("game-cards");

    document.getElementById("btn-open-collection").addEventListener("click", () => {
      this.synth.playTap();
      this.onOpenCollection();
    });
  }

  render() {
    const activeId = this.storage.state.activeProfileId;
    const profile = this.storage.getActiveProfile();

    // プロファイル切替チップ（アイコンのみ）
    this.profileBar.innerHTML = "";
    for (const meta of PROFILES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `profile-chip ${meta.id === activeId ? "active" : ""}`;
      btn.textContent = meta.emoji;
      btn.setAttribute("aria-label", `${meta.ageHint}プロファイル`);
      btn.setAttribute("aria-pressed", String(meta.id === activeId));
      btn.addEventListener("click", () => {
        if (this.storage.state.activeProfileId === meta.id) return;
        this.storage.setActiveProfile(meta.id);
        this.synth.playTap();
        this.render();
        if (this.onProfileChanged) this.onProfileChanged();
      });
      this.profileBar.appendChild(btn);
    }

    // たまごゲージ＆カウンター
    renderEggDots(this.eggDots, profile.eggProgress);
    this.totalStarsEl.textContent = String(profile.stars);
    this.creatureCountEl.textContent = `${profile.creatures.length}/${CREATURES.length}`;

    // 3ゲームカード描画
    this.gameCardsEl.innerHTML = "";
    for (const card of GAME_CARDS_META) {
      const skill = profile.games[card.id]?.skill ?? 1.5;
      const litBars = Math.max(1, Math.min(5, Math.ceil((skill / 10) * 5)));

      let barsHtml = "";
      for (let i = 0; i < 5; i++) {
        const h = 6 + i * 3;
        barsHtml += `<span class="lvl-bar ${i < litBars ? "lit" : ""}" style="height:${h}px"></span>`;
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `game-card ${card.cardClass}`;
      btn.setAttribute("aria-label", card.ariaLabel);
      btn.innerHTML = `
        ${card.svg}
        <div class="card-info">
          <div class="card-symbol-row" aria-hidden="true">${card.symbols}</div>
          <div class="card-level-bars" aria-hidden="true">${barsHtml}</div>
        </div>
        <div class="card-play-badge" aria-hidden="true">▶</div>
      `;

      btn.addEventListener("click", () => {
        this.synth.unlock();
        this.synth.playTap();
        this.onSelectGame(card.id);
      });

      this.gameCardsEl.appendChild(btn);
    }
  }
}
