/**
 * Stützrippen am Flansch mit verrundeten Kanten: Kopfrundung an der Schräge, Kehlen zu Platte und Wand. Geschlossene Körper,
 * im Rand, Volumen plausibel (Kehlen bringen Material, der Kopf nimmt es weg), STEP-Flächen dicht.
 */
import { describe, it, expect } from "vitest";
import { createHornMath, makeProfile, computeFillet, throatMorph } from "./horn-math.js";
import { buildShellGeometry, flangeLayout, triangulate } from "./horn-mesh.js";
import { meshVolume, computeVolumes } from "./volume.js";
import { edgeCheck, ribAboveOutside } from "./test-helpers.js";
import { surfaceTriangles, sliceSegments, rayReach } from "./flange-ribs.js";
import { buildBrep } from "./export/step.js";
import { gridArea } from "./plate-body.js";

const RT = 25.4, WALL = 10, TH = 10;
const math = createHornMath(140, { clothoid: 30 });
const s = math.solveHorn(500, 80, RT, 182, 90);
const fillet = computeFillet(s, RT, 200, "exponential", 0.5, 100);
const profile = makeProfile(s, RT, 200, "exponential", 0.5, fillet);
const spec = ribs => ({ diameter: null, fallback: 182, thickness: TH, holes: { count: 4, circle: 101.6, diameter: 6.6, angle: 0 }, ribs });
const build = (ribs, { morph = null, edgeR = 0 } = {}) => {
  const layout = flangeLayout(s, RT, profile, fillet, WALL, spec(ribs), edgeR, morph);
  return { layout, geo: buildShellGeometry(s, RT, profile, fillet, WALL, layout, edgeR, morph) };
};
const ribsOf = geo => geo.surfaces.filter(f => f.name.startsWith("flangeRib"));
const volume = geo => ribsOf(geo).reduce((V, r) => V + meshVolume(triangulate(r)), 0);
const visible = geo => volume(geo) - geo.ribs.overlap;

const RIBS = { thickness: 4, length: 30 };
const EDGES = { head: 2, root: 3 };

