/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, auf der Rundung. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe, it, expect } from "vitest";
import { itCases, design, ROUND } from "./wandrippen-helfer.js";
import { brepUncovered } from "./export.js";

describe("Wandrippen: runder Throat, auf der Rundung", () => {
  it("auf der Rundung nur senkrecht, ohne Bauhöhe, Rampen, Zylinder und Seitenrippen", () => {
    expect(brepUncovered(design(ROUND))).toEqual([]);
    for (const p of [{ wallRibNormal: true }, { wallRibCapOn: true, wallRibCap: 55 }, { wallRibCrossRampStartOn: true }, { wallRibConnectOn: true }, { wallRibFlankCrossOn: true, wallRibFlankCrossFrom: 30 }])
      expect(brepUncovered(design({ ...ROUND, ...p }))).toEqual(["ribs"]);
  });
  itCases(["Rund: Querrippen im Übergang 200", "Rund: Wand 5"]);
});
