/** Luftvolumen mit gerundeten Mundecken (Stufe "occ", morph.js): gültig, STEP hin und zurück, Formelprüfung, dazu das Volumen gegen das Netz der App. */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildBody } from "./export.js";
import { formCheck, radialMorphAirCheck } from "./pruefung.js";
import { buildAir } from "../bodies.js";
import { makeProfile } from "../horn-math.js";
import { triangulate } from "../horn-mesh.js";
import { signedVolume } from "../test-helpers.js";

const engine = createGeometryEngine();
const appDesign = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: false, mouthRoundOn: true, ...p }; return exportDesign(q, engine(q).values); };

describe("gerundete Mundecken, Luftvolumen", () => {
  it.each([
    ["Standard, R 20", {}],
    ["größter Radius", { mouthRoundR: 9999 }],
    ["Klothoide im Eingang", { clothoidOn: true }],
    ["runder Throat, R 40", { morphOn: true, mouthRoundR: 40 }],
    ["Verrundung im Seitenriss", { filletOn: true }],
    ["runder Throat, R 40, Verrundung im Seitenriss", { morphOn: true, mouthRoundR: 40, filletOn: true }],
  ])("%s", async (_, p) => {
    const a = appDesign(p), d = brepInput(a);
    expect(brepUncovered(d)).toEqual([]);
    const kit = createKit(await initOC()), b = buildBody(kit, d), r = kit.report(b.body);
    expect(r.valid).toBe(true);
    expect(r.solids).toBe(1);
    expect(new kit.oc.BRepCheck_Analyzer(b.body, true, false, true).IsValid()).toBe(true);
    const back = kit.report(kit.readStep(kit.stepText(kit.toCad(b.body), "t.step")));
    expect(back.valid).toBe(true);
    expect(kit.sameVolume(r, back)).toBe(true);
    expect(formCheck(kit, d, b, true).over).toEqual([]);
    const v = Math.abs(signedVolume(kit.meshTriangles(b.body, 0.01, 0.2).triangles)), net = buildAir(a.s, a.rt, makeProfile(a.s, a.rt, a.hMouth, a.curve, a.hypexT, a.fillet), a.fillet, a.morph);
    expect(Math.abs(v / Math.abs(signedVolume(net.surfaces.flatMap(triangulate))) - 1)).toBeLessThan(0.001);   // Regressionsgrenze: gemessen 0,03 %
  }, 600000);

  it("Gegenprobe: ein Körper mit 0,1 mm größerem Mundradius fällt in der Formelprüfung", async () => {
    const d = brepInput(appDesign({})), kit = createKit(await initOC()), m = d.morph.mouth;
    const other = buildBody(kit, { ...d, morph: { ...d.morph, mouth: { ...m, R: m.R + 0.1 } } }).body;
    expect(radialMorphAirCheck(kit, d, other, false).rundung).toBeGreaterThan(1e-3);
  }, 600000);
});
