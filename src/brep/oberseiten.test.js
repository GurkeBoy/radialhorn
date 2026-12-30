/** Oberseite an einer Kreuzung als eine Fläche (oberseiten.js) an einem kleinen Körper aus der Formel (Stufe "occ", Sekunden). */
import { describe, it, expect, beforeAll } from "vitest";
import initOC from "replicad-opencascadejs";
import { createKit } from "./kern.js";
import { createSurfaces } from "./flaeche.js";
import { joinTops, topRuns } from "./oberseiten.js";

// Längsrippe entlang x von 0 bis 20, 4 mm breit; Querrippe von x 8 bis 12, 16 mm breit. Oberseite z(x): bis x = 10 gekrümmt, dahinter gerade, ohne Knick.
// τ läuft bis 1 mit 10, dahinter mit 20 mm je Einheit, wie an einer Teilung der Wand
const xOf = tau => tau <= 1 ? 10 * tau : 20 * tau - 10, zOf = x => x <= 10 ? 20 + 0.01 * x * x : 21 + 0.2 * (x - 10);
const rib = (f, bend = 0) => {
  const z = x => zOf(x) + (x > 10 ? bend * (x - 10) : 0), yc = () => 10 * f;
  return { f, folds: [], yc, O: tau => [xOf(tau), z(xOf(tau))], topAt: (tau, h, dy) => [xOf(tau), 10 * f + dy, z(xOf(tau))] };
};
const geometry = long => ({ t: 4, Hs: 10, bosses: [], long, frame: tau => ({ P: [xOf(tau), 0] }) });
const PLAIN = [[0, 1], [1, 1.5]], JOINED = [{ c: { id: "Q1", tau: 0.9 }, level: true, faces: [8, 12].map(x => ({ P: [x, 0], N: [0, 1] })) }];

describe("Gemeinsame Oberseite an einer Kreuzung", () => {
  let kit, S;
  beforeAll(async () => { kit = createKit(await initOC()); S = createSurfaces(kit); }, 60000);
  // Körper unter z(x) + up über [a, b] × [c, e], Oberseite als eigene Fläche
  const block = (a, b, c, e, up = 0) => {
    const g = [0, 0.25, 0.5, 0.75, 1], sf = S.tensorInterp((u, v) => { const x = a + (b - a) * u; return [x, c + (e - c) * v, zOf(x) + up]; }, g, g);
    return new kit.oc.BRepPrimAPI_MakePrism(S.faceOfSurface(sf), new kit.oc.gp_Vec(0, 0, -15), false, true).Shape();
  };
  const body = (up = 0, ribs = [0]) => kit.parts(kit.fuseConnected([block(8, 10, -8, 8, up), block(10, 12, -8, 8, up), ...ribs.flatMap(f => [block(0, 8, 10 * f - 2, 10 * f + 2), block(12, 20, 10 * f - 2, 10 * f + 2)])])[0], "TopAbs_SOLID")[0];
  const runsOf = (G, plain = PLAIN) => G.long.map(L => topRuns(G, L, plain, JOINED));
  // nur die rechte Seite steht im Testkörper: die linke wird nicht gefunden und bleibt
  const join = (b, G) => { const r = joinTops(kit, S, b, G, runsOf(G).flatMap(x => x.runs)); r.right = r.log.getrennt.filter(x => !x.includes("links")); return r; };

  it("vier Teilflächen über eine Teilung mit Krümmungssprung hinweg werden eine; Form, Kanten und Volumen bleiben, auch im STEP", () => {
    const b = body(), G = geometry([rib(0)]), before = kit.report(b), r = join(b, G), after = kit.report(r.body), n = x => Object.values(x.faces).reduce((p, q) => p + q, 0);
    expect(r.right).toEqual([]);
    expect(r.log.ersetzt.map(x => x.slice(0, 4))).toEqual([[0, "Q1", 1, 4]]);
    expect(after.valid).toBe(true); expect(after.solids).toBe(1);
    expect(n(after)).toBe(n(before) - 3);
    expect(after.volume).toBeCloseTo(before.volume, 4);
    const back = kit.report(kit.readStep(kit.stepText(r.body, "t.step")));
    expect(back.valid).toBe(true); expect(back.volume).toBeCloseTo(before.volume, 4);
    // eine Fläche: vor, auf und hinter der Querrippe dieselbe
    const at = p => kit.parts(r.body, "TopAbs_FACE").findIndex(f => { const op = new kit.oc.BRepExtrema_DistShapeShape(new kit.oc.BRepBuilderAPI_MakeVertex(new kit.oc.gp_Pnt(...p)).Vertex(), f); return op.Value() < 1e-6; });
    expect(new Set([[3, 0], [9, 6], [11, -6], [11, 1], [17, 0]].map(([x, y]) => at([x, y, zOf(x)]))).size).toBe(1);
  });
  it("liegt die Querrippe 0,01 mm höher, bleibt alles wie es war, mit Grund", () => {
    const b = body(0.01), r = join(b, geometry([rib(0)]));
    expect(r.body).toBe(b);
    expect(r.right).toEqual([expect.stringContaining("folgt der Längsrippe nicht")]);
  });
  it("eine Querrippe über zwei Längsrippen gehört keiner allein: bleibt, mit Grund für beide", () => {
    const r = join(body(0, [-0.5, 0.5]), geometry([rib(-0.5), rib(0.5)]));
    expect(r.log.ersetzt).toEqual([]);
    expect(r.right.length).toBe(2);
    for (const x of r.right) expect(x).toContain("über mehrere Längsrippen");
  });
  it("knickt die Formel unter der Querrippe, wird nichts verbunden", () => {
    const [{ runs, getrennt }] = runsOf(geometry([rib(0, 1e-3)]));
    expect(runs).toEqual([]);
    expect(getrennt).toEqual([expect.stringContaining("Knick")]);
  });
  it("Teilung knapp neben der Querrippe: glatt kommt der Abschnitt dahinter dazu, mit Knick endet die Fläche dort", () => {
    const beside = [{ c: { id: "Q1", tau: 0.7 }, level: true, faces: [5, 9.5].map(x => ({ P: [x, 0], N: [0, 1] })) }], secs = bend => { const G = geometry([rib(0, bend)]); return topRuns(G, G.long[0], PLAIN, beside).runs.map(r => r.secs); };
    expect(secs(0)).toEqual([PLAIN]);
    expect(secs(1e-3)).toEqual([[PLAIN[0]]]);
  });
});
