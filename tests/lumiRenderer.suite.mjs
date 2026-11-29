import {
  resolveLumiMood,
  renderLumiCharacter
} from "../js/core/lumiRenderer.js";

function createLumiMockCtx() {
  let saveDepth = 0;
  let maxSaveDepth = 0;
  let drawOps = 0;
  const noop = () => { drawOps += 1; };
  return {
    get saveDepth() { return saveDepth; },
    get maxSaveDepth() { return maxSaveDepth; },
    get drawOps() { return drawOps; },
    ctx: {
      save: () => { saveDepth += 1; maxSaveDepth = Math.max(maxSaveDepth, saveDepth); },
      restore: () => { saveDepth -= 1; },
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: noop,
      lineTo: noop,
      arc: noop,
      ellipse: noop,
      fill: noop,
      stroke: noop,
      fillText: noop,
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      lineCap: "butt",
      lineJoin: "miter",
      globalAlpha: 1,
      font: "",
      textAlign: "left",
      textBaseline: "alphabetic"
    }
  };
}

export function registerLumiRendererTests({ describe, it, assert }) {
  describe("LumiRenderer Mood & Safe Canvas Drawing", () => {
    it("resolves all 4 Lumi moods across combo boundaries and miss overrides", () => {
      // 既定引数・非数値・負値フォールバック
      assert.equal(resolveLumiMood(), "normal");
      assert.equal(resolveLumiMood({}), "normal");
      assert.equal(resolveLumiMood({ combo: -3, isMiss: false }), "normal");
      assert.equal(resolveLumiMood({ combo: NaN, isMiss: false }), "normal");
      assert.equal(resolveLumiMood({ combo: "bad", isMiss: false }), "normal");

      // normal: combo 0..1
      assert.equal(resolveLumiMood({ combo: 0, isMiss: false }), "normal");
      assert.equal(resolveLumiMood({ combo: 1, isMiss: false }), "normal");

      // groovy: combo 2..4
      assert.equal(resolveLumiMood({ combo: 2, isMiss: false }), "groovy");
      assert.equal(resolveLumiMood({ combo: 3, isMiss: false }), "groovy");
      assert.equal(resolveLumiMood({ combo: 4, isMiss: false }), "groovy");

      // fever: combo >= 5
      assert.equal(resolveLumiMood({ combo: 5, isMiss: false }), "fever");
      assert.equal(resolveLumiMood({ combo: 12, isMiss: false }), "fever");

      // miss: isMiss=true overrides any combo level
      assert.equal(resolveLumiMood({ combo: 0, isMiss: true }), "miss");
      assert.equal(resolveLumiMood({ combo: 2, isMiss: true }), "miss");
      assert.equal(resolveLumiMood({ combo: 5, isMiss: true }), "miss");
      assert.equal(resolveLumiMood({ combo: 99, isMiss: true }), "miss");
    });

    it("renders all 4 Lumi moods with restricted mock ctx and balanced save/restore", () => {
      const cases = [
        { combo: 0, isMiss: false, isWatch: false, propEmoji: null },
        { combo: 0, isMiss: false, isWatch: true, propEmoji: "🖌️" },
        { combo: 3, isMiss: false, isWatch: false, propEmoji: null },
        { combo: 4, isMiss: false, isWatch: false, propEmoji: "⚔️" },
        { combo: 6, isMiss: false, isWatch: false, propEmoji: "🖌️" },
        { combo: 8, isMiss: true, isWatch: false, propEmoji: null }
      ];

      for (const opt of cases) {
        const mock = createLumiMockCtx();
        renderLumiCharacter(mock.ctx, { x: 180, y: 120, beatFrac: 0.25, tSec: 1.5, ...opt });
        assert.equal(mock.saveDepth, 0, "save/restore must stay balanced");
        assert.ok(mock.drawOps > 5, "renderLumiCharacter must emit drawing primitives");
      }
    });
  });
}
