/**
 * 永続化・プロファイル・コレクション進捗管理
 * backend（localStorage互換オブジェクト）をDI可能にしてユニットテストを容易にする。
 */
import {
  updateDDAState,
  getGameDDAWeight,
  clamp,
  round2,
  SKILL_MIN,
  SKILL_MAX
} from "./dda.js";

export const STORAGE_KEY = "lumihop_save_v1";
export const CURRENT_SCHEMA_VERSION = 2;
export const EGG_GOAL = 5;
export const GAME_IDS = ["starStep", "spinGate", "orbitCatch", "hiraganaBeat", "kanjiSlash", "readHop", "numBeam"];
const MAX_HISTORY_LEN = 24;

export const PROFILES = [
  { id: "chick", emoji: "🐣", ageHint: "5さい", initialSkill: 1.5, color: "#fde047" },
  { id: "fox", emoji: "🦊", ageHint: "7さい", initialSkill: 4.5, color: "#fb923c" },
  { id: "cat", emoji: "🐱", ageHint: "じゆう", initialSkill: 2.5, color: "#c084fc" }
];

export function toFiniteNumber(value, fallback = 0) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0) return fallback;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

export function toNonNegInt(value, fallback = 0) {
  const safeFallback = Number.isFinite(fallback) ? Math.max(0, Math.round(fallback)) : 0;
  const n = toFiniteNumber(value, safeFallback);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : safeFallback;
}

export function sanitizeHistory(rawHistory, fallbackSkill = 1.5) {
  const safeSkill = round2(clamp(toFiniteNumber(fallbackSkill, 1.5), SKILL_MIN, SKILL_MAX));
  const now = Date.now();
  if (!Array.isArray(rawHistory)) {
    return [{ ts: now, skill: safeSkill, accuracy: 100 }];
  }
  const cleaned = [];
  for (const entry of rawHistory) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const tsRaw = toFiniteNumber(entry.ts, now);
    const ts = tsRaw > 0 ? Math.round(tsRaw) : now;
    const skill = round2(clamp(toFiniteNumber(entry.skill, safeSkill), SKILL_MIN, SKILL_MAX));
    const accuracy = clamp(toNonNegInt(entry.accuracy, 100), 0, 100);
    cleaned.push({ ts, skill, accuracy });
  }
  if (cleaned.length === 0) {
    return [{ ts: now, skill: safeSkill, accuracy: 100 }];
  }
  return cleaned.slice(-MAX_HISTORY_LEN);
}

function createGameStats(initialSkill) {
  const safeSkill = round2(clamp(toFiniteNumber(initialSkill, 1.5), SKILL_MIN, SKILL_MAX));
  return {
    skill: safeSkill,
    plays: 0,
    hits: 0,
    misses: 0,
    streak: 0,
    missStreak: 0,
    avgReactionMs: 0,
    bestCombo: 0,
    history: [{ ts: Date.now(), skill: safeSkill, accuracy: 100 }]
  };
}

export function sanitizeGameStats(rawStats, initialSkill = 1.5) {
  const safeInitial = round2(clamp(toFiniteNumber(initialSkill, 1.5), SKILL_MIN, SKILL_MAX));
  if (!rawStats || typeof rawStats !== "object" || Array.isArray(rawStats)) {
    return createGameStats(safeInitial);
  }
  const skill = round2(clamp(toFiniteNumber(rawStats.skill, safeInitial), SKILL_MIN, SKILL_MAX));
  return {
    skill,
    plays: toNonNegInt(rawStats.plays, 0),
    hits: toNonNegInt(rawStats.hits, 0),
    misses: toNonNegInt(rawStats.misses, 0),
    streak: toNonNegInt(rawStats.streak, 0),
    missStreak: toNonNegInt(rawStats.missStreak, 0),
    avgReactionMs: toNonNegInt(rawStats.avgReactionMs, 0),
    bestCombo: toNonNegInt(rawStats.bestCombo, 0),
    history: sanitizeHistory(rawStats.history, skill)
  };
}

export function createProfileData(profileMeta) {
  const games = {};
  for (const id of GAME_IDS) {
    games[id] = createGameStats(profileMeta.initialSkill);
  }
  return {
    id: profileMeta.id,
    stars: 0,
    eggProgress: 0,
    creatures: [],
    favoriteCreatureId: null,
    games
  };
}

