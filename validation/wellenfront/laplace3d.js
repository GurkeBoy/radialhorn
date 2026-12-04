// Laplace-Wellenfronten in 3D: ∇²φ = 0 auf einem blockstrukturierten Hexaedergitter (trilineare Elemente), schallharte Wände,
// φ = 0 am Hals, φ = 1 am äußeren Ende. Nur für die Studie, nicht Teil der App.
// Gerechnet wird ein Viertel (zwei Symmetrieebenen); Leitwert, Flächen und Volumen gelten für das ganze Horn.
//
// Gitter: ns Stationen (Hals → außen) zu je nu × nv Punkten quer (Index u: Mitte → Seitenwand, v: Mitte → Deckel).
// Koordinaten je Punkt [a, b, c] = [Hornachse, seitlich, hoch].

/** @param node (i, j, k) ⇒ [a, b, c]  @returns { P, ns, nu, nv, throat, rimNodes } */
export function blockMesh({ ns, nu, nv, node }) {
  const P = new Float64Array(3 * ns * nu * nv);
  for (let i = 0; i < ns; i++) for (let j = 0; j < nu; j++) for (let k = 0; k < nv; k++) P.set(node(i, j, k), 3 * ((i * nu + j) * nv + k));
  return { P, ns, nu, nv };
}

const G = 1 / Math.sqrt(3);
const CORNERS = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
// Ableitungen der acht Ansatzfunktionen an den 2×2×2 Gaußpunkten
const DN = [];
for (const r of [-G, G]) for (const s of [-G, G]) for (const t of [-G, G]) {
  DN.push(CORNERS.map(([i, j, k]) => {
    const a = i ? 1 : -1, b = j ? 1 : -1, c = k ? 1 : -1;
    return [a * (1 + b * s) * (1 + c * t) / 8, b * (1 + a * r) * (1 + c * t) / 8, c * (1 + a * r) * (1 + b * s) / 8];
  }));
}
// Zerlegung eines Hexaeders in sechs Tetraeder um die Diagonale 0–6 (für Volumen und Flächen gleichen Potentials)
const TETS = [[0, 1, 2, 6], [0, 2, 3, 6], [0, 3, 7, 6], [0, 7, 4, 6], [0, 4, 5, 6], [0, 5, 1, 6]];

function cellNodes({ ns, nu, nv }) {
  const cells = new Int32Array(8 * (ns - 1) * (nu - 1) * (nv - 1));
  let c = 0;
  for (let i = 0; i < ns - 1; i++) for (let j = 0; j < nu - 1; j++) for (let k = 0; k < nv - 1; k++) {
    for (const [di, dj, dk] of CORNERS) cells[c++] = ((i + di) * nu + j + dj) * nv + k + dk;
  }
  return cells;
}

/** Symmetrische Matrix als untere Hälfte, zeilenweise, Spalten aufsteigend, Diagonale zuletzt. */
function pattern({ ns, nu, nv }) {
  const n = ns * nu * nv, start = new Int32Array(n + 1), cols = new Int32Array(14 * n);
  let m = 0;
  for (let i = 0; i < ns; i++) for (let j = 0; j < nu; j++) for (let k = 0; k < nv; k++) {
    const node = (i * nu + j) * nv + k;
    start[node] = m;
    for (let di = -1; di <= 0; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) {
      const lower = di < 0 || dj < 0 || (dj === 0 && dk <= 0);
      if (!lower || i + di < 0 || j + dj < 0 || j + dj >= nu || k + dk < 0 || k + dk >= nv) continue;
      cols[m++] = ((i + di) * nu + j + dj) * nv + k + dk;
    }
  }
  start[n] = m;
  return { n, start, cols: cols.subarray(0, m) };
}

const find = (start, cols, row, col) => {
  let lo = start[row], hi = start[row + 1] - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; cols[mid] < col ? (lo = mid + 1) : (hi = mid); }
  return lo;
};

