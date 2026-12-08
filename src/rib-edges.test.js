// Verrundete Kanten der Wandrippen: Kehle an der Wurzel, Rundung am Kopf (plate-body.js: profileBody; wall-ribs.js,
// flank-ribs.js). Körper geschlossen, Querschnitt wie eingestellt, STEP-Flächen dicht, Volumen stimmig.
import { describe, it, expect } from "vitest";
import { solveHorn, makeProfile, throatMorph } from "./horn-math.js";
import { buildShellGeometry, triangulate, shellPlanOutline, flangeLayout } from "./horn-mesh.js";
import { resolveWallRibs } from "./wall-ribs.js";
import { computeVolumes } from "./volume.js";
import { edgeCheck } from "./test-helpers.js";
import { heightIndex, heightsAt, gridArea, ROOT_DIP } from "./plate-body.js";
import { buildBrep } from "./export/step.js";

const RT = 25.4, W = 10, H = 200, T = 4, RIB_H = 15;
const s = solveHorn(500, 60, RT, 182, 90);
const profile = makeProfile(s, RT, H, "exponential", 0.5);
const outline = shellPlanOutline(s, RT, W, 0);
const SPEC = { side: "both", thickness: T, height: RIB_H, cap: null, long: null, cross: null, nodes: [] };
const LONG = { count: 3, start: { mode: "throat" }, end: { mode: "mouth" }, split: null };
const EDGES = { long: { head: 1, root: 3 }, cross: { head: 2, root: 2 }, flank: { head: 1.5, root: 2.5 } };
const build = (spec, edgeR = 0) => buildShellGeometry(s, RT, profile, null, W, null, edgeR, null, undefined, null, resolveWallRibs(s, { ...SPEC, ...spec }, outline, 0));
const ribsOf = g => g.surfaces.filter(f => f.wallRib);
const closed = surfaces => { for (const f of surfaces) expect({ name: f.name, ...edgeCheck(triangulate(f)) }).toEqual({ name: f.name, open: 0, flipped: 0 }); };
// Werkstoff der Deckelrippen über dem Deckel als Netzintegral über senkrechte Strahlen: Oberkante der Rippen − Deckel
const integral = g => {
  const tris = ribsOf(g).flatMap(f => triangulate(f)), rib = heightIndex(tris), deck = heightIndex(g.surfaces.filter(f => !f.rib && !f.body).flatMap(f => triangulate(f)));
  const pts = tris.flat(), C = 0.2;
  const x0 = Math.min(...pts.map(p => p[0])), x1 = Math.max(...pts.map(p => p[0])), z0 = Math.min(...pts.map(p => p[2])), z1 = Math.max(...pts.map(p => p[2]));
  let v = 0;
  for (let x = x0 + C / 2; x < x1; x += C) for (let z = z0 + C / 2; z < z1; z += C) {
    const r = rib(x, z), d = deck(x, z);
    if (r && d) v += Math.max(0, r.top - d.top) * C * C;
  }
  return v;
};
const stepOk = f => {
  const brep = buildBrep(f.ruled.map((r, k) => r.grid
    ? { name: `r${k}`, grid: r.grid, direction: gridArea(r.grid).map(v => v * r.sign) }
    : { name: `r${k}`, triangles: r.triangles, corners: r.corners }));
  return { name: f.name, problems: brep.problems, euler: brep.vertices.length - brep.edges.length + brep.faces.length };
};

