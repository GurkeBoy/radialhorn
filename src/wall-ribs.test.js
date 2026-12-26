/**
 * Wandrippen (wall-ribs.js): Wege auf den Wellenfronten, Teilung, Querrippen, Abzweige an Knoten, Zylinder,
 * Beschneiden an der Grundfläche; Körper geschlossen, Überlapp und Volumen; Projektdatei, Geometrie-Kern, DXF, PDF.
 */
import { describe, it, expect } from "vitest";
import { solveHorn, makeProfile, wavefrontAtAxis } from "./horn-math.js";
import { buildShellGeometry, triangulate, shellPlanOutline } from "./horn-mesh.js";
import { resolveWallRibs, wallRibOutlines, deckFootprint, checkRibNodes, checkCrossingIds, NODE_DEFAULT, bossHeightFor } from "./wall-ribs.js";
import { computeVolumes } from "./volume.js";
import { createGeometryEngine } from "./geometry.js";
import { DESIGN_DEFAULTS, buildProject, parseProject } from "./project.js";
import { buildDXF } from "./export/dxf.js";
import { edgeCheck, bodiesOf } from "./test-helpers.js";
import { heightIndex, heightsAt, rampShape, cumulative } from "./plate-body.js";

const RT = 25.4, W = 10, H = 200;
const s = solveHorn(500, 60, RT, 182, 90);
const profile = makeProfile(s, RT, H, "exponential", 0.5);
const outline = shellPlanOutline(s, RT, W, 0);

const SPEC = { side: "both", thickness: 4, height: 15, cap: null, long: null, cross: null, nodes: [] };
const LONG = { count: 3, start: { mode: "throat" }, end: { mode: "mouth" }, split: null };
const resolve = patch => resolveWallRibs(s, { ...SPEC, ...patch }, outline, 0);

/** Kleinster Abstand eines Punkts zum Streckenzug. */
function distanceToPath(path, [x, z]) {
  let best = Infinity;
  for (let k = 0; k + 1 < path.length; k++) {
    const [ax, az] = path[k], [bx, bz] = path[k + 1], dx = bx - ax, dz = bz - az;
    const u = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + u * dx - x, az + u * dz - z));
  }
  return best;
}

/** Winkel eines Punkts um den Fokus (gerader Bereich: Wellenfronten sind Bögen um den Fokus). */
const phi = ([x, z]) => Math.atan2(x, z - s.zFocus);

