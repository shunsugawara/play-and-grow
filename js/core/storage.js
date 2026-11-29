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
import { CREATURE_IDS } from "./creatures.js";

const VALID_CREATURE_IDS = new Set(CREATURE_IDS);
const MAX_CREATURE_COUNT = CREATURE_IDS.length;
const MAX_CLOCK_SKEW_DAYS = 14;

export const STORAGE_KEY = "lumihop_save_v1";
export const CURRENT_SCHEMA_VERSION = 5;
export const EGG_GOAL = 5;
export const PLAY_LIMIT_OPTIONS = Object.freeze([0, 10, 15]);
export const MAX_PLAY_ELAPSED_STEP_MS = 5000;
export const MAX_DAILY_ELAPSED_MS = 24 * 60 * 60 * 1000;
export const MAX_EXTRA_MINUTES_TODAY = 180;
export const BOND_LEVEL_THRESHOLDS = Object.freeze([0, 3, 10, 20]);
export const BOND_DUPLICATE_HATCH_POINTS = 5;
const FORBIDDEN_BOND_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const BADGE_DEFINITIONS = Object.freeze([
  Object.freeze({
    id: "stars_10",
    axis: "stars",
    target: 10,
    title: "きらぼし るーきー",
    hint: "ほしを 10こ あつめよう",
    tier: 1
  }),
  Object.freeze({
    id: "stars_30",
    axis: "stars",
    target: 30,
    title: "ほしあつめ ひーろー",
    hint: "ほしを 30こ あつめよう",
    tier: 2
  }),
  Object.freeze({
    id: "stars_100",
    axis: "stars",
    target: 100,
    title: "ぎんがの すたーおう",
    hint: "ほしを 100こ あつめよう",
    tier: 3
  }),
  Object.freeze({
    id: "combo_3",
    axis: "combo",
    target: 3,
    title: "3れんぞく ぴょん！",
    hint: "3れんぞく こんぼを だそう",
    tier: 1
  }),
  Object.freeze({
    id: "combo_8",
    axis: "combo",
    target: 8,
    title: "8こんぼ めいじん",
    hint: "8れんぞく こんぼを だそう",
    tier: 2
  }),
  Object.freeze({
    id: "creatures_1",
    axis: "creatures",
    target: 1,
    title: "はじめての なかま",
    hint: "るみを 1たい みつけよう",
    tier: 1
  }),
  Object.freeze({
    id: "creatures_8",
    axis: "creatures",
    target: 8,
    title: "るみとも 8たい",
    hint: "るみを 8たい みつけよう",
    tier: 2
  }),
  Object.freeze({
    id: "creatures_24",
    axis: "creatures",
    target: 24,
    title: "ずかん こんぷりーと！",
    hint: "るみを 24たい ぜんぶ みつけよう",
    tier: 3
  })
]);

const BADGE_BY_ID = new Map(BADGE_DEFINITIONS.map((b) => [b.id, b]));
const VALID_BADGE_IDS = new Set(BADGE_DEFINITIONS.map((b) => b.id));
const MAX_NEW_BADGE_IDS = BADGE_DEFINITIONS.length;
export const GAME_IDS = ["starStep", "spinGate", "orbitCatch", "hiraganaBeat", "kanjiSlash", "readHop", "numBeam"];
export const DAILY_MISSION_COUNT = 3;
export const DAILY_BONUS_STARS = 3;
export const STREAK_STAMP_CYCLE = 7;
export const MISSION_TYPES = ["play", "stars", "combo"];
const MAX_HISTORY_LEN = 24;
const MAX_RECENT_DATES = 14;
const MS_PER_DAY = 86400000;
const WEEKDAY_LABELS_JA = Object.freeze(["日", "月", "火", "水", "木", "金", "土"]);

export const GAME_CATEGORIES = Object.freeze({
  cognitive: ["starStep", "spinGate", "orbitCatch"],
  literacy: ["hiraganaBeat", "kanjiSlash", "readHop"],
  math: ["numBeam"]
});

const GAME_TO_CATEGORY = Object.freeze(
  Object.entries(GAME_CATEGORIES).reduce((acc, [category, ids]) => {
    for (const id of ids) acc[id] = category;
    return acc;
  }, {})
);

export const PROFILES = [
  { id: "chick", emoji: "🐣", ageHint: "5さい", initialSkill: 1.5, color: "#fde047" },
  { id: "fox", emoji: "🦊", ageHint: "7さい", initialSkill: 4.5, color: "#fb923c" },
  { id: "cat", emoji: "🐱", ageHint: "じゆう", initialSkill: 2.5, color: "#c084fc" }
];

/**
 * 厳密な YYYY-MM-DD カレンダー日付文字列かを検証する。
 */
