// Profilkurven (profiles.js): gemeinsame Eigenschaften und jede Familie gegen ihre Formel
import { describe, it, expect } from "vitest";
import { makeCurve, tractrixMinLength, PROFILE_FAMILIES } from "./profiles.js";
import { createHornMath, entrancePoints, verticalHalfHeight } from "./horn-math.js";

const RT = 25.4, L = 400, RM = 120;
const deg = a => a * Math.PI / 180;
const zs = n => Array.from({ length: n + 1 }, (_, i) => L * i / n);
const nearly = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

const SPECS = {
  exponential: { rm: RM },
  hypex: { rm: RM, T: 0.5 },
  conic: { rm: RM },
  hyperbola: { rm: RM },
  tractrix: { rm: RM },
  tractrixStraight: { angle: deg(60), Lt: 90 },
};
const curve = family => makeCurve({ family, rt: RT, L, ...SPECS[family] });

describe("Profilkurven: gemeinsame Eigenschaften", () => {
  for (const family of PROFILE_FAMILIES) {
    it(`${family}: r(0) = rt, r(L) = rm, monoton steigend, Steigung passt zu r (Differenzenquotient)`, () => {
      const c = curve(family);
      expect(c.ok, c.reason).toBe(true);
      expect(c.r(0)).toBeCloseTo(RT, 9);
      expect(c.r(L)).toBeCloseTo(c.rm, 9);
      if (SPECS[family].rm) expect(c.rm).toBeCloseTo(RM, 7);
      const pts = zs(200);
      for (let i = 1; i < pts.length; i++) expect(c.r(pts[i])).toBeGreaterThanOrEqual(c.r(pts[i - 1]) - 1e-9);
      for (const z of [L * 0.05, L * 0.3, L * 0.6, L * 0.95]) {
        const h = 1e-4, numeric = (c.r(z + h) - c.r(z - h)) / (2 * h);
        expect(numeric).toBeCloseTo(c.slope(z), 4);
      }
    });
  }

  it("Hals- und Mundwinkel sind Halbwinkel gegen die Achse", () => {
    const c = curve("conic");
    expect(c.throatAngle).toBeCloseTo(Math.atan((RM - RT) / L), 12);
    expect(c.mouthAngle).toBeCloseTo(c.throatAngle, 12);
    expect(curve("hyperbola").throatAngle).toBeCloseTo(0, 12);   // parallel zur Achse am Hals
  });
});

describe("Exponentiell, Hypex, Konus, Hyperbel", () => {
  it("exponentiell: r(L/2) = √(rt·rm)", () => {
    expect(curve("exponential").r(L / 2)).toBeCloseTo(Math.sqrt(RT * RM), 9);
  });

  it("Hypex mit T = 1 ist exponentiell; T = 0 ist ein Kosinus-Hyperbolicus (Kettenlinie)", () => {
    const hyp = makeCurve({ family: "hypex", rt: RT, L, rm: RM, T: 1 }), exp = curve("exponential");
    for (const z of zs(20)) expect(hyp.r(z)).toBeCloseTo(exp.r(z), 7);
    const cat = makeCurve({ family: "hypex", rt: RT, L, rm: RM, T: 0 });
    expect(cat.slope(0)).toBeCloseTo(0, 12);
    expect(cat.r(L)).toBeCloseTo(RM, 9);
  });

  it("Hypex stimmt mit dem Seitenriss-Profil des Radialhorns überein (gleiche Formel, gleiche Aufweitung)", () => {
    const s = { zInnerApex: 0, zApex: L };
    for (const T of [0, 0.3, 0.5, 1, 1.5]) {
      const c = makeCurve({ family: "hypex", rt: RT, L, rm: RM, T });
      for (const z of zs(16)) expect(c.r(z)).toBeCloseTo(verticalHalfHeight(z, s, RT, 2 * RM, "hypex", T), 7);
    }
    for (const z of zs(16)) expect(curve("exponential").r(z)).toBeCloseTo(verticalHalfHeight(z, s, RT, 2 * RM, "exponential", 0), 9);
  });

  it("Konus: mit Winkel statt Mundmaß", () => {
    const c = makeCurve({ family: "conic", rt: RT, L, angle: deg(10) });
    expect(c.rm).toBeCloseTo(RT + L * Math.tan(deg(10)), 9);
    expect(c.mouthAngle).toBeCloseTo(deg(10), 12);
  });

  it("Hyperbel: r² = rt² + (z·tan α)², Asymptote α; mit Winkel und mit Mundmaß dieselbe Kurve", () => {
    const a = makeCurve({ family: "hyperbola", rt: RT, L, angle: deg(35) });
    for (const z of zs(10)) expect(a.r(z) ** 2).toBeCloseTo(RT ** 2 + (z * Math.tan(deg(35))) ** 2, 7);
    const b = makeCurve({ family: "hyperbola", rt: RT, L, rm: a.rm });
    for (const z of zs(10)) expect(b.r(z)).toBeCloseTo(a.r(z), 9);
    const far = makeCurve({ family: "hyperbola", rt: RT, L: 1e5, angle: deg(35) });
    expect(far.mouthAngle).toBeCloseTo(deg(35), 3);
  });
});

