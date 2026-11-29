/**
 * ルミーズ図鑑ビュー（24体のプロシージャルSVGコレクション＋8種きらきらバッジ棚＋タップ喜び演出＆相棒設定）
 */
import { CREATURES, getCreatureById, renderCreatureSVG } from "../core/creatures.js";
import { BADGE_DEFINITIONS, EGG_GOAL, getBondSummary } from "../core/storage.js";
import { spawnCreatureJoyBurst, spawnPetHeartBurst, spawnBadgeJoyBurst } from "./visualFeedback.js";

const PET_STROKE_MIN_DIST = 22;
const PET_STROKE_THROTTLE_MS = 140;

let badgeSvgGradSeq = 0;

function getBadgeAxisIcon(axis) {
  if (axis === "combo") return "🔥";
  if (axis === "creatures") return "✨";
  return "⭐";
}

function getBadgeAxisUnit(axis) {
  if (axis === "combo") return "かい";
  if (axis === "creatures") return "たい";
  return "こ";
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

function findChildByClass(parent, cls) {
  if (!parent) return null;
  const hit = parent.querySelector?.(`.${cls}`);
  if (hit) return hit;
  return (parent.children || []).find(
    (c) => typeof c.className === "string" && c.className.split(/\s+/).includes(cls)
  ) || null;
}

function syncCardBadgeElement(parent, cls, shouldShow, text, insertFirst = true) {
  const existing = findChildByClass(parent, cls);
  if (shouldShow) {
    if (!existing && typeof document !== "undefined" && typeof document.createElement === "function") {
      const badge = document.createElement("span");
      badge.className = cls;
      badge.setAttribute("aria-hidden", "true");
      badge.textContent = text;
      if (insertFirst && typeof parent.insertBefore === "function" && parent.firstChild) {
        parent.insertBefore(badge, parent.firstChild);
      } else {
        parent.appendChild?.(badge);
      }
    }
  } else if (existing) {
    removeElementSafe(existing);
  }
}

/**
 * 8種の『きらきらバッジ』プロシージャルSVGレンダラ（オフライン完結・連番グラデIDで衝突防止）
 */
export function renderBadgeSVG(badge, unlocked = true) {
  const safeBadge = badge || BADGE_DEFINITIONS[0];
  const seq = ++badgeSvgGradSeq;
  const g1 = `badge-g1-${safeBadge.id}-${seq}`;
  const g2 = `badge-g2-${safeBadge.id}-${seq}`;
  const shine = `badge-shine-${safeBadge.id}-${seq}`;

  if (!unlocked) {
    const bgMap = {
      stars: "#fef9c3",
      combo: "#ffedd5",
      creatures: "#e0f2fe"
    };
    const strokeMap = {
      stars: "#eab308",
      combo: "#f97316",
      creatures: "#0ea5e9"
    };
    const bg = bgMap[safeBadge.axis] || "#f1f5f9";
    const accent = strokeMap[safeBadge.axis] || "#94a3b8";
    const axisMark = safeBadge.axis === "combo"
      ? `<path d="M50 30 C57 40 63 47 62 57 C61 65 56 70 50 70 C43 70 38 64 39 56 C40 49 44 45 45 41 C48 44 50 47 50 47 C52 41 49 35 50 30 Z" fill="#cbd5e1" stroke="#94a3b8" stroke-width="2" stroke-linejoin="round"/>`
      : safeBadge.axis === "creatures"
        ? `<path d="M50 28 L55 44 L71 49 L55 54 L50 70 L45 54 L29 49 L45 44 Z" fill="#cbd5e1" stroke="#94a3b8" stroke-width="2" stroke-linejoin="round"/>`
        : `<polygon points="50,27 56,42 72,44 60,55 63,71 50,63 37,71 40,55 28,44 44,42" fill="#cbd5e1" stroke="#94a3b8" stroke-width="2" stroke-linejoin="round"/>`;

    return `
      <svg viewBox="0 0 100 100" class="badge-svg locked" aria-hidden="true">
        <circle cx="50" cy="50" r="44" fill="${bg}" opacity="0.82"/>
        <circle cx="50" cy="50" r="36" fill="#f8fafc" opacity="0.72" stroke="${accent}" stroke-width="2.5" stroke-dasharray="5 4"/>
        ${axisMark}
      </svg>
    `;
  }

  let paletteDefs = "";
  let shapeMarkup = "";

  if (safeBadge.id === "stars_10") {
    paletteDefs = `
      <linearGradient id="${g1}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fef08a"/>
        <stop offset="52%" stop-color="#facc15"/>
        <stop offset="100%" stop-color="#f59e0b"/>
      </linearGradient>
      <linearGradient id="${g2}" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#38bdf8"/>
        <stop offset="100%" stop-color="#0284c7"/>
      </linearGradient>
    `;
    shapeMarkup = `
      <path d="M32 72 L24 94 L38 87 L44 96 L48 76 Z" fill="#0ea5e9" stroke="#ffffff" stroke-width="1.8"/>
      <path d="M68 72 L76 94 L62 87 L56 96 L52 76 Z" fill="#0284c7" stroke="#ffffff" stroke-width="1.8"/>
      <circle cx="50" cy="48" r="35" fill="url(#${g1})" stroke="#ffffff" stroke-width="3"/>
      <circle cx="50" cy="48" r="27" fill="url(#${g2})" stroke="#fde047" stroke-width="2.2"/>
      <polygon points="50,27 56,41 71,43 60,53 63,68 50,60 37,68 40,53 29,43 44,41" fill="#fef08a" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>
    `;
  } else if (safeBadge.id === "stars_30") {
    paletteDefs = `
      <linearGradient id="${g1}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fde047"/>
        <stop offset="50%" stop-color="#f97316"/>
        <stop offset="100%" stop-color="#db2777"/>
      </linearGradient>
      <linearGradient id="${g2}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#312e81"/>
        <stop offset="100%" stop-color="#7c3aed"/>
      </linearGradient>
    `;
    shapeMarkup = `
      <polygon points="50,8 60,18 74,14 78,28 90,35 84,48 90,61 78,68 74,82 60,78 50,88 40,78 26,82 22,68 10,61 16,48 10,35 22,28 26,14 40,18" fill="url(#${g1})" stroke="#ffffff" stroke-width="2.4" stroke-linejoin="round"/>
      <circle cx="50" cy="48" r="27" fill="url(#${g2})" stroke="#fde047" stroke-width="2.4"/>
      <path d="M27 57 Q42 52 54 41" stroke="#7dd3fc" stroke-width="4" stroke-linecap="round" fill="none"/>
      <path d="M31 64 Q44 59 54 49" stroke="#fde047" stroke-width="2.8" stroke-linecap="round" fill="none"/>
      <polygon points="60,26 64,36 74,38 67,45 69,55 60,50 51,55 53,45 46,38 56,36" fill="#fef08a" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>
    `;
  } else if (safeBadge.id === "stars_100") {
    paletteDefs = `
      <linearGradient id="${g1}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fef9c3"/>
        <stop offset="48%" stop-color="#facc15"/>
        <stop offset="100%" stop-color="#d97706"/>
      </linearGradient>
      <linearGradient id="${g2}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#0f172a"/>
        <stop offset="55%" stop-color="#312e81"/>
        <stop offset="100%" stop-color="#6d28d9"/>
      </linearGradient>
    `;
    shapeMarkup = `
      <circle cx="50" cy="50" r="41" fill="url(#${g1})" stroke="#ffffff" stroke-width="3"/>
      <circle cx="50" cy="50" r="33" fill="url(#${g2})" stroke="#fde047" stroke-width="2"/>
      <circle cx="29" cy="36" r="2.3" fill="#bae6fd"/>
      <circle cx="71" cy="34" r="2" fill="#fbcfe8"/>
      <circle cx="68" cy="68" r="2.2" fill="#fef08a"/>
      <polygon points="27,63 32,37 44,49 50,31 56,49 68,37 73,63" fill="url(#${g1})" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>
      <rect x="27" y="62" width="46" height="8" rx="4" fill="#f59e0b" stroke="#ffffff" stroke-width="1.6"/>
      <circle cx="50" cy="30" r="3.6" fill="#ec4899" stroke="#ffffff" stroke-width="1.2"/>
    `;
  } else if (safeBadge.id === "combo_3") {
    paletteDefs = `
      <linearGradient id="${g1}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fed7aa"/>
        <stop offset="50%" stop-color="#fb923c"/>
        <stop offset="100%" stop-color="#e11d48"/>
      </linearGradient>
      <linearGradient id="${g2}" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#fef08a"/>
        <stop offset="55%" stop-color="#f97316"/>
        <stop offset="100%" stop-color="#dc2626"/>
      </linearGradient>
    `;
    shapeMarkup = `
      <path d="M30 70 L20 94 L35 88 L41 96 L46 74 Z" fill="#f43f5e" stroke="#ffffff" stroke-width="1.8"/>
      <path d="M70 70 L80 94 L65 88 L59 96 L54 74 Z" fill="#ea580c" stroke="#ffffff" stroke-width="1.8"/>
      <circle cx="50" cy="48" r="35" fill="url(#${g1})" stroke="#ffffff" stroke-width="3"/>
      <circle cx="50" cy="48" r="27" fill="#fff7ed" stroke="#fb923c" stroke-width="2"/>
      <path d="M51 23 C63 36 69 45 67 57 C66 67 59 73 50 73 C40 73 33 66 34 55 C35 46 40 41 42 35 C46 39 48 43 48 43 C51 36 48 28 51 23 Z" fill="url(#${g2})" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M50 48 C55 53 57 58 55 63 C54 66 52 68 50 68 C46 68 44 65 44 61 C44 56 48 52 50 48 Z" fill="#fef08a"/>
    `;
  } else if (safeBadge.id === "combo_8") {
    paletteDefs = `
      <linearGradient id="${g1}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#67e8f9"/>
        <stop offset="50%" stop-color="#0ea5e9"/>
        <stop offset="100%" stop-color="#4f46e5"/>
      </linearGradient>
      <linearGradient id="${g2}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fef9c3"/>
        <stop offset="50%" stop-color="#fde047"/>
        <stop offset="100%" stop-color="#f59e0b"/>
      </linearGradient>
    `;
    shapeMarkup = `
      <path d="M50 10 L84 22 V49 C84 71 68 85 50 92 C32 85 16 71 16 49 V22 Z" fill="url(#${g1})" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>
      <path d="M50 18 L76 27 V48 C76 66 64 77 50 83 C36 77 24 66 24 48 V27 Z" fill="#1e1b4b" opacity="0.88" stroke="#7dd3fc" stroke-width="1.8"/>
      <polygon points="54,23 36,52 49,52 44,75 65,45 51,45" fill="url(#${g2})" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>
    `;
  } else if (safeBadge.id === "creatures_1") {
    paletteDefs = `
      <linearGradient id="${g1}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#a7f3d0"/>
        <stop offset="52%" stop-color="#34d399"/>
        <stop offset="100%" stop-color="#059669"/>
      </linearGradient>
      <linearGradient id="${g2}" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="65%" stop-color="#fffbeb"/>
        <stop offset="100%" stop-color="#fde68a"/>
      </linearGradient>
    `;
    shapeMarkup = `
      <circle cx="50" cy="50" r="39" fill="url(#${g1})" stroke="#ffffff" stroke-width="3"/>
      <circle cx="50" cy="50" r="31" fill="#ecfdf5" stroke="#fcd34d" stroke-width="2.4"/>
      <ellipse cx="50" cy="51" rx="19" ry="24" fill="url(#${g2})" stroke="#f59e0b" stroke-width="2.5"/>
      <path d="M36 47 L44 52 L50 46 L57 52 L64 47" fill="none" stroke="#b45309" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="43" cy="60" r="3" fill="#fbcfe8"/>
      <circle cx="58" cy="39" r="2.6" fill="#fde047"/>
    `;
  } else if (safeBadge.id === "creatures_8") {
    paletteDefs = `
      <linearGradient id="${g1}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#c4b5fd"/>
        <stop offset="50%" stop-color="#8b5cf6"/>
        <stop offset="100%" stop-color="#0284c7"/>
      </linearGradient>
      <linearGradient id="${g2}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#e0f2fe"/>
        <stop offset="50%" stop-color="#38bdf8"/>
        <stop offset="100%" stop-color="#ec4899"/>
      </linearGradient>
    `;
    shapeMarkup = `
      <polygon points="50,9 79,21 91,50 79,79 50,91 21,79 9,50 21,21" fill="url(#${g1})" stroke="#ffffff" stroke-width="2.8" stroke-linejoin="round"/>
      <circle cx="50" cy="50" r="28" fill="#1e1b4b" opacity="0.82" stroke="#bae6fd" stroke-width="2"/>
      <polygon points="35,34 65,34 75,47 50,73 25,47" fill="url(#${g2})" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>
      <polyline points="25,47 75,47 59,34 50,73 41,34 25,47" fill="none" stroke="#ffffff" stroke-width="1.4" opacity="0.85"/>
    `;
  } else {
    // creatures_24: 虹の王冠
    paletteDefs = `
      <linearGradient id="${g1}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#f43f5e"/>
        <stop offset="20%" stop-color="#fb923c"/>
        <stop offset="40%" stop-color="#facc15"/>
        <stop offset="60%" stop-color="#34d399"/>
        <stop offset="80%" stop-color="#38bdf8"/>
        <stop offset="100%" stop-color="#a855f7"/>
      </linearGradient>
      <linearGradient id="${g2}" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#fda4af"/>
        <stop offset="50%" stop-color="#fef08a"/>
        <stop offset="100%" stop-color="#7dd3fc"/>
      </linearGradient>
    `;
    shapeMarkup = `
      <circle cx="50" cy="50" r="42" fill="url(#${g1})" stroke="#ffffff" stroke-width="3"/>
      <circle cx="50" cy="50" r="33" fill="#ffffff" opacity="0.92"/>
      <path d="M24 58 A26 26 0 0 1 76 58" fill="none" stroke="url(#${g1})" stroke-width="6" stroke-linecap="round"/>
      <polygon points="28,64 33,39 44,50 50,33 56,50 67,39 72,64" fill="url(#${g2})" stroke="#d97706" stroke-width="2" stroke-linejoin="round"/>
      <rect x="28" y="63" width="44" height="7" rx="3.5" fill="#facc15" stroke="#d97706" stroke-width="1.6"/>
      <circle cx="50" cy="31" r="3.4" fill="#ec4899" stroke="#ffffff" stroke-width="1.2"/>
    `;
  }

  return `
    <svg viewBox="0 0 100 100" class="badge-svg unlocked tier-${safeBadge.tier}" aria-hidden="true">
      <defs>
        ${paletteDefs}
        <linearGradient id="${shine}" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.52"/>
          <stop offset="45%" stop-color="#ffffff" stop-opacity="0.1"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </linearGradient>
      </defs>
      ${shapeMarkup}
      <path d="M22 30 Q45 14 72 24 Q46 34 26 52 Z" fill="url(#${shine})"/>
      <path d="M81 20 L83 25 L88 27 L83 29 L81 34 L79 29 L74 27 L79 25 Z" fill="#ffffff" opacity="0.95"/>
      <circle cx="20" cy="24" r="2.4" fill="#fef08a" opacity="0.95"/>
    </svg>
  `;
}

function formatBondMiniHearts(level) {
  if (level >= 3) return "💖💖💖";
  if (level === 2) return "💗💗";
  if (level === 1) return "💗";
  return "";
}

function formatBondMeterHearts(level) {
  if (level >= 3) return "💖💖💖";
  if (level === 2) return "💗💖🤍";
  if (level === 1) return "💗🤍🤍";
  return "🤍🤍🤍";
}

function formatBondHint(bond) {
  if (!bond || bond.level >= 3) {
    return "👑 いっぱい かわいがったね！ さいこうの あいぼう！";
  }
  if (bond.level === 2) {
    return `✨ あと ${bond.remainingToNext}かいで キラキラ おうかん！`;
  }
  if (bond.level === 1) {
    return `💗 なかよし！（つぎのハートまで あと ${bond.remainingToNext}かい）`;
  }
  return `👆 ゆびで なでなで！（あと ${bond.remainingToNext}かいで 💗）`;
}

export class CollectionView {
  constructor({ storage, synth, onBack }) {
    this.storage = storage;
    this.synth = synth;
    this.onBack = onBack;

    this.gridEl = document.getElementById("collection-grid");
    this.countEl = document.getElementById("collection-count-badge");
    this.hintEl = document.getElementById("collection-hint-banner");
    this.badgesSectionEl = document.getElementById("collection-badges-section");
    this.badgesCountEl = document.getElementById("collection-badges-count");
    this.badgesGridEl = document.getElementById("collection-badges-grid");

    this.actionBarEl = document.getElementById("collection-action-bar");
    this.actionNameEl = document.getElementById("collection-action-name");
    this.actionFavBtn = document.getElementById("btn-collection-favorite");
    this.actionDetailBtn = document.getElementById("btn-collection-detail");
    this.actionCloseBtn = document.getElementById("btn-collection-action-close");

    this.modalOverlay = document.getElementById("overlay-creature");
    this.modalBox = this.modalOverlay?.querySelector?.(".creature-modal") || null;
    this.modalArtBtn = document.getElementById("creature-modal-art");
    this.modalNameEl = document.getElementById("creature-modal-name");
    this.modalDescEl = document.getElementById("creature-modal-desc");
    this.modalBondMeterEl = document.getElementById("creature-bond-meter");
    this.modalBondHeartsEl = document.getElementById("creature-bond-hearts");
    this.modalBondLevelEl = document.getElementById("creature-bond-level-pill");
    this.modalBondTrackEl = this.modalBondMeterEl?.querySelector?.(".creature-bond-track") || null;
    this.modalBondBarEl = document.getElementById("creature-bond-bar");
    this.modalBondHintEl = document.getElementById("creature-bond-hint");
    this.modalFavBtn = document.getElementById("btn-creature-favorite");
    this.modalCloseBtn = document.getElementById("btn-creature-close");

    this.selectedCreatureId = null;
    this.selectedIndex = 0;
    this.activeCardId = null;
    this.activeBadgeId = null;
    this._cardMap = new Map();
    this._badgeMap = new Map();
    this._cheerTimers = new WeakMap();
    this._bondPopTimer = null;
    this._suppressNextArtClick = false;
    this._petState = {
      active: false,
      pointerId: null,
      lastX: 0,
      lastY: 0,
      accumDist: 0,
      lastPetAt: -Infinity,
      stroked: false
    };

    document.getElementById("btn-collection-back")?.addEventListener("click", () => {
      this.closeModal();
      this.clearSelection();
      this.synth.playTap();
      this.onBack();
    });

    this.actionCloseBtn?.addEventListener("click", () => {
      this.synth?.unlock?.();
      this.synth?.playTap?.();
      this.clearSelection();
    });

    this.actionFavBtn?.addEventListener("click", () => {
      if (this.activeBadgeId) {
        const badge = BADGE_DEFINITIONS.find((b) => b.id === this.activeBadgeId);
        if (!badge) return;
        this.synth.unlock();
        if (typeof this.synth.playBondLevelUp === "function") {
          this.synth.playBondLevelUp(Math.min(3, badge.tier || 1));
        } else {
          this.synth.playTap();
        }
        this.storage.setEquippedBadge?.(this.activeBadgeId);
        this._syncEquippedBadgeState();
        const badgeBtn = this._badgeMap.get(badge.id);
        if (badgeBtn) {
          this._triggerBadgeCheer(badgeBtn, badge);
        }
        return;
      }

      if (!this.activeCardId) return;
      const idx = Math.max(0, CREATURES.findIndex((c) => c.id === this.activeCardId));
      const creature = getCreatureById(this.activeCardId);
      this.synth.unlock();
      this.synth.playCreatureVoice(idx);
      this.storage.setFavoriteCreature(this.activeCardId);
      this._syncFavoriteCardState();
      const activeBtn = this._cardMap.get(creature.id);
      if (activeBtn) {
        this._triggerCardCheer(activeBtn, creature);
      }
    });

    this.actionDetailBtn?.addEventListener("click", () => {
      if (!this.activeCardId) return;
      const idx = Math.max(0, CREATURES.findIndex((c) => c.id === this.activeCardId));
      this.synth.unlock();
      this.synth.playCreatureVoice(idx);
      this.openModal(this.activeCardId, idx);
    });

    this.modalCloseBtn?.addEventListener("click", () => {
      this.synth.playTap();
      this.closeModal();
    });

    this.modalOverlay?.addEventListener("click", (e) => {
      if (e.target === this.modalOverlay) this.closeModal();
    });

    this._bindModalArtEvents();

    this.modalFavBtn?.addEventListener("click", () => {
      if (!this.selectedCreatureId) return;
      const creature = getCreatureById(this.selectedCreatureId);
      this.synth.unlock();
      this.synth.playCreatureVoice(this.selectedIndex);
      this.storage.setFavoriteCreature(this.selectedCreatureId);
      this._syncModalFavBtn();
      this._hopModalArt();
      spawnCreatureJoyBurst(this.modalArtBtn, creature, {
        muted: this.synth.isMuted(),
        variant: "modal"
      });
      this._syncFavoriteCardState();
    });
  }

  _nowMs() {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
      return performance.now();
    }
    return Date.now();
  }

  _getCreatureBond(creatureId) {
    if (typeof this.storage.getCreatureBond === "function") {
      return this.storage.getCreatureBond(creatureId);
    }
    return { creatureId, unlocked: true, ...getBondSummary(0) };
  }

  _petCreature(creatureId, amount = 1) {
    if (typeof this.storage.petCreature === "function") {
      return this.storage.petCreature(creatureId, amount);
    }
    return { accepted: false, leveledUp: false, ...this._getCreatureBond(creatureId) };
  }

  _bindModalArtEvents() {
    if (!this.modalArtBtn) return;

    this.modalArtBtn.addEventListener("pointerdown", (e) => {
      if (!this.selectedCreatureId) return;
      this._suppressNextArtClick = false;
      this._petState.active = true;
      this._petState.pointerId = e?.pointerId ?? null;
      this._petState.lastX = Number(e?.clientX) || 0;
      this._petState.lastY = Number(e?.clientY) || 0;
      this._petState.accumDist = 0;
      this._petState.stroked = false;
      try {
        if (e?.pointerId !== undefined) {
          this.modalArtBtn.setPointerCapture?.(e.pointerId);
        }
      } catch (_) {}
      this._updateModalPetTilt(this._petState.lastX, this._petState.lastY, true);
    });

    this.modalArtBtn.addEventListener("pointermove", (e) => {
      if (!this._petState.active || !this.selectedCreatureId) return;
      if (
        this._petState.pointerId !== null &&
        e?.pointerId !== undefined &&
        e.pointerId !== this._petState.pointerId
      ) {
        return;
      }

      const x = Number(e?.clientX) || 0;
      const y = Number(e?.clientY) || 0;
      const stepDist = Math.hypot(x - this._petState.lastX, y - this._petState.lastY);
      this._petState.lastX = x;
      this._petState.lastY = y;
      this._petState.accumDist += stepDist;
      const { offsetX, offsetY } = this._updateModalPetTilt(x, y, true);

      const now = this._nowMs();
      if (this._petState.accumDist >= PET_STROKE_MIN_DIST && now - this._petState.lastPetAt >= PET_STROKE_THROTTLE_MS) {
        this._petState.accumDist = 0;
        this._petState.lastPetAt = now;
        this._petState.stroked = true;
        this._applyModalPet({ isStroke: true, offsetX, offsetY });
      }
    });

    const finishPointer = (e, eventType) => {
      if (!this._petState.active) return;
      if (
        this._petState.pointerId !== null &&
        e?.pointerId !== undefined &&
        e.pointerId !== this._petState.pointerId
      ) {
        return;
      }
      try {
        if (e?.pointerId !== undefined && this.modalArtBtn.hasPointerCapture?.(e.pointerId)) {
          this.modalArtBtn.releasePointerCapture?.(e.pointerId);
        }
      } catch (_) {}

      const didStroke = this._petState.stroked;
      this._petState.active = false;
      this._petState.pointerId = null;
      this._petState.stroked = false;
      this._resetModalPetTilt();

      if ((e?.type || eventType) === "pointerup" && didStroke) {
        this._suppressNextArtClick = true;
      }
    };

    this.modalArtBtn.addEventListener("pointerup", (e) => finishPointer(e, "pointerup"));
    this.modalArtBtn.addEventListener("pointercancel", (e) => finishPointer(e, "pointercancel"));

    this.modalArtBtn.addEventListener("click", () => {
      if (this._suppressNextArtClick) {
        this._suppressNextArtClick = false;
        return;
      }
      this._applyModalPet({ isStroke: false, offsetX: 0, offsetY: 0 });
    });
  }

  _updateModalPetTilt(clientX, clientY, petting) {
    if (!this.modalArtBtn) return { offsetX: 0, offsetY: 0 };
    const rect = this.modalArtBtn.getBoundingClientRect?.();
    let offsetX = 0;
    let offsetY = 0;
    let tiltDeg = 0;
    let shiftX = 0;

    if (rect && rect.width > 0 && rect.height > 0) {
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      offsetX = Math.max(-36, Math.min(36, clientX - cx));
      offsetY = Math.max(-36, Math.min(36, clientY - cy));
      const nx = Math.max(-1, Math.min(1, offsetX / (rect.width / 2)));
      tiltDeg = Number((nx * 9).toFixed(1));
      shiftX = Number((nx * 5).toFixed(1));
    }

    this.modalArtBtn.classList?.toggle("is-petting", Boolean(petting));
    this.modalArtBtn.style?.setProperty?.("--pet-tilt", `${tiltDeg}deg`);
    this.modalArtBtn.style?.setProperty?.("--pet-shift-x", `${shiftX}px`);
    return { offsetX, offsetY };
  }

  _resetModalPetTilt() {
    if (!this.modalArtBtn) return;
    this.modalArtBtn.classList?.remove("is-petting");
    this.modalArtBtn.style?.setProperty?.("--pet-tilt", "0deg");
    this.modalArtBtn.style?.setProperty?.("--pet-shift-x", "0px");
  }

  _applyModalPet({ isStroke = false, offsetX = 0, offsetY = 0 } = {}) {
    const creature = getCreatureById(this.selectedCreatureId || CREATURES[0].id);
    this.synth.unlock();
    const bond = this._petCreature(creature.id, 1);

    if (bond.leveledUp && typeof this.synth.playBondLevelUp === "function") {
      this.synth.playBondLevelUp(bond.level);
    } else if (isStroke && typeof this.synth.playPet === "function") {
      this.synth.playPet(bond.level);
    } else {
      this.synth.playCreatureVoice(this.selectedIndex);
    }

    this._syncModalBondUI(bond, { triggerLevelPop: bond.leveledUp });
    const cardBtn = this._cardMap.get(creature.id);
    if (cardBtn) {
      this._syncCardBondUI(cardBtn, creature, bond);
    }

    if (!isStroke || bond.leveledUp) {
      this._hopModalArt();
      spawnCreatureJoyBurst(this.modalArtBtn, creature, {
        muted: this.synth.isMuted(),
        variant: "modal"
      });
    }

    spawnPetHeartBurst(this.modalArtBtn, {
      level: bond.level,
      muted: this.synth.isMuted(),
      offsetX,
      offsetY,
      leveledUp: bond.leveledUp
    });
  }

  _getActiveMascotId(profile) {
    if (profile.favoriteCreatureId && profile.creatures.includes(profile.favoriteCreatureId)) {
      return profile.favoriteCreatureId;
    }
    if (profile.creatures.length > 0) {
      return profile.creatures[profile.creatures.length - 1];
    }
    return null;
  }

  _hopModalArt() {
    if (!this.modalArtBtn) return;
    this.modalArtBtn.classList.remove("hop");
    void this.modalArtBtn.offsetWidth;
    this.modalArtBtn.classList.add("hop");
  }

  _triggerCardCheer(btn, creature) {
    if (!btn) return;
    const prevTimer = this._cheerTimers.get(btn);
    if (prevTimer) {
      clearTimeout(prevTimer);
    }

    btn.classList.remove("is-cheering", "pop");
    void btn.offsetWidth;
    btn.classList.add("is-cheering");

    const clearCheer = () => {
      btn.classList.remove("is-cheering");
      this._cheerTimers.delete(btn);
    };
    btn.addEventListener?.("animationend", clearCheer, { once: true });
    const tid = setTimeout(clearCheer, 580);
    if (typeof tid?.unref === "function") tid.unref();
    this._cheerTimers.set(btn, tid);

    spawnCreatureJoyBurst(btn, creature, {
      muted: this.synth.isMuted(),
      variant: "card"
    });
  }

  _syncCardBondUI(btn, creature, bond) {
    if (!btn) return;
    const level = bond?.level ?? 0;
    const profile = this.storage.getActiveProfile();
    const isFav = this._getActiveMascotId(profile) === creature.id;

    btn.classList?.toggle("is-bond-1", level === 1);
    btn.classList?.toggle("is-bond-2", level === 2);
    btn.classList?.toggle("is-bond-3", level >= 3);
    if (btn.dataset) {
      btn.dataset.bondLevel = String(level);
    }

    btn.setAttribute(
      "aria-label",
      `${creature.hiraganaName}${level > 0 ? ` なかよしレベル${level}` : ""}${isFav ? "（ホームのあいぼう）" : ""}`
    );

    const miniHeartsText = formatBondMiniHearts(level);
    const heartsEl = btn.querySelector?.(".creature-bond-hearts-mini")
      || (btn.children || []).find((c) => typeof c.className === "string" && c.className.includes("creature-bond-hearts-mini"));
    if (heartsEl) {
      heartsEl.textContent = miniHeartsText;
      heartsEl.classList?.toggle("is-empty", level === 0);
    }

    if (level >= 3) {
      const hasCrown = Boolean(
        btn.querySelector?.(".creature-crown-badge")
        || (btn.children || []).some((c) => typeof c.className === "string" && c.className.includes("creature-crown-badge"))
        || (typeof btn.innerHTML === "string" && btn.innerHTML.includes("creature-crown-badge"))
      );
      if (!hasCrown && typeof document !== "undefined" && typeof document.createElement === "function") {
        const crown = document.createElement("span");
        crown.className = "creature-crown-badge";
        crown.setAttribute("aria-hidden", "true");
        crown.textContent = "👑";
        btn.appendChild(crown);
      }
    }
  }

  _syncModalBondUI(bond, { triggerLevelPop = false } = {}) {
    const level = bond?.level ?? 0;
    const pct = bond?.progressPct ?? 0;

    if (this.modalArtBtn) {
      this.modalArtBtn.classList?.toggle("is-bond-1", level === 1);
      this.modalArtBtn.classList?.toggle("is-bond-2", level === 2);
      this.modalArtBtn.classList?.toggle("is-bond-3", level >= 3);
      if (this.modalArtBtn.dataset) {
        this.modalArtBtn.dataset.bondLevel = String(level);
      }
      const existingCrown = this.modalArtBtn.querySelector?.(".creature-modal-crown")
        || (this.modalArtBtn.children || []).find((c) => typeof c.className === "string" && c.className.includes("creature-modal-crown"));
      const hasCrownMarkup = typeof this.modalArtBtn.innerHTML === "string" && this.modalArtBtn.innerHTML.includes("creature-modal-crown");
      if (level >= 3 && !existingCrown && !hasCrownMarkup && typeof document !== "undefined" && typeof document.createElement === "function") {
        const crown = document.createElement("span");
        crown.className = "creature-modal-crown";
        crown.setAttribute("aria-hidden", "true");
        crown.textContent = "👑";
        this.modalArtBtn.appendChild(crown);
      } else if (level < 3 && existingCrown) {
        existingCrown.remove?.();
      }
    }

    if (this.modalBondMeterEl) {
      if (this.modalBondMeterEl.dataset) {
        this.modalBondMeterEl.dataset.bondLevel = String(level);
      }
      this.modalBondMeterEl.classList?.toggle("is-bond-1", level === 1);
      this.modalBondMeterEl.classList?.toggle("is-bond-2", level === 2);
      this.modalBondMeterEl.classList?.toggle("is-bond-3", level >= 3);
      if (triggerLevelPop) {
        if (this._bondPopTimer !== null) {
          clearTimeout(this._bondPopTimer);
        }
        this.modalBondMeterEl.classList?.remove("is-leveled-up");
        void this.modalBondMeterEl.offsetWidth;
        this.modalBondMeterEl.classList?.add("is-leveled-up");
        this._bondPopTimer = setTimeout(() => {
          this._bondPopTimer = null;
          this.modalBondMeterEl?.classList?.remove("is-leveled-up");
        }, 680);
        if (typeof this._bondPopTimer?.unref === "function") {
          this._bondPopTimer.unref();
        }
      }
    }

    if (this.modalBondHeartsEl) {
      this.modalBondHeartsEl.textContent = formatBondMeterHearts(level);
    }
    if (this.modalBondLevelEl) {
      this.modalBondLevelEl.textContent = level >= 3
        ? "👑 MAX Lv.3"
        : level > 0
          ? `💗 なかよし Lv.${level}`
          : "なかよし Lv.0";
    }
    if (this.modalBondTrackEl) {
      this.modalBondTrackEl.setAttribute("aria-valuenow", String(pct));
    }
    if (this.modalBondBarEl?.style) {
      this.modalBondBarEl.style.width = `${pct}%`;
    }
    if (this.modalBondHintEl) {
      this.modalBondHintEl.textContent = formatBondHint(bond);
    }
  }

  _triggerBadgeCheer(btn, badge) {
    if (!btn) return;
    const prevTimer = this._cheerTimers.get(btn);
    if (prevTimer) {
      clearTimeout(prevTimer);
    }

    btn.classList?.remove("is-cheering", "wiggle");
    void btn.offsetWidth;
    btn.classList?.add("is-cheering");

    const clearCheer = () => {
      btn.classList?.remove("is-cheering");
      this._cheerTimers.delete(btn);
    };
    btn.addEventListener?.("animationend", clearCheer, { once: true });
    const tid = setTimeout(clearCheer, 580);
    if (typeof tid?.unref === "function") tid.unref();
    this._cheerTimers.set(btn, tid);

    spawnBadgeJoyBurst(btn, badge, {
      muted: Boolean(this.synth?.isMuted?.()),
      variant: "shelf"
    });
  }

  _syncCardsActiveState() {
    for (const [id, el] of this._cardMap.entries()) {
      const isSelected = id === this.activeCardId;
      el.classList?.toggle("is-active", isSelected);
      el.setAttribute?.("aria-pressed", String(isSelected));
      syncCardBadgeElement(el, "collection-selected-badge", isSelected, "✓", false);
    }
  }

  _syncBadgesActiveState() {
    for (const [id, el] of this._badgeMap.entries()) {
      const isSelected = id === this.activeBadgeId;
      el.classList?.toggle("is-active", isSelected);
      el.setAttribute?.("aria-pressed", String(isSelected));
      syncCardBadgeElement(el, "collection-selected-badge", isSelected, "✓", false);
    }
  }

  _syncFavoriteCardState() {
    const profile = this.storage.getActiveProfile();
    const activeMascotId = this._getActiveMascotId(profile);
    for (const [id, btn] of this._cardMap.entries()) {
      const isFav = activeMascotId === id;
      const creature = getCreatureById(id);
      const bond = this._getCreatureBond(id);
      btn.classList?.toggle("is-favorite", isFav);
      btn.setAttribute?.(
        "aria-label",
        `${creature.hiraganaName}${bond.level > 0 ? ` なかよしレベル${bond.level}` : ""}${isFav ? "（ホームのあいぼう）" : ""}`
      );
      syncCardBadgeElement(btn, "creature-fav-badge", isFav, "🌟", true);
    }
    this._syncActionBar();
  }

  _syncEquippedBadgeState() {
    const badgeSummary = typeof this.storage.getBadgesSummary === "function"
      ? this.storage.getBadgesSummary()
      : null;
    const equippedId = badgeSummary?.equippedId || null;
    for (const [id, btn] of this._badgeMap.entries()) {
      const isEquipped = equippedId === id;
      const badge = BADGE_DEFINITIONS.find((b) => b.id === id);
      btn.classList?.toggle("is-equipped", isEquipped);
      if (badge) {
        btn.setAttribute?.(
          "aria-label",
          `${badge.title}${isEquipped ? "（ホームにかざりちゅう）" : ""}`
        );
      }
      syncCardBadgeElement(btn, "badge-equipped-mark", isEquipped, "🌟", true);
    }
    this._syncActionBar();
  }

  clearSelection() {
    this.activeCardId = null;
    this.activeBadgeId = null;
    this._syncCardsActiveState();
    this._syncBadgesActiveState();
    this._syncActionBar();
  }

  _scrollSelectedIntoView(btn) {
    if (typeof btn?.scrollIntoView === "function") {
      btn.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }

  _showLockedCardHintBubble(btn, remaining, isRainbow) {
    if (!btn || typeof document === "undefined" || typeof btn.appendChild !== "function") return;
    const oldBubbles = [...(btn.querySelectorAll?.(".lumi-locked-bubble") || [])];
    for (const old of oldBubbles) {
      removeElementSafe(old);
    }
    const bubble = document.createElement("span");
    bubble.className = `lumi-speech-bubble lumi-locked-bubble${isRainbow ? " is-rainbow" : ""}`;
    bubble.setAttribute("aria-hidden", "true");
    bubble.innerHTML = `<span class="lumi-bubble-name">${isRainbow ? "🌈" : "🥚"} あと ★${remaining}こ！</span>`;
    btn.appendChild(bubble);

    const removeBubble = () => removeElementSafe(bubble);
    bubble.addEventListener?.("animationend", removeBubble, { once: true });
    const tid = setTimeout(removeBubble, 1200);
    if (typeof tid?.unref === "function") tid.unref();
  }

  _setActiveCard(creatureId) {
    this.activeBadgeId = null;
    this.activeCardId = creatureId;
    this._syncBadgesActiveState();
    this._syncCardsActiveState();
    this._syncActionBar();
    this._scrollSelectedIntoView(this._cardMap.get(creatureId));
  }

  _setActiveBadge(badgeId) {
    this.activeCardId = null;
    this.activeBadgeId = badgeId;
    this._syncCardsActiveState();
    this._syncBadgesActiveState();
    this._syncActionBar();
    this._scrollSelectedIntoView(this._badgeMap.get(badgeId));
  }

  _syncActionBar() {
    if (!this.actionBarEl) return;
    const profile = this.storage.getActiveProfile();

    if (this.activeBadgeId) {
      const badgeSummary = typeof this.storage.getBadgesSummary === "function"
        ? this.storage.getBadgesSummary()
        : null;
      const badgeItem = badgeSummary?.items?.find((b) => b.id === this.activeBadgeId && b.unlocked) || null;
      if (!badgeItem) {
        this.activeBadgeId = null;
        this.actionBarEl.hidden = true;
        this.actionBarEl.classList?.remove("is-badge-mode");
        return;
      }
      const isEquipped = badgeSummary.equippedId === badgeItem.id;
      this.actionBarEl.classList?.remove("is-rainbow");
      this.actionBarEl.classList?.add("is-badge-mode");
      if (this.actionNameEl) {
        this.actionNameEl.textContent = `🏅 ${badgeItem.title}`;
      }
      if (this.actionFavBtn) {
        this.actionFavBtn.classList?.toggle("is-active", isEquipped);
        this.actionFavBtn.textContent = isEquipped
          ? "🌟 いまの しょうごう！"
          : "🌟 ホームに かざる";
        this.actionFavBtn.setAttribute?.("aria-pressed", String(isEquipped));
      }
      if (this.actionDetailBtn) {
        this.actionDetailBtn.hidden = true;
      }
      this.actionBarEl.hidden = false;
      return;
    }

    this.actionBarEl.classList?.remove("is-badge-mode");
    if (this.actionDetailBtn) {
      this.actionDetailBtn.hidden = false;
    }

    const unlockedSet = new Set(profile.creatures);
    if (!this.activeCardId || !unlockedSet.has(this.activeCardId)) {
      this.activeCardId = null;
      this.actionBarEl.hidden = true;
      return;
    }

    const creature = getCreatureById(this.activeCardId);
    const isFav = this._getActiveMascotId(profile) === creature.id;

    if (this.actionNameEl) {
      this.actionNameEl.textContent = creature.isRainbow
        ? `🌈 ${creature.hiraganaName}`
        : creature.hiraganaName;
    }
    if (this.actionFavBtn) {
      this.actionFavBtn.classList.toggle("is-active", isFav);
      this.actionFavBtn.textContent = isFav
        ? "🌟 いまの あいぼう！"
        : "🌟 ホームの あいぼうにする";
      this.actionFavBtn.setAttribute("aria-pressed", String(isFav));
    }
    this.actionBarEl.classList.toggle("is-rainbow", Boolean(creature.isRainbow));
    this.actionBarEl.hidden = false;
  }

  _syncModalFavBtn() {
    if (!this.modalFavBtn) return;
    const profile = this.storage.getActiveProfile();
    const isFav = this._getActiveMascotId(profile) === this.selectedCreatureId;
    this.modalFavBtn.classList.toggle("is-active", isFav);
    this.modalFavBtn.textContent = isFav
      ? "🌟 いまの あいぼう！"
      : "🌟 ホームの あいぼうにする";
    this.modalFavBtn.setAttribute("aria-pressed", String(isFav));
  }

  openModal(creatureId, idx) {
    const creature = getCreatureById(creatureId);
    this.selectedCreatureId = creature.id;
    this.selectedIndex = idx;
    this._suppressNextArtClick = false;
    this._petState.active = false;
    this._petState.pointerId = null;
    this._petState.stroked = false;
    this._resetModalPetTilt();

    const bond = this._getCreatureBond(creature.id);

    if (this.modalBox) {
      this.modalBox.classList.toggle("is-rainbow", Boolean(creature.isRainbow));
    }
    if (this.modalArtBtn) {
      this.modalArtBtn.innerHTML = `${renderCreatureSVG(creature, true)}${bond.level >= 3 ? `<span class="creature-modal-crown" aria-hidden="true">👑</span>` : ""}`;
      this.modalArtBtn.classList.toggle("is-rainbow", Boolean(creature.isRainbow));
      this.modalArtBtn.setAttribute("aria-label", `${creature.hiraganaName}を なでなで・タッチ`);
    }
    if (this.modalNameEl) {
      this.modalNameEl.textContent = creature.isRainbow ? `🌈 ${creature.name}` : creature.name;
    }
    if (this.modalDescEl) {
      this.modalDescEl.textContent = creature.desc;
    }
    this._syncModalBondUI(bond);
    this._syncModalFavBtn();

    if (this.modalOverlay) {
      this.modalOverlay.hidden = false;
    }

    // モーダルを開いた直後の初回挨拶（弾む＋個別ひらがな吹き出し＋星パーティクル）
    this._hopModalArt();
    if (this.modalArtBtn) {
      spawnCreatureJoyBurst(this.modalArtBtn, creature, {
        muted: this.synth.isMuted(),
        variant: "modal"
      });
    }
  }

  closeModal() {
    this._petState.active = false;
    this._petState.pointerId = null;
    this._petState.stroked = false;
    this._suppressNextArtClick = false;
    this._resetModalPetTilt();
    if (this._bondPopTimer !== null) {
      clearTimeout(this._bondPopTimer);
      this._bondPopTimer = null;
    }
    if (this.modalOverlay) {
      this.modalOverlay.hidden = true;
    }
    this.selectedCreatureId = null;
  }

  _renderBadges(badgeSummary) {
    this._badgeMap.clear();
    if (this.badgesCountEl) {
      this.badgesCountEl.textContent = `${badgeSummary.unlockedCount} / ${badgeSummary.totalCount}`;
    }
    if (!this.badgesGridEl) return;
    this.badgesGridEl.innerHTML = "";

    for (const item of badgeSummary.items) {
      const unlocked = Boolean(item.unlocked);
      const isNew = unlocked && Boolean(item.isNew);
      const isEquipped = unlocked && Boolean(item.isEquipped);
      const isSelected = unlocked && this.activeBadgeId === item.id;
      const axisIcon = getBadgeAxisIcon(item.axis);
      const axisUnit = getBadgeAxisUnit(item.axis);

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `badge-card ${unlocked ? "unlocked" : "locked"} axis-${item.axis} tier-${item.tier}${isNew ? " is-new" : ""}${isEquipped ? " is-equipped" : ""}${isSelected ? " is-active" : ""}`;
      if (btn.dataset) {
        btn.dataset.badgeId = item.id;
        btn.dataset.axis = item.axis;
      }
      btn.setAttribute(
        "aria-label",
        unlocked
          ? `${item.title}${isEquipped ? "（ホームにかざりちゅう）" : ""}`
          : `${item.title} あと${item.remaining}${axisUnit}`
      );
      if (unlocked) {
        btn.setAttribute("aria-pressed", String(isSelected));
      }

      if (unlocked) {
        btn.innerHTML = `
          ${isEquipped ? `<span class="badge-equipped-mark" aria-hidden="true">🌟</span>` : ""}
          ${isNew ? `<span class="badge-new-ribbon" aria-hidden="true">NEW</span>` : ""}
          <span class="badge-art-wrap" aria-hidden="true">${renderBadgeSVG(item, true)}</span>
          <span class="badge-card-title">${item.title}</span>
          ${isSelected ? `<span class="collection-selected-badge" aria-hidden="true">✓</span>` : ""}
        `;
        this._badgeMap.set(item.id, btn);
        btn.addEventListener("click", () => {
          this.synth?.unlock?.();
          if (typeof this.synth?.playBondLevelUp === "function") {
            this.synth.playBondLevelUp(Math.min(3, item.tier || 1));
          } else {
            this.synth?.playTap?.();
          }
          this._setActiveBadge(item.id);
          this._triggerBadgeCheer(btn, item);
          if (this.hintEl) {
            this.hintEl.textContent = `🏅 ${item.title}（${item.hint}）`;
          }
          if (typeof this.storage.markBadgesSeen === "function") {
            this.storage.markBadgesSeen([item.id]);
          }
        });
      } else {
        btn.innerHTML = `
          <span class="badge-art-wrap" aria-hidden="true">${renderBadgeSVG(item, false)}</span>
          <span class="badge-mini-progress" aria-hidden="true">${axisIcon} ${item.current}/${item.target}</span>
          <span class="badge-mini-track" aria-hidden="true">
            <span class="badge-mini-fill" style="width:${item.progressPct}%"></span>
          </span>
        `;
        btn.addEventListener("click", () => {
          btn.classList?.remove("wiggle");
          void btn.offsetWidth;
          btn.classList?.add("wiggle");
          this.synth?.playTap?.();
          if (this.hintEl) {
            this.hintEl.textContent = `あと ${axisIcon}${item.remaining}${axisUnit}で「${item.title}」ゲット！`;
          }
        });
      }

      this.badgesGridEl.appendChild(btn);
    }
  }

  render(options = {}) {
    const markSeen = options?.markSeen !== false;
    const profile = this.storage.getActiveProfile();
    const unlockedSet = new Set(profile.creatures);
    const activeMascotId = this._getActiveMascotId(profile);
    const remaining = Math.max(1, EGG_GOAL - (profile.eggProgress % EGG_GOAL));
    const badgeSummary = typeof this.storage.getBadgesSummary === "function"
      ? this.storage.getBadgesSummary()
      : null;

    if (this.activeCardId && !unlockedSet.has(this.activeCardId)) {
      this.activeCardId = null;
    }
    if (this.activeBadgeId && (!badgeSummary || !badgeSummary.unlockedIds.includes(this.activeBadgeId))) {
      this.activeBadgeId = null;
    }

    if (badgeSummary) {
      this._renderBadges(badgeSummary);
    }

    if (this.countEl) {
      this.countEl.textContent = `✨ ${unlockedSet.size} / ${CREATURES.length}`;
    }
    if (this.hintEl) {
      this.hintEl.textContent = unlockedSet.size > 0
        ? "タップや なでなでで なかよしハートが ふえるよ！"
        : `⭐ あと ${remaining}こ あつめると たまごから うまれるよ！`;
    }

    this._cardMap.clear();
    if (!this.gridEl) {
      if (markSeen && badgeSummary && badgeSummary.newCount > 0 && typeof this.storage.markBadgesSeen === "function") {
        this.storage.markBadgesSeen();
      }
      return;
    }
    this.gridEl.innerHTML = "";

    CREATURES.forEach((creature, idx) => {
      const unlocked = unlockedSet.has(creature.id);
      const isFav = unlocked && activeMascotId === creature.id;
      const isSelected = unlocked && this.activeCardId === creature.id;
      const isRainbow = Boolean(creature.isRainbow);
      const bond = unlocked ? this._getCreatureBond(creature.id) : { level: 0, points: 0 };
      const bondClass = unlocked && bond.level > 0 ? ` is-bond-${Math.min(3, bond.level)}` : "";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `creature-card ${unlocked ? "unlocked" : "locked"}${isFav ? " is-favorite" : ""}${isRainbow ? " is-rainbow" : ""}${isSelected ? " is-active" : ""}${bondClass}`;
      if (btn.dataset) {
        btn.dataset.creatureId = creature.id;
        btn.dataset.bondLevel = String(bond.level);
      }
      btn.setAttribute(
        "aria-label",
        unlocked
          ? `${creature.hiraganaName}${bond.level > 0 ? ` なかよしレベル${bond.level}` : ""}${isFav ? "（ホームのあいぼう）" : ""}`
          : `みはっけん ルミ ${idx + 1}`
      );
      if (unlocked) {
        btn.setAttribute("aria-pressed", String(isSelected));
      }
      const miniHearts = formatBondMiniHearts(bond.level);
      btn.innerHTML = `
        ${isFav ? `<span class="creature-fav-badge" aria-hidden="true">🌟</span>` : ""}
        ${unlocked && bond.level >= 3 ? `<span class="creature-crown-badge" aria-hidden="true">👑</span>` : ""}
        ${renderCreatureSVG(creature, unlocked)}
        <span class="creature-card-name">${unlocked ? creature.hiraganaName : "？？？"}</span>
        ${unlocked ? `<span class="creature-bond-hearts-mini${bond.level === 0 ? " is-empty" : ""}" aria-hidden="true">${miniHearts}</span>` : ""}
        ${isSelected ? `<span class="collection-selected-badge" aria-hidden="true">✓</span>` : ""}
      `;

      if (unlocked) {
        this._cardMap.set(creature.id, btn);
        btn.addEventListener("click", () => {
          this.synth.unlock();
          const nextBond = this._petCreature(creature.id, 1);
          if (nextBond.leveledUp && typeof this.synth.playBondLevelUp === "function") {
            this.synth.playBondLevelUp(nextBond.level);
          } else {
            this.synth.playCreatureVoice(idx);
          }
          this._setActiveCard(creature.id);
          this._syncCardBondUI(btn, creature, nextBond);
          this._triggerCardCheer(btn, creature);
          spawnPetHeartBurst(btn, {
            level: nextBond.level,
            muted: this.synth.isMuted(),
            leveledUp: nextBond.leveledUp
          });
        });
      } else {
        btn.addEventListener("click", () => {
          this.synth?.unlock?.();
          this.synth?.playTap?.();
          btn.classList.remove("wiggle");
          void btn.offsetWidth;
          btn.classList.add("wiggle");
          this._showLockedCardHintBubble(btn, remaining, isRainbow);
          if (this.hintEl) {
            this.hintEl.textContent = isRainbow
              ? `🌈 まぼろしの ルミ！ あと ★${remaining}こで だれかに あえるよ！`
              : `🥚 あと ★${remaining}こ あつめると だれかに あえるよ！`;
          }
        });
      }

      this.gridEl.appendChild(btn);
    });

    this._syncActionBar();

    if (markSeen && badgeSummary && badgeSummary.newCount > 0 && typeof this.storage.markBadgesSeen === "function") {
      this.storage.markBadgesSeen();
    }
  }
}
