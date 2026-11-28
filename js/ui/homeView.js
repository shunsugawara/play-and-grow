/**
 * ホーム画面ビュー（明るくリッチなモバイルファーストUI）
 * 動くSVGマスコット・プロファイル切替・たまご進捗・3つの立体ゲームカードを描画。
 */
import { PROFILES, EGG_GOAL } from "../core/storage.js";
import { CREATURES, getCreatureById, renderCreatureSVG } from "../core/creatures.js";

const PROFILE_MASCOTS = {
  chick: "lumi_comet",
  fox: "lumi_fox",
  cat: "lumi_cat"
};

const GAME_CARDS_META = [
  {
    id: "readHop",
    name: "よんで ぴょん！",
    cardClass: "card-read",
    tagIcons: "📖 ➔ 🐾",
    ariaLabel: "よんでぴょん（小学1年生の音読と読解アクション）",
    svg: `
      <svg viewBox="0 0 80 80" class="card-visual-svg" aria-hidden="true">
        <path d="M12 56 Q26 50 40 56 Q54 50 68 56 L68 24 Q54 18 40 24 Q26 18 12 24 Z" fill="#1e3a8a" stroke="#7dd3fc" stroke-width="2.5"/>
        <line x1="40" y1="24" x2="40" y2="56" stroke="#7dd3fc" stroke-width="2"/>
        <line x1="18" y1="34" x2="34" y2="34" stroke="#fde047" stroke-width="3.5" stroke-linecap="round"/>
        <line x1="18" y1="43" x2="32" y2="43" stroke="#bae6fd" stroke-width="3" stroke-linecap="round"/>
        <line x1="46" y1="34" x2="62" y2="34" stroke="#34d399" stroke-width="3.5" stroke-linecap="round"/>
        <line x1="46" y1="43" x2="60" y2="43" stroke="#bae6fd" stroke-width="3" stroke-linecap="round"/>
        <circle cx="54" cy="18" r="9" fill="#fde047"/>
        <circle cx="51" cy="17" r="1.6" fill="#0f172a"/>
        <circle cx="57" cy="17" r="1.6" fill="#0f172a"/>
      </svg>
    `
  },
  {
    id: "hiraganaBeat",
    name: "ひらがな ビート",
    cardClass: "card-hira",
    tagIcons: "🖌️ ➔ 🎵",
    ariaLabel: "ひらがなビート（書き順なぞりリズムアクション）",
    svg: `
      <svg viewBox="0 0 80 80" class="card-visual-svg" aria-hidden="true">
        <path d="M22 24 H56" stroke="#fde047" stroke-width="5" stroke-linecap="round"/>
        <path d="M39 16 V60" stroke="#38bdf8" stroke-width="5" stroke-linecap="round"/>
        <path d="M52 34 C46 58 22 64 22 50 C22 36 58 34 58 54 C58 62 50 66 44 66" fill="none" stroke="#f472b6" stroke-width="5" stroke-linecap="round"/>
        <circle cx="22" cy="24" r="6" fill="#fde047" stroke="#0f172a" stroke-width="2"/>
        <text x="22" y="27" text-anchor="middle" fill="#0f172a" font-size="8" font-weight="900">1</text>
        <text x="64" y="24" text-anchor="middle" font-size="14">🎵</text>
      </svg>
    `
  },
  {
    id: "kanjiSlash",
    name: "かんじ スラッシュ",
    cardClass: "card-kanji",
    tagIcons: "⚔️ ➔ 🔥",
    ariaLabel: "かんじスラッシュ（漢字書き順リズムアクション）",
    svg: `
      <svg viewBox="0 0 80 80" class="card-visual-svg" aria-hidden="true">
        <path d="M18 30 L24 44" stroke="#38bdf8" stroke-width="5" stroke-linecap="round"/>
        <path d="M62 28 L52 40" stroke="#34d399" stroke-width="5" stroke-linecap="round"/>
        <path d="M40 16 V48 C36 60 24 68 16 70" fill="none" stroke="#f472b6" stroke-width="5" stroke-linecap="round"/>
        <path d="M39 46 L64 68" stroke="#fde047" stroke-width="5" stroke-linecap="round"/>
        <line x1="14" y1="64" x2="66" y2="16" stroke="#ffffff" stroke-width="3" stroke-linecap="round" opacity="0.75"/>
        <circle cx="18" cy="30" r="6" fill="#fde047" stroke="#0f172a" stroke-width="2"/>
        <text x="18" y="33" text-anchor="middle" fill="#0f172a" font-size="8" font-weight="900">1</text>
      </svg>
    `
  },
  {
    id: "starStep",
    name: "ほしのみち",
    cardClass: "card-star",
    tagIcons: "👀 ➔ 🐾",
    ariaLabel: "ほしのみち（記憶とリズムホップ）",
    svg: `
      <svg viewBox="0 0 80 80" class="card-visual-svg" aria-hidden="true">
        <line x1="20" y1="58" x2="40" y2="22" stroke="#38bdf8" stroke-width="4" stroke-dasharray="4 4"/>
        <line x1="40" y1="22" x2="62" y2="50" stroke="#fde047" stroke-width="4" stroke-linecap="round"/>
        <circle cx="20" cy="58" r="10" fill="#1e293b" stroke="#38bdf8" stroke-width="3"/>
        <circle cx="40" cy="22" r="11" fill="#38bdf8"/>
        <circle cx="62" cy="50" r="12" fill="#fde047"/>
        <circle cx="58" cy="48" r="2" fill="#0f172a"/>
        <circle cx="66" cy="48" r="2" fill="#0f172a"/>
      </svg>
    `
  },
  {
    id: "spinGate",
    name: "くるくる ゲート",
    cardClass: "card-spin",
    tagIcons: "↻ ➔ 🧩",
    ariaLabel: "くるくるゲート（空間回転アクション）",
    svg: `
      <svg viewBox="0 0 80 80" class="card-visual-svg" aria-hidden="true">
        <rect x="8" y="12" width="64" height="18" rx="7" fill="#312e81" stroke="#f472b6" stroke-width="3"/>
        <rect x="30" y="15" width="20" height="12" rx="4" fill="#090d24" stroke="#fde047" stroke-width="2"/>
        <path d="M26 62 L26 42 L44 42 L44 50 L35 50 L35 62 Z" fill="#fde047" stroke="#ffffff" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M52 38 A18 18 0 0 1 52 64" fill="none" stroke="#f472b6" stroke-width="4" stroke-linecap="round"/>
        <polygon points="56,64 46,66 52,57" fill="#f472b6"/>
      </svg>
    `
  },
  {
    id: "orbitCatch",
    name: "わーぷ キャッチ",
    cardClass: "card-orbit",
    tagIcons: "☄️ ➔ 🛸",
    ariaLabel: "わーぷキャッチ（軌道予測キャッチ）",
    svg: `
      <svg viewBox="0 0 80 80" class="card-visual-svg" aria-hidden="true">
        <rect x="6" y="12" width="4" height="54" rx="2" fill="#38bdf8" opacity="0.6"/>
        <rect x="70" y="12" width="4" height="54" rx="2" fill="#38bdf8" opacity="0.6"/>
        <polyline points="24,14 68,38 38,58" fill="none" stroke="#7dd3fc" stroke-width="3" stroke-dasharray="5 5"/>
        <circle cx="24" cy="14" r="9" fill="#fde047"/>
        <rect x="20" y="58" width="38" height="12" rx="6" fill="#34d399" stroke="#ffffff" stroke-width="2"/>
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

    this.mascotBtn = document.getElementById("btn-hero-mascot");
    this.profileBar = document.getElementById("profile-bar");
    this.eggDots = document.getElementById("home-egg-dots");
    this.totalStarsEl = document.getElementById("home-total-stars");
    this.creatureCountEl = document.getElementById("home-creature-count");
    this.gameCardsEl = document.getElementById("game-cards");

    this.mascotBtn.addEventListener("click", () => {
      this.synth.unlock();
      this.synth.playCreatureVoice(Math.floor(Math.random() * 5));
      this.mascotBtn.classList.remove("hop");
      void this.mascotBtn.offsetWidth;
      this.mascotBtn.classList.add("hop");
    });

    document.getElementById("btn-open-collection").addEventListener("click", () => {
      this.synth.playTap();
      this.onOpenCollection();
    });
  }

  render() {
    const activeId = this.storage.state.activeProfileId;
    const profile = this.storage.getActiveProfile();

    // ヒーローマスコット（獲得済みルミがいれば最新の仲間、なければプロファイル相棒）
    const mascotId = profile.creatures.length > 0
      ? profile.creatures[profile.creatures.length - 1]
      : (PROFILE_MASCOTS[activeId] || "lumi_bunny");
    this.mascotBtn.innerHTML = renderCreatureSVG(getCreatureById(mascotId), true);

    // プロファイル切替チップ（アイコン＋短いひらがな）
    this.profileBar.innerHTML = "";
    for (const meta of PROFILES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `profile-chip ${meta.id === activeId ? "active" : ""}`;
      btn.innerHTML = `<span class="p-emoji" aria-hidden="true">${meta.emoji}</span><span>${meta.ageHint}</span>`;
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

    // 3つの立体ゲームカード描画
    this.gameCardsEl.innerHTML = "";
    for (const card of GAME_CARDS_META) {
      const skill = profile.games[card.id]?.skill ?? 1.5;
      const litBars = Math.max(1, Math.min(5, Math.ceil((skill / 10) * 5)));

      let barsHtml = "";
      for (let i = 0; i < 5; i++) {
        const h = 6 + i * 2.5;
        barsHtml += `<span class="lvl-bar ${i < litBars ? "lit" : ""}" style="height:${h}px"></span>`;
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `game-card ${card.cardClass}`;
      btn.setAttribute("aria-label", card.ariaLabel);
      btn.innerHTML = `
        <div class="card-visual-box">${card.svg}</div>
        <div class="card-info">
          <div class="card-title-row">
            <span class="card-name">${card.name}</span>
          </div>
          <div class="card-title-row">
            <span class="card-tag-icons" aria-hidden="true">${card.tagIcons}</span>
          </div>
          <div class="card-level-row">
            <div class="card-level-bars" aria-hidden="true">${barsHtml}</div>
            <span class="card-lvl-num">Lv.${skill.toFixed(1)}</span>
          </div>
        </div>
        <div class="card-play-btn" aria-hidden="true">
          <span>▶</span>
          <span class="card-play-sub">あそぶ</span>
        </div>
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
