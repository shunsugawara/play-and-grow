import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { registerCoachingTests } from "./coaching.suite.mjs";

registerCoachingTests({ describe, it, assert });
