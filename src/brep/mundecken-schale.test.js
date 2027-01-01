/** Schale mit gerundeten Mundecken, eckiger Throat (Stufe "occ", morph.js). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

const M = { morphOn: false, mouthRoundOn: true };

describe("gerundete Mundecken, Schale", () => {
  itCases([
    ["Standard, R 20", M],
    ["R 5, kleiner als die Wand", { ...M, mouthRoundR: 5 }],
    ["Wand 5", { ...M, wandstaerke: 5 }],
    ["Klothoide im Eingang", { ...M, clothoidOn: true }],
    ["Verrundung im Seitenriss", { ...M, filletOn: true }],
  ]);
});
