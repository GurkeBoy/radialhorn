/** Schale mit großen Mundecken: der weiche Verlauf des Eckradius unter den Obergrenzen (Stufe "occ", mouthBend). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

const M = { morphOn: false, mouthRoundOn: true };

describe("gerundete Mundecken, große Radien", () => {
  itCases([
    ["größter Radius", { ...M, mouthRoundR: 9999 }],
    ["größter Radius, runder Throat", { ...M, morphOn: true, mouthRoundR: 9999 }],
    ["hoher Mund, stark gebogener Verlauf", { ...M, openingAngle: 53, L: 538, Lt: 53, hMouth: 301, curve: "hypex", mouthRoundR: 160 }],
  ]);
});
