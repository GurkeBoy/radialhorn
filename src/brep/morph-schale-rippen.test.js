/** Runder Throat mit Throat-Flansch und Stützrippen (Stufe "occ", stuetzrippen.js). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

const R = { flangeOn: true, ribsOn: true };

describe("runder Throat mit Stützrippen", () => {
  itCases([
    ["Standard", R],
    ["bis zum Mund", { ...R, morphLength: 1e5 }],
    ["Kantenradius 10", { ...R, edgeOn: true, edgeR: 10 }],
    ["bis zum Mund, Wand 10, Kantenradius 10, vier Bohrungen", { ...R, morphLength: 1e5, wandstaerke: 10, edgeOn: true, edgeR: 10, flangeD: 120, holeCircle: 101.6, holeD: 6.6 }],
  ]);
});
