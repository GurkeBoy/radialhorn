/** Wandrippen auf der Schale mit gerundeten Mundecken (Stufe "occ", ribTop in morph.js). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

const M = { morphOn: false, mouthRoundOn: true };
const R = { ...M, wallRibsOn: true };

describe("gerundete Mundecken, Wandrippen", () => {
  itCases([
    ["senkrecht, eckiger Throat", R],
    // eine Längsrippe endet über der gerundeten Ecke: dort blieb am Mund ein Spalt von 0,02 mm (2026-12-30)
    ["runder Throat, R 40, Rippe endet über der Ecke", { ...R, morphOn: true, mouthRoundR: 40 }],
  ]);
});
