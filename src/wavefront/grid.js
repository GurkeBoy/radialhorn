// Rechtwinkliges Gitter mit angeschnittenen Wandzellen: eine angeschnittene Zelle zählt mit ihrem Luftanteil (Volumen und offene
// Flächen), keine Treppenstufen. Gemeinsam für den Laplace-Löser (laplace.js) und die 3D-Referenz der Studie (validation/wellenfront/fdtd.js).
// Gerechnet wird ein Viertel (x ≥ 0 seitlich, y ≥ 0 hoch, z Hornachse); die Geometrie ist je Säule beschrieben: top(x, z) = Höhe der
// Luft über der Mittelebene (0: fest, Infinity: offen).

/** Kanten einer Achse: am Anfang Schritt h0, wachsend bis h (bis core), danach wachsend bis hMax (bis end). */
export function gradedEdges({ h0, h, core, hMax, end, grow = 1.12 }) {
  const edges = [0];
  let step = h0 / grow;
  while (edges.at(-1) < end - 1e-9) {
    step = Math.min(step * grow, edges.at(-1) < core ? h : hMax);
    edges.push(edges.at(-1) + step);
  }
  return { edges, inner: edges.at(-1) };
}

const SUB = 6;   // Stützstellen je Richtung für die Luftanteile angeschnittener Zellen

/** Höhen top an den Stützstellen (x, z) einer Säulenfläche; xs, zs sind die Stützstellen. */
const heights = (top, xs, zs) => xs.flatMap(x => zs.map(z => top(x, z)));
const middle = (a, b) => Array.from({ length: SUB }, (_, i) => a + (b - a) * (i + 0.5) / SUB);
/** Mittlerer Luftanteil des Höhenbereichs [y0, y1] über die Stützstellen. */
const fill = (tops, y0, y1) => tops.reduce((sum, t) => sum + (t >= y1 ? 1 : t <= y0 ? 0 : (t - y0) / (y1 - y0)), 0) / tops.length;

/**
 * @param top   (x, z) ⇒ Lufthöhe
 * @param axes  { x, y, z } je { edges, inner }
 * @returns Gitter mit offenen Flächen (je Zelle die linke, untere, hintere) und Luftvolumen je Zelle
 */
export function cutCellGrid({ top, axes }) {
  const ex = axes.x.edges, ey = axes.y.edges, ez = axes.z.edges;
  const nx = ex.length - 1, ny = ey.length - 1, nz = ez.length - 1, n = nx * ny * nz;
  const Ax = new Float32Array(n), Ay = new Float32Array(n), Az = new Float32Array(n), V = new Float64Array(n);
  const diff = e => Array.from({ length: e.length - 1 }, (_, i) => e[i + 1] - e[i]);
  const dx = diff(ex), dy = diff(ey), dz = diff(ez);

  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      const xs = middle(ex[i], ex[i + 1]), zs = middle(ez[k], ez[k + 1]);
      const body = heights(top, xs, zs);
      const left = i > 0 ? heights(top, [ex[i]], zs) : null;
      const back = heights(top, xs, [k > 0 ? ez[k] : 1e-9]);       // am Hals knapp vor der Ebene z = 0
      for (let j = 0; j < ny; j++) {
        const m = (i * ny + j) * nz + k, y0 = ey[j], y1 = ey[j + 1];
        V[m] = fill(body, y0, y1) * dx[i] * dy[j] * dz[k];
        if (left) Ax[m] = fill(left, y0, y1) * dy[j] * dz[k];
        Az[m] = fill(back, y0, y1) * dx[i] * dy[j];
        if (j > 0) Ay[m] = body.reduce((a, t) => a + (t > y0 ? 1 : 0), 0) / body.length * dx[i] * dz[k];
      }
    }
  }

  // Flächen ohne Luft dahinter sind zu
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    const m = (i * ny + j) * nz + k;
    if (i > 0 && !(V[m] > 0 && V[m - ny * nz] > 0)) Ax[m] = 0;
    if (j > 0 && !(V[m] > 0 && V[m - nz] > 0)) Ay[m] = 0;
    if (k > 0 && !(V[m] > 0 && V[m - 1] > 0)) Az[m] = 0;
    if (k === 0 && !(V[m] > 0)) Az[m] = 0;
  }
  return { nx, ny, nz, dx, dy, dz, Ax, Ay, Az, V, axes };
}
