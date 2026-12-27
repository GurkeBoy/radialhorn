/** Wandrippen aus den Formeln (Stufe "occ"): gekippte Querrippen über die Kante, die eine Seitenlängsrippe kreuzen. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe, it, expect } from "vitest";
import { deckGeometry } from "./wandrippen.js";
import { roundEnds, roundSides } from "./wandrippen-rundung.js";
import { flankGeometry } from "./seitenrippen.js";
import { CASES, design, itCases } from "./wandrippen-helfer.js";

const angles = (from, p = {}) => {
  const d = design({ ...CASES["Ring: gekippt, Seitenlängsrippe, ab z 50"], wallRibCrossFrom: from, wallRibCrossTo: from + 70, ...p }), G = deckGeometry(d), ends = roundEnds(d, G);
  return { ends, F: flankGeometry(d), sides: roundSides(d, G, ends) };
};

describe("Gekippter Ring an der Seitenlängsrippe", () => {
  it("an den Seitenflächen der Querrippe sind beide gleich hoch", () => {
    for (const from of [30, 46, 50, 54]) {
      const { ends, F, sides } = angles(from), L = F.long[0];
      expect(sides.joined.map(x => x.level), `z ${from}`).toEqual([true, true]);
      // Außenkante der Längsrippe, unabhängig abgetastet: Abstand des Punkts der Querrippe von ihr
      const outer = Array.from({ length: 200001 }, (_, i) => { const { P, N } = F.frame(L.a + (L.b - L.a) * i / 200000); return [P[0] + F.Hs * N[0], P[1] + F.Hs * N[1]]; });
      for (const X of ends) for (const vq of [-F.t / 2, F.t / 2]) {
        const sc = X.secs.find(s => s.wall), { P, N } = X.foot(0.5, vq), h = sc.hy(0.5, vq), q = [Math.abs(P[0] + h * N[0]), P[2] + h * N[2]];
        expect(outer.reduce((m, p) => Math.min(m, Math.hypot(p[0] - q[0], p[1] - q[1])), Infinity)).toBeLessThan(0.005);   // Abstand der Abtastung etwa 0,003 mm
        expect(Math.abs(h - F.Hs)).toBeLessThan(0.1);   // gemessen höchstens 0,073 mm (2026-12-27)
      }
    }
  });
  it("senkrechte Querrippen bleiben unverändert (sie stehen schräg zur Seitenwand)", () => {
    const { ends, F, sides } = angles(50, { wallRibNormal: false });
    expect(sides.joined.map(x => x.level)).toEqual([false, false]);
    for (const X of ends) expect(X.secs.find(s => s.wall).hy(0.5, 1)).toBe(F.Hs);
  });
  itCases(["Ring: gekippt, Seitenlängsrippe, ab z 50", "Ring: gekippt, Seitenlängsrippe, an deren Faltung", "Ring: Stoß auf der Knicklinie, 110°, Rippen 6 mm"]);
});
