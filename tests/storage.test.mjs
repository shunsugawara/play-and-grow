import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { registerStorageTests } from "./storage.suite.mjs";

registerStorageTests({ describe, it, assert });
