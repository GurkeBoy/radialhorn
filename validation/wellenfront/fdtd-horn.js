// 3D-Referenz für ein Horn aus horn.js: Gitter (fdtd.js) und Lauf.
import { axisEdges, buildGrid, simulatePulse, simulatePulseGpu, impedanceFrom } from "./fdtd.js";
import { bothSides, downTo } from "../../src/wavefront/grid.js";

/**
 * Verzögerung einer Kugelwellenfront gegen ihre Mitte: Scheitel um radius / tan(angle) hinter der Halsebene, am Rand
 * radius·tan(angle/2) Weg mehr. Die Schnelle bleibt überall gleich groß und axial.
 */
export function sphericalDelay({ radius, angle }, c) {
  const apex = radius / Math.tan(angle * Math.PI / 180);
  return (x, y) => (Math.hypot(apex, Math.min(radius, Math.hypot(x, y))) - apex) / c;
}

/**
 * Gitter und Lauf: h = Zellgröße am Horn [m], far = Strecke bis zur absorbierenden Schicht [m], pml = deren Dicke in Zellen. throat = { radius, angle }:
 * Kugelwellenfront statt ebener (Halsradius [m], halber Austrittswinkel des Treibers [°]).
 * @returns {{ z: { re, im }[], cells, steps, seconds, raisedShare, tail }}  tail: Druck am Hals in den letzten 5 % der Zeit, bezogen auf den
 *   größten Wert – klingt das Horn beim Abbruch noch nach, sind die tiefen Frequenzen falsch
 */
export function hornImpedance(horn, freqs, air, options = {}) {
  const run = prepare(horn, air, options);
  return run.finish(simulatePulse(run.grid, run.pulse), freqs);
}

/** Wie hornImpedance, die Zeitschleife auf der Grafikkarte (simulatePulseGpu in fdtd.js). */
export async function hornImpedanceGpu(horn, freqs, air, options = {}) {
  const run = prepare(horn, air, options);
  return run.finish(await simulatePulseGpu(run.grid, run.pulse), freqs);
}

function prepare(horn, { c, rho }, { h = 0.008, margin = 0.1, far = 1, hMax = 0.03, pml = 20, duration = 0.04, fMax = 4000, throat, progress }) {
  const axis = size => axisEdges({ core: size + margin, h, far, hMax, pml });
  const axes = Object.fromEntries(Object.entries(horn.size).map(([key, size]) => [key, axis(size)]));
  if (horn.back > 0) axes.z = bothSides(axis(horn.back), axes.z);   // frei stehend: auch hinter dem Hals rechnen
  // Boden: schallharter Rand unter der Achse, ohne absorbierende Schicht
  if (horn.floor) axes.y = downTo(axisEdges({ core: horn.size.y + margin, h, far: horn.floor, hMax, pml: 0 }), horn.floor, axes.y);
  const t = performance.now();
  const grid = buildGrid({ top: horn.top, outer: horn.outer, axes, c });
  const peak = values => values.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
  return {
    grid,
    pulse: { c, rho, duration, fMax, delay: throat && sphericalDelay(throat, c), progress },
    finish: (record, freqs) => ({
      tail: peak(record.p.subarray(Math.floor(0.95 * record.p.length))) / peak(record.p),
      z: impedanceFrom(record, freqs, rho),
      cells: grid.nx * grid.ny * grid.nz, steps: record.p.length, seconds: (performance.now() - t) / 1000, raisedShare: grid.raisedShare,
    }),
  };
}
