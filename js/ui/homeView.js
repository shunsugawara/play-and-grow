/**
 * ホーム画面ビュー（明るくリッチなモバイルファーストUI）
 * 動くSVGマスコット・プロファイル切替・たまご進捗・年齢適応ゲームカードを描画。
 */
import { PROFILES, EGG_GOAL, getBondSummary } from "../core/storage.js";
import { CREATURES, getCreatureById, renderCreatureSVG } from "../core/creatures.js";
import { spawnTapReaction, spawnCreatureJoyBurst, spawnPetHeartBurst } from "./visualFeedback.js";

const PROFILE_MASCOTS = {
  chick: "lumi_comet",
  fox: "lumi_fox",
  cat: "lumi_cat"
};

const TIME_OF_DAY_THEMES = {
  morning: {
    id: "morning",
    themeColor: "#d8f3ff",
    greeting: "おはよう！ きょうも あそぼう"
  },
  day: {
    id: "day",
    themeColor: "#dff2ff",
    greeting: "きょうは なにで あそぶ？"
  },
  evening: {
    id: "evening",
    themeColor: "#a5b4fc",
    greeting: "ゆうやけ タイム！ なにで あそぶ？"
  },
  night: {
    id: "night",
    themeColor: "#1e2a5e",
    greeting: "よぞら タイム✨ ひとあそび しよう"
  }
};

const SKY_CLOUD_SPECS = [
  { cls: "cloud-1", width: 156 },
  { cls: "cloud-2", width: 118 },
  { cls: "cloud-3", width: 94 },
  { cls: "cloud-4", width: 136 }
];

const SKY_STAR_SPECS = [
  { left: 10, top: 8, size: 16, kind: "spark", firstStar: true, delay: -0.4, duration: 3.1 },
  { left: 82, top: 9, size: 18, kind: "spark", firstStar: true, delay: -1.7, duration: 2.8 },
  { left: 26, top: 14, size: 12, kind: "spark", firstStar: false, delay: -2.2, duration: 3.6 },
  { left: 54, top: 6, size: 13, kind: "spark", firstStar: false, delay: -0.9, duration: 3.3 },
  { left: 68, top: 20, size: 11, kind: "spark", firstStar: false, delay: -2.9, duration: 3.9 },
  { left: 16, top: 29, size: 12, kind: "spark", firstStar: false, delay: -1.3, duration: 3.4 },
  { left: 40, top: 11, size: 5, kind: "dot", firstStar: false, delay: -0.5, duration: 2.7 },
  { left: 63, top: 13, size: 4, kind: "dot", firstStar: false, delay: -1.9, duration: 3.2 },
  { left: 91, top: 22, size: 5, kind: "dot", firstStar: false, delay: -2.4, duration: 2.9 },
  { left: 7, top: 21, size: 4, kind: "dot", firstStar: false, delay: -1.1, duration: 3.5 },
  { left: 48, top: 25, size: 5, kind: "dot", firstStar: false, delay: -2.8, duration: 3.1 },
  { left: 76, top: 34, size: 4, kind: "dot", firstStar: false, delay: -0.7, duration: 3.8 },
  { left: 32, top: 38, size: 5, kind: "dot", firstStar: false, delay: -1.6, duration: 3.0 },
  { left: 88, top: 43, size: 4, kind: "dot", firstStar: false, delay: -2.1, duration: 3.7 }
];

const SKY_CLOUD_SVG = `
  <svg viewBox="0 0 180 76" class="sky-cloud-svg" aria-hidden="true">
    <path d="M36 62 H144 C158 62 168 52 168 40 C168 29 159 20 147 20 C144 9 133 2 120 2 C108 2 98 9 94 19 C89 14 81 11 72 11 C57 11 45 21 43 35 C30 35 20 42 20 49 C20 57 27 62 36 62 Z" fill="currentColor"/>
  </svg>
`;

const SKY_STAR_SVG = `
  <svg viewBox="0 0 24 24" class="sky-star-svg" aria-hidden="true">
    <path d="M12 1 L14.8 9.2 L23 12 L14.8 14.8 L12 23 L9.2 14.8 L1 12 L9.2 9.2 Z" fill="currentColor"/>
  </svg>
`;

const SKY_MOON_SVG = `
  <svg viewBox="0 0 64 64" class="sky-moon-svg" aria-hidden="true">
    <path d="M41 10 C25 12 16 26 19 41 C22 52 33 58 45 55 C34 52 28 42 29 31 C30 21 35 14 41 10 Z" fill="#fef08a"/>
    <circle cx="46" cy="21" r="2.2" fill="#fffbeb" opacity="0.9"/>
    <circle cx="51" cy="31" r="1.5" fill="#fffbeb" opacity="0.75"/>
  </svg>
`;

