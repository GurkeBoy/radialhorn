/**
 * Rampen der Wandrippen bis in den Zylinder und über eine Kreuzung mit Stoß zur Oberseite (Stufe "occ", wandrippen-rampen.js): Bau, STEP,
 * Prüfung gegen die Formel; gekippt mit Stoß ist nicht abgedeckt. Eigene Datei neben wandrippen-rampen.test.js, damit beide parallel laufen.
 * Aufbau: wandrippen-helfer.js.
 */
import { describe, it, expect } from "vitest";
import { itCases, design, build, CASES } from "./wandrippen-helfer.js";

describe("Rampen bis in den Zylinder, über Kreuzungen", () => {
  it("nicht abgedeckt: gekippte Rampe mit Stoß zur Oberseite", async () => {
    await expect(build(design({ wallRibNormal: true, wallRibSide: "bottom", wallRibLongRampStartOn: true, wallRibLongRampStart: 40 }))).rejects.toThrow(/Stoß zur Oberseite \(nicht abgedeckt\)/);
  }, 1200000);
  itCases(Object.keys(CASES).filter(n => n.startsWith("Rampe (Zylinder):")));
});
