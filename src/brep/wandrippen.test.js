/**
 * Wandrippen auf Deckel/Boden des Radialhorns aus den Formeln (Stufe "occ", wandrippen.js): senkrecht und gekippt (senkrecht zur Wand),
 * Längs- und Querrippen, Teilung, Zylinder an Kreuzungen, Bauhöhe, nur oben bzw. unten, mit Verrundung im Seitenriss, mit Throat-Flansch
 * und Stützrippen. Je Fall wie der Export (brepStep): Bau und STEP in einer Instanz (buildStep), in einer frischen zurückgelesen gültig, ein
 * Körper, Volumen gleich, Prüfung gegen die Formel dicht am zurückgelesenen Körper (checkStep → formCheck mit wallRibCheck: Höhe über der
 * Wand bzw. entlang der Normalen, Breite bzw. Lage der Seitenflächen, Zylinder – Oberseite, Bohrungsboden, Radien –, nichts verloren;
 * Grenzen EPS_FORM, gekippte Seitenflächen 2·EPS_FORM).
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildStep, checkStep } from "./export.js";

const engine = createGeometryEngine();
const RIBS = { wallRibsOn: true, wallRibLongOn: true, wallRibCrossOn: true };
const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, ...RIBS, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

// Bau und Prüfung je in einer frischen OpenCascade-Instanz: der wasm-Speicher einer Instanz wächst nur (zusammen über 4 GB, export.js)
const check = async (built, d, dense) => checkStep(createKit(await initOC()), d, built, dense);
const build = async d => buildStep(createKit(await initOC()), d, "t.step");

const CASES = [
  ["senkrecht, Längs- und Querrippen, beide Seiten", {}],
  ["senkrecht, Teilung", { wallRibSplitOn: true }],
  ["senkrecht, Zylinder, Bauhöhe 120, nur unten", { wallRibCrossBossOn: true, wallRibCapOn: true, wallRibCap: 120, wallRibSide: "bottom" }],
  ["gekippt, nur oben", { wallRibNormal: true, wallRibSide: "top" }],
  ["gekippt, Teilung", { wallRibNormal: true, wallRibSplitOn: true }],
  ["gekippt, Zylinder, Bauhöhe 120", { wallRibNormal: true, wallRibCrossBossOn: true, wallRibCapOn: true, wallRibCap: 120 }],
  ["gekippt, Verrundung im Seitenriss", { wallRibNormal: true, filletOn: true }],
  ["gekippt, Throat-Flansch mit Stützrippen", { wallRibNormal: true, flangeOn: true, ribsOn: true }],
];

describe("Wandrippen", () => {
  it.each(CASES)("%s", async (_, p) => {
    const d = design(p);
    expect(brepUncovered(d)).toEqual([]);
    const f = await check(await build(d), d, true);
    expect(f.over).toEqual([]);
    expect(f.r.wandrippeStrahlen).toBeGreaterThan(0);
  }, 1200000);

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

  it("nicht abgedeckt: Rampen, gerundete Rippenkanten, gerundete Längskanten, Seitenrippen, Zylinder senkrecht zur Wand", () => {
    for (const p of [
      { wallRibLongRampStartOn: true, wallRibLongRampStart: 20 },
      { wallRibLongHeadR: 1 },
      { edgeOn: true, edgeR: 15 },
      { wallRibFlankLongOn: true },
      { wallRibNormal: true, wallRibBossNormal: true, wallRibCrossBossOn: true },
    ]) expect(brepUncovered(design(p))).toContain("ribs");
  });
});