describe("verrundete Kanten: Deckel und Boden", () => {
  it("alle Rippen geschlossen – mit Teilung, Querrippen, Abzweigen, Zylindern und Rampen, oben und unten", () => {
    const g = build({
      long: { ...LONG, split: { z: 180, into: 2, length: 50 } }, cross: { count: 2, from: 220, to: 340, span: "wall" }, edges: EDGES,
      ramps: { long: { start: 30, end: 20, shape: "ellipse" }, cross: { start: 15, end: 15 } },
      nodes: [{ rib: "L2", s: 260, spokes: [{ angle: 60, length: 50 }], mirror: true, boss: { d: 12, h: 15, bore: 5.6, depth: 8 } }],
    });
    expect(ribsOf(g).length).toBeGreaterThan(20);
    closed(ribsOf(g));
    expect(g.wallRibs.overlap).toBeGreaterThan(0);
  }, 120000);

  it("Querschnitt: Kehle am Fuß auf der Wand, tangential an die Flanke; Kopf gerundet; Mitte volle Höhe", () => {
    const g = build({ side: "top", long: { ...LONG, count: 1 }, edges: { long: { head: 1.5, root: 3 } } });
    const ribs = ribsOf(g), tris = ribs.flatMap(f => f.triangles);
    const deck = heightIndex(g.surfaces.filter(f => !f.rib && !f.body).flatMap(f => triangulate(f)));
    // Mittelrippe: im geraden Bereich entlang der Achse (x = 0), quer ist +x
    // Höhen gegen die Mitte der Rippe bzw. die Wand daneben; die Kanten sind auf 0,2 mm ausgedünnt (die Wand ist entlang z
    // gekrümmt), daher ± 0,25 mm gegen die Wand
    const z = 300, top = heightsAt(tris, 0, z).top, near = (a, b) => expect(Math.abs(a - b)).toBeLessThan(0.25);
    near(top - deck(0, z).top, RIB_H);
    // Kopf: an der Flankenkante 1,5 mm tiefer (Viertelkreis), 0,5 mm innen auf dem Bogen
    expect(heightsAt(tris, T / 2 - 1e-3, z).top - top).toBeCloseTo(-1.5, 1);
    expect(heightsAt(tris, T / 2 - 0.5, z).top - top).toBeCloseTo(-1.5 + Math.sqrt(1.5 ** 2 - 1), 1);
    // Kehle: an der Flanke 3 mm hoch, mitten im Bogen (Viertelkreis), am Fuß auf der Wand (ROOT_DIP darunter)
    const fillet = o => heightsAt(tris, o, z).top - deck(o, z).top;
    near(fillet(T / 2 + 0.01), 3 - ROOT_DIP);
    near(fillet(T / 2 + 1), 3 - Math.sqrt(9 - 4) - ROOT_DIP);
    expect(fillet(T / 2 + 3 - 0.01)).toBeLessThan(0.3);
    expect(heightsAt(tris, T / 2 + 3.2, z)?.top ?? -Infinity).toBeLessThan(deck(T / 2 + 3.2, z).top);
    // symmetrisch
    expect(fillet(-(T / 2 + 1))).toBeCloseTo(fillet(T / 2 + 1), 2);
  }, 120000);

  it("STEP: jede verrundete Rippe ein dichter Körper (Bögen als Gitter), auch gespiegelt am Boden und mit Rampen", () => {
    const g = build({ long: { ...LONG, count: 1 }, cross: { count: 1, from: 260, to: 260, span: "wall" }, edges: EDGES, ramps: { long: { start: 30, end: 20 }, cross: { start: 10, end: 10 } } });
    for (const f of ribsOf(g)) expect(stepOk(f)).toEqual({ name: f.name, problems: [], euler: 2 });
  }, 120000);

  it("Volumen: Kehle legt Werkstoff zu, Kopfrundung nimmt weg; Schale wächst um das gemeldete Rippenvolumen", () => {
    const vol = edges => build({ side: "top", long: LONG, edges }).wallRibs.volume;
    const gRoot = build({ side: "top", long: LONG, edges: { long: { head: 0, root: 4 } } });
    const plain = vol(undefined), head = vol({ long: { head: 2, root: 0 } }), root = gRoot.wallRibs.volume;
    expect(head).toBeLessThan(plain);
    expect(root).toBeGreaterThan(plain);
    // Kopf vollrund: je Meter (4 − π)·r² weniger, Kehle r = 4: je Seite (1 − π/4)·r² mehr (± Raster und Vieleck)
    const r = resolveWallRibs(s, { ...SPEC, side: "top", long: LONG }, outline, 0), length = Object.values(r.hosts).reduce((a, h) => a + h.length, 0);
    expect((plain - head) / (length * (4 - Math.PI) / 2 * 4)).toBeCloseTo(1, 1);
    // Kehle: über der Wand liegt nur, was über ROOT_DIP hinausragt (Fuß unter der Wand): Fläche unter dem Viertelkreis, numerisch.
    // Quer zu den äußeren (schrägen) Rippen steigt der Deckel: bergauf bringt die Kehle mehr, als sie bergab verliert
    let above = 0;
    for (let u = 0.0005; u < 4; u += 0.001) above += Math.max(0, 4 - Math.sqrt(16 - (4 - u) ** 2) - ROOT_DIP) * 0.001;
    expect((root - plain) / (length * 2 * above)).toBeGreaterThan(0.97);
    expect((root - plain) / (length * 2 * above)).toBeLessThan(1.15);
    // gemeldet wie im Netz (das Raster misst die Fläche je Zelle)
    expect(root / integral(gRoot)).toBeCloseTo(1, 2);
    const spec = { ...SPEC, long: LONG, edges: EDGES };
    const base = { s, rt: RT, hMouth: H, curve: "exponential", hypexT: 0.5, fillet: null, wall: W };
    const a = computeVolumes(base), b = computeVolumes({ ...base, wallRibs: resolveWallRibs(s, spec, outline, 0) });
    expect((b.shell - a.shell) / b.wallRibs.volume).toBeCloseTo(1, 2);
  }, 120000);

  it("Kehle läuft voll in den Zylinder: direkt vor dem Mantel dieselbe Kehle wie weit davor", () => {
    const BOSS = { d: 14, h: 15, bore: 5.6, depth: 8 };
    const g = build({ side: "top", long: { ...LONG, count: 1 }, edges: { long: { head: 0, root: 4 } }, nodes: [{ rib: "L1", s: 250, spokes: [], mirror: false, boss: BOSS }] });
    const r = resolveWallRibs(s, { ...SPEC, side: "top", long: { ...LONG, count: 1 }, nodes: [{ rib: "L1", s: 250, spokes: [], mirror: false, boss: BOSS }] }, outline, 0);
    const [cx, cz] = r.bosses[0].center;
    const tris = ribsOf(g).filter(f => !f.body).flatMap(f => f.triangles);
    const deck = heightIndex(g.surfaces.filter(f => !f.rib && !f.body).flatMap(f => triangulate(f)));
    // seitlich neben der Rippe (im Bereich der Kehle), 1 mm neben der Flanke: direkt vor dem Mantel wie weit davor (früher
    // flach ausgeblendet: dort nichts über der Wand)
    const above = (dx, dz) => { const p = [cx + dx, cz + dz]; return heightsAt(tris, ...p).top - deck(...p).top; };
    expect(Math.abs(above(T / 2 + 1, -BOSS.d / 2 - 0.2) - above(T / 2 + 1, -BOSS.d / 2 - 20))).toBeLessThan(0.1);
    // weit davor: volle Kehle
    expect(Math.abs(above(T / 2 + 0.01, -BOSS.d / 2 - 20) - (4 - ROOT_DIP))).toBeLessThan(0.25);
    closed(ribsOf(g));
  }, 120000);

  it("ohne Radien wie bisher: dieselben Körper", () => {
    const a = build({ long: LONG }), b = build({ long: LONG, edges: { long: { head: 0, root: 0 } } });
    expect(ribsOf(b).map(f => f.triangles)).toEqual(ribsOf(a).map(f => f.triangles));
  }, 120000);
});

