// Querrippen an der gerundeten Außenkante (rib-corner.js): runder Throat, „Verbinden“ aus – senkrecht zur Fläche, volle Höhe bis kurz vor die
// Mitte der Rundung, Rampen entlang der Fläche; Deckel, Boden und Seiten, senkrecht und gekippt
import { describe, it, expect } from "vitest";
import { solveHorn, makeProfile, throatMorph, cornerRadius, wavefrontAtAxis } from "./horn-math.js";
import { buildShellGeometry, shellPlanOutline } from "./horn-mesh.js";
import { surfaceTriangles } from "./flange-ribs.js";
import { resolveWallRibs } from "./wall-ribs.js";
import { DECK_END, flushHeight, flushPoint, SIDE_END } from "./rib-corner.js";
import { edgeCheck, signedVolume } from "./test-helpers.js";

const RT = 25.4, W = 10, Z = 50, T = 4, HD = 15, HS = 10;
const s = solveHorn(500, 60, RT, 182, 90), profile = makeProfile(s, RT, 200, "exponential", 0.5), outline = shellPlanOutline(s, RT, W, 0), morph = throatMorph(s, RT, 200);
const at = { count: 1, from: Z, to: Z }, NONE = { start: 0, end: 0 };

const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const area2 = ([a, b, c]) => { const u = sub(b, a), v = sub(c, a); return dot(u, u) * dot(v, v) - dot(u, v) ** 2; };   // (2 · Fläche)²

function build({ normal = false, ramp = {}, sideRamp = {}, edges = undefined, connect = false, round = true, long = null, bosses = null, deck = true, flank = true } = {}) {
  const spec = { side: "both", thickness: T, height: HD, cap: null, long: null, cross: { ...at, span: "wall" }, nodes: [], normal, edges, ramps: { long: NONE, cross: { ...NONE, ...ramp } },
    flank: { height: HS, corner: HS, connect, long, cross: connect ? null : { mode: "deck" }, ramps: { cross: { ...NONE, ...sideRamp } }, bosses } };
  if (!flank) spec.flank = null;
  if (!deck) { spec.cross = null; spec.flank.cross = { mode: "own", ...at }; }
  const g = buildShellGeometry(s, RT, profile, null, W, null, 0, round ? morph : null, undefined, null, resolveWallRibs(s, spec, outline, 0));
  const ribs = g.surfaces.filter(f => f.wallRib && f.rib);
  return { g, side: ribs.filter(f => f.name.startsWith("flankCross") && f.name.endsWith("_R")), deck: ribs.filter(f => f.name.startsWith("wallRibT")), ribs,
    shell: surfaceTriangles(g.surfaces.filter(f => !f.wallRib)).filter(t => t.some(p => p[0] > 15 && p[2] < 150) && area2(t) > 1e-9) };
}

/** Abstand Punkt – Dreieck (nächster Punkt, Ericson). */
function distance(p, [a, b, c]) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap), to = (o, u, k) => Math.hypot(...sub(p, o.map((v, i) => v + k * u[i])));
  if (d1 <= 0 && d2 <= 0) return Math.hypot(...ap);
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return Math.hypot(...bp);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return to(a, ab, d1 / (d1 - d3));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return Math.hypot(...cp);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return to(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return to(b, sub(c, b), (d4 - d3) / (d4 - d3 + d5 - d6));
  const k = 1 / (va + vb + vc);
  return Math.hypot(...sub(p, a.map((v, i) => v + ab[i] * vb * k + ac[i] * vc * k)));
}
const points = (list, keep) => [...new Map(list.flatMap(f => f.triangles.flat()).filter(keep).map(p => [p.map(v => v.toFixed(4)).join(), p])).values()];
/** Größter Abstand der Rippe von der Schale je Klasse der Punkte. */
function heights(points, shell, classOf) {
  const out = new Map();
  for (const p of points) { const k = classOf(p), d = Math.min(...shell.map(t => distance(p, t))); out.set(k, Math.max(out.get(k) ?? 0, d)); }
  return [...out].sort((a, b) => a[0] - b[0]);
}
const upper = p => p[0] > 0 && p[1] >= 0;

