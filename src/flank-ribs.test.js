// Seitliche Wandrippen (flank-ribs.js): Lage auf der Kontur, geschlossene Körper, Wandlage, verbundene Querrippen
import { describe, it, expect } from "vitest";
import { solveHorn, makeProfile, throatMorph, mouthRounding, wavefrontAtAxis } from "./horn-math.js";
import { buildShellGeometry, triangulate, shellPlanOutline } from "./horn-mesh.js";
import { resolveWallRibs } from "./wall-ribs.js";
import { crossAxes, crowdedOverlap, pieceOverlap } from "./flank-ribs.js";
import { edgeCheck } from "./test-helpers.js";
import { heightIndex, heightsAt, arcPosition, pathNormals } from "./plate-body.js";

const RT = 25.4, W = 10, H = 200;
const s = solveHorn(500, 60, RT, 182, 90);
const profile = makeProfile(s, RT, H, "exponential", 0.5);
const outline = shellPlanOutline(s, RT, W, 0);
const HS = 12, T = 4, RIB_H = 15;

const SPEC = { side: "both", thickness: T, height: RIB_H, cap: null, long: null, cross: null, nodes: [] };
const FLANK_LONG = { count: 1, start: { mode: "throat" }, end: { mode: "mouth" } };
const resolve = (patch, flank) => resolveWallRibs(s, { ...SPEC, ...patch, flank: { height: HS, corner: 0, connect: false, long: null, cross: null, ...flank } }, outline, 0);
const build = (r, edgeR = 0) => buildShellGeometry(s, RT, profile, null, W, null, edgeR, null, undefined, null, r);
const flankSurfaces = g => g.surfaces.filter(f => f.flank);

/** Abstand eines Punkts (Draufsicht) zur Außenkontur, mit Vorzeichen: positiv außerhalb. */
function outside([x, , z]) {
  const p = [Math.abs(x), z], normals = pathNormals(outline);
  let best = Infinity, sign = 1;
  for (let k = 0; k + 1 < outline.length; k++) {
    const a = outline[k], b = outline[k + 1], dx = b[0] - a[0], dz = b[1] - a[1];
    const u = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    const q = [a[0] + u * dx, a[1] + u * dz], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < best) { best = d; sign = Math.sign((p[0] - q[0]) * normals[k][0] + (p[1] - q[1]) * normals[k][1]) || 1; }
  }
  return sign * best;
}

