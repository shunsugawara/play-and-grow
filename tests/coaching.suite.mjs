import { buildParentCoachingAdvice } from "../js/ui/parentDashboard.js";

function createEmptyGames(initialSkill = 1.5) {
  return {
    starStep: { skill: initialSkill, plays: 0, hits: 0, misses: 0, bestCombo: 0, history: [{ ts: 0, skill: initialSkill, accuracy: 100 }] },
    spinGate: { skill: initialSkill, plays: 0, hits: 0, misses: 0, bestCombo: 0, history: [{ ts: 0, skill: initialSkill, accuracy: 100 }] },
    orbitCatch: { skill: initialSkill, plays: 0, hits: 0, misses: 0, bestCombo: 0, history: [{ ts: 0, skill: initialSkill, accuracy: 100 }] },
    hiraganaBeat: { skill: initialSkill, plays: 0, hits: 0, misses: 0, bestCombo: 0, history: [{ ts: 0, skill: initialSkill, accuracy: 100 }] },
    kanjiSlash: { skill: initialSkill, plays: 0, hits: 0, misses: 0, bestCombo: 0, history: [{ ts: 0, skill: initialSkill, accuracy: 100 }] },
    readHop: { skill: initialSkill, plays: 0, hits: 0, misses: 0, bestCombo: 0, history: [{ ts: 0, skill: initialSkill, accuracy: 100 }] },
    numBeam: { skill: initialSkill, plays: 0, hits: 0, misses: 0, bestCombo: 0, history: [{ ts: 0, skill: initialSkill, accuracy: 100 }] }
  };
}

