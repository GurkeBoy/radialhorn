/**
 * Außenwand und Außendeckel der Schale mit rundem Throat bei dicker Wand (morph.js, wallFold), ohne OpenCascade: die Außenwand ist die Hüllkurve
 * des Netzes (contourRight, unabhängig gerechnet), auch wo die Parallele in eine Schlaufe liefe; der Deckel steigt außen in Kreisen um den Fokus.
 */
import { describe, it, expect } from "vitest";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { contourRight } from "../horn-mesh.js";
import { brepInput, brepUncovered } from "./export.js";
import { shellPlan } from "./morph.js";
import { flankGeometry } from "./seitenrippen.js";

const engine = createGeometryEngine();
const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, morphOn: true, ...p }; return brepInput(exportDesign(q, engine(q).values)); };
const THICK = { wandstaerke: 30, filletOn: true };

describe("runder Throat: Außenwand bei dicker Wand", () => {
  it.each([["Standard: glatt", {}, false], ["Wand 25: glatt", { wandstaerke: 25 }, false], ["Wand 30: Innenkante", THICK, true]])("%s, wie die Hüllkurve des Netzes", (_, o, folded) => {
    const d = design(o), sp = shellPlan(d);
    expect(!!sp.fold).toBe(folded);
    for (const [x, z] of contourRight(d.s, d.rt, d.wall, 40).pts.slice(1)) {
      let lo = sp.tauQ0, hi = sp.K;
      for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (sp.offAt(m)[1] < z) lo = m; else hi = m; }
      expect(Math.abs(sp.offAt(lo)[0] - x)).toBeLessThan(1e-3);   // Abtastung des Netzes
    }
  });

  it("die Innenkante ist eine Kante nach innen, Radius und Mittelpunkt der Rundung springen dort nicht", () => {
    const sp = shellPlan(design(THICK)), k = sp.K - 1, e = 1e-6, dirOf = (a, b) => { const A = sp.offAt(a), B = sp.offAt(b); return Math.atan2(B[0] - A[0], B[1] - A[1]); };
    expect(dirOf(k, k + e) - dirOf(k - e, k)).toBeGreaterThan(0.01);
    for (const v of [0, 0.3, 0.7, 1]) {
      const a = sp.mo.at(k - 1, 1 - 1e-9, v), b = sp.mo.at(k, 1e-9, v);
      expect(Math.hypot(...a.map((x, i) => x - b[i]))).toBeLessThan(1e-5);
    }
  });

  it("der Außendeckel steigt hinter dem Fokus in Kreisen um ihn", () => {
    const sp = shellPlan(design({ wandstaerke: 25 })), { secs, Fs } = sp.outer.round, i = secs.findIndex(s => s.part === "steigend");
    expect(sp.offAt(secs[i].a)[1]).toBeLessThan(sp.zF);
    for (const w of [0, 0.5, 1]) {
      const pts = [0, 0.4, 1].map(v => Fs[2][i](w, v)), rho = pts.map(q => Math.hypot(q[0], q[2] - sp.zF));
      for (const j of [1, 2]) { expect(rho[j]).toBeCloseTo(rho[0], 9); expect(pts[j][1]).toBe(pts[0][1]); }
      expect(pts[0][1]).toBeCloseTo(sp.hOut(sp.zF + rho[0]), 6);
    }
  });

  it("Wandrippen an solchen Wänden: abgedeckt, eine Seitenlängsrippe ist an der Innenkante gefaltet", () => {
    for (const o of [THICK, { wandstaerke: 25 }]) for (const flank of [false, true]) expect(brepUncovered(design({ ...o, wallRibsOn: true, wallRibLongOn: true, wallRibFlankLongOn: flank }))).toEqual([]);
    const G = flankGeometry(design({ ...THICK, wallRibsOn: true, wallRibFlankLongOn: true })), k = G.sp.K - 1, L = G.long[0], F = L.folds.find(F => F.edge);
    expect([F.te, F.t1 < k, F.t2 > k]).toEqual([k, true, true]);
    // beide Zeilen enden in derselben Kante X, Hs von der Außenwand
    for (const t of [F.t1, F.t2]) { const { P, N } = G.frame(t); expect(Math.hypot(P[0] + G.Hs * N[0] - F.X[0], P[1] + G.Hs * N[1] - F.X[1])).toBeLessThan(1e-9); }
  });
});
