import { registerDDATests } from "./dda.suite.mjs";
import { registerNumBeamTests } from "./numBeam.suite.mjs";
import { registerTraceLogicTests } from "./traceLogic.suite.mjs";
import { registerReadHopTests } from "./readHop.suite.mjs";
import { registerStorageTests } from "./storage.suite.mjs";
import { registerStarStepTests } from "./starStep.suite.mjs";
import { registerSpinGateTests } from "./spinGate.suite.mjs";
import { registerOrbitCatchTests } from "./orbitCatch.suite.mjs";
import { registerParticlesTests } from "./particles.suite.mjs";
import { registerHomeSkyTests } from "./homeSky.suite.mjs";
import { registerCoachingTests } from "./coaching.suite.mjs";
import { registerLumiRendererTests } from "./lumiRenderer.suite.mjs";

export function registerAllPureSuites(harness) {
  registerDDATests(harness);
  registerNumBeamTests(harness);
  registerTraceLogicTests(harness);
  registerReadHopTests(harness);
  registerStorageTests(harness);
  registerStarStepTests(harness);
  registerSpinGateTests(harness);
  registerOrbitCatchTests(harness);
  registerParticlesTests(harness);
  registerHomeSkyTests(harness);
  registerCoachingTests(harness);
  registerLumiRendererTests(harness);
}