function assemble(mesh, cells) {
  const { P } = mesh, pat = pattern(mesh), A = new Float64Array(pat.cols.length);
  const Ke = new Float64Array(64), X = new Float64Array(24), g = new Float64Array(24);
  for (let e = 0; e < cells.length; e += 8) {
    for (let m = 0; m < 8; m++) for (let d = 0; d < 3; d++) X[3 * m + d] = P[3 * cells[e + m] + d];
    Ke.fill(0);
    for (const D of DN) {
      let j00 = 0, j01 = 0, j02 = 0, j10 = 0, j11 = 0, j12 = 0, j20 = 0, j21 = 0, j22 = 0;
      for (let m = 0; m < 8; m++) {
        const [r, s, t] = D[m], x = X[3 * m], y = X[3 * m + 1], z = X[3 * m + 2];
        j00 += r * x; j01 += r * y; j02 += r * z;
        j10 += s * x; j11 += s * y; j12 += s * z;
        j20 += t * x; j21 += t * y; j22 += t * z;
      }
      const c00 = j11 * j22 - j12 * j21, c01 = j12 * j20 - j10 * j22, c02 = j10 * j21 - j11 * j20;
      const det = j00 * c00 + j01 * c01 + j02 * c02;
      if (!(det > 0)) throw new Error("Gitter gefaltet: Kontur passt nicht zur Anpassung");
      const c10 = j02 * j21 - j01 * j22, c11 = j00 * j22 - j02 * j20, c12 = j01 * j20 - j00 * j21;
      const c20 = j01 * j12 - j02 * j11, c21 = j02 * j10 - j00 * j12, c22 = j00 * j11 - j01 * j10;
      for (let m = 0; m < 8; m++) {
        const [r, s, t] = D[m];
        g[3 * m] = c00 * r + c10 * s + c20 * t;
        g[3 * m + 1] = c01 * r + c11 * s + c21 * t;
        g[3 * m + 2] = c02 * r + c12 * s + c22 * t;
      }
      for (let m = 0; m < 8; m++) for (let q = 0; q <= m; q++) {
        Ke[8 * m + q] += (g[3 * m] * g[3 * q] + g[3 * m + 1] * g[3 * q + 1] + g[3 * m + 2] * g[3 * q + 2]) / det;
      }
    }
    for (let m = 0; m < 8; m++) for (let q = 0; q <= m; q++) {
      const a = cells[e + m], b = cells[e + q];
      A[find(pat.start, pat.cols, Math.max(a, b), Math.min(a, b))] += Ke[8 * m + q];
    }
  }
  return { ...pat, A };
}

/** Unvollständige Cholesky-Zerlegung ohne zusätzliche Einträge; shift vergrößert die Diagonale, falls sie zusammenbricht. */
function incompleteCholesky({ n, start, cols, A }) {
  for (let shift = 0; shift < 1; shift = shift ? shift * 4 : 1e-3) {
    const L = Float64Array.from(A);
    let ok = true;
    for (let i = 0; ok && i < n; i++) {
      const first = start[i], diag = start[i + 1] - 1;
      for (let p = first; p <= diag; p++) {
        const j = cols[p], dj = start[j + 1] - 1;
        let sum = p === diag ? A[p] * (1 + shift) : A[p];
        for (let a = first, b = start[j]; a < p && b < dj;) {
          if (cols[a] === cols[b]) sum -= L[a++] * L[b++];
          else if (cols[a] < cols[b]) a++;
          else b++;
        }
        if (p < diag) L[p] = sum / L[dj];
        else if (sum > 0) L[p] = Math.sqrt(sum);
        else ok = false;
      }
    }
    if (ok) return L;
  }
  throw new Error("Vorkonditionierer bricht zusammen");
}

/** Konjugierte Gradienten, vorkonditioniert. */
function pcg(mat, b, tol = 1e-9, maxIt = 5000) {
  const { n, start, cols, A } = mat, L = incompleteCholesky(mat);
  const x = new Float64Array(n), r = Float64Array.from(b), z = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n);
  const multiply = (v, out) => {
    out.fill(0);
    for (let i = 0; i < n; i++) {
      const diag = start[i + 1] - 1, vi = v[i];
      let sum = A[diag] * vi;
      for (let m = start[i]; m < diag; m++) { const j = cols[m]; sum += A[m] * v[j]; out[j] += A[m] * vi; }
      out[i] += sum;
    }
  };
  const precondition = () => {
    for (let i = 0; i < n; i++) {
      const diag = start[i + 1] - 1;
      let sum = r[i];
      for (let m = start[i]; m < diag; m++) sum -= L[m] * z[cols[m]];
      z[i] = sum / L[diag];
    }
    for (let i = n - 1; i >= 0; i--) {
      const diag = start[i + 1] - 1, zi = z[i] / L[diag];
      z[i] = zi;
      for (let m = start[i]; m < diag; m++) z[cols[m]] -= L[m] * zi;
    }
  };
  const dot = (a, c) => { let s = 0; for (let i = 0; i < n; i++) s += a[i] * c[i]; return s; };
  const norm = Math.sqrt(dot(b, b)) || 1;
  precondition();
  p.set(z);
  let rz = dot(r, z);
  for (let it = 1; it <= maxIt; it++) {
    multiply(p, q);
    const alpha = rz / dot(p, q);
    for (let i = 0; i < n; i++) { x[i] += alpha * p[i]; r[i] -= alpha * q[i]; }
    if (Math.sqrt(dot(r, r)) < tol * norm) return { x, iterations: it };
    precondition();
    const next = dot(r, z), beta = next / rz;
    rz = next;
    for (let i = 0; i < n; i++) p[i] = z[i] + beta * p[i];
  }
  throw new Error("Keine Konvergenz");
}

