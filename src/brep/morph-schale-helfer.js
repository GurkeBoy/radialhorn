/**
 * Gemeinsames der Tests der Schale mit rundem Throat und gerundeten Mundecken (Stufe "occ", morph-schale*.test.js, mundecken-*.test.js). Je Fall: abgedeckt, gültig auch exakt (Kurve auf
 * Fläche), ein Körper, STEP hin und zurück gleich, Formelprüfung (formCheck mit radialMorphShellCheck) dicht ohne Überschreitung. Die Formelprüfung
 * nimmt die Außenrundung aus demselben Plan wie der Bau; unabhängig davon ist der Volumenvergleich mit dem Netz der App (outerRows).
 */
import { it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildBody, buildStep, checkStep } from "./export.js";
import { formCheck } from "./pruefung.js";
import { hasRounding } from "../horn-math.js";
import { computeVolumes } from "../volume.js";
import { signedVolume } from "../test-helpers.js";

const engine = createGeometryEngine();
const appDesign = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, morphOn: true, ...p }; return exportDesign(q, engine(q).values); };
export const design = p => brepInput(appDesign(p));
/** Volumen der Schale im Netz der App; Rippen und Lamellen stecken dort in der Wand, computeVolumes rechnet den Überlapp heraus. */
const netVolume = p => computeVolumes(appDesign(p)).shell;
export const newKit = async () => createKit(await initOC());

/** Mit Wandrippen wie im Export (brepStep): Bau und Prüfung am zurückgelesenen STEP in je einer eigenen Instanz, zusammen reicht der wasm-Speicher
 *  bei gekippten Rippen nicht (runder Throat, R 40: Bau 2,4 GB, mit Prüfung über 4,3 GB, gemessen 2026-12-31). */
async function ribCase(p, d) {
  const bau = await newKit(), b = buildBody(bau, d);
  // am gebauten Körper: zurückgelesen liegen Kurven an Rippen bis 4 µm neben ihrer Fläche, auch ohne Mundecken (gemessen 2026-12-31)
  expect(new bau.oc.BRepCheck_Analyzer(b.body, true, false, true).IsValid()).toBe(true);
  const built = buildStep(bau, d, "t.step", b), { r: fc, over } = await checkStep(newKit, d, built, true);
  expect(over).toEqual([]);
  expect(fc.uebergangStrahlen).toBeGreaterThan(20);
  expect(fc.wandrippeStrahlen).toBeGreaterThan(0);
  expect(fc.netzFehler).toBe(0);
  const kit = await newKit(), body = kit.readStep(built.step);
  const v = Math.abs(signedVolume(kit.meshTriangles(body, 0.01, 0.2).triangles)), vNet = netVolume(p);
  expect(Math.abs(v / vNet - 1)).toBeLessThan(0.002);
}

/** Fälle [Name, Werte]. */
export function itCases(cases) {
  it.each(cases)("%s", async (_, p) => {
    const d = design(p);
    expect(hasRounding(d.morph)).toBe(true);
    expect(brepUncovered(d)).toEqual([]);
    if (d.wallRibs) return ribCase(p, d);
    const kit = await newKit(), b = buildBody(kit, d), r = kit.report(b.body);
    expect(r.valid).toBe(true);
    expect(r.solids).toBe(1);
    expect(new kit.oc.BRepCheck_Analyzer(b.body, true, false, true).IsValid()).toBe(true);
    const back = kit.report(kit.readStep(kit.stepText(kit.toCad(b.body), "t.step")));
    expect(back.valid).toBe(true);
    expect(back.solids).toBe(1);
    expect(kit.sameVolume(r, back)).toBe(true);
    const { r: fc, over } = formCheck(kit, d, b, true);
    expect(over).toEqual([]);
    expect(fc.uebergangStrahlen).toBeGreaterThan(20);
    expect(fc.netzFehler).toBe(0);
    // Regressionsgrenze: gemessen höchstens 0,12 % (Wand 5, das Netz mischt an der Ecke anders); Volumen aus dem Feinnetz, nicht aus OpenCascade
    if (d.flange) expect(fc.platteStrahlen).toBeGreaterThan(0);
    if (d.vanes?.ok) expect(fc.lamellenStrahlen).toBeGreaterThan(0);
    if (d.flange?.ribs) expect(fc.rippenStrahlen).toBeGreaterThan(0);
    const v = Math.abs(signedVolume(kit.meshTriangles(b.body, 0.01, 0.2).triangles)), vNet = netVolume(p);
    expect(Math.abs(v / vNet - 1)).toBeLessThan(0.002);
  }, 2400000);
}
