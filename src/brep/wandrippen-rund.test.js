/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, auf der Rundung. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe, it, expect } from "vitest";
import { itCases, design, ROUND } from "./wandrippen-helfer.js";
import { brepUncovered } from "./export.js";

describe("Wandrippen: runder Throat, auf der Rundung", () => {
  it("auf der Rundung nicht mit Bauhöhe und Ring; gekippt, Rampen und Seitenrippen ja", () => {
    for (const p of [{}, { wallRibNormal: true }, { wallRibCrossRampStartOn: true }, { wallRibFlankCrossOn: true, wallRibFlankCrossFrom: 30 }])
      expect(brepUncovered(design({ ...ROUND, ...p }))).toEqual([]);
    for (const p of [{ wallRibCapOn: true, wallRibCap: 55 }, { wallRibConnectOn: true }])
      expect(brepUncovered(design({ ...ROUND, ...p }))).toEqual(["ribs"]);
  });
  itCases(["Rund: Querrippen im Übergang 200", "Rund: Wand 5"]);
});