describe("Traktrix", () => {
  it("reine Traktrix: Tangentenstück bis zur Achse ist an jeder Stelle r0 (Definition der Traktrix); Wand am Mund fast senkrecht bei kurzer Länge", () => {
    const c = curve("tractrix"), r0 = c.params.r0;
    expect(r0).toBeGreaterThanOrEqual(RM);
    for (const z of [L * 0.02, L * 0.2, L * 0.5, L * 0.8, L]) {
      const sinPhi = Math.sin(Math.atan(c.slope(z)));
      expect(c.r(z) / sinPhi).toBeCloseTo(r0, 5);
    }
    const shortest = makeCurve({ family: "tractrix", rt: RT, L: tractrixMinLength(RT, RM) + 1e-6, rm: RM });
    expect(shortest.ok).toBe(true);
    expect(shortest.mouthAngle).toBeGreaterThan(deg(89));
  });

  it("reine Traktrix: kürzer als die Mindestlänge gibt es nicht (ok = false mit Grenzwert); länger = flacher am Mund", () => {
    const min = tractrixMinLength(RT, RM);
    const tooShort = makeCurve({ family: "tractrix", rt: RT, L: min * 0.9, rm: RM });
    expect(tooShort.ok).toBe(false);
    expect(tooShort.reason).toBe("short");
    expect(tooShort.minLength).toBeCloseTo(min, 9);
    const a = makeCurve({ family: "tractrix", rt: RT, L: min * 1.5, rm: RM }), b = makeCurve({ family: "tractrix", rt: RT, L: min * 4, rm: RM });
    expect(b.mouthAngle).toBeLessThan(a.mouthAngle);
    expect(b.params.r0).toBeGreaterThan(a.params.r0);
  });

  it("Traktrix + gerade Wand: dieselbe Kurve wie das horizontale Profil des Radialhorns (r0 und Punkte)", () => {
    for (const [angle, Lt] of [[140, 60], [140, 20], [90, 100], [160, 40]]) {
      const s = createHornMath(angle).solveHorn(600, Lt, RT, 0, 0);
      const c = makeCurve({ family: "tractrixStraight", rt: RT, L: 600, angle: s.alpha2, Lt });
      expect(c.params.r0).toBeCloseTo(s.r0, 6);
      for (const [x, z] of entrancePoints(s, 40)) expect(c.r(z)).toBeCloseTo(x, 5);
      const tan = Math.tan(s.alpha2);
      expect(c.r(s.zTrans + 50)).toBeCloseTo(s.xTrans + 50 * tan, 6);   // gerade Wand dahinter
    }
  });

  it("Traktrix + gerade Wand: C¹ am Übergang, Halswinkel aus der Traktrix-Gleichung, Lt = 0 ist ein Konus", () => {
    const c = curve("tractrixStraight"), Lt = SPECS.tractrixStraight.Lt;
    expect(nearly(c.r(Lt - 1e-6), c.r(Lt + 1e-6), 1e-7)).toBe(true);
    expect(c.slope(Lt - 1e-6)).toBeCloseTo(c.slope(Lt + 1e-6), 5);
    expect(c.slope(Lt + 10)).toBeCloseTo(Math.tan(deg(60)), 12);
    const s = createHornMath(120).solveHorn(600, Lt, RT, 0, 0);
    expect(c.throatAngle).toBeCloseTo(Math.atan(1 / Math.sinh(s.tTh)), 7);   // Tangente der Traktrix am Hals (wie der Kennwert Halswinkel)
    const cone = makeCurve({ family: "tractrixStraight", rt: RT, L, angle: deg(20), Lt: 0 });
    expect(cone.r(L)).toBeCloseTo(RT + L * Math.tan(deg(20)), 9);
    expect(cone.throatAngle).toBeCloseTo(deg(20), 12);
  });

  it("längere Traktrix: kleinerer Halswinkel; reicht sie über die Mundebene, wird sie gemeldet", () => {
    const a = makeCurve({ family: "tractrixStraight", rt: RT, L, angle: deg(60), Lt: 40 }), b = makeCurve({ family: "tractrixStraight", rt: RT, L, angle: deg(60), Lt: 200 });
    expect(b.throatAngle).toBeLessThan(a.throatAngle);
    expect(b.trakShorter).toBe(false);
    expect(makeCurve({ family: "tractrixStraight", rt: RT, L: 100, angle: deg(60), Lt: 200 }).trakShorter).toBe(true);
  });
});

