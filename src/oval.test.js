import { describe, it, expect } from "vitest";
import { ovalSolution, ovalAxisSpec, curvesOf, ovalWavefront, crossSectionOval, ovalMouthArea, ovalMouthEllipse } from "./oval.js";
import { buildOvalHornGeometry, ovalStations } from "./oval-mesh.js";
import { createHornMath, crossSectionRound, crossSection } from "./horn-math.js";
import { triangulate, DEFAULT_RES, DRAFT_RES, EXPORT_RES } from "./horn-mesh.js";
import { edgeCheck, signedVolume } from "./test-helpers.js";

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
