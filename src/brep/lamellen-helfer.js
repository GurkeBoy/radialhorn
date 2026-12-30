/**
 * Gemeinsames der Lamellen-Tests (Stufe "occ", lamellen*.test.js), Lamellen des Radialhorns aus den Formeln (lamellen.js): ab dem Throat
 * durch die Traktrix (Knick am Beginn der geraden Wand), mit Spitzen, gestaffelt, mit Klothoide (ohne Knick), mit Throat-Flansch, Mund unter
 * 30°, Ende vor dem Mund. Je Fall: gültig, ein Körper, STEP zurückgelesen gleich, Prüfung gegen die Formel dicht (formCheck: Wand wie in
 * radial.test.js, die Strahlen weichen den Lamellen aus; Lamellen: Dicke quer zur Mittellinie in drei Höhen, von Boden bis Deckel ein Stück,
 * Stirnen an den Endpunkten; Grenzen EPS_FORM). Aufgeteilt auf mehrere Dateien, weil Vitest die Fälle einer Datei nacheinander in einem
 * Worker rechnet – so laufen sie parallel.
 */
import { it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildBody } from "./export.js";
import { formCheck } from "./pruefung.js";

const engine = createGeometryEngine();
export const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, vanesOn: true, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

// je Fall eine frische OpenCascade-Instanz: der wasm-Speicher wächst trotz Freigabe weiter (quer-helfer.js)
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

const CASES = {
  "ab dem Throat (Knick 7,2° am Beginn der geraden Wand)": { vaneStart: 0, vaneCount: 3 },
  "Beginn bei z 150, Spitzen": { vaneCount: 3, vaneTipStart: true, vaneTipEnd: true },
  "ab dem Throat, Spitzen": { vaneStart: 0, vaneCount: 3, vaneTipStart: true, vaneTipEnd: true },
  "gestaffelt, 2 Stufen": { vaneStart: 0, vaneCount: 1, vaneStagger: true, vaneStages: 2 },
  "Klothoide 150 (ohne Knick)": { vaneStart: 0, vaneCount: 3, clothoidOn: true, clothoidLength: 150 },
  "Klothoide 150, Spitzen": { vaneStart: 0, vaneCount: 3, clothoidOn: true, clothoidLength: 150, vaneTipStart: true, vaneTipEnd: true },
  "Throat-Flansch, 5 Lamellen": { vaneStart: 0, vaneCount: 5, flangeOn: true },
  "Throat-Flansch, 5 Lamellen, Spitzen": { vaneStart: 0, vaneCount: 5, flangeOn: true, vaneTipStart: true },
  "Mund 30°": { vaneStart: 0, vaneCount: 3, rimMode: "angle", rimAngle: 30 },
  "Ende bei z 300": { vaneStart: 0, vaneCount: 3, vaneEndMode: "z", vaneEnd: 300 },
};

/** Ein it je genanntem Fall. */
export function itCases(names) {
  for (const name of names) {
    if (!(name in CASES)) throw new Error(`Lamellen: unbekannter Fall ${name}`);
    it(name, async () => {
      const d = design(CASES[name]);
      expect(brepUncovered(d)).toEqual([]);
      expect(d.vanes.ok).toBe(true);
      const { b, kit } = await built(d), f = formCheck(kit, d, b, true);
      expect(f.over).toEqual([]);
      expect(f.r.lamellenStrahlen).toBeGreaterThan(0);
      expect(f.r.durchgehend).toBeGreaterThan(0);
      // keine Splitter: kürzeste Kante ist die Stirn einer Spitze (0,2 mm), sonst die Lamellendicke (vorher 0,007 mm am Beginn der geraden Wand). Erst nach
      // formCheck: ohne die Lamellen fehlten auch ihre kurzen Kanten
      expect(kit.slivers(b.body).kante).toBeGreaterThan(0.19);
      // Mund senkrecht zur Wand: genähte Schale (export.js, sewnShellCovered; Mund unter Winkel deckt shellPlan nicht ab → radial.js)
      expect(b.log.schaleGenaeht !== undefined).toBe(CASES[name].rimMode !== "angle");
      // Zeitgrenze nur gegen Hängen: gestaffelt allein 324 s, mit allen OCC-Dateien parallel 613 s (2026-12-16)
    }, 1800000);
  }
}
