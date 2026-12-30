// Ovale Form (oval.js, oval-mesh.js): Lösung, Wellenfrontfläche, Körper
import { describe, it, expect } from "vitest";
import { ovalSolution, ovalAxisSpec, curvesOf, ovalWavefront, crossSectionOval, ovalMouthArea } from "./oval.js";
import { buildOvalHornGeometry, buildOvalShellGeometry, ovalShellOutline, ovalStations } from "./oval-mesh.js";
import { createHornMath, crossSectionRound, crossSection } from "./horn-math.js";
import { triangulate, DEFAULT_RES, DRAFT_RES, EXPORT_RES } from "./horn-mesh.js";
import { edgeCheck, signedVolume } from "./test-helpers.js";
import { layoutFlange, buildShell } from "./bodies.js";
import { hornStep } from "./export/step.js";
import { hornGeometry } from "./export/stl.js";

const ovalMouthEllipse = s => Math.PI * s.xMouth * s.yMouth;   // ebene Mundellipse

const RT = 25.4;
const axis = (family, mouth, over = {}) => ovalAxisSpec({ family, mouth, angle: 100, Lt: 60, T: 0.5, ...over });
const solve = (h, v, L = 300) => ovalSolution({ rt: RT, L, h, v });

describe("ovale Form: Lösung", () => {
  it("klonbar (Daten), Kurven werden aus s nachgebaut; Mundmaße und Winkel stehen in s", () => {
    const { s, problems } = solve(axis("tractrixStraight", 0, { angle: 100, Lt: 60 }), axis("exponential", 120));
    expect(problems).toEqual([]);
    const copy = structuredClone(s);
    const { h, v } = curvesOf(copy);
    expect(h.r(0)).toBeCloseTo(RT, 9);
    expect(v.r(copy.L)).toBeCloseTo(60, 7);
    expect(copy.yMouth).toBeCloseTo(60, 7);
    expect(copy.xMouth).toBeCloseTo(h.r(copy.L), 9);
    expect(copy.zMouth).toBe(300);
    expect(s.throatAngleH).toBeGreaterThan(s.throatAngleV === 0 ? -1 : 0);
  });

  it("ungültige Achse: s = null mit Achse und Grund (reine Traktrix zu kurz: Mindestlänge)", () => {
    const { s, problems } = solve(axis("exponential", 120), axis("tractrix", 600), 100);
    expect(s).toBeNull();
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ axis: "v", reason: "short" });
    expect(problems[0].minLength).toBeGreaterThan(100);
    expect(solve(axis("exponential", 10), axis("exponential", 120)).problems[0]).toMatchObject({ axis: "h", reason: "mouth" });
  });
});

describe("ovale Form: Wellenfrontfläche", () => {
  it("gleiche Profile in beiden Achsen = rundes Horn: Fläche und Lage der Wellenfront stimmen mit der Kappenfläche des runden Horns überein", () => {
    for (const [angle, Lt, L] of [[100, 60, 400], [140, 20, 500], [60, 120, 600], [160, 40, 300]]) {
      const sr = { ...createHornMath(angle).solveHorn(L, Lt, RT, 0, 0), round: true };
      const spec = { family: "tractrixStraight", rm: 0, angle: sr.alpha2, Lt, T: 0 };
      const { s } = ovalSolution({ rt: RT, L: sr.zMouth, h: spec, v: spec });
      for (const p of crossSectionRound(sr, 40).slice(1)) {
        const w = ovalWavefront(s, p.zWall);
        expect(w.A, `${angle}° zWall ${p.zWall}`).toBeCloseTo(p.A, 3 - Math.floor(Math.log10(p.A)) + 5);
        expect(w.zAxis).toBeCloseTo(p.z, 5);
      }
    }
  });

  it("kleine Winkel: A → π·a·b; Mundfläche = Wellenfront am Mund, größer als die ebene Ellipse nur um den Krümmungsfaktor", () => {
    const { s } = solve(axis("conic", 160), axis("conic", 110), 600);
    const w = ovalWavefront(s, 300);
    expect(w.A / (Math.PI * w.a * w.b)).toBeLessThan(1.01);
    expect(ovalMouthArea(s)).toBeGreaterThan(ovalMouthEllipse(s) * 0.999);
    expect(ovalMouthArea(s) / ovalMouthEllipse(s)).toBeLessThan(1.05);
  });

  it("crossSection leitet die ovale Form durch; A wächst mit z, die Lage auf der Achse auch", () => {
    const { s } = solve(axis("tractrixStraight", 0, { angle: 80, Lt: 80 }), axis("hypex", 100));
    const pts = crossSection(s, null, 80);
    expect(pts).toEqual(crossSectionOval(s, 80));
    for (let i = 2; i < pts.length; i++) {
      expect(pts[i].A).toBeGreaterThan(pts[i - 1].A);
      expect(pts[i].z).toBeGreaterThanOrEqual(pts[i - 1].z);
    }
  });
});