describe("resolveWallRibs: Wege", () => {
  it("Längsrippen teilen die Wellenfronten wie die Lamellen: im geraden Bereich Strahlen vom Fokus unter f·α", () => {
    const r = resolve({ long: LONG });
    expect(Object.keys(r.hosts)).toEqual(["L1", "L2", "L3"]);
    expect(r.ribs).toHaveLength(3);
    [-0.5, 0, 0.5].forEach((f, i) => {
      // Wellenfronten mit Achsenstelle ab 150 mm liegen sicher im geraden Bereich (Abstand zum Fokus = Achsenstelle − zFocus)
      const straight = r.hosts[`L${i + 1}`].path.filter(p => Math.hypot(p[0], p[1] - s.zFocus) > 150 - s.zFocus);
      expect(straight.length).toBeGreaterThan(5);
      for (const p of straight) expect(phi(p)).toBeCloseTo(f * s.alpha2, 6);
    });
    // im Eingang geglättet: Krümmung ohne Sprünge (der Weg genau bei f·θ springt an den Abschnittswechseln der Wellenfronten),
    // Beginn am Throat auf der Wellenfront, Übergang in den Strahl mit Krümmung 0
    const path = r.hosts.L3.path;
    const maxJump = pts => {   // Sprünge der Krümmung [1/m] zwischen benachbarten Stützstellen
      const kappa = [];
      for (let k = 1; k + 1 < pts.length; k++) {
        const h0 = Math.atan2(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]), h1 = Math.atan2(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
        if (pts[k][1] > 2) kappa.push((h1 - h0) / (Math.hypot(pts[k + 1][0] - pts[k - 1][0], pts[k + 1][1] - pts[k - 1][1]) / 2) * 1000);
      }
      // zweite Differenz: bei stetiger Krümmung klein, an einem Sprung so groß wie der Sprung
      return Math.max(...kappa.slice(2).map((v, k) => Math.abs(v - 2 * kappa[k + 1] + kappa[k])));
    };
    // derselbe Weg genau bei f·θ (an denselben Achsenstellen) springt deutlich
    const exact = Array.from({ length: 70 }, (_, i) => { const w = wavefrontAtAxis(s, 10 + 4 * i); return [w.radius * Math.sin(0.5 * w.halfAngle), w.zCenter + w.radius * Math.cos(0.5 * w.halfAngle)]; });
    expect(maxJump(exact)).toBeGreaterThan(20);   // ≈ 55
    const w0 = wavefrontAtAxis(s, -Infinity), first = path.find(p => p[1] >= w0.zCenter + w0.radius * Math.cos(0.5 * w0.halfAngle) - 1e-9);
    // ab der Throat-Wellenfront (davor das gerade Stück bis in die Ebene z = 0, Knick dort ≈ 0,2°)
    expect(maxJump(path.slice(path.indexOf(first) + 1))).toBeLessThan(2);   // ≈ 1: nur die Steigung der Krümmung knickt am Ende der Glättung
    expect(Math.min(...path.slice(1, 30).map((p, k) => p[0] - path[k][0]))).toBeGreaterThan(0);   // ohne Gegenschwung: x wächst stetig
    expect(Math.abs(Math.hypot(first[0], first[1] - w0.zCenter) - w0.radius)).toBeLessThan(0.5);
    // am Throat bis in die Ebene z = 0, am Mund bis zur Außenkontur
    expect(Math.min(...r.ribs.map(x => x.path[0][1]))).toBeCloseTo(0, 6);
    // Throat und Mund sind keine Anschlüsse an andere Rippen: dort sind Rampen möglich
    expect(r.ribs.every(x => x.free.every(f => f))).toBe(true);
  });

  it("Teilung: aus jeder Rippe werden into Rippen; sie beginnen kurz vor der Teilungsstelle auf dem alten Weg und laufen auf ihren Strahl – ohne Wendepunkt, wenn das innerhalb des Übergangs geht", () => {
    const zs = s.zFocus - 20;   // hinter dem Fokus
    const r = resolve({ long: { ...LONG, count: 2, split: { z: zs, into: 3, length: 100 } } });
    expect(r.split).toMatchObject({ limited: false, blocked: false });
    expect(r.split.z).toBeCloseTo(zs, 9);
    expect(Object.keys(r.hosts)).toHaveLength(6);
    expect(r.ribs.filter(x => x.id.startsWith("T"))).toHaveLength(2);
    const children = r.ribs.filter(x => x.id.startsWith("L"));
    expect(children).toHaveLength(6);
    // Beginn 1 mm vor der Teilungsstelle auf dem Weg der alten Rippe, angebunden (keine Rampe)
    const trunks = r.ribs.filter(x => x.id.startsWith("T"));
    for (const [j, c] of children.entries()) {
      expect(distanceToPath(trunks[j < 3 ? 0 : 1].path, c.path[0])).toBeLessThan(0.01);
      expect(c.free[0]).toBe(false);
    }
    const fs = [-5, -3, -1, 1, 3, 5].map(k => k / 7);
    fs.forEach((f, j) => {
      const path = r.hosts[`L${j + 1}`].path.filter(p => p[1] >= zs);
      // ohne Wendepunkt: Richtung monoton; am Ende genau die des Strahls
      const heading = path.slice(1).map((p, k) => Math.atan2(p[0] - path[k][0], p[1] - path[k][1]));
      const sign = Math.sign(f * s.alpha2 - heading[0]);
      if (!r.split.inflections.includes(`L${j + 1}`)) for (let k = 1; k < heading.length; k++) expect((heading[k] - heading[k - 1]) * sign).toBeGreaterThan(-1e-6);
      expect(heading.at(-1)).toBeCloseTo(f * s.alpha2, 6);
      // hinter dem Bogen genau auf dem Strahl vom Fokus
      const tail = path.filter(p => Math.hypot(p[0], p[1] - s.zFocus) > 20 + r.splitLength);
      expect(tail.length).toBeGreaterThan(5);
      for (const p of tail) expect(phi(p)).toBeCloseTo(f * s.alpha2, 6);
    });
    // die beiden innersten zeigen an der Teilungsstelle fast in Strahlrichtung, liegen aber daneben: mit Wendepunkt, Bogen ≤ Übergang
    expect(r.split.inflections).toEqual(["L3", "L4"]);
    expect(r.splitLength).toBeLessThanOrEqual(100 + 1e-9);
    // Stämme vor ihren Ästen: so entstehen die Körper im STEP, und nur so vereint OpenCascade die am Stamm deckungsgleich
    // beginnenden Äste sicher (umgekehrt zerfiel die Vereinigung eines Nutzerentwurfs in 3 Körper)
    const longIds = r.ribs.filter(x => x.kind === "long").map(x => x.id);
    expect(longIds.findLastIndex(id => id.startsWith("T"))).toBeLessThan(longIds.findIndex(id => id.startsWith("L")));
  });

  it("Teilung höchstens am Fokus (davor nur mit Wendepunkt): begrenzt mit Hinweis; liegt der Fokus vor dem Beginn, keine Teilung", () => {
    const r = resolve({ long: { ...LONG, count: 2, split: { z: s.zFocus + 80, into: 2, length: 60 } } });
    expect(r.split).toMatchObject({ limited: true, blocked: false });
    expect(r.split.z).toBeCloseTo(s.zFocus, 9);
    expect(r.ribs.filter(x => x.id.startsWith("T"))).toHaveLength(2);
    const blocked = resolve({ long: { ...LONG, count: 2, start: { mode: "z", value: s.zFocus + 10 }, split: { z: s.zFocus + 80, into: 2, length: 60 } } });
    expect(blocked.split.blocked).toBe(true);
    expect(blocked.ribs.filter(x => x.id.startsWith("T"))).toHaveLength(0);
    expect(Object.keys(blocked.hosts)).toHaveLength(2);
  });

  it("Beginn und Ende nach z: freie Enden", () => {
    const r = resolve({ long: { ...LONG, start: { mode: "z", value: 100 }, end: { mode: "z", value: 300 } } });
    for (const x of r.ribs) {
      expect(x.free).toEqual([true, true]);
      expect(wavefrontAtAxis(s, 100).zAxis).toBeCloseTo(100, 6);
    }
    expect(r.ribs[1].path[0][1]).toBeCloseTo(100, 6);   // mittlere Rippe auf der Achse
    expect(r.ribs[1].path.at(-1)[1]).toBeCloseTo(300, 6);
  });

  it("Querrippen liegen auf Wellenfronten (Bögen um den Fokus) und reichen bis zur Außenkontur bzw. zwischen die äußeren Längsrippen", () => {
    const wall = resolve({ cross: { count: 2, from: 250, to: 350, span: "wall" } });
    expect(Object.keys(wall.hosts)).toEqual(["Q1", "Q2"]);
    const q1 = wall.hosts.Q1.path, R = Math.hypot(q1[1][0], q1[1][1] - s.zFocus);
    for (const p of q1.slice(1, -1)) expect(Math.hypot(p[0], p[1] - s.zFocus)).toBeCloseTo(R, 6);
    // Enden auf dem Rand der Grundfläche: weiter außen als die Innenwand
    expect(Math.abs(phi(q1[0]))).toBeGreaterThan(s.alpha2);
    const ribs = resolve({ long: LONG, cross: { count: 1, from: 300, to: 300, span: "ribs" } });
    expect(Math.abs(phi(ribs.hosts.Q1.path[0]))).toBeCloseTo(0.5 * s.alpha2, 6);
  });

  it("Querrippe am Mund rückt vor den Mundbogen", () => {
    const r = resolve({ cross: { count: 1, from: 10000, to: 10000, span: "wall" } });
    expect(r.ribs).toHaveLength(1);
    expect(Math.max(...r.ribs[0].path.map(p => p[1]))).toBeLessThan(s.zApex);
  });

  it("Knoten: Abzweige unter dem Winkel zur Rippe, gespiegelt; die Lage auf der Rippe ist die Lauflänge s", () => {
    const node = { rib: "L2", s: 200, spokes: [{ angle: 90, length: 40 }, { angle: 30, length: 50 }], mirror: true, boss: null };
    const r = resolve({ long: LONG, nodes: [node] });
    const spokes = r.ribs.filter(x => x.kind === "spoke");
    expect(spokes).toHaveLength(4);
    const p = r.nodes[0].point;
    expect(r.nodes[0].ok).toBe(true);
    // L2 ist die Achse (x = 0), ab z = 0: Lauflänge 200 ⇒ z = 200
    expect(p[0]).toBeCloseTo(0, 6);
    expect(p[1]).toBeCloseTo(200, 1);
    const ends = spokes.map(x => x.path.at(-1));
    const at90 = ends.filter(e => Math.abs(e[1] - p[1]) < 1e-6);
    expect(at90.map(e => Math.abs(e[0])).sort()).toEqual([40, 40].map(v => expect.closeTo(v, 6)));
    for (const x of spokes) expect(x.free).toEqual([false, true]);
  });

  it("Abzweig über den Rand hinaus endet an der Außenkontur; fehlende Wirtsrippe zählt als missing", () => {
    const r = resolve({ long: LONG, nodes: [{ rib: "L2", s: 300, spokes: [{ angle: 90, length: 600 }], mirror: false, boss: null }, { rib: "Q7", s: 10, spokes: [], mirror: false, boss: null }] });
    const spoke = r.ribs.find(x => x.kind === "spoke");
    expect(spoke.free).toEqual([false, true]);   // am Knoten angebunden, am Rand frei (Rampe möglich)
    expect(Math.abs(spoke.path.at(-1)[0])).toBeLessThan(600);
    expect(r.missing).toBe(1);
    expect(r.nodes[1].ok).toBe(false);
  });

  it("alle Wege liegen auf dem Deckel (Grundfläche der Schale)", () => {
    const r = resolve({ long: { ...LONG, count: 5, split: { z: 200, into: 2, length: 50 } }, cross: { count: 3, from: 150, to: 400, span: "wall" },
      nodes: [{ rib: "L3", s: 250, spokes: [{ angle: 70, length: 300 }], mirror: true, boss: null }] });
    const poly = deckFootprint(s, outline);
    const inside = ([x, z]) => {
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, zi] = poly[i], [xj, zj] = poly[j];
        if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
      }
      return c;
    };
    // Punkte innerhalb (Randpunkte liegen bis auf das Halbieren genau auf dem Rand)
    for (const x of r.ribs) for (const p of x.path.slice(1, -1)) if (p[1] > 1) expect(inside(p)).toBe(true);
  });

  it("Zylinder: Rippen enden in seiner Wand, die Bohrung bleibt frei; Umrisse für die Zeichnung", () => {
    const boss = { d: 14, h: 15, bore: 5.6, depth: 8 };
    const r = resolve({ long: LONG, nodes: [{ rib: "L2", s: 250, spokes: [{ angle: 90, length: 40 }], mirror: true, boss }] });
    expect(r.bosses).toHaveLength(1);
    const c = r.bosses[0].center;
    for (const x of r.ribs) for (const p of x.path) {
      const d = Math.hypot(p[0] - c[0], p[1] - c[1]);
      expect(d).toBeGreaterThan(boss.bore / 2);
    }
    // L2 wird am Zylinder geteilt: zwei Stücke, beide angebunden
    expect(r.ribs.filter(x => x.id === "L2")).toHaveLength(2);
    const o = wallRibOutlines(r);
    expect(o.ribs).toHaveLength(r.ribs.length);
    expect(o.bosses[0]).toMatchObject({ r: 7, bore: 2.8 });
    // Bohrung größer als der Zylinder: Wand mindestens 0,8 mm
    const big = resolve({ long: LONG, nodes: [{ rib: "L2", s: 250, spokes: [], mirror: false, boss: { ...boss, bore: 20 } }] });
    expect(big.bosses[0].d).toBeCloseTo(21.6, 9);
  });

  it("nichts ohne Lösung, beim runden Horn oder ohne Dicke", () => {
    expect(resolveWallRibs(null, SPEC, outline)).toBeNull();
    expect(resolveWallRibs({ ...s, round: true }, SPEC, outline)).toBeNull();
    expect(resolveWallRibs(s, { ...SPEC, thickness: 0 }, outline)).toBeNull();
  });
});

