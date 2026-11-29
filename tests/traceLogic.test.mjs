import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { registerTraceLogicTests } from "./traceLogic.suite.mjs";

registerTraceLogicTests({ describe, it, assert });
