/**
 * Rampen gekippter Wandrippen mit Stoß zur Oberseite, gerade (Stufe "occ", wandrippen-rampen.js): Bau, STEP, Prüfung gegen
 * die Formel. Eigene Datei, damit sie neben den übrigen Rampen läuft. Aufbau: wandrippen-helfer.js.
 */
import { describe, it, expect } from "vitest";
import { itCases, design, build, check, CASES } from "./wandrippen-helfer.js";

describe("Gekippte Rampen mit Stoß zur Oberseite", () => {
  // Mutationsprobe wie bei den senkrechten: Rampe 0,1 länger gebaut, gegen die richtige geprüft
  it("Mutationsprobe: Rampenlänge + 0,1 wird erkannt", async () => {
    const d = design({ wallRibNormal: true, wallRibSide: "bottom", wallRibCrossOn: false, wallRibLongRampStartOn: true });
    const r = d.wallRibs.ramps;
    const built = await build({ ...d, wallRibs: { ...d.wallRibs, ramps: { ...r, long: { ...r.long, start: r.long.start + 0.1 } } } });
    expect((await check(built, d, false)).over.some(x => x.startsWith("wandrippeHoehe"))).toBe(true);
  }, 1200000);
  itCases(Object.keys(CASES).filter(n => n.startsWith("Rampe (Stoß):")));
});