/** Körper je Name (Rippen) bzw. je body (Zylinder) sammeln. */
describe("wallRibBodies: Körper", () => {
  const full = {
    ...SPEC, long: { ...LONG, split: { z: 180, into: 2, length: 50 } }, cross: { count: 2, from: 220, to: 340, span: "wall" },
    nodes: [{ rib: "L2", s: 260, spokes: [{ angle: 60, length: 50 }], mirror: true, boss: { d: 12, h: 15, bore: 5.6, depth: 8 } }],
  };

  it("jede Rippe und jeder Zylinder ein geschlossener, nach außen orientierter Körper; Schale unverändert dicht", () => {
    const r = resolveWallRibs(s, full, outline, 0);
    const g = buildShellGeometry(s, RT, profile, null, W, null, 0, null, undefined, null, r);
    expect(g.wallRibs.count).toBeGreaterThan(2 * 10);
    expect(g.wallRibs.bosses).toBe(2);   // oben und unten
    const bodies = bodiesOf(g.surfaces);
    for (const [name, tris] of bodies) expect({ name, ...edgeCheck(tris) }).toEqual({ name, open: 0, flipped: 0 });
    expect(g.wallRibs.overlap).toBeGreaterThan(0);
    expect(g.wallRibs.volume).toBeGreaterThan(0);
  }, 120000);

  it("nur oben: halb so viele Körper; Höhenbegrenzung macht die Rippen niedriger", () => {
    const both = buildShellGeometry(s, RT, profile, null, W, null, 0, null, undefined, null, resolveWallRibs(s, { ...SPEC, long: LONG }, outline, 0)).wallRibs;
    const top = buildShellGeometry(s, RT, profile, null, W, null, 0, null, undefined, null, resolveWallRibs(s, { ...SPEC, side: "top", long: LONG }, outline, 0)).wallRibs;
    expect(top.count * 2).toBe(both.count);
    expect(top.volume * 2).toBeCloseTo(both.volume, -1);
    const capped = buildShellGeometry(s, RT, profile, null, W, null, 0, null, undefined, null, resolveWallRibs(s, { ...SPEC, side: "top", long: LONG, cap: H / 2 + W }, outline, 0)).wallRibs;
    expect(capped.volume).toBeLessThan(top.volume);
    // Rampen an Beginn und Ende (auch Throat → Mund) nehmen Volumen weg; über die ganze Länge: Keil, etwa halbes Volumen über der Wand
    const shell = spec => buildShellGeometry(s, RT, profile, null, W, null, 0, null, undefined, null, resolveWallRibs(s, { ...SPEC, side: "top", long: { ...LONG, count: 1 }, ...spec }, outline, 0)).wallRibs;
    const plain = shell({}), ramps = shell({ ramps: { long: { start: 40, end: 40 } } }), wedge = shell({ ramps: { long: { start: 10000 } } });
    expect(shell({ ramps: { cross: { start: 40, end: 40 } } }).volume).toBeCloseTo(plain.volume, 6);   // Rampen der Querrippen lassen Längsrippen unverändert
    expect(ramps.volume).toBeLessThan(plain.volume);
    expect(ramps.volume / plain.volume).toBeGreaterThan(0.7);
    expect(wedge.volume / plain.volume).toBeCloseTo(0.5, 1);
    // Zylinder in der Mitte: Rampe am Ende über die ganze Rippe – ohne „durch“ endet sie am Zylinder (Stück davor voll hoch),
    // mit „durch“ läuft sie hindurch (Stück davor ebenfalls abgesenkt); ohne Zylinder ist „durch“ wirkungslos
    const node = [{ rib: "L1", s: 150, spokes: [], mirror: false, boss: { d: 12, h: 15, bore: 5.6, depth: 8 } }];
    const stopped = shell({ nodes: node, ramps: { long: { end: 10000 } } }), through = shell({ nodes: node, ramps: { long: { end: 10000, through: true } } });
    expect(through.volume).toBeLessThan(stopped.volume * 0.9);
    expect(shell({ ramps: { long: { start: 10000, through: true } } }).volume).toBeCloseTo(wedge.volume, 6);
  }, 120000);

  it("Rampenform: linear, Kreisbogen (Radius = Länge, tangential an die Oberkante), Viertelellipse (Länge × Rippenhöhe)", () => {
    expect(rampShape("linear", 5, 20, 5)).toBeCloseTo(0.25, 12);
    expect(rampShape("ellipse", 10, 20, 5)).toBeCloseTo(Math.sqrt(0.75), 12);
    expect(rampShape("ellipse", 0, 20, 5)).toBe(0);
    expect(rampShape("ellipse", 20, 20, 5)).toBe(1);
    // Radius = Höhe: Viertelkreis von 0 auf voll; kleiner: beginnt bei H − R; größer: beginnt erst dort, wo der Bogen den Grund schneidet
    expect(rampShape("round", 3, 5, 5)).toBeCloseTo(Math.sqrt(25 - 4) / 5, 12);
    expect(rampShape("round", 0, 2, 5)).toBeCloseTo(3 / 5, 12);
    expect(rampShape("round", 0, 20, 5)).toBe(0);
    expect(rampShape("round", 20 - Math.sqrt(400 - 225), 20, 5)).toBeCloseTo(0, 9);
    expect(rampShape("round", 19.9, 20, 5)).toBeLessThan(1);
    for (const shape of ["linear", "round", "ellipse"]) for (let x = 0; x < 20; x += 0.5) expect(rampShape(shape, x + 0.5, 20, 5)).toBeGreaterThanOrEqual(rampShape(shape, x, 20, 5));
  });

  it("elliptische Rampe: eine 5 mm hohe Rippe läuft über 20 mm als Viertelellipse aus (Körper folgt der Form, mehr Werkstoff als linear)", () => {
    const spec = shape => ({ ...SPEC, side: "top", height: 5, long: { ...LONG, count: 1, start: { mode: "z", value: 150 } }, ramps: { long: { start: 20, shape } } });
    const r = resolveWallRibs(s, spec("ellipse"), outline, 0);
    const g = buildShellGeometry(s, RT, profile, null, W, null, 0, null, undefined, null, r);
    const ribs = g.surfaces.filter(f => f.wallRib);
    for (const f of ribs) expect(edgeCheck(f.triangles)).toEqual({ open: 0, flipped: 0 });
    const tris = ribs.flatMap(f => f.triangles), probe = heightIndex(g.surfaces.filter(f => !f.rib && !f.body).flatMap(f => triangulate(f)));
    const path = r.ribs.find(x => x.kind === "long").path, cum = cumulative(path);
    for (let x = 1; x <= 20; x += 1) {
      const k = cum.findIndex(a => a >= x), u = (x - cum[k - 1]) / (cum[k] - cum[k - 1]);
      const p = [0, 1].map(i => path[k - 1][i] + (path[k][i] - path[k - 1][i]) * u);
      const top = heightsAt(tris, p[0], p[1]).top, surf = probe(p[0], p[1]).top;
      expect({ x, h: top - surf }).toEqual({ x, h: expect.closeTo(5 * rampShape("ellipse", x, 20, 5), 1) });   // ± 0,05 mm
    }
    const vol = shape => buildShellGeometry(s, RT, profile, null, W, null, 0, null, undefined, null, resolveWallRibs(s, spec(shape), outline, 0)).wallRibs.volume;
    expect(vol("ellipse")).toBeGreaterThan(vol("linear"));
  }, 120000);

  it("Höhenbegrenzung auf halbe Mundhöhe + t: die Rippen laufen bis ans Plateau am Mund bündig aus, statt eine Stützstelle davor stumpf zu enden", () => {
    const r = resolveWallRibs(s, { ...SPEC, side: "top", long: LONG, cap: H / 2 + W }, outline, 0);
    const g = buildShellGeometry(s, RT, profile, null, W, null, 0, null, undefined, null, r);
    const ribs = g.surfaces.filter(f => f.wallRib);
    expect(ribs).toHaveLength(3);
    const deck = heightIndex(g.surfaces.filter(f => !f.rib && !f.body).flatMap(f => triangulate(f)));
    for (const f of ribs) {
      const pts = f.triangles.flat();
      // am äußersten Punkt der Rippe (Mitte der Stirn) hat der Deckel die Begrenzung erreicht: dahinter liegt das Plateau
      const end = pts.reduce((a, p) => Math.hypot(p[0], p[2] - s.zFocus) > Math.hypot(a[0], a[2] - s.zFocus) ? p : a);
      expect(deck(end[0], end[2]).top).toBeGreaterThan(H / 2 + W - 0.1);
      expect(Math.max(...pts.map(p => p[1]))).toBeLessThanOrEqual(H / 2 + W + 1e-9);
      expect(edgeCheck(triangulate(f))).toEqual({ open: 0, flipped: 0 });
    }
  }, 120000);

  it("Volumen: Schale wächst um das Rippenvolumen außerhalb der Wand, Luft bleibt gleich", () => {
    const r = resolveWallRibs(s, { ...SPEC, long: LONG }, outline, 0);
    const base = { s, rt: RT, hMouth: H, curve: "exponential", hypexT: 0.5, fillet: null, wall: W };
    const a = computeVolumes(base), b = computeVolumes({ ...base, wallRibs: r });
    expect(b.air).toBeCloseTo(a.air, 6);
    expect((b.shell - a.shell) / b.wallRibs.volume).toBeCloseTo(1, 2);
    // Kontrolle: 6 Rippen × Länge × Dicke × Höhe (die Höhe gilt über dem Deckel)
    const length = Object.values(r.hosts).reduce((sum, h) => sum + h.length, 0) * 2;
    expect(b.wallRibs.volume / (length * 4 * 15)).toBeCloseTo(1, 1);
  }, 120000);
});