describe("verrundete Kanten: Seitenwände und Ring", () => {
  const flank = patch => ({ height: 12, corner: 0, connect: false, long: null, cross: null, ...patch });
  it("seitliche Längs- und Querrippen mit Zylindern geschlossen, STEP dicht, mehr Werkstoff mit Kehle", () => {
    const spec = edges => ({
      cross: null, edges, flank: flank({
        long: { count: 2, start: { mode: "throat" }, end: { mode: "mouth" } }, cross: { mode: "own", count: 2, from: 200, to: 320 },
        bosses: { all: true, ids: [], boss: { d: 12, h: 15, bore: 5.6, depth: 8 } }, ramps: { long: { start: 20, end: 20 }, cross: { start: 10, end: 10 } },
      }),
    });
    const g = build(spec(EDGES), 10), sides = g.surfaces.filter(f => f.flank && f.rib);
    expect(sides.length).toBeGreaterThan(4);
    closed(sides);
    for (const f of sides) expect(stepOk(f)).toEqual({ name: f.name, problems: [], euler: 2 });
    expect(g.wallRibs.volume).toBeGreaterThan(build(spec({ flank: { head: 1.5, root: 0 } }), 10).wallRibs.volume);
  }, 120000);

  it("Ring über die Kante: Deckelstück, Eck- und Seitenstücke stoßen an, alle geschlossen", () => {
    const spec = { cross: { count: 2, from: 220, to: 320, span: "wall" }, edges: EDGES, flank: flank({ connect: true, corner: 6 }) };
    const g = build(spec, 10), ribs = ribsOf(g).filter(f => !f.flank);
    const plain = ribsOf(build({ ...spec, edges: undefined }, 10)).filter(f => !f.flank);
    expect(ribs.length).toBe(plain.length * 5);   // je Ring: Seite und Ecke, Deckel, Ecke und Seite
    closed(ribs);
    for (const f of ribs) expect(stepOk(f)).toEqual({ name: f.name, problems: [], euler: 2 });
  }, 120000);

  it("Ring über die Kante, im Grundriss gebogen: Eck- und Seitenstück folgen dem Bogen, Querschnitte an den Stößen deckungsgleich", () => {
    // nahe am Throat ist der Ring stark gebogen – gerade weitergeführt stand die Ecke um den Stich des Bogens neben dem Deckelstück
    const spec = { cross: { count: 1, from: 120, to: 120, span: "wall" }, edges: EDGES, flank: flank({ connect: true, corner: 6 }) };
    const ribs = ribsOf(build(spec, 10)).filter(f => /^wallRibT/.test(f.name));
    const key = p => p.map(v => Math.round(v * 1e5)).join(",");
    const shared = (a, b) => { const set = new Set(triangulate(a).flat().map(key)); return new Set(triangulate(b).flat().map(key).filter(k => set.has(k))).size; };
    const deck = ribs.find(f => /_\d+$/.test(f.name));
    for (const j of [0, 1]) {
      const corner = ribs.find(f => f.name.endsWith(`x${j}e`)), side = ribs.find(f => f.name.endsWith(`x${j}s0`));
      expect(shared(deck, corner)).toBeGreaterThan(10);
      expect(shared(corner, side)).toBeGreaterThan(10);
    }
    closed(ribs);
  }, 120000);

  it("Ring über die Kante: Seitenstück mit Kehle zur Seitenwand und gerundeten Außenkanten, Eckstück mit Kehle um die Kantenrundung", () => {
    const spec = { cross: { count: 1, from: 260, to: 260, span: "wall" }, edges: { cross: { head: 1.5, root: 3 } }, flank: flank({ connect: true, corner: 6 }) };
    const g = build(spec, 10), ribs = ribsOf(g);
    const lower = ribs.find(f => /^wallRibT.*x0s0$/.test(f.name)), corner = ribs.find(f => /^wallRibT.*x0e$/.test(f.name));
    // waagerechter Schnitt durch das Seitenstück: Breite quer zur Hauptrichtung (nach außen) je Abstand entlang
    const slice = (f, y) => {
      const segs = triangulate(f).flatMap(tri => {
        const c = [];
        for (let i = 0; i < 3; i++) {
          const a = tri[i], b = tri[(i + 1) % 3];
          if ((a[1] - y) * (b[1] - y) < 0) { const u = (y - a[1]) / (b[1] - a[1]); c.push([a[0] + u * (b[0] - a[0]), a[2] + u * (b[2] - a[2])]); }
        }
        return c.length === 2 ? [c] : [];
      });
      const pts = segs.flat(), m = [0, 1].map(i => pts.reduce((v, p) => v + p[i], 0) / pts.length);
      let xx = 0, zz = 0, xz = 0;
      for (const [x, z] of pts) { xx += (x - m[0]) ** 2; zz += (z - m[1]) ** 2; xz += (x - m[0]) * (z - m[1]); }
      const ang = 0.5 * Math.atan2(2 * xz, xx - zz), D = [Math.cos(ang), Math.sin(ang)];
      const loc = ([x, z]) => [-(x - m[0]) * D[1] + (z - m[1]) * D[0], (x - m[0]) * D[0] + (z - m[1]) * D[1]];
      const lsegs = segs.map(([p, q]) => [loc(p), loc(q)]), ds = lsegs.flat().map(p => p[1]);
      const width = d => {
        let lo = Infinity, hi = -Infinity;
        for (const [p, q] of lsegs) if ((p[1] - d) * (q[1] - d) <= 0 && p[1] !== q[1]) { const a = p[0] + (d - p[1]) / (q[1] - p[1]) * (q[0] - p[0]); lo = Math.min(lo, a); hi = Math.max(hi, a); }
        return hi - lo;
      };
      return { width, min: Math.min(...ds), max: Math.max(...ds) };
    };
    const sl = slice(lower, 30), widths = [];
    for (let d = sl.min + 0.01; d < sl.max; d += 0.05) widths.push(sl.width(d));
    // an einem Ende (an der Wand) die Kehle: bis zu T + 2·3 breit; am anderen (außen) der Kopf: schmaler als T; dazwischen T
    // (bis auf die Drehung des Querschnitts, wo das Stück dem Bogen des Rings folgt)
    expect(Math.max(...widths)).toBeGreaterThan(T + 2 * 3 - 0.1);
    expect(Math.min(...widths)).toBeLessThan(T - 1);
    expect(widths.filter(w => Math.abs(w - T) < 0.01).length).toBeGreaterThan(widths.length / 2);
    // Ecke: waagerechter Schnitt mitten durch die Kantenrundung – Kehle (breiter als T) und Kopf (schmaler als T)
    const ys = triangulate(corner).flat().map(p => p[1]), sc = slice(corner, Math.min(...ys) + 0.3 * (Math.max(...ys) - Math.min(...ys))), wc = [];
    for (let d = sc.min + 0.01; d < sc.max; d += 0.05) wc.push(sc.width(d));
    expect(Math.max(...wc)).toBeGreaterThan(T + 2 * 3 * 0.8);
    expect(Math.min(...wc)).toBeLessThan(T - 1);
  }, 120000);

  it("Volumen: verrundeter Ring meldet den Werkstoff über der Schale wie ohne Kanten, Querrippen am steigenden Deckel stimmig", () => {
    // Querrippen: quer zur Rippe steigt der Deckel bis 25° – gemeldet wie im Netz
    const cross = { count: 1, from: 260, to: 260, span: "wall" };
    for (const edges of [undefined, { cross: { head: 0, root: 4 } }, { cross: { head: 2, root: 3 } }]) {
      const g = build({ side: "top", cross, edges });
      expect(g.wallRibs.volume / integral(g)).toBeCloseTo(1, 2);
    }
    // Ring: verrundet ändern Kehle und Kopf den Werkstoff nur wenig (Kopf nimmt, Kehle bringt), kein Doppelzählen über der Wand
    const ring = edges => build({ cross, edges, flank: flank({ connect: true, corner: 6 }) }, 10).wallRibs.volume;
    const plain = ring(undefined), head = ring({ cross: { head: 2, root: 0 } }), root = ring({ cross: { head: 0, root: 2 } });
    expect(head).toBeLessThan(plain);
    expect(root).toBeGreaterThan(plain);
    expect(root - plain).toBeLessThan(0.1 * plain);
  }, 120000);
});

