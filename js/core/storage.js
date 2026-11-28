/**
 * 永続化・プロファイル・コレクション進捗管理
 * backend（localStorage互換オブジェクト）をDI可能にしてユニットテストを容易にする。
 */
import { updateDDAState } from "./dda.js";

export const STORAGE_KEY = "lumihop_save_v1";
export const EGG_GOAL = 5;
export const GAME_IDS = ["starStep", "spinGate", "orbitCatch", "hiraganaBeat", "kanjiSlash", "readHop"];

export const PROFILES = [
  { id: "chick", emoji: "🐣", ageHint: "5さい", initialSkill: 1.5, color: "#fde047" },
  { id: "fox", emoji: "🦊", ageHint: "7さい", initialSkill: 4.5, color: "#fb923c" },
  { id: "cat", emoji: "🐱", ageHint: "じゆう", initialSkill: 2.5, color: "#c084fc" }
];

function createGameStats(initialSkill) {
  return {
    skill: initialSkill,
    plays: 0,
    hits: 0,
    misses: 0,
    streak: 0,
    missStreak: 0,
    avgReactionMs: 0,
    bestCombo: 0,
    history: [{ ts: Date.now(), skill: initialSkill, accuracy: 100 }]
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
    games
  };
}

export function createDefaultState() {
  const profiles = {};
  for (const p of PROFILES) {
    profiles[p.id] = createProfileData(p);
  }
  return {
    version: 1,
    activeProfileId: "chick",
    muted: true, // 移動中スマホを想定し初期状態は無音（ワンタップでON可能）
    profiles
  };
}

function mergeProfile(saved, meta) {
  const base = createProfileData(meta);
  if (!saved || typeof saved !== "object") return base;
  const games = {};
  for (const id of GAME_IDS) {
    const sg = saved.games?.[id];
    games[id] = {
      ...base.games[id],
      ...(sg && typeof sg === "object" ? sg : {}),
      history: Array.isArray(sg?.history) && sg.history.length > 0
        ? sg.history.slice(-24)
        : base.games[id].history
    };
  }
  return {
    ...base,
    stars: Math.max(0, Number(saved.stars ?? 0)),
    eggProgress: Math.max(0, Number(saved.eggProgress ?? 0)),
    creatures: Array.isArray(saved.creatures) ? [...new Set(saved.creatures)] : [],
    games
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
      const profiles = {};
      for (const meta of PROFILES) {
        profiles[meta.id] = mergeProfile(parsed.profiles?.[meta.id], meta);
      }
      const validActive = PROFILES.some((p) => p.id === parsed.activeProfileId)
        ? parsed.activeProfileId
        : fallback.activeProfileId;

      return {
        version: 1,
        activeProfileId: validActive,
        muted: typeof parsed.muted === "boolean" ? parsed.muted : true,
        profiles
      };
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
    const profile = this.getActiveProfile();
    if (!profile.games[gameId]) {
      const meta = PROFILES.find((p) => p.id === profile.id) || PROFILES[0];
      profile.games[gameId] = createGameStats(meta.initialSkill);
      this.save();
    }
    return profile.games[gameId];
  }

  setActiveProfile(profileId) {
    if (!this.state.profiles[profileId]) return this.getActiveProfile();
    this.state.activeProfileId = profileId;
    this.save();
    return this.getActiveProfile();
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
    const profile = this.getActiveProfile();
    const current = profile.games[gameId];
    if (!current) return null;

    const updated = updateDDAState(current, outcome);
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
    const g = profile.games[gameId];
    if (!g) return { hatchedCreatureId: null, starsEarned: 0 };

    const starsEarned = Math.max(1, Math.round(earnedStars));
    g.plays += 1;
    g.history = [
      ...g.history,
      { ts: Date.now(), skill: g.skill, accuracy: Math.round(accuracyPct) }
    ].slice(-24);

    profile.stars += starsEarned;
    profile.eggProgress += starsEarned;

    let hatchedCreatureId = null;
    if (profile.eggProgress >= EGG_GOAL) {
      profile.eggProgress = profile.eggProgress % EGG_GOAL;
      const locked = allCreatureIds.filter((id) => !profile.creatures.includes(id));
      if (locked.length > 0) {
        hatchedCreatureId = locked[Math.floor(rng() * locked.length)];
        profile.creatures.push(hatchedCreatureId);
      } else if (allCreatureIds.length > 0) {
        hatchedCreatureId = allCreatureIds[Math.floor(rng() * allCreatureIds.length)];
      }
    }

    this.save();
    return {
      hatchedCreatureId,
      isNewCreature: hatchedCreatureId ? profile.creatures.includes(hatchedCreatureId) : false,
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