describe("Zylinder an Kreuzungen", () => {
  const BOSS = { d: 12, h: 15, bore: 5.6, depth: 8 };
  const spec = crossBosses => ({ long: LONG, cross: { count: 2, from: 200, to: 300, span: "wall" }, crossBosses });

  it("Kreuzungen jeder Längs- mit jeder Querrippe; Zylinder an allen oder an ausgewählten, genau im Schnittpunkt", () => {
    const none = resolve(spec(null));
    expect(none.crossings.map(c => c.id)).toEqual(["L1Q1", "L1Q2", "L2Q1", "L2Q2", "L3Q1", "L3Q2"]);
    expect(none.bosses).toHaveLength(0);
    const L2Q1 = none.crossings.find(c => c.id === "L2Q1").point;
    expect(L2Q1[0]).toBeCloseTo(0, 6);
    expect(distanceToPath(none.hosts.Q1.path, L2Q1)).toBeLessThan(1e-6);
    expect(resolve(spec({ all: true, ids: [], boss: BOSS })).bosses).toHaveLength(6);
    const some = resolve(spec({ all: false, ids: ["L2Q1", "L9Q9"], boss: BOSS }));
    expect(some.bosses).toHaveLength(1);
    expect(some.bosses[0].center).toEqual(L2Q1);
    // ein Knoten-Zylinder an derselben Stelle kommt nicht doppelt
    const both = resolve({ ...spec({ all: false, ids: ["L2Q1"], boss: BOSS }), nodes: [{ rib: "Q1", s: none.hosts.Q1.length / 2, spokes: [], mirror: false, boss: BOSS }] });
    expect(both.bosses).toHaveLength(1);
  });

  it("Äste einer Teilung kreuzen die Querrippe dicht nebeneinander: ein Zylinder in ihrer Mitte (nicht am ersten Ast)", () => {
    const r = resolve({ long: { ...LONG, count: 1, split: { z: 30, into: 3, length: 60 } }, cross: { count: 1, from: 40, to: 40, span: "wall" }, crossBosses: { all: true, ids: [], boss: BOSS } });
    const near = r.crossings.filter(c => Math.abs(c.point[0]) < BOSS.d / 2);
    expect(near.length).toBeGreaterThan(1);
    expect(Math.max(...near.map(c => Math.abs(c.point[0])))).toBeGreaterThan(3);   // die Äste kreuzen neben der Achse
    expect(r.bosses).toHaveLength(1);
    expect(r.bosses[0].center[0]).toBeCloseTo(0, 6);
  });

  it("Körper: Zylinder geschlossen, Rippen enden in ihrer Wand", () => {
    const r = resolve(spec({ all: true, ids: [], boss: BOSS }));
    const g = buildShellGeometry(s, RT, profile, null, W, null, 0, null, undefined, null, r);
    expect(g.wallRibs.bosses).toBe(12);
    for (const [name, tris] of bodiesOf(g.surfaces)) expect({ name, ...edgeCheck(tris) }).toEqual({ name, open: 0, flipped: 0 });
  }, 120000);

  it("Rippen ragen über den Zylinder: Überstand wie am Netz, vorgeschlagene Höhe behebt ihn; je Höhenregler", () => {
    const shell = r => buildShellGeometry(s, RT, profile, null, W, null, 0, null, undefined, null, r);
    const cross = h => resolve(spec({ all: true, ids: [], boss: { ...BOSS, h } }));
    const r = cross(SPEC.height), g = shell(r), { bossShort } = g.wallRibs;
    expect(bossShort).toHaveLength(1);
    expect(bossShort[0].src).toBe("cross");
    // unabhängig: höchste Stelle der Rippenkörper am Mantel (Flächen rundum abgetastet, 1°) gegen die Oberseite des Zylinders
    const bodies = [...bodiesOf(g.surfaces)];
    let seen = -Infinity;
    r.bosses.forEach((b, i) => {
      const top = Math.max(...bodies.find(([n]) => n === `bossT${i}`)[1].flat().map(p => p[1])), R = b.d / 2;
      const near = bodies.flatMap(([name, tris]) => name.startsWith("boss") ? [] : tris).filter(tri => tri.some(p => Math.hypot(p[0] - b.center[0], p[2] - b.center[1]) < R + 10));
      for (let a = 0; a < 360; a++) for (const [p, q, o] of near) {
        const x = b.center[0] + R * Math.cos(a * Math.PI / 180) - p[0], z = b.center[1] + R * Math.sin(a * Math.PI / 180) - p[2];
        const [ax, az, bx, bz] = [q[0] - p[0], q[2] - p[2], o[0] - p[0], o[2] - p[2]], D = ax * bz - az * bx;
        if (Math.abs(D) < 1e-9) continue;
        const u = (x * bz - z * bx) / D, v = (ax * z - az * x) / D;
        if (u >= 0 && v >= 0 && u + v <= 1) seen = Math.max(seen, p[1] + u * (q[1] - p[1]) + v * (o[1] - p[1]) - top);
      }
    });
    expect(seen).toBeGreaterThan(0.1);
    expect(Math.abs(bossShort[0].over - seen)).toBeLessThan(0.05);
    const raised = bossHeightFor(bossShort[0].need);
    expect(raised).toBeGreaterThanOrEqual(SPEC.height + bossShort[0].over + 1 - 1e-9);
    expect(shell(cross(raised)).wallRibs.bossShort).toEqual([]);
    expect(shell(cross(bossShort[0].need - 0.05)).wallRibs.bossShort).toHaveLength(1);
    // Höhenbegrenzung unter den Rippen und dem Zylinder: beide enden an ihr
    expect(shell({ ...cross(raised), cap: 60 }).wallRibs.bossShort).toEqual([]);
    const node = h => ({ rib: "L2", s: 260, spokes: [], mirror: true, boss: { ...BOSS, h } });
    expect(shell(resolve({ long: LONG, nodes: [node(40), node(SPEC.height)].map((n, i) => ({ ...n, s: 200 + 100 * i })) })).wallRibs.bossShort.map(b => b.src)).toEqual([1]);
  }, 120000);

  it("checkCrossingIds: nur gültige Kennungen, doppelte einmal", () => {
    expect(checkCrossingIds(["L1Q2", "L1Q2", "X", 3])).toEqual({ value: ["L1Q2"], invalid: true });
    expect(checkCrossingIds("L1Q1").invalid).toBe(true);
  });
});

