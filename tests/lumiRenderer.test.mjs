import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { registerLumiRendererTests } from "./lumiRenderer.suite.mjs";

registerLumiRendererTests({ describe, it, assert });
