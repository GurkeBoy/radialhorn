/**
 * Wandrippen aus den Formeln (Stufe "occ"): Mutationsproben und nicht abgedeckte Entwürfe. Aufbau und Prüfung: wandrippen-helfer.js.
 */
import { describe, it, expect } from "vitest";
import { brepUncovered } from "./export.js";
import { design, build, check } from "./wandrippen-helfer.js";

describe("Wandrippen", () => {
  // Mutationsprobe: Rippen 0,02 dicker gebaut, gegen die richtigen geprüft – senkrecht die Breite, gekippt die Lage der Seitenflächen
  it.each([["senkrecht", {}], ["gekippt", { wallRibNormal: true, wallRibSide: "top" }]])("Mutationsprobe %s: Dicke + 0,02 wird erkannt", async (_, p) => {
    const d = design(p), built = await build({ ...d, wallRibs: { ...d.wallRibs, thickness: d.wallRibs.thickness + 0.02 } });
    expect((await check(built, d, false)).over.some(x => x.startsWith("wandrippeSeiten"))).toBe(true);
  }, 1200000);

  // Mutationsprobe Zylinder: Durchmesser + 0,02 gebaut, gegen den richtigen geprüft
  it("Mutationsprobe Zylinder: Durchmesser + 0,02 wird erkannt", async () => {
    const d = design({ wallRibCrossBossOn: true, wallRibSide: "top" });
    const built = await build({ ...d, wallRibs: { ...d.wallRibs, bosses: d.wallRibs.bosses.map(o => ({ ...o, d: o.d + 0.02 })) } });
    expect((await check(built, d, false)).over.some(x => x.startsWith("zylinderRadius"))).toBe(true);
  }, 1200000);

  // Rampen gekippter Rippen mit Stoß zur Oberseite sind abgedeckt, brechen aber beim Bau ab (wandrippen-rampen.js; der Export nimmt dann das Netz)
  it("nicht abgedeckt: Rampen durch Zylinder, gerundete Rippenkanten, gerundete Längskanten, Zylinder senkrecht zur Wand", () => {
    for (const p of [
      { wallRibCrossBossOn: true, wallRibLongRampStartOn: true, wallRibLongRampThrough: true },
      { wallRibLongHeadR: 1 },
      { edgeOn: true, edgeR: 15 },
      { wallRibNormal: true, wallRibBossNormal: true, wallRibCrossBossOn: true },
    ]) expect(brepUncovered(design(p))).toContain("ribs");
  });
});
