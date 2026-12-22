/**
 * Stützrippen am Flansch: je Rippe ein geschlossener Körper, mittig zwischen den Bohrungen,
 * nie über dem Flanschrand, im Außenkörper verankert, Überlapp im Volumen herausgerechnet.
 */
import { describe, it, expect } from "vitest";
import { createHornMath, makeProfile, computeFillet, throatMorph } from "./horn-math.js";
import { buildShellGeometry, flangeLayout, triangulate, boltHoleCenters } from "./horn-mesh.js";
import { meshVolume, computeVolumes } from "./volume.js";
import { surfaceTriangles, sliceSegments, rayReach, ribWidth } from "./flange-ribs.js";
import { edgeCheck, ribAboveOutside, pointsInAir } from "./test-helpers.js";
import { DESIGN_DEFAULTS } from "./project.js";
import { createGeometryEngine, exportDesign } from "./geometry.js";
import { buildAir, buildShell } from "./bodies.js";

const RT = 25.4, WALL = 10, TH = 10;
const math = createHornMath(140, { clothoid: 30 });
const s = math.solveHorn(500, 80, RT, 182, 90);
const fillet = computeFillet(s, RT, 200, "exponential", 0.5, 100);
const profile = makeProfile(s, RT, 200, "exponential", 0.5, fillet);
const spec = (ribs, count = 4, angle = 0) => ({
  diameter: null, fallback: 182, thickness: TH, holes: { count, circle: 101.6, diameter: 6.6, angle }, ribs,
});
const build = (ribs, { count, angle, morph = null, edgeR = 0 } = {}) => {
  const layout = flangeLayout(s, RT, profile, fillet, WALL, spec(ribs, count, angle), edgeR, morph);
  return { layout, geo: buildShellGeometry(s, RT, profile, fillet, WALL, layout, edgeR, morph) };
};
const ribsOf = geo => geo.surfaces.filter(f => f.name.startsWith("flangeRib"));


const RIBS = { thickness: 4, length: 30 };

describe("Stützrippen am Flansch", () => {
  const { layout, geo } = build(RIBS);
  const ribs = ribsOf(geo);

  it("ohne Rippenvorgabe keine Rippen und derselbe Körper wie bisher", () => {
    const plain = build(null).geo;
    expect(ribsOf(plain)).toHaveLength(0);
    expect(plain.ribs).toBeNull();
    expect(geo.surfaces.length).toBe(plain.surfaces.length + ribs.length);
  });

  it("so viele Rippen wie Bohrungen, jede ein geschlossener, nach außen orientierter Körper", () => {
    expect(ribs).toHaveLength(4);
    expect(geo.ribs).toMatchObject({ count: 4 });
    for (const rib of ribs) {
      const tris = triangulate(rib);
      expect(edgeCheck(tris)).toEqual({ open: 0, flipped: 0 });
      expect(meshVolume(tris)).toBeGreaterThan(0);
    }
  });

  it("mittig zwischen den Bohrungen", () => {
    const holes = boltHoleCenters(layout.holes).map(([x, h]) => Math.atan2(h, x));
    for (const rib of ribs) {
      const pts = triangulate(rib).flat();
      const [cx, ch] = pts.reduce(([ax, ah], p) => [ax + p[0] / pts.length, ah + p[1] / pts.length], [0, 0]);
      const phi = Math.atan2(ch, cx);
      const gaps = holes.map(a => Math.abs(Math.atan2(Math.sin(phi - a), Math.cos(phi - a))));
      expect(Math.min(...gaps)).toBeGreaterThan(Math.PI / 4 - 0.02);   // 4 Löcher: Rippen auf 45°, 135°, …
    }
  });

  it("nie über dem Flanschrand, nur auf der Hornseite, höchstens so lang wie vorgegeben", () => {
    const R = layout.diameter / 2;
    for (const [k, rib] of ribs.entries()) {
      for (const [x, h, z] of triangulate(rib).flat()) {
        expect(Math.hypot(x, h)).toBeLessThanOrEqual(R);
        expect(z).toBeGreaterThanOrEqual(TH - 1 - 1e-9);
      }
      // über der Länge nur, was in der Wand steckt (die Schräge läuft über die Spitze auf der Wand hinaus in die Wand)
      expect(ribAboveOutside(geo, rib, geo.ribs.shapes[k].phi, TH + RIBS.length)).toEqual([]);
      expect(geo.ribs.shapes[k].tip[1]).toBeLessThanOrEqual(TH + RIBS.length + 1e-9);
    }
    expect(geo.ribs.length).toBeGreaterThan(5);
    expect(geo.ribs.length).toBeLessThanOrEqual(RIBS.length);
  });

  it("keine Rippe über einer Bohrung", () => {
    const rh = layout.holes.diameter / 2;
    for (const rib of ribs) {
      for (const [x, h] of triangulate(rib).flat()) {
        for (const [cx, ch] of layout.centers) expect(Math.hypot(x - cx, h - ch)).toBeGreaterThan(rh + 1);
      }
    }
  });

  it("Gesamtnetz bleibt geschlossen: Rippen fügen keine offenen Kanten hinzu", () => {
    const base = edgeCheck(build(null).geo.surfaces.flatMap(triangulate));
    expect(edgeCheck(geo.surfaces.flatMap(triangulate))).toEqual(base);
  });

  it("Volumen: Überlapp mit Platte und Wand wird abgezogen", () => {
    const plain = meshVolume(build(null).geo.surfaces.flatMap(triangulate));
    const raw = meshVolume(geo.surfaces.flatMap(triangulate));
    const ribVolume = ribs.reduce((V, r) => V + meshVolume(triangulate(r)), 0);
    expect(raw).toBeCloseTo(plain + ribVolume, 3);
    expect(geo.ribs.overlap).toBeGreaterThan(0);
    expect(geo.ribs.overlap).toBeLessThan(ribVolume);
    const base = { s, rt: RT, hMouth: 200, curve: "exponential", hypexT: 0.5, fillet, wall: WALL };
    const withRibs = computeVolumes({ ...base, flange: layout });
    const without = computeVolumes({ ...base, flange: build(null).layout });
    expect(withRibs.shell - without.shell).toBeCloseTo(ribVolume - geo.ribs.overlap, 3);
    expect(withRibs.air).toBeCloseTo(without.air, 3);
  });

  it("dickere Rippen: mehr Material; längere: wirksame Länge wächst", () => {
    const thick = build({ thickness: 8, length: 30 });
    const long = build({ thickness: 4, length: 60 });
    const vol = r => ribsOf(r.geo).reduce((V, f) => V + meshVolume(triangulate(f)), 0);
    expect(vol(thick)).toBeGreaterThan(vol({ geo }) * 1.5);
    expect(long.geo.ribs.length).toBeGreaterThan(geo.ribs.length);
  });

  it("Zahl und Lage folgen den Bohrungen (6 Bohrungen, Winkel 10°)", () => {
    const six = build(RIBS, { count: 6, angle: 10 });
    expect(ribsOf(six.geo)).toHaveLength(6);
    for (const rib of ribsOf(six.geo)) expect(edgeCheck(triangulate(rib)).open).toBe(0);
  });

  it("ohne Bohrungen keine Rippen", () => {
    const none = build(RIBS, { count: 0 });
    expect(ribsOf(none.geo)).toHaveLength(0);
  });

  it("mit gerundeten Außenkanten und rundem Throat", () => {
    const morph = throatMorph(s, RT, 150);
    const { geo: g } = build(RIBS, { morph, edgeR: WALL });
    expect(ribsOf(g)).toHaveLength(4);
    for (const rib of ribsOf(g)) expect(edgeCheck(triangulate(rib))).toEqual({ open: 0, flipped: 0 });
  });
});