describe("ovale Form: Luftkörper", () => {
  const SHAPES = {
    "Traktrix + Exponential": solve(axis("tractrixStraight", 0, { angle: 100, Lt: 60 }), axis("exponential", 120)),
    "Hyperbel + Hypex": solve(axis("hyperbola", 240), axis("hypex", 100), 350),
    "reine Traktrix + Konus": solve(axis("tractrix", 200), axis("conic", 90), 400),
    "rund (gleiche Kurven)": solve(axis("exponential", 160), axis("exponential", 160), 300),
  };
  for (const [name, { s }] of Object.entries(SHAPES)) {
    it(`${name}: geschlossen, gleichsinnig nach außen, Volumen = ∫π·a·b dz`, () => {
      const geo = buildOvalHornGeometry(s, RT);
      const tris = geo.surfaces.flatMap(triangulate);
      expect(edgeCheck(tris)).toEqual({ open: 0, flipped: 0 });
      const { h, v } = curvesOf(s);
      const n = 4000;
      let analytic = 0;
      for (let i = 0; i < n; i++) { const z = s.L * (i + 0.5) / n; analytic += Math.PI * h.r(z) * v.r(z) * s.L / n; }
      expect(signedVolume(tris)).toBeGreaterThan(0);
      expect(signedVolume(tris) / analytic).toBeGreaterThan(0.997);
      expect(signedVolume(tris) / analytic).toBeLessThan(1.001);   // Sehnen liegen innen
    });
  }

  it("Auflösungen: Entwurf und Export ebenfalls geschlossen; Throat- und Mundring entsprechen der Ellipse", () => {
    const { s } = SHAPES["Traktrix + Exponential"];
    for (const res of [DRAFT_RES, EXPORT_RES]) {
      const tris = buildOvalHornGeometry(s, RT, res).surfaces.flatMap(triangulate);
      expect(edgeCheck(tris)).toEqual({ open: 0, flipped: 0 });
    }
    const geo = buildOvalHornGeometry(s, RT, DEFAULT_RES);
    for (const [x, y, z] of geo.throatLoop) { expect(Math.hypot(x, y)).toBeCloseTo(RT, 9); expect(z).toBe(0); }
    const mouth = geo.surfaces.find(f => f.name === "capMouth").triangles;
    for (const [, p] of mouth) { expect((p[0] / s.xMouth) ** 2 + (p[1] / s.yMouth) ** 2).toBeCloseTo(1, 9); expect(p[2]).toBeCloseTo(s.L, 9); }
  });

  it("Zeilen: dichter am Hals, bei z = 0 und z = L genau", () => {
    const zs = ovalStations(300, 100);
    expect(zs[0]).toBe(0);
    expect(zs[100]).toBeCloseTo(300, 12);
    expect(zs[1] - zs[0]).toBeLessThan(zs[100] - zs[99]);
  });
});

// Nächster Punkt eines Dreiecks (Ericson, Real-Time Collision Detection 5.1.5)
const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const along = (a, d, f) => [a[0] + f * d[0], a[1] + f * d[1], a[2] + f * d[2]];
function closest(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return along(a, ab, d1 / (d1 - d3));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return along(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return along(b, sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6)));
  const den = 1 / (va + vb + vc);
  return along(along(a, ab, vb * den), ac, vc * den);
}

