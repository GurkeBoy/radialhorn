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
  it("ebenso bei anderen Hörnern: erste Querrippe so, dass die zweite auf der Knicklinie steht", () => {
    const HORNS = [[22, { openingAngle: 110, wallRibThickness: 6 }], [39, { wandstaerke: 12, wallRibThickness: 3 }], [38, { wandstaerke: 25, wallRibHeight: 25 }],
      [93, { L: 750, Lt: 100, hMouth: 280 }], [18, { L: 350, Lt: 45, hMouth: 140 }], [38, { wallRibThickness: 8 }]];
    for (const [from, p] of HORNS) {
      const d = design({ ...CASES["Ring: Stoß auf der Knicklinie"], ...p, wallRibCrossFrom: from, wallRibCrossTo: from + 70 });
      for (const X of roundEnds(d, deckGeometry(d))) expect(X.joint, `z ${from}, ${JSON.stringify(p)}, ${X.rib.id}`).toBeLessThan(10);   // gemessen höchstens 7,6 (2026-12-27)
    }
  });
  itCases(["Ring: Stoß auf der Knicklinie", "Ring: erste Querrippe bei z 46"]);
});
