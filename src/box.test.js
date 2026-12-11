/**
 * Rechteckige Bauform: dieselben Profile wie die ovale Form, Querschnitt ein Rechteck mit gerundeten Ecken (Eckradius vom Treiberkreis zum Mund).
 */
import { describe, it, expect } from "vitest";
import { createGeometryEngine } from "./geometry.js";
import { DESIGN_DEFAULTS } from "./project.js";
import { crossSection, mouthArea } from "./horn-math.js";
import { boxRadius, curvesOf } from "./oval.js";
import { triangulate } from "./horn-mesh.js";
import { buildAir, buildShell } from "./bodies.js";
import { edgeCheck, signedVolume, trianglesOf } from "./test-helpers.js";
import { hornStep } from "./export/step.js";
import { buildDXF, ALL_LAYERS } from "./export/dxf.js";
import { buildDatasheet } from "./export/pdf.js";
import { wallAdvice, materialOf } from "./wall-advice.js";

const RT = DESIGN_DEFAULTS.throatDiam / 2;
const engine = createGeometryEngine();
const solve = extra => engine({ ...DESIGN_DEFAULTS, hornShape: "box", ...extra }).values;
const T = 10;
const STAMP = { fileName: "t.step", date: "2026-12-03T12:00:00" };

describe("Querschnitt", () => {
  it("Throat ist der Kreis, Mund das Rechteck mit Eckradius; der Radius überschreitet nie die Halbachsen", () => {
    const { s } = solve({ boxCorner: 30 });
    const sections = crossSection(s, null, 200);
    // wie bei der ovalen Form: dieselbe Wölbung der ersten Wellenfront auf dem Kreis π·rt²
    const oval = engine({ ...DESIGN_DEFAULTS, hornShape: "oval" }).values.s;
    expect(sections[0].A).toBeCloseTo(crossSection(oval, null, 200)[0].A, 6);
    const { h, v } = curvesOf(s);
    for (let i = 0; i <= 100; i++) {
      const z = s.L * i / 100, [r] = boxRadius(s, z, h.r(z), v.r(z));
      expect(r).toBeLessThanOrEqual(Math.min(h.r(z), v.r(z)) + 1e-9);
    }
    const planar = 4 * s.xMouth * s.yMouth - (4 - Math.PI) * 30 ** 2;
    expect(mouthArea(s, 0)).toBeCloseTo(sections.at(-1).A, 6);
    expect(mouthArea(s, 0) / planar).toBeGreaterThanOrEqual(1);
  });

  it.each([["Standard", {}], ["größter Radius", { boxCorner: 5000 }], ["schmaler als hoch", { ovalHMouth: 90, ovalVMouth: 300, boxCorner: 40 }]])(
    "Eckradius am Mund mit der Steigung von innen, dahinter mit der Tangente verlängert (%s)", (_, extra) => {
      const { s } = solve(extra), { h, v } = curvesOf(s), L = s.L;
      // a, b hinter dem Mund mit der Tangente wie das Netz der Schale (oval-mesh.js)
      const ab = z => z <= L ? [h.r(z), v.r(z), h.slope(z), v.slope(z)] : [h.r(L) + h.slope(L) * (z - L), v.r(L) + v.slope(L) * (z - L), h.slope(L), v.slope(L)];
      const r = z => boxRadius(s, z, ...ab(z));
      const [rL, drL] = r(L);
      expect(rL).toBe(s.box.r);
      // Steigung am Mund = Differenzenquotient von innen (Schrittweite 1e-4 mm: Fehler ~ Krümmung · Schritt, weit unter 1e-3)
      const dz = 1e-4;
      expect(drL).toBeCloseTo((rL - r(L - dz)[0]) / dz, 3);
      // dahinter: Tangente, höchstens die kleinere Halbachse
      for (const e of [0.5, 5, 20, 40]) {
        const [a, b] = ab(L + e), [re, dre] = r(L + e);
        expect(re).toBeCloseTo(Math.min(rL + drL * e, a, b), 9);
        expect(re).toBeLessThanOrEqual(Math.min(a, b) + 1e-9);
        if (rL + drL * e <= Math.min(a, b)) expect(dre).toBe(drL);
      }
    });

  it("zu großer Radius wird auf die kleinere halbe Mundweite begrenzt", () => {
    const { s } = solve({ boxCorner: 5000 });
    expect(s.box.r).toBeCloseTo(Math.min(s.xMouth, s.yMouth), 9);
  });
});