describe("verrundete Stützrippen", () => {
  const plain = build(RIBS).geo;
  const { layout, geo } = build({ ...RIBS, edges: EDGES });

  it("ohne Radien wie bisher (bitgleich)", () => {
    const zero = build({ ...RIBS, edges: { head: 0, root: 0 } }).geo;
    expect(ribsOf(zero).map(r => r.triangles)).toEqual(ribsOf(plain).map(r => r.triangles));
    expect(zero.ribs.overlap).toBe(plain.ribs.overlap);
  });

  it("jede Rippe geschlossen, nach außen orientiert, im Flanschrand, über der Plattenunterseite", () => {
    expect(ribsOf(geo)).toHaveLength(4);
    const R = layout.diameter / 2;
    for (const [k, rib] of ribsOf(geo).entries()) {
      const tris = triangulate(rib);
      expect(edgeCheck(tris)).toEqual({ open: 0, flipped: 0 });
      expect(meshVolume(tris)).toBeGreaterThan(0);
      for (const [x, h, z] of tris.flat()) {
        expect(Math.hypot(x, h)).toBeLessThanOrEqual(R);
        expect(z).toBeGreaterThan(0);
      }
      // über der Länge außerhalb der Wand nur die Kehle an der Ecke Schräge ↔ Wand: sie füllt die Ecke über der Spitze auf, bei
      // stumpfer Ecke (hier 126°, gemessen 2026-12-13) höchstens um ihren Radius höher
      for (const [, , z] of ribAboveOutside(geo, rib, geo.ribs.shapes[k].phi, TH + RIBS.length)) expect(z).toBeLessThanOrEqual(TH + RIBS.length + EDGES.root);
    }
  });

  it("Gesamtnetz bleibt geschlossen, Volumen über den Überlapp stimmig", () => {
    const base = build(null).geo;
    expect(edgeCheck(geo.surfaces.flatMap(triangulate))).toEqual(edgeCheck(base.surfaces.flatMap(triangulate)));
    expect(geo.ribs.overlap).toBeGreaterThan(0);
    expect(geo.ribs.overlap).toBeLessThan(volume(geo));
    const common = { s, rt: RT, hMouth: 200, curve: "exponential", hypexT: 0.5, fillet, wall: WALL };
    const withRibs = computeVolumes({ ...common, flange: layout });
    const without = computeVolumes({ ...common, flange: build(null).layout });
    expect(withRibs.shell - without.shell).toBeCloseTo(visible(geo), 3);
  });

  it("Kehlen bringen Material, der Kopf nimmt es weg – in der erwarteten Größe", () => {
    // Vergleich mit fast scharfkantigen Rippen derselben Bauart (Profilkörper; sein Überlapp ist genauer gerechnet als beim Strang)
    const sharp = build({ ...RIBS, edges: { head: 0.001, root: 0 } }).geo;
    const head = build({ ...RIBS, edges: { head: 2, root: 0 } }).geo, root = build({ ...RIBS, edges: { head: 0, root: 3 } }).geo;
    expect(Math.abs(visible(sharp) - visible(plain))).toBeLessThan(0.03 * visible(plain));
    // Kanten der Rippe (je Rippe): Schräge, Fuß auf der Platte, Fuß an der Wand – aus dem Vieleck
    const lengths = plain.ribs.shapes.map(({ poly }) => {
      const tip = poly.reduce((a, p) => p[1] > a[1] ? p : a), plateIn = poly.find(([rho, z]) => z === TH && rho < poly[0][0] - 1);
      return { slant: Math.hypot(poly[1][0] - tip[0], poly[1][1] - tip[1]), plate: poly[1][0] - plateIn[0], wall: tip[1] - TH };
    });
    const sum = key => lengths.reduce((a, l) => a + l[key], 0);
    // Kopf vollrund (r = halbe Dicke): je Kante (1 − π/4)·r², zwei Kanten; die Schräge steckt zur Spitze hin in der Wand
    const removed = visible(sharp) - visible(head), slant = 2 * (1 - Math.PI / 4) * 4 * sum("slant");
    expect(removed).toBeGreaterThan(0.5 * slant);
    expect(removed).toBeLessThan(slant);
    // Kehlen r = 3 auf beiden Seiten an Platte und Wand: (1 − π/4)·r² je Seite und Länge; zu den Enden hin flacher
    const added = visible(root) - visible(sharp), full = 2 * (1 - Math.PI / 4) * 9 * (sum("plate") + sum("wall"));
    expect(added).toBeGreaterThan(0.5 * full);
    expect(added).toBeLessThan(1.3 * full);
  });

  it("sichtbares Volumen (Netz − Überlapp) stimmt mit einer Stichprobe überein", () => {
    // Punkte im Hüllquader der Rippe: in der Rippe (Strahl zählt Schnitte) und außerhalb von Platte und Wand
    const outer = surfaceTriangles(geo.surfaces.filter(f => f.name.startsWith("outer.")));
    const tris = triangulate(ribsOf(geo)[0]), pts = tris.flat(), { phi } = geo.ribs.shapes[0], c = Math.cos(phi), sn = Math.sin(phi);
    const lo = [0, 1, 2].map(i => Math.min(...pts.map(p => p[i]))), hi = [0, 1, 2].map(i => Math.max(...pts.map(p => p[i])));
    const slices = new Map(), slice = z => { const k = Math.round(z * 10); if (!slices.has(k)) slices.set(k, sliceSegments(outer, k / 10)); return slices.get(k); };
    const inside = p => {
      let n = 0;
      for (const [a, b, q] of tris) {
        const d1 = [b[1] - a[1], b[2] - a[2]], d2 = [q[1] - a[1], q[2] - a[2]], r = [p[1] - a[1], p[2] - a[2]];
        const det = d1[0] * d2[1] - d1[1] * d2[0];
        if (Math.abs(det) < 1e-14) continue;
        const u = (r[0] * d2[1] - r[1] * d2[0]) / det, v = (d1[0] * r[1] - d1[1] * r[0]) / det;
        if (u >= 0 && v >= 0 && u + v <= 1 && a[0] + u * (b[0] - a[0]) + v * (q[0] - a[0]) > p[0]) n++;
      }
      return n % 2 === 1;
    };
    let seed = 12345, hits = 0;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, N = 100000;
    for (let i = 0; i < N; i++) {
      const p = lo.map((l, j) => l + rnd() * (hi[j] - l));
      if (p[2] <= TH) continue;
      const wall = rayReach(slice(p[2]), c, sn, -p[0] * sn + p[1] * c);
      if (wall !== null && p[0] * c + p[1] * sn < wall) continue;
      if (inside(p)) hits++;
    }
    const sampled = hits / N * (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]);
    expect(Math.abs(sampled / (visible(geo) / 4) - 1)).toBeLessThan(0.05);
  }, 60000);

  it("verjüngt, mit gerundeter Außenkante und rundem Throat: geschlossen", () => {
    const morph = throatMorph(s, RT, 150);
    for (const g of [
      build({ ...RIBS, end: { rim: 1, tip: 2 }, edges: EDGES }).geo,
      build({ thickness: 10, length: 60, edges: { head: 5, root: 6 } }, { edgeR: WALL }).geo,
      build({ ...RIBS, edges: EDGES }, { morph, edgeR: WALL }).geo,
    ]) {
      expect(ribsOf(g)).toHaveLength(4);
      for (const rib of ribsOf(g)) expect(edgeCheck(triangulate(rib))).toEqual({ open: 0, flipped: 0 });
      expect(g.ribs.overlap).toBeGreaterThan(0);
    }
  });

  it("STEP: jede Rippe ein dichter Körper (Bögen als Gitter), auch verjüngt", () => {
    const tapered = build({ ...RIBS, end: { rim: 1, tip: 2 }, edges: EDGES }).geo;
    for (const rib of [...ribsOf(geo), ...ribsOf(tapered)]) {
      const brep = buildBrep(rib.ruled.map((r, k) => r.grid
        ? { name: `r${k}`, grid: r.grid, direction: gridArea(r.grid).map(v => v * r.sign) }
        : { name: `r${k}`, triangles: r.triangles, corners: r.corners }));
      expect({ name: rib.name, problems: brep.problems, euler: brep.vertices.length - brep.edges.length + brep.faces.length })
        .toEqual({ name: rib.name, problems: [], euler: 2 });
    }
  });
});
