/** Rampen der Wandrippen auf Deckel und Boden (Stufe "occ", wandrippen-rampen.js): Bau, STEP, Prüfung gegen die Formel. Aufbau: wandrippen-helfer.js. */
import { describe, it, expect } from "vitest";
import { itCases, design, build, check, CASES } from "./wandrippen-helfer.js";

describe("Rampen auf Deckel und Boden", () => {
  // Mutationsprobe: Rampe der Längsrippen 0,1 länger gebaut, gegen die richtige geprüft – die Höhe in der Rampe muss es merken
  it("Mutationsprobe: Rampenlänge + 0,1 wird erkannt", async () => {
    const d = design({ wallRibSide: "bottom", wallRibCrossOn: false, wallRibLongRampStartOn: true });
    const r = d.wallRibs.ramps;
    const built = await build({ ...d, wallRibs: { ...d.wallRibs, ramps: { ...r, long: { ...r.long, start: r.long.start + 0.1 } } } });
    expect((await check(built, d, false)).over.some(x => x.startsWith("wandrippeHoehe"))).toBe(true);
  }, 1200000);
  itCases(Object.keys(CASES).filter(n => n.startsWith("Rampe:")));
});
