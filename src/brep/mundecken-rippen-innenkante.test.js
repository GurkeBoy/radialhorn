/** Gerundete Mundecken und Wandrippen an einer Außenwand mit Innenkante (Stufe "occ", wallFold in morph.js). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

const M = { morphOn: true, mouthRoundOn: true, mouthRoundR: 40, wandstaerke: 26, openingAngle: 147, wallRibsOn: true };

describe("gerundete Mundecken, Wandrippen, Innenkante der Außenwand", () => {
  itCases([
    ["senkrecht, Seitenlängsrippe", { ...M, wallRibFlankLongOn: true }],
    ["gekippt", { ...M, wallRibNormal: true }],
  ]);
});
