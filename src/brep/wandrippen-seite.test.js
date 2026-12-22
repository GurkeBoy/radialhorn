/** Seitenrippen aus den Formeln (Stufe "occ", seitenrippen.js): Bau, STEP, Prüfung gegen die Formel; was nicht abgedeckt ist. Aufbau: wandrippen-helfer.js. */
import { describe, it, expect } from "vitest";
import { itCases, design, build, check, CASES } from "./wandrippen-helfer.js";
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
  // Mutationsprobe: Rippen 0,02 dicker gebaut, gegen die richtigen geprüft – Längsrippen senkrecht, Querrippen quer
  it("Mutationsprobe: Dicke + 0,02 wird erkannt", async () => {
    const d = design(CASES["Seite: drei Längsrippen, eigene Querrippen, ohne Deckelrippen"]);
    const built = await build({ ...d, wallRibs: { ...d.wallRibs, thickness: d.wallRibs.thickness + 0.02 } }), over = (await check(built, d, false)).over;
    expect(over.some(x => x.startsWith("seiteLaengs"))).toBe(true);
    expect(over.some(x => x.startsWith("seiteQuerDicke"))).toBe(true);
  }, 1200000);
  // Mutationsprobe Zylinder: Durchmesser + 0,02 gebaut, gegen den richtigen geprüft
  it("Mutationsprobe Zylinder: Durchmesser + 0,02 wird erkannt", async () => {
    const d = design({ wallRibLongOn: false, wallRibCrossOn: false, wallRibFlankLongOn: true, wallRibFlankCrossOn: true, wallRibFlankBossOn: true });
    const fl = d.wallRibs.flank, built = await build({ ...d, wallRibs: { ...d.wallRibs, flank: { ...fl, bosses: fl.bosses.map(o => ({ ...o, d: o.d + 0.02 })) } } });
    expect((await check(built, d, false)).over.some(x => x.startsWith("seiteZylinderRadius"))).toBe(true);
  }, 1200000);
  // Mutationsprobe Rampen: Rampen 0,1 länger gebaut, gegen die richtigen geprüft (Längs- und Querrippen)
  it("Mutationsprobe Rampen: Länge + 0,1 wird erkannt", async () => {
    const d = design(CASES["Seite: Rampen gerade an allen freien Enden"]), fl = d.wallRibs.flank, longer = r => ({ ...r, start: r.start + 0.1, end: r.end + 0.1 });
    const built = await build({ ...d, wallRibs: { ...d.wallRibs, flank: { ...fl, ramps: { long: longer(fl.ramps.long), cross: longer(fl.ramps.cross) } } } });
    expect((await check(built, d, false)).over.some(x => x.startsWith("seiteRampe"))).toBe(true);
  }, 1200000);
  itCases(["Seite: drei Längsrippen, eigene Querrippen, ohne Deckelrippen", "Seite: Zylinder an allen Kreuzungen", "Seite: Zylinder ohne Bohrung, mit Deckelrippen", "Seite: Querrippen wie auf dem Deckel, eckig, mit Deckelrippen", "Seite: Throat-Flansch, Längsrippe ab z 50",
    "Seite: Rampen gerade an allen freien Enden", "Seite: Rampen Ellipse mit Zylindern, Querrampen gekürzt", "Seite: Rampen Bogen kurz und lang, Längsrippe mitten"]);
});
