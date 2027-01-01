/** Gekippte Wandrippen auf der Schale mit gerundeten Mundecken und rundem Throat (Stufe "occ"). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

const R = { morphOn: false, mouthRoundOn: true, wallRibsOn: true, wallRibNormal: true };

describe("gerundete Mundecken, gekippte Wandrippen", () => {
  itCases([["runder Throat, R 40", { ...R, morphOn: true, mouthRoundR: 40 }]]);
});