describe("seitliche Wandrippen", () => {
  it("Normale der Kontur zeigt nach außen: dort ist keine Schale, innen schon", () => {
    const g = build(null), probe = heightIndex(g.surfaces.filter(f => !f.rib && !f.body).flatMap(f => triangulate(f)));
    const n = pathNormals(outline), k = Math.floor(outline.length / 2), [x, z] = outline[k];
    expect(probe(x + 2 * n[k][0], z + 2 * n[k][1])).toBeNull();
    expect(probe(x - 2 * n[k][0], z - 2 * n[k][1])).not.toBeNull();
  });

  it("Längsrippe auf Achshöhe: je Seite ein geschlossener Körper vom Throat zum Mund, steht um die Höhe von der Wand ab, auch zwischen den Ecken", () => {
    const r = resolve({}, { long: FLANK_LONG });
    expect(r.flank.long.fractions).toEqual([0]);
    const g = build(r), ribs = flankSurfaces(g);
    expect(ribs.length).toBeGreaterThanOrEqual(2);
    for (const f of ribs) expect({ name: f.name, ...edgeCheck(f.triangles) }).toEqual({ name: f.name, open: 0, flipped: 0 });
    const pts = ribs.flatMap(f => f.triangles.flat());
    expect(Math.max(...pts.map(p => Math.abs(p[1])))).toBeCloseTo(T / 2, 1);              // hochkant: Dicke in der Höhe
    expect(Math.max(...pts.map(outside))).toBeGreaterThan(HS - 0.5);
    expect(Math.max(...pts.map(outside))).toBeLessThan(HS + 0.5);
    expect(Math.min(...pts.map(outside))).toBeLessThan(-0.5);                               // in die Wand eingebettet
    // auch zwischen den Ecken: Kantenmitten und Schwerpunkte der Dreiecke liegen an der Wand (keine Sehne durch die Luft)
    const inner = ribs.flatMap(f => f.triangles.flatMap(([p, q, r]) => [[p, q], [q, r], [r, p]].map(([u, v]) => u.map((x, i) => (x + v[i]) / 2))
      .concat([p.map((x, i) => (x + q[i] + r[i]) / 3)])));
    expect(Math.max(...inner.map(outside))).toBeLessThan(HS + 0.5);
    expect(Math.min(...inner.map(outside))).toBeGreaterThan(-W);
    const zs = pts.map(p => p[2]);
    expect(Math.min(...zs)).toBeLessThan(5);
    expect(Math.max(...zs)).toBeGreaterThan(outline.at(-1)[1] - 5);
    expect(ribs.some(f => f.triangles.flat().some(p => p[0] < 0)) && ribs.some(f => f.triangles.flat().some(p => p[0] > 0))).toBe(true);
    expect(g.wallRibs.volume).toBeGreaterThan(0);
  }, 120000);

  it("Längsrippe „bis Mund“ endet genau am Mund (in der Stirnebene der Seitenwand), nicht eine Stützstelle davor", () => {
    const total = Math.hypot(0, 0) + outline.reduce((a, p, k) => k ? a + Math.hypot(p[0] - outline[k - 1][0], p[1] - outline[k - 1][1]) : 0, 0);
    for (const edgeR of [0, W]) {
      const g = build(resolve({}, { long: FLANK_LONG }), edgeR);
      const pts = flankSurfaces(g).filter(f => f.name.endsWith("R")).flatMap(f => f.triangles.flat());
      expect(Math.max(...pts.map(p => arcPosition(outline, [p[0], p[2]])))).toBeCloseTo(total, 1);
    }
  }, 120000);

  // Mundecken: hinter der Rundung liegt die Abfrage vor dem Mundbogen; die Rippen endeten bis 2027-01-02 deshalb Millimeter vor dem Mund
  it.each([[30, 1], [60, 1], [60, 3]])("Längsrippen enden mit Mundecken R %i genau am Mund (%i je Seite), die Rampe läuft auf der Wand aus", (R, count) => {
    const morph = mouthRounding(s, profile, null, R), total = arcPosition(outline, outline.at(-1));
    const ribs = ramps => flankSurfaces(buildShellGeometry(s, RT, profile, null, W, null, 0, morph, undefined, null, resolve({}, { long: { ...FLANK_LONG, count }, ...ramps })));
    for (const ramps of [{}, { ramps: { long: { end: 20 } } }]) {
      const list = ribs(ramps);
      expect(list.length).toBe(2 * count);
      for (const f of list) {
        expect({ name: f.name, ...edgeCheck(f.triangles) }).toEqual({ name: f.name, open: 0, flipped: 0 });
        const pts = f.triangles.flat().map(p => ({ s: arcPosition(outline, [Math.abs(p[0]), p[2]]), d: outside(p) }));
        expect(Math.max(...pts.map(p => p.s))).toBeCloseTo(total, 1);
        // Stirn am Mund: volle Höhe, mit Rampe keine
        if (count === 1) expect(Math.max(...pts.filter(p => p.s > total - 0.05).map(p => p.d))).toBeCloseTo(ramps.ramps ? 0 : HS, 1);
      }
    }
  }, 120000);

  // Entscheidung 2026-12-27: wie die Deckelrippen; eine Stirn quer zur schrägen Wand stand außen mehrere Millimeter vor dem Throat
  it.each([["stumpf", {}, HS], ["stumpf mit Kehle und Kopfradius", { edges: { head: 1, root: 2 } }, HS], ["Rampe Ellipse 20", { ramps: { long: { start: 20, shape: "ellipse" } } }, null],
    ["Rampe Bogen 8", { ramps: { long: { start: 8, shape: "round" } } }, null], ["Rampe gerade 3, ganz vor der Ebene", { ramps: { long: { start: 3 } } }, HS], ["Rampe gerade 30, nichts davor", { ramps: { long: { start: 30 } } }, 0]])(
    "Längsrippe endet am Throat in der Ebene z = 0: %s", (_, more, reach) => {
      const ribs = flankSurfaces(build(resolve({}, { long: FLANK_LONG, ...more })));
      expect(ribs.length).toBe(2);
      for (const f of ribs) {
        expect({ name: f.name, ...edgeCheck(f.triangles) }).toEqual({ name: f.name, open: 0, flipped: 0 });
        const pts = f.triangles.flat();
        expect(Math.min(...pts.map(p => p[2]))).toBeGreaterThan(-1e-3);
        expect(Math.max(...pts.map(outside))).toBeLessThan(HS + 0.5);
        // Stirn in der Ebene: so weit steht sie dort von der Wand ab
        const front = pts.filter(p => Math.abs(p[2]) < 1e-3).map(outside);
        if (reach !== null) expect(Math.max(0, ...front)).toBeCloseTo(reach, 1);
        else { expect(Math.max(...front)).toBeGreaterThan(1); expect(Math.max(...front)).toBeLessThan(HS); }
      }
    }, 120000);

  it("Volumen der Längsrippe: Dicke × Fläche in der Draufsicht außerhalb der Wand, ab der Throat-Ebene", () => {
    const n = pathNormals(outline), M = 60;
    let area = 0;
    for (let i = 0; i < M; i++) {
      const d = HS * (i + 0.5) / M, line = outline.map((p, k) => [p[0] + d * n[k][0], p[1] + d * n[k][1]]);
      for (let k = 0; k + 1 < line.length; k++) {
        const [p, q] = [line[k], line[k + 1]], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        area += HS / M * l * (p[1] >= 0 ? 1 : q[1] <= 0 ? 0 : q[1] / (q[1] - p[1]));
      }
    }
    const w = build(resolve({}, { long: FLANK_LONG })).wallRibs;
    // die Stirn quer zur Wand gab je Seite rund 100 mm³ mehr
    expect(Math.abs(w.volume - 2 * T * area)).toBeLessThan(40);
  }, 120000);

  it("zwei Längsrippen laufen mit dem Deckel auseinander (fester Anteil der Wandhöhe)", () => {
    const g = build(resolve({}, { long: { ...FLANK_LONG, count: 2 } }));
    const upper = flankSurfaces(g).flatMap(f => f.triangles.flat()).filter(p => p[1] > 0);
    const near = z => upper.filter(p => Math.abs(p[2] - z) < 5).map(p => p[1]);
    expect(Math.max(...near(outline.at(-1)[1] - 10))).toBeGreaterThan(Math.max(...near(20)) + 10);
  }, 120000);

  it("Querrippen an eigenen Stellen: geschlossen, über die Wandhöhe bis knapp unter die Deckelkante", () => {
    const r = resolve({}, { cross: { mode: "own", count: 2, from: 150, to: 300 } });
    expect(r.flank.cross).toHaveLength(2);
    const g = build(r), ribs = flankSurfaces(g);
    expect(ribs).toHaveLength(4);
    for (const f of ribs) expect({ name: f.name, ...edgeCheck(f.triangles) }).toEqual({ name: f.name, open: 0, flipped: 0 });
    const probe = heightIndex(g.surfaces.filter(f => !f.rib && !f.body).flatMap(f => triangulate(f)));
    for (const f of ribs) {
      const pts = f.triangles.flat(), top = Math.max(...pts.map(p => p[1])), bottom = Math.min(...pts.map(p => p[1]));
      // Deckel über der Innenwand an der Station der Rippe
      const st = r.flank.cross.find(c => f.name.includes(`flankCross${c.id}_`)).s;
      const cum = [0];
      for (let k = 1; k < outline.length; k++) cum.push(cum[k - 1] + Math.hypot(outline[k][0] - outline[k - 1][0], outline[k][1] - outline[k - 1][1]));
      const k = Math.max(0, cum.findIndex(v => v >= st) - 1), u = (st - cum[k]) / (cum[k + 1] - cum[k]);
      const P = [0, 1].map(i => outline[k][i] + (outline[k + 1][i] - outline[k][i]) * u), n = pathNormals(outline)[k];
      const deck = probe(P[0] - W * n[0], P[1] - W * n[1]).top;
      expect(top).toBeGreaterThan(deck - 2);
      expect(top).toBeLessThan(deck);
      expect(bottom).toBeCloseTo(-top, 3);
    }
  }, 120000);

  it("eigenständige Querrippe: am Ende folgt die Außenkante der Kantenrundung, um Hs versetzt, und läuft bündig auf Deckelhöhe aus", () => {
    const r = resolve({}, { corner: HS, cross: { mode: "own", count: 1, from: 250, to: 250 } });
    const g = build(r, W), rib = flankSurfaces(g).find(f => f.name.endsWith("R"));
    expect(edgeCheck(rib.triangles)).toEqual({ open: 0, flipped: 0 });
    const pts = rib.triangles.flat();
    // Deckel über der Innenwand an der Station der Rippe
    const st = r.flank.cross[0].s, cum = [0];
    for (let k = 1; k < outline.length; k++) cum.push(cum[k - 1] + Math.hypot(outline[k][0] - outline[k - 1][0], outline[k][1] - outline[k - 1][1]));
    const k = Math.max(0, cum.findIndex(v => v >= st) - 1), u = (st - cum[k]) / (cum[k + 1] - cum[k]);
    const P = [0, 1].map(i => outline[k][i] + (outline[k + 1][i] - outline[k][i]) * u), n = pathNormals(outline)[k];
    const probe = heightIndex(g.surfaces.filter(f => !f.rib && !f.body).flatMap(f => triangulate(f)));
    const Y = probe(P[0] - W * n[0], P[1] - W * n[1]).top;
    const Ro = W + HS, cy = Y - Ro;   // Kantenradius W (= Wandstärke) + Eckradius HS
    const expected = y => y <= cy ? HS : HS - Ro + Math.sqrt(Math.max(0, Ro * Ro - (y - cy) ** 2));
    // höchster Abstand von der Kontur je Höhenband gegen den Bogen (Kontur bei h = 0)
    for (let y = 0; y < Y - 2; y += 2) {
      const band = pts.filter(p => p[1] >= y && p[1] < y + 2);
      if (!band.length) continue;
      // im Band liegt der Bogen zwischen seinen Werten an Unter- und Oberkante (steil zum Ende hin), ± 0,5 mm
      const most = Math.max(...band.map(outside));
      expect({ y, ok: most > expected(y + 2) - 0.5 && most < expected(y) + 0.5 }).toEqual({ y, ok: true });
    }
    // läuft bis knapp unter die Deckelkante (der Deckel steigt quer zur Rippe: die tiefere Seite begrenzt)
    expect(Math.max(...pts.map(p => p[1]))).toBeGreaterThan(Y - 1.5);
  }, 120000);

  it("„wie Deckel“ legt die seitlichen Querrippen an die Stellen der Deckel-Querrippen", () => {
    const cross = { count: 3, from: 120, to: 320, span: "wall" };
    const r = resolve({ cross }, { cross: { mode: "deck" } });
    const stations = crossAxes(cross, s).map(z => z);
    expect(r.flank.cross.map(c => c.id)).toEqual(["Q1", "Q2", "Q3"]);
    expect(r.flank.cross).toHaveLength(stations.length);
  });

  it("verbinden: Ring um das Horn – je Seite ein geschlossener Körper, der über die Kante die Seite hinunter bis zur Achshöhe läuft", () => {
    const cross = { count: 1, from: 250, to: 250, span: "wall" };
    const r0 = resolve({ cross }, { connect: true, corner: 0 });
    expect(r0.flank.cross).toHaveLength(1);
    expect(r0.flank.cross[0].connect).toEqual({ top: true, bottom: true });
    // die Deckelrippen enden an der Wand angebunden: keine Rampe dort
    expect(r0.ribs.filter(x => x.kind === "cross").every(x => !x.free[0] && !x.free[1])).toBe(true);
    const ringOf = g => g.surfaces.filter(f => f.wallRib && !f.flank);
    const g0 = build(r0), ring = ringOf(g0);
    expect(flankSurfaces(g0)).toHaveLength(0);   // keine eigene Seitenrippe an dieser Stelle
    expect(ring).toHaveLength(2);                // oben und unten
    for (const f of ring) expect({ name: f.name, ...edgeCheck(f.triangles) }).toEqual({ name: f.name, open: 0, flipped: 0 });
    const top = ring.find(f => f.triangles.flat().some(p => p[1] > 50)).triangles.flat();
    const ringTop = Math.max(...top.map(p => p[1]));
    expect(Math.max(...top.map(outside))).toBeCloseTo(HS, 0);                         // um die Seitenhöhe über die Wand (Ecken ± t/2)
    expect(Math.min(...top.filter(p => outside(p) > 1).map(p => p[1]))).toBeLessThan(0);   // bis unter die Achshöhe (Überlapp)
    // scharfe Kante, Eckradius 0: die Ecke ist eckig – oben Deckel + H, außen Wand + Hs
    expect(top.some(p => p[1] > ringTop - 0.1 && outside(p) > HS - 0.1)).toBe(true);
    // gerundete Ecke: weniger Werkstoff, Körper weiter geschlossen
    const g1 = build(resolve({ cross }, { connect: true, corner: HS }));
    for (const f of ringOf(g1)) expect(edgeCheck(f.triangles)).toEqual({ open: 0, flipped: 0 });
    expect(g1.wallRibs.volume).toBeLessThan(g0.wallRibs.volume);
    // nur oben: ein Körper, er reicht an der Seite bis knapp an die Bodenkante
    const rt = resolve({ cross, side: "top" }, { connect: true });
    expect(rt.flank.cross[0].connect).toEqual({ top: true, bottom: false });
    const gt = build(rt), only = ringOf(gt);
    expect(only).toHaveLength(1);
    expect(edgeCheck(only[0].triangles)).toEqual({ open: 0, flipped: 0 });
    expect(Math.min(...only[0].triangles.flat().map(p => p[1]))).toBeLessThan(-50);
  }, 120000);

  // Seitenrippe und Ring sollen an derselben Stelle stehen: ab der Innenwand läuft die Querrippe gerade auf der Wandnormalen. Auf dem Bogen der
  // Wellenfront lag ihr Ende hier bis 5 mm (Wand 26) neben der Normalen. Referenz: Wandpunkt und Winkel der Wellenfront, ohne ribCurve
  it.each([10, 26])("verbinden: Querrippe trifft die Außenkante auf der Wandnormalen (Wand %i)", wall => {
    const out = shellPlanOutline(s, RT, wall, 0);
    for (const z of [40, 60, 90, 250]) {
      const spec = { ...SPEC, cross: { count: 1, from: z, to: z, span: "wall" }, flank: { height: HS, corner: 0, connect: true, long: null, cross: null } };
      const r = resolveWallRibs(s, spec, out, 0), [rib] = r.ribs, w = wavefrontAtAxis(s, z), sn = Math.sin(w.halfAngle), cs = Math.cos(w.halfAngle);
      const q = rib.path.at(-1), d = [q[0] - w.radius * sn, q[1] - w.zCenter - w.radius * cs], along = d[0] * cs - d[1] * sn, across = d[0] * sn + d[1] * cs;
      expect(r.ribs).toHaveLength(1);
      expect(Math.abs(across)).toBeLessThan(1e-9);
      expect(Math.abs(along - wall)).toBeLessThan(0.05);   // Streckenzug der Außenkontur
      const p = rib.path.at(-2), l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      expect(Math.abs((q[0] - p[0]) / l * sn + (q[1] - p[1]) / l * cs)).toBeLessThan(1e-9);
      expect(rib.path[0][0]).toBeCloseTo(-q[0], 9);
    }
  });
  // ohne „Verbinden“ bleibt der Weg auf dem Bogen
  it("nicht verbunden: Querrippe bis zum Ende auf der Wellenfront", () => {
    const [rib] = resolve({ cross: { count: 1, from: 60, to: 60, span: "wall" } }).ribs, w = wavefrontAtAxis(s, 60);
    for (const p of rib.path.slice(1, -1)) expect(Math.hypot(p[0], p[1] - w.zCenter)).toBeCloseTo(w.radius, 9);
  });

  // Unabhängige Referenz: senkrechte Strahlen durch den fertigen Ringkörper – über dem Deckel seine Oberkante − Schale, neben der Wand die
  // ganze Säule. Die Summe zählte den ersten Abschnitt neben der Wand nur halb (−0,6 %, 2026-12-22)
  it("verbinden: das Volumen des Rings stimmt mit dem ausgemessenen Körper überein (nur oben)", () => {
    const g = build(resolve({ cross: { count: 1, from: 250, to: 250, span: "wall" }, side: "top" }, { connect: true }));
    const tris = g.surfaces.filter(f => f.wallRib).flatMap(f => triangulate(f)), pts = tris.flat();
    const rib = heightIndex(tris), shell = heightIndex(g.surfaces.filter(f => !f.rib && !f.body).flatMap(f => triangulate(f)));
    const range = k => pts.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity]), [x0, x1] = range(0), [z0, z1] = range(2);
    const D = 0.25;
    let V = 0;
    for (let x = x0 + D / 2; x < x1; x += D) for (let z = z0 + D / 2; z < z1; z += D) {
      const r = rib(x, z);
      if (r) V += Math.max(0, r.top - (shell(x, z)?.top ?? r.bottom)) * D * D;
    }
    expect(Math.abs(g.wallRibs.volume / V - 1)).toBeLessThan(0.002);
  }, 120000);

  // Referenz ohne die Messung selbst: an der geraden Wand ist das gemeinsame Stück ein Quader t × t × Höhe (je Kreuzung rechts und links)
  it("Kreuzungen ohne Zylinder zählen einfach: Längs- und Querrippe zusammen = einzeln − t² · Höhe je Kreuzung", () => {
    const long = { ...FLANK_LONG, count: 2 }, cross = { mode: "own", count: 2, from: 200, to: 280 }, vol = f => build(resolve({}, f)).wallRibs.volume;
    const lost = vol({ long }) + vol({ cross }) - vol({ long, cross });
    expect(lost / (2 * 4 * T * T * HS)).toBeCloseTo(1, 2);
    // Querrippe mit gerader Rampe über die halbe Wandhöhe: an der Kreuzung niedriger, das gemeinsame Stück auch
    const ramps = { cross: { start: 60, end: 60 } }, less = vol({ long, ramps }) + vol({ cross, ramps }) - vol({ long, cross, ramps });
    expect(less).toBeLessThan(0.95 * lost);
    expect(less).toBeGreaterThan(0.2 * lost);
  }, 120000);

  it("Ring × Seitenlängsrippe ohne Zylinder: auch hier zählt das gemeinsame Stück einfach", () => {
    const deck = { cross: { count: 1, from: 250, to: 250, span: "wall" } }, long = { ...FLANK_LONG, count: 1 };
    const vol = (d, f) => build(resolve(d, { corner: HS, ...f })).wallRibs.volume;
    const lost = vol(deck, { connect: true }) + vol({}, { long }) - vol(deck, { connect: true, long });
    expect(lost / (2 * T * T * HS)).toBeCloseTo(1, 2);
  }, 120000);

  it("Verbinden, gekippte Rippen, senkrechte Zylinder auf dem Deckel: jede Querrippe steht auf beiden Seitenwänden", () => {
    const two = { count: 2, from: 200, to: 300, span: "wall" }, long = { count: 3, start: { mode: "throat" }, end: { mode: "mouth" }, split: null };
    const r = resolve({ cross: two, long, normal: true, crossBosses: { all: true, ids: [], boss: { d: 12, h: 15, bore: 5.6, depth: 8 } } }, { connect: true, corner: HS });
    // die Enden an den Zylindern sind verschoben (fitEnds), die äußeren Stücke reichen trotzdem bis zur Seite
    const rims = [];   // Enden der Querrippen an der Außenkontur, je Seite
    for (const id of new Set(r.ribs.filter(b => b.corner).map(b => b.id))) {
      const parts = r.ribs.filter(b => b.id === id), ends = parts.map(b => b.whole.ends);
      rims.push({ id, p: parts[0].path[0] }, { id, p: parts.at(-1).path.at(-1) });
      expect(ends.map(e => e[0])).toEqual(ends.map((_, i) => i === 0));
      expect(ends.map(e => e[1])).toEqual(ends.map((_, i) => i === ends.length - 1));
    }
    // Dreiecke, die in halber Höhe der Seite (h = 20) neben einer Querrippe liegen, auf jeder Seite
    const tris = build(r).surfaces.filter(f => f.wallRib && !/boss/i.test(f.name)).flatMap(f => f.triangles);
    expect(rims).toHaveLength(4);
    for (const { id, p: [x, z] } of rims) for (const h of [-20, 20]) {
      const near = tris.filter(t => Math.min(...t.map(p => p[1])) <= h && Math.max(...t.map(p => p[1])) >= h && t.every(p => Math.hypot(p[0] - x, p[2] - z) < 20));
      expect(near.length, `${id} bei x ${x.toFixed(0)}, h ${h}`).toBeGreaterThan(3);
    }
  }, 120000);

  it("Ring × Seitenlängsrippe: Zylinder an der Kreuzung, der Ring ist dort ausgespart (Bohrung frei), Stücke darunter eigene Körper", () => {
    const cross = { count: 1, from: 250, to: 250, span: "wall" };
    const bosses = { all: true, ids: [], boss: { d: 14, h: 15, bore: 5.6, depth: 8 } };
    const r = resolve({ cross }, { connect: true, corner: HS, long: { ...FLANK_LONG, count: 2 }, bosses });
    expect(r.flank.bosses.map(b => b.id)).toEqual(["SL1Q1", "SL2Q1"]);
    const g = build(r, W), ribs = g.surfaces.filter(f => f.wallRib && !f.body);
    for (const f of ribs) expect({ name: f.name, ...edgeCheck(f.triangles) }).toEqual({ name: f.name, open: 0, flipped: 0 });
    expect(g.wallRibs.bosses).toBe(4);                         // zwei Kreuzungen, beide Seiten
    const ring = ribs.filter(f => !f.flank);
    expect(ring.length).toBe(6);                               // oben und unten je ein Körper am Deckel + je Seitenwand das Stück unter dem Zylinder
    // kein Punkt des Rings jenseits der Wand im Zylinder um die Bohrung (|h − yc| < Bohrungsradius)
    // Achshöhen der Zylinder: Mitte zwischen höchstem und tiefstem Punkt je Zylinderkörper
    const cyl = new Map();
    for (const f of g.surfaces.filter(x => x.body && x.flank)) cyl.set(f.body, [...(cyl.get(f.body) ?? []), ...(f.triangles ?? triangulate(f)).flat().map(p => p[1])]);
    const yc = [...cyl.values()].map(ys => (Math.max(...ys) + Math.min(...ys)) / 2);
    expect(yc.length).toBe(4);
    for (const f of ring) for (const p of f.triangles.flat()) {
      if (outside(p) < 0.5) continue;
      for (const c of yc) expect(Math.abs(p[1] - c)).toBeGreaterThan(2.8 - 1e-6);
    }
    // weniger Werkstoff als ohne Aussparung (Zylinder ausgenommen: dieselben)
    const g0 = build(resolve({ cross }, { connect: true, corner: HS, long: { ...FLANK_LONG, count: 2 } }), W);
    expect(g.wallRibs.volume).toBeGreaterThan(g0.wallRibs.volume);   // Zylinder kommen dazu
  }, 120000);

  it("Ring am runden Throat (große Kantenrundung): die Ecke beginnt über der Aussparung, die Bohrung bleibt frei", () => {
    // Übergang rund → eckig: die Kantenrundung ist am Throat so groß, dass die Ecke des Rings knapp über der Achshöhe beginnt –
    // die Aussparung des Seitenstücks reichte nicht in sie hinein, sie stand in der Bohrung (vorher |y| = 1,92 < 2)
    const E = { head: 2.5, root: 2.5 }, boss = { d: 10, h: 8, bore: 4, depth: 8 };
    const r = resolveWallRibs(s, { ...SPEC, thickness: 5, height: 10, normal: true, edges: { long: E, cross: E, flank: E }, cross: { count: 1, from: 28, to: 28, span: "wall" },
      flank: { height: 5, corner: 5, connect: true, long: FLANK_LONG, cross: null, bosses: { all: true, ids: [], boss } } }, outline, 0);
    const g = buildShellGeometry(s, RT, profile, null, W, null, 10, throatMorph(s, RT, 300), undefined, null, r);
    expect(g.wallRibs.bosses).toBe(2);
    // Deckelstück mit seinen Ecken als ein Band, oben und unten (die Seitenstücke unter der Aussparung sind eigene Körper)
    const corners = g.surfaces.filter(f => f.wallRib && !f.flank && !f.body && !/s\d+$/.test(f.name));
    expect(corners.length).toBe(2);
    const ys = corners.flatMap(f => triangulate(f).flat().map(p => Math.abs(p[1])));
    expect(Math.min(...ys)).toBeGreaterThan(boss.bore / 2);
    expect(Math.min(...ys)).toBeLessThan(3);   // die Ecke reicht hier bis an die Aussparung (sonst prüfte der Test nichts)
    for (const f of g.surfaces.filter(x => x.wallRib && !x.body)) expect({ name: f.name, ...edgeCheck(triangulate(f)) }).toEqual({ name: f.name, open: 0, flipped: 0 });
  }, 120000);

  it("gerundete Längskanten und Seitenlängsrippe: Ring geschlossen, Volumen plausibel", () => {
    const r = resolve({ cross: { count: 1, from: 250, to: 250, span: "wall" } }, { long: FLANK_LONG, connect: true, corner: 4 });
    const g = build(r, W);
    for (const f of g.surfaces.filter(x => x.wallRib)) expect({ name: f.name, ...edgeCheck(f.triangles) }).toEqual({ name: f.name, open: 0, flipped: 0 });
    expect(g.wallRibs.volume).toBeGreaterThan(0);
    expect(g.wallRibs.overlap).toBeGreaterThan(0);
  }, 120000);

  it("Ecke: die Außenkontur folgt der Kantenrundung, um die Seitenhöhe versetzt und um H − Hs verschoben (ein Bogen, ein Körper)", () => {
    const cross = { count: 1, from: 250, to: 250, span: "wall" };
    const r = resolve({ cross }, { connect: true, corner: HS });
    const g = build(r, W), tris = g.surfaces.filter(f => f.wallRib).flatMap(f => f.triangles);
    const path = r.ribs.find(x => x.kind === "cross").path, end = path.at(-1), prev = path.at(-8);
    const d = [end[0] - prev[0], end[1] - prev[1]], l = Math.hypot(...d);
    const top = k => heightsAt(tris, end[0] + d[0] / l * k, end[1] + d[1] / l * k)?.top;
    const Ytop = top(-30), Ro = W + HS;   // Bogenmittelpunkt Ro unter der Oberkante, Ro − Hs = Kantenrundung innerhalb der Wand
    for (let k = -12; k <= HS - 1; k += 0.5) {
      const u = Math.max(0, Ro - HS + k);
      expect({ k, top: top(k) }).toEqual({ k, top: expect.closeTo(Ytop - Ro + Math.sqrt(Ro * Ro - u * u), 0) });   // ± 0,5 mm (Rundung gemessen)
    }
  }, 120000);

  it("Rampenform an den Seitenrippen: Ellipse und Radius geschlossen, Ellipse mit mehr Werkstoff als gerade, beide Seiten eigene Werte", () => {
    const vol = (shape, kind = "long") => {
      const ramps = { [kind]: { start: 30, end: 30, shape } };
      const r = resolve({}, kind === "long" ? { long: FLANK_LONG, ramps } : { cross: { mode: "own", count: 1, from: 250, to: 250 }, ramps });
      const g = build(r);
      for (const f of flankSurfaces(g)) expect({ name: f.name, ...edgeCheck(f.triangles) }).toEqual({ name: f.name, open: 0, flipped: 0 });
      return g.wallRibs.volume;
    };
    expect(vol("ellipse")).toBeGreaterThan(vol("linear") + 100);
    vol("round");
    expect(vol("ellipse", "cross")).toBeGreaterThan(vol("linear", "cross"));
    // Projektwert landet in der Vorgabe
    expect(resolve({}, { long: FLANK_LONG, ramps: { long: { start: 5, shape: "ellipse" } } }).flank.ramps.long.shape).toBe("ellipse");
    expect(resolve({}, { long: FLANK_LONG, ramps: { long: { start: 5, shape: "quatsch" } } }).flank.ramps.long.shape).toBe("linear");
  }, 120000);

  it("Lage auf der Kontur: Stationen wachsen mit der Achsenstelle, Ende am Mund = Ende der Kontur", () => {
    const r = resolve({}, { long: { count: 1, start: { mode: "z", value: 100 }, end: { mode: "mouth" } }, cross: { mode: "own", count: 3, from: 100, to: 300 } });
    expect(r.flank.long.to).toBeCloseTo(arcPosition(outline, outline.at(-1)), 6);
    expect(r.flank.long.from).toBeGreaterThan(20);
    const st = r.flank.cross.map(c => c.s);
    expect(st[1]).toBeGreaterThan(st[0]);
    expect(st[2]).toBeGreaterThan(st[1]);
  });
});

