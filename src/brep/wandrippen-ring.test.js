/** Ring über die Kante (Verbinden, Stufe "occ", seitenrippen.js ringGeometry, wandrippen.js): Bau, STEP, Prüfung gegen die Formel. Aufbau: wandrippen-helfer.js. */
import { describe, it, expect } from "vitest";
import { itCases, design, build, check, CASES } from "./wandrippen-helfer.js";
import { brepUncovered } from "./export.js";

describe("Ring über die Kante", () => {
  it("abgedeckt, auch mit Zylindern und ohne Seitenrippen", () => {
    for (const name of Object.keys(CASES).filter(n => n.startsWith("Ring:"))) expect(brepUncovered(design(CASES[name])), name).toEqual([]);
  });
  // Mutationsprobe: Rippen 0,02 höher gebaut, gegen die richtigen geprüft – die Oberkante des Rings (T = Bezug + Höhe) muss es merken
  it("Mutationsprobe: Höhe + 0,02 wird am Ring erkannt", async () => {
    const d = design(CASES["Ring: nur Querrippen"]);
    const built = await build({ ...d, wallRibs: { ...d.wallRibs, height: d.wallRibs.height + 0.02 } });
    expect((await check(built, d, false)).over.some(x => x.startsWith("seiteRingOben"))).toBe(true);
  }, 1200000);
  itCases(Object.keys(CASES).filter(n => n.startsWith("Ring:")));
});