/**
 * 現在時刻からホーム画面の4時間帯テーマ（morning/day/evening/night）を返す純粋関数。
 * @param {Date} [date]
 * @returns {{ id: string, themeColor: string, greeting: string }}
 */
export function getTimeOfDayTheme(date = new Date()) {
  const validDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const hour = validDate.getHours();
  if (hour >= 5 && hour <= 10) return { ...TIME_OF_DAY_THEMES.morning };
  if (hour >= 11 && hour <= 15) return { ...TIME_OF_DAY_THEMES.day };
  if (hour >= 16 && hour <= 18) return { ...TIME_OF_DAY_THEMES.evening };
  return { ...TIME_OF_DAY_THEMES.night };
}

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

const GAME_CARD_BY_ID = new Map(GAME_CARDS_META.map((c) => [c.id, c]));

export function getGameCardMeta(gameId) {
  return GAME_CARD_BY_ID.get(gameId) || null;
}

export function getGameCardIconSVG(gameId) {
  return GAME_CARD_BY_ID.get(gameId)?.svg || "";
}

function removeElementSafe(el) {
  if (!el) return;
  if (typeof el.remove === "function") {
    el.remove();
    return;
  }
  const parent = el.parentNode;
  if (parent && Array.isArray(parent.children)) {
    const idx = parent.children.indexOf(el);
    if (idx >= 0) parent.children.splice(idx, 1);
    el.parentNode = null;
  }
}

