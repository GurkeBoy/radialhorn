/** Gerundete Mundecken an dicker Wand (Stufe "occ", morph.js): Außendeckel steigt schon hinter dem Fokus, Außenwand mit Innenkante (wallFold). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

const M = { morphOn: false, mouthRoundOn: true, mouthRoundR: 40 };

describe("gerundete Mundecken, dicke Wand", () => {
  itCases([
    ["Wand 25", { ...M, wandstaerke: 25 }],
    ["runder Throat, Wand 25", { ...M, morphOn: true, wandstaerke: 25 }],
    ["runder Throat, Wand 30, Verrundung im Seitenriss (Innenkante)", { ...M, morphOn: true, wandstaerke: 30, filletOn: true }],
  ]);
});
