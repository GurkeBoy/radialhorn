/** Gerundete Mundecken mit rundem Throat und mit gerundeten Längskanten (Stufe "occ", morph.js, kanten.js). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

const M = { morphOn: false, mouthRoundOn: true };

describe("gerundete Mundecken, runder Throat und Längskanten", () => {
  itCases([
    ["runder Throat, R 40", { ...M, morphOn: true, mouthRoundR: 40 }],
    ["runder Throat, R 40, Verrundung im Seitenriss", { ...M, morphOn: true, mouthRoundR: 40, filletOn: true }],
    ["Längskanten, R 60", { ...M, edgeOn: true, mouthRoundR: 60 }],
    ["runder Throat und Längskanten, R 40", { ...M, morphOn: true, edgeOn: true, mouthRoundR: 40 }],
  ]);
});