const DAILY_SPARKLE_COLORS = ["#facc15", "#f472b6", "#38bdf8", "#34d399", "#fb923c", "#a78bfa"];
const DAILY_SPARKLE_GLYPHS = ["★", "✦", "✨"];
const MAX_DAILY_SPARKLE_BURSTS = 2;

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
  constructor({ storage, synth, onSelectGame, onOpenCollection, onProfileChanged, onOpenRest }) {
    this.storage = storage;
    this.synth = synth;
    this.onSelectGame = onSelectGame;
    this.onOpenCollection = onOpenCollection;
    this.onProfileChanged = onProfileChanged;
    this.onOpenRest = onOpenRest;

    this.mascotBtn = document.getElementById("btn-hero-mascot");
    this.mascotBondPillEl = document.getElementById("home-mascot-bond-pill");
    this.badgePillEl = document.getElementById("home-badge-pill");
    this.collectionNewDotEl = document.getElementById("home-collection-new-dot");
    this.profileBar = document.getElementById("profile-bar");
    this.eggIconEl = document.getElementById("home-egg-icon");
    this.eggRemainingEl = document.getElementById("home-egg-remaining");
    this.eggDots = document.getElementById("home-egg-dots");
    this.totalStarsEl = document.getElementById("home-total-stars");
    this.creatureCountEl = document.getElementById("home-creature-count");
    this.gameCardsEl = document.getElementById("game-cards");
    this.restBannerEl = document.getElementById("home-rest-banner");
    this.restOpenBtn = document.getElementById("btn-home-rest-open");
    this.dailyMissionBarEl = document.getElementById("daily-mission-bar");
    this.dailyMissionProgressEl = document.getElementById("daily-mission-progress");
    this.dailyMissionSlotsEl = document.getElementById("daily-mission-slots");
    this.dailyStreakPillEl = document.getElementById("daily-streak-pill");
    this.dailyStreakCountEl = document.getElementById("daily-streak-count");
    this.dailyStreakCrownEl = document.getElementById("daily-streak-crown");

    this._timeSyncTimer = null;
    this._onVisibilityChange = null;
    this._dailyCelebrationTimers = [];
    this._currentMascotId = null;
    this._currentMascotIndex = 0;
    this._initSkyDecor();
    this.syncTimeOfDayTheme();
    this._bindTimeSyncEvents();

    this.mascotBtn?.addEventListener("click", () => {
      const profile = this.storage.getActiveProfile();
      const mascotId = this._currentMascotId || this._resolveMascotId(profile, this.storage.state.activeProfileId);
      const mascotCreature = getCreatureById(mascotId);
      const mascotIndex = Math.max(0, CREATURES.findIndex((c) => c.id === mascotCreature.id));
      const isUnlocked = Array.isArray(profile.creatures) && profile.creatures.includes(mascotCreature.id);

      this.synth.unlock();

      let bond = typeof this.storage.getCreatureBond === "function"
        ? this.storage.getCreatureBond(mascotCreature.id)
        : { ...getBondSummary(0), unlocked: isUnlocked, leveledUp: false };

      if (isUnlocked && typeof this.storage.petCreature === "function") {
        bond = this.storage.petCreature(mascotCreature.id, 1);
      }

      this._syncMascotBondVisuals(mascotCreature, bond, isUnlocked);

      if (bond.leveledUp && typeof this.synth.playBondLevelUp === "function") {
        this.synth.playBondLevelUp(bond.level);
      } else {
        this.synth.playCreatureVoice(mascotIndex);
      }

      this.mascotBtn.classList.remove("hop");
      void this.mascotBtn.offsetWidth;
      this.mascotBtn.classList.add("hop");

      spawnCreatureJoyBurst(this.mascotBtn, mascotCreature, {
        muted: this.synth.isMuted(),
        variant: "home"
      });
      if (isUnlocked) {
        spawnPetHeartBurst(this.mascotBtn, {
          level: bond.level,
          muted: this.synth.isMuted(),
          leveledUp: bond.leveledUp
        });
      }
    });

    this.eggIconEl?.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      const profile = this.storage.getActiveProfile();
      this.synth.unlock();
      this.synth.playEggTap(profile.eggProgress, EGG_GOAL);
      this.eggIconEl.classList.remove("is-knocked");
      void this.eggIconEl.offsetWidth;
      this.eggIconEl.classList.add("is-knocked");
      this._pulseEggDotsWave();
      spawnTapReaction(this.eggIconEl, { muted: this.synth.isMuted() });
    });

    this.badgePillEl?.addEventListener("click", () => {
      this.synth?.unlock?.();
      const summary = typeof this.storage.getBadgesSummary === "function"
        ? this.storage.getBadgesSummary()
        : null;
      if (summary?.featuredBadge) {
        if (typeof this.synth?.playBondLevelUp === "function") {
          this.synth.playBondLevelUp(Math.min(3, summary.featuredBadge.tier || 1));
        } else {
          this.synth?.playTap?.();
        }
        spawnTapReaction(this.badgePillEl, { muted: Boolean(this.synth?.isMuted?.()) });
      } else {
        this.synth?.playTap?.();
      }
      this.onOpenCollection?.();
    });

    document.getElementById("btn-open-collection")?.addEventListener("click", () => {
      this.synth.playTap();
      this.onOpenCollection();
    });

    this.restOpenBtn?.addEventListener("click", () => {
      this.synth?.unlock?.();
      this.synth?.playTap?.();
      this.onOpenRest?.();
    });
  }

  _initSkyDecor() {
    if (typeof document === "undefined") return;
    const decor = document.querySelector?.(".home-bg-decor");
    if (!decor || decor.dataset?.skyInit === "1") return;
    if (decor.dataset) {
      decor.dataset.skyInit = "1";
    }

    const starsWrap = document.createElement("div");
    starsWrap.className = "sky-stars";
    for (const spec of SKY_STAR_SPECS) {
      const star = document.createElement("span");
      star.className = `sky-star ${spec.kind === "spark" ? "is-spark" : "is-dot"}${spec.firstStar ? " is-first-star" : ""}`;
      if (star.style) {
        star.style.left = `${spec.left}%`;
        star.style.top = `${spec.top}%`;
        star.style.width = `${spec.size}px`;
        star.style.height = `${spec.size}px`;
        star.style.animationDelay = `${spec.delay}s`;
        star.style.animationDuration = `${spec.duration}s`;
      }
      if (spec.kind === "spark") {
        star.innerHTML = SKY_STAR_SVG;
      }
      starsWrap.appendChild(star);
    }

    const celestial = document.createElement("div");
    celestial.className = "sky-celestial";
    celestial.innerHTML = `<div class="sky-sun-orb"></div><div class="sky-moon-orb">${SKY_MOON_SVG}</div>`;

    const cloudsWrap = document.createElement("div");
    cloudsWrap.className = "sky-clouds";
    for (const spec of SKY_CLOUD_SPECS) {
      const cloud = document.createElement("div");
      cloud.className = `sky-cloud ${spec.cls}`;
      if (cloud.style) {
        cloud.style.width = `${spec.width}px`;
      }
      cloud.innerHTML = SKY_CLOUD_SVG;
      cloudsWrap.appendChild(cloud);
    }

    decor.appendChild(starsWrap);
    decor.appendChild(celestial);
    decor.appendChild(cloudsWrap);
  }

  _bindTimeSyncEvents() {
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      this._onVisibilityChange = () => {
        if (document.visibilityState === "visible") {
          this.syncTimeOfDayTheme();
        }
      };
      document.addEventListener("visibilitychange", this._onVisibilityChange);
    }
    if (typeof setInterval === "function") {
      this._timeSyncTimer = setInterval(() => {
        this.syncTimeOfDayTheme();
      }, 60000);
      if (typeof this._timeSyncTimer?.unref === "function") {
        this._timeSyncTimer.unref();
      }
    }
  }

  /**
   * 時間帯テーマを DOM (data-time-of-day, meta theme-color, .hero-heading) へ同期する。
   * @param {Date} [date]
   * @returns {{ id: string, themeColor: string, greeting: string }}
   */
  syncTimeOfDayTheme(date = new Date()) {
    const theme = getTimeOfDayTheme(date);
    if (typeof document !== "undefined") {
      if (document.documentElement?.dataset) {
        document.documentElement.dataset.timeOfDay = theme.id;
      }
      const inGameScreen = document.documentElement?.dataset?.screen === "game";
      const themeMeta = document.querySelector?.('meta[name="theme-color"]');
      if (!inGameScreen && themeMeta && typeof themeMeta.setAttribute === "function") {
        themeMeta.setAttribute("content", theme.themeColor);
      }
      const heroHeading = document.querySelector?.(".hero-heading");
      if (heroHeading) {
        heroHeading.textContent = theme.greeting;
      }
    }
    return theme;
  }

  _clearDailyCelebrationTimers() {
    for (const id of this._dailyCelebrationTimers) {
      clearTimeout(id);
    }
    this._dailyCelebrationTimers = [];
  }

  _pulseEggDotsWave() {
    if (!this.eggDots) return;
    const filledDots = typeof this.eggDots.querySelectorAll === "function"
      ? [...this.eggDots.querySelectorAll(".egg-dot.filled")]
      : (this.eggDots.children || []).filter(
          (dot) => typeof dot.className === "string" && dot.className.includes("filled")
        );
    filledDots.forEach((dot, idx) => {
      dot.classList?.remove("is-wave-pop");
      if (dot.style?.setProperty) {
        dot.style.setProperty("--dot-wave-delay", `${idx * 30}ms`);
      }
      void dot.offsetWidth;
      dot.classList?.add("is-wave-pop");
    });
  }

  _spawnDailySparkleBurst(slotEl) {
    if (!slotEl || typeof document === "undefined" || typeof slotEl.appendChild !== "function") {
      return;
    }

    const existing = typeof slotEl.querySelectorAll === "function"
      ? [...slotEl.querySelectorAll(".daily-sparkle-burst")]
      : (slotEl.children || []).filter((c) => typeof c.className === "string" && c.className.includes("daily-sparkle-burst"));
    while (existing.length >= MAX_DAILY_SPARKLE_BURSTS) {
      removeElementSafe(existing.shift());
    }

    const burst = document.createElement("span");
    burst.className = "daily-sparkle-burst";
    burst.setAttribute("aria-hidden", "true");

    const count = 6;
    for (let i = 0; i < count; i++) {
      const p = document.createElement("span");
      p.className = "daily-sparkle-particle";
      p.textContent = DAILY_SPARKLE_GLYPHS[i % DAILY_SPARKLE_GLYPHS.length];
      const angle = (Math.PI * 2 * i) / count - Math.PI / 6;
      const dist = 24 + (i % 2) * 10;
      const dx = Math.round(Math.cos(angle) * dist);
      const dy = Math.round(Math.sin(angle) * dist - 4);
      const drot = `${(i % 2 === 0 ? 1 : -1) * (90 + i * 28)}deg`;
      const dcolor = DAILY_SPARKLE_COLORS[i % DAILY_SPARKLE_COLORS.length];
      const ddelay = `${(i % 3) * 35}ms`;
      if (p.style?.setProperty) {
        p.style.setProperty("--dx", `${dx}px`);
        p.style.setProperty("--dy", `${dy}px`);
        p.style.setProperty("--drot", drot);
        p.style.setProperty("--dcolor", dcolor);
        p.style.setProperty("--ddelay", ddelay);
      }
      burst.appendChild(p);
    }

    slotEl.appendChild(burst);

    const cleanup = () => removeElementSafe(burst);
    burst.addEventListener?.("animationend", cleanup, { once: true });
    const tid = setTimeout(cleanup, 900);
    if (typeof tid?.unref === "function") tid.unref();
    this._dailyCelebrationTimers.push(tid);
  }

  _formatDailyGoalBadge(mission) {
    if (!mission) return "▶";
    if (mission.type === "stars") return `★${mission.progress}/${mission.target}`;
    if (mission.type === "combo") return `🔥${mission.target}`;
    return mission.target > 1 ? `▶${mission.progress}/${mission.target}` : "▶";
  }

  _renderDailyMissionBar(dailyAdventure, streakSummary, dailyCelebration = null, isResting = false) {
    this._clearDailyCelebrationTimers();

    if (!dailyAdventure || !Array.isArray(dailyAdventure.missions)) {
      if (this.dailyMissionBarEl) {
        this.dailyMissionBarEl.hidden = true;
      }
      return;
    }

    if (this.dailyMissionBarEl) {
      this.dailyMissionBarEl.hidden = false;
    }

    const missions = dailyAdventure.missions;
    const completedCount = dailyAdventure.completedCount ?? missions.filter((m) => m.completed).length;
    const totalCount = dailyAdventure.totalCount ?? missions.length;
    const allCompleted = Boolean(dailyAdventure.allCompleted || (totalCount > 0 && completedCount === totalCount));

    if (this.dailyMissionProgressEl) {
      if (allCompleted) {
        this.dailyMissionProgressEl.textContent = "🎁+★3";
        this.dailyMissionProgressEl.classList.add("is-bonus");
      } else {
        this.dailyMissionProgressEl.textContent = `${completedCount}/${totalCount}`;
        this.dailyMissionProgressEl.classList.remove("is-bonus");
      }
    }

    this.dailyMissionBarEl?.classList?.toggle("is-all-clear", allCompleted);

    const justCompletedIds = new Set(dailyCelebration?.completedMissionIds || []);
    const justCompletedGames = new Set(dailyCelebration?.completedGameIds || []);

    if (this.dailyMissionSlotsEl) {
      this.dailyMissionSlotsEl.innerHTML = "";
      for (const mission of missions) {
        const cardMeta = getGameCardMeta(mission.gameId);
        const slotBtn = document.createElement("button");
        slotBtn.type = "button";
        slotBtn.className = `daily-slot ${mission.completed ? "is-done" : ""}${isResting && !mission.completed ? " is-resting" : ""}`.trim();
        if (slotBtn.dataset) {
          slotBtn.dataset.gameId = mission.gameId;
          slotBtn.dataset.missionId = mission.id;
          slotBtn.dataset.missionType = mission.type;
        }
        slotBtn.setAttribute(
          "aria-label",
          `${cardMeta?.name || mission.gameId} ${mission.completed ? "クリア" : (isResting ? "またあした" : "ぼうけん")}`
        );
        slotBtn.setAttribute("aria-pressed", String(Boolean(mission.completed)));

        const goalBadge = this._formatDailyGoalBadge(mission);
        const starMark = mission.completed ? "★" : "☆";
        slotBtn.innerHTML = `
          <span class="daily-slot-icon" aria-hidden="true">${cardMeta?.svg || ""}</span>
          <span class="daily-slot-goal" aria-hidden="true">${goalBadge}</span>
          <span class="daily-slot-star" aria-hidden="true">${starMark}</span>
        `;

        slotBtn.addEventListener("click", () => {
          this.synth?.unlock?.();
          if (mission.completed) {
            this.synth?.playStepCue?.(2);
            slotBtn.classList.remove("is-tap-pop");
            void slotBtn.offsetWidth;
            slotBtn.classList.add("is-tap-pop");
            spawnTapReaction(slotBtn, { muted: Boolean(this.synth?.isMuted?.()) });
          } else if (isResting) {
            this.synth?.playTap?.();
            if (this.onOpenRest) {
              this.onOpenRest();
            } else {
              this.onSelectGame?.(mission.gameId);
            }
          } else {
            this.synth?.playTap?.();
            this.onSelectGame?.(mission.gameId);
          }
        });

        const isJustCompleted = justCompletedIds.has(mission.id) || justCompletedGames.has(mission.gameId);
        if (isJustCompleted) {
          slotBtn.classList.add("is-just-completed");
          this._spawnDailySparkleBurst(slotBtn);
        }

        this.dailyMissionSlotsEl.appendChild(slotBtn);
      }
    }

    if (dailyCelebration?.bonusAwarded && !dailyCelebration?.isHatchPending) {
      this.synth?.playRoundClear?.();
    }

    const streakCurrent = streakSummary?.current ?? 0;
    const playedToday = Boolean(streakSummary?.playedToday);
    const crowns = streakSummary?.crowns ?? 0;

    if (this.dailyStreakCountEl) {
      this.dailyStreakCountEl.textContent = String(streakCurrent);
    }
    if (this.dailyStreakCrownEl) {
      if (crowns > 0) {
        this.dailyStreakCrownEl.hidden = false;
        this.dailyStreakCrownEl.textContent = crowns > 1 ? `👑${crowns}` : "👑";
      } else {
        this.dailyStreakCrownEl.hidden = true;
        this.dailyStreakCrownEl.textContent = "";
      }
    }
    if (this.dailyStreakPillEl) {
      this.dailyStreakPillEl.classList.toggle("is-active", playedToday && streakCurrent > 0);
      this.dailyStreakPillEl.classList.toggle("is-has-crown", crowns > 0);
      this.dailyStreakPillEl.setAttribute(
        "aria-label",
        `れんぞく ${streakCurrent}にち${crowns > 0 ? ` おうかん ${crowns}` : ""}`
      );
      this.dailyStreakPillEl.classList.remove("is-streak-pop");
      if (dailyCelebration?.streakUpdated) {
        void this.dailyStreakPillEl.offsetWidth;
        this.dailyStreakPillEl.classList.add("is-streak-pop");
      }
    }
  }

  destroy() {
    this._clearDailyCelebrationTimers();
    if (this._timeSyncTimer !== null) {
      clearInterval(this._timeSyncTimer);
      this._timeSyncTimer = null;
    }
    if (this._onVisibilityChange && typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", this._onVisibilityChange);
      this._onVisibilityChange = null;
    }
  }

  _resolveMascotId(profile, activeId) {
    if (profile.favoriteCreatureId && profile.creatures.includes(profile.favoriteCreatureId)) {
      return profile.favoriteCreatureId;
    }
    if (profile.creatures.length > 0) {
      return profile.creatures[profile.creatures.length - 1];
    }
    return PROFILE_MASCOTS[activeId] || "lumi_bunny";
  }

  _formatHomeBondPillText(creature, bond, isUnlocked) {
    const name = creature.hiraganaName || creature.name;
    const level = bond?.level ?? 0;
    if (level >= 3) return `👑 ${name} 💖💖💖`;
    if (level === 2) return `🌟 ${name} 💖💖`;
    if (level === 1) return `🌟 ${name} 💗`;
    return isUnlocked ? `🌟 ${name}` : `✨ ${name}`;
  }

  _syncMascotBondVisuals(mascotCreature, bond, isUnlocked) {
    const level = isUnlocked ? (bond?.level ?? 0) : 0;
    const isRainbow = Boolean(mascotCreature.isRainbow);

    if (this.mascotBtn) {
      this.mascotBtn.classList?.toggle("is-bond-1", level === 1);
      this.mascotBtn.classList?.toggle("is-bond-2", level === 2);
      this.mascotBtn.classList?.toggle("is-bond-3", level >= 3);
      this.mascotBtn.classList?.toggle("is-rainbow", isRainbow);
      if (this.mascotBtn.dataset) {
        this.mascotBtn.dataset.bondLevel = String(level);
      }
      this.mascotBtn.setAttribute(
        "aria-label",
        `${mascotCreature.name}${level > 0 ? `（なかよしレベル${level}）` : ""}にタッチ`
      );

      if (level >= 1) {
        const hasAura = Boolean(
          this.mascotBtn.querySelector?.(".hero-mascot-aura")
          || (this.mascotBtn.children || []).some((c) => typeof c.className === "string" && c.className.includes("hero-mascot-aura"))
          || (typeof this.mascotBtn.innerHTML === "string" && this.mascotBtn.innerHTML.includes("hero-mascot-aura"))
        );
        if (!hasAura && typeof document !== "undefined" && typeof document.createElement === "function") {
          const aura = document.createElement("span");
          aura.className = "hero-mascot-aura";
          aura.setAttribute("aria-hidden", "true");
          this.mascotBtn.appendChild(aura);
        }
      }

      if (level >= 3) {
        const hasCrown = Boolean(
          this.mascotBtn.querySelector?.(".hero-mascot-crown")
          || (this.mascotBtn.children || []).some((c) => typeof c.className === "string" && c.className.includes("hero-mascot-crown"))
          || (typeof this.mascotBtn.innerHTML === "string" && this.mascotBtn.innerHTML.includes("hero-mascot-crown"))
        );
        if (!hasCrown && typeof document !== "undefined" && typeof document.createElement === "function") {
          const crown = document.createElement("span");
          crown.className = "hero-mascot-crown";
          crown.setAttribute("aria-hidden", "true");
          crown.textContent = "👑";
          this.mascotBtn.appendChild(crown);
        }
      }
    }

    if (this.mascotBondPillEl) {
      this.mascotBondPillEl.textContent = this._formatHomeBondPillText(mascotCreature, bond, isUnlocked);
      this.mascotBondPillEl.classList?.toggle("is-bond-1", level === 1);
      this.mascotBondPillEl.classList?.toggle("is-bond-2", level === 2);
      this.mascotBondPillEl.classList?.toggle("is-bond-3", level >= 3);
      this.mascotBondPillEl.classList?.toggle("is-rainbow", isRainbow);
      if (this.mascotBondPillEl.dataset) {
        this.mascotBondPillEl.dataset.bondLevel = String(level);
      }
    }
  }

  _syncBadgePill(badgeSummary) {
    if (!badgeSummary) return;
    const unlockedCount = badgeSummary.unlockedCount ?? 0;
    const totalCount = badgeSummary.totalCount ?? 8;
    const hasNew = (badgeSummary.newCount ?? 0) > 0;
    const featured = badgeSummary.featuredBadge || null;
    const nextGoal = badgeSummary.nextGoalBadge || null;

    if (this.badgePillEl) {
      if (featured) {
        this.badgePillEl.textContent = `🏅 ${featured.title} ${unlockedCount}/${totalCount}`;
        this.badgePillEl.classList?.add("is-unlocked");
        this.badgePillEl.classList?.toggle("is-equipped", Boolean(badgeSummary.equippedId));
        this.badgePillEl.setAttribute(
          "aria-label",
          `きらきらバッジ ${featured.title} ${unlockedCount}／${totalCount}`
        );
      } else {
        const axisIcon = nextGoal?.axis === "combo" ? "🔥" : nextGoal?.axis === "creatures" ? "✨" : "⭐";
        const axisUnit = nextGoal?.axis === "combo" ? "かい" : nextGoal?.axis === "creatures" ? "たい" : "こ";
        const goalText = nextGoal
          ? `🏅 あと${axisIcon}${nextGoal.remaining}${axisUnit}`
          : `🏅 0/${totalCount}`;
        this.badgePillEl.textContent = goalText;
        this.badgePillEl.classList?.remove("is-unlocked", "is-equipped");
        this.badgePillEl.setAttribute("aria-label", `きらきらバッジ ${goalText}`);
      }
      this.badgePillEl.classList?.toggle("is-has-new", hasNew);
    }

    if (this.collectionNewDotEl) {
      this.collectionNewDotEl.hidden = !hasNew;
      this.collectionNewDotEl.classList?.toggle("is-has-new", hasNew);
    }
  }

  render(options = {}) {
    this.syncTimeOfDayTheme();
    const activeId = this.storage.state.activeProfileId;
    const profile = this.storage.getActiveProfile();
    const dailyAdventure = typeof this.storage.getDailyAdventure === "function"
      ? this.storage.getDailyAdventure()
      : null;
    const streakSummary = typeof this.storage.getStreakSummary === "function"
      ? this.storage.getStreakSummary()
      : null;
    const badgeSummary = typeof this.storage.getBadgesSummary === "function"
      ? this.storage.getBadgesSummary()
      : null;
    const playStatus = typeof this.storage.getPlayTimeStatus === "function"
      ? this.storage.getPlayTimeStatus()
      : null;
    const isResting = Boolean(playStatus?.reached);
    if (this.restBannerEl) {
      this.restBannerEl.hidden = !isResting;
    }
    if (typeof document !== "undefined" && document.documentElement?.dataset) {
      document.documentElement.dataset.restMode = isResting ? "true" : "false";
    }
    const uncompletedMissionGameIds = new Set(
      (dailyAdventure?.missions || [])
        .filter((m) => m && !m.completed)
        .map((m) => m.gameId)
    );

    // ヒーローマスコット（お気に入り → 最新獲得ルミ → プロファイル既定）
    const mascotId = this._resolveMascotId(profile, activeId);
    const mascotCreature = getCreatureById(mascotId);
    const isUnlocked = Array.isArray(profile.creatures) && profile.creatures.includes(mascotCreature.id);
    this._currentMascotId = mascotCreature.id;
    this._currentMascotIndex = Math.max(0, CREATURES.findIndex((c) => c.id === mascotCreature.id));
    const bond = isUnlocked && typeof this.storage.getCreatureBond === "function"
      ? this.storage.getCreatureBond(mascotCreature.id)
      : { ...getBondSummary(0), unlocked: isUnlocked };
    const level = isUnlocked ? bond.level : 0;

    if (this.mascotBtn) {
      this.mascotBtn.innerHTML = `${level >= 1 ? `<span class="hero-mascot-aura" aria-hidden="true"></span>` : ""}${level >= 3 ? `<span class="hero-mascot-crown" aria-hidden="true">👑</span>` : ""}${renderCreatureSVG(mascotCreature, true)}`;
    }
    this._syncMascotBondVisuals(mascotCreature, bond, isUnlocked);
    this._syncBadgePill(badgeSummary);

    // プロファイル切替チップ（アイコン＋短いひらがな）
    if (this.profileBar) {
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
    }

    // たまごゲージ＆ひび割れ＆残りスター強調
    const remaining = Math.max(1, EGG_GOAL - (profile.eggProgress % EGG_GOAL));
    if (this.eggIconEl) {
      this.eggIconEl.innerHTML = renderEggSVG(profile.eggProgress, EGG_GOAL);
      this.eggIconEl.classList?.toggle("is-almost", remaining === 1);
    }
    if (this.eggRemainingEl) {
      this.eggRemainingEl.textContent = remaining === 1
        ? "あと ★1こで うまれる！"
        : `あと ★${remaining}こ！`;
      this.eggRemainingEl.classList?.toggle("is-almost", remaining === 1);
    }
    if (this.eggDots) {
      renderEggDots(this.eggDots, profile.eggProgress);
    }

    if (this.totalStarsEl) this.totalStarsEl.textContent = String(profile.stars);
    if (this.creatureCountEl) this.creatureCountEl.textContent = `${profile.creatures.length}/${CREATURES.length}`;

    // きょうの 3つの ぼうけんバー描画（オプションで達成祝福演出）
    this._renderDailyMissionBar(dailyAdventure, streakSummary, options?.dailyCelebration || null, isResting);

    if (!this.gameCardsEl) return;

    // 年齢プロファイル別の並び順＆おすすめカード（1枚ワイド＋2列コンパクト）
    const totalPlays = Object.values(profile.games || {}).reduce(
      (sum, g) => sum + Math.max(0, Number(g?.plays) || 0),
      0
    );
    const isFirstEverHome = totalPlays === 0 && !isResting;
    const plan = PROFILE_GAME_PLAN[activeId] || PROFILE_GAME_PLAN.chick;
    const orderedCards = plan.order.map((id) => GAME_CARD_BY_ID.get(id)).filter(Boolean);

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
      const isFirstFeaturedCta = isFeatured && isFirstEverHome;
      const isWideTail = index === orderedCards.length - 1 && (orderedCards.length - 1) % 2 === 1;
      const isDailyMission = uncompletedMissionGameIds.has(card.id);

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `game-card ${card.cardClass} ${
        isFeatured ? "is-featured" : isWideTail ? "is-wide-tail" : "is-compact"
      }${isDailyMission ? " is-daily-mission" : ""}${isResting ? " is-resting" : ""} is-entering`;
      if (btn.style?.setProperty) {
        btn.style.setProperty("--card-enter-delay", `${index * 18}ms`);
      }
      btn.addEventListener("animationend", (ev) => {
        if (!ev?.animationName || ev.animationName === "gameCardSettle") {
          btn.classList?.remove("is-entering");
        }
      }, { once: true });
      if (btn.dataset) {
        btn.dataset.gameId = card.id;
      }
      const ariaBase = isFeatured ? `${plan.badge} ${card.ariaLabel}` : card.ariaLabel;
      const ariaWithMission = isDailyMission ? `${ariaBase} きょうの ぼうけん` : ariaBase;
      btn.setAttribute(
        "aria-label",
        isResting ? `${ariaWithMission}（おやすみタイム・またあした）` : ariaWithMission
      );
      btn.setAttribute("aria-disabled", String(isResting));

      const dailyBadgeHtml = isDailyMission
        ? `<span class="card-daily-badge">🎯 ぼうけん</span>`
        : "";

      if (isFeatured || isWideTail) {
        const recommendHtml = isFeatured
          ? `<span class="card-recommend-badge">${plan.badge}</span>`
          : "";
        const badgesRowHtml = (recommendHtml || dailyBadgeHtml)
          ? `<div class="card-badges-row">${recommendHtml}${dailyBadgeHtml}</div>`
          : "";
        btn.innerHTML = `
          <div class="card-visual-box">${card.svg}</div>
          <div class="card-info">
            ${badgesRowHtml}
            <div class="card-title-row">
              <span class="card-name">${card.name}</span>
            </div>
            <div class="card-level-row">
              <span class="card-tag-icons" aria-hidden="true">${card.tagIcons}</span>
              <div class="card-level-bars" aria-hidden="true">${barsHtml}</div>
              <span class="card-rank-pill" aria-hidden="true">${rankText}</span>
            </div>
          </div>
          <div class="card-play-btn${isFirstFeaturedCta ? " is-first-cta" : ""}" aria-hidden="true">
            <span>${isResting ? "🌙" : "▶"}</span>
            <span class="card-play-sub">${isResting ? "またあした" : "あそぶ"}</span>
            ${isFirstFeaturedCta ? `<span class="card-cta-hand" aria-hidden="true">👆</span>` : ""}
          </div>
        `;
      } else {
        btn.innerHTML = `
          ${dailyBadgeHtml}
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
            <span class="card-play-pill">${isResting ? "🌙 またあした" : "▶ あそぶ"}</span>
          </div>
        `;
      }

      btn.addEventListener("click", () => {
        this.synth.unlock();
        this.synth.playTap();
        if (isResting && this.onOpenRest) {
          this.onOpenRest();
          return;
        }
        this.onSelectGame(card.id);
      });

      this.gameCardsEl.appendChild(btn);
    });
  }
}