describe("verrundete Kanten: am Throat-Flansch", () => {
  it("schräg aus dem Flansch laufende Rippen am runden Throat: Kehle endet außen unter der Schale, kein Keil vor dem Flansch", () => {
    // die äußeren Rippen laufen schräg nach außen: hinter der Flanschfläche liegt ihr äußerer Kehlenfuß noch im Flansch
    const TH = 10, morph = throatMorph(s, RT, 300);
    const layout = flangeLayout(s, RT, profile, null, W, { diameter: null, fallback: 182, thickness: TH, holes: { count: 4, circle: 101.6, diameter: 6.6, angle: 0 }, ribs: null }, 0, morph);
    const spec = { ...SPEC, side: "top", long: LONG, edges: { long: { head: 1, root: 5 } } };
    const g = buildShellGeometry(s, RT, profile, null, W, layout, 0, morph, undefined, null, resolveWallRibs(s, spec, shellPlanOutline(s, RT, W, TH), TH));
    const rib = heightIndex(ribsOf(g).flatMap(f => triangulate(f)));
    const deck = heightIndex(g.surfaces.filter(f => !f.rib && !f.body && !/^flange/.test(f.name)).flatMap(f => triangulate(f)));
    // quer abtasten: wo eine Rippe beginnt oder endet (ihr Fuß), liegt sie unter der Schale (ROOT_DIP), nicht darüber – auch
    // knapp vor dem Flansch (dort stand zuvor die Stirnfläche mit der Kehle heraus, 0,5 mm über der Schale)
    let edges = 0;
    for (const z of [TH + 0.3, TH + 1, TH + 3]) {
      let prev = null;
      for (let x = -60; x <= 60; x += 0.02) {
        const r = rib(x, z), d = deck(x, z), on = !!(r && d);
        if (on !== (prev !== null) && d) {
          const at = on ? [x, r] : prev;
          expect(at[1].top - deck(at[0], z).top, `z ${z}, x ${at[0].toFixed(2)}`).toBeLessThan(0);
          edges++;
        }
        prev = on ? [x, r] : null;
      }
    }
    expect(edges).toBeGreaterThanOrEqual(3 * 2);   // je Höhe mindestens die beiden äußeren Füße (dazwischen gehen die Kehlen ineinander über)
  }, 120000);
});