describe("ovale Form: Schale", () => {
  const SHAPES = {
    "Traktrix + Exponential": solve(axis("tractrixStraight", 0, { angle: 100, Lt: 60 }), axis("exponential", 120)),
    "Hyperbel + Hypex": solve(axis("hyperbola", 240), axis("hypex", 100), 350),
    "Konus + Konus": solve(axis("conic", 300), axis("conic", 120), 400),
    "rund": solve(axis("exponential", 160), axis("exponential", 160), 300),
  };
  for (const [name, { s }] of Object.entries(SHAPES)) for (const t of [3, 12, 20]) {
    it(`${name}, t = ${t}: geschlossen und gleichsinnig, Ringe in den Ebenen z = 0 und z = L, Wand senkrecht zur Innenfläche t dick`, () => {
      const geo = buildOvalShellGeometry(s, RT, t);
      const tris = geo.surfaces.flatMap(triangulate);
      expect(edgeCheck(tris)).toEqual({ open: 0, flipped: 0 });
      expect(signedVolume(tris)).toBeGreaterThan(0);
      for (const name2 of ["rimThroat", "rimMouth"]) {
        const z = name2 === "rimThroat" ? 0 : s.L;
        for (const tri of geo.surfaces.find(f => f.name === name2).triangles) for (const p of tri) expect(p[2]).toBeCloseTo(z, 9);
      }
      // Abstand der Außenpunkte zur Innenfläche (außer an den abgeschnittenen Rändern): t, höchstens um die Sehnen der Innenfläche größer
      const inner = geo.surfaces.filter(f => f.name.startsWith("inner.")).flatMap(triangulate);
      const outerPts = geo.surfaces.filter(f => f.name.startsWith("outer.")).flatMap(f => f.grid.slice(2, -2).filter((_, k) => k % 7 === 0).flat().filter((_, k) => k % 5 === 0));
      expect(outerPts.length).toBeGreaterThan(50);
      for (const p of outerPts) {
        let d = Infinity;
        for (const tri of inner) { const q = closest(p, ...tri); d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); }
        expect(d).toBeGreaterThan(t * 0.97);
        expect(d).toBeLessThan(t * 1.03);
      }
    });
  }

  it("dünne Wand: Schalenvolumen ≈ Wandfläche · t; dickere Wand = mehr Material, Luftvolumen bleibt", () => {
    const { s } = SHAPES["Traktrix + Exponential"];
    const air = signedVolume(buildOvalHornGeometry(s, RT).surfaces.flatMap(triangulate));
    const area = buildOvalHornGeometry(s, RT).surfaces.filter(f => f.name.startsWith("ovalWall")).flatMap(triangulate)
      .reduce((sum, [a, b, c]) => { const u = sub(b, a), v = sub(c, a); return sum + 0.5 * Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]); }, 0);
    const volume = t => signedVolume(buildOvalShellGeometry(s, RT, t).surfaces.flatMap(triangulate));
    expect(volume(0.5) / (area * 0.5)).toBeGreaterThan(0.97);
    expect(volume(0.5) / (area * 0.5)).toBeLessThan(1.03);
    expect(volume(10)).toBeGreaterThan(volume(5));
    expect(air).toBeGreaterThan(0);
  });

  it("Auflösungen Entwurf und Export: ebenfalls geschlossen", () => {
    const { s } = SHAPES["Hyperbel + Hypex"];
    for (const res of [DRAFT_RES, EXPORT_RES]) expect(edgeCheck(buildOvalShellGeometry(s, RT, 8, null, res).surfaces.flatMap(triangulate))).toEqual({ open: 0, flipped: 0 });
  });
});

