// Hexaedergitter (ein Viertel) für laplace3d.js: rundes Horn und rechteckiges Radialhorn, jeweils mit Außenraum.
import { airRows } from "../../src/horn-mesh.js";
import { heightPosition } from "../../src/horn-math.js";
import { hornGrid } from "./laplace.js";
import { blockMesh } from "./laplace3d.js";

/**
 * Rundes Horn: das Meridiangitter aus laplace.js (dasselbe wie in 2D), um die Achse gedreht. Quer wird das Quadrat (u, v) auf den
 * Viertelkreis abgebildet (Radius max(u, v), Winkel nach dem Verhältnis) – damit läuft der runde Fall durch denselben Code wie der eckige.
 * @returns { mesh, mouth, far, solidAngle }  mouth: Station der Mundfläche; far, solidAngle: Außenrand für endRadius
 */
export function roundMesh({ wall, nx = 120, n = 17, outside = 8, nOut = 50 }) {
  const { P, cols } = hornGrid({ wall, nx, ny: n, outside, nOut, grading: 3 });
  const mesh = blockMesh({
    ns: cols, nu: n, nv: n,
    node: (i, j, k) => {
      const m = Math.max(j, k), at = 2 * (i * n + m);
      const phi = m === 0 ? 0 : (j >= k ? k / j : 2 - j / k) * Math.PI / 4;
      return [P[at], P[at + 1] * Math.cos(phi), P[at + 1] * Math.sin(phi)];
    },
  });
  return { mesh, mouth: nx - 1, far: outside * wall.at(-1)[1], solidAngle: 2 * Math.PI };
}

/** Punkt bei Anteil f der Bogenlänge eines Polygonzugs. */
function along(points, length, f) {
  const d = f * length.at(-1);
  let i = 1;
  while (i < points.length - 1 && length[i] < d) i++;
  const t = length[i] > length[i - 1] ? (d - length[i - 1]) / (length[i] - length[i - 1]) : 0;
  return points[i - 1].map((v, c) => v + t * (points[i][c] - v));
}

const lengths = points => {
  const s = [0];
  for (let i = 1; i < points.length; i++) s.push(s[i - 1] + Math.hypot(...points[i].map((v, c) => v - points[i - 1][c])));
  return s;
};

/**
 * Radialhorn mit rechteckigem Querschnitt, freistehend (ohne Raumecke): im Horn die Zeilen des Luftkanals der App (airRows),
 * quer über die Breite nach Bogenlänge, in der Höhe nach der Höhenregel der App. Außen von der Mundfläche zu einer Kugelfläche
 * um die Achse in Höhe der Mundecken; die Ränder der Mundfläche laufen dabei als Schallwand nach außen – ein flacher Kegel mit dem
 * halben Winkel baffle [°] (86°: fast eben). Eben (90°) geht nicht: die Mundmitte ragt vor die Ecken, die Elemente am Deckelrand würden umklappen.
 * @returns { mesh, mouth, far, solidAngle }
 */
export function radialMesh({ s, rt, profile, fillet = null, nx = 120, nu = 25, nv = 11, outside = 8, nOut = 50, grading = 3, baffle = 86 }) {
  // rechte Hälfte jeder Zeile als [seitlich, axial], nu Punkte nach Bogenlänge
  const rows = airRows(s, rt, profile, fillet).map(row => {
    const plan = row.map(([x, , z]) => [x, z]), len = lengths(plan);
    return Array.from({ length: nu }, (_, j) => along(plan, len, 0.5 + 0.5 * j / (nu - 1)));
  });
  // Zeilen gleichmäßig verteilen: Abstand zweier Zeilen = mittlere Verschiebung ihrer Punkte
  const pos = [0];
  for (let i = 1; i < rows.length; i++) pos.push(pos[i - 1] + rows[i].reduce((a, p, j) => a + Math.hypot(p[0] - rows[i - 1][j][0], p[1] - rows[i - 1][j][1]), 0) / nu);
  const flat = rows.map(row => row.flat());
  const stations = Array.from({ length: nx }, (_, i) => {
    const f = along(flat.map((row, r) => [pos[r], ...row]), pos, i / (nx - 1));
    return Array.from({ length: nu }, (_, j) => [f[1 + 2 * j], f[2 + 2 * j]]);
  });

  const mouthRow = stations.at(-1), cz = mouthRow.at(-1)[1];
  const size = Math.max(mouthRow.at(-1)[0], profile(heightPosition(s, mouthRow.at(-1)[0], cz)));
  const R = outside * size;
  const inHorn = (i, j, k) => {
    const [x, z] = stations[i][j];
    return [z, x, k / (nv - 1) * profile(heightPosition(s, x, z))];
  };
  const mesh = blockMesh({
    ns: nx + nOut, nu, nv,
    node: (i, j, k) => {
      if (i < nx) return inHorn(i, j, k);
      const inner = inHorn(nx - 1, j, k), u = j / (nu - 1), v = k / (nv - 1), m = Math.max(u, v);
      const theta = m * baffle * Math.PI / 180, phi = m === 0 ? 0 : (u >= v ? v / u : 2 - u / v) * Math.PI / 4;
      const outer = [cz + R * Math.cos(theta), R * Math.sin(theta) * Math.cos(phi), R * Math.sin(theta) * Math.sin(phi)];
      const t = (i - nx + 1) / nOut, g = Math.expm1(grading * t) / Math.expm1(grading);
      return inner.map((p, d) => p + g * (outer[d] - p));
    },
  });
  return { mesh, mouth: nx - 1, far: R, solidAngle: 2 * Math.PI * (1 - Math.cos(baffle * Math.PI / 180)) };
}