describe("senkrecht zur Wand (Deckel und Boden)", () => {
  // Schnitt eines Körpers mit der Ebene x = X: Punkte [y, z]
  const sliceX = (f, X) => {
    const pts = [];
    for (const t of triangulate(f)) for (let i = 0; i < 3; i++) {
      const a = t[i], b = t[(i + 1) % 3];
      if ((a[0] - X) * (b[0] - X) < 0) { const u = (X - a[0]) / (b[0] - a[0]); pts.push([a[1] + u * (b[1] - a[1]), a[2] + u * (b[2] - a[2])]); }
    }
    return pts;
  };
  const cross = { count: 1, from: 380, to: 380, span: "wall" };
  const flank = patch => ({ height: 12, corner: 0, connect: false, long: null, cross: null, ...patch });

  it("aus: Körper bitgleich wie bisher", () => {
    const spec = { long: LONG, cross, edges: EDGES };
    expect(ribsOf(build({ ...spec, normal: false })).map(f => f.triangles)).toEqual(ribsOf(build(spec)).map(f => f.triangles));
  }, 120000);

  it("Querrippe am steigenden Deckel steht auf der Wandnormalen: Flanken quer zur Normalen genau t auseinander, Höhe entlang der Normalen", () => {
    for (const side of ["top", "bottom"]) {
      const g = build({ side, cross, normal: true });
      const rib = ribsOf(g).find(f => /^wallRib[TB]0_/.test(f.name)), sg = side === "top" ? 1 : -1;
      const deck = heightIndex(g.surfaces.filter(f => !f.rib && !f.body).flatMap(f => triangulate(f)));
      const surf = z => sg > 0 ? deck(0, z).top : -deck(0, z).bottom;
      const pts = sliceX(rib, 0).map(([y, z]) => [sg * y, z]);
      // Fußpunkt: Mitte der Unterkante (die beiden untersten Ecken entlang der Normalen), Normale aus der Neigung dort –
      // zweimal, beginnend mit dem Mittel aller Punkte
      let zc = pts.reduce((s, p) => s + p[1], 0) / pts.length, N, Q, along, acr, slope;
      for (let it = 0; it < 3; it++) {
        slope = (surf(zc + 1) - surf(zc - 1)) / 2;
        N = [1 / Math.hypot(1, slope), -slope / Math.hypot(1, slope)]; Q = [-N[1], N[0]];   // (y, z): Normale, quer
        const y0 = surf(zc), z0 = zc;
        along = p => (p[0] - y0) * N[0] + (p[1] - z0) * N[1]; acr = p => (p[0] - y0) * Q[0] + (p[1] - z0) * Q[1];
        const low = [...pts].sort((a, b) => along(a) - along(b)).slice(0, 2);
        zc = (low[0][1] + low[1][1]) / 2;
      }
      expect(Math.abs(slope)).toBeGreaterThan(0.3);   // der Deckel steigt hier deutlich (sonst prüfte der Test nichts)
      // Quer zur Normalen reicht der Querschnitt über die Dicke (senkrecht im Raum: t/cos β + Höhe·sin β ≈ 14 mm); ± 0,2 mm:
      // die Neigung ist aus dem facettierten Netz gemessen (Rippe und Test an etwas anderen Stellen, ≈ 0,5°)
      const w = pts.map(acr);
      expect(Math.abs(Math.max(...w) - Math.min(...w) - T)).toBeLessThan(0.2);
      expect(Math.max(...pts.map(along))).toBeCloseTo(RIB_H, 0);
    }
  }, 120000);

  it.each([false, true])("Kehle läuft voll bis in den Zylinder (senkrecht zur Wand: %s): kurz vor dem Mantel volle Breite", normal => {
    // vorher wurde sie zum Mantel hin flach ausgeblendet und hörte vor ihm sichtbar auf
    const E = { head: 1, root: 3 }, boss = { d: 12, h: 15, bore: 5.6, depth: 8 };
    const spec = { side: "top", long: { ...LONG, count: 1 }, cross: { count: 1, from: 300, to: 300, span: "wall" }, edges: { long: E, cross: E }, normal, crossBosses: { all: true, ids: [], boss } };
    const g = build(spec), [b] = resolveWallRibs(s, { ...SPEC, ...spec }, outline, 0).bosses;
    const deck = heightIndex(g.surfaces.filter(f => !f.rib && !f.body).flatMap(f => triangulate(f)));
    const rib = ribsOf(g).flatMap(f => triangulate(f));
    // Achse: Mitte der Deckfläche (senkrecht zur Wand gekippte Rippen: zur Kreuzung der Mittelfasern versetzt)
    const top = [...new Map(triangulate(g.surfaces.find(f => f.name === "bossT0.deckel")).flat().map(p => [p.map(v => v.toFixed(6)).join(), p])).values()];
    const zc = top.reduce((sum, p) => sum + p[2], 0) / top.length;
    expect(Math.abs(zc - b.center[1])).toBeLessThan(normal ? 10 : 1e-6);
    // Längsrippe auf der Achse (x = 0): Schnitt z = konst. 0,3 mm vor dem Mantel, Breite 0,3 mm über der Fläche
    for (const z of [zc - b.d / 2 - 0.3, zc + b.d / 2 + 0.3]) {
      const h = deck(0, z).top + 0.3, xs = [];
      for (const tri of rib) {
        const cut = [];
        for (let i = 0; i < 3; i++) { const a = tri[i], c = tri[(i + 1) % 3]; if ((a[2] - z) * (c[2] - z) < 0) { const u = (z - a[2]) / (c[2] - a[2]); cut.push([a[0] + u * (c[0] - a[0]), a[1] + u * (c[1] - a[1])]); } }
        if (cut.length === 2 && Math.abs(cut[0][0]) < 10 && (cut[0][1] - h) * (cut[1][1] - h) < 0) { const u = (h - cut[0][1]) / (cut[1][1] - cut[0][1]); xs.push(cut[0][0] + u * (cut[1][0] - cut[0][0])); }
      }
      // Kreisbogen r = 3 mit Fuß 0,15 mm unter der Fläche: in 0,45 mm über dem Fuß ≈ 1,4 mm neben der Flanke
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(T + 2 * 1.2);
    }
    closed(ribsOf(g));
  }, 120000);

  it("Zylinder an Kreuzungen senkrecht, Achse durch die Kreuzung der Mittelfasern auf halber Rippenhöhe; Bohrung frei", () => {
    const boss = { d: 12, h: 20, bore: 5.6, depth: 14 };
    const spec = { side: "top", long: LONG, cross, normal: true, crossBosses: { all: true, ids: [], boss } };
    const g = build(spec), resolved = resolveWallRibs(s, { ...SPEC, ...spec }, outline, 0);
    const deck = heightIndex(g.surfaces.filter(f => !f.rib && !f.body).flatMap(f => triangulate(f)));
    const ribs = ribsOf(g).filter(f => /^wallRibT/.test(f.name)).flatMap(f => triangulate(f).flat());
    expect(resolved.bosses.length).toBe(3);
    let shifted = 0;
    resolved.bosses.forEach((b, bi) => {
      // Deckfläche des Zylinders (Ring zwischen Mantel und Bohrung, waagerecht): ihr Mittel ist die Achse
      const top = triangulate(g.surfaces.find(f => f.name === `bossT${bi}.deckel`)).flat(), yTop = top[0][1];
      expect(Math.max(...top.map(p => Math.abs(p[1] - yTop)))).toBeLessThan(1e-9);
      const uniq = [...new Map(top.map(p => [p.map(v => v.toFixed(6)).join(), p])).values()];
      const c = [0, 2].map(i => uniq.reduce((sum, p) => sum + p[i], 0) / uniq.length);
      // erwartet: Fußpunkt + H/2 · Normale (aus dem Netz gemessen) in der Draufsicht
      const [x, z] = b.center, u = (dx, dz) => deck(x + dx, z + dz).top;
      const sx = (u(1, 0) - u(-1, 0)) / 2, sz = (u(0, 1) - u(0, -1)) / 2, l = Math.hypot(1, sx, sz);
      expect(Math.hypot(c[0] - (x - RIB_H / 2 * sx / l), c[1] - (z - RIB_H / 2 * sz / l))).toBeLessThan(0.15);
      shifted = Math.max(shifted, Math.hypot(c[0] - x, c[1] - z));
      // Bohrung frei: keine Ecke einer Rippe innerhalb der Bohrung oberhalb ihres Grunds
      const floor = yTop - boss.depth;
      for (const p of ribs) if (p[1] > floor + 0.01) expect(Math.hypot(p[0] - c[0], p[2] - c[1])).toBeGreaterThan(boss.bore / 2 - 1e-3);
    });
    expect(shifted).toBeGreaterThan(1);   // der Deckel steigt an den Kreuzungen (sonst prüfte der Test nichts)
    closed(ribsOf(g));
  }, 120000);

  it.each([[10, true, false], [0, true, false], [10, false, false], [10, true, true]])("Längs- und Querrippen, Ring über die Kante (Kantenradius %i, 0: scharfe Kante; Kehlen und Kopf: %s) und Zylinder (senkrecht zur Wand: %s): alle Körper geschlossen, STEP dicht, Stöße deckungsgleich", (edgeR, rounded, bossNormal) => {
    const spec = {
      // ohne Kehlen ebenfalls Eck- und Seitenstück (sonst ein Körper mit senkrechter Seite: die Rippe müsste sich davor aufrichten)
      long: LONG, cross: { count: 2, from: 300, to: 400, span: "wall" }, edges: rounded ? EDGES : undefined, normal: true, bossNormal, flank: flank({ connect: true, corner: 6 }),
      nodes: [{ rib: "L2", s: 330, spokes: [{ angle: 60, length: 40 }], mirror: true, boss: { d: 12, h: 15, bore: 5.6, depth: 8 } }],
    };
    const g = build(spec, edgeR), ribs = ribsOf(g).filter(f => !f.flank);
    closed(ribs);
    for (const f of ribs.filter(f => f.ruled)) expect(stepOk(f)).toEqual({ name: f.name, problems: [], euler: 2 });
    // Ring: das Deckelstück richtet sich zum Ende hin auf und übergibt Ecke und Seite seine Endzeile genau
    const key = p => p.map(v => Math.round(v * 1e5)).join(",");
    const shared = (a, b) => { const set = new Set(triangulate(a).flat().map(key)); return new Set(triangulate(b).flat().map(key).filter(k => set.has(k))).size; };
    const rings = ribs.filter(f => /^wallRibT\d+_\d+$/.test(f.name) && ribs.some(c => c.name === `${f.name}x0e`));
    expect(rings.length).toBe(2);
    // gemeinsame Punkte: der ganze Querschnitt (ohne Kehlen: vier Ecken und der Mittelpunkt des Fächers)
    for (const deck of rings) for (const j of [0, 1]) expect(shared(deck, ribs.find(f => f.name === `${deck.name}x${j}e`))).toBeGreaterThanOrEqual(rounded ? 11 : 5);
  }, 240000);
});
