/**
 * Gerundete Längskanten des Radialhorns aus den Formeln (Stufe "occ", kanten.js; eigene Datei wegen der Laufzeit). Anlass der gebündelten
 * Strahlen in pruefung.js: mit Einzelstrahlen lief hier der wasm-Speicher über (2026-12-13, „memory access out of bounds“ ab dem zweiten Fall).
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildBody } from "./export.js";
import { radialEdgeCheck, formCheck, meshTight } from "./pruefung.js";

const engine = createGeometryEngine();
const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, ...p }; return brepInput(exportDesign(q, engine(q).values)); };
const wall = { showWandstaerke: true };

// je Fall eine frische OpenCascade-Instanz (radial.test.js)
async function built(d) {
  const kit = createKit(await initOC());
  const b = buildBody(kit, d), r = kit.report(b.body);
  expect(r.valid).toBe(true);
  expect(r.solids).toBe(1);
  const back = kit.report(kit.readStep(kit.stepText(kit.toCad(b.body), "t.step")));
  expect(back.valid).toBe(true);
  expect(back.solids).toBe(1);
  expect(Math.abs(back.volume / r.volume - 1)).toBeLessThanOrEqual(r.volumeError + back.volumeError);
  return { ...b, kit };
}

/**
 * Je Fall gültig auch exakt (Kurve auf Fläche, BRepCheck_Analyzer mit exakter Prüfung), Formelprüfung samt
 * Kantenstrahlen (Abstand r vom Kugelmittelpunkt) und Kehle mit Ausrundung. Mutationsprobe: der scharfe Körper fällt in den Kantenstrahlen.
 */
const EDGES = [
  ["Kantenradius = Wand 20", {}],
  ["Kantenradius 15", { edgeR: 15 }],
  ["Kantenradius 5", { edgeR: 5 }],
  ["Verrundung Kreis", { filletOn: true }],
  ["Wand 6", { wandstaerke: 6 }],
  ["Throat-Flansch mit Stützrippen, 15", { flangeOn: true, ribsOn: true, edgeR: 15 }],
  ["Lamellen, 15", { vanesOn: true, edgeR: 15 }],
];

describe("gerundete Kanten", () => {
  it.each(EDGES)("%s", async (_, p) => {
    const d = design({ ...wall, edgeOn: true, ...p });
    expect(d.edgeR).toBeGreaterThan(0);
    expect(brepUncovered(d)).toEqual([]);
    const b = await built(d), { kit } = b;
    expect(b.log.luft).toBe("genäht");   // Luft aus den Formelflächen (morph.js), nicht aus radial.js (Bohrungen scheiterten dort)
    expect(new kit.oc.BRepCheck_Analyzer(b.body, true, false, true).IsValid()).toBe(true);
    const { r, over } = formCheck(kit, d, b, true);
    expect(over).toEqual([]);
    expect(r.kantenStrahlen).toBeGreaterThan(0);
  }, 1800000);   // Zeitgrenze nur gegen Hängen (unter voller Last bis 10 min, wie lamellen-helfer.js)

  // Bis 2026-12-23 blieb beim Abziehen der Luft eine Haut ohne Dicke über der Mundöffnung stehen: gültig, ein Körper, Volumen und alle Strahlen
  // richtig. Hier wird sie nachgestellt: der Körper und dazu die Mundfläche der Luft
  it("Gegenprobe: Haut über der Mundöffnung fällt in der Netzprüfung auf", async () => {
    const d = design({ ...wall, edgeOn: true, edgeR: 10 }), kit = createKit(await initOC()), b = buildBody(kit, d), { oc } = kit, s = d.s;
    expect(meshTight(kit, b.body).netzFehler).toBe(0);
    const onArc = f => kit.meshTriangles(f, 0.1, 0.3).triangles.flat().every(q => Math.abs(Math.hypot(q[0], q[2] - s.zFocus) - s.arcR) < 1e-3);
    const skin = kit.parts(b.air(), "TopAbs_FACE").filter(onArc);
    expect(skin.length).toBeGreaterThan(0);
    const builder = new oc.TopoDS_Builder(), comp = new oc.TopoDS_Compound();
    builder.MakeCompound(comp);
    for (const x of [b.body, ...skin]) builder.Add(comp, x);
    expect(meshTight(kit, comp).netzFehler).toBeGreaterThan(0);
  }, 600000);

  it("Mutationsprobe: scharfer Körper fällt in den Kantenstrahlen", async () => {
    const d = design({ ...wall, edgeOn: true, edgeR: 15 }), kit = createKit(await initOC());
    expect(radialEdgeCheck(kit, d, buildBody(kit, { ...d, edgeR: 0 }).body, false).kante).toBeGreaterThan(1);
  }, 300000);
});
