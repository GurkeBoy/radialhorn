// Wellenfronten als Flächen gleichen Potentials: Laplace-Gleichung auf dem rechtwinkligen Gitter (grid.js) – kein angepasstes Netz,
// das sich falten könnte, und dieselbe Schallwand wie in der 3D-Referenz der Studie. φ = 0 am Hals (Ebene z = 0), φ = 1 jenseits der
// Halbkugel mit dem Radius far um (0, 0, centre), mit Boden um den Punkt darunter. Gerechnet wird ein Viertel (mit Boden eine
// Hälfte); Q und Volumen gelten für das ganze Horn. Längen in der
// Einheit von top. Rein funktional.
import { cutCellGrid, gradedEdges, bothSides, downTo } from "./grid.js";

/** Vorkonditionierte konjugierte Gradienten für das Sieben-Punkte-Gitter (unvollständige Cholesky-Zerlegung ohne Zusatzeinträge). */
function pcg({ n, sx, sy, diag, gx, gy, gz }, b, tol = 1e-8, maxIt = 3000) {
  const pivot = new Float64Array(n), x = new Float64Array(n), r = Float64Array.from(b), z = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n);
  // gx[m]: Leitwert zur Zelle m − sx (entsprechend gy zu m − sy, gz zu m − 1)
  for (let m = 0; m < n; m++) {
    if (!(diag[m] > 0)) continue;
    let d = diag[m];
    if (gx[m]) d -= gx[m] * (gx[m] + 0.97 * ((gy[m - sx + sy] ?? 0) + (gz[m - sx + 1] ?? 0))) / pivot[m - sx];
    if (gy[m]) d -= gy[m] * (gy[m] + 0.97 * ((gx[m - sy + sx] ?? 0) + (gz[m - sy + 1] ?? 0))) / pivot[m - sy];
    if (gz[m]) d -= gz[m] * (gz[m] + 0.97 * ((gx[m - 1 + sx] ?? 0) + (gy[m - 1 + sy] ?? 0))) / pivot[m - 1];
    pivot[m] = d > 0.1 * diag[m] ? d : diag[m];
  }
  const precondition = () => {
    for (let m = 0; m < n; m++) {
      if (!pivot[m]) continue;
      let s = r[m];
      if (gx[m]) s += gx[m] * z[m - sx];
      if (gy[m]) s += gy[m] * z[m - sy];
      if (gz[m]) s += gz[m] * z[m - 1];
      z[m] = s / pivot[m];
    }
    for (let m = n - 1; m >= 0; m--) {
      if (!pivot[m]) continue;
      let s = 0;
      if (m + sx < n && gx[m + sx]) s += gx[m + sx] * z[m + sx];
      if (m + sy < n && gy[m + sy]) s += gy[m + sy] * z[m + sy];
      if (m + 1 < n && gz[m + 1]) s += gz[m + 1] * z[m + 1];
      z[m] += s / pivot[m];
    }
  };
  const multiply = () => {
    for (let m = 0; m < n; m++) q[m] = diag[m] * p[m];
    for (let m = 0; m < n; m++) {
      if (gx[m]) { q[m] -= gx[m] * p[m - sx]; q[m - sx] -= gx[m] * p[m]; }
      if (gy[m]) { q[m] -= gy[m] * p[m - sy]; q[m - sy] -= gy[m] * p[m]; }
      if (gz[m]) { q[m] -= gz[m] * p[m - 1]; q[m - 1] -= gz[m] * p[m]; }
    }
  };
  const dot = (a, c) => { let s = 0; for (let m = 0; m < n; m++) s += a[m] * c[m]; return s; };
  const norm = Math.sqrt(dot(b, b)) || 1;
  precondition();
  p.set(z);
  let rz = dot(r, z);
  for (let it = 1; it <= maxIt; it++) {
    multiply();
    const alpha = rz / dot(p, q);
    for (let m = 0; m < n; m++) { x[m] += alpha * p[m]; r[m] -= alpha * q[m]; }
    if (Math.sqrt(dot(r, r)) < tol * norm) return { x, iterations: it };
    precondition();
    const next = dot(r, z), beta = next / rz;
    rz = next;
    for (let m = 0; m < n; m++) p[m] = z[m] + beta * p[m];
  }
  throw new Error("Keine Konvergenz");
}

/**
 * @param top, outer  (x, z) ⇒ Höhe (grid.js)
 * @param axes  { x, y, z } je { edges, inner } (gradedEdges)
 * @returns {{ phi, Q, V, grid, centres, iterations }}  Q: Leitwert des ganzen Horns
 */
