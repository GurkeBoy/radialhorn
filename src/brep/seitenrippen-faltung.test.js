/** Faltung der Seitenrippen über hohler Wand (seitenrippen.js flankGeometry, morph.js curvAt) – ohne OpenCascade, Stufe "schnell". */
import { describe, it, expect } from "vitest";
import { design, CASES } from "./wandrippen-helfer.js";
import { flankGeometry } from "./seitenrippen.js";
import { deckGeometry } from "./wandrippen.js";
import { roundSides } from "./wandrippen-rundung.js";

// Steigung entlang der Außenkante [Grad]; ab der Teilung bei a0 beginnt sie bei null und springt nirgends (bis 2026-12-28 dort ein Knick von 2 bis 5°)
const slope = (R, a, b) => { const p = R.O(a), q = R.O(b); return Math.atan2(R.yc(b) - R.yc(a), Math.hypot(q[0] - p[0], q[1] - p[1])) * 180 / Math.PI; };
const smooth = (R, a0) => {
  let prev = 0;
  for (let i = 0; i <= 1000; i++) { const a = a0 + 0.4 * i / 1000, s = slope(R, a, a + 1e-5); expect(Math.abs(s - prev)).toBeLessThan(0.15); prev = s; }
  expect(Math.abs(prev)).toBeGreaterThan(1);   // schwenkt überhaupt
};

