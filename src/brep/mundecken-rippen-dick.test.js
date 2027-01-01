/** Gerundete Mundecken und Wandrippen an dicker Wand (Stufe "occ"): Außendeckel steigt schon hinter dem Fokus (shellPlan, zTurn). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

const M = { morphOn: false, mouthRoundOn: true, mouthRoundR: 40, wandstaerke: 25, wallRibsOn: true };

describe("gerundete Mundecken, Wandrippen an dicker Wand", () => {
  itCases([
    ["eckiger Throat, senkrecht", M],
    ["runder Throat, senkrecht", { ...M, morphOn: true }],
  ]);
});
