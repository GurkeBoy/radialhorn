/**
 * Gemeinsames der Tests der Schale mit rundem Throat (Stufe "occ", morph-schale*.test.js). Je Fall: abgedeckt, gültig auch exakt (Kurve auf
 * Fläche), ein Körper, STEP hin und zurück gleich, Formelprüfung (formCheck mit radialMorphShellCheck) dicht ohne Überschreitung. Die Formelprüfung
 * nimmt die Außenrundung aus demselben Plan wie der Bau; unabhängig davon ist der Volumenvergleich mit dem Netz der App (outerRows).
 */
import { it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildBody } from "./export.js";
import { formCheck } from "./pruefung.js";
import { buildShell } from "../bodies.js";
import { makeProfile } from "../horn-math.js";
import { triangulate } from "../horn-mesh.js";
import { signedVolume } from "../test-helpers.js";

const engine = createGeometryEngine();
const appDesign = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, morphOn: true, ...p }; return exportDesign(q, engine(q).values); };
export const design = p => brepInput(appDesign(p));
/** Volumen der Schale im Netz der App. */
function netVolume(p) {
  const d = appDesign(p), net = buildShell(d.s, d.rt, makeProfile(d.s, d.rt, d.hMouth, d.curve, d.hypexT, d.fillet), d.fillet, d.wall, d.flange, d.edgeR, d.morph, undefined, d.vanes, d.wallRibs);
  return Math.abs(signedVolume(net.surfaces.flatMap(triangulate)));
}
export const newKit = async () => createKit(await initOC());

export function itCases(cases) {
  it.each(cases)("%s", async (_, p) => {
    const d = design(p);
    expect(d.morph?.r).toBeGreaterThan(0);
    expect(brepUncovered(d)).toEqual([]);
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
  }, 1200000);
}
