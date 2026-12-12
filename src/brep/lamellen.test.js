/**
 * Lamellen des Radialhorns aus den Formeln (Stufe "occ", lamellen.js): ab dem Throat durch die Traktrix (Knick am Beginn der geraden Wand),
 * mit Spitzen, gestaffelt, mit Klothoide (ohne Knick), mit Throat-Flansch, Mund unter 30°, Ende vor dem Mund. Je Fall: gültig, ein Körper,
 * STEP zurückgelesen gleich, Prüfung gegen die Formel dicht (formCheck: Wand wie in radial.test.js, die Strahlen weichen den Lamellen aus;
 * Lamellen: Dicke quer zur Mittellinie in drei Höhen, von Boden bis Deckel ein Stück, Stirnen an den Endpunkten; Grenzen EPS_FORM).
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildBody } from "./export.js";
import { formCheck } from "./pruefung.js";

const engine = createGeometryEngine();
const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, vanesOn: true, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

// je Fall eine frische OpenCascade-Instanz: der wasm-Speicher wächst trotz Freigabe weiter (quer.test.js)
async function built(d) {
  const kit = createKit(await initOC());
  const b = buildBody(kit, d), r = kit.report(b.body);
  expect(r.valid).toBe(true);
  expect(r.solids).toBe(1);
  const back = kit.report(kit.readStep(kit.stepText(kit.toCad(b.body), "t.step")));
  expect(back.valid).toBe(true);
  expect(back.solids).toBe(1);
  expect(Math.abs(back.volume / r.volume - 1)).toBeLessThanOrEqual(r.volumeError + back.volumeError);
  return { b, kit };
}

const CASES = [
  ["ab dem Throat (Knick 7,2° am Beginn der geraden Wand)", { vaneStart: 0, vaneCount: 3 }],
  ["Beginn bei z 150, Spitzen", { vaneCount: 3, vaneTipStart: true, vaneTipEnd: true }],
  ["ab dem Throat, Spitzen", { vaneStart: 0, vaneCount: 3, vaneTipStart: true, vaneTipEnd: true }],
  ["gestaffelt, 2 Stufen", { vaneStart: 0, vaneCount: 1, vaneStagger: true, vaneStages: 2 }],
  ["Klothoide 150 (ohne Knick)", { vaneStart: 0, vaneCount: 3, clothoidOn: true, clothoidLength: 150 }],
  ["Throat-Flansch, 5 Lamellen", { vaneStart: 0, vaneCount: 5, flangeOn: true }],
  ["Mund 30°", { vaneStart: 0, vaneCount: 3, rimMode: "angle", rimAngle: 30 }],
  ["Ende bei z 300", { vaneStart: 0, vaneCount: 3, vaneEndMode: "z", vaneEnd: 300 }],
];

describe("Lamellen", () => {
  it.each(CASES)("%s", async (_, p) => {
    const d = design(p);
    expect(brepUncovered(d)).toEqual([]);
    expect(d.vanes.ok).toBe(true);
    const { b, kit } = await built(d), f = formCheck(kit, d, b, true);
    expect(f.over).toEqual([]);
    expect(f.r.lamellenStrahlen).toBeGreaterThan(0);
    expect(f.r.durchgehend).toBeGreaterThan(0);
  }, 600000);

  // Mutationsprobe: Lamellen 0,02 dicker gebaut, gegen die richtigen geprüft (gemessen 2026-12-12: Dicke 1,0·10⁻²). Die Prüfung fand auch
  // den ersten Aufbau ohne Knick (Seitenlinien der Geraden am Ende der Kurve angesetzt): Dicke 6,0·10⁻³.
  it("Mutationsprobe: Dicke + 0,02 wird erkannt", async () => {
    const d = design({ vaneStart: 0, vaneCount: 3 }), kit = createKit(await initOC());
    const b = buildBody(kit, { ...d, vanes: { ...d.vanes, thickness: d.vanes.thickness + 0.02 } });
    expect(formCheck(kit, d, b, false).over.some(x => x.startsWith("dicke"))).toBe(true);
  }, 300000);

  it("ohne Wand (Luftvolumen) ohne Lamellen, wie die App", async () => {
    const d = design({ showWandstaerke: false, vaneStart: 0 });
    expect(d.wall).toBe(0);
    expect(brepUncovered(d)).toEqual([]);
  });
});
