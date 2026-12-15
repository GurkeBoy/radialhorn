/**
 * Gemeinsames der Tests der genähten Schale des Radialhorns (Stufe "occ", schale-genaeht*.test.js; morph.js buildRadialSewnShell, im Export
 * über buildBody statt radial.js, wo sewnShellCovered gilt). Je Fall: der Export nimmt die genähte Schale, gültig, ein Körper, STEP
 * zurückgelesen gleich, Formelprüfung dicht ohne Überschreitung (radialFormulaCheck), Volumen gegen die Formel und Bohrungen mit
 * Referenzvolumen (sewnShellCheck). Aufgeteilt auf mehrere Dateien, weil Vitest die Fälle einer Datei nacheinander rechnet.
 */
import { it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildBody } from "./export.js";
import { formCheck, sewnShellCheck } from "./pruefung.js";

const engine = createGeometryEngine();
export const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

const CASES = {
  "Standard": {},
  "Verrundung im Seitenriss": { filletOn: true },
  "Klothoide 150": { clothoidOn: true, clothoidLength: 150 },
  "Wand 20": { wandstaerke: 20 },
};

/** Ein it je genanntem Fall (je Fall eine frische OpenCascade-Instanz, quer-helfer.js). */
export function itCases(names) {
  for (const name of names) {
    if (!(name in CASES)) throw new Error(`Schale genäht: unbekannter Fall ${name}`);
    it(name, async () => {
      const d = design(CASES[name]), kit = createKit(await initOC());
      expect(brepUncovered(d)).toEqual([]);
      const b = buildBody(kit, d), r = kit.report(b.body);
      expect(b.log.schaleGenaeht).toBeTruthy();
      expect(r.valid).toBe(true);
      expect(r.solids).toBe(1);
      const back = kit.report(kit.readStep(kit.stepText(kit.toCad(b.body), "t.step")));
      expect(back.valid).toBe(true);
      expect(back.solids).toBe(1);
      expect(kit.sameVolume(r, back)).toBe(true);
      expect(formCheck(kit, d, b, true).over).toEqual([]);
      const c = sewnShellCheck(kit, d, b.body, true);
      expect(c.volumen).toBeLessThanOrEqual(c.volumenGrenze);
      expect(c.bohrungen).toBeGreaterThan(0);
      expect(c.bohrungHart).toBe(0);
      expect(c.bohrungUeber).toBe(0);
    }, 900000);
  }
}
