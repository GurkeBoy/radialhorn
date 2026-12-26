/** Wandrippen aus den Formeln (Stufe "occ"): Querrippen über die Kante am Ende der Traktrix, wo der Deckel knickt. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe, it, expect } from "vitest";
import { deckGeometry } from "./wandrippen.js";
import { roundEnds } from "./wandrippen-rundung.js";
import { CASES, design, itCases } from "./wandrippen-helfer.js";

describe("Ring über die Kante am Ende der Traktrix", () => {
  it("der Stoß liegt vor der ersten Längsrippe des Deckels, auch wenn eine Knicklinie der Länge nach unter der Rippe läuft", () => {
    for (const from of [30, 36, 38, 40, 42, 46]) {
      const d = design({ ...CASES["Ring: Stoß auf der Knicklinie"], wallRibCrossFrom: from, wallRibCrossTo: from + 70 }), ends = roundEnds(d, deckGeometry(d));
      expect(ends.length).toBe(4);
      for (const X of ends) expect(X.joint, `z ${from}, ${X.rib.id}`).toBeLessThan(25);   // Längsrippe ab etwa 40 mm; gemessen höchstens 17,2 (2026-12-26)
    }
  });
  itCases(["Ring: Stoß auf der Knicklinie", "Ring: erste Querrippe bei z 46"]);
});
