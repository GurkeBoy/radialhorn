/** Seitenrippen auf der Schale mit gerundeten Mundecken (Stufe "occ"). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

const M = { morphOn: false, mouthRoundOn: true };

describe("gerundete Mundecken, Seitenrippen", () => {
  itCases([["Längs- und Querrippen", { ...M, wallRibsOn: true, wallRibFlankLongOn: true, wallRibFlankCrossOn: true }]]);
});
