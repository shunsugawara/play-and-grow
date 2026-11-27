import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { StorageManager, EGG_GOAL } from "../js/core/storage.js";
import { CREATURE_IDS } from "../js/core/creatures.js";

function createMemoryBackend() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v))
  };
}

describe("StorageManager", () => {
  it("persists profiles, DDA attempts, and egg hatching", () => {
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
    assert.equal(mgr.getActiveProfile().creatures.length, 1);

    // 再ロードしても維持される
    const reloaded = new StorageManager(backend);
    assert.equal(reloaded.state.activeProfileId, "fox");
    assert.equal(reloaded.getActiveProfile().creatures[0], CREATURE_IDS[0]);
  });
});