export function isValidDateKey(value) {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCFullYear(year);
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

/**
 * ローカルタイム基準で YYYY-MM-DD を返す。不正入力時は fallback（既定 null）を返す。
 */
export function toDateKey(input = new Date(), fallback = null) {
  if (typeof input === "string") {
    return isValidDateKey(input) ? input : fallback;
  }
  if (!(input instanceof Date) || Number.isNaN(input.getTime())) {
    return fallback;
  }
  const year = input.getFullYear();
  const month = input.getMonth() + 1;
  const day = input.getDate();
  if (year < 1 || year > 9999) return fallback;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseDateKeyUTC(dateKey) {
  if (!isValidDateKey(dateKey)) return null;
  const [y, m, d] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  utc.setUTCFullYear(y);
  return utc.getTime();
}

function resolveDateKey(dateKey) {
  return isValidDateKey(dateKey) ? dateKey : (toDateKey(dateKey) || toDateKey());
}

/**
 * 2つの YYYY-MM-DD キーのカレンダー日数差（toKey - fromKey）を返す。DST・TZズレなし。
 */
export function diffDateKeys(fromKey, toKey) {
  const fromMs = parseDateKeyUTC(fromKey);
  const toMs = parseDateKeyUTC(toKey);
  if (fromMs === null || toMs === null) return null;
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

/**
 * (dateKey, profileId) から決定論的な32bit符号なし整数シードを生成する（FNV-1a）。
 */
export function hashDateProfileSeed(dateKey, profileId) {
  const safeDate = isValidDateKey(dateKey) ? dateKey : "1970-01-01";
  const safeProfile = typeof profileId === "string" && profileId.length > 0 ? profileId : "chick";
  const text = `${safeDate}:${safeProfile}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function createSeededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getGameCategory(gameId) {
  return GAME_TO_CATEGORY[gameId] || null;
}

function formatMissionLabel(type, target) {
  if (type === "stars") return `⭐${target}こ あつめよう`;
  if (type === "combo") return `🔥${target}コンボ だそう`;
  return `${target}かい あそぼう`;
}

function pickWeightedItem(candidates, weightFn, rng) {
  if (candidates.length === 0) return null;
  const weights = candidates.map((item) => Math.max(0.01, weightFn(item)));
  const total = weights.reduce((sum, w) => sum + w, 0);
  let r = rng() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

function getMissionGameWeight(gameId, profileId, gamesMap) {
  if (profileId === "chick") {
    if (gameId === "kanjiSlash") {
      const skill = toFiniteNumber(gamesMap?.kanjiSlash?.skill, 1.5);
      return skill >= 3.5 ? 0.35 : 0.12;
    }
    if (gameId === "readHop") return 0.9;
    if (gameId === "hiraganaBeat") return 1.15;
    if (gameId === "starStep") return 1.1;
    return 1.0;
  }
  if (profileId === "fox") {
    if (gameId === "kanjiSlash") return 1.25;
    if (gameId === "readHop") return 1.2;
    if (gameId === "numBeam") return 1.15;
    if (gameId === "hiraganaBeat") return 0.75;
    return 1.0;
  }
  return 1.0;
}

function getProfileMissionSpecs(profileId, rng) {
  if (profileId === "chick") {
    return [
      { type: "play", target: 1 },
      { type: "stars", target: 2 },
      { type: "combo", target: 2 }
    ];
  }
  if (profileId === "fox") {
    return [
      { type: "stars", target: 3 },
      { type: "combo", target: rng() < 0.5 ? 3 : 4 },
      rng() < 0.45 ? { type: "stars", target: 2 } : { type: "play", target: 1 }
    ];
  }
  return [
    { type: "play", target: 1 },
    { type: "stars", target: rng() < 0.5 ? 2 : 3 },
    { type: "combo", target: 3 }
  ];
}

function shuffleWithRng(list, rng) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * (dateKey, profileId) から重複なし3ゲーム・複数カテゴリ分散・年齢配分済みのデイリーミッションを生成する。
 */
export function generateDailyMissions(dateKey, profileId = "chick", gamesMap = null) {
  const safeDateKey = resolveDateKey(dateKey);
  const safeProfileId = PROFILES.some((p) => p.id === profileId) ? profileId : "chick";
  const rng = createSeededRng(hashDateProfileSeed(safeDateKey, safeProfileId));

  const firstCog = pickWeightedItem(
    GAME_CATEGORIES.cognitive,
    (id) => getMissionGameWeight(id, safeProfileId, gamesMap),
    rng
  );
  const firstLit = pickWeightedItem(
    GAME_CATEGORIES.literacy,
    (id) => getMissionGameWeight(id, safeProfileId, gamesMap),
    rng
  );
  const remaining = GAME_IDS.filter((id) => id !== firstCog && id !== firstLit);
  const thirdGame = pickWeightedItem(
    remaining,
    (id) => {
      const base = getMissionGameWeight(id, safeProfileId, gamesMap);
      return id === "numBeam" ? base * 1.8 : base;
    },
    rng
  );

  const selectedGames = shuffleWithRng([firstCog, firstLit, thirdGame], rng);
  const specs = shuffleWithRng(getProfileMissionSpecs(safeProfileId, rng), rng);

  return selectedGames.map((gameId, idx) => {
    const spec = specs[idx];
    return {
      id: `${safeDateKey}:${gameId}:${spec.type}`,
      gameId,
      category: getGameCategory(gameId),
      type: spec.type,
      target: spec.target,
      progress: 0,
      completed: false,
      label: formatMissionLabel(spec.type, spec.target)
    };
  });
}

function createDailyState(dateKey, profileId = "chick", gamesMap = null) {
  const safeDateKey = resolveDateKey(dateKey);
  return {
    dateKey: safeDateKey,
    missions: generateDailyMissions(safeDateKey, profileId, gamesMap),
    bonusClaimed: false
  };
}

function createDefaultStreakState() {
  return {
    current: 0,
    best: 0,
    totalDays: 0,
    lastPlayDate: null,
    crowns: 0,
    recentDates: [],
    dailyLogs: {}
  };
}

function sanitizeDailyLogEntry(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const plays = toNonNegInt(raw.plays, 0);
  const stars = toNonNegInt(raw.stars, 0);
  const accCount = toNonNegInt(raw.accCount, 0);
  const accSum = accCount > 0 ? clamp(toNonNegInt(raw.accSum, 0), 0, accCount * 100) : 0;
  const crown = Boolean(raw.crown);
  if (plays === 0 && stars === 0 && accCount === 0 && !crown) return null;
  return {
    plays: Math.max(1, plays),
    stars,
    accSum,
    accCount,
    crown
  };
}

function isWithinRecentWindow(dateKey, anchorDateKey) {
  if (!anchorDateKey) return true;
  const diff = diffDateKeys(dateKey, anchorDateKey);
  return diff !== null && diff >= 0 && diff < MAX_RECENT_DATES;
}

function sanitizeMissionEntry(raw, dateKey) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  if (!GAME_IDS.includes(raw.gameId)) return null;
  if (!MISSION_TYPES.includes(raw.type)) return null;
  const rawTarget = toFiniteNumber(raw.target, NaN);
  if (!Number.isFinite(rawTarget) || rawTarget < 1) return null;
  const target = clamp(Math.round(rawTarget), 1, 99);
  const progress = clamp(toNonNegInt(raw.progress, 0), 0, target);
  const completed = progress >= target;
  const label = typeof raw.label === "string" && raw.label.trim().length > 0
    ? raw.label
    : formatMissionLabel(raw.type, target);
  const id = typeof raw.id === "string" && raw.id.length > 0
    ? raw.id
    : `${dateKey}:${raw.gameId}:${raw.type}`;

  return {
    id,
    gameId: raw.gameId,
    category: getGameCategory(raw.gameId),
    type: raw.type,
    target,
    progress,
    completed,
    label
  };
}

export function sanitizeDailyState(rawDaily, profileId = "chick", gamesMap = null, fallbackDateKey = toDateKey()) {
  const safeProfileId = PROFILES.some((p) => p.id === profileId) ? profileId : "chick";
  const safeFallback = resolveDateKey(fallbackDateKey);
  if (!rawDaily || typeof rawDaily !== "object" || Array.isArray(rawDaily)) {
    return createDailyState(safeFallback, safeProfileId, gamesMap);
  }
  if (!isValidDateKey(rawDaily.dateKey)) {
    return createDailyState(safeFallback, safeProfileId, gamesMap);
  }
  const dateKey = rawDaily.dateKey;
  if (!Array.isArray(rawDaily.missions) || rawDaily.missions.length !== DAILY_MISSION_COUNT) {
    return createDailyState(dateKey, safeProfileId, gamesMap);
  }

  const missions = [];
  const seenGames = new Set();
  for (const entry of rawDaily.missions) {
    const clean = sanitizeMissionEntry(entry, dateKey);
    if (!clean || seenGames.has(clean.gameId)) {
      return createDailyState(dateKey, safeProfileId, gamesMap);
    }
    seenGames.add(clean.gameId);
    missions.push(clean);
  }

  const allCompleted = missions.every((m) => m.completed);
  return {
    dateKey,
    missions,
    bonusClaimed: Boolean(rawDaily.bonusClaimed) && allCompleted
  };
}

export function sanitizeStreakState(rawStreak, referenceDateKey = null) {
  const fallback = createDefaultStreakState();
  if (!rawStreak || typeof rawStreak !== "object" || Array.isArray(rawStreak)) {
    return fallback;
  }

  const todayGuardKey = resolveDateKey(referenceDateKey);
  const isExcessiveFuture = (key) => {
    const futureDiff = diffDateKeys(todayGuardKey, key);
    return futureDiff !== null && futureDiff > MAX_CLOCK_SKEW_DAYS;
  };

  let lastPlayDate = isValidDateKey(rawStreak.lastPlayDate) && !isExcessiveFuture(rawStreak.lastPlayDate)
    ? rawStreak.lastPlayDate
    : null;
  let current = toNonNegInt(rawStreak.current, 0);
  let totalDays = toNonNegInt(rawStreak.totalDays, 0);
  let best = toNonNegInt(rawStreak.best, 0);
  const crowns = toNonNegInt(rawStreak.crowns, 0);

  const dateSet = new Set();
  if (Array.isArray(rawStreak.recentDates)) {
    for (const d of rawStreak.recentDates) {
      if (isValidDateKey(d) && !isExcessiveFuture(d)) dateSet.add(d);
    }
  }
  if (lastPlayDate !== null) {
    dateSet.add(lastPlayDate);
    current = Math.max(1, current);
    totalDays = Math.max(1, totalDays);
  } else if (dateSet.size > 0 && isValidDateKey(rawStreak.lastPlayDate)) {
    // 未来日付破損で lastPlayDate が隔離された場合は直近の有効日付へ再アンカー
    const sortedValid = [...dateSet].sort((a, b) => a.localeCompare(b));
    lastPlayDate = sortedValid[sortedValid.length - 1];
    current = 1;
    totalDays = Math.max(1, totalDays);
  } else {
    current = 0;
  }
  best = Math.max(best, current);

  const recentDates = [...dateSet]
    .sort((a, b) => a.localeCompare(b))
    .slice(-MAX_RECENT_DATES);

  const rawLogs = rawStreak.dailyLogs && typeof rawStreak.dailyLogs === "object" && !Array.isArray(rawStreak.dailyLogs)
    ? rawStreak.dailyLogs
    : {};
  const validLogEntries = new Map();
  for (const [k, rawEntry] of Object.entries(rawLogs)) {
    if (FORBIDDEN_BOND_KEYS.has(k) || !isValidDateKey(k) || isExcessiveFuture(k)) continue;
    const cleanEntry = sanitizeDailyLogEntry(rawEntry);
    if (cleanEntry) {
      validLogEntries.set(k, cleanEntry);
    }
  }

  const candidateDates = [...recentDates, ...validLogEntries.keys()];
  candidateDates.sort((a, b) => a.localeCompare(b));
  const anchorDateKey = isValidDateKey(referenceDateKey)
    ? referenceDateKey
    : (candidateDates.length > 0 ? candidateDates[candidateDates.length - 1] : null);

  for (const d of recentDates) {
    if (!validLogEntries.has(d)) {
      validLogEntries.set(d, { plays: 1, stars: 0, accSum: 0, accCount: 0, crown: false });
    }
  }

  const sortedLogKeys = [...validLogEntries.keys()]
    .filter((k) => isWithinRecentWindow(k, anchorDateKey))
    .sort((a, b) => a.localeCompare(b))
    .slice(-MAX_RECENT_DATES);

  const dailyLogs = {};
  for (const k of sortedLogKeys) {
    dailyLogs[k] = validLogEntries.get(k);
  }

  return {
    current,
    best,
    totalDays,
    lastPlayDate,
    crowns,
    recentDates,
    dailyLogs
  };
}

/**
 * 1プレイの成果でデイリーミッション進捗・全達成ボーナス・王冠獲得判定を純粋に算出する。
 */
export function applyDailySessionProgress(dailyState, session, profileId = "chick", dateKey = toDateKey(), gamesMap = null) {
  const safeDateKey = resolveDateKey(dateKey);
  const safeProfileId = PROFILES.some((p) => p.id === profileId) ? profileId : "chick";
  const baseDaily = dailyState && dailyState.dateKey === safeDateKey
    ? sanitizeDailyState(dailyState, safeProfileId, gamesMap, safeDateKey)
    : createDailyState(safeDateKey, safeProfileId, gamesMap);

  const safeSession = session && typeof session === "object" ? session : {};
  const gameId = safeSession.gameId;
  if (!GAME_IDS.includes(gameId)) {
    const allCompleted = baseDaily.missions.length > 0 && baseDaily.missions.every((m) => m.completed);
    return {
      daily: baseDaily,
      updatedMissions: [],
      newlyCompletedMissions: [],
      allCompleted,
      bonusAwarded: false,
      bonusStars: 0,
      crownAwarded: false
    };
  }

  const safeStars = toNonNegInt(safeSession.starsEarned, 0);
  const safeBestCombo = toNonNegInt(safeSession.bestCombo, 0);
  const updatedMissions = [];
  const newlyCompletedMissions = [];

  const nextMissions = baseDaily.missions.map((mission) => {
    if (mission.gameId !== gameId) return { ...mission };

    let nextProgress = mission.progress;
    if (mission.type === "play") {
      nextProgress = Math.min(mission.target, mission.progress + 1);
    } else if (mission.type === "stars") {
      nextProgress = Math.min(mission.target, mission.progress + safeStars);
    } else if (mission.type === "combo") {
      nextProgress = Math.min(mission.target, Math.max(mission.progress, safeBestCombo));
    }

    const completed = nextProgress >= mission.target;
    const updated = { ...mission, progress: nextProgress, completed };
    updatedMissions.push(updated);
    if (!mission.completed && completed) {
      newlyCompletedMissions.push(updated);
    }
    return updated;
  });

  const allCompleted = nextMissions.length > 0 && nextMissions.every((m) => m.completed);
  const bonusAwarded = allCompleted && !baseDaily.bonusClaimed;
  const bonusStars = bonusAwarded ? DAILY_BONUS_STARS : 0;
  const crownAwarded = bonusAwarded;

  return {
    daily: {
      dateKey: baseDaily.dateKey,
      missions: nextMissions,
      bonusClaimed: baseDaily.bonusClaimed || bonusAwarded
    },
    updatedMissions,
    newlyCompletedMissions,
    allCompleted,
    bonusAwarded,
    bonusStars,
    crownAwarded
  };
}

/**
 * 連続プレイ日数・途切れない通算7日スタンプ用totalDays・時刻逆行耐性を純粋更新する。
 */
export function updateStreakState(streakState, dateKey = toDateKey()) {
  const rawLastPlayDate = isValidDateKey(streakState?.lastPlayDate) ? streakState.lastPlayDate : null;
  const rawDiff = rawLastPlayDate && isValidDateKey(dateKey)
    ? diffDateKeys(rawLastPlayDate, dateKey)
    : null;
  const wasFutureCorrupted = rawDiff !== null && rawDiff < -MAX_CLOCK_SKEW_DAYS;

  const prev = sanitizeStreakState(streakState, dateKey);
  if (!isValidDateKey(dateKey)) {
    return { streak: prev, changed: false, reason: "invalid_date" };
  }

  if (prev.lastPlayDate === null) {
    const recentDates = [...new Set([...prev.recentDates, dateKey])]
      .sort((a, b) => a.localeCompare(b))
      .slice(-MAX_RECENT_DATES);
    // prev.recentDates のみを渡して dateKey の仮 dailyLog(plays:1) を先行生成しない
    const pruned = sanitizeStreakState({ ...prev, recentDates: prev.recentDates }, dateKey);
    const out = {
      streak: {
        current: 1,
        best: Math.max(prev.best, 1),
        totalDays: prev.totalDays + 1,
        lastPlayDate: dateKey,
        crowns: prev.crowns,
        recentDates,
        dailyLogs: pruned.dailyLogs
      },
      changed: true,
      reason: wasFutureCorrupted ? "reanchored" : "first_play"
    };
    if (wasFutureCorrupted) {
      out.repaired = true;
      out.warning = "future_date_reanchored";
    }
    return out;
  }

  const diff = diffDateKeys(prev.lastPlayDate, dateKey);
  if (diff === null) {
    return { streak: prev, changed: false, reason: "clock_skew" };
  }
  if (diff < 0) {
    // 小幅な時刻逆戻りは保護し、閾値超過の未来日付破損は警告付きで現在日へ再アンカー修復
    if (diff >= -MAX_CLOCK_SKEW_DAYS) {
      return { streak: prev, changed: false, reason: "clock_skew" };
    }
    const validPastDates = prev.recentDates.filter((d) => {
      const dDiff = diffDateKeys(d, dateKey);
      return dDiff !== null && dDiff > 0;
    });
    const recentDates = [...new Set([...validPastDates, dateKey])]
      .sort((a, b) => a.localeCompare(b))
      .slice(-MAX_RECENT_DATES);
    const cleanedPastLogs = {};
    for (const [k, v] of Object.entries(prev.dailyLogs || {})) {
      const kDiff = diffDateKeys(k, dateKey);
      if (kDiff !== null && kDiff >= 0) cleanedPastLogs[k] = v;
    }
    const pruned = sanitizeStreakState(
      { ...prev, lastPlayDate: dateKey, recentDates: validPastDates, dailyLogs: cleanedPastLogs },
      dateKey
    );
    return {
      streak: {
        current: 1,
        best: Math.max(prev.best, 1),
        totalDays: prev.totalDays + 1,
        lastPlayDate: dateKey,
        crowns: prev.crowns,
        recentDates,
        dailyLogs: pruned.dailyLogs
      },
      changed: true,
      repaired: true,
      warning: "future_date_reanchored",
      reason: "reanchored"
    };
  }
  if (diff === 0) {
    return { streak: prev, changed: false, reason: "same_day" };
  }

  const nextCurrent = diff === 1 ? prev.current + 1 : 1;
  const nextBest = Math.max(prev.best, nextCurrent);
  const recentDates = [...new Set([...prev.recentDates, dateKey])]
    .sort((a, b) => a.localeCompare(b))
    .slice(-MAX_RECENT_DATES);
  const pruned = sanitizeStreakState({ ...prev, recentDates: prev.recentDates }, dateKey);

  return {
    streak: {
      current: nextCurrent,
      best: nextBest,
      totalDays: prev.totalDays + 1,
      lastPlayDate: dateKey,
      crowns: prev.crowns,
      recentDates,
      dailyLogs: pruned.dailyLogs
    },
    changed: true,
    reason: diff === 1 ? "continued" : "reset"
  };
}

/**
 * 基準日を含む直近7暦日（6日前〜当日）の学習スタンプカレンダーと習慣集計を純粋生成する。
 */
export function getWeeklyStampCalendar(profileOrStreak, baseDateKey = toDateKey()) {
  const safeBaseDateKey = resolveDateKey(baseDateKey);
  const rawStreak = (
    profileOrStreak &&
    typeof profileOrStreak === "object" &&
    !Array.isArray(profileOrStreak) &&
    ("streak" in profileOrStreak || "games" in profileOrStreak)
  )
    ? profileOrStreak.streak
    : profileOrStreak;

  const streak = sanitizeStreakState(rawStreak);
  const dailyBonusToday = Boolean(
    profileOrStreak &&
    typeof profileOrStreak === "object" &&
    !Array.isArray(profileOrStreak) &&
    profileOrStreak.daily?.dateKey === safeBaseDateKey &&
    profileOrStreak.daily?.bonusClaimed
  );

  const baseMs = parseDateKeyUTC(safeBaseDateKey);
  const recentSet = new Set(streak.recentDates);
  const days = [];
  let activeDays = 0;
  let totalPlays = 0;
  let totalStars = 0;

  for (let offset = -(STREAK_STAMP_CYCLE - 1); offset <= 0; offset++) {
    const d = new Date(baseMs + offset * MS_PER_DAY);
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const dayNum = d.getUTCDate();
    const dateKey = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
    const weekdayLabel = WEEKDAY_LABELS_JA[d.getUTCDay()];
    const isToday = offset === 0;

    const log = Object.prototype.hasOwnProperty.call(streak.dailyLogs, dateKey)
      ? streak.dailyLogs[dateKey]
      : null;
    const plays = log ? log.plays : (recentSet.has(dateKey) ? 1 : 0);
    const stamped = plays > 0;
    const stars = log ? log.stars : 0;
    const avgAccuracy = log && log.accCount > 0
      ? clamp(Math.round(log.accSum / log.accCount), 0, 100)
      : null;
    const crown = Boolean(log?.crown) || (isToday && dailyBonusToday && stamped);

    if (stamped) activeDays += 1;
    totalPlays += plays;
    totalStars += stars;

    days.push({
      dateKey,
      weekdayLabel,
      dayNum,
      isToday,
      stamped,
      plays,
      stars,
      avgAccuracy,
      crown
    });
  }

  const diff = streak.lastPlayDate ? diffDateKeys(streak.lastPlayDate, safeBaseDateKey) : null;
  const playedToday = diff === 0 || days[days.length - 1].stamped;
  let currentStreak = 0;
  if (streak.lastPlayDate !== null) {
    currentStreak = diff !== null && diff >= 2 ? 0 : streak.current;
  }
  const stampProgress = streak.totalDays === 0
    ? 0
    : ((streak.totalDays - 1) % STREAK_STAMP_CYCLE) + 1;

  return {
    baseDateKey: safeBaseDateKey,
    days,
    activeDays,
    totalPlays,
    totalStars,
    currentStreak,
    bestStreak: streak.best,
    totalDays: streak.totalDays,
    crowns: streak.crowns,
    stampProgress,
    stampCycle: STREAK_STAMP_CYCLE,
    playedToday
  };
}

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

export function getBondLevel(points) {
  const safePoints = toNonNegInt(points, 0);
  if (safePoints >= BOND_LEVEL_THRESHOLDS[3]) return 3;
  if (safePoints >= BOND_LEVEL_THRESHOLDS[2]) return 2;
  if (safePoints >= BOND_LEVEL_THRESHOLDS[1]) return 1;
  return 0;
}

export function getBondSummary(points) {
  const safePoints = toNonNegInt(points, 0);
  const level = getBondLevel(safePoints);
  const maxLevel = BOND_LEVEL_THRESHOLDS.length - 1;
  const isMax = level >= maxLevel;
  const currentFloor = BOND_LEVEL_THRESHOLDS[level];
  const nextThreshold = isMax ? null : BOND_LEVEL_THRESHOLDS[level + 1];
  const remainingToNext = isMax ? 0 : Math.max(0, nextThreshold - safePoints);
  const span = isMax ? 1 : Math.max(1, nextThreshold - currentFloor);
  const progressRatio = isMax ? 1 : clamp((safePoints - currentFloor) / span, 0, 1);
  return {
    points: safePoints,
    level,
    maxLevel,
    isMax,
    currentFloor,
    nextThreshold,
    remainingToNext,
    progressRatio,
    progressPct: Math.round(progressRatio * 100)
  };
}

export function sanitizeCreatureBonds(rawBonds, unlockedCreatures = []) {
  const unlockedSet = new Set(
    Array.isArray(unlockedCreatures)
      ? unlockedCreatures.filter((id) => typeof id === "string" && id.length > 0 && !FORBIDDEN_BOND_KEYS.has(id) && VALID_CREATURE_IDS.has(id))
      : []
  );
  const clean = {};
  if (!rawBonds || typeof rawBonds !== "object" || Array.isArray(rawBonds)) {
    return clean;
  }
  for (const [id, rawVal] of Object.entries(rawBonds)) {
    if (FORBIDDEN_BOND_KEYS.has(id) || !unlockedSet.has(id)) continue;
    if (typeof rawVal !== "number" || !Number.isFinite(rawVal) || !Number.isInteger(rawVal) || rawVal <= 0) {
      continue;
    }
    clean[id] = Math.min(999999, rawVal);
  }
  return clean;
}

function createDefaultBadgesState() {
  return {
    unlocked: [],
    newIds: [],
    equippedId: null
  };
}

/**
 * 全ゲーム横断の最大連続コンボ数を算出する純粋関数。
 */
export function getProfileMaxBestCombo(profile) {
  const rawGames = profile && typeof profile === "object" && !Array.isArray(profile) && profile.games && typeof profile.games === "object" && !Array.isArray(profile.games)
    ? profile.games
    : null;
  if (!rawGames) return 0;
  let maxCombo = 0;
  for (const id of GAME_IDS) {
    const val = toNonNegInt(rawGames[id]?.bestCombo, 0);
    if (val > maxCombo) maxCombo = val;
  }
  return maxCombo;
}

/**
 * 累計スター・最大連続コンボ・図鑑収集数の3軸から全8種バッジの進捗と達成状態を評価する純粋関数。
 */
export function evaluateBadges(profile) {
  const stars = toNonNegInt(profile?.stars, 0);
  const maxBestCombo = getProfileMaxBestCombo(profile);
  const creaturesCount = Array.isArray(profile?.creatures)
    ? Math.min(MAX_CREATURE_COUNT, new Set(profile.creatures.filter((id) => typeof id === "string" && VALID_CREATURE_IDS.has(id))).size)
    : 0;

  const unlockedIds = [];
  const items = BADGE_DEFINITIONS.map((badge) => {
    const rawValue = badge.axis === "stars"
      ? stars
      : badge.axis === "combo"
        ? maxBestCombo
        : creaturesCount;
    const current = Math.max(0, rawValue);
    const unlocked = current >= badge.target;
    if (unlocked) unlockedIds.push(badge.id);
    const progress = Math.min(badge.target, current);
    const remaining = Math.max(0, badge.target - current);
    const progressRatio = clamp(current / Math.max(1, badge.target), 0, 1);
    return {
      ...badge,
      current,
      progress,
      remaining,
      unlocked,
      progressRatio,
      progressPct: Math.round(progressRatio * 100)
    };
  });

  return {
    metrics: {
      stars,
      maxBestCombo,
      creatures: creaturesCount
    },
    unlockedIds,
    items
  };
}

function sanitizeBadgeIdList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const out = [];
  for (const id of rawList) {
    if (typeof id !== "string" || FORBIDDEN_BOND_KEYS.has(id) || !VALID_BADGE_IDS.has(id)) {
      continue;
    }
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/**
 * バッジ保存状態をサニタイズし、既存実績で既に条件達成済みのバッジを遡及アンロックする（遡及分は newIds に入れない）。
 */
export function sanitizeBadgesState(rawBadges, profile = null) {
  const evalResult = evaluateBadges(profile);
  const safeRaw = rawBadges && typeof rawBadges === "object" && !Array.isArray(rawBadges)
    ? rawBadges
    : null;

  const existingUnlocked = safeRaw ? sanitizeBadgeIdList(safeRaw.unlocked) : [];
  const unlockedSet = new Set(existingUnlocked);
  const unlocked = [...existingUnlocked];

  // 既に達成済みのバッジは遡及解放（newIds には追加しない）
  for (const id of evalResult.unlockedIds) {
    if (!unlockedSet.has(id)) {
      unlockedSet.add(id);
      unlocked.push(id);
    }
  }

  const rawNewIds = safeRaw ? sanitizeBadgeIdList(safeRaw.newIds) : [];
  const newIds = rawNewIds
    .filter((id) => unlockedSet.has(id))
    .slice(-MAX_NEW_BADGE_IDS);

  const rawEquipped = safeRaw?.equippedId;
  const equippedId = (
    typeof rawEquipped === "string" &&
    !FORBIDDEN_BOND_KEYS.has(rawEquipped) &&
    VALID_BADGE_IDS.has(rawEquipped) &&
    unlockedSet.has(rawEquipped)
  )
    ? rawEquipped
    : null;

  return {
    unlocked,
    newIds,
    equippedId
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
    creatureBonds: {},
    favoriteCreatureId: null,
    badges: createDefaultBadgesState(),
    games,
    daily: createDailyState(toDateKey(), profileMeta.id, games),
    streak: createDefaultStreakState()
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
    ? [...new Set(saved.creatures.filter((id) => typeof id === "string" && id.length > 0 && !FORBIDDEN_BOND_KEYS.has(id) && VALID_CREATURE_IDS.has(id)))].slice(0, MAX_CREATURE_COUNT)
    : [];
  const creatureBonds = sanitizeCreatureBonds(saved.creatureBonds, creatures);
  const favoriteCreatureId = typeof saved.favoriteCreatureId === "string" && creatures.includes(saved.favoriteCreatureId)
    ? saved.favoriteCreatureId
    : null;
  const stars = toNonNegInt(saved.stars, 0);
  const badges = sanitizeBadgesState(saved.badges, { stars, creatures, games });

  return {
    id: meta.id,
    stars,
    eggProgress: toNonNegInt(saved.eggProgress, 0) % EGG_GOAL,
    creatures,
    creatureBonds,
    favoriteCreatureId,
    badges,
    games,
    daily: sanitizeDailyState(saved.daily, meta.id, games),
    streak: sanitizeStreakState(saved.streak)
  };
}

export function sanitizePlayLimitMinutes(value) {
  const n = toFiniteNumber(value, 0);
  return PLAY_LIMIT_OPTIONS.includes(n) ? n : 0;
}

export function createDefaultPlayTimeState(dateKey = toDateKey()) {
  return {
    dateKey: resolveDateKey(dateKey),
    elapsedMs: 0,
    extraMinutesToday: 0
  };
}

/**
 * 端末共通の当日プレイ時間状態をサニタイズし、日付が変わった場合は自動リセットする。
 * クロックが過去に戻された場合（diff < 0）は制限回避を防ぐため既存記録を維持する。
 */
export function sanitizePlayTimeState(rawPlayTime, dateKey = toDateKey()) {
  const safeDateKey = resolveDateKey(dateKey);
  if (!rawPlayTime || typeof rawPlayTime !== "object" || Array.isArray(rawPlayTime)) {
    return createDefaultPlayTimeState(safeDateKey);
  }
  const rawDateKey = isValidDateKey(rawPlayTime.dateKey) ? rawPlayTime.dateKey : null;
  if (!rawDateKey) {
    return createDefaultPlayTimeState(safeDateKey);
  }

  const diff = diffDateKeys(rawDateKey, safeDateKey);
  if (diff === null || diff > 0) {
    return createDefaultPlayTimeState(safeDateKey);
  }

  return {
    dateKey: rawDateKey,
    elapsedMs: Math.min(MAX_DAILY_ELAPSED_MS, toNonNegInt(rawPlayTime.elapsedMs, 0)),
    extraMinutesToday: Math.min(MAX_EXTRA_MINUTES_TODAY, toNonNegInt(rawPlayTime.extraMinutesToday, 0))
  };
}

/**
 * フォアグラウンド実時間の増分を上限キャップ付きで当日経過時間へ加算する。
 * 負値・NaN・無限大は無視してクロック逆行耐性を保つ。
 */
export function addPlayElapsedMs(
  playTimeState,
  deltaMs,
  dateKey = toDateKey(),
  maxStepMs = MAX_PLAY_ELAPSED_STEP_MS
) {
  const base = sanitizePlayTimeState(playTimeState, dateKey);
  if (typeof deltaMs !== "number" || !Number.isFinite(deltaMs) || deltaMs <= 0) {
    return base;
  }
  const safeCap = Math.max(0, toFiniteNumber(maxStepMs, MAX_PLAY_ELAPSED_STEP_MS));
  const clampedDelta = Math.min(safeCap, Math.max(0, Math.round(deltaMs)));
  if (clampedDelta <= 0) {
    return base;
  }
  return {
    dateKey: base.dateKey,
    elapsedMs: Math.min(MAX_DAILY_ELAPSED_MS, base.elapsedMs + clampedDelta),
    extraMinutesToday: base.extraMinutesToday
  };
}

/**
 * 現在のプレイ時間制限（OFF / 10分 / 15分）と経過・延長状態から判定サマリーを算出する。
 */
export function getPlayTimeStatus(playLimitMinutes, playTimeState, dateKey = toDateKey()) {
  const limitMinutes = sanitizePlayLimitMinutes(playLimitMinutes);
  const pt = sanitizePlayTimeState(playTimeState, dateKey);
  const enabled = limitMinutes > 0;
  const effectiveLimitMinutes = enabled ? limitMinutes + pt.extraMinutesToday : 0;
  const limitMs = effectiveLimitMinutes * 60 * 1000;
  const elapsedMs = pt.elapsedMs;
  const remainingMs = enabled ? Math.max(0, limitMs - elapsedMs) : Infinity;
  const reached = enabled && elapsedMs >= limitMs;
  const progressRatio = enabled && limitMs > 0 ? clamp(elapsedMs / limitMs, 0, 1) : 0;

  return {
    dateKey: pt.dateKey,
    enabled,
    limitMinutes,
    extraMinutesToday: pt.extraMinutesToday,
    effectiveLimitMinutes,
    limitMs,
    elapsedMs,
    remainingMs,
    reached,
    progressRatio,
    progressPct: Math.round(progressRatio * 100)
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
    playLimitMinutes: 0,
    playTime: createDefaultPlayTimeState(),
    profiles
  };
}

export function migrateSaveData(parsed) {
  const fallback = createDefaultState();
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return fallback;
  }

  // v0 / v1 / v2 / v3 / v4 / v5 → 後方互換フィールド補完（playLimitMinutes / playTime 含む）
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
    playLimitMinutes: sanitizePlayLimitMinutes(parsed.playLimitMinutes),
    playTime: sanitizePlayTimeState(parsed.playTime),
    profiles
  };
}

function cloneAndCompactState(state, { maxLogs = MAX_RECENT_DATES, maxHistory = MAX_HISTORY_LEN } = {}) {
  const nextProfiles = {};
  for (const meta of PROFILES) {
    const p = state.profiles?.[meta.id];
    if (!p) continue;
    const nextGames = {};
    for (const gid of GAME_IDS) {
      const g = p.games?.[gid];
      if (!g) continue;
      nextGames[gid] = {
        ...g,
        history: Array.isArray(g.history) ? g.history.slice(-Math.max(1, maxHistory)) : []
      };
    }
    const streak = p.streak || createDefaultStreakState();
    const sortedDates = Array.isArray(streak.recentDates)
      ? [...streak.recentDates].sort((a, b) => a.localeCompare(b)).slice(-Math.max(0, maxLogs))
      : [];
    const logKeys = streak.dailyLogs && typeof streak.dailyLogs === "object"
      ? Object.keys(streak.dailyLogs).sort((a, b) => a.localeCompare(b)).slice(-Math.max(0, maxLogs))
      : [];
    const nextLogs = {};
    for (const k of logKeys) {
      nextLogs[k] = streak.dailyLogs[k];
    }
    nextProfiles[meta.id] = {
      ...p,
      games: nextGames,
      streak: {
        ...streak,
        recentDates: sortedDates,
        dailyLogs: nextLogs
      }
    };
  }
  return {
    ...state,
    profiles: nextProfiles
  };
}

export class StorageManager {
  constructor(backend = null) {
    this.storageAvailable = false;
    this.saveFailed = false;
    this.lastSaveError = null;
    this.backend = this._resolveBackend(backend);
    this.state = this.load();
  }

  _resolveBackend(backend) {
    if (backend && typeof backend.getItem === "function" && typeof backend.setItem === "function") {
      this.storageAvailable = true;
      return backend;
    }
    if (backend !== null && backend !== undefined) {
      this.storageAvailable = false;
      return null;
    }
    try {
      const ls = typeof globalThis !== "undefined" ? globalThis.localStorage : null;
      if (ls && typeof ls.getItem === "function" && typeof ls.setItem === "function") {
        this.storageAvailable = true;
        return ls;
      }
    } catch (_) {
      // Safari 厳格設定や制限付き WebView の SecurityError 時はメモリモードへ安全退避
    }
    this.storageAvailable = false;
    return null;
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
    if (!this.backend) {
      this.storageAvailable = false;
      return false;
    }
    try {
      this.backend.setItem(STORAGE_KEY, JSON.stringify(this.state));
      this.saveFailed = false;
      this.lastSaveError = null;
      this.storageAvailable = true;
      return true;
    } catch (err) {
      let lastErr = err;
      const compactionSteps = [
        { maxLogs: 7, maxHistory: 8 },
        { maxLogs: 1, maxHistory: 2 },
        { maxLogs: 0, maxHistory: 1 }
      ];
      for (const step of compactionSteps) {
        try {
          const compacted = cloneAndCompactState(this.state, step);
          this.backend.setItem(STORAGE_KEY, JSON.stringify(compacted));
          this.state = compacted;
          this.saveFailed = false;
          this.lastSaveError = null;
          this.storageAvailable = true;
          return true;
        } catch (retryErr) {
          lastErr = retryErr;
        }
      }
      // 段階的縮退でも書き込み不可の場合はメモリモードを継続し失敗フラグを記録
      this.saveFailed = true;
      this.lastSaveError = lastErr;
      this.storageAvailable = false;
      return false;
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

  _applyCreatureBondPoints(profile, creatureId, amount) {
    if (
      typeof creatureId !== "string" ||
      creatureId.length === 0 ||
      FORBIDDEN_BOND_KEYS.has(creatureId) ||
      !Array.isArray(profile.creatures) ||
      !profile.creatures.includes(creatureId)
    ) {
      return {
        accepted: false,
        creatureId: typeof creatureId === "string" ? creatureId : null,
        unlocked: false,
        added: 0,
        prevPoints: 0,
        prevLevel: 0,
        leveledUp: false,
        ...getBondSummary(0)
      };
    }

    const rawAmount = typeof amount === "number" && Number.isFinite(amount)
      ? Math.floor(amount)
      : Math.floor(toFiniteNumber(amount, 0));
    if (rawAmount <= 0) {
      const currentPoints = toNonNegInt(profile.creatureBonds?.[creatureId], 0);
      const currentSummary = getBondSummary(currentPoints);
      return {
        accepted: false,
        creatureId,
        unlocked: true,
        added: 0,
        prevPoints: currentPoints,
        prevLevel: currentSummary.level,
        leveledUp: false,
        ...currentSummary
      };
    }

    if (!profile.creatureBonds || typeof profile.creatureBonds !== "object" || Array.isArray(profile.creatureBonds)) {
      profile.creatureBonds = {};
    }
    const prevPoints = toNonNegInt(profile.creatureBonds[creatureId], 0);
    const prevLevel = getBondLevel(prevPoints);
    const nextPoints = Math.min(999999, prevPoints + Math.min(9999, rawAmount));
    profile.creatureBonds[creatureId] = nextPoints;
    const summary = getBondSummary(nextPoints);
    return {
      accepted: true,
      creatureId,
      unlocked: true,
      added: nextPoints - prevPoints,
      prevPoints,
      prevLevel,
      leveledUp: summary.level > prevLevel,
      ...summary
    };
  }

  getCreatureBond(creatureId) {
    const profile = this.getActiveProfile();
    if (
      typeof creatureId !== "string" ||
      creatureId.length === 0 ||
      FORBIDDEN_BOND_KEYS.has(creatureId) ||
      !profile.creatures.includes(creatureId)
    ) {
      return {
        creatureId: typeof creatureId === "string" ? creatureId : null,
        unlocked: false,
        ...getBondSummary(0)
      };
    }
    const points = toNonNegInt(profile.creatureBonds?.[creatureId], 0);
    return {
      creatureId,
      unlocked: true,
      ...getBondSummary(points)
    };
  }

  petCreature(creatureId, amount = 1) {
    const profile = this.getActiveProfile();
    const res = this._applyCreatureBondPoints(profile, creatureId, amount);
    if (res.accepted) {
      this.save();
    }
    return res;
  }

  _syncProfileBadges(profile) {
    profile.badges = sanitizeBadgesState(profile.badges, profile);
    return profile.badges;
  }

  /**
   * 現在のアクティブプロファイルの『きらきらバッジ』進捗・装備・未読サマリーを返す。
   */
  getBadgesSummary() {
    const profile = this.getActiveProfile();
    const badges = this._syncProfileBadges(profile);
    const evalResult = evaluateBadges(profile);
    const unlockedSet = new Set(badges.unlocked);
    const newSet = new Set(badges.newIds);

    const items = evalResult.items.map((item) => ({
      ...item,
      unlocked: unlockedSet.has(item.id),
      isNew: newSet.has(item.id),
      isEquipped: badges.equippedId === item.id
    }));

    const equippedBadge = badges.equippedId ? (BADGE_BY_ID.get(badges.equippedId) || null) : null;
    const latestUnlockedId = badges.unlocked.length > 0 ? badges.unlocked[badges.unlocked.length - 1] : null;
    const featuredBadge = equippedBadge || (latestUnlockedId ? BADGE_BY_ID.get(latestUnlockedId) || null : null);

    let nextGoalBadge = null;
    for (const item of items) {
      if (item.unlocked) continue;
      if (
        !nextGoalBadge ||
        item.progressRatio > nextGoalBadge.progressRatio ||
        (item.progressRatio === nextGoalBadge.progressRatio && item.remaining < nextGoalBadge.remaining)
      ) {
        nextGoalBadge = item;
      }
    }

    return {
      unlockedIds: [...badges.unlocked],
      newIds: [...badges.newIds],
      newCount: badges.newIds.length,
      unlockedCount: badges.unlocked.length,
      totalCount: BADGE_DEFINITIONS.length,
      equippedId: badges.equippedId,
      equippedBadge: equippedBadge ? { ...equippedBadge } : null,
      featuredBadge: featuredBadge ? { ...featuredBadge } : null,
      nextGoalBadge: nextGoalBadge ? { ...nextGoalBadge } : null,
      metrics: evalResult.metrics,
      items
    };
  }

  /**
   * ホームに飾る称号バッジを設定する（不正ID・未解放IDは無視）。
   */
  setEquippedBadge(badgeId) {
    const profile = this.getActiveProfile();
    const badges = this._syncProfileBadges(profile);
    if (
      typeof badgeId !== "string" ||
      FORBIDDEN_BOND_KEYS.has(badgeId) ||
      !VALID_BADGE_IDS.has(badgeId) ||
      !badges.unlocked.includes(badgeId)
    ) {
      return badges.equippedId;
    }
    if (badges.equippedId !== badgeId) {
      badges.equippedId = badgeId;
      this.save();
    }
    return badges.equippedId;
  }

  /**
   * 新着バッジの未読フラグ（newIds）を既読化する。badgeIds 指定時は該当IDのみ既読化。
   */
  markBadgesSeen(badgeIds = null) {
    const profile = this.getActiveProfile();
    const badges = this._syncProfileBadges(profile);
    if (badges.newIds.length === 0) {
      return this.getBadgesSummary();
    }

    if (badgeIds === null || badgeIds === undefined) {
      badges.newIds = [];
      this.save();
    } else if (Array.isArray(badgeIds)) {
      const seenSet = new Set(sanitizeBadgeIdList(badgeIds));
      if (seenSet.size > 0) {
        const nextNewIds = badges.newIds.filter((id) => !seenSet.has(id));
        if (nextNewIds.length !== badges.newIds.length) {
          badges.newIds = nextNewIds;
          this.save();
        }
      }
    }
    return this.getBadgesSummary();
  }

  setMuted(muted) {
    this.state.muted = Boolean(muted);
    this.save();
  }

  isMuted() {
    return this.state.muted;
  }

  getPlayLimitMinutes() {
    this.state.playLimitMinutes = sanitizePlayLimitMinutes(this.state.playLimitMinutes);
    return this.state.playLimitMinutes;
  }

  setPlayLimitMinutes(minutes) {
    const nextLimit = sanitizePlayLimitMinutes(minutes);
    this.state.playLimitMinutes = nextLimit;
    this.save();
    return nextLimit;
  }

  getPlayTimeStatus(dateKey = toDateKey()) {
    const prev = this.state.playTime;
    const next = sanitizePlayTimeState(prev, dateKey);
    if (
      !prev ||
      prev.dateKey !== next.dateKey ||
      prev.elapsedMs !== next.elapsedMs ||
      prev.extraMinutesToday !== next.extraMinutesToday
    ) {
      this.state.playTime = next;
      this.save();
    }
    return getPlayTimeStatus(this.getPlayLimitMinutes(), next, dateKey);
  }

  recordPlayElapsedMs(deltaMs, dateKey = toDateKey(), options = {}) {
    const prev = sanitizePlayTimeState(this.state.playTime, dateKey);
    const prevRaw = this.state.playTime;
    const maxStepMs = options?.maxStepMs ?? MAX_PLAY_ELAPSED_STEP_MS;
    const next = addPlayElapsedMs(prev, deltaMs, dateKey, maxStepMs);
    if (
      !prevRaw ||
      prevRaw.dateKey !== next.dateKey ||
      prevRaw.elapsedMs !== next.elapsedMs ||
      prevRaw.extraMinutesToday !== next.extraMinutesToday
    ) {
      this.state.playTime = next;
      this.save();
    }
    return getPlayTimeStatus(this.getPlayLimitMinutes(), next, dateKey);
  }

  extendPlayTimeMinutes(minutes = 5, dateKey = toDateKey()) {
    const safeAdd = Math.max(1, Math.min(60, toNonNegInt(minutes, 5)));
    const limitMinutes = this.getPlayLimitMinutes();
    const base = sanitizePlayTimeState(this.state.playTime, dateKey);
    let nextExtra = Math.min(MAX_EXTRA_MINUTES_TODAY, base.extraMinutesToday + safeAdd);

    // すでに大幅に超過していた場合でも、延長時点からさらに safeAdd 分遊べるよう下限を保障する
    if (limitMinutes > 0 && base.elapsedMs >= (limitMinutes + nextExtra) * 60 * 1000) {
      const neededExtra = Math.ceil((base.elapsedMs + 1000) / 60000) - limitMinutes + safeAdd - 1;
      nextExtra = Math.min(MAX_EXTRA_MINUTES_TODAY, Math.max(nextExtra, neededExtra));
    }

    this.state.playTime = {
      dateKey: base.dateKey,
      elapsedMs: base.elapsedMs,
      extraMinutesToday: nextExtra
    };
    this.save();
    return getPlayTimeStatus(limitMinutes, this.state.playTime, dateKey);
  }

  resetTodayPlayTime(dateKey = toDateKey()) {
    this.state.playTime = createDefaultPlayTimeState(dateKey);
    this.save();
    return getPlayTimeStatus(this.getPlayLimitMinutes(), this.state.playTime, dateKey);
  }

  getTodayPlaySummary(dateKey = toDateKey()) {
    const safeDateKey = resolveDateKey(dateKey);
    const active = this.getActiveProfile();
    const activeLog = active?.streak?.dailyLogs && Object.prototype.hasOwnProperty.call(active.streak.dailyLogs, safeDateKey)
      ? active.streak.dailyLogs[safeDateKey]
      : null;

    let allStars = 0;
    let allPlays = 0;
    for (const meta of PROFILES) {
      const p = this.state.profiles[meta.id];
      const log = p?.streak?.dailyLogs && Object.prototype.hasOwnProperty.call(p.streak.dailyLogs, safeDateKey)
        ? p.streak.dailyLogs[safeDateKey]
        : null;
      if (log) {
        allStars += toNonNegInt(log.stars, 0);
        allPlays += toNonNegInt(log.plays, 0);
      }
    }

    return {
      dateKey: safeDateKey,
      activeStars: activeLog ? toNonNegInt(activeLog.stars, 0) : 0,
      activePlays: activeLog ? toNonNegInt(activeLog.plays, 0) : 0,
      totalStarsToday: allStars,
      totalPlaysToday: allPlays
    };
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
   * 今日の冒険（デイリーミッション3つ）を取得する。日付が変わった場合は自動生成して保存する。
   */
  getDailyAdventure(dateKey = toDateKey()) {
    const safeDateKey = resolveDateKey(dateKey);
    const profile = this.getActiveProfile();
    if (!profile.daily || profile.daily.dateKey !== safeDateKey) {
      profile.daily = sanitizeDailyState(null, profile.id, profile.games, safeDateKey);
      this.save();
    } else {
      profile.daily = sanitizeDailyState(profile.daily, profile.id, profile.games, safeDateKey);
    }

    const missions = profile.daily.missions.map((m) => ({ ...m }));
    const completedCount = missions.filter((m) => m.completed).length;
    return {
      dateKey: profile.daily.dateKey,
      missions,
      bonusClaimed: profile.daily.bonusClaimed,
      completedCount,
      totalCount: missions.length,
      allCompleted: missions.length > 0 && completedCount === missions.length
    };
  }

  /**
   * 連続プレイ日数・途切れない7日スタンプ進捗・獲得王冠数のサマリーを返す。
   */
  getStreakSummary(dateKey = toDateKey()) {
    const safeDateKey = resolveDateKey(dateKey);
    const profile = this.getActiveProfile();
    const streak = sanitizeStreakState(profile.streak);
    profile.streak = streak;

    const diff = streak.lastPlayDate ? diffDateKeys(streak.lastPlayDate, safeDateKey) : null;
    const playedToday = diff === 0;
    let effectiveCurrent = 0;
    if (streak.lastPlayDate !== null) {
      effectiveCurrent = diff !== null && diff >= 2 ? 0 : streak.current;
    }

    const stampProgress = streak.totalDays === 0
      ? 0
      : ((streak.totalDays - 1) % STREAK_STAMP_CYCLE) + 1;
    const stampCycleCount = Math.floor(streak.totalDays / STREAK_STAMP_CYCLE);

    return {
      current: effectiveCurrent,
      best: streak.best,
      totalDays: streak.totalDays,
      lastPlayDate: streak.lastPlayDate,
      crowns: streak.crowns,
      recentDates: [...streak.recentDates],
      playedToday,
      stampProgress,
      stampCycleCount,
      stampCycle: STREAK_STAMP_CYCLE
    };
  }

  /**
   * 1セッション（1プレイ）終了時の報酬（星・デイリーミッション・連続スタンプ・たまご孵化・成長履歴）を一括記録する。
   */
  recordSessionComplete(gameId, earnedStars, accuracyPct, allCreatureIds, rng = Math.random, options = {}) {
    const profile = this.getActiveProfile();
    const safeOptions = options && typeof options === "object" ? options : {};
    const safeDateKey = resolveDateKey(safeOptions.dateKey);

    if (!GAME_IDS.includes(gameId)) {
      return {
        hatchedCreatureId: null,
        hatchedCreatureIds: [],
        hatchedEvents: [],
        isNewCreature: false,
        bondResult: null,
        starsEarned: 0,
        bonusStars: 0,
        totalStarsAwarded: 0,
        eggProgress: toNonNegInt(profile.eggProgress, 0) % EGG_GOAL,
        totalStars: toNonNegInt(profile.stars, 0),
        daily: this.getDailyAdventure(safeDateKey),
        streak: this.getStreakSummary(safeDateKey),
        newlyUnlockedBadges: [],
        badges: this.getBadgesSummary()
      };
    }

    const prevBadges = sanitizeBadgesState(profile.badges, null);
    const prevUnlockedSet = new Set(prevBadges.unlocked);

    const meta = PROFILES.find((p) => p.id === profile.id) || PROFILES[0];
    const g = sanitizeGameStats(profile.games[gameId], meta.initialSkill);
    profile.games[gameId] = g;

    const starsEarned = Math.max(1, Math.min(99, Math.round(toFiniteNumber(earnedStars, 1))));
    const safeAccuracy = clamp(Math.round(toFiniteNumber(accuracyPct, 100)), 0, 100);
    const safeBestCombo = toNonNegInt(safeOptions.bestCombo, 0);

    g.plays += 1;
    if (safeBestCombo > g.bestCombo) {
      g.bestCombo = safeBestCombo;
    }
    g.history = sanitizeHistory(
      [...g.history, { ts: Date.now(), skill: g.skill, accuracy: safeAccuracy }],
      g.skill
    );

    const dailyRes = applyDailySessionProgress(
      profile.daily,
      { gameId, starsEarned, bestCombo: safeBestCombo },
      profile.id,
      safeDateKey,
      profile.games
    );
    profile.daily = dailyRes.daily;

    const streakRes = updateStreakState(profile.streak, safeDateKey);
    const nextStreak = { ...streakRes.streak };
    if (dailyRes.crownAwarded) {
      nextStreak.crowns += 1;
    }

    const bonusStars = dailyRes.bonusStars;
    const totalStarsAwarded = starsEarned + bonusStars;

    if (streakRes.reason !== "clock_skew" && isValidDateKey(safeDateKey)) {
      const prevLogs = nextStreak.dailyLogs && typeof nextStreak.dailyLogs === "object"
        ? nextStreak.dailyLogs
        : {};
      const existing = Object.prototype.hasOwnProperty.call(prevLogs, safeDateKey)
        ? prevLogs[safeDateKey]
        : null;
      const updatedLogs = {
        ...prevLogs,
        [safeDateKey]: {
          plays: (existing ? existing.plays : 0) + 1,
          stars: (existing ? existing.stars : 0) + totalStarsAwarded,
          accSum: (existing ? existing.accSum : 0) + safeAccuracy,
          accCount: (existing ? existing.accCount : 0) + 1,
          crown: Boolean(existing?.crown) || Boolean(dailyRes.crownAwarded) || Boolean(profile.daily?.dateKey === safeDateKey && profile.daily?.bonusClaimed)
        }
      };
      nextStreak.dailyLogs = sanitizeStreakState({ ...nextStreak, dailyLogs: updatedLogs }, safeDateKey).dailyLogs;
    }
    profile.streak = nextStreak;

    profile.stars = toNonNegInt(profile.stars, 0) + totalStarsAwarded;
    const totalEgg = (toNonNegInt(profile.eggProgress, 0) % EGG_GOAL) + totalStarsAwarded;
    profile.eggProgress = totalEgg % EGG_GOAL;

    const creaturePool = Array.isArray(allCreatureIds)
      ? allCreatureIds.filter(
          (id) => typeof id === "string" && id.length > 0 && !FORBIDDEN_BOND_KEYS.has(id) && VALID_CREATURE_IDS.has(id)
        )
      : [];
    const safeRng = typeof rng === "function" ? rng : Math.random;

    let hatchedCreatureId = null;
    let isNewCreature = false;
    let bondResult = null;
    const hatchedCreatureIds = [];
    const hatchedEvents = [];
    const hatchCount = Math.min(20, Math.floor(totalEgg / EGG_GOAL));
    for (let h = 0; h < hatchCount; h++) {
      const locked = creaturePool.filter((id) => !profile.creatures.includes(id));
      const rVal = clamp(toFiniteNumber(safeRng(), 0), 0, 0.999999);
      if (locked.length > 0) {
        hatchedCreatureId = locked[Math.floor(rVal * locked.length)];
        profile.creatures.push(hatchedCreatureId);
        isNewCreature = true;
        bondResult = null;
        hatchedCreatureIds.push(hatchedCreatureId);
        hatchedEvents.push({
          creatureId: hatchedCreatureId,
          isNewCreature: true,
          bondResult: null
        });
      } else if (creaturePool.length > 0) {
        hatchedCreatureId = creaturePool[Math.floor(rVal * creaturePool.length)];
        bondResult = this._applyCreatureBondPoints(profile, hatchedCreatureId, BOND_DUPLICATE_HATCH_POINTS);
        isNewCreature = false;
        hatchedCreatureIds.push(hatchedCreatureId);
        hatchedEvents.push({
          creatureId: hatchedCreatureId,
          isNewCreature: false,
          bondResult
        });
      }
    }

    // 3軸評価によるバッジアンロック判定
    const badgeEval = evaluateBadges(profile);
    const newlyUnlockedBadges = [];
    const nextUnlocked = [...prevBadges.unlocked];
    const nextNewIds = [...prevBadges.newIds];
    const newIdSet = new Set(nextNewIds);

    for (const id of badgeEval.unlockedIds) {
      if (!prevUnlockedSet.has(id)) {
        prevUnlockedSet.add(id);
        nextUnlocked.push(id);
        if (!newIdSet.has(id)) {
          newIdSet.add(id);
          nextNewIds.push(id);
        }
        const def = BADGE_BY_ID.get(id);
        if (def) newlyUnlockedBadges.push({ ...def });
      }
    }

    profile.badges = {
      unlocked: nextUnlocked,
      newIds: nextNewIds.slice(-MAX_NEW_BADGE_IDS),
      equippedId: prevBadges.equippedId
    };

    this.save();
    return {
      hatchedCreatureId,
      hatchedCreatureIds,
      hatchedEvents,
      isNewCreature,
      bondResult,
      starsEarned,
      bonusStars,
      totalStarsAwarded,
      eggProgress: profile.eggProgress,
      totalStars: profile.stars,
      daily: {
        dateKey: dailyRes.daily.dateKey,
        missions: dailyRes.daily.missions.map((m) => ({ ...m })),
        bonusClaimed: dailyRes.daily.bonusClaimed,
        allCompleted: dailyRes.allCompleted,
        bonusAwarded: dailyRes.bonusAwarded,
        crownAwarded: dailyRes.crownAwarded,
        newlyCompletedMissions: dailyRes.newlyCompletedMissions.map((m) => ({ ...m })),
        completedCount: dailyRes.daily.missions.filter((m) => m.completed).length,
        totalCount: dailyRes.daily.missions.length
      },
      streak: this.getStreakSummary(safeDateKey),
      newlyUnlockedBadges,
      badges: this.getBadgesSummary()
    };
  }

  resetActiveProfile() {
    const meta = PROFILES.find((p) => p.id === this.state.activeProfileId) || PROFILES[0];
    this.state.profiles[meta.id] = createProfileData(meta);
    this.save();
    return this.getActiveProfile();
  }
}