describe("Profilkurven: ungültige Eingaben", () => {
  it("liefern ok = false mit Grund, nie NaN", () => {
    expect(makeCurve({ family: "exponential", rt: RT, L, rm: RT / 2 }).ok).toBe(false);
    expect(makeCurve({ family: "hypex", rt: RT, L, rm: RM, T: -1 }).ok).toBe(false);
    expect(makeCurve({ family: "conic", rt: RT, L }).reason).toBe("input");
    expect(makeCurve({ family: "tractrixStraight", rt: RT, L, angle: 0, Lt: 10 }).ok).toBe(false);
    expect(makeCurve({ family: "nope", rt: RT, L }).reason).toBe("family");
    expect(makeCurve({ family: "conic", rt: 0, L, rm: 10 }).reason).toBe("range");
  });

  it("Zylinder (rm = rt) ist erlaubt", () => {
    for (const family of ["exponential", "hypex", "tractrix", "conic"]) {
      const c = makeCurve({ family, rt: RT, L, rm: RT, T: 0.5 });
      expect(c.ok, family).toBe(true);
      expect(c.r(L / 2)).toBeCloseTo(RT, 9);
    }
  });

  it("Zufallsprobe: über viele Parameter immer endlich, monoton und mit r(L) = rm", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    for (let i = 0; i < 300; i++) {
      const rt = 10 + rnd() * 60, Lx = 50 + rnd() * 900, rm = rt * (1 + rnd() * 8), T = rnd() * 1.5;
      for (const family of ["exponential", "hypex", "conic", "hyperbola", "tractrix"]) {
        const c = makeCurve({ family, rt, L: Lx, rm, T });
        if (!c.ok) { expect(family).toBe("tractrix"); continue; }
        let prev = 0;
        for (let k = 0; k <= 40; k++) {
          const r = c.r(Lx * k / 40);
          expect(Number.isFinite(r) && r >= prev - 1e-9).toBe(true);
          prev = r;
        }
        expect(c.r(Lx)).toBeCloseTo(rm, 5);
      }
      const t = makeCurve({ family: "tractrixStraight", rt, L: Lx, angle: deg(10 + rnd() * 75), Lt: rnd() * 300 });
      expect(t.ok).toBe(true);
      expect(Number.isFinite(t.r(Lx))).toBe(true);
    }
  });
});
