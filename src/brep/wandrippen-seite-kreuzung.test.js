/**
 * Seitenrippen (Stufe "occ"): Kreuzungen ohne Zylinder, nur die Rippen ohne Horn. Die Außenseite der Querrippe ist an die Längsrippe angeglichen, die
 * Längsrippe endet an ihren Seitenflächen (matched in seitenrippen.js): Stücke berühren sich nur, vereint ein Körper ohne Verlust, keine schmale Fläche.
 * Vorher verlor OpenCascade je nach Lage Stücke (bis 6 %) oder ließ über der Faltung der Längsrippe eine in sich gefaltete Fläche stehen.
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { createKit } from "./kern.js";
import { deckGeometry } from "./wandrippen.js";
import { roundEnds, roundSides } from "./wandrippen-rundung.js";
import { flankGeometry, flankRibSolids } from "./seitenrippen.js";
import { CASES, design } from "./wandrippen-helfer.js";

const at = (name, from) => design({ ...CASES[name], wallRibFlankCrossFrom: from, wallRibFlankCrossTo: from + 120 });
const ROUND = "Rund: Seitenrippen stumpf, Kreuzung ohne Zylinder", SHARP = "Seite: Kreuzung über der Faltung";

describe("Seitenrippen: Kreuzungen ohne Zylinder", () => {
  it("an den Seitenflächen so hoch wie die Längsrippe, in der Mitte wie eingestellt; die Teilungen der Längsrippe lassen keinen schmalen Streifen", () => {
    for (const from of [22, 26, 30, 34, 38, 46, 50]) {
      const G = flankGeometry(at(ROUND, from)), { Hs, t, frame } = G, L = G.long[0], F = L.folds[0];
      const outer = tau => { const { P, N } = frame(tau); return [P[0] + Hs * N[0], P[1] + Hs * N[1]]; }, rel = (c, p) => [c.T, c.N].map(d => (p[0] - c.P[0]) * d[0] + (p[1] - c.P[1]) * d[1]);
      for (const c of G.cross) {
        expect(c.meets).toBe(true);
        expect(c.top(0)).toBe(Hs);
        // unabhängig: Außenkante der Längsrippe dicht abgetastet, ohne die Schleife der Faltung
        for (const q of [-t / 2, t / 2]) {
          let best = null;
          for (let i = 0; i <= 200000; i++) { const tau = L.a + (L.b - L.a) * i / 200000; if (tau > F.t1 && tau < F.t2) continue; const [x, h] = rel(c, outer(tau)); if (h > 0 && h < 3 * Hs && (!best || Math.abs(x - q) < best.d)) best = { d: Math.abs(x - q), h }; }
          expect(Math.abs(c.top(q) - best.h)).toBeLessThan(2e-3);
        }
        for (const tau of [F.a0, F.a1, F.b1, F.b0]) { const x = Math.abs(rel(c, outer(tau))[0]); if (Math.hypot(...rel(c, frame(tau).P)) < 4 * Hs) expect(x <= t / 4 + 1e-3 || x >= t - 1e-3).toBe(true); }
      }
    }
  });

  it.each([[ROUND, 22], [ROUND, 30], [ROUND, 38], [ROUND, 46], [SHARP, 30], [SHARP, 38]])("%s, erste Querrippe bei z %i", async (name, from) => {
    const d = at(name, from), kit = createKit(await initOC()), D = deckGeometry(d), { solids } = flankRibSolids(kit, d, roundSides(d, D, roundEnds(d, D)));
    const cross = solids.slice(0, 3), long = solids.slice(3), sum = l => l.reduce((a, s) => a + kit.volumeOf(s), 0);
    expect(long.length).toBe(4);
    const fused = kit.fuseConnected([...cross, ...long]);
    expect(fused.length).toBe(1);
    expect(Math.abs(sum(fused) / sum(solids) - 1)).toBeLessThan(1e-5);
  });
});
