// Hörner für die 3D-Referenz (fdtd.js): Lufthöhe je Säule (x, z) in m und ein dazu passendes Gitter.
import { wallPoint, heightPosition } from "../../src/horn-math.js";
import { axisEdges, buildGrid, simulatePulse, impedanceFrom } from "./fdtd.js";

/** Wandlage X(z) [mm] vom Hals bis zur Mundkante als Tabelle. */
function wallTable(s, profile, samples = 2000) {
  const z = [0], x = [wallPoint(s, profile, 0).xWall];
  for (let i = 1; i <= samples; i++) {
    const zi = s.zMouth * i / samples;
    z.push(zi);
    x.push(wallPoint(s, profile, zi).xWall);
  }
  return zi => {
    if (zi >= s.zMouth) return x.at(-1);
    const f = Math.max(0, zi) / s.zMouth * samples, i = Math.floor(f);
    return x[i] + (f - i) * (x[i + 1] - x[i]);
  };
}

/** Rundes Horn mit ebener Schallwand in der Mundebene. */
export function roundHorn(s, rt) {
  const wall = wallTable(s, () => rt);
  const mouth = wall(s.zMouth), zEnd = s.zMouth / 1000;
  const top = (x, z) => {
    if (z >= zEnd) return Infinity;
    const r = wall(z * 1000) / 1000;
    return x < r ? Math.sqrt(r * r - x * x) : 0;
  };
  return { top, size: { x: mouth / 1000, y: mouth / 1000, z: zEnd } };
}

/**
 * Radialhorn ohne Raumecke. Schallwand: seitlich neben dem Horn die Ebene durch die Mundecken, über und unter dem Horn folgt sie
 * dem Mundbogen (Deckel und Boden ragen so weit vor wie im Entwurf).
 */
export function radialHorn(s, profile) {
  const wall = wallTable(s, profile);
  const xm = wall(s.zMouth);
  const front = x => x < xm ? (s.zFocus + Math.sqrt(s.arcR ** 2 - x ** 2)) : s.zMouth;     // mm
  const height = (x, z) => profile(heightPosition(s, x, z));
  const top = (xM, zM) => {
    const x = xM * 1000, z = zM * 1000;
    if (z >= front(x)) return Infinity;
    return x < wall(z) ? height(x, z) / 1000 : 0;
  };
  return { top, size: { x: xm / 1000, y: height(0, s.zApex) / 1000, z: s.zApex / 1000 } };
}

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