export function solveLaplaceGrid({ top, outer, axes, centre, far }) {
  const grid = cutCellGrid({ top, outer, axes });
  const { nx, ny, nz, dx, dy, dz, Ax, Ay, Az, V, k0 } = grid, n = nx * ny * nz, sx = ny * nz, sy = nz;
  const centres = Object.fromEntries(Object.entries(axes).map(([k, a]) => [k, a.edges.slice(1).map((e, i) => (e + a.edges[i]) / 2)]));
  const outside = new Uint8Array(n);
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    if (Math.hypot(centres.x[i], centres.y[j] - axes.y.edges[0], centres.z[k] - centre) >= far) outside[(i * ny + j) * nz + k] = 1;
  }
  const diag = new Float64Array(n), gx = new Float64Array(n), gy = new Float64Array(n), gz = new Float64Array(n), b = new Float64Array(n), source = new Float64Array(n);
  const link = (m, o, g, store) => {
    if (!(g > 0) || (outside[m] && outside[o])) return;
    if (outside[m]) { diag[o] += g; b[o] += g; }
    else if (outside[o]) { diag[m] += g; b[m] += g; }
    else { diag[m] += g; diag[o] += g; store[m] = g; }
  };
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    const m = (i * ny + j) * nz + k;
    if (i > 0) link(m, m - sx, Ax[m] / ((dx[i - 1] + dx[i]) / 2), gx);
    if (j > 0) link(m, m - sy, Ay[m] / ((dy[j - 1] + dy[j]) / 2), gy);
    // am Hals (φ = 0 eine halbe Zelle entfernt) koppelt nach hinten nur, was außen um den Hornkörper offen ist
    const open = k === k0 ? grid.throat[i * ny + j] : 0;
    if (k > 0) link(m, m - 1, (Az[m] - open) / ((dz[k - 1] + dz[k]) / 2), gz);
    if (open > 0) { source[m] = open / (dz[k] / 2); diag[m] += source[m]; }
  }
  const { x, iterations } = pcg({ n, sx, sy, diag, gx, gy, gz }, b);
  let flux = 0;
  for (let m = 0; m < n; m++) { flux += source[m] * x[m]; if (outside[m]) x[m] = 1; else if (!(diag[m] > 0)) x[m] = NaN; }
  return { phi: x, Q: grid.parts * flux, V, grid, centres, iterations };
}

/** Potential an einem Punkt: aus den umliegenden Zellmitten gemittelt, feste Zellen zählen nicht. */
export function potentialAt({ phi, centres, grid }, point) {
  const { ny, nz } = grid;
  const span = (c, v) => {
    let i = 0;
    while (i < c.length - 2 && c[i + 1] <= v) i++;
    return [i, Math.max(0, Math.min(1, (v - c[i]) / (c[i + 1] - c[i])))];
  };
  const [[i, u], [j, v], [k, w]] = [span(centres.x, point[0]), span(centres.y, point[1]), span(centres.z, point[2])];
  let sum = 0, weight = 0;
  for (const [di, wx] of [[0, 1 - u], [1, u]]) for (const [dj, wy] of [[0, 1 - v], [1, v]]) for (const [dk, wz] of [[0, 1 - w], [1, w]]) {
    const value = phi[((i + di) * ny + j + dj) * nz + k + dk];
    if (!Number.isNaN(value)) { sum += wx * wy * wz * value; weight += wx * wy * wz; }
  }
  return sum / weight;
}

/** Luftvolumen innen (ganzes Horn und vor dem Mund) mit Potential unter den aufsteigenden Werten levels; in der Zelle verläuft φ linear. */
export function volumesBelowGrid({ phi, grid }, levels) {
  const { nx, ny, nz, Vin: V } = grid, sx = ny * nz, sy = nz, n = phi.length;
  const out = new Float64Array(levels.length);
  const index = v => { let lo = 0, hi = levels.length; while (lo < hi) { const mid = (lo + hi) >> 1; levels[mid] < v ? (lo = mid + 1) : (hi = mid); } return lo; };
  const full = new Float64Array(levels.length + 1);
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    const m = (i * ny + j) * nz + k, value = phi[m];
    if (!(V[m] > 0) || Number.isNaN(value)) continue;
    // Spanne von φ über die Zelle aus den Unterschieden zu den Nachbarn
    let span = 0;
    for (const [at, count, step] of [[i, nx, sx], [j, ny, sy], [k, nz, 1]]) {
      const a = at > 0 && !Number.isNaN(phi[m - step]) ? Math.abs(value - phi[m - step]) : null;
      const b = at < count - 1 && m + step < n && !Number.isNaN(phi[m + step]) ? Math.abs(phi[m + step] - value) : null;
      span += a === null ? b ?? 0 : b === null ? a : (a + b) / 2;
    }
    const low = value - span / 2, high = value + span / 2;
    const first = index(low), last = index(high);
    for (let l = first; l < last; l++) out[l] += V[m] * (levels[l] - low) / span;
    full[last] += V[m];
  }
  let sum = 0;
  for (let l = 0; l < levels.length; l++) { sum += full[l]; out[l] = grid.parts * (out[l] + sum); }
  return out;
}