export function sanitizeProfile(saved, meta) {
  const base = createProfileData(meta);
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return base;

  const rawGames = saved.games && typeof saved.games === "object" && !Array.isArray(saved.games)
    ? saved.games
    : {};
  const games = {};
  for (const id of GAME_IDS) {
    games[id] = sanitizeGameStats(rawGames[id], meta.initialSkill);
  }

  const creatures = Array.isArray(saved.creatures)
    ? [...new Set(saved.creatures.filter((id) => typeof id === "string" && id.length > 0))]
    : [];
  const favoriteCreatureId = typeof saved.favoriteCreatureId === "string" && creatures.includes(saved.favoriteCreatureId)
    ? saved.favoriteCreatureId
    : null;

  return {
    id: meta.id,
    stars: toNonNegInt(saved.stars, 0),
    eggProgress: toNonNegInt(saved.eggProgress, 0) % EGG_GOAL,
    creatures,
    favoriteCreatureId,
    games
  };
}

export function createDefaultState() {
  const profiles = {};
  for (const p of PROFILES) {
    profiles[p.id] = createProfileData(p);
  }
  return {
    version: CURRENT_SCHEMA_VERSION,
    activeProfileId: "chick",
    muted: true, // 移動中スマホを想定し初期状態は無音（ワンタップでON可能）
    profiles
  };
}

export function migrateSaveData(parsed) {
  const fallback = createDefaultState();
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return fallback;
  }

  // v0 (version欠損) / v1 (一部ゲーム・favoriteCreatureId欠損) → v2 へ透過移行
  const rawProfiles = parsed.profiles && typeof parsed.profiles === "object" && !Array.isArray(parsed.profiles)
    ? parsed.profiles
    : {};
  const profiles = {};
  for (const meta of PROFILES) {
    profiles[meta.id] = sanitizeProfile(rawProfiles[meta.id], meta);
  }

  const validActive = typeof parsed.activeProfileId === "string" && PROFILES.some((p) => p.id === parsed.activeProfileId)
    ? parsed.activeProfileId
    : fallback.activeProfileId;

  return {
    version: CURRENT_SCHEMA_VERSION,
    activeProfileId: validActive,
    muted: typeof parsed.muted === "boolean" ? parsed.muted : true,
    profiles
  };
}

export class StorageManager {
  constructor(backend = null) {
    this.backend = backend || (typeof globalThis !== "undefined" && globalThis.localStorage) || null;
    this.state = this.load();
  }

  load() {
    const fallback = createDefaultState();
    if (!this.backend) return fallback;
    try {
      const raw = this.backend.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return migrateSaveData(parsed);
    } catch (_) {
      return fallback;
    }
  }

