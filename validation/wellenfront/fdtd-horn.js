// 3D-Referenz für ein Horn aus horn.js: Gitter (fdtd.js) und Lauf.
import { axisEdges, buildGrid, simulatePulse, impedanceFrom } from "./fdtd.js";

/**
 * Gitter und Lauf: h = Zellgröße am Horn [m], far = Strecke bis zur absorbierenden Schicht [m].
 * @returns {{ z: { re, im }[], cells, steps, seconds, raisedShare, tail }}  tail: Druck am Hals in den letzten 5 % der Zeit, bezogen auf den
 *   größten Wert – klingt das Horn beim Abbruch noch nach, sind die tiefen Frequenzen falsch
 */
export function hornImpedance(horn, freqs, { c, rho }, { h = 0.008, margin = 0.1, far = 1, hMax = 0.03, duration = 0.04, fMax = 4000 } = {}) {
  const axes = Object.fromEntries(Object.entries(horn.size).map(([key, size]) => [key, axisEdges({ core: size + margin, h, far, hMax })]));
  const t = performance.now();
  const grid = buildGrid({ top: horn.top, axes, c });
  const record = simulatePulse(grid, { c, rho, duration, fMax });
  const peak = values => values.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
  return {
    tail: peak(record.p.subarray(Math.floor(0.95 * record.p.length))) / peak(record.p),
    z: impedanceFrom(record, freqs, rho),
    cells: grid.nx * grid.ny * grid.nz, steps: record.p.length, seconds: (performance.now() - t) / 1000, raisedShare: grid.raisedShare,
  };
}