describe("Zylinder dichter als ihr Durchmesser: Überlapp", () => {
  const cyl = (yc, o) => ({ yc, R: 10, r: 0, W: 0, mean: 0, rim: [0, 0], top: 15, bore: 15, rc: 5, end: 200, ...o });
  const lens = s => 200 * Math.acos(s / 20) - s / 2 * Math.sqrt(400 - s * s);
  it("ebene Wand: Linse mal Höhe, auch enger als ein Radius; getrennt 0", () => {
    for (const s of [7, 11, 16]) expect(crowdedOverlap(cyl(0), cyl(s)) / (lens(s) * 15)).toBeCloseTo(1, 2);
    expect(crowdedOverlap(cyl(0), cyl(20))).toBe(0);
  });
  it("Bohrung geht durch den Nachbarn: dort bleibt nur ihr Grund", () => {
    // gezählt (7 + 15), wirklich 7: doppelt 15 wie ohne Bohrung
    expect(crowdedOverlap(cyl(0, { r: 2.8, bore: 7 }), cyl(11)) / (lens(11) * 15)).toBeCloseTo(1, 2);
    // höherer Nachbar: doppelt nur die gemeinsame Höhe, über der Bohrung die ganze des Nachbarn
    expect(crowdedOverlap(cyl(0, { r: 2.8, bore: 7 }), cyl(11, { top: 18 }))).toBeGreaterThan(crowdedOverlap(cyl(0), cyl(11, { top: 18 })));
  });
  it("Rippenstück: fehlend, frei, zwischen getrennten und in dichten Zylindern", () => {
    expect(pieceOverlap(cyl(0), cyl(11), 1, 4, 10)).toBe(-400);        // zu kurz, nicht gebaut
    expect(pieceOverlap(null, cyl(0), 30, 4, 10)).toBe(0);
    expect(pieceOverlap(cyl(0), cyl(40), 30, 4, 10)).toBe(0);
    expect(pieceOverlap(cyl(0), cyl(15), 5, 4, 10)).toBeCloseTo(200 - 400, 6);   // ganz in beiden: das Stück zählt einmal zu viel, die Enden waren abgezogen
  });
});
