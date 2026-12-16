/**
 * Gemeinsames der Wandrippen-Tests (Stufe "occ", wandrippen-*.test.js): Entwurf, Bau und Prüfung wie der Export, die Fälle. Aufgeteilt auf
 * mehrere Dateien, weil Vitest die Fälle einer Datei nacheinander in einem Worker rechnet – so laufen sie parallel.
 *
 * Je Fall wie der Export (brepStep): Bau und STEP in einer Instanz (buildStep), in einer frischen zurückgelesen gültig, ein Körper, Volumen
 * gleich, Prüfung gegen die Formel dicht am zurückgelesenen Körper (checkStep → formCheck mit wallRibCheck: Höhe über der Wand bzw. entlang
 * der Normalen, Breite bzw. Lage der Seitenflächen, Zylinder – Oberseite, Bohrungsboden, Radien –, nichts verloren; Grenzen EPS_FORM,
 * gekippte Seitenflächen 2·EPS_FORM; Seitenrippen mit flankRibCheck, Grenzen EPS_FORM).
 */
import { it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildStep, checkStep } from "./export.js";

const engine = createGeometryEngine();
const RIBS = { wallRibsOn: true, wallRibLongOn: true, wallRibCrossOn: true };
export const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, ...RIBS, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

// Bau und Prüfung je in einer frischen OpenCascade-Instanz: der wasm-Speicher einer Instanz wächst nur (zusammen über 4 GB, export.js)
export const check = async (built, d, dense) => checkStep(createKit(await initOC()), d, built, dense);
export const build = async d => buildStep(createKit(await initOC()), d, "t.step");

export const CASES = {
  "senkrecht, Längs- und Querrippen, beide Seiten": {},
  "senkrecht, Teilung": { wallRibSplitOn: true },
  "senkrecht, Zylinder, Bauhöhe 120, nur unten": { wallRibCrossBossOn: true, wallRibCapOn: true, wallRibCap: 120, wallRibSide: "bottom" },
  "gekippt, nur oben": { wallRibNormal: true, wallRibSide: "top" },
  "gekippt, Teilung": { wallRibNormal: true, wallRibSplitOn: true },
  "gekippt, Zylinder, Bauhöhe 120": { wallRibNormal: true, wallRibCrossBossOn: true, wallRibCapOn: true, wallRibCap: 120 },
  "gekippt, Verrundung im Seitenriss": { wallRibNormal: true, filletOn: true },
  "gekippt, Throat-Flansch mit Stützrippen": { wallRibNormal: true, flangeOn: true, ribsOn: true },
  // Seitenrippen (seitenrippen.js)
  "Seite: drei Längsrippen, eigene Querrippen, ohne Deckelrippen": { wallRibLongOn: false, wallRibCrossOn: false, wallRibFlankLongOn: true, wallRibFlankLongCount: 3, wallRibFlankCrossOn: true, wallRibFlankCrossCount: 3 },
  "Seite: Querrippen wie auf dem Deckel, eckig, mit Deckelrippen": { wallRibFlankLongOn: true, wallRibFlankCrossOn: true, wallRibFlankCrossMode: "deck", wallRibCornerR: 0 },
  "Seite: Throat-Flansch, Längsrippe ab z 50": { wallRibLongOn: false, wallRibCrossOn: false, flangeOn: true, wallRibFlankLongOn: true, wallRibFlankLongStartMode: "z", wallRibFlankLongStart: 50, wallRibFlankCrossOn: true },
};

/** Ein it je genanntem Fall: abgedeckt, Prüfung dicht ohne Überschreitung, Rippen getroffen. */
export function itCases(names) {
  for (const name of names) {
    if (!(name in CASES)) throw new Error(`Wandrippen: unbekannter Fall ${name}`);
    it(name, async () => {
      const d = design(CASES[name]);
      expect(brepUncovered(d)).toEqual([]);
      const built = await build(d), f = await check(built, d, true);
      expect(built.log.schaleGenaeht).toBeDefined();   // Radialhorn scharf: die genähte Schale (export.js, sewnShellCovered)
      expect(f.over).toEqual([]);
      if (d.wallRibs.ribs.length) expect(f.r.wandrippeStrahlen).toBeGreaterThan(0);
      if (d.wallRibs.flank) expect(f.r.seiteStrahlen).toBeGreaterThan(0);
      // Zeitgrenze nur gegen Hängen: allein bis 947 s (gekippt, Zylinder, Bauhöhe 120; 2026-12-15), mit allen OCC-Dateien parallel über 1200 s
    }, 3600000);
  }
}
