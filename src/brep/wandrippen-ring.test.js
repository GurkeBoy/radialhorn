/** Ring über die Kante (Verbinden, Stufe "occ", seitenrippen.js ringGeometry, wandrippen.js): Bau, STEP, Prüfung gegen die Formel. Aufbau: wandrippen-helfer.js. */
import { describe, it, expect } from "vitest";
import { itCases, design, CASES } from "./wandrippen-helfer.js";
import { brepUncovered } from "./export.js";

describe("Ring über die Kante", () => {
  it("abgedeckt, auch mit Zylindern und ohne Seitenrippen", () => {
    for (const name of Object.keys(CASES).filter(n => n.startsWith("Ring:"))) expect(brepUncovered(design(CASES[name])), name).toEqual([]);
  });
  itCases(["Ring: Querrippen über die Kante, Seitenlängsrippe", "Ring: nur oben"]);
});