// Winkel um den Mittelpunkt der Rundung an der Wellenfront Z (aus den Formeln: Wandpunkt, Eckradius; der Deckel ist im Eingang eben)
const wf = wavefrontAtAxis(s, Z), N = [Math.cos(wf.halfAngle), -Math.sin(wf.halfAngle)], rv = cornerRadius(wf.sWall, morph);
const wallP = [wf.radius * Math.sin(wf.halfAngle) + W * N[0], wf.zCenter + wf.radius * Math.cos(wf.halfAngle) + W * N[1]];
const polar = p => [(p[0] - wallP[0]) * N[0] + (p[2] - wallP[1]) * N[1] + rv, p[1] - (RT + W - rv)];
const angleOf = p => { const [d, u] = polar(p); return Math.atan2(u, d); }, radiusOf = p => Math.hypot(...polar(p));

describe("Querrippen an der gerundeten Außenkante", () => {
  for (const normal of [false, true]) {
    it(`Rampe aus, ${normal ? "gekippt" : "senkrecht"}: volle Höhe über der Fläche bis zum Ende, Deckel und Seite`, () => {
      const { side, deck, shell } = build({ normal });
      // Seite: jede Höhenlage der Außenkante HS (Klassen zu 4 mm; der äußerste Punkt je Klasse)
      for (const [k, d] of heights(points(side, upper), shell, p => Math.floor(p[1] / 4))) expect({ k, d }).toEqual({ k, d: expect.closeTo(HS, 0) });
      // Deckel: auf der Rundung (äußerste 25 mm der Rippe) überall HD
      const pts = points(deck, upper), xMax = Math.max(...pts.map(p => p[0]));
      const list = heights(pts.filter(p => p[0] > xMax - 25), shell, p => Math.floor(p[0] / 5));
      expect(list.length).toBeGreaterThan(3);
      for (const [k, d] of list) expect({ k, d }).toEqual({ k, d: expect.closeTo(HD, 0) });
    });
  }

  it("Enden getrennt: Deckelrippe über, Seitenrippe unter der Mitte der Rundung, Stirn in einer Ebene senkrecht zur Wand", () => {
    const { side, deck } = build();
    const deckLow = Math.min(...points(deck, p => p[0] > 0).map(p => p[1])), sideHigh = Math.max(...points(side, p => p[0] > 0).map(p => p[1]));
    expect(DECK_END).toBeGreaterThan(Math.PI / 4);
    expect(SIDE_END).toBeLessThan(Math.PI / 4);
    // Fuß der Deckelrippe (in der Wand) liegt höher als der Fuß der Seitenrippe an ihrem Ende; ihre Außenecke bleibt unter der Deckelrippe
    expect(deckLow).toBeGreaterThan(RT * 0.7);
    expect(sideHigh).toBeLessThan(deckLow + HD);
  });

  for (const shape of ["linear", "round", "ellipse"]) {
    it(`Rampe „${shape}“ folgt der Krümmung: Ende in der Fläche, davor steigend bis zur vollen Höhe`, () => {
      const L = shape === "round" ? HS : 20, { side, shell } = build({ sideRamp: { start: L, end: L, shape } });
      const pts = points(side, upper), list = heights(pts, shell, p => Math.floor(p[1] / 2)).map(([, d]) => d);
      expect(list[0]).toBeCloseTo(HS, 0);
      // zur Spitze hin nie höher als davor, nie über der Rippenhöhe
      for (let k = 1; k < list.length; k++) expect({ k, over: list[k] - list[k - 1] }).toEqual({ k, over: expect.toSatisfy(v => v < 0.35) });
      const end = pts.filter(p => angleOf(p) > SIDE_END - 1e-3), r = Math.max(...end.map(radiusOf));
      const tip = heights(end.filter(p => radiusOf(p) > r - 0.01), shell, () => 0)[0][1];   // Oberkante der Stirn
      expect(Math.max(...pts.map(angleOf))).toBeCloseTo(SIDE_END, 3);   // Stirn in der Strahlebene, senkrecht zur Wand
      expect(tip).toBeLessThan(0.3);   // läuft in der Fläche aus (quer zur Rippe ist sie dort um ≈ 0,2 mm geneigt)
    });
  }

  for (const normal of [false, true]) {
    it(`Rampe bündig, ${normal ? "gekippt" : "senkrecht"}: Deckelrippe mündet in die Ebene der Seitenwand, Seitenrippe in die des Deckels, keine steht darüber hinaus`, () => {
      // je Lauf nur eine der beiden bündig: sonst sind sie an derselben Stelle ein Körper
      const r = { start: 20, end: 20, shape: "ellipse", flush: true }, { deck, shell } = build({ normal, ramp: r, flank: false }), { side } = build({ normal, sideRamp: r, deck: false });
      const D = points(deck, upper), S = points(side, upper), d = p => polar(p)[0] - rv, u = p => p[1] - (RT + W);
      // Fußpunkte der Enden: auf der Seitenwand (φ = 0) bzw. auf dem Deckel (φ = 90°), dort nichts mehr über der Fläche
      expect(Math.min(...D.map(angleOf))).toBeCloseTo(0, 1);
      expect(Math.max(...S.map(angleOf))).toBeCloseTo(Math.PI / 2, 1);
      expect(Math.max(...D.map(d))).toBeLessThan(0.35);
      expect(Math.max(...S.map(u))).toBeLessThan(0.35);
      const tip = (pts, keep) => Math.max(...pts.filter(keep).map(p => polar(p)).map(([x, y]) => Math.hypot(x, y) - rv));
      expect(tip(D, p => angleOf(p) < 0.02)).toBeLessThan(0.35);
      expect(tip(S, p => angleOf(p) > Math.PI / 2 - 0.02)).toBeLessThan(0.35);
      // über der Mitte der Rundung steht die Rippe noch deutlich über der Fläche (nicht am Ende auf der Rundung aufgehört)
      expect(heights(D.filter(p => Math.abs(angleOf(p) - 0.8) < 0.1), shell, () => 0)[0][1]).toBeGreaterThan(4);
      expect(heights(S.filter(p => Math.abs(angleOf(p) - 0.8) < 0.1), shell, () => 0)[0][1]).toBeGreaterThan(4);
    });
  }

  for (const normal of [false, true]) {
    it(`Deckel- und Seitenrippe bündig an derselben Stelle, ${normal ? "gekippt" : "senkrecht"}: ein durchgehender Körper ohne Absatz, keine Ecke steht heraus`, () => {
      const r = { start: 20, end: 20, shape: "linear", flush: true }, { ribs } = build({ normal, ramp: r, sideRamp: r });
      expect(ribs.length).toBe(1);
      expect(edgeCheck(ribs[0].triangles)).toMatchObject({ open: 0, flipped: 0 });
      // Seitenflächen der Rippe auf der Rundung und am Übergang zur Seite: überall fast quer zur Wellenfront – ein Absatz kippte sie dort
      const A = [-N[1], 0, N[0]], flanks = ribs[0].triangles.filter(t => t.every(upper) && t.every(p => angleOf(p) < 1.4) && area2(t) > 1e-4).map(([a, b, c]) => {
        const u = sub(b, a), v = sub(c, a), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        return { t: [a, b, c], q: Math.abs(dot(n, A)) / Math.hypot(...n) };
      }).filter(f => f.q > 0.7);
      expect(flanks.length).toBeGreaterThan(40);
      expect(Math.min(...flanks.map(f => f.q))).toBeGreaterThan(0.95);
      // Außenkante am Übergang vom geraden Seitenstück zur Rundung: Mitte quer zur Rippe (letzte Zeile davor, erste danach)
      const quer = p => (p[0] - wallP[0]) * A[0] + (p[2] - wallP[1]) * A[2], all = points(ribs, p => upper(p) && radiusOf(p) > rv && polar(p)[0] > rv + 3);
      const middle = list => { const q = list.map(quer); return (Math.min(...q) + Math.max(...q)) / 2; }, seam = RT + W - rv;
      const ends = all.filter(p => p[1] <= seam + 0.02), above = all.filter(p => p[1] > seam + 0.02 && angleOf(p) < 0.12), low = Math.max(...ends.map(p => p[1]));
      const jump = Math.abs(middle(above) - middle(ends.filter(p => p[1] > low - 0.02)));
      expect(jump).toBeLessThan(0.2);   // gemessen 0,06; Seitenstück gekippter Rippen in Richtung der Deckelrippe: 1,2
    });
  }

  it("Höhe der bündigen Außenkante: Ebene am Ende, volle Höhe vor der Rampe; ohne Schalter Ende wie bisher auf der Rundung", () => {
    const ramp = { length: 10, shape: "ellipse" };
    expect(flushHeight(0, { rv: 25, H: 15, ramp })).toBeCloseTo(0, 6);
    expect(flushHeight(Math.PI / 2, { rv: 25, H: 15, ramp })).toBeCloseTo(15, 6);
    for (let k = 1; k < 90; k++) { const a = k * Math.PI / 180; expect((25 + flushHeight(a, { rv: 25, H: 15, ramp })) * Math.cos(a)).toBeLessThan(25 + 1e-6); }
    const { side } = build({ sideRamp: { start: 20, end: 20, shape: "ellipse" } });
    expect(Math.max(...points(side, upper).map(angleOf))).toBeCloseTo(SIDE_END, 3);
  });

  it("bündige Rampe schräg zur Wand: Länge entlang der Rippe, Punkt und Höhe zueinander invers", () => {
    const rv = 16.7, a = 18.7, H = 15, ramp = { length: 20, shape: "linear" };
    for (const m of [1, a / rv]) for (let k = 1; k < 90; k++) {
      const th = k * Math.PI / 180, h = flushHeight(th, { rv, H, ramp, a, m }), w = (a + m * h) * Math.cos(th), u = (rv + h) * Math.sin(th);
      expect(u).toBeCloseTo(rv * Math.sqrt(1 - (w / a) ** 2) + H * (a - w) / ramp.length, 6);
      const q = flushPoint(w, u, { rv, a, m });
      expect(q.th).toBeCloseTo(th, 9); expect(q.h).toBeCloseTo(h, 9);
    }
  });

  it("Radius größer als die Rippenhöhe: die Rippe beginnt, wo der Bogen die Fläche erreicht – kein Rest mit Höhe null davor", () => {
    for (const flush of [false, true]) {
      const { deck, ribs: d } = build({ ramp: { start: 40, end: 40, shape: "round", flush }, flank: false }), { side, ribs: q } = build({ sideRamp: { start: 20, end: 20, shape: "round", flush }, deck: false }), ribs = [...d, ...q];
      const gapSide = 20 - Math.sqrt(2 * 20 * HS - HS * HS), gapDeck = 40 - Math.sqrt(2 * 40 * HD - HD * HD);
      expect(Math.max(...points(side, upper).map(angleOf))).toBeCloseTo(flush ? Math.asin(1 - gapSide / rv) : SIDE_END - gapSide / rv, 1);
      expect(Math.min(...points(deck, upper).map(angleOf))).toBeCloseTo(flush ? Math.acos(1 - gapDeck / rv) : DECK_END + gapDeck / rv, 1);
      for (const f of ribs) expect({ f: f.name, ...edgeCheck(f.triangles) }).toEqual({ f: f.name, open: 0, flipped: 0 });
    }
  });

  it("Körper geschlossen: Kehle und Kopf, gekippt, Rampen, Zylinder auf der Seite", () => {
    const long = { count: 1, start: { mode: "throat" }, end: { mode: "mouth" } }, bosses = { all: true, ids: [], boss: { d: 12, h: 15, bore: 4, depth: 10 } };
    const E = { cross: { root: 3, head: 1 }, flank: { root: 3, head: 1 } }, r = { start: 20, end: 20, shape: "ellipse" };
    for (const [name, o] of Object.entries({ kehle: { edges: E }, gekippt: { edges: E, normal: true, ramp: r, sideRamp: r }, zylinder: { long, bosses }, durch: { long, bosses, sideRamp: { ...r, through: true } } })) {
      const { ribs, g } = build(o);
      for (const f of ribs) expect({ name, f: f.name, ...edgeCheck(f.triangles), innen: signedVolume(f.triangles) > 0 }).toEqual({ name, f: f.name, open: 0, flipped: 0, innen: true });
      expect(g.wallRibs.volume).toBeGreaterThan(0);
    }
  });

  it("„Verbinden“ an: ein Ring, keine freien Enden; scharfe Kante: Enden wie bisher an der Außenkontur", () => {
    expect(build({ connect: true }).side).toHaveLength(0);
    const { deck } = build({ round: false }), x = Math.max(...points(deck, () => true).map(p => p[0]));
    const { deck: rounded } = build(), low = f => Math.min(...points(f, () => true).map(p => p[1]));
    expect(low(rounded)).toBeLessThan(low(deck));   // auf der Rundung läuft sie hinunter
    expect(x).toBeGreaterThan(40);
  });
});
