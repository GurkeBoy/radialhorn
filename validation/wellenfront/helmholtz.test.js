// Helmholtz-Referenz für runde Hörner gegen bekannte Lösungen
import { describe, it, expect } from "vitest";
import { throatImpedance, meshFor, outgoing } from "./helmholtz.js";
import { radiationImpedance } from "../../src/simulation.js";

const c = 343, rho = 1.2;
const rel = (z, ref) => Math.hypot(z.re - ref.re, z.im - ref.im) / Math.hypot(ref.re, ref.im);
const solve = (wall, f, extra = {}) => throatImpedance({ wall, f, c, rho, mesh: meshFor({ wall, f, c, ...extra.size }), ...extra });

describe("Helmholtz-Referenz: Kontrolle an bekannten Lösungen", () => {
  it("auslaufende Kugelwellen: γ_0 und γ_1 wie geschlossen", () => {
    const k = 20, R = 0.3, x = k * R, [g0, g1] = outgoing(k, R, 1);
    expect(g0).toEqual([-1 / R, -k]);
    // h_1 ∝ e^{−jx}(1 + 1/(jx))/x  ⇒  h_1'/h_1 = −j − 1/x − (1/x)·1/(1 + jx)
    expect(g1[0]).toBeCloseTo(k * (-1 / x - 1 / (x * (1 + x * x))), 9);
    expect(g1[1]).toBeCloseTo(k * (-1 + 1 / (1 + x * x)), 9);
  });

  it("Rohr mit schallhartem Ende: Z = −j·ρc/S·cot(kL)", () => {
    const a = 0.02, L = 0.3;
    for (const f of [150, 900, 2200]) {
      const z = solve([[0, a], [L, a]], f, { rigidEnd: true });
      const ref = { re: 0, im: -rho * c / (Math.PI * a * a) / Math.tan(2 * Math.PI * f / c * L) };
      expect(rel(z, ref)).toBeLessThan(0.01);
    }
  });

  it("atmende Halbkugel auf der Schallwand: Z = ρc/S·jka/(1 + jka)", () => {
    const a = 0.05, S = 2 * Math.PI * a * a, wall = [[0, a], [0, 3 * a]];   // „Horn“ = ebene Wand von a bis 3a, Hals als Halbkugel
    for (const f of [200, 1100, 4000]) {
      const ka = 2 * Math.PI * f / c * a, n = 1 + ka * ka;
      const ref = { re: rho * c / S * ka * ka / n, im: rho * c / S * ka / n };
      expect(rel(solve(wall, f, { throatCap: true }), ref)).toBeLessThan(0.02);
    }
  });

  it("sehr kurzes weites Rohr in der Schallwand: nahe an der Strahlungsimpedanz des Kolbens", () => {
    const a = 0.1, L = 0.002, S = Math.PI * a * a;
    for (const f of [200, 600, 1500]) {
      // Leitung der Länge L mit der Kolbenimpedanz Zr am Ende: (Zr + j·Z0·tan kL) / (1 + j·Zr/Z0·tan kL)
      const k = 2 * Math.PI * f / c, zr = radiationImpedance(S, k, rho * c, "2pi"), z0 = rho * c / S, t = Math.tan(k * L);
      const nr = zr.re, ni = zr.im + z0 * t, dr = 1 - zr.im / z0 * t, di = zr.re / z0 * t, d = dr * dr + di * di;
      const ref = { re: (nr * dr + ni * di) / d, im: (ni * dr - nr * di) / d };
      expect(rel(solve([[0, a], [L, a]], f), ref)).toBeLessThan(0.02);
    }
  });
});
