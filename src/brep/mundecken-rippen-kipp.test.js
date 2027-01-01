/** Gekippte Wandrippen auf der Schale mit gerundeten Mundecken (Stufe "occ"). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

const R = { morphOn: false, mouthRoundOn: true, wallRibsOn: true, wallRibNormal: true };

describe("gerundete Mundecken, gekippte Wandrippen", () => {
  itCases([["eckiger Throat", R]]);
});