describe("ovale Form: Schale mit Flansch", () => {
  const FLANGE = { diameter: null, fallback: 0, thickness: 10, holes: { count: 4, circle: 101.6, diameter: 6.6, angle: 0 } };
  const SHAPES = {
    "Traktrix + Exponential": solve(axis("tractrixStraight", 0, { angle: 100, Lt: 60 }), axis("exponential", 120)).s,
    "Hyperbel + Hypex": solve(axis("hyperbola", 240), axis("hypex", 100), 350).s,
    "rund": solve(axis("exponential", 160), axis("exponential", 160), 300).s,
  };
  for (const [name, s] of Object.entries(SHAPES)) {
    for (const [label, flange] of [["Flansch", FLANGE], ["Flansch + Rippen", { ...FLANGE, ribs: { thickness: 4, length: 30 } }], ["Flansch + Rippen + Randverrundung", { ...FLANGE, ribs: { thickness: 4, length: 30 }, round: 3 }]]) {
      it(`${name}, ${label}: geschlossen und gleichsinnig; Außenfläche beginnt an der Flansch-Vorderseite`, () => {
        const layout = layoutFlange(s, RT, null, null, 8, flange, 0, null);
        expect(layout.diameter).toBeGreaterThan(layout.minDiameter - 1e-9);
        const geo = buildShell(s, RT, null, null, 8, layout, 0, null);
        expect(edgeCheck(geo.surfaces.flatMap(triangulate))).toEqual({ open: 0, flipped: 0 });
        const first = geo.surfaces.find(f => f.name === "outer.ovalWallQ0").grid[0];
        for (const p of first) expect(p[2]).toBeCloseTo(10, 9);
        if (flange.ribs) { expect(geo.ribs.count).toBe(4); expect(geo.ribs.overlap).toBeGreaterThan(0); }
      });
    }
  }

  it("Schalen-Umriss der Ansichten: Hauptschnitte der Außenfläche, Abstand zur Innenkurve t", () => {
    const s = SHAPES["Traktrix + Exponential"], t = 8, { h, v } = ovalShellOutline(s, t, 0);
    const { h: ch, v: cv } = curvesOf(s);
    for (const [outline, curve] of [[h, ch], [v, cv]]) {
      expect(outline[0][1]).toBeCloseTo(0, 9);
      expect(outline.at(-1)[1]).toBeCloseTo(s.L, 9);
      for (const [r, z] of outline.filter((_, k) => k % 15 === 7)) {
        let d = Infinity;
        for (let i = 0; i <= 4000; i++) { const zi = s.L * i / 4000; d = Math.min(d, Math.hypot(r - curve.r(zi), z - zi)); }
        expect(d).toBeGreaterThan(t * 0.98);
        expect(d).toBeLessThan(t * 1.02);
      }
    }
  });
});

