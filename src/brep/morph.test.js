/**
 * Runder Throat des Radialhorns aus den Formeln (Stufe "occ", morph.js): Luftvolumen mit dem Übergang rund → eckig, Rundung in den Zeilen.
 * Je Fall gültig auch exakt (Kurve auf Fläche), STEP hin und zurück, Formelprüfung (radialMorphAirCheck) dicht ohne Überschreitung.
 * Mutationsproben: der scharfe Körper und eine um 0,1 mm längere Übergangslänge fallen in der Formelprüfung.
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { KNOWN } from "../test-designs.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildBody } from "./export.js";
import { buildRadial } from "./radial.js";
import { buildRadialMorph } from "./morph.js";
import { radialMorphAirCheck, formCheck } from "./pruefung.js";

const engine = createGeometryEngine();
const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, ...p }; return brepInput(exportDesign(q, engine(q).values)); };
const known = id => KNOWN.find(k => k.id === id).example;

const CASES = [
  ["Standard (Übergang = Throat-Durchmesser)", { morphOn: true }],
  ["Übergang 200 mm, bis in den geraden Bereich", { morphOn: true, morphLength: 200 }],
  ["Übergang bis zum Mund", { morphOn: true, morphLength: 100000 }],
  ["Übergangsbogen (Klothoide) im Eingang", { morphOn: true, clothoidOn: true }],
  // der Deckel steigt schon im Eingang: Zeilen ab dort Höhenlinien (morph.js, rowBlend)
  ["Verrundung im Seitenriss", { morphOn: true, filletOn: true }],
  ["Verrundung im Seitenriss, Übergang 200 mm", { morphOn: true, filletOn: true, morphLength: 200 }],
  ["Klothoiden-Verrundung im Seitenriss", { morphOn: true, filletClothoidOn: true }],
  ["luft-uebergang-doppelt (Netz mit doppelten Kanten)", known("luft-uebergang-doppelt")],
];

describe("runder Throat, Luftvolumen", () => {
  it.each(CASES)("%s", async (_, p) => {
    const d = design(p);
    expect(d.morph?.r).toBeGreaterThan(0);
    expect(brepUncovered(d)).toEqual([]);
    const kit = createKit(await initOC()), b = buildBody(kit, d), r = kit.report(b.body);
    expect(r.valid).toBe(true);
    expect(r.solids).toBe(1);
    expect(new kit.oc.BRepCheck_Analyzer(b.body, true, false, true).IsValid()).toBe(true);
    const back = kit.report(kit.readStep(kit.stepText(kit.toCad(b.body), "t.step")));
    expect(back.valid).toBe(true);
    expect(back.solids).toBe(1);
    expect(kit.sameVolume(r, back)).toBe(true);
    const { r: fc, over } = formCheck(kit, d, b, true);
    expect(over).toEqual([]);
    expect(fc.strahlen).toBeGreaterThan(50);
  }, 600000);

  it("abgedeckt auch mit Mundecken und Verrundung im Seitenriss; nicht ohne Traktrix", () => {
    for (const o of [{ morphOn: true }, { filletOn: true }, { morphOn: true, filletOn: true }]) expect(brepUncovered(design({ mouthRoundOn: true, ...o }))).toEqual([]);
    expect(brepUncovered(design({ morphOn: true, Lt: 0 }))).toContain("morph");
  });

  it("Mutationsprobe: scharfer Körper und Übergang + 0,1 mm fallen in der Formelprüfung", async () => {
    const d = design({ morphOn: true }), kit = createKit(await initOC());
    expect(radialMorphAirCheck(kit, d, buildRadial(kit, { ...d, morph: null }).body, false).rundung).toBeGreaterThan(1);
    const longer = buildRadialMorph(kit, { ...d, morph: { ...d.morph, length: d.morph.length + 0.1 } }).body;
    expect(radialMorphAirCheck(kit, d, longer, false).rundung).toBeGreaterThan(1e-3);
  }, 600000);
});
