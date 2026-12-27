/** Faltung der Seitenrippen über hohler Wand (seitenrippen.js flankGeometry, morph.js curvAt) – ohne OpenCascade, Stufe "schnell". */
import { describe, it, expect } from "vitest";
import { design, CASES } from "./wandrippen-helfer.js";
import { flankGeometry } from "./seitenrippen.js";
import { deckGeometry } from "./wandrippen.js";
import { roundSides } from "./wandrippen-rundung.js";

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
  it("Rippe niedriger als der kleinste Krümmungsradius: keine Faltung", () => {
    const d = design(CASES["Seite: Rampen Bogen kurz und lang, Längsrippe mitten"]);
    const G2 = flankGeometry({ ...d, wallRibs: { ...d.wallRibs, flank: { ...d.wallRibs.flank, height: 7 } } });
    expect(G2.long[0].folds).toEqual([]);
  });
  it("Teilungen neben der Faltung liegen nicht am Rand eines Zylinders", () => {
    // er steht auf der Nennlage der Querrippe, auch wenn sie mit der Deckelrippe durchgeht und selbst daneben steht
    for (const n of ["Rund: durchgehend, Zylinder", "Rund: verbunden, Zylinder"]) {
      const d = design(CASES[n]), F = flankGeometry(d, roundSides(d, deckGeometry(d)).joined);
      for (const { folds } of F.long) for (const f of folds) for (const tau of [f.a0, f.a1, f.b1, f.b0]) for (const b of F.bosses) {
        const { P } = F.frame(tau), gap = Math.abs((P[0] - b.P[0]) * b.T[0] + (P[1] - b.P[1]) * b.T[1]) - b.R;
        expect(Math.abs(gap), `${n}, Zylinder ${b.cross}`).toBeGreaterThan(F.t / 4);
      }
    }
  });
});