describe("Stützrippen an der gerundeten Ecke", () => {
  // Dicke Rippe an der gerundeten Außenkante: die Wand weicht seitlich zurück, die Einbettung muss
  // deshalb auch an den Seiten der Rippe in die Wand reichen (sonst klafft dort ein Spalt)
  const { geo } = build({ thickness: 10, length: 60 }, { edgeR: WALL });
  const outer = surfaceTriangles(geo.surfaces.filter(f => f.name.startsWith("outer.")));

  it("Innenkante der Rippe liegt auf der Mitte und an beiden Seiten in der Wand", () => {
    expect(geo.ribs.count).toBe(4);
    const slices = new Map();                                            // Schnitt je Höhe nur einmal (gilt für alle Rippen und Seiten)
    const sliceAt = z => { if (!slices.has(z)) slices.set(z, sliceSegments(outer, z)); return slices.get(z); };
    for (const { phi, poly } of geo.ribs.shapes) {
      const c = Math.cos(phi), s = Math.sin(phi);
      const chain = poly.slice(2, -1);                                   // Ende der Schräge in der Wand, Innenkante → Platte: [ρ − Einbettung, z]
      for (const [rho, z] of chain) {
        const segs = sliceAt(Math.max(z, TH + 0.05));
        for (const side of [-5, 0, 5]) {
          const wall = rayReach(segs, c, s, side);
          expect(wall, `z ${z.toFixed(1)}, Seite ${side}`).not.toBeNull();
          expect(rho, `z ${z.toFixed(1)}, Seite ${side}`).toBeLessThan(wall - 0.3);   // Innenkante hinter der Wandfläche
        }
      }
    }
  });
});

