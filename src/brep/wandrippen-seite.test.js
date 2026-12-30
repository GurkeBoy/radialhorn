/** Seitenrippen aus den Formeln (Stufe "occ", seitenrippen.js): Bau, STEP, Prüfung gegen die Formel; was nicht abgedeckt ist. Aufbau: wandrippen-helfer.js. */
import { describe, it, expect } from "vitest";
import { itCases, design } from "./wandrippen-helfer.js";
import { brepUncovered } from "./export.js";

const FLANK = { wallRibFlankLongOn: true, wallRibFlankCrossOn: true };
describe("Seitenrippen", () => {
  it("nicht abgedeckt: Zylinder niedriger als die Rippen, Radien – Rückfall auf das Netz", () => {
    for (const p of [{ wallRibFlankBossOn: true, wallRibFlankBossH: 8 },
      { wallRibFlankEdgesLikeLong: false, wallRibFlankRootR: 2 }]) expect(brepUncovered(design({ ...FLANK, ...p }))).toContain("ribs");
    expect(brepUncovered(design(FLANK))).toEqual([]);
    expect(brepUncovered(design({ ...FLANK, wallRibFlankBossOn: true }))).toEqual([]);
    expect(brepUncovered(design({ ...FLANK, wallRibFlankLongRampStartOn: true, wallRibFlankCrossRampEndOn: true }))).toEqual([]);
  });
  itCases(["Seite: drei Längsrippen, eigene Querrippen, ohne Deckelrippen", "Seite: Zylinder an allen Kreuzungen", "Seite: Throat-Flansch, Längsrippe ab z 50"]);
});
