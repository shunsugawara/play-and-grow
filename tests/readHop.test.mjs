import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { registerReadHopTests } from "./readHop.suite.mjs";

registerReadHopTests({ describe, it, assert });