/** @returns { ...mesh, cells, phi, Q (ganzes Horn), iterations } */
export function solveLaplace3d(mesh) {
  const cells = cellNodes(mesh), full = assemble(mesh, cells);
  const { ns, nu, nv } = mesh, section = nu * nv, n = ns * section;
  const lo = section, hi = n - section;          // Unbekannte: Stationen 1 … ns−2

  // Dirichlet-Ränder auf die rechte Seite, Rest als eigene Matrix
  const start = new Int32Array(hi - lo + 1), cols = new Int32Array(full.cols.length), A = new Float64Array(full.cols.length);
  const b = new Float64Array(hi - lo);
  let m = 0;
  for (let i = lo; i < n; i++) {
    if (i < hi) start[i - lo] = m;
    for (let p = full.start[i]; p < full.start[i + 1]; p++) {
      const j = full.cols[p];
      if (i < hi) { if (j >= lo) { cols[m] = j - lo; A[m++] = full.A[p]; } }
      else if (j >= lo && j < hi) b[j - lo] -= full.A[p];       // Zeile des Endes mit φ = 1
    }
  }
  start[hi - lo] = m;
  const { x, iterations } = pcg({ n: hi - lo, start, cols, A }, b);

  const phi = new Float64Array(n);
  phi.set(x, lo);
  phi.fill(1, hi);
  // Leitwert = φᵀKφ bei Potentialdifferenz 1, vier Viertel
  let energy = 0;
  for (let i = 0; i < n; i++) {
    const diag = full.start[i + 1] - 1;
    energy += full.A[diag] * phi[i] * phi[i];
    for (let p = full.start[i]; p < diag; p++) energy += 2 * full.A[p] * phi[i] * phi[full.cols[p]];
  }
  return { ...mesh, cells, phi, Q: 4 * energy, iterations };
}

/** Höchstes Potential der Mundkante (äußerste Wandpunkte der Station mouth): dort hat die Front alle Ecken passiert. */
export function rimLevel({ phi, nu, nv }, mouth) {
  let level = 0;
  for (let j = 0; j < nu; j++) for (let k = 0; k < nv; k++) {
    if (j === nu - 1 || k === nv - 1) level = Math.max(level, phi[(mouth * nu + j) * nv + k]);
  }
  return level;
}

const forTets = (sol, fn) => {
  const { cells, P, phi } = sol;
  const t = [0, 1, 2, 3].map(() => ({ v: 0, x: 0, y: 0, z: 0 }));
  for (let e = 0; e < cells.length; e += 8) {
    for (const tet of TETS) {
      for (let m = 0; m < 4; m++) {
        const node = cells[e + tet[m]];
        t[m].v = phi[node]; t[m].x = P[3 * node]; t[m].y = P[3 * node + 1]; t[m].z = P[3 * node + 2];
      }
      fn(t);
    }
  }
};

