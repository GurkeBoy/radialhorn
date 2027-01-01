/** Gerundete Mundecken mit Throat-Flansch, Stützrippen und Lamellen (Stufe "occ"). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

const M = { morphOn: false, mouthRoundOn: true };

describe("gerundete Mundecken, Anbauten", () => {
  itCases([
    ["Throat-Flansch", { ...M, flangeOn: true }],
    ["Throat-Flansch mit Stützrippen", { ...M, flangeOn: true, ribsOn: true }],
    ["Lamellen", { ...M, vanesOn: true }],
  ]);
});
