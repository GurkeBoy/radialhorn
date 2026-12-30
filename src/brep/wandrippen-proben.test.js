/**
 * Wandrippen aus den Formeln (Stufe "occ"): nicht abgedeckte Entwürfe. Aufbau und Prüfung: wandrippen-helfer.js; die Mutationsproben laufen dort bei ihren Fällen (PROBES).
 */
import { describe, it, expect } from "vitest";
import { brepUncovered } from "./export.js";
import { design } from "./wandrippen-helfer.js";

describe("Wandrippen", () => {
  // Rampen gekippter Rippen mit Stoß zur Oberseite sind abgedeckt, brechen aber beim Bau ab (wandrippen-rampen.js; der Export nimmt dann das Netz)
  it("nicht abgedeckt: Rampen durch Zylinder, gerundete Rippenkanten, gerundete Längskanten", () => {
    for (const p of [
      { wallRibCrossBossOn: true, wallRibLongRampStartOn: true, wallRibLongRampThrough: true },
      { wallRibLongHeadR: 1 },
      { edgeOn: true, edgeR: 15 },
    ]) expect(brepUncovered(design(p))).toContain("ribs");
  });
});
