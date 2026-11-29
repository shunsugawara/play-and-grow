import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { registerNumBeamTests } from "./numBeam.suite.mjs";

registerNumBeamTests({ describe, it, assert });
