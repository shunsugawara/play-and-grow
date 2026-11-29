/**
 * Node (node:test / node:assert/strict) と Browser (tests/runner.html) で
 * 同一の純粋ロジックテストスイートをゼロ依存で実行するための共有ハーネス。
 */

export function createSeededRng(seed = 1) {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function isPlainObject(val) {
  if (!val || typeof val !== "object") return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function deepEquals(a, b, seen = new WeakMap()) {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }

  if (a.constructor !== b.constructor && !(isPlainObject(a) && isPlainObject(b))) {
    return false;
  }

  if (a instanceof Date) {
    return Object.is(a.getTime(), b.getTime());
  }
  if (a instanceof RegExp) {
    return a.source === b.source && a.flags === b.flags;
  }

  const prev = seen.get(a);
  if (prev === b) return true;
  seen.set(a, b);

  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEquals(a[i], b[i], seen)) return false;
    }
    return true;
  }

  if (a instanceof Set) {
    if (a.size !== b.size) return false;
    for (const v of a) {
      if (!b.has(v)) return false;
    }
    return true;
  }

  if (a instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a) {
      if (!b.has(k) || !deepEquals(v, b.get(k), seen)) return false;
    }
    return true;
  }

  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!deepEquals(a[key], b[key], seen)) return false;
  }
  return true;
}

function formatVal(val) {
  if (typeof val === "string") return JSON.stringify(val);
  if (typeof val === "symbol" || typeof val === "function") return String(val);
  if (val === undefined) return "undefined";
  if (Number.isNaN(val)) return "NaN";
  try {
    return JSON.stringify(val);
  } catch (_) {
    return String(val);
  }
}

export function createBrowserAssert() {
  const assert = (value, message) => {
    if (!value) {
      throw new Error(message || `Expected truthy value, got ${formatVal(value)}`);
    }
  };
  assert.ok = assert;
  assert.equal = (actual, expected, message) => {
    if (!Object.is(actual, expected)) {
      throw new Error(
        message
          ? `${message} (expected ${formatVal(expected)}, got ${formatVal(actual)})`
          : `Expected ${formatVal(actual)} === ${formatVal(expected)}`
      );
    }
  };
  assert.notEqual = (actual, expected, message) => {
    if (Object.is(actual, expected)) {
      throw new Error(
        message
          ? `${message} (did not expect ${formatVal(expected)})`
          : `Expected ${formatVal(actual)} !== ${formatVal(expected)}`
      );
    }
  };
  assert.deepEqual = (actual, expected, message) => {
    if (!deepEquals(actual, expected)) {
      throw new Error(
        message
          ? `${message} (expected ${formatVal(expected)}, got ${formatVal(actual)})`
          : `Expected deepEqual ${formatVal(actual)} to equal ${formatVal(expected)}`
      );
    }
  };
  assert.match = (str, regex, message) => {
    if (typeof str !== "string" || !regex.test(str)) {
      throw new Error(
        message
          ? `${message} (${formatVal(str)} did not match ${regex})`
          : `Expected ${formatVal(str)} to match ${regex}`
      );
    }
  };
  assert.throws = (fn, check, message) => {
    let threw = false;
    let err = null;
    try {
      fn();
    } catch (e) {
      threw = true;
      err = e;
    }
    if (!threw) {
      throw new Error(message || "Expected function to throw");
    }
    if (check instanceof RegExp && !check.test(String(err?.message || err))) {
      throw new Error(message || `Thrown error did not match ${check}: ${err?.message}`);
    }
    if (typeof check === "function" && !(err instanceof check) && !check(err)) {
      throw new Error(message || `Thrown error failed check: ${err?.message}`);
    }
  };
  return assert;
}

/**
 * ブラウザ向けのゼロ依存スイート収集＆実行ランナーを生成する。
 */
export function createBrowserHarness() {
  const assert = createBrowserAssert();
  const suites = [];
  let currentSuite = null;

  const describe = (name, fn) => {
    const parent = currentSuite;
    const suite = { name, tests: [] };
    suites.push(suite);
    currentSuite = suite;
    try {
      fn();
    } finally {
      currentSuite = parent;
    }
  };

  const it = (name, fn) => {
    if (!currentSuite) {
      const adhoc = { name: "Default", tests: [] };
      suites.push(adhoc);
      adhoc.tests.push({ name, fn });
      return;
    }
    currentSuite.tests.push({ name, fn });
  };

  const runAll = async () => {
    let totalPassed = 0;
    let totalFailed = 0;
    const suiteResults = [];
    const logs = [];

    for (const suite of suites) {
      let suitePassed = 0;
      let suiteFailed = 0;
      const entries = [];
      for (const tc of suite.tests) {
        try {
          await tc.fn();
          suitePassed += 1;
          totalPassed += 1;
          entries.push({ ok: true, name: tc.name });
          logs.push(`  PASS: ${tc.name}`);
        } catch (err) {
          suiteFailed += 1;
          totalFailed += 1;
          const msg = err && err.message ? err.message : String(err);
          entries.push({ ok: false, name: tc.name, error: msg });
          logs.push(`  FAIL: ${tc.name} -> ${msg}`);
        }
      }
      suiteResults.push({
        name: suite.name,
        passed: suitePassed,
        failed: suiteFailed,
        total: suitePassed + suiteFailed,
        entries
      });
    }

    return {
      totalPassed,
      totalFailed,
      total: totalPassed + totalFailed,
      suites: suiteResults,
      logs
    };
  };

  return { describe, it, assert, runAll };
}