/**
 * Radius für den Abschluss am Ende der Flächenkurve (auslaufende Kugelwelle, Z = ρc/S · jkr/(1 + jkr)): so gewählt, dass die Luftmasse
 * dahinter bei tiefen Frequenzen genau die der Lösung ist, r = S · (Strömungswiderstand vom Ende bis ins Unendliche). Hinter dem Gitter
 * (Radius far um den Mund, Raumwinkel solidAngle) geht es als Kugelwelle weiter. Bei einer halben Kugel kommt r = √(S/2π) heraus.
 */
export const endRadius = (sol, level, S, { far, solidAngle }) => S * ((1 - level) / sol.Q + 1 / (solidAngle * far));

/**
 * Flächenkurve für die 1D-Rechnung und Abschlussradius: je Abschnitt zwischen zwei Fronten dasselbe Volumen und derselbe
 * Strömungswiderstand, S = √(Q·ΔV/Δφ), Länge ΔV/S (wie energyCurve in validation/wellenfront/laplace.js). Die Fronten liegen auf der Achse etwa gleich
 * verteilt und enden an der Front durch die letzte Mundkante.
 * @param horn  aus hornColumns (columns.js)
 * @param h     Zellgröße am Horn [m] (12 mm: Abweichungen im SPL ≤ 0,02 dB gegen 6 mm), h0 am Hals
 * @returns {{ x, S, radius, cells, iterations }}  x, S, radius in m bzw. m²
 */
export function gridCurve({ top, outer, size, back = 0, floor, rim, centre, apex = centre, solidAngle = 2 * Math.PI, rt }, { h = 0.012, h0 = rt / 8, margin = 0.04, outside = 8, n = 120 } = {}) {
  // floor: Höhe der Hornachse über dem Boden; die Kugel am Rand muss deutlich über den Boden hinausreichen
  const far = Math.max(outside * Math.max(size.x, size.y), 4 * (floor ?? 0)), hMax = far / 10;
  const axis = (core, end) => gradedEdges({ h0, h, core, hMax, end });
  // z: mit Raum hinter dem Hals (frei stehend) bis die Kugel um (0, 0, apex) auch dort ganz im Gitter liegt
  const ahead = axis(size.z + margin, apex + far + h);
  const above = axis(size.y + margin, far + h);
  const sol = solveLaplaceGrid({
    top, outer, centre: apex, far,
    axes: { x: axis(size.x + margin, far + h), y: floor ? downTo(axis(size.y + margin, floor + h), floor, above) : above, z: back > 0 ? bothSides(axis(back + margin, far + h - apex), ahead) : ahead },
  });
  const { phi, Q, centres, grid } = sol;
  // mit Boden ist die untere Mundkante anders als die obere
  const edges = floor ? [...rim, ...rim.map(([x, y, z]) => [x, -y, z])] : rim;
  const level = Math.max(...edges.map(point => potentialAt(sol, point)));

  // Achse: φ(z) in den Zellen an der Ecke x = y = 0
  const along = (from, to, value) => {
    let i = 1;
    while (i < from.length - 1 && from[i] < value) i++;
    return to[i - 1] + (value - from[i - 1]) / (from[i] - from[i - 1]) * (to[i] - to[i - 1]);
  };
  const row = grid.j0 * grid.nz + grid.k0;   // Säule an der Ecke x = y = 0
  const front = centres.z.slice(grid.k0), Z = [0, ...front], F = [0, ...front.map((_, k) => phi[row + k])];
  const z1 = along(F, Z, level);
  const levels = Array.from({ length: n + 1 }, (_, k) => k === 0 ? 0 : k === n ? level : along(Z, F, z1 * k / n));
  const half = (level - levels[n - 1]) / 2;
  const volumes = volumesBelowGrid(sol, levels);
  const [before, after] = volumesBelowGrid(sol, [level - half, level + half]);

  const x = [], S = [];
  let pos = 0;
  for (let k = 1; k <= n; k++) {
    const dV = volumes[k] - volumes[k - 1], dPhi = levels[k] - levels[k - 1];
    if (!(dV > 0 && dPhi > 0)) continue;
    const area = Math.sqrt(Q * dV / dPhi), len = dV / area;
    x.push(pos + len / 2);
    S.push(area);
    pos += len;
  }
  // Enden: die offene Halsfläche bzw. ein schmaler Streifen um die letzte Front
  const throat = grid.throat.reduce((a, v) => a + v, 0);
  const end = Math.sqrt(Q * (after - before) / (2 * half));
  return {
    x: [0, ...x, pos], S: [grid.parts * throat, ...S, end],
    radius: endRadius(sol, level, end, { far, solidAngle }),
    cells: phi.length, iterations: sol.iterations,
  };
}