describe("Seitenrippen: Faltung über hohler Wand", () => {
  const G = flankGeometry(design(CASES["Seite: Rampen Bogen kurz und lang, Längsrippe mitten"])), L = G.long[0], O = tau => { const { P, N } = G.frame(tau); return [P[0] + G.Hs * N[0], P[1] + G.Hs * N[1]]; };
  it("Krümmung aus der Formel = Drehung der Tangente je Bogenlänge", () => {
    for (const tau of [0.5, 0.9, 0.97, 0.99, 0.999]) {
      const h = 1e-5, A = G.frame(tau - h), B = G.frame(tau + h), ds = Math.hypot(...G.sp.wallAt(tau + h).map((x, k) => x - G.sp.wallAt(tau - h)[k]));
      const turn = Math.atan2(A.T[0] * B.T[1] - A.T[1] * B.T[0], A.T[0] * B.T[0] + A.T[1] * B.T[1]);
      expect(G.sp.curvAt(tau)).toBeCloseTo(-turn / ds, 6);
    }
  });
  it("Standardhorn: eine Faltung am Ende der Traktrix, Zeilen bei τ1 und τ2 enden in X", () => {
    expect(L.folds).toHaveLength(1);
    const [F] = L.folds;
    expect(G.rho(F.tc)).toBeCloseTo(G.Hs, 9);
    expect(F.te).toBe(1);   // Stückgrenze: dahinter die gerade Wand
    expect(F.t1 < F.tc && F.te < F.t2).toBe(true);
    for (const tau of [F.t1, F.t2]) expect(Math.hypot(O(tau)[0] - F.X[0], O(tau)[1] - F.X[1])).toBeLessThan(1e-9);
  });
  it.each([[8, true], [12, true], [8, false], [12, false]])("dünne Wand %i mm ohne Faltung (runder Throat: %s): eine Teilung am Ende der Traktrix, kein Streifen", (wandstaerke, morphOn) => {
    // bis 2026-12-27 knickte die Rippe 0,1 bis 0,3 mm davor ein zweites Mal
    const g = flankGeometry(design({ ...CASES["Seite: Kreuzung über der Faltung"], morphOn, morphLength: 200, wandstaerke, wallRibFlankCrossOn: false, wallRibFlankLongCount: 5 }));
    for (const R of g.long) {
      expect(R.folds).toHaveLength(0);
      const pos = R.cuts.filter(x => x < 1.5).map(x => R.O(x));
      expect(R.cuts).toContain(1);
      for (let i = 1; i < pos.length; i++) expect(Math.hypot(pos[i][0] - pos[i - 1][0], pos[i][1] - pos[i - 1][1])).toBeGreaterThan(2);
      // nahe ihrer Bahn f·Y (Regressionsgrenze, gemessen 0,31 mm bei fünf Rippen), davor waagerecht, dahinter ohne Knick
      for (let i = 0; i <= 400; i++) { const tau = 0.8 + 0.4 * i / 400; expect(Math.abs(R.yc(tau) - R.f * g.Y(tau))).toBeLessThan(0.35); }
      expect(Math.abs(R.yc(1) - R.yc(0.9))).toBeLessThan(1e-9);
      if (R.f) smooth(R, 1);
    }
  });
  it("die Rippe schwenkt hinter der Teilung der Wand ohne Knick auf ihre Bahn f·Y", () => {
    // bis 2026-12-27 lag sie dahinter bis 0,27 mm daneben und knickte auf 7,3° und zurück auf 3,5°
    for (const count of [2, 5]) for (const morphOn of [false, true]) {
      const g = flankGeometry(design({ ...CASES["Seite: Kreuzung über der Faltung"], morphOn, morphLength: 200, wallRibFlankCrossOn: false, wallRibFlankLongCount: count })), R = g.long.at(-1), [F] = R.folds;
      smooth(R, F.t2);
      expect(Math.abs(slope(R, F.a1, F.t1))).toBeLessThan(1e-6);
      // neben der Bahn: so weit holt sie die Steigung nach (Regressionsgrenze, gemessen 0,33 mm bei fünf Rippen)
      for (let i = 0; i <= 200; i++) { const tau = F.a0 + (F.b0 - F.a0) * i / 200; expect(Math.abs(R.yc(tau) - R.f * g.Y(tau))).toBeLessThan(0.35); }
      // die Trennlinie läuft durch die Teilung der Wand
      for (const dy of [-g.t / 2, g.t / 2]) {
        const y = R.f * F.Yx + dy, on = morphOn && y > g.sp.mo.at(1, F.te - 1, 0)[1], low = F.low(dy), u = [F.X[0] - low[0], F.X[1] - low[1]];
        // auf der Rundung: die Zeile der Teilung, auf die Höhe y halbiert
        let W = g.frame(F.te).P;
        if (on) { let a = 0, b = 1; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (g.sp.mo.at(1, F.te - 1, m)[1] < y) a = m; else b = m; } const q = g.sp.mo.at(1, F.te - 1, a); W = [q[0], q[2]]; }
        expect(Math.abs((W[0] - low[0]) * u[1] - (W[1] - low[1]) * u[0]) / Math.hypot(...u)).toBeLessThan(1e-9);
      }
    }
  });
  it("Rippe niedriger als der kleinste Krümmungsradius: keine Faltung", () => {
    const d = design(CASES["Seite: Rampen Bogen kurz und lang, Längsrippe mitten"]);
    const G2 = flankGeometry({ ...d, wallRibs: { ...d.wallRibs, flank: { ...d.wallRibs.flank, height: 7 } } });
    expect(G2.long[0].folds).toEqual([]);
  });
  it("Teilungen neben der Faltung liegen nicht am Rand eines Zylinders", () => {
    // er steht auf der Nennlage der Querrippe, auch wenn sie mit der Deckelrippe durchgeht und selbst daneben steht
    for (const n of ["Rund: durchgehend, Zylinder", "Rund: verbunden, Zylinder"]) {
      const d = design(CASES[n]), F = flankGeometry(d, roundSides(d, deckGeometry(d)).joined);
      for (const { folds } of F.long) for (const f of folds) for (const tau of [f.a0, f.a1, f.b0]) for (const b of F.bosses) {
        const { P } = F.frame(tau), gap = Math.abs((P[0] - b.P[0]) * b.T[0] + (P[1] - b.P[1]) * b.T[1]) - b.R;
        expect(Math.abs(gap), `${n}, Zylinder ${b.cross}`).toBeGreaterThan(F.t / 4);
      }
    }
  });
});
