import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { registerParticlesTests } from "./particles.suite.mjs";

registerParticlesTests({ describe, it, assert });
