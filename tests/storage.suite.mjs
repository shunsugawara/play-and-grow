import {
  StorageManager,
  EGG_GOAL,
  STORAGE_KEY,
  CURRENT_SCHEMA_VERSION,
  GAME_IDS,
  DAILY_MISSION_COUNT,
  DAILY_BONUS_STARS,
  STREAK_STAMP_CYCLE,
  BOND_LEVEL_THRESHOLDS,
  BOND_DUPLICATE_HATCH_POINTS,
  BADGE_DEFINITIONS,
  GAME_CATEGORIES,
  MISSION_TYPES,
  PROFILES,
  isValidDateKey,
  toDateKey,
  diffDateKeys,
  hashDateProfileSeed,
  getGameCategory,
  getBondLevel,
  getBondSummary,
  sanitizeCreatureBonds,
  getProfileMaxBestCombo,
  evaluateBadges,
  sanitizeBadgesState,
  generateDailyMissions,
  sanitizeDailyState,
  sanitizeStreakState,
  sanitizeProfile,
  applyDailySessionProgress,
  updateStreakState,
  getWeeklyStampCalendar,
  PLAY_LIMIT_OPTIONS,
  MAX_PLAY_ELAPSED_STEP_MS,
  sanitizePlayLimitMinutes,
  sanitizePlayTimeState,
  addPlayElapsedMs,
  getPlayTimeStatus
} from "../js/core/storage.js";
import { computeDomainScores } from "../js/core/dda.js";
import { CREATURES, CREATURE_IDS, getCreatureById, renderCreatureSVG } from "../js/core/creatures.js";

function createMemoryBackend() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v))
  };
}

