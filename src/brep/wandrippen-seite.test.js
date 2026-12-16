/** Seitenrippen aus den Formeln (Stufe "occ", seitenrippen.js): Bau, STEP, Prüfung gegen die Formel; was nicht abgedeckt ist. Aufbau: wandrippen-helfer.js. */
import { describe, it, expect } from "vitest";
import { itCases, design, build, check, CASES } from "./wandrippen-helfer.js";
import { brepUncovered } from "./export.js";

const FLANK = { wallRibFlankLongOn: true, wallRibFlankCrossOn: true };
describe("Seitenrippen", () => {
  it("nicht abgedeckt: Verbinden, Zylinder, Rampen, Radien – Rückfall auf das Netz", () => {
    for (const p of [{ wallRibConnectOn: true }, { wallRibFlankBossOn: true }, { wallRibFlankLongRampStartOn: true }, { wallRibFlankCrossRampEndOn: true },
      { wallRibFlankEdgesLikeLong: false, wallRibFlankRootR: 2 }]) expect(brepUncovered(design({ ...FLANK, ...p }))).toContain("ribs");
    expect(brepUncovered(design(FLANK))).toEqual([]);
  });
  // Mutationsprobe: Rippen 0,02 dicker gebaut, gegen die richtigen geprüft – Längsrippen senkrecht, Querrippen quer
  it("Mutationsprobe: Dicke + 0,02 wird erkannt", async () => {
    const d = design(CASES["Seite: drei Längsrippen, eigene Querrippen, ohne Deckelrippen"]);
    const built = await build({ ...d, wallRibs: { ...d.wallRibs, thickness: d.wallRibs.thickness + 0.02 } }), over = (await check(built, d, false)).over;
    expect(over.some(x => x.startsWith("seiteLaengs"))).toBe(true);
    expect(over.some(x => x.startsWith("seiteQuerDicke"))).toBe(true);
  }, 1200000);
  itCases(["Seite: drei Längsrippen, eigene Querrippen, ohne Deckelrippen", "Seite: Querrippen wie auf dem Deckel, eckig, mit Deckelrippen", "Seite: Throat-Flansch, Längsrippe ab z 50"]);
});