describe("verjüngte Stützrippen (spitz zulaufend)", () => {
  const RIM = 1, TIP = 2;
  const full = build(RIBS).geo, { geo } = build({ ...RIBS, end: { rim: RIM, tip: TIP } });
  const ribs = ribsOf(geo), plain = ribsOf(full);
  // seitlicher Abstand eines Punkts von der Rippenebene durch die Achse unter φ
  const side = (shape, [x, h]) => Math.abs(-Math.sin(shape.phi) * x + Math.cos(shape.phi) * h);
  const rhoOf = (shape, [x, h]) => Math.cos(shape.phi) * x + Math.sin(shape.phi) * h;

  it("jede Rippe geschlossen und nach außen orientiert, alle Flächen eben", () => {
    expect(ribs).toHaveLength(4);
    for (const rib of ribs) {
      const tris = triangulate(rib);
      expect(edgeCheck(tris)).toEqual({ open: 0, flipped: 0 });
      expect(meshVolume(tris)).toBeGreaterThan(0);
      for (const face of rib.faces) {
        const [a, b, c] = face[0];
        const n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
        const len = Math.hypot(...n);
        for (const p of face.flat()) expect(Math.abs(n.reduce((sum, ni, i) => sum + ni * (p[i] - a[i]), 0) / len)).toBeLessThan(1e-6);
      }
    }
  });

  it("voll dick an der Ecke Wand ↔ Platte, eigene Endbreite am Flanschrand", () => {
    for (const [k, shape] of geo.ribs.shapes.entries()) {
      expect(shape.taper).not.toBeNull();
      const pts = triangulate(ribs[k]).flat();
      // am Flanschrand auf der Plattenfläche: genau die Endbreite
      const rimPts = pts.filter(p => Math.abs(p[2] - TH) < 1e-6 && rhoOf(shape, p) > shape.poly[0][0] - 1e-6);
      expect(rimPts.length).toBeGreaterThan(0);
      for (const p of rimPts) expect(2 * side(shape, p)).toBeCloseTo(RIM, 6);
      // an der Ecke Wand ↔ Platte (innere Ecke auf der Plattenfläche) mindestens die volle Dicke
      const inner = shape.poly.find(([rho, z]) => z === TH && rho < shape.poly[0][0] - 1);
      expect(ribWidth(shape, inner, RIBS.thickness)).toBeGreaterThanOrEqual(RIBS.thickness - 1e-9);
      // nirgends nennenswert dünner als die kleinere Endbreite (eingebettete Ecken liegen knapp außerhalb)
      for (const p of shape.poly) expect(ribWidth(shape, p, RIBS.thickness)).toBeGreaterThan(RIM - 0.2);
    }
  });

  it("zur Spitze am Horn (Richtung Mund) auf die eigene Endbreite", () => {
    for (const shape of geo.ribs.shapes) {
      // Spitze auf der Außenwand: genau die Endbreite
      expect(ribWidth(shape, shape.tip, RIBS.thickness)).toBeCloseTo(TIP, 9);
    }
  });

  it("nur eine Seite verjüngt: am Rand voll dick, zur Spitze dünner", () => {
    const one = build({ ...RIBS, end: { rim: RIBS.thickness, tip: 1 } }).geo;
    for (const [k, shape] of one.ribs.shapes.entries()) {
      expect(edgeCheck(triangulate(ribsOf(one)[k]))).toEqual({ open: 0, flipped: 0 });
      expect(ribWidth(shape, [shape.poly[0][0], TH], RIBS.thickness)).toBeCloseTo(RIBS.thickness, 9);
      expect(ribWidth(shape, shape.tip, RIBS.thickness)).toBeCloseTo(1, 9);
    }
  });

  it("weniger Rippenvolumen und weniger Überlapp als gleich dicke Rippen", () => {
    const vol = list => list.reduce((sum, rib) => sum + meshVolume(triangulate(rib)), 0);
    expect(vol(ribs)).toBeLessThan(0.8 * vol(plain));
    expect(geo.ribs.overlap).toBeLessThan(full.ribs.overlap);
    expect(geo.ribs.overlap).toBeGreaterThan(0);
  });

  it("Endbreite = Dicke: wie ohne Verjüngung", () => {
    const same = build({ ...RIBS, end: { rim: RIBS.thickness, tip: RIBS.thickness } }).geo;
    expect(same.ribs.shapes.every(sh => sh.taper === null)).toBe(true);
    expect(same.ribs.overlap).toBeCloseTo(full.ribs.overlap, 9);
  });
});

// Regression 2026-12-18: über der obersten Stufe lief die Innenkante senkrecht bis zur Schräge. Bei sich öffnender Wand (Radialhorn) und
// fast achsparalleler Schräge (Flansch Ø 120 nahe der Wand, Länge 150) stand dieses Stück im Luftkanal (alle vier Rippen, bis z ≈ 190).
describe("Stützrippen bleiben aus dem Luftkanal", () => {
  it("Radialhorn, Flansch Ø 120, Rippenlänge 150: kein Punkt einer Rippe im Luftkanal", () => {
    const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, flangeOn: true, ribsOn: true, flangeD: 120, ribLength: 150 };
    const d = exportDesign(q, createGeometryEngine()(q).values), prof = makeProfile(d.s, d.rt, d.hMouth, d.curve, d.hypexT, d.fillet);
    const shell = buildShell(d.s, d.rt, prof, d.fillet, d.wall, d.flange, d.edgeR ?? 0, d.morph ?? null);
    const ribs = shell.surfaces.filter(f => f.name.startsWith("flangeRib"));
    expect(ribs.length).toBe(4);
    expect(pointsInAir(ribs, buildAir(d.s, d.rt, prof, d.fillet, d.morph ?? null).surfaces).count).toBe(0);
  });
});
