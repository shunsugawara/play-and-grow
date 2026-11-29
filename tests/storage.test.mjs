import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  StorageManager,
  EGG_GOAL,
  STORAGE_KEY,
  CURRENT_SCHEMA_VERSION,
  GAME_IDS
} from "../js/core/storage.js";
import { computeDomainScores } from "../js/core/dda.js";
import { CREATURES, CREATURE_IDS } from "../js/core/creatures.js";

function createMemoryBackend() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v))
  };
}

describe("StorageManager", () => {
  it("persists profiles, DDA attempts, egg hatching, and favorite creature", () => {
    const backend = createMemoryBackend();
    const mgr = new StorageManager(backend);

    // 初期状態は無音（移動中スマホ配慮）＆5さいプロファイル
    assert.equal(mgr.isMuted(), true);
    assert.equal(mgr.state.activeProfileId, "chick");
    assert.equal(mgr.getActiveProfile().games.starStep.skill, 1.5);

    // プロファイル切替
    mgr.setActiveProfile("fox");
    assert.equal(mgr.getActiveProfile().games.starStep.skill, 4.5);

    // DDA更新と永続化
    mgr.recordAttempt("starStep", { success: true, reactionMs: 600, targetMs: 1500 });
    assert.ok(mgr.getActiveProfile().games.starStep.skill > 4.5);

    // たまご孵化（EGG_GOAL=5スターで1体孵化）
    const reward = mgr.recordSessionComplete("starStep", EGG_GOAL, 100, CREATURE_IDS, () => 0);
    assert.equal(reward.hatchedCreatureId, CREATURE_IDS[0]);
    assert.equal(reward.isNewCreature, true);
    assert.equal(mgr.getActiveProfile().creatures.length, 1);

    // お気に入り相棒設定（未解放IDは無視、解放済みIDは保存）
    mgr.setFavoriteCreature(CREATURE_IDS[1]);
    assert.equal(mgr.getActiveProfile().favoriteCreatureId, null);
    mgr.setFavoriteCreature(CREATURE_IDS[0]);
    assert.equal(mgr.getActiveProfile().favoriteCreatureId, CREATURE_IDS[0]);

    // 再ロードしても維持される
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
        // version 欠損 (v0), readHop/trace系欠損, 破損値混入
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

    // ParentDashboard で行う計算・描画フォーマット (toFixed(1)) が全ゲームでクラッシュしない
    for (const id of GAME_IDS) {
      const g = chick.games[id];
      assert.ok(Number.isFinite(g.skill));
      assert.equal(typeof g.skill.toFixed(1), "string");
    }
    const scores = computeDomainScores(chick.games);
    assert.ok(Number.isFinite(scores.spatial) && Number.isFinite(scores.workingMemory));

    // fox の eggProgress=5 も 0 に正規化され、全ゲームが補完される
    const fox = mgr.getActiveProfile();
    assert.equal(fox.eggProgress, 0);
    assert.equal(fox.games.readHop.skill, 4.5);

    // プリミティブ・配列JSONでもフォールバックする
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

    // セッション開始時の missStreak リセット
    mgr.recordAttempt("starStep", { success: false });
    mgr.recordAttempt("starStep", { success: false });
    assert.equal(mgr.getGameStats("starStep").missStreak, 2);
    mgr.resetSessionMissStreak("starStep");
    assert.equal(mgr.getGameStats("starStep").missStreak, 0);

    // hiraganaBeat は重み 0.35 が自動適用され、12回成功しても 5歳(1.5) が 6.0 へ急騰しない
    for (let i = 0; i < 12; i++) {
      mgr.recordAttempt("hiraganaBeat", { success: true, reactionMs: 1400, targetMs: 3200 });
    }
    assert.ok(mgr.getGameStats("hiraganaBeat").skill < 3.5);

    // recordSessionComplete へ NaN や超過スターを渡しても NaN 汚染や eggProgress オーバーフローしない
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

    // 新規初期化で全プロファイル（chick:1.5, fox:4.5, cat:2.5）に numBeam が作られる
    const fresh = new StorageManager(createMemoryBackend());
    assert.equal(fresh.state.profiles.chick.games.numBeam.skill, 1.5);
    assert.equal(fresh.state.profiles.fox.games.numBeam.skill, 4.5);
    assert.equal(fresh.state.profiles.cat.games.numBeam.skill, 2.5);

    // 旧6ゲームのみのセーブデータ移行でも numBeam が自動補完される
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

    // recordAttempt と recordSessionComplete が正常動作し永続化される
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
});
