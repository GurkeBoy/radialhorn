// Hexaedergitter (ein Viertel) für laplace3d.js: das runde Horn aus dem 2D-Meridiangitter, mit Außenraum. Alle anderen Formen: shapes.js.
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