describe.each([
  ["Standard", {}],
  ["scharfe Ecken am Mund", { boxCorner: 0 }],
  ["größter Radius", { boxCorner: 5000 }],
  ["schmaler als hoch", { ovalHMouth: 90, ovalVMouth: 300, boxCorner: 40 }],
  ["Konus", { ovalHFamily: "conic", ovalVFamily: "conic", boxCorner: 5 }],
])("Körper: %s", (_, extra) => {
  it("Luft und Schale geschlossen und gleichsinnig, auch mit Flansch und Rippen; STEP baut", () => {
    for (const [mode, flangeOn] of [["plane", false], ["wall", true], ["angle", false]]) {
      const g = solve({ ...extra, showWandstaerke: true, wandstaerke: T, ovalRimMode: mode, flangeOn, ribsOn: flangeOn });
      const air = buildAir(g.s, RT, null, null), shell = buildShell(g.s, RT, null, null, T, g.flange);
      expect(edgeCheck(trianglesOf(air))).toEqual({ open: 0, flipped: 0 });
      expect(signedVolume(trianglesOf(air))).toBeGreaterThan(0);
      if (!g.flange?.ribs) {
        expect(edgeCheck(trianglesOf(shell))).toEqual({ open: 0, flipped: 0 });
        expect(signedVolume(trianglesOf(shell))).toBeGreaterThan(0);
      }
      const design = { s: g.s, rt: RT, wall: T, flange: g.flange };
      expect(() => hornStep(design, STAMP)).not.toThrow();
      expect(() => hornStep({ s: g.s, rt: RT, wall: 0 }, STAMP)).not.toThrow();
    }
  });
});

describe("Maße", () => {
  const g = solve({ showWandstaerke: true, wandstaerke: T, boxCorner: 30 });

  it("Luftvolumen = Integral der ebenen Querschnitte", () => {
    const { h, v } = curvesOf(g.s), n = 2000;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const z = g.s.L * (i + 0.5) / n, a = h.r(z), b = v.r(z), [r] = boxRadius(g.s, z, a, b);
      sum += (4 * a * b - (4 - Math.PI) * r * r) * g.s.L / n;
    }
    expect(signedVolume(trianglesOf(buildAir(g.s, RT, null, null))) / sum).toBeCloseTo(1, 2);
  });

  it("Außenfläche liegt eine Wandstärke von der Innenfläche, auch an der Ecke", () => {
    const shell = buildShell(g.s, RT, null, null, T, null);
    const inner = shell.surfaces.filter(f => f.name.startsWith("inner.")).flatMap(f => f.grid.flat());
    const outer = shell.surfaces.filter(f => f.name.startsWith("outer.")).flatMap(triangulate).map(t => t[0])
      .filter(p => p[2] > 30 && p[2] < g.s.L - 30);
    for (const p of outer.filter((_, i) => i % Math.ceil(outer.length / 60) === 0)) {
      const d = Math.min(...inner.map(q => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])));
      expect(d).toBeGreaterThan(0.97 * T);
      expect(d).toBeLessThan(1.1 * T);   // Abstand zu Gitterpunkten statt zur Fläche: etwas über t
    }
  });

  it("DXF: Mund als vier Bögen in der Mundebene; PDF nennt den Eckradius; Wandstärke-Empfehlung rechnet", () => {
    const design = { s: g.s, rt: RT, L: g.s.L, wall: T };
    const mouth = buildDXF(design, ALL_LAYERS).split("\n0\n").filter(e => e.startsWith("ARC\n8\nMund\n"));
    expect(mouth).toHaveLength(4);
    expect(mouth[0]).toContain("30\n" + g.s.L.toFixed(6).slice(0, 3));
    expect(buildDatasheet(design, ALL_LAYERS, new Date("2026-12-03"), "de")).toContain("Eckradius am Mund");
    expect(wallAdvice({ s: g.s, profile: null, material: materialOf("pla", 3, 1250), K: 142000, tMM: T }).tMin).toBeGreaterThan(0);
  });
});
