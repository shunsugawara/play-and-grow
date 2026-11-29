import { getTimeOfDayTheme } from "../js/ui/homeView.js";

export function registerHomeSkyTests({ describe, it, assert }) {
  describe("Home Time-of-Day Theme Pure Logic", () => {
    it("maps all 24 hours and boundary hours (4/5/10/11/15/16/18/19) accurately", () => {
      const expectedByHour = (h) => {
        if (h >= 5 && h <= 10) return "morning";
        if (h >= 11 && h <= 15) return "day";
        if (h >= 16 && h <= 18) return "evening";
        return "night";
      };

      for (let h = 0; h < 24; h++) {
        const d = new Date(2026, 10, 29, h, 30, 0);
        const theme = getTimeOfDayTheme(d);
        assert.equal(theme.id, expectedByHour(h), `hour ${h} should map to ${expectedByHour(h)}`);
        assert.match(theme.themeColor, /^#[0-9a-f]{6}$/i);
        assert.ok(theme.greeting.length > 0);
      }

      // 境界の分単位（59分/00分）チェック
      assert.equal(getTimeOfDayTheme(new Date(2026, 10, 29, 4, 59)).id, "night");
      assert.equal(getTimeOfDayTheme(new Date(2026, 10, 29, 5, 0)).id, "morning");
      assert.equal(getTimeOfDayTheme(new Date(2026, 10, 29, 10, 59)).id, "morning");
      assert.equal(getTimeOfDayTheme(new Date(2026, 10, 29, 11, 0)).id, "day");
      assert.equal(getTimeOfDayTheme(new Date(2026, 10, 29, 15, 59)).id, "day");
      assert.equal(getTimeOfDayTheme(new Date(2026, 10, 29, 16, 0)).id, "evening");
      assert.equal(getTimeOfDayTheme(new Date(2026, 10, 29, 18, 59)).id, "evening");
      assert.equal(getTimeOfDayTheme(new Date(2026, 10, 29, 19, 0)).id, "night");

      // 既定引数・不正日付フォールバック
      assert.ok(["morning", "day", "evening", "night"].includes(getTimeOfDayTheme().id));
      assert.ok(["morning", "day", "evening", "night"].includes(getTimeOfDayTheme(new Date("invalid")).id));
    });
  });
}