describe("ovale Form: Mundabschluss der Wand", () => {
  const deg = a => a * Math.PI / 180;
  const base = { rt: RT, L: 300, h: axis("tractrixStraight", 0, { angle: 100, Lt: 60 }), v: axis("exponential", 120) };
  const withRim = (mode, angle = 0) => ovalSolution({ ...base, rim: { mode, angle: deg(angle) } }).s;
  const MODES = [["wall", 0], ["angle", 0], ["angle", 30], ["angle", 60], ["angle", 80]];
  const FLANGE = { diameter: null, fallback: 0, thickness: 10, holes: { count: 4, circle: 101.6, diameter: 6.6, angle: 0 }, ribs: { thickness: 4, length: 30 } };

  for (const [mode, angle] of MODES) {
    it(`${mode}${mode === "angle" ? " " + angle + "°" : ""}: geschlossen und gleichsinnig (bündig und mit Flansch samt Rippen), STEP und STL laufen`, () => {
      const s = withRim(mode, angle);
      expect(edgeCheck(buildShell(s, RT, null, null, 10, null, 0, null).surfaces.flatMap(triangulate))).toEqual({ open: 0, flipped: 0 });
      const layout = layoutFlange(s, RT, null, null, 8, FLANGE, 0, null);
      expect(edgeCheck(buildShell(s, RT, null, null, 8, layout, 0, null).surfaces.flatMap(triangulate))).toEqual({ open: 0, flipped: 0 });
      const design = { s, rt: RT, profile: null, fillet: null, wall: 10, edgeR: 0, morph: null, vanes: null, flange: null, L: s.L, hMouth: 0 };
      expect(() => hornStep(design, { fileName: "x.step" })).not.toThrow();
      expect(hornGeometry(design).surfaces.length).toBeGreaterThan(5);
    });
  }

  it("senkrecht zur Wand: die Stirnfläche steht im rechten Winkel zur Wand, die Kante liegt genau t von der Innenkante (Hauptschnitte)", () => {
    const s = withRim("wall"), t = 10, geo = buildOvalShellGeometry(s, RT, t);
    const { h: ch, v: cv } = curvesOf(s);
    const rimQ0 = geo.surfaces.find(f => f.name === "rimMouthQ0").grid;      // Zeile 0: Innenkante, Zeile 1: Außenkante
    for (const [j, curve, comp] of [[0, ch, 0], [rimQ0[0].length - 1, cv, 1]]) {   // φ = 0 (a) und φ = 90° (b)
      const [inner, outer] = [rimQ0[0][j], rimQ0[1][j]];
      const d = [outer[0] - inner[0], outer[1] - inner[1], outer[2] - inner[2]];
      expect(Math.hypot(...d)).toBeCloseTo(t, 6);
      const slope = curve.slope(s.L), tangent = comp === 0 ? [1, 0, 0] : [0, 1, 0];
      const wall = [tangent[0] * slope, tangent[1] * slope, 1];               // Tangente der Wand im Hauptschnitt
      expect((d[0] * wall[0] + d[1] * wall[1] + d[2] * wall[2]) / (t * Math.hypot(...wall))).toBeCloseTo(0, 6);
      expect(outer[2]).toBeLessThan(inner[2]);                                // Außenkante liegt hinter der Mundebene
    }
  });

  it("Winkel zur Mundebene: im Hauptschnitt liegt die Stirnfläche genau unter δ; 0° ist die Mundebene", () => {
    for (const angle of [0, 30, 60]) {
      const s = withRim("angle", angle), geo = buildOvalShellGeometry(s, RT, 10);
      const grid = geo.surfaces.find(f => f.name === "rimMouthQ0").grid;
      for (const j of [0, grid[0].length - 1]) {
        const d = grid[1][j].map((v, c) => v - grid[0][j][c]), len = Math.hypot(...d);
        expect(-d[2] / len).toBeCloseTo(Math.sin(deg(angle)), 6);
        expect(Math.hypot(d[0], d[1]) / len).toBeCloseTo(Math.cos(deg(angle)), 6);
      }
    }
  });

  it("Schalen-Umriss der Ansicht endet in der Außenkante der Stirnfläche (Hauptschnitt); in der Mundebene bei z = L", () => {
    const t = 10;
    for (const [mode, angle] of [["plane", 0], ["wall", 0], ["angle", 30]]) {
      const s = withRim(mode, angle), { h } = ovalShellOutline(s, t, 0);
      const grid = buildOvalShellGeometry(s, RT, t).surfaces.find(f => f.name === (mode === "plane" ? "outer.ovalWallQ0" : "rimMouthQ0")).grid;
      const end = mode === "plane" ? grid.at(-1)[0] : grid[1][0];
      expect(h.at(-1)[0]).toBeCloseTo(end[0], 6);
      expect(h.at(-1)[1]).toBeCloseTo(end[2], 6);
    }
  });

  it("keine Spitzen: bei jeder Wandstärke und jedem Mundabschluss bleibt die Außenfläche innerhalb von Mundebene und Mundmaßen + t/cos θ (Regression: einzelne Spalten schossen weit nach vorn)", () => {
    const shapes = [base, { ...base, h: axis("conic", 300), v: axis("conic", 120), L: 400 }, { ...base, h: axis("hyperbola", 240), v: axis("exponential", 120), L: 350 }];
    for (const b of shapes) for (const t of [3, 10, 20, 40]) for (const [mode, angle] of [["plane", 0], ["wall", 0], ["angle", 0], ["angle", 30], ["angle", 60], ["angle", 80]]) {
      const s = ovalSolution({ ...b, rim: { mode, angle: deg(angle) } }).s, label = `${mode} ${angle}° t=${t} L=${b.L}`;
      for (const f of buildOvalShellGeometry(s, RT, t, null, DRAFT_RES).surfaces.filter(f => f.name.startsWith("outer."))) for (const row of f.grid) for (const [x, y, z] of row) {
        expect(z, label).toBeLessThanOrEqual(s.L + 1e-6);
        expect(Math.abs(x), label).toBeLessThanOrEqual(s.xMouth + t / Math.cos(s.mouthAngleH) + 1e-6);   // eben abgeschnittene Wand: a + t/cos θ
        expect(Math.abs(y), label).toBeLessThanOrEqual(s.yMouth + t / Math.cos(s.mouthAngleV) + 1e-6);
      }
    }
  });

  it("ohne Wandstärke gehört der Mundabschluss nicht zur Lösung (Geometrie-Kern: Version bleibt)", async () => {
    const { createGeometryEngine } = await import("./geometry.js");
    const { DESIGN_DEFAULTS } = await import("./project.js");
    const compute = createGeometryEngine();
    const o = { ...DESIGN_DEFAULTS, hornShape: "oval", showWandstaerke: false };
    expect(compute({ ...o, ovalRimMode: "wall" }).versions.s).toBe(compute({ ...o, ovalRimMode: "plane" }).versions.s);
    const w = { ...o, showWandstaerke: true };
    expect(compute({ ...w, ovalRimMode: "wall" }).versions.s).not.toBe(compute({ ...w, ovalRimMode: "plane" }).versions.s);
  });
});
