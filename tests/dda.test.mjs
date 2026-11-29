import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { registerDDATests } from "./dda.suite.mjs";

registerDDATests({ describe, it, assert });