export function registerStorageTests({ describe, it, assert }) {
  describe("StorageManager", () => {
    it("persists profiles, DDA attempts, egg hatching, and favorite creature", () => {
      const backend = createMemoryBackend();
      const mgr = new StorageManager(backend);

      assert.equal(mgr.isMuted(), true);
      assert.equal(mgr.state.activeProfileId, "chick");
      assert.equal(mgr.getActiveProfile().games.starStep.skill, 1.5);

      mgr.setActiveProfile("fox");
      assert.equal(mgr.getActiveProfile().games.starStep.skill, 4.5);

      mgr.recordAttempt("starStep", { success: true, reactionMs: 600, targetMs: 1500 });
      assert.ok(mgr.getActiveProfile().games.starStep.skill > 4.5);

      const reward = mgr.recordSessionComplete("starStep", EGG_GOAL, 100, CREATURE_IDS, () => 0);
      assert.equal(reward.hatchedCreatureId, CREATURE_IDS[0]);
      assert.equal(reward.isNewCreature, true);
      assert.equal(mgr.getActiveProfile().creatures.length, 1);

      mgr.setFavoriteCreature(CREATURE_IDS[1]);
      assert.equal(mgr.getActiveProfile().favoriteCreatureId, null);
      mgr.setFavoriteCreature(CREATURE_IDS[0]);
      assert.equal(mgr.getActiveProfile().favoriteCreatureId, CREATURE_IDS[0]);

      const reloaded = new StorageManager(backend);
      assert.equal(reloaded.state.activeProfileId, "fox");
      assert.equal(reloaded.getActiveProfile().creatures[0], CREATURE_IDS[0]);
      assert.equal(reloaded.getActiveProfile().favoriteCreatureId, CREATURE_IDS[0]);
    });

    it("handles legacy storage without favoriteCreatureId and marks duplicate hatches", () => {
      const backend = createMemoryBackend();
      backend.setItem(
        STORAGE_KEY,
        JSON.stringify({
          version: 1,
          activeProfileId: "chick",
          muted: true,
          profiles: {
            chick: {
              stars: 20,
              eggProgress: 0,
              creatures: [...CREATURE_IDS]
            }
          }
        })
      );

      const mgr = new StorageManager(backend);
      assert.equal(mgr.getActiveProfile().favoriteCreatureId, null);
      assert.equal(mgr.getActiveProfile().creatures.length, CREATURES.length);
      assert.ok(CREATURES.every((c) => Boolean(c.name && c.desc)));

      const dup = mgr.recordSessionComplete("starStep", EGG_GOAL, 100, CREATURE_IDS, () => 0);
      assert.equal(dup.hatchedCreatureId, CREATURE_IDS[0]);
      assert.equal(dup.isNewCreature, false);
    });

    it("migrates v0/v1 legacy saves and sanitizes NaN, negative, string, array, and eggProgress overflow", () => {
      const backend = createMemoryBackend();
      backend.setItem(
        STORAGE_KEY,
        JSON.stringify({
          activeProfileId: "fox",
          muted: "yes",
          profiles: {
            chick: {
              stars: "NaN",
              eggProgress: 12,
              creatures: [null, 42, "lumi_comet", "lumi_comet"],
              games: {
                starStep: {
                  skill: "abc",
                  plays: -3,
                  hits: "5",
                  misses: null,
                  history: [null, "bad", { ts: -10, skill: 99, accuracy: "NaN" }]
                },
                spinGate: { skill: null },
                orbitCatch: { skill: -5 },
                hiraganaBeat: { skill: 99 }
              }
            },
            fox: {
              stars: 10,
              eggProgress: 5,
              games: {
                starStep: { skill: 5.2, missStreak: 2 }
              }
            }
          }
        })
      );

      const mgr = new StorageManager(backend);
      assert.equal(mgr.state.version, CURRENT_SCHEMA_VERSION);
      assert.equal(mgr.isMuted(), true);
      assert.equal(mgr.state.activeProfileId, "fox");

      const chick = mgr.state.profiles.chick;
      assert.equal(chick.stars, 0);
      assert.equal(chick.eggProgress, 12 % EGG_GOAL);
      assert.deepEqual(chick.creatures, ["lumi_comet"]);
      assert.equal(chick.games.starStep.skill, 1.5);
      assert.equal(chick.games.starStep.plays, 0);
      assert.equal(chick.games.starStep.hits, 5);
      assert.equal(chick.games.starStep.history.length, 1);
      assert.equal(chick.games.starStep.history[0].skill, 10);
      assert.equal(chick.games.starStep.history[0].accuracy, 100);
      assert.equal(chick.games.spinGate.skill, 1.5);
      assert.equal(chick.games.orbitCatch.skill, 0);
      assert.equal(chick.games.hiraganaBeat.skill, 10);
      assert.equal(chick.games.readHop.skill, 1.5);

      for (const id of GAME_IDS) {
        const g = chick.games[id];
        assert.ok(Number.isFinite(g.skill));
        assert.equal(typeof g.skill.toFixed(1), "string");
      }
      const scores = computeDomainScores(chick.games);
      assert.ok(Number.isFinite(scores.spatial) && Number.isFinite(scores.workingMemory));

      const fox = mgr.getActiveProfile();
      assert.equal(fox.eggProgress, 0);
      assert.equal(fox.games.readHop.skill, 4.5);

      for (const badJson of ["[1,2,3]", "null", "42", "\"corrupted\"", "{bad"]) {
        const b = createMemoryBackend();
        b.setItem(STORAGE_KEY, badJson);
        const safeMgr = new StorageManager(b);
        assert.equal(safeMgr.state.version, CURRENT_SCHEMA_VERSION);
        assert.equal(safeMgr.getActiveProfile().games.starStep.skill, 1.5);
      }
    });

    it("blocks unknown gameIds, resets session missStreak, and sanitizes recordSessionComplete inputs", () => {
      const backend = createMemoryBackend();
      const mgr = new StorageManager(backend);

      assert.equal(mgr.getGameStats("unknownGame"), null);
      assert.equal(mgr.recordAttempt("unknownGame", { success: true }), null);
      assert.equal("unknownGame" in mgr.getActiveProfile().games, false);

      const invalidComplete = mgr.recordSessionComplete("unknownGame", 3, 100, CREATURE_IDS);
      assert.equal(invalidComplete.starsEarned, 0);

      mgr.recordAttempt("starStep", { success: false });
      mgr.recordAttempt("starStep", { success: false });
      assert.equal(mgr.getGameStats("starStep").missStreak, 2);
      mgr.resetSessionMissStreak("starStep");
      assert.equal(mgr.getGameStats("starStep").missStreak, 0);

      for (let i = 0; i < 12; i++) {
        mgr.recordAttempt("hiraganaBeat", { success: true, reactionMs: 1400, targetMs: 3200 });
      }
      assert.ok(mgr.getGameStats("hiraganaBeat").skill < 3.5);

      const res = mgr.recordSessionComplete("starStep", NaN, "bad", CREATURE_IDS, () => 0);
      assert.equal(res.starsEarned, 1);
      assert.ok(Number.isFinite(res.totalStars) && res.eggProgress < EGG_GOAL);
      const lastHist = mgr.getGameStats("starStep").history.at(-1);
      assert.equal(lastHist.accuracy, 100);

      const multiHatch = mgr.recordSessionComplete("starStep", 11, 150, CREATURE_IDS, () => 0);
      assert.ok(multiHatch.eggProgress >= 0 && multiHatch.eggProgress < EGG_GOAL);
      assert.equal(mgr.getGameStats("starStep").history.at(-1).accuracy, 100);
    });

    it("registers numBeam in GAME_IDS, auto-fills legacy saves, and records attempts & sessions", () => {
      assert.ok(GAME_IDS.includes("numBeam"), "GAME_IDS must include numBeam");

      const fresh = new StorageManager(createMemoryBackend());
      assert.equal(fresh.state.profiles.chick.games.numBeam.skill, 1.5);
      assert.equal(fresh.state.profiles.fox.games.numBeam.skill, 4.5);
      assert.equal(fresh.state.profiles.cat.games.numBeam.skill, 2.5);

      const legacyBackend = createMemoryBackend();
      legacyBackend.setItem(
        STORAGE_KEY,
        JSON.stringify({
          version: 2,
          activeProfileId: "fox",
          muted: true,
          profiles: {
            chick: { stars: 3, eggProgress: 2, games: { starStep: { skill: 2.2 } } },
            fox: { stars: 9, eggProgress: 1, games: { readHop: { skill: 5.4 } } }
          }
        })
      );
      const migrated = new StorageManager(legacyBackend);
      assert.equal(migrated.state.profiles.chick.games.numBeam.skill, 1.5);
      assert.equal(migrated.state.profiles.fox.games.numBeam.skill, 4.5);
      assert.equal(migrated.state.profiles.cat.games.numBeam.skill, 2.5);

      migrated.setActiveProfile("chick");
      for (let i = 0; i < 8; i++) {
        const updated = migrated.recordAttempt("numBeam", { success: true, reactionMs: 2200, targetMs: 3960 });
        assert.ok(updated && Number.isFinite(updated.skill));
      }
      const postSkill = migrated.getGameStats("numBeam").skill;
      assert.ok(postSkill > 1.5 && postSkill < 4.2, `expected controlled chick numBeam skill gain, got ${postSkill}`);

      const sessionRes = migrated.recordSessionComplete("numBeam", 3, 100, CREATURE_IDS, () => 0);
      assert.equal(sessionRes.starsEarned, 3);
      assert.equal(migrated.getGameStats("numBeam").plays, 1);

      const reloaded = new StorageManager(legacyBackend);
      assert.equal(reloaded.state.profiles.chick.games.numBeam.skill, postSkill);
      assert.equal(reloaded.state.profiles.chick.games.numBeam.plays, 1);
    });

    it("defines 24 unique creatures with complete hiragana names, bubbleText, distinct silhouettes, and unique rainbow SVG gradient IDs", () => {
      assert.equal(CREATURES.length, 24);
      assert.equal(new Set(CREATURE_IDS).size, 24);

      for (const c of CREATURES) {
        assert.ok(c.id && c.name && c.desc && c.color && c.accent && c.pastel && c.body && c.ears && c.deco);
        assert.ok(typeof c.hiraganaName === "string" && /^[ぁ-ゖー]+$/.test(c.hiraganaName), `${c.id} hiraganaName must be pure hiragana: ${c.hiraganaName}`);
        assert.ok(typeof c.bubbleText === "string" && c.bubbleText.length > 0, `${c.id} must define bubbleText`);
      }

      const silhouettes = CREATURES.map((c) => {
        const svg = renderCreatureSVG(c, false);
        const match = svg.match(/<g[^>]*>([\s\S]*?)<\/g>/);
        assert.ok(match, `missing silhouette <g> for ${c.id}`);
        return match[1].replace(/\s+/g, " ").trim();
      });
      assert.equal(new Set(silhouettes).size, 24, "all 24 creatures must have distinct locked silhouettes");

      const rainbow = getCreatureById("lumi_rainbow");
      assert.equal(rainbow.id, "lumi_rainbow");
      assert.equal(rainbow.rarity, "rare");
      assert.equal(rainbow.isRainbow, true);
      assert.equal(rainbow.hiraganaName, "にじいろるみ");

      const svg1 = renderCreatureSVG(rainbow, true);
      const svg2 = renderCreatureSVG(rainbow, true);
      const bodyId1 = svg1.match(/id="(lumi-rainbow-body-\d+)"/)?.[1];
      const decoId1 = svg1.match(/id="(lumi-rainbow-deco-\d+)"/)?.[1];
      const bodyId2 = svg2.match(/id="(lumi-rainbow-body-\d+)"/)?.[1];
      const decoId2 = svg2.match(/id="(lumi-rainbow-deco-\d+)"/)?.[1];
      assert.ok(bodyId1 && decoId1 && bodyId2 && decoId2);
      assert.notEqual(bodyId1, bodyId2, "rainbow body gradient ID must be unique per render");
      assert.notEqual(decoId1, decoId2, "rainbow deco gradient ID must be unique per render");
      assert.ok(svg1.includes(`url(#${bodyId1})`) && svg1.includes(`url(#${decoId1})`));

      const locked1 = renderCreatureSVG(rainbow, false);
      const locked2 = renderCreatureSVG(rainbow, false);
      const lockedId1 = locked1.match(/id="(lumi-rainbow-locked-\d+)"/)?.[1];
      const lockedId2 = locked2.match(/id="(lumi-rainbow-locked-\d+)"/)?.[1];
      assert.ok(lockedId1 && lockedId2 && lockedId1 !== lockedId2);
      assert.ok(locked1.includes(`url(#${lockedId1})`) && locked1.includes("#f59e0b"));
    });

    it("handles local date keys, strict calendar validation, DST-safe diffs, and deterministic seeds", () => {
      const localAfterMidnight = new Date(2026, 10, 29, 0, 5, 0);
      assert.equal(toDateKey(localAfterMidnight), "2026-11-29");
      assert.match(toDateKey(), /^\d{4}-\d{2}-\d{2}$/);

      assert.equal(isValidDateKey("2024-02-29"), true);
      assert.equal(isValidDateKey("2025-02-29"), false);
      assert.equal(isValidDateKey("2026-02-30"), false);
      assert.equal(isValidDateKey("2026-04-31"), false);
      assert.equal(isValidDateKey("2026-13-01"), false);
      assert.equal(toDateKey("2026-02-30"), null);
      assert.equal(toDateKey(new Date("invalid")), null);
      assert.equal(toDateKey(null), null);
      assert.equal(toDateKey(12345), null);

      assert.equal(diffDateKeys("2026-11-29", "2026-11-29"), 0);
      assert.equal(diffDateKeys("2026-11-29", "2026-11-30"), 1);
      assert.equal(diffDateKeys("2026-11-30", "2026-11-29"), -1);
      assert.equal(diffDateKeys("2024-02-28", "2024-03-01"), 2);
      assert.equal(diffDateKeys("2026-02-30", "2026-03-01"), null);

      assert.equal(hashDateProfileSeed("2026-11-29", "chick"), hashDateProfileSeed("2026-11-29", "chick"));
      assert.notEqual(hashDateProfileSeed("2026-11-29", "chick"), hashDateProfileSeed("2026-11-29", "fox"));
      assert.notEqual(hashDateProfileSeed("2026-11-29", "chick"), hashDateProfileSeed("2026-11-30", "chick"));
    });

    it("generates deterministic, category-spread, age-balanced 3 daily missions without duplicates", () => {
      const m1 = generateDailyMissions("2026-11-29", "chick");
      const m2 = generateDailyMissions("2026-11-29", "chick");
      assert.deepEqual(m1, m2);
      assert.equal(m1.length, DAILY_MISSION_COUNT);
      assert.equal(new Set(m1.map((m) => m.gameId)).size, 3);
      assert.ok(new Set(m1.map((m) => m.category)).size >= 2);
      for (const m of m1) {
        assert.ok(GAME_IDS.includes(m.gameId));
        assert.ok(MISSION_TYPES.includes(m.type));
        assert.equal(m.category, getGameCategory(m.gameId));
        assert.equal(m.progress, 0);
        assert.equal(m.completed, false);
        assert.ok(m.target >= 1 && m.label.length > 0);
      }

      let chickKanjiCount = 0;
      let foxKanjiCount = 0;
      let chickTargetSum = 0;
      let foxTargetSum = 0;
      const chickGamesSeen = new Set();

      for (let day = 1; day <= 60; day++) {
        const month = day <= 30 ? "10" : "11";
        const dd = String(((day - 1) % 30) + 1).padStart(2, "0");
        const key = `2026-${month}-${dd}`;
        const cm = generateDailyMissions(key, "chick");
        const fm = generateDailyMissions(key, "fox");

        assert.equal(new Set(cm.map((m) => m.gameId)).size, 3);
        assert.equal(new Set(fm.map((m) => m.gameId)).size, 3);
        assert.ok(new Set(cm.map((m) => m.category)).size >= 2);
        assert.ok(new Set(fm.map((m) => m.category)).size >= 2);

        for (const m of cm) {
          chickGamesSeen.add(m.gameId);
          if (m.gameId === "kanjiSlash") chickKanjiCount++;
          chickTargetSum += m.target;
        }
        for (const m of fm) {
          if (m.gameId === "kanjiSlash") foxKanjiCount++;
          foxTargetSum += m.target;
        }
      }

      assert.ok(chickKanjiCount < foxKanjiCount, `chick kanji (${chickKanjiCount}) should be lower than fox (${foxKanjiCount})`);
      assert.ok(chickTargetSum < foxTargetSum, `chick targets (${chickTargetSum}) should be gentler than fox (${foxTargetSum})`);
      assert.ok(chickGamesSeen.size >= 6);
      assert.ok(GAME_CATEGORIES.math.includes("numBeam"));
    });

    it("atomically applies daily missions, bonus stars, egg hatch rollover, crown grant, and double-claim guard", () => {
      const backend = createMemoryBackend();
      const mgr = new StorageManager(backend);
      const day1 = "2026-11-29";
      const day2 = "2026-11-30";

      const adventure = mgr.getDailyAdventure(day1);
      assert.equal(adventure.dateKey, day1);
      assert.equal(adventure.missions.length, 3);
      assert.equal(adventure.bonusClaimed, false);

      const nonMissionGame = GAME_IDS.find((id) => !adventure.missions.some((m) => m.gameId === id));
      const nonRes = mgr.recordSessionComplete(nonMissionGame, 1, 100, CREATURE_IDS, () => 0, {
        dateKey: day1,
        bestCombo: 5
      });
      assert.equal(nonRes.bonusStars, 0);
      assert.equal(nonRes.daily.completedCount, 0);
      assert.equal(nonRes.streak.current, 1);

      const [m0, m1, m2] = adventure.missions;
      const r0 = mgr.recordSessionComplete(m0.gameId, 3, 100, CREATURE_IDS, () => 0, {
        dateKey: day1,
        bestCombo: 6
      });
      assert.equal(r0.daily.missions[0].completed, true);
      assert.equal(r0.bonusStars, 0);
      assert.equal(r0.streak.crowns, 0);

      const r1 = mgr.recordSessionComplete(m1.gameId, 3, 100, CREATURE_IDS, () => 0, {
        dateKey: day1,
        bestCombo: 6
      });
      assert.equal(r1.daily.missions[1].completed, true);
      assert.equal(r1.bonusStars, 0);
      assert.equal(r1.daily.allCompleted, false);

      mgr.getActiveProfile().eggProgress = EGG_GOAL - 1;
      const starsBeforeFinal = mgr.getActiveProfile().stars;
      const creaturesBeforeFinal = mgr.getActiveProfile().creatures.length;

      if (m2.type === "stars" && m2.target >= 2) {
        const partial = mgr.recordSessionComplete(m2.gameId, 1, 80, CREATURE_IDS, () => 0, {
          dateKey: day1,
          bestCombo: 0
        });
        assert.equal(partial.daily.missions[2].progress, 1);
        assert.equal(partial.daily.missions[2].completed, false);
        assert.equal(partial.bonusStars, 0);
        mgr.getActiveProfile().eggProgress = EGG_GOAL - 1;
      } else if (m2.type === "combo" && m2.target >= 2) {
        const partial = mgr.recordSessionComplete(m2.gameId, 1, 80, CREATURE_IDS, () => 0, {
          dateKey: day1,
          bestCombo: 1
        });
        assert.equal(partial.daily.missions[2].progress, 1);
        assert.equal(partial.daily.missions[2].completed, false);
        assert.equal(partial.bonusStars, 0);
        mgr.getActiveProfile().eggProgress = EGG_GOAL - 1;
      }

      const starsPreComplete = mgr.getActiveProfile().stars;
      const creaturesPreComplete = mgr.getActiveProfile().creatures.length;
      const finalRes = mgr.recordSessionComplete(m2.gameId, 1, 100, CREATURE_IDS, () => 0, {
        dateKey: day1,
        bestCombo: 5
      });
      assert.equal(finalRes.starsEarned, 1);
      assert.equal(finalRes.bonusStars, DAILY_BONUS_STARS);
      assert.equal(finalRes.totalStars, starsPreComplete + 1 + DAILY_BONUS_STARS);
      assert.equal(finalRes.eggProgress, (EGG_GOAL - 1 + 1 + DAILY_BONUS_STARS) % EGG_GOAL);
      assert.ok(finalRes.hatchedCreatureId);
      assert.equal(mgr.getActiveProfile().creatures.length, creaturesPreComplete + 1);
      assert.equal(finalRes.daily.allCompleted, true);
      assert.equal(finalRes.daily.bonusClaimed, true);
      assert.equal(finalRes.daily.crownAwarded, true);
      assert.equal(finalRes.streak.crowns, 1);
      assert.ok(starsBeforeFinal >= 0 && creaturesBeforeFinal >= 0);

      const repeatRes = mgr.recordSessionComplete(m2.gameId, 2, 100, CREATURE_IDS, () => 0, {
        dateKey: day1,
        bestCombo: 5
      });
      assert.equal(repeatRes.bonusStars, 0);
      assert.equal(repeatRes.daily.bonusAwarded, false);
      assert.equal(repeatRes.daily.crownAwarded, false);
      assert.equal(repeatRes.streak.crowns, 1);

      const nextDayAdv = mgr.getDailyAdventure(day2);
      assert.equal(nextDayAdv.dateKey, day2);
      assert.equal(nextDayAdv.bonusClaimed, false);
      assert.equal(nextDayAdv.completedCount, 0);
      const reloaded = new StorageManager(backend);
      assert.equal(reloaded.getDailyAdventure(day2).dateKey, day2);

      const frozenDaily = {
        dateKey: day1,
        missions: generateDailyMissions(day1, "fox"),
        bonusClaimed: false
      };
      const snapshot = JSON.stringify(frozenDaily);
      applyDailySessionProgress(frozenDaily, { gameId: frozenDaily.missions[0].gameId, starsEarned: 3, bestCombo: 5 }, "fox", day1);
      assert.equal(JSON.stringify(frozenDaily), snapshot);
    });

    it("tracks gentle streak, 7-day non-resetting stamp cycle, gap reset, and clock-skew safety", () => {
      const backend = createMemoryBackend();
      const mgr = new StorageManager(backend);

      const initial = mgr.getStreakSummary("2026-11-20");
      assert.equal(initial.current, 0);
      assert.equal(initial.totalDays, 0);
      assert.equal(initial.stampProgress, 0);

      mgr.recordSessionComplete("starStep", 2, 100, CREATURE_IDS, () => 0, { dateKey: "2026-11-20" });
      const sameDay = mgr.recordSessionComplete("spinGate", 2, 100, CREATURE_IDS, () => 0, { dateKey: "2026-11-20" });
      assert.equal(sameDay.streak.current, 1);
      assert.equal(sameDay.streak.best, 1);
      assert.equal(sameDay.streak.totalDays, 1);
      assert.equal(sameDay.streak.stampProgress, 1);
      assert.equal(sameDay.streak.recentDates.length, 1);

      mgr.recordSessionComplete("starStep", 2, 100, CREATURE_IDS, () => 0, { dateKey: "2026-11-21" });
      const day3 = mgr.recordSessionComplete("starStep", 2, 100, CREATURE_IDS, () => 0, { dateKey: "2026-11-22" });
      assert.equal(day3.streak.current, 3);
      assert.equal(day3.streak.best, 3);
      assert.equal(day3.streak.totalDays, 3);
      assert.equal(day3.streak.stampProgress, 3);

      assert.equal(mgr.getStreakSummary("2026-11-25").current, 0);
      const afterGap = mgr.recordSessionComplete("starStep", 2, 100, CREATURE_IDS, () => 0, { dateKey: "2026-11-25" });
      assert.equal(afterGap.streak.current, 1);
      assert.equal(afterGap.streak.best, 3);
      assert.equal(afterGap.streak.totalDays, 4);
      assert.equal(afterGap.streak.stampProgress, 4);

      mgr.recordSessionComplete("starStep", 2, 100, CREATURE_IDS, () => 0, { dateKey: "2026-11-26" });
      mgr.recordSessionComplete("starStep", 2, 100, CREATURE_IDS, () => 0, { dateKey: "2026-11-27" });
      const day7 = mgr.recordSessionComplete("starStep", 2, 100, CREATURE_IDS, () => 0, { dateKey: "2026-11-28" });
      assert.equal(day7.streak.totalDays, 7);
      assert.equal(day7.streak.stampProgress, STREAK_STAMP_CYCLE);
      assert.equal(day7.streak.stampCycleCount, 1);
      assert.equal(day7.streak.current, 4);
      assert.equal(day7.streak.best, 4);

      const day8 = mgr.recordSessionComplete("starStep", 2, 100, CREATURE_IDS, () => 0, { dateKey: "2026-11-29" });
      assert.equal(day8.streak.totalDays, 8);
      assert.equal(day8.streak.stampProgress, 1);
      assert.equal(day8.streak.stampCycleCount, 1);
      assert.equal(day8.streak.current, 5);
      assert.equal(day8.streak.best, 5);

      const clockSkew = updateStreakState(mgr.getActiveProfile().streak, "2026-11-24");
      assert.equal(clockSkew.changed, false);
      assert.equal(clockSkew.reason, "clock_skew");
      assert.equal(clockSkew.streak.current, 5);
      assert.equal(clockSkew.streak.totalDays, 8);
      assert.equal(clockSkew.streak.lastPlayDate, "2026-11-29");
    });

    it("migrates v2 saves to v3 and sanitizes corrupt daily and streak structures", () => {
      const backend = createMemoryBackend();
      backend.setItem(
        STORAGE_KEY,
        JSON.stringify({
          version: 2,
          activeProfileId: "chick",
          muted: false,
          profiles: {
            chick: {
              stars: 14,
              eggProgress: 2,
              creatures: ["lumi_comet"],
              favoriteCreatureId: "lumi_comet",
              games: { starStep: { skill: 2.4, plays: 5 } }
            },
            fox: {
              stars: 20,
              eggProgress: 1,
              daily: {
                dateKey: "2026-02-30",
                bonusClaimed: true,
                missions: [{ gameId: "invalidGame", type: "play", target: -1, progress: "NaN" }]
              },
              streak: {
                current: -5,
                best: "NaN",
                totalDays: "abc",
                lastPlayDate: "2026-02-30",
                crowns: -3,
                recentDates: ["2026-11-28", "2026-11-28", "2026-02-30", null, "2026-11-27"]
              }
            },
            cat: {
              daily: {
                dateKey: "2026-11-29",
                bonusClaimed: true,
                missions: [
                  { gameId: "starStep", type: "play", target: 1, progress: 1, completed: true },
                  { gameId: "hiraganaBeat", type: "stars", target: 2, progress: "NaN", completed: true },
                  { gameId: "numBeam", type: "combo", target: 3, progress: 99, completed: false }
                ]
              }
            }
          }
        })
      );

      const mgr = new StorageManager(backend);
      assert.equal(mgr.state.version, CURRENT_SCHEMA_VERSION);
      assert.equal(CURRENT_SCHEMA_VERSION, 5);

      const chick = mgr.state.profiles.chick;
      assert.equal(chick.stars, 14);
      assert.equal(chick.eggProgress, 2);
      assert.equal(chick.daily.missions.length, 3);
      assert.equal(chick.daily.bonusClaimed, false);
      assert.equal(chick.streak.current, 0);
      assert.equal(chick.streak.crowns, 0);

      const fox = mgr.state.profiles.fox;
      assert.equal(isValidDateKey(fox.daily.dateKey), true);
      assert.equal(fox.daily.missions.length, 3);
      assert.equal(fox.daily.bonusClaimed, false);
      assert.equal(fox.streak.current, 0);
      assert.equal(fox.streak.best, 0);
      assert.equal(fox.streak.totalDays, 0);
      assert.equal(fox.streak.lastPlayDate, null);
      assert.equal(fox.streak.crowns, 0);
      assert.deepEqual(fox.streak.recentDates, ["2026-11-27", "2026-11-28"]);

      const cat = mgr.state.profiles.cat;
      assert.equal(cat.daily.missions[1].progress, 0);
      assert.equal(cat.daily.missions[1].completed, false);
      assert.equal(cat.daily.missions[2].progress, 3);
      assert.equal(cat.daily.missions[2].completed, true);
      assert.equal(cat.daily.bonusClaimed, false);

      const dupDaily = sanitizeDailyState({
        dateKey: "2026-11-29",
        bonusClaimed: false,
        missions: [
          { gameId: "starStep", type: "play", target: 1, progress: 1 },
          { gameId: "starStep", type: "stars", target: 2, progress: 0 },
          { gameId: "numBeam", type: "combo", target: 3, progress: 0 }
        ]
      }, "chick", null, "2026-11-29");
      assert.equal(new Set(dupDaily.missions.map((m) => m.gameId)).size, 3);

      const cleanStreak = sanitizeStreakState({
        current: 2,
        best: 1,
        totalDays: 0,
        lastPlayDate: "2026-11-29",
        crowns: "3",
        recentDates: ["2026-11-29", "2026-11-29", "bad"]
      });
      assert.equal(cleanStreak.best, 2);
      assert.equal(cleanStreak.totalDays, 1);
      assert.equal(cleanStreak.crowns, 3);
      assert.deepEqual(cleanStreak.recentDates, ["2026-11-29"]);
    });

    it("migrates v3 saves to v4, sanitizes creatureBonds against prototype pollution/invalid entries, pets unlocked Lumis, and adds +5 bond on duplicate hatch", () => {
      assert.deepEqual(BOND_LEVEL_THRESHOLDS, [0, 3, 10, 20]);
      assert.equal(BOND_DUPLICATE_HATCH_POINTS, 5);

      assert.equal(getBondLevel(0), 0);
      assert.equal(getBondLevel(2), 0);
      assert.equal(getBondLevel(3), 1);
      assert.equal(getBondLevel(9), 1);
      assert.equal(getBondLevel(10), 2);
      assert.equal(getBondLevel(19), 2);
      assert.equal(getBondLevel(20), 3);
      assert.equal(getBondLevel(-5), 0);
      assert.equal(getBondLevel(NaN), 0);

      const sum1 = getBondSummary(6);
      assert.equal(sum1.level, 1);
      assert.equal(sum1.nextThreshold, 10);
      assert.equal(sum1.remainingToNext, 4);
      assert.equal(sum1.isMax, false);
      const sum3 = getBondSummary(25);
      assert.equal(sum3.level, 3);
      assert.equal(sum3.isMax, true);
      assert.equal(sum3.progressPct, 100);

      const polluted = JSON.parse('{"__proto__":99,"constructor":12,"lumi_bunny":10,"lumi_locked":5,"lumi_fox":3.5,"lumi_owl":-2,"lumi_cat":"7"}');
      const cleanBonds = sanitizeCreatureBonds(polluted, ["lumi_bunny", "lumi_fox", "lumi_owl", "lumi_cat"]);
      assert.deepEqual(cleanBonds, { lumi_bunny: 10 });
      assert.equal(Object.prototype.hasOwnProperty.call(cleanBonds, "__proto__"), false);

      const backend = createMemoryBackend();
      backend.setItem(
        STORAGE_KEY,
        JSON.stringify({
          version: 3,
          activeProfileId: "chick",
          muted: true,
          profiles: {
            chick: {
              stars: 10,
              eggProgress: 0,
              creatures: ["lumi_bunny"],
              favoriteCreatureId: "lumi_bunny"
            }
          }
        })
      );

      const mgr = new StorageManager(backend);
      assert.equal(mgr.state.version, CURRENT_SCHEMA_VERSION);
      assert.deepEqual(mgr.getActiveProfile().creatureBonds, {});

      const rejected = mgr.petCreature("lumi_rainbow", 1);
      assert.equal(rejected.accepted, false);
      assert.equal(rejected.unlocked, false);

      mgr.petCreature("lumi_bunny", 1);
      mgr.petCreature("lumi_bunny", 1);
      const lv1 = mgr.petCreature("lumi_bunny", 1);
      assert.equal(lv1.accepted, true);
      assert.equal(lv1.points, 3);
      assert.equal(lv1.level, 1);
      assert.equal(lv1.leveledUp, true);

      const reloaded = new StorageManager(backend);
      assert.equal(reloaded.getCreatureBond("lumi_bunny").points, 3);
      assert.equal(reloaded.getCreatureBond("lumi_bunny").level, 1);

      reloaded.getActiveProfile().creatures = [...CREATURE_IDS];
      reloaded.getActiveProfile().eggProgress = EGG_GOAL - 1;
      const dupRes = reloaded.recordSessionComplete("starStep", 1, 100, CREATURE_IDS, () => 0);
      assert.equal(dupRes.hatchedCreatureId, CREATURE_IDS[0]);
      assert.equal(dupRes.isNewCreature, false);
      assert.ok(dupRes.bondResult && dupRes.bondResult.accepted);
      assert.equal(dupRes.bondResult.added, 5);
      assert.equal(dupRes.bondResult.points, 8);
      assert.equal(reloaded.getCreatureBond(CREATURE_IDS[0]).points, 8);
    });

    it("defines 8 hiragana badges, migrates v4 saves with retroactive unlock (no new spam), resists prototype pollution, and tracks newly unlocked / equipped / seen badges", () => {
      assert.equal(CURRENT_SCHEMA_VERSION, 5);
      assert.equal(BADGE_DEFINITIONS.length, 8);
      const ids = BADGE_DEFINITIONS.map((b) => b.id);
      assert.equal(new Set(ids).size, 8);
      for (const b of BADGE_DEFINITIONS) {
        assert.ok(["stars", "combo", "creatures"].includes(b.axis));
        assert.ok(Number.isInteger(b.target) && b.target > 0);
        assert.equal(/[一-龯ァ-ヶ]/.test(b.title), false, `badge title must use hiragana: ${b.title}`);
        assert.equal(/[一-龯ァ-ヶ]/.test(b.hint), false, `badge hint must use hiragana: ${b.hint}`);
      }

      assert.equal(getProfileMaxBestCombo(null), 0);
      assert.equal(getProfileMaxBestCombo({
        games: {
          starStep: { bestCombo: 2 },
          numBeam: { bestCombo: 9 },
          readHop: { bestCombo: "NaN" }
        }
      }), 9);

      const pollutedBadges = JSON.parse('{"unlocked":["stars_10","stars_10","__proto__","invalid"],"newIds":["constructor","combo_8"],"equippedId":"creatures_24"}');
      const sanitized = sanitizeBadgesState(pollutedBadges, {
        stars: 32,
        creatures: ["lumi_bunny", "lumi_cat"],
        games: { starStep: { bestCombo: 4 } }
      });
      assert.equal(Object.prototype.hasOwnProperty.call(sanitized, "__proto__"), false);
      assert.ok(sanitized.unlocked.includes("stars_10"));
      assert.ok(sanitized.unlocked.includes("stars_30"));
      assert.ok(sanitized.unlocked.includes("combo_3"));
      assert.ok(sanitized.unlocked.includes("creatures_1"));
      assert.equal(sanitized.unlocked.includes("combo_8"), false);
      assert.deepEqual(sanitized.newIds, []);
      assert.equal(sanitized.equippedId, null);

      const backend = createMemoryBackend();
      backend.setItem(
        STORAGE_KEY,
        JSON.stringify({
          version: 4,
          activeProfileId: "chick",
          muted: true,
          profiles: {
            chick: {
              stars: 15,
              eggProgress: 2,
              creatures: ["lumi_bunny"],
              games: {
                hiraganaBeat: { skill: 2.0, plays: 2, bestCombo: 3 }
              }
            }
          }
        })
      );
      const mgr = new StorageManager(backend);
      assert.equal(mgr.state.version, 5);
      const initialSummary = mgr.getBadgesSummary();
      assert.equal(initialSummary.unlockedCount, 3);
      assert.equal(initialSummary.newCount, 0);
      assert.deepEqual(initialSummary.newIds, []);
      assert.equal(initialSummary.equippedId, null);

      assert.equal(mgr.setEquippedBadge("stars_100"), null);
      assert.equal(mgr.setEquippedBadge("__proto__"), null);
      assert.equal(mgr.setEquippedBadge("stars_10"), "stars_10");
      assert.equal(new StorageManager(backend).getBadgesSummary().equippedId, "stars_10");

      mgr.getActiveProfile().stars = 28;
      const reward = mgr.recordSessionComplete("numBeam", 3, 100, CREATURE_IDS, () => 0, { bestCombo: 8 });
      const newlyIds = reward.newlyUnlockedBadges.map((b) => b.id);
      assert.deepEqual(newlyIds, ["stars_30", "combo_8"]);
      assert.equal(reward.badges.unlockedCount, 5);
      assert.equal(reward.badges.newCount, 2);
      assert.deepEqual(reward.badges.newIds, ["stars_30", "combo_8"]);

      const reward2 = mgr.recordSessionComplete("numBeam", 1, 100, CREATURE_IDS, () => 0, { bestCombo: 8 });
      assert.equal(reward2.newlyUnlockedBadges.length, 0);

      const afterPartial = mgr.markBadgesSeen(["stars_30", "invalid"]);
      assert.deepEqual(afterPartial.newIds, ["combo_8"]);
      const afterAll = mgr.markBadgesSeen();
      assert.deepEqual(afterAll.newIds, []);
      assert.equal(new StorageManager(backend).getBadgesSummary().newCount, 0);

      const evalRes = evaluateBadges({ stars: 7, creatures: [], games: { starStep: { bestCombo: 2 } } });
      const s10 = evalRes.items.find((i) => i.id === "stars_10");
      assert.equal(s10.current, 7);
      assert.equal(s10.remaining, 3);
      assert.equal(s10.unlocked, false);
      assert.equal(s10.progressPct, 70);
    });

    it("accumulates dailyLogs across same-day plays, migrates legacy recentDates, prunes >14 days, blocks prototype pollution, and builds 7-day calendar across month/year boundaries", () => {
      const backend = createMemoryBackend();
      const mgr = new StorageManager(backend);
      const dayKey = "2026-03-02";

      mgr.recordSessionComplete("starStep", 2, 80, CREATURE_IDS, () => 0, { dateKey: dayKey });
      mgr.recordSessionComplete("spinGate", 3, 100, CREATURE_IDS, () => 0, { dateKey: dayKey });

      const calMonth = getWeeklyStampCalendar(mgr.getActiveProfile(), dayKey);
      assert.equal(calMonth.days.length, 7);
      assert.equal(calMonth.days[0].dateKey, "2026-02-24");
      assert.equal(calMonth.days[6].dateKey, "2026-03-02");
      assert.equal(calMonth.days[6].isToday, true);
      assert.equal(calMonth.days[6].stamped, true);
      assert.equal(calMonth.days[6].plays, 2);
      assert.equal(calMonth.days[6].stars, 5);
      assert.equal(calMonth.days[6].avgAccuracy, 90);
      assert.equal(calMonth.activeDays, 1);
      assert.equal(calMonth.totalPlays, 2);
      assert.equal(calMonth.totalStars, 5);
      assert.equal(calMonth.playedToday, true);

      const adv = mgr.getDailyAdventure(dayKey);
      for (const m of adv.missions) {
        if (!m.completed) {
          mgr.recordSessionComplete(m.gameId, 3, 95, CREATURE_IDS, () => 0, { dateKey: dayKey, bestCombo: 5 });
        }
      }
      const calReloaded = getWeeklyStampCalendar(new StorageManager(backend).getActiveProfile(), dayKey);
      assert.equal(calReloaded.days[6].crown, true);
      assert.ok(calReloaded.days[6].plays >= 3);

      const yearCal = getWeeklyStampCalendar({
        lastPlayDate: "2026-01-01",
        current: 2,
        best: 2,
        totalDays: 2,
        recentDates: ["2025-12-31", "2026-01-01"],
        dailyLogs: {
          "2025-12-31": { plays: 1, stars: 2, accSum: 80, accCount: 1, crown: false },
          "2026-01-01": { plays: 2, stars: 6, accSum: 190, accCount: 2, crown: true }
        }
      }, "2026-01-03");
      assert.equal(yearCal.days[0].dateKey, "2025-12-28");
      assert.equal(yearCal.days[3].dateKey, "2025-12-31");
      assert.equal(yearCal.days[4].dateKey, "2026-01-01");
      assert.equal(yearCal.days[4].crown, true);
      assert.equal(yearCal.days[6].dateKey, "2026-01-03");
      assert.equal(yearCal.activeDays, 2);
      assert.equal(yearCal.currentStreak, 0);

      const legacyCal = getWeeklyStampCalendar({
        lastPlayDate: "2026-11-29",
        current: 2,
        best: 2,
        totalDays: 2,
        recentDates: ["2026-11-28", "2026-11-29"]
      }, "2026-11-29");
      assert.equal(legacyCal.days[5].stamped, true);
      assert.equal(legacyCal.days[5].plays, 1);
      assert.equal(legacyCal.days[5].avgAccuracy, null);
      assert.equal(legacyCal.days[6].stamped, true);

      const pollutedStreak = JSON.parse(
        '{"lastPlayDate":"2026-11-20","current":1,"best":1,"totalDays":1,"recentDates":["2026-11-20"],"dailyLogs":{"__proto__":{"plays":99},"constructor":{"plays":99},"2026-10-01":{"plays":5,"stars":9},"2026-11-20":{"plays":2,"stars":4,"accSum":170,"accCount":2,"crown":true}}}'
      );
      const cleaned = sanitizeStreakState(pollutedStreak);
      assert.equal(Object.prototype.hasOwnProperty.call(cleaned.dailyLogs, "__proto__"), false);
      assert.equal(Object.prototype.hasOwnProperty.call(cleaned.dailyLogs, "constructor"), false);
      assert.equal(Boolean(cleaned.dailyLogs["2026-10-01"]), false);
      assert.deepEqual(cleaned.dailyLogs["2026-11-20"], {
        plays: 2,
        stars: 4,
        accSum: 170,
        accCount: 2,
        crown: true
      });

      const sixteenLogs = {};
      for (let d = 1; d <= 16; d++) {
        const dk = `2026-11-${String(d).padStart(2, "0")}`;
        sixteenLogs[dk] = { plays: 1, stars: 1, accSum: 100, accCount: 1, crown: false };
      }
      const pruned14 = sanitizeStreakState({ lastPlayDate: "2026-11-16", dailyLogs: sixteenLogs });
      assert.equal(Object.keys(pruned14.dailyLogs).length, 14);
      assert.equal(Boolean(pruned14.dailyLogs["2026-11-01"]), false);
      assert.equal(Boolean(pruned14.dailyLogs["2026-11-02"]), false);
      assert.equal(Boolean(pruned14.dailyLogs["2026-11-03"]), true);
      assert.equal(Boolean(pruned14.dailyLogs["2026-11-16"]), true);
    });

    it("manages device-wide playLimitMinutes (OFF/10/15), caps step elapsedMs, resets across date change, resists clock skew, and persists across profile switches", () => {
      assert.deepEqual(PLAY_LIMIT_OPTIONS, [0, 10, 15]);
      assert.equal(sanitizePlayLimitMinutes(0), 0);
      assert.equal(sanitizePlayLimitMinutes(10), 10);
      assert.equal(sanitizePlayLimitMinutes(15), 15);
      assert.equal(sanitizePlayLimitMinutes("10"), 10);
      assert.equal(sanitizePlayLimitMinutes(99), 0);
      assert.equal(sanitizePlayLimitMinutes(-5), 0);
      assert.equal(sanitizePlayLimitMinutes(NaN), 0);

      const backend = createMemoryBackend();
      backend.setItem(
        STORAGE_KEY,
        JSON.stringify({
          version: 5,
          activeProfileId: "chick",
          muted: true,
          profiles: {
            chick: {
              stars: 21,
              eggProgress: 3,
              creatures: ["lumi_bunny", "lumi_owl"]
            }
          }
        })
      );
      const mgr = new StorageManager(backend);
      assert.equal(mgr.state.version, 5);
      assert.equal(mgr.getPlayLimitMinutes(), 0);
      assert.equal(mgr.getActiveProfile().stars, 21);
      assert.equal(mgr.getActiveProfile().creatures.length, 2);

      const today = "2026-11-29";
      const tomorrow = "2026-11-30";
      const yesterday = "2026-11-28";

      mgr.recordPlayElapsedMs(5000, today);
      let st = mgr.getPlayTimeStatus(today);
      assert.equal(st.enabled, false);
      assert.equal(st.reached, false);
      assert.equal(st.elapsedMs, 5000);

      const capped = addPlayElapsedMs({ dateKey: today, elapsedMs: 1000, extraMinutesToday: 0 }, 999999, today);
      assert.equal(capped.elapsedMs, 1000 + MAX_PLAY_ELAPSED_STEP_MS);
      const negIgnored = addPlayElapsedMs(capped, -5000, today);
      assert.equal(negIgnored.elapsedMs, capped.elapsedMs);
      const nanIgnored = addPlayElapsedMs(capped, Number.NaN, today);
      assert.equal(nanIgnored.elapsedMs, capped.elapsedMs);

      assert.equal(mgr.setPlayLimitMinutes(10), 10);
      for (let i = 0; i < 119; i++) {
        st = mgr.recordPlayElapsedMs(5000, today);
      }
      assert.equal(st.elapsedMs, 600000);
      assert.equal(st.reached, true);
      assert.equal(st.remainingMs, 0);

      mgr.setActiveProfile("fox");
      assert.equal(mgr.getPlayLimitMinutes(), 10);
      assert.equal(mgr.getPlayTimeStatus(today).reached, true);
      mgr.resetActiveProfile();
      assert.equal(mgr.getPlayTimeStatus(today).reached, true);

      const reloaded = new StorageManager(backend);
      assert.equal(reloaded.getPlayLimitMinutes(), 10);
      assert.equal(reloaded.getPlayTimeStatus(today).elapsedMs, 600000);
      assert.equal(reloaded.getPlayTimeStatus(today).reached, true);

      const extended = reloaded.extendPlayTimeMinutes(5, today);
      assert.equal(extended.extraMinutesToday, 5);
      assert.equal(extended.effectiveLimitMinutes, 15);
      assert.equal(extended.reached, false);
      assert.equal(extended.remainingMs, 300000);

      const skewed = sanitizePlayTimeState(reloaded.state.playTime, yesterday);
      assert.equal(skewed.dateKey, today);
      assert.equal(skewed.elapsedMs, 600000);
      assert.equal(skewed.extraMinutesToday, 5);

      const nextDayStatus = reloaded.getPlayTimeStatus(tomorrow);
      assert.equal(nextDayStatus.dateKey, tomorrow);
      assert.equal(nextDayStatus.elapsedMs, 0);
      assert.equal(nextDayStatus.extraMinutesToday, 0);
      assert.equal(nextDayStatus.limitMinutes, 10);
      assert.equal(nextDayStatus.reached, false);

      reloaded.recordPlayElapsedMs(5000, tomorrow);
      const afterReset = reloaded.resetTodayPlayTime(tomorrow);
      assert.equal(afterReset.elapsedMs, 0);
      assert.equal(afterReset.extraMinutesToday, 0);
      assert.equal(afterReset.limitMinutes, 10);
    });

    it("handles QuotaExceededError compaction/fallback, creature whitelist pollution, future-date repair, and multi-hatch", () => {
      const store = new Map();
      let setAttempts = 0;
      const quotaThenOkBackend = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => {
          setAttempts += 1;
          if (setAttempts === 1) {
            const e = new Error("Quota exceeded");
            e.name = "QuotaExceededError";
            throw e;
          }
          store.set(k, String(v));
        }
      };
      const mgrQ = new StorageManager(quotaThenOkBackend);
      for (let d = 1; d <= 14; d++) {
        mgrQ.recordSessionComplete("starStep", 2, 100, CREATURE_IDS, () => 0, {
          dateKey: `2026-11-${String(d).padStart(2, "0")}`
        });
      }
      setAttempts = 0;
      const savedOk = mgrQ.save();
      assert.equal(savedOk, true);
      assert.ok(setAttempts >= 2, "must retry with compacted state");
      assert.equal(mgrQ.saveFailed, false);
      assert.ok(Object.keys(mgrQ.getActiveProfile().streak.dailyLogs).length <= 7);

      const alwaysFailBackend = {
        getItem: () => null,
        setItem: () => {
          const e = new Error("Quota exceeded");
          e.name = "QuotaExceededError";
          throw e;
        }
      };
      const mgrFail = new StorageManager(alwaysFailBackend);
      assert.equal(mgrFail.save(), false);
      assert.equal(mgrFail.saveFailed, true);
      assert.equal(mgrFail.storageAvailable, false);

      const corruptProfile = JSON.parse(JSON.stringify({
        stars: 5,
        eggProgress: 0,
        creatures: [
          "__proto__",
          "constructor",
          "fake_id_1",
          ...CREATURE_IDS,
          ...Array.from({ length: 80 }, (_, i) => `bogus_${i}`)
        ],
        streak: {
          current: 50,
          best: 50,
          totalDays: 50,
          lastPlayDate: "2099-01-01",
          recentDates: ["2099-01-01", "2026-11-28"],
          dailyLogs: {
            "2099-01-01": { plays: 5, stars: 10 },
            "2026-11-28": { plays: 1, stars: 2 }
          }
        }
      }));
      const clean = sanitizeProfile(corruptProfile, PROFILES[0]);
      assert.equal(clean.creatures.length, CREATURE_IDS.length);
      assert.equal(clean.creatures.includes("__proto__"), false);
      assert.equal(clean.creatures.includes("fake_id_1"), false);
      assert.equal(clean.badges.unlocked.includes("creatures_24"), true);

      const partialCorrupt = sanitizeProfile({
        creatures: ["lumi_bunny", "__proto__", ...Array.from({ length: 100 }, (_, i) => `fake_${i}`)]
      }, PROFILES[0]);
      assert.deepEqual(partialCorrupt.creatures, ["lumi_bunny"]);
      assert.equal(partialCorrupt.badges.unlocked.includes("creatures_24"), false);

      const futureRepair = updateStreakState({
        current: 10,
        best: 10,
        totalDays: 10,
        lastPlayDate: "2099-01-01",
        recentDates: ["2099-01-01"],
        dailyLogs: { "2099-01-01": { plays: 3, stars: 9 } }
      }, "2026-11-29");
      assert.equal(futureRepair.changed, true);
      assert.equal(futureRepair.repaired, true);
      assert.equal(futureRepair.streak.lastPlayDate, "2026-11-29");

      const multiMgr = new StorageManager(createMemoryBackend());
      multiMgr.getActiveProfile().eggProgress = EGG_GOAL - 1;
      const multiRes = multiMgr.recordSessionComplete("starStep", 6, 100, CREATURE_IDS, () => 0);
      assert.equal(multiRes.hatchedCreatureIds.length, 2);
      assert.equal(multiRes.hatchedEvents.length, 2);
    });
  });
}