export function registerCoachingTests({ describe, it, assert }) {
  describe("ParentDashboard Coaching Pure Logic", () => {
    it("excludes dummy history[0] and handles unplayed quadrant across all 3 profiles", () => {
      for (const [profileId, initialSkill, expectedFragment] of [
        ["chick", 1.5, "5さいぴったり"],
        ["fox", 4.5, "7さい向け"],
        ["cat", 2.5, "お子さまのペース"]
      ]) {
        const advice = buildParentCoachingAdvice({
          profile: { id: profileId, games: createEmptyGames(initialSkill) },
          dateKey: "2026-11-29"
        });
        assert.equal(advice.tone, "unplayed", `expected unplayed for ${profileId}`);
        assert.ok(advice.praiseLine.includes("まだプレイきろくはありません"));
        assert.ok(advice.praiseLine.includes(expectedFragment), `expected profile copy for ${profileId}`);
        assert.equal(advice.praiseLine.includes("100%"), false, "must not leak dummy history[0] 100% accuracy");
        assert.ok(advice.adviceLine.length > 0);
        assert.ok(typeof advice.focusGameId === "string" && advice.focusGameId.length > 0);
      }

      // 不正・null プロファイル入力でもクラッシュせず chick の unplayed へ安全フォールバック
      const safeNull = buildParentCoachingAdvice();
      assert.equal(safeNull.tone, "unplayed");
      assert.ok(safeNull.praiseLine.includes("まだプレイきろくはありません"));
    });

    it("selects high (>=85%), steady (70..84%), and effort (<70%) quadrants accurately across profiles", () => {
      // 境界値: 85% -> high, 84% -> steady, 70% -> steady, 69% -> effort
      const makeProfileWithAcc = (profileId, gameId, hits, misses, extra = {}) => {
        const games = createEmptyGames(profileId === "fox" ? 4.5 : profileId === "cat" ? 2.5 : 1.5);
        games[gameId] = {
          skill: 5.2,
          plays: 2,
          hits,
          misses,
          bestCombo: extra.bestCombo ?? 2,
          history: [
            { ts: 0, skill: 4.5, accuracy: 100 },
            { ts: 1000, skill: 5.2, accuracy: Math.round((hits / (hits + misses)) * 100) }
          ]
        };
        return {
          id: profileId,
          games,
          streak: extra.streak || { current: 1, best: 1, totalDays: 1, lastPlayDate: "2026-11-29", dailyLogs: {} }
        };
      };

      // high 境界 (85%) across chick/fox/cat
      for (const pid of ["chick", "fox", "cat"]) {
        const resHigh = buildParentCoachingAdvice({
          profile: makeProfileWithAcc(pid, "numBeam", 17, 3, {
            bestCombo: 5,
            streak: {
              current: 1,
              best: 1,
              totalDays: 1,
              lastPlayDate: "2026-11-29",
              recentDates: ["2026-11-29"],
              dailyLogs: { "2026-11-29": { plays: 2, stars: 6, accSum: 170, accCount: 2, crown: false } }
            }
          }),
          dateKey: "2026-11-29"
        });
        assert.equal(resHigh.tone, "high");
        assert.ok(resHigh.praiseLine.includes("85%"));
        assert.ok(resHigh.praiseLine.includes("きょう2回・⭐6個"));
        assert.ok(resHigh.praiseLine.includes("最大5コンボ"));
        assert.ok(resHigh.adviceLine.length > 0);
      }

      // 84% は steady 帯へ落ちる
      const boundary84 = buildParentCoachingAdvice({
        profile: makeProfileWithAcc("fox", "starStep", 21, 4),
        dateKey: "2026-11-29"
      });
      assert.equal(boundary84.tone, "steady");
      assert.ok(boundary84.praiseLine.includes("84%"));

      // steady 境界 (70%) across chick/fox/cat
      for (const pid of ["chick", "fox", "cat"]) {
        const resSteady = buildParentCoachingAdvice({
          profile: makeProfileWithAcc(pid, "starStep", 7, 3),
          dateKey: "2026-11-29"
        });
        assert.equal(resSteady.tone, "steady");
        assert.ok(resSteady.praiseLine.includes("70%"));
        assert.ok(resSteady.adviceLine.length > 0);
      }

      // 69% -> effort 帯 across chick/fox/cat
      const boundary69 = buildParentCoachingAdvice({
        profile: makeProfileWithAcc("chick", "readHop", 9, 4),
        dateKey: "2026-11-29"
      });
      assert.equal(boundary69.tone, "effort");
      assert.ok(boundary69.praiseLine.includes("69%"));

      for (const pid of ["chick", "fox", "cat"]) {
        const resEffort = buildParentCoachingAdvice({
          profile: makeProfileWithAcc(pid, "readHop", 1, 3),
          dateKey: "2026-11-29"
        });
        assert.equal(resEffort.tone, "effort");
        assert.ok(resEffort.praiseLine.includes("25%"));
        assert.ok(resEffort.adviceLine.includes("褒め") || resEffort.adviceLine.includes("認め"));
      }
    });

    it("prioritizes age-appropriate focusGameId and computes deltaSkill without history[0] distortion", () => {
      // chick は writing 軸で hiraganaBeat を優先、fox は kanjiSlash を優先
      const gamesWritingFocus = createEmptyGames(4.5);
      for (const id of ["spinGate", "orbitCatch", "starStep", "readHop", "numBeam"]) {
        gamesWritingFocus[id].plays = 1;
        gamesWritingFocus[id].skill = 7.0;
        gamesWritingFocus[id].hits = 8;
        gamesWritingFocus[id].misses = 1;
      }
      // writing (hiraganaBeat & kanjiSlash) は plays=0, skill=4.5 で成長フォーカス軸
      const foxAdvice = buildParentCoachingAdvice({
        profile: { id: "fox", games: gamesWritingFocus },
        dateKey: "2026-11-29"
      });
      assert.equal(foxAdvice.focusGameId, "kanjiSlash");

      const chickAdvice = buildParentCoachingAdvice({
        profile: { id: "chick", games: gamesWritingFocus },
        dateKey: "2026-11-29"
      });
      assert.equal(chickAdvice.focusGameId, "hiraganaBeat");

      // bestCombo < 3 かつ deltaSkill >= 0.2 のときは Lv+X.X 表記が出る
      const deltaProfile = {
        id: "cat",
        games: {
          ...createEmptyGames(2.5),
          spinGate: {
            skill: 3.1,
            plays: 1,
            hits: 8,
            misses: 2,
            bestCombo: 2,
            history: [
              { ts: 0, skill: 2.5, accuracy: 100 },
              { ts: 1000, skill: 3.1, accuracy: 80 }
            ]
          }
        }
      };
      const deltaAdvice = buildParentCoachingAdvice({ profile: deltaProfile, dateKey: "2026-11-29" });
      assert.equal(deltaAdvice.tone, "steady");
      assert.ok(deltaAdvice.praiseLine.includes("Lv+0.6"), `expected Lv+0.6 in "${deltaAdvice.praiseLine}"`);
    });
  });
}
