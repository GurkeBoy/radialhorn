// Rechtwinkliges Gitter mit angeschnittenen Wandzellen: eine angeschnittene Zelle zählt mit ihrem Luftanteil (Volumen und offene
// Flächen), keine Treppenstufen. Gemeinsam für den Laplace-Löser (laplace.js) und die 3D-Referenz der Studie (validation/wellenfront/fdtd.js).
// Gerechnet wird ein Viertel (x ≥ 0 seitlich, y ≥ 0 hoch, z Hornachse). Die Geometrie ist je Säule (x, z) beschrieben: Luft von der
// Mittelebene bis top(x, z) (innen: Horn und alles vor dem Mund; 0: keine, Infinity: ganz offen) und, nur frei stehend, wieder ab
// outer(x, z) (außen um den Hornkörper; ohne outer: keine). Dazwischen ist fest. Der Hals liegt in der Ebene z = 0.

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

/** Achse nach beiden Seiten von 0: behind (wie gradedEdges, nach hinten gespiegelt) und ahead. innerLow: Beginn des Rands hinten. */
export function bothSides(behind, ahead) {
  return { edges: [...behind.edges.slice(1).reverse().map(v => -v), ...ahead.edges], inner: ahead.inner, innerLow: -behind.inner };
}

const SUB = 6;   // Stützstellen je Richtung für die Luftanteile angeschnittener Zellen

/** [top, outer] an den Stützstellen (x, z) einer Säulenfläche; xs, zs sind die Stützstellen. */
const columns = (top, outer, xs, zs) => xs.flatMap(x => zs.map(z => [top(x, z), outer ? outer(x, z) : Infinity]));
const middle = (a, b) => Array.from({ length: SUB }, (_, i) => a + (b - a) * (i + 0.5) / SUB);
/** Anteil des Höhenbereichs [y0, y1] unter t. */
const below = (t, y0, y1) => t >= y1 ? 1 : t <= y0 ? 0 : (t - y0) / (y1 - y0);
/** Mittlerer Anteil des Höhenbereichs mit Luft innen (unter top) bzw. außen (über outer). */
const inner = (cols, y0, y1) => cols.reduce((sum, [t]) => sum + below(t, y0, y1), 0) / cols.length;
const around = (cols, y0, y1) => cols.reduce((sum, [, o]) => sum + 1 - below(o, y0, y1), 0) / cols.length;

/**
 * @param top, outer  (x, z) ⇒ Höhe (siehe oben)
 * @param axes        { x, y, z } je { edges, inner }; z darf hinter dem Hals beginnen, dann mit einer Kante genau bei 0
 * @returns Gitter: offene Flächen (je Zelle die linke, untere, hintere), Luftvolumen V je Zelle, Vin davon innen; k0: erste
 *   Zellschicht vor dem Hals, throat: offene Halsfläche je Zelle dieser Schicht (in Az der Schicht k0 enthalten)
 */
export function cutCellGrid({ top, outer, axes }) {
  const ex = axes.x.edges, ey = axes.y.edges, ez = axes.z.edges;
  const nx = ex.length - 1, ny = ey.length - 1, nz = ez.length - 1, n = nx * ny * nz;
  const k0 = ez.findIndex(e => Math.abs(e) < 1e-12);
  const Ax = new Float32Array(n), Ay = new Float32Array(n), Az = new Float32Array(n), V = new Float64Array(n), Vin = new Float64Array(n);
  const throat = new Float32Array(nx * ny);
  const diff = e => Array.from({ length: e.length - 1 }, (_, i) => e[i + 1] - e[i]);
  const dx = diff(ex), dy = diff(ey), dz = diff(ez);

  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      const xs = middle(ex[i], ex[i + 1]), zs = middle(ez[k], ez[k + 1]);
      const body = columns(top, outer, xs, zs);
      const left = i > 0 ? columns(top, outer, [ex[i]], zs) : null;
      // hintere Fläche; am Hals knapp vor der Ebene z = 0 und, wenn es dahinter weitergeht, knapp dahinter
      const back = columns(top, outer, xs, [k === k0 ? 1e-9 : ez[k]]);
      const behind = k === k0 && k > 0 ? columns(top, outer, xs, [-1e-9]) : null;
      const seam = behind && back.map(([, o], s) => [0, Math.max(o, behind[s][1])]);   // außen offen nur, wenn beide Seiten Luft haben
      for (let j = 0; j < ny; j++) {
        const m = (i * ny + j) * nz + k, y0 = ey[j], y1 = ey[j + 1];
        const volume = dx[i] * dy[j] * dz[k], within = inner(body, y0, y1);
        V[m] = (outer ? Math.min(1, within + around(body, y0, y1)) : within) * volume;
        Vin[m] = within * volume;
        if (left) Ax[m] = (outer ? Math.min(1, inner(left, y0, y1) + around(left, y0, y1)) : inner(left, y0, y1)) * dy[j] * dz[k];
        if (k === k0) {
          throat[i * ny + j] = inner(back, y0, y1) * dx[i] * dy[j];
          Az[m] = throat[i * ny + j] + (seam ? around(seam, y0, y1) * dx[i] * dy[j] : 0);
        } else {
          Az[m] = (outer ? Math.min(1, inner(back, y0, y1) + around(back, y0, y1)) : inner(back, y0, y1)) * dx[i] * dy[j];
        }
        if (j > 0) Ay[m] = body.reduce((a, [t, o]) => a + (t > y0 || o < y0 ? 1 : 0), 0) / body.length * dx[i] * dz[k];
      }
    }
  }

  // Flächen ohne Luft dahinter sind zu (am Hals zählt davor nur die Zelle vor der Ebene – dahinter sitzt der Kolben)
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    const m = (i * ny + j) * nz + k;
    if (i > 0 && !(V[m] > 0 && V[m - ny * nz] > 0)) Ax[m] = 0;
    if (j > 0 && !(V[m] > 0 && V[m - nz] > 0)) Ay[m] = 0;
    if (k !== k0 && k > 0 && !(V[m] > 0 && V[m - 1] > 0)) Az[m] = 0;
    if (k === k0) {
      if (!(V[m] > 0)) Az[m] = throat[i * ny + j] = 0;
      else if (k > 0 && !(V[m - 1] > 0)) Az[m] = throat[i * ny + j];
    }
  }
  return { nx, ny, nz, dx, dy, dz, Ax, Ay, Az, V, Vin, throat, k0, axes };
}
