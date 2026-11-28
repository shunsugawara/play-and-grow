import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  READ_STORIES,
  chunkToReadingText,
  storyToFullReading,
  selectReadDeck,
  buildReadQuizChoices,
  evaluateReadChoice
} from "../js/games/readHopLogic.js";
import { getReadHopParams } from "../js/core/dda.js";

describe("ReadHop Logic & Story Data", () => {
  it("contains 24 valid stories across tiers 1 to 3 with ruby readings", () => {
    assert.equal(READ_STORIES.length, 24);
    const tiers = new Set(READ_STORIES.map((s) => s.tier));
    assert.deepEqual([...tiers].sort(), [1, 2, 3]);

    for (const st of READ_STORIES) {
      assert.ok(st.chunks.length >= 4 && st.chunks.length <= 6, `invalid chunk count for ${st.id}`);
      const full = storyToFullReading(st);
      assert.ok(full.length >= 10, `reading text too short for ${st.id}`);
      assert.ok(st.answer.id && st.answer.emoji && st.answer.label);
      assert.equal(st.distractors.length, 2);
      const ids = new Set([st.answer.id, ...st.distractors.map((d) => d.id)]);
      assert.equal(ids.size, 3, `duplicate choice id in ${st.id}`);
    }
  });

  it("converts kanji segments to hiragana readings using ruby", () => {
    const chunk = [{ base: "山", ruby: "やま" }, { base: "の" }, { base: "上", ruby: "うえ" }];
    assert.equal(chunkToReadingText(chunk), "やまのうえ");
  });

  it("selects unique deck respecting DDA maxTier and evaluates quiz choices", () => {
    const t1Deck = selectReadDeck(1, 4, () => 0.4);
    assert.equal(t1Deck.length, 4);
    assert.ok(t1Deck.every((s) => s.tier === 1));
    assert.equal(new Set(t1Deck.map((s) => s.id)).size, 4);

    const sample = READ_STORIES[0];
    const choices = buildReadQuizChoices(sample, () => 0.5);
    assert.equal(choices.length, 3);
    assert.equal(evaluateReadChoice(sample.answer.id, sample).correct, true);
    assert.equal(evaluateReadChoice(sample.distractors[0].id, sample).correct, false);
  });

  it("maps DDA skill to ReadHop tiers monotonically", () => {
    assert.equal(getReadHopParams(1.5).maxTier, 1);
    assert.equal(getReadHopParams(4.5).maxTier, 2);
    assert.equal(getReadHopParams(7.5).maxTier, 3);
  });
});