  save() {
    if (!this.backend) return;
    try {
      this.backend.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch (_) {
      // プライベートブラウジング等の容量制限時はメモリ上のみで継続
    }
  }

  getActiveProfile() {
    return this.state.profiles[this.state.activeProfileId];
  }

  getGameStats(gameId) {
    if (!GAME_IDS.includes(gameId)) return null;
    const profile = this.getActiveProfile();
    if (!profile.games[gameId]) {
      const meta = PROFILES.find((p) => p.id === profile.id) || PROFILES[0];
      profile.games[gameId] = createGameStats(meta.initialSkill);
      this.save();
    }
    return profile.games[gameId];
  }

  /**
   * セッション開始時に missStreak の持ち越しを防ぐためリセットする。
   */
  resetSessionMissStreak(gameId = null) {
    const profile = this.getActiveProfile();
    if (gameId !== null && gameId !== undefined) {
      if (!GAME_IDS.includes(gameId)) return null;
      const stats = this.getGameStats(gameId);
      if (stats.missStreak !== 0) {
        stats.missStreak = 0;
        this.save();
      }
      return stats;
    }

    let changed = false;
    for (const id of GAME_IDS) {
      if (profile.games[id] && profile.games[id].missStreak !== 0) {
        profile.games[id].missStreak = 0;
        changed = true;
      }
    }
    if (changed) this.save();
    return profile;
  }

  setActiveProfile(profileId) {
    if (!this.state.profiles[profileId]) return this.getActiveProfile();
    this.state.activeProfileId = profileId;
    this.save();
    return this.getActiveProfile();
  }

  setFavoriteCreature(creatureId) {
    const profile = this.getActiveProfile();
    if (typeof creatureId !== "string" || !profile.creatures.includes(creatureId)) {
      return profile.favoriteCreatureId;
    }
    profile.favoriteCreatureId = creatureId;
    this.save();
    return profile.favoriteCreatureId;
  }

  setMuted(muted) {
    this.state.muted = Boolean(muted);
    this.save();
  }

  isMuted() {
    return this.state.muted;
  }

  /**
   * 1イベント（1成功/1ミス）ごとにDDAをリアルタイム更新して保存する。
   */
  recordAttempt(gameId, outcome) {
    if (!GAME_IDS.includes(gameId)) return null;
    const profile = this.getActiveProfile();
    const meta = PROFILES.find((p) => p.id === profile.id) || PROFILES[0];
    const current = sanitizeGameStats(profile.games[gameId], meta.initialSkill);

    const safeOutcome = outcome && typeof outcome === "object" ? outcome : {};
    const defaultWeight = getGameDDAWeight(gameId);
    const rawWeight = toFiniteNumber(safeOutcome.weight, defaultWeight);
    const weight = rawWeight > 0 ? rawWeight : defaultWeight;

    const updated = updateDDAState(current, {
      ...safeOutcome,
      success: Boolean(safeOutcome.success),
      weight
    });

    profile.games[gameId] = {
      ...current,
      skill: updated.skill,
      streak: updated.streak,
      missStreak: updated.missStreak,
      hits: updated.hits,
      misses: updated.misses,
      avgReactionMs: updated.avgReactionMs,
      bestCombo: updated.bestCombo
    };
    this.save();
    return updated;
  }

  /**
   * 1セッション（1プレイ）終了時の報酬（星・たまご孵化・成長履歴）を記録する。
   */
  recordSessionComplete(gameId, earnedStars, accuracyPct, allCreatureIds, rng = Math.random) {
    const profile = this.getActiveProfile();
    if (!GAME_IDS.includes(gameId)) {
      return {
        hatchedCreatureId: null,
        isNewCreature: false,
        starsEarned: 0,
        eggProgress: toNonNegInt(profile.eggProgress, 0) % EGG_GOAL,
        totalStars: toNonNegInt(profile.stars, 0)
      };
    }

    const meta = PROFILES.find((p) => p.id === profile.id) || PROFILES[0];
    const g = sanitizeGameStats(profile.games[gameId], meta.initialSkill);
    profile.games[gameId] = g;

    const starsEarned = Math.max(1, Math.min(99, Math.round(toFiniteNumber(earnedStars, 1))));
    const safeAccuracy = clamp(Math.round(toFiniteNumber(accuracyPct, 100)), 0, 100);

    g.plays += 1;
    g.history = sanitizeHistory(
      [...g.history, { ts: Date.now(), skill: g.skill, accuracy: safeAccuracy }],
      g.skill
    );

    profile.stars = toNonNegInt(profile.stars, 0) + starsEarned;
    const totalEgg = (toNonNegInt(profile.eggProgress, 0) % EGG_GOAL) + starsEarned;
    profile.eggProgress = totalEgg % EGG_GOAL;

    const creaturePool = Array.isArray(allCreatureIds)
      ? allCreatureIds.filter((id) => typeof id === "string" && id.length > 0)
      : [];
    const safeRng = typeof rng === "function" ? rng : Math.random;

    let hatchedCreatureId = null;
    let isNewCreature = false;
    const hatchCount = Math.min(20, Math.floor(totalEgg / EGG_GOAL));
    for (let h = 0; h < hatchCount; h++) {
      const locked = creaturePool.filter((id) => !profile.creatures.includes(id));
      const rVal = clamp(toFiniteNumber(safeRng(), 0), 0, 0.999999);
      if (locked.length > 0) {
        hatchedCreatureId = locked[Math.floor(rVal * locked.length)];
        profile.creatures.push(hatchedCreatureId);
        isNewCreature = true;
      } else if (creaturePool.length > 0) {
        hatchedCreatureId = creaturePool[Math.floor(rVal * creaturePool.length)];
      }
    }

    this.save();
    return {
      hatchedCreatureId,
      isNewCreature,
      starsEarned,
      eggProgress: profile.eggProgress,
      totalStars: profile.stars
    };
  }

  resetActiveProfile() {
    const meta = PROFILES.find((p) => p.id === this.state.activeProfileId) || PROFILES[0];
    this.state.profiles[meta.id] = createProfileData(meta);
    this.save();
    return this.getActiveProfile();
  }
}