/** Volumen zwischen Hals und den Fronten zu den (aufsteigenden) Potentialen levels, ganzes Horn. */
export function volumesBelow(sol, levels) {
  const part = new Float64Array(levels.length), whole = new Float64Array(levels.length + 1);
  forTets(sol, ([p0, p1, p2, p3]) => {
    const ax = p1.x - p0.x, ay = p1.y - p0.y, az = p1.z - p0.z, bx = p2.x - p0.x, by = p2.y - p0.y, bz = p2.z - p0.z;
    const cx = p3.x - p0.x, cy = p3.y - p0.y, cz = p3.z - p0.z;
    const V = Math.abs(ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    const v = [p0.v, p1.v, p2.v, p3.v].sort((p, q) => p - q);
    let first = 0, end = levels.length;
    while (first < end) { const mid = (first + end) >> 1; levels[mid] <= v[0] ? (first = mid + 1) : (end = mid); }
    const eps = 1e-6 * (v[3] - v[0]) + 1e-14;                   // gleiche Eckwerte auseinanderziehen
    const a = v[0], b = Math.max(v[1], a + eps), c = Math.max(v[2], b + eps), d = Math.max(v[3], c + eps);
    let i = first;
    for (; i < levels.length && levels[i] < v[3]; i++) {
      const L = levels[i];
      let share;
      if (L < b) share = (L - a) ** 3 / ((b - a) * (c - a) * (d - a));
      else if (L > c) share = 1 - (d - L) ** 3 / ((d - a) * (d - b) * (d - c));
      else share = (L - a) ** 3 / ((b - a) * (c - a) * (d - a)) - (L - b) ** 3 / ((b - a) * (c - b) * (d - b));
      part[i] += V * Math.max(0, Math.min(1, share));
    }
    whole[i] += V;                                              // ab hier zählt das Tetraeder ganz
  });
  let sum = 0;
  return Array.from(levels, (_, i) => 4 * (part[i] + (sum += whole[i])));
}

/** Fläche der Front zum Potential level (ganzes Horn): Dreiecke bzw. Vierecke in den Tetraedern. */
export function frontArea(sol, level) {
  let S = 0;
  const cut = (p, q) => {
    const f = (level - p.v) / (q.v - p.v);
    return [p.x + f * (q.x - p.x), p.y + f * (q.y - p.y), p.z + f * (q.z - p.z)];
  };
  const area = (a, b, c) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  };
  forTets(sol, t => {
    const below = t.filter(p => p.v < level), above = t.filter(p => !(p.v < level));
    if (!below.length || !above.length) return;
    if (below.length === 1) S += area(...above.map(q => cut(below[0], q)));
    else if (above.length === 1) S += area(...below.map(p => cut(p, above[0])));
    else {
      const a = cut(below[0], above[0]), b = cut(below[0], above[1]), c = cut(below[1], above[1]), d = cut(below[1], above[0]);
      S += area(a, b, c) + area(a, c, d);
    }
  });
  return 4 * S;
}

/**
 * Flächenkurve wie energyCurve in laplace.js: je Abschnitt zwischen zwei Fronten dasselbe Volumen und derselbe Strömungswiderstand,
 * S = √(Q·ΔV/Δφ), Länge ΔV/S. Die Fronten liegen auf der Achse etwa gleich verteilt und enden beim Potential end.
 * @returns { x, S } in den Längeneinheiten der Eingabe
 */
export function energyCurve3d(sol, end, n = 120) {
  const { P, phi, ns, nu, nv } = sol;
  const X = Array.from({ length: ns }, (_, i) => P[3 * i * nu * nv]), F = Array.from({ length: ns }, (_, i) => phi[i * nu * nv]);
  const interpolate = (from, to, value) => {
    let i = 1;
    while (i < ns - 1 && from[i] < value) i++;
    return to[i - 1] + (value - from[i - 1]) / (from[i] - from[i - 1]) * (to[i] - to[i - 1]);
  };
  const x0 = X[0], x1 = interpolate(F, X, end);
  const phis = Array.from({ length: n + 1 }, (_, k) => k === 0 ? 0 : k === n ? end : interpolate(X, F, x0 + (x1 - x0) * k / n));
  const V = volumesBelow(sol, phis);
  const x = [], S = [];
  let pos = 0;
  for (let k = 1; k <= n; k++) {
    const dV = V[k] - V[k - 1], dPhi = phis[k] - phis[k - 1];
    if (!(dV > 0 && dPhi > 0)) continue;
    const area = Math.sqrt(sol.Q * dV / dPhi), len = dV / area;
    x.push(pos + len / 2);
    S.push(area);
    pos += len;
  }
  // Enden: Fläche der ersten bzw. letzten Front (am Hals die Station 0 selbst, knapp darüber geschnitten)
  return { x: [0, ...x, pos], S: [frontArea(sol, phis[1] * 1e-6), ...S, frontArea(sol, end)] };
}

/**
 * Radius für den Abschluss am Ende der Flächenkurve (auslaufende Kugelwelle, Z = ρc/S · jkr/(1 + jkr)): so gewählt, dass die Luftmasse
 * dahinter bei tiefen Frequenzen genau die der Lösung ist, r = S · (Strömungswiderstand vom Ende bis ins Unendliche). Hinter dem Gitter
 * (Radius far um den Mund, Raumwinkel solidAngle) geht es als Kugelwelle weiter. Bei einer halben Kugel kommt r = √(S/2π) heraus.
 */
export const endRadius = (sol, level, S, { far, solidAngle }) => S * ((1 - level) / sol.Q + 1 / (solidAngle * far));
