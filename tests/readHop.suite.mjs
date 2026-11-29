import {
  READ_CATEGORIES,
  GRADE1_KANJI_LIST,
  READ_STORIES,
  RHYTHM_LABELS,
  chunkToReadingText,
  splitReadingTokens,
  splitChunkMoras,
  computeReadSessionStars,
  computeChunkSpeechDurationMs,
  evaluateReadRhythm,
  computeReadSessionSummary,
  storyToFullReading,
  selectReadDeck,
  buildReadQuizChoices,
  evaluateReadChoice
} from "../js/games/readHopLogic.js";
import { getReadHopParams } from "../js/core/dda.js";
import { createSeededRng } from "./pureHarness.mjs";

const KANJI_CHAR_RE = /[\u4E00-\u9FFF]/;
const ONLY_KANJI_RE = /^[\u4E00-\u9FFF]+$/;
const HIRAGANA_RUBY_RE = /^[ぁ-ゖー]+$/;
const GRADE1_KANJI_SET = new Set([...GRADE1_KANJI_LIST]);

export function registerReadHopTests({ describe, it, assert }) {
  describe("ReadHop Logic & Story Data", () => {
    it("contains at least 36 valid stories across tiers 1 to 3 with 4 categories per tier", () => {
      assert.ok(READ_STORIES.length >= 36, `expected >= 36 stories, got ${READ_STORIES.length}`);
      assert.equal(new Set(READ_STORIES.map((s) => s.id)).size, READ_STORIES.length, "duplicate story id");
      assert.equal(new Set(READ_STORIES.map((s) => s.answer.id)).size, READ_STORIES.length, "duplicate answer.id across stories");

      const tiers = new Set(READ_STORIES.map((s) => s.tier));
      assert.deepEqual([...tiers].sort(), [1, 2, 3]);

      for (const tier of [1, 2, 3]) {
        const tierStories = READ_STORIES.filter((s) => s.tier === tier);
        assert.ok(tierStories.length >= 12, `tier ${tier} should have >= 12 stories`);
        for (const cat of READ_CATEGORIES) {
          const catStories = tierStories.filter((s) => s.category === cat);
          assert.ok(catStories.length >= 3, `tier ${tier} category ${cat} should have >= 3 stories`);
        }
      }

      for (const st of READ_STORIES) {
        assert.ok(READ_CATEGORIES.includes(st.category), `invalid category for ${st.id}`);
        assert.ok(typeof st.prompt === "string" && st.prompt.length >= 10 && st.prompt.length <= 24, `invalid prompt for ${st.id}`);
        assert.ok(!KANJI_CHAR_RE.test(st.prompt), `prompt should avoid unrubied kanji for ${st.id}: ${st.prompt}`);
        assert.ok(st.chunks.length >= 4 && st.chunks.length <= 6, `invalid chunk count for ${st.id}`);
        const full = storyToFullReading(st);
        assert.ok(full.length >= 10, `reading text too short for ${st.id}`);
        assert.ok(st.answer.id && st.answer.emoji && st.answer.label);
        assert.equal(st.distractors.length, 2);
        assert.notEqual(st.sceneEmoji, st.answer.emoji, `sceneEmoji must not spoil answer.emoji in ${st.id}`);
        assert.equal(
          st.distractors.some((d) => d.emoji === st.sceneEmoji),
          false,
          `sceneEmoji must not duplicate distractor emoji in ${st.id}`
        );
        const ids = new Set([st.answer.id, ...st.distractors.map((d) => d.id)]);
        assert.equal(ids.size, 3, `duplicate choice id in ${st.id}`);
        const emojis = new Set([st.answer.emoji, ...st.distractors.map((d) => d.emoji)]);
        assert.equal(emojis.size, 3, `duplicate choice emoji in ${st.id}`);
        const labels = new Set([st.answer.label, ...st.distractors.map((d) => d.label)]);
        assert.equal(labels.size, 3, `duplicate choice label in ${st.id}`);

        const built = buildReadQuizChoices(st, createSeededRng(42));
        assert.equal(built.length, 3, `buildReadQuizChoices count in ${st.id}`);
        assert.equal(built.filter((c) => c.isCorrect).length, 1, `buildReadQuizChoices exact 1 correct in ${st.id}`);
        assert.equal(new Set(built.map((c) => c.id)).size, 3, `buildReadQuizChoices unique ids in ${st.id}`);

        for (const chunk of st.chunks) {
          const chunkText = chunkToReadingText(chunk);
          const strippedTail = chunkText.replace(/[。！]$/, "");
          assert.ok(!/[。！]/.test(strippedTail), `sentence terminator mid-chunk in ${st.id}: ${chunkText}`);
        }
        if (st.category === "story") {
          const sentenceEndCount = st.chunks.filter((c) => /[。！]$/.test(chunkToReadingText(c))).length;
          assert.equal(sentenceEndCount, 2, `story category must have 2 sentences in ${st.id}`);
        }
      }
    });

    it("uses only Grade-1 kanji (80 chars) with exact hiragana ruby and separated okurigana", () => {
      assert.equal(GRADE1_KANJI_SET.size, 80, "GRADE1_KANJI_LIST must have exactly 80 unique kanji");

      const usedKanji = new Set();
      for (const st of READ_STORIES) {
        for (const chunk of st.chunks) {
          for (const seg of chunk) {
            const hasKanji = KANJI_CHAR_RE.test(seg.base);
            if (st.tier === 1) {
              assert.equal(hasKanji, false, `tier 1 story ${st.id} must not use kanji: ${seg.base}`);
            }
            if (hasKanji) {
              assert.ok(ONLY_KANJI_RE.test(seg.base), `kanji segment must separate okurigana in ${st.id}: ${seg.base}`);
              assert.ok(typeof seg.ruby === "string" && HIRAGANA_RUBY_RE.test(seg.ruby), `missing/invalid ruby in ${st.id}: ${seg.base}`);
              for (const ch of seg.base) {
                assert.ok(GRADE1_KANJI_SET.has(ch), `non-grade-1 kanji "${ch}" in ${st.id}`);
                usedKanji.add(ch);
              }
            } else {
              assert.equal(seg.ruby, undefined, `non-kanji segment should not have ruby in ${st.id}: ${seg.base}`);
            }
          }
        }
      }
      assert.ok(usedKanji.size >= 40, `expected broad grade-1 kanji coverage (>=40), got ${usedKanji.size}`);
    });

    it("converts kanji segments to hiragana readings using ruby", () => {
      const chunk = [{ base: "山", ruby: "やま" }, { base: "の" }, { base: "上", ruby: "うえ" }];
      assert.equal(chunkToReadingText(chunk), "やまのうえ");
    });

    it("selects unique deck respecting DDA maxTier, category spread, answer uniqueness and evaluates quiz choices", () => {
      for (let seed = 1; seed <= 20; seed++) {
        const t1Deck = selectReadDeck(1, 4, createSeededRng(seed));
        assert.equal(t1Deck.length, 4);
        assert.ok(t1Deck.every((s) => s.tier === 1));
        assert.equal(new Set(t1Deck.map((s) => s.id)).size, 4);
        assert.equal(new Set(t1Deck.map((s) => s.answer.id)).size, 4);
        assert.equal(new Set(t1Deck.map((s) => s.category)).size, 4);

        const t2Deck = selectReadDeck(2, 4, createSeededRng(seed + 100));
        assert.equal(t2Deck.length, 4);
        assert.ok(t2Deck.every((s) => s.tier <= 2));
        assert.equal(t2Deck[0].tier, 1, "slot 0 for maxTier=2 should ease in with tier 1");
        assert.ok(t2Deck.slice(1).every((s) => s.tier === 2), "slots 1..3 for maxTier=2 should prioritize tier 2");
        assert.equal(new Set(t2Deck.map((s) => s.id)).size, 4);
        assert.equal(new Set(t2Deck.map((s) => s.answer.id)).size, 4);
        assert.equal(new Set(t2Deck.map((s) => s.category)).size, 4);

        const t3Deck = selectReadDeck(3, 4, createSeededRng(seed + 200));
        assert.equal(t3Deck.length, 4);
        assert.ok(t3Deck.every((s) => s.tier <= 3));
        assert.ok(t3Deck[0].tier <= 2, "slot 0 for maxTier=3 should ease in with tier <= 2");
        assert.ok(t3Deck.slice(1).every((s) => s.tier === 3), "slots 1..3 for maxTier=3 should prioritize tier 3");
        assert.equal(new Set(t3Deck.map((s) => s.id)).size, 4);
        assert.equal(new Set(t3Deck.map((s) => s.answer.id)).size, 4);
        assert.equal(new Set(t3Deck.map((s) => s.category)).size, 4);
      }

      const constDeck = selectReadDeck(3, 4, () => 0.4);
      assert.equal(constDeck.length, 4);
      assert.equal(new Set(constDeck.map((s) => s.category)).size, 4);
      assert.equal(new Set(constDeck.map((s) => s.answer.id)).size, 4);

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

    it("splits reading tokens and chunks into moras treating yoon as one beat and stripping punctuation", () => {
      assert.deepEqual(splitReadingTokens("ぴょんと、はねた！"), [
        { type: "mora", text: "ぴょ" },
        { type: "mora", text: "ん" },
        { type: "mora", text: "と" },
        { type: "punct", text: "、" },
        { type: "mora", text: "は" },
        { type: "mora", text: "ね" },
        { type: "mora", text: "た" },
        { type: "punct", text: "！" }
      ]);
      assert.deepEqual(splitReadingTokens(""), []);

      assert.deepEqual(splitChunkMoras([{ base: "あかい" }]), ["あ", "か", "い"]);
      assert.deepEqual(splitChunkMoras([{ base: "ぴょんと" }]), ["ぴょ", "ん", "と"]);
      assert.deepEqual(splitChunkMoras([{ base: "でんしゃが" }]), ["で", "ん", "しゃ", "が"]);
      assert.deepEqual(splitChunkMoras([{ base: "ぱくっと" }]), ["ぱ", "く", "っ", "と"]);
      assert.deepEqual(splitChunkMoras([{ base: "じょうず。" }]), ["じょ", "う", "ず"]);
      assert.deepEqual(splitChunkMoras([{ base: "みつけた！" }]), ["み", "つ", "け", "た"]);
      assert.deepEqual(splitChunkMoras([{ base: "たてて、" }]), ["た", "て", "て"]);
      assert.deepEqual(
        splitChunkMoras([{ base: "山", ruby: "やま" }, { base: "の" }]),
        ["や", "ま", "の"]
      );
      assert.deepEqual(
        splitChunkMoras([{ base: "お" }, { base: "日", ruby: "ひ" }, { base: "さまが" }]),
        ["お", "ひ", "さ", "ま", "が"]
      );
      assert.deepEqual(
        splitChunkMoras([{ base: "学", ruby: "がっ" }, { base: "校", ruby: "こう" }, { base: "へ" }]),
        ["が", "っ", "こ", "う", "へ"]
      );

      for (const st of READ_STORIES) {
        for (const chunk of st.chunks) {
          const moras = splitChunkMoras(chunk);
          assert.ok(moras.length >= 2 && moras.length <= 6, `unexpected mora count (${moras.length}) for ${st.id}`);
        }
      }
    });

    it("computes session stars from first-try hits across 1 to 3 stars", () => {
      assert.equal(computeReadSessionStars(0), 1);
      assert.equal(computeReadSessionStars(1), 1);
      assert.equal(computeReadSessionStars(2), 2);
      assert.equal(computeReadSessionStars(3), 2);
      assert.equal(computeReadSessionStars(4), 3);
    });

    it("computes chunk speech duration considering moras and trailing punctuation pauses", () => {
      const normal = computeChunkSpeechDurationMs([{ base: "あかい" }]);
      const period = computeChunkSpeechDurationMs([{ base: "ぽとん。" }]);
      const comma = computeChunkSpeechDurationMs([{ base: "みどり、" }]);
      assert.equal(normal.moraCount, 3);
      assert.equal(normal.pauseMs, 90);
      assert.equal(normal.totalMs, 3 * 135 + 90);
      assert.equal(period.pauseMs, 240);
      assert.equal(period.totalMs, 3 * 135 + 240);
      assert.equal(comma.pauseMs, 150);
    });

    it("evaluates reading rhythm across mash, steady ideal, careful slow, irregular variance, and Tier 1 vs Tier 2-3", () => {
      const t1Story = READ_STORIES.find((s) => s.id === "t1_apple");
      const t2Story = READ_STORIES.find((s) => s.id === "t2_sun_mountain");

      const mash = evaluateReadRhythm([80, 95, 85, 90], t1Story, 1);
      assert.equal(mash.stars, 1);
      assert.equal(mash.isMash, true);
      assert.equal(mash.label, RHYTHM_LABELS.FLUENT);

      const steadyT1 = evaluateReadRhythm([1650, 2100, 1600, 1650], t1Story, 1);
      assert.equal(steadyT1.stars, 3);
      assert.equal(steadyT1.inBand, true);
      assert.equal(steadyT1.label, RHYTHM_LABELS.PERFECT);

      const slowSteady = evaluateReadRhythm([4000, 5200, 4100, 4050], t1Story, 1);
      assert.equal(slowSteady.stars, 2);
      assert.equal(slowSteady.zone, "slow");
      assert.equal(slowSteady.label, RHYTHM_LABELS.CAREFUL);

      const irregular = evaluateReadRhythm([220, 3400, 240, 3500], t1Story, 1);
      assert.equal(irregular.stars, 1);
      assert.ok(irregular.cv > 0.55);

      const steadyT2 = evaluateReadRhythm([1150, 880, 860, 1450, 600], t2Story, 2);
      assert.equal(steadyT2.stars, 3);
      assert.equal(steadyT2.label, RHYTHM_LABELS.PERFECT);

      const emptyRes = evaluateReadRhythm([], t1Story, 1);
      assert.equal(emptyRes.stars, 1);
    });

    it("computes session summary blending quiz hits, reading rhythm, and total moras", () => {
      const rewarded = computeReadSessionSummary({
        firstTryHits: 3,
        storyRhythms: [{ stars: 3, label: RHYTHM_LABELS.PERFECT }, { stars: 3, label: RHYTHM_LABELS.PERFECT }],
        totalMoras: 64
      });
      assert.equal(rewarded.starsEarned, 3);
      assert.equal(rewarded.avgRhythmStars, 3);
      assert.equal(rewarded.totalMoras, 64);
      assert.match(rewarded.customMessage, /64もじ/);

      const mashed = computeReadSessionSummary({
        firstTryHits: 4,
        storyRhythms: [{ stars: 1, label: RHYTHM_LABELS.FLUENT }],
        totalMoras: 52
      });
      assert.equal(mashed.starsEarned, 2);
      assert.equal(mashed.avgRhythmStars, 1);

      assert.equal(computeReadSessionSummary({ firstTryHits: 0, storyRhythms: [], totalMoras: 0 }).starsEarned, 1);
      assert.equal(computeReadSessionSummary({ firstTryHits: 4, storyRhythms: [], totalMoras: 0 }).starsEarned, 3);
    });

    it("validates revised grammar, non-spoiler sceneEmoji, and contextual distractors for audited stories", () => {
      const byId = new Map(READ_STORIES.map((s) => [s.id, s]));

      assert.equal(byId.get("t1_sakura").sceneEmoji, "🌬️");
      assert.equal(byId.get("t2_sunset_field").sceneEmoji, "🌾");
      assert.equal(byId.get("t2_wordplay_bamboo").sceneEmoji, "🌬️");
      assert.equal(byId.get("t3_song_fireworks").sceneEmoji, "🌃");
      assert.equal(byId.get("t3_wordplay_balloon").sceneEmoji, "☁️");

      assert.equal(storyToFullReading(byId.get("t2_sunset_field")), "たんぼの うえを あかく ゆうやけが そめる。");
      assert.equal(storyToFullReading(byId.get("t2_bug_forest")), "もりの いしを どかした。 したで むしを みつけた！");
      assert.equal(storyToFullReading(byId.get("t3_wordplay_balloon")), "いとを てで もつよ。 みぎへ ひだりへ ふわふわ！");

      assert.deepEqual(
        byId.get("t2_sun_mountain").distractors.map((d) => d.label),
        ["つき", "くも"]
      );
      assert.deepEqual(
        byId.get("t2_moon_night").distractors.map((d) => d.label),
        ["たいよう", "くも"]
      );
      assert.deepEqual(
        byId.get("t2_bug_forest").distractors.map((d) => d.label),
        ["とり", "さかな"]
      );
    });

    it("keeps reading rhythm ideal when sample playback time is excluded vs degraded to slow when polluted", () => {
      const t1Story = READ_STORIES.find((s) => s.id === "t1_apple");
      // 純粋な音読所要時間のみ（お手本時間除外）なら理想リズム（★3・ideal）
      const pureReadingDeltas = [1650, 2100, 1600, 1650];
      const pureRes = evaluateReadRhythm(pureReadingDeltas, t1Story, 1);
      assert.equal(pureRes.zone, "ideal");
      assert.equal(pureRes.stars, 3);

      // お手本再生＋TTS遅延(2800ms)が混入した場合にのみ slow へ転落することを確認
      const pollutedRes = evaluateReadRhythm(
        pureReadingDeltas.map((ms) => ms + 2800),
        t1Story,
        1
      );
      assert.equal(pollutedRes.zone, "slow");
      assert.ok(pollutedRes.stars < pureRes.stars);
    });
  });
}