describe("Knoten in Projektdatei und Einstellungen", () => {
  it("checkRibNodes: gültige Knoten bleiben, ungültige Einträge werden verworfen bzw. korrigiert", () => {
    expect(checkRibNodes([NODE_DEFAULT])).toEqual({ value: [NODE_DEFAULT], invalid: false });
    expect(checkRibNodes("x").invalid).toBe(true);
    const { value, invalid } = checkRibNodes([{ ...NODE_DEFAULT, rib: "X9" }, NODE_DEFAULT]);
    expect(invalid).toBe(true);
    expect(value).toHaveLength(1);
  });

  it("Rundlauf über die Projektdatei", () => {
    const nodes = [{ ...NODE_DEFAULT, rib: "Q2", s: 42, spokes: [{ angle: -45, length: 33 }], boss: true }];
    const text = buildProject({ ...DESIGN_DEFAULTS, wallRibsOn: true, wallRibNodes: nodes, wallRibCap: 130 }, { appVersion: "0", date: new Date("2026-12-05T00:00:00Z") });
    const { design, invalid } = parseProject(text);
    expect(invalid).toEqual([]);
    expect(design.wallRibNodes).toEqual(nodes);
    expect(design.wallRibCap).toBe(130);
  });
});

describe("Geometrie-Kern und Exporte", () => {
  const P = { ...DESIGN_DEFAULTS, showWandstaerke: true, wandstaerke: 10, wallRibsOn: true };

  it("Stufe wallRibs nur mit Wand und eingeschaltet; Version ändert sich nur mit den Rippen", () => {
    const compute = createGeometryEngine();
    const a = compute(P);
    expect(a.values.wallRibs.ribs.length).toBeGreaterThan(0);
    const b = compute({ ...P, holeD: P.holeD + 1 });
    expect(b.versions.wallRibs).toBe(a.versions.wallRibs);
    const c = compute({ ...P, wallRibThickness: 6 });
    expect(c.versions.wallRibs).not.toBe(a.versions.wallRibs);
    expect(c.values.wallRibs.thickness).toBe(6);
    expect(compute({ ...P, wallRibsOn: false }).values.wallRibs).toBeNull();
    expect(compute({ ...P, showWandstaerke: false }).values.wallRibs).toBeNull();
    // rundes Horn: Rippen auf dem Mantel statt der Wege in der Draufsicht
    expect(compute({ ...P, hornShape: "round" }).values.wallRibs.mantle).toBe(true);
  });

  it("DXF: Layer Draufsicht_Wandrippen mit Umrissen und Zylindern", () => {
    const r = resolve({ long: LONG, nodes: [{ rib: "L2", s: 250, spokes: [], mirror: false, boss: { d: 12, h: 15, bore: 5.6, depth: 8 } }] });
    const dxf = buildDXF({ s, rt: RT, hMouth: H, curve: "exponential", hypexT: 0.5, fillet: null, wallRibs: r }, { draufsicht: true });
    const layer = dxf.split("\n").map(l => l.trim()).filter(l => l === "Draufsicht_Wandrippen").length;
    expect(layer).toBeGreaterThan(4 * 3);
    expect(dxf).toMatch(/CIRCLE\s*\r?\n\s*8\s*\r?\nDraufsicht_Wandrippen/);
  });
});
