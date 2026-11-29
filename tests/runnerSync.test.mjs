import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBrowserHarness } from "./pureHarness.mjs";
import { registerAllPureSuites } from "./pureSuites.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

describe("Browser Runner Sync & PureHarness Parity", () => {
  it("executes all 12 shared pure suites through createBrowserHarness() with 0 failures", async () => {
    const harness = createBrowserHarness();
    registerAllPureSuites(harness);

    const res = await harness.runAll();
    assert.equal(res.suites.length, 12, "expected 12 shared pure logic suites");
    assert.ok(res.total >= 90, `expected >= 90 shared pure tests, got ${res.total}`);
    assert.equal(res.totalFailed, 0, `browser harness failures:\n${res.logs.filter((l) => l.includes("FAIL")).join("\n")}`);
    assert.equal(res.totalPassed, res.total);
  });

  it("validates browserAssert deepEqual, throws, and match edge cases", () => {
    const harness = createBrowserHarness();
    const { assert: bAssert } = harness;

    bAssert.equal(NaN, NaN);
    bAssert.notEqual(1, 2);
    bAssert.deepEqual({ a: [1, { b: NaN }] }, { a: [1, { b: NaN }] });
    bAssert.match("abc123", /\d+/);
    bAssert.throws(() => { throw new TypeError("bad"); }, TypeError);
    bAssert.throws(() => { throw new Error("boom"); }, /boom/);

    bAssert.throws(() => bAssert.equal(1, 2, "num mismatch"), /num mismatch/);
    bAssert.throws(() => bAssert.deepEqual({ a: 1 }, { a: 2 }), /Expected deepEqual/);
    bAssert.throws(() => bAssert.deepEqual([1, 2], [1, 2, 3]), /Expected deepEqual/);
  });

  it("keeps tests/runner.html synced with shared suites, zero CDN, and valid local ES module imports", () => {
    const html = fs.readFileSync(path.join(ROOT_DIR, "tests/runner.html"), "utf8");
    assert.equal(new RegExp("https?:/" + "/", "i").test(html), false, "runner.html must not reference external CDNs");
    assert.ok(html.includes('type="module"'));
    assert.ok(html.includes('from "./pureHarness.mjs"'));
    assert.ok(html.includes('from "./pureSuites.mjs"'));
    assert.ok(html.includes("registerAllPureSuites(harness)"));
    assert.ok(html.includes("Summary: ${result.totalPassed} passed, ${result.totalFailed} failed"));

    // ブラウザDOM統合テストが保持されていること
    assert.ok(html.includes("GameLoop height clamping removed"));
    assert.ok(html.includes("All games lifecycle, pointerId isolation"));
    assert.ok(html.includes("SoundSynth unlock recovery"));

    // HTML内の全ローカルESモジュールimportパスが実在すること
    const importMatches = [...html.matchAll(new RegExp('from\\s+"(\\.[^"]+)"', "g"))];
    assert.ok(importMatches.length >= 10);
    for (const m of importMatches) {
      const target = path.resolve(path.join(ROOT_DIR, "tests"), m[1]);
      assert.ok(fs.existsSync(target), `runner.html import target missing: ${m[1]}`);
    }
  });
});
