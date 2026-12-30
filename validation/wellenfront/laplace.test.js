// Laplace-Wellenfronten gegen exakte Fälle
import { describe, it, expect } from "vitest";
import { solveLaplace, frontAt, frontCurve, energyCurve, volumeBelow } from "./laplace.js";

const axi = (x, y) => 2 * Math.PI * y;

describe("Laplace-Wellenfronten: Kontrolle an exakten Fällen", () => {
  it("Zylinder: ebene Fronten, Fläche und Leitwert exakt", () => {
    const sol = solveLaplace({ wall: [[0, 2], [10, 2]], weight: axi, nx: 60, ny: 16 });
    expect(sol.Q).toBeCloseTo(Math.PI * 4 / 10, 6);
    const front = frontAt(sol, 0.3);
    expect(front.x).toBeCloseTo(3, 6);
    expect(front.S).toBeCloseTo(Math.PI * 4, 6);
  });

  // Konus zwischen zwei Kugelkappen um die Spitze: φ ∝ 1/r, Fronten sind Kugelkappen mit S = 2π·r²(1 − cos θ)
  const th = 35 * Math.PI / 180, h0 = 10, r0 = h0 / Math.sin(th), r1 = 6 * r0, apex = -r0 * Math.cos(th);
  const area = r => 2 * Math.PI * r * r * (1 - Math.cos(th));
  const wall = Array.from({ length: 2 }, (_, i) => { const r = i ? r1 : r0; return [apex + r * Math.cos(th), r * Math.sin(th)]; });
  const sol = solveLaplace({ wall, weight: axi, nx: 220, ny: 24, throatCap: true });

  it("Konus: Leitwert und Fronten wie analytisch", () => {
    expect(sol.Q / (2 * Math.PI * (1 - Math.cos(th)) / (1 / r0 - 1 / r1))).toBeCloseTo(1, 2);
    for (const { x, S } of [0.2, 0.5, 0.8, 0.95].map(v => frontAt(sol, v))) expect(S / area(x - apex)).toBeCloseTo(1, 2);
    expect(volumeBelow(sol, 1) / (2 * Math.PI * (1 - Math.cos(th)) * (r1 ** 3 - r0 ** 3) / 3)).toBeCloseTo(1, 2);
  });

  it("Konus: beide Flächenkurven stimmen mit der Kugelwelle überein", () => {
    for (const [curve, radius] of [[frontCurve(sol, 100), x => x - apex], [energyCurve(sol, 100), x => r0 + x]]) {
      for (let i = 3; i < curve.x.length - 3; i++) expect(Math.abs(curve.S[i] / area(radius(curve.x[i])) - 1)).toBeLessThan(0.02);
    }
  });

  it("Außenraum: die Front durch die Mundkante liegt vor dem Mundende, das Potential steigt längs der Achse", () => {
    const open = solveLaplace({ wall, weight: axi, nx: 100, ny: 20, outside: 8, nOut: 40 });
    expect(open.rim).toBeGreaterThan(0);
    expect(open.rim).toBeLessThan(1);
    for (let i = 1; i < open.cols; i++) expect(open.phi[i * open.ny]).toBeGreaterThan(open.phi[(i - 1) * open.ny]);
  });
});
