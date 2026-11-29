/**
 * ホーム画面ビュー（明るくリッチなモバイルファーストUI）
 * 動くSVGマスコット・プロファイル切替・たまご進捗・年齢適応ゲームカードを描画。
 */
import { PROFILES, EGG_GOAL } from "../core/storage.js";
import { CREATURES, getCreatureById, renderCreatureSVG } from "../core/creatures.js";
import { spawnTapReaction } from "./visualFeedback.js";

const PROFILE_MASCOTS = {
  chick: "lumi_comet",
  fox: "lumi_fox",
  cat: "lumi_cat"
};

const PROFILE_GAME_PLAN = {
  chick: {
    order: ["hiraganaBeat", "numBeam", "starStep", "spinGate", "orbitCatch", "readHop", "kanjiSlash"],
    badge: "🐣 5さいにおすすめ"
  },
  fox: {
    order: ["readHop", "numBeam", "kanjiSlash", "orbitCatch", "spinGate", "hiraganaBeat", "starStep"],
    badge: "🦊 7さいにおすすめ"
  },
  cat: {
    order: ["numBeam", "starStep", "readHop", "spinGate", "hiraganaBeat", "orbitCatch", "kanjiSlash"],
    badge: "🐱 にんき No.1"
  }
};

const GAME_CARDS_META = [
  {
    id: "numBeam",
    name: "かずの びーむ！",
    cardClass: "card-numbeam",
    tagIcons: "🔢 ➔ ⚡",
    ariaLabel: "かずのびーむ（数量・10の補数・ビームアクション）",
    svg: `
      <svg viewBox="0 0 80 80" class="card-visual-svg" aria-hidden="true">
        <rect x="10" y="10" width="60" height="26" rx="7" fill="#1e295a" stroke="#fde047" stroke-width="2.5"/>
        <circle cx="19" cy="18" r="3.4" fill="#38bdf8"/>
        <circle cx="29.5" cy="18" r="3.4" fill="#38bdf8"/>
        <circle cx="40" cy="18" r="3.4" fill="#38bdf8"/>
        <circle cx="50.5" cy="18" r="3.4" fill="#38bdf8"/>
        <circle cx="61" cy="18" r="3.4" fill="#38bdf8"/>
        <circle cx="19" cy="28" r="3.4" fill="#38bdf8"/>
        <circle cx="29.5" cy="28" r="3.4" fill="#38bdf8"/>
        <circle cx="40" cy="28" r="3.4" fill="none" stroke="#fde047" stroke-width="1.8" stroke-dasharray="2 2"/>
        <circle cx="50.5" cy="28" r="3.4" fill="none" stroke="#fde047" stroke-width="1.8" stroke-dasharray="2 2"/>
        <circle cx="61" cy="28" r="3.4" fill="none" stroke="#fde047" stroke-width="1.8" stroke-dasharray="2 2"/>
        <line x1="40" y1="54" x2="40" y2="36" stroke="#fde047" stroke-width="6" stroke-linecap="round" opacity="0.45"/>
        <line x1="40" y1="54" x2="40" y2="36" stroke="#ffffff" stroke-width="2.8" stroke-linecap="round"/>
        <circle cx="40" cy="60" r="12" fill="#fde047" stroke="#ffffff" stroke-width="2.2"/>
        <text x="40" y="64.5" text-anchor="middle" fill="#0f172a" font-size="13" font-weight="900">3</text>
      </svg>
    `
  },
  {
    id: "readHop",
    name: "よんで ぴょん！",
    cardClass: "card-read",
    tagIcons: "📖 ➔ 🐾",
    ariaLabel: "よんでぴょん（音読と読解アクション）",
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

export function renderEggSVG(progress, goal = EGG_GOAL) {
  const step = Math.max(0, Math.min(goal, progress));
  const crack1 = step >= 2
    ? `<path d="M23 16 L20 22 L25 26" fill="none" stroke="#92400e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
    : "";
  const crack2 = step >= 3
    ? `<path d="M25 26 L22 31 L27 34 M20 22 L15 24" fill="none" stroke="#92400e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
    : "";
  const glow = step >= goal - 1
    ? `<circle cx="10" cy="12" r="2.2" fill="#f59e0b"/><circle cx="38" cy="14" r="2" fill="#ec4899"/><path d="M35 28 L37 32 L41 33 L37 34 L35 38 L33 34 L29 33 L33 32 Z" fill="#facc15"/>`
    : "";

  return `
    <svg viewBox="0 0 48 48" class="egg-svg" aria-hidden="true">
      <ellipse cx="24" cy="26" rx="14" ry="17" fill="#fffbeb" stroke="#f59e0b" stroke-width="2.5"/>
      <ellipse cx="19" cy="20" rx="3.5" ry="6" transform="rotate(-18 19 20)" fill="#ffffff" opacity="0.9"/>
      <circle cx="30" cy="31" r="2.8" fill="#fde047" opacity="0.85"/>
      <circle cx="17" cy="33" r="2" fill="#fbcfe8" opacity="0.9"/>
      ${crack1}
      ${crack2}
      ${glow}
    </svg>
  `;
}

export function renderEggDots(container, progress) {
  container.innerHTML = "";
  for (let i = 0; i < EGG_GOAL; i++) {
    const dot = document.createElement("span");
    dot.className = `egg-dot ${i < progress ? "filled" : ""}`;
    dot.textContent = i < progress ? "★" : "";
    container.appendChild(dot);
  }
}

function formatGrowthRank(litBars) {
  return litBars >= 5 ? `👑 ${litBars}` : `⭐ ${litBars}`;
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
    this.eggIconEl = document.getElementById("home-egg-icon");
    this.eggRemainingEl = document.getElementById("home-egg-remaining");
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
      spawnTapReaction(this.mascotBtn, { muted: this.synth.isMuted() });
    });

    document.getElementById("btn-open-collection").addEventListener("click", () => {
      this.synth.playTap();
      this.onOpenCollection();
    });
  }

  render() {
    const activeId = this.storage.state.activeProfileId;
    const profile = this.storage.getActiveProfile();

    // ヒーローマスコット（お気に入り → 最新獲得ルミ → プロファイル既定）
    const mascotId = (profile.favoriteCreatureId && profile.creatures.includes(profile.favoriteCreatureId))
      ? profile.favoriteCreatureId
      : profile.creatures.length > 0
        ? profile.creatures[profile.creatures.length - 1]
        : (PROFILE_MASCOTS[activeId] || "lumi_bunny");
    const mascotCreature = getCreatureById(mascotId);
    this.mascotBtn.innerHTML = renderCreatureSVG(mascotCreature, true);
    this.mascotBtn.setAttribute("aria-label", `${mascotCreature.name}にタッチ`);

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

    // たまごゲージ＆ひび割れ＆残りスター強調
    const remaining = Math.max(1, EGG_GOAL - (profile.eggProgress % EGG_GOAL));
    this.eggIconEl.innerHTML = renderEggSVG(profile.eggProgress, EGG_GOAL);
    this.eggIconEl.classList.toggle("is-almost", remaining === 1);
    this.eggRemainingEl.textContent = remaining === 1
      ? "あと ★1こで うまれる！"
      : `あと ★${remaining}こ！`;
    this.eggRemainingEl.classList.toggle("is-almost", remaining === 1);
    renderEggDots(this.eggDots, profile.eggProgress);

    this.totalStarsEl.textContent = String(profile.stars);
    this.creatureCountEl.textContent = `${profile.creatures.length}/${CREATURES.length}`;

    // 年齢プロファイル別の並び順＆おすすめカード（1枚ワイド＋2列コンパクト）
    const plan = PROFILE_GAME_PLAN[activeId] || PROFILE_GAME_PLAN.chick;
    const cardById = new Map(GAME_CARDS_META.map((c) => [c.id, c]));
    const orderedCards = plan.order.map((id) => cardById.get(id)).filter(Boolean);

    this.gameCardsEl.innerHTML = "";
    orderedCards.forEach((card, index) => {
      const skill = profile.games[card.id]?.skill ?? 1.5;
      const litBars = Math.max(1, Math.min(5, Math.ceil((skill / 10) * 5)));
      const rankText = formatGrowthRank(litBars);

      let barsHtml = "";
      for (let i = 0; i < 5; i++) {
        const h = 5 + i * 2.2;
        barsHtml += `<span class="lvl-bar ${i < litBars ? "lit" : ""}" style="height:${h}px"></span>`;
      }

      const isFeatured = index === 0;
      const isWideTail = index === orderedCards.length - 1 && (orderedCards.length - 1) % 2 === 1;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `game-card ${card.cardClass} ${
        isFeatured ? "is-featured" : isWideTail ? "is-wide-tail" : "is-compact"
      }`;
      btn.setAttribute(
        "aria-label",
        isFeatured ? `${plan.badge} ${card.ariaLabel}` : card.ariaLabel
      );

      if (isFeatured || isWideTail) {
        const badgeHtml = isFeatured
          ? `<span class="card-recommend-badge">${plan.badge}</span>`
          : "";
        btn.innerHTML = `
          <div class="card-visual-box">${card.svg}</div>
          <div class="card-info">
            ${badgeHtml}
            <div class="card-title-row">
              <span class="card-name">${card.name}</span>
            </div>
            <div class="card-level-row">
              <span class="card-tag-icons" aria-hidden="true">${card.tagIcons}</span>
              <div class="card-level-bars" aria-hidden="true">${barsHtml}</div>
              <span class="card-rank-pill" aria-hidden="true">${rankText}</span>
            </div>
          </div>
          <div class="card-play-btn" aria-hidden="true">
            <span>▶</span>
            <span class="card-play-sub">あそぶ</span>
          </div>
        `;
      } else {
        btn.innerHTML = `
          <div class="card-compact-top">
            <div class="card-visual-box">${card.svg}</div>
            <div class="card-level-row">
              <div class="card-level-bars" aria-hidden="true">${barsHtml}</div>
              <span class="card-rank-pill" aria-hidden="true">${rankText}</span>
            </div>
          </div>
          <span class="card-name">${card.name}</span>
          <div class="card-compact-bottom" aria-hidden="true">
            <span class="card-tag-icons">${card.tagIcons}</span>
            <span class="card-play-pill">▶ あそぶ</span>
          </div>
        `;
      }

      btn.addEventListener("click", () => {
        this.synth.unlock();
        this.synth.playTap();
        this.onSelectGame(card.id);
      });

      this.gameCardsEl.appendChild(btn);
    });
  }
}
