/** Wandrippen mit Rampen auf der Schale mit gerundeten Mundecken (Stufe "occ"). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

const R = { morphOn: false, mouthRoundOn: true, wallRibsOn: true, wallRibCrossRampStartOn: true, wallRibCrossRampEndOn: true, wallRibLongRampStartOn: true };

describe("gerundete Mundecken, Wandrippen mit Rampen", () => {
  itCases([["eckiger Throat", R], ["runder Throat, R 40", { ...R, morphOn: true, mouthRoundR: 40 }]]);
});
