// 3D-Referenz im Zeitbereich gegen bekannte Lösungen
import { describe, it, expect } from "vitest";
import { axisEdges, buildGrid } from "./fdtd.js";
import { hornImpedance } from "./fdtd-horn.js";
import { throatImpedance, meshFor } from "./helmholtz.js";

const AIR = { c: 343, rho: 1.2 };

describe("3D-Referenz im Zeitbereich", () => {
  it("Gitterachse: gleiche Schritte am Horn, dann gestreckt bis höchstens hMax, danach die absorbierende Schicht", () => {
    const { edges, inner } = axisEdges({ core: 0.1, h: 0.01, far: 0.2, hMax: 0.03, pml: 5 });
    const steps = edges.slice(1).map((e, i) => e - edges[i]);
    expect(steps.slice(0, 10).every(v => Math.abs(v - 0.01) < 1e-12)).toBe(true);
    expect(Math.max(...steps)).toBeLessThanOrEqual(0.03 + 1e-12);
    expect(inner).toBeGreaterThanOrEqual(0.3 - 1e-9);
    expect(edges.at(-1) - inner).toBeCloseTo(5 * steps.at(-1), 9);
  });

  it("angeschnittene Zellen: das Luftvolumen eines Zylinders stimmt auf 1 %", () => {
    const r = 0.037, length = 0.2;
    const axis = size => axisEdges({ core: size, h: 0.01, far: 0, hMax: 0.01, pml: 0 });
    const grid = buildGrid({ top: x => x < r ? Math.sqrt(r * r - x * x) : 0, axes: { x: axis(0.05), y: axis(0.05), z: axis(length) }, c: AIR.c });
    let volume = 0;
    for (const v of grid.invV) if (v > 0) volume += 1 / v;
    expect(volume / (Math.PI * r * r / 4 * length)).toBeCloseTo(1, 2);
  });

  // kleines rundes Horn gegen die unabhängige 2D-Rechnung im Frequenzbereich
  it("kleiner Konus in der Schallwand: Halsimpedanz wie die Helmholtz-Rechnung", () => {
    const r0 = 0.025, r1 = 0.07, length = 0.1;
    const radius = z => r0 + (r1 - r0) * z / length;
    const top = (x, z) => z >= length ? Infinity : x < radius(z) ? Math.sqrt(radius(z) ** 2 - x * x) : 0;
    const freqs = [600, 1000, 1600];
    const wave = hornImpedance({ top, size: { x: r1, y: r1, z: length } }, freqs, AIR, { h: 0.01, margin: 0.05, far: 0.2, duration: 0.02, fMax: 2500 });
    expect(wave.tail).toBeLessThan(1e-3);
    const wall = [[0, r0], [length, r1]];
    freqs.forEach((f, i) => {
      const ref = throatImpedance({ wall, f, c: AIR.c, rho: AIR.rho, mesh: meshFor({ wall, f, c: AIR.c }) });
      expect(Math.hypot(wave.z[i].re - ref.re, wave.z[i].im - ref.im) / Math.hypot(ref.re, ref.im)).toBeLessThan(0.04);
    });
  }, 120000);
});
