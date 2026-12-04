// Wellenfronten als Äquipotentialflächen der Potentialströmung mit schallharten Wänden (Laplace, Näherung für tiefe Frequenzen):
// ∇·(w ∇φ) = 0 auf einem an die Wand angepassten Gitter, lineare Dreiecke, direkter Bandlöser. Nur für die Studie (vergleich.js),
// nicht Teil der App. w ist das Gewicht quer zum Schnitt: Rotationskörper 2πy, Radialhorn (quasi-3D) die volle Höhe.
//
// Ebene: x = Hornachse, y = quer. Rand φ = 0 am Hals, φ = 1 am Ende, Wand und Achse schallhart.
//   outside = 0   Ende auf der Kugelkappe am Mund (senkrecht zu Wand und Achse) – die Front dort ist damit vorgegeben
//   outside > 0   hinter dem Mund Halbraum vor einer Schallwand bis zu einem Viertelkreis mit Radius outside·(halbe Mundbreite)

/**
 * An die Wand angepasstes Gitter: cols Spalten (Hals → Ende) zu je ny Punkten (Achse → Wand), P = [x, y, x, y, …].
 * Parameter wie solveLaplace; auch das Netz der Helmholtz-Referenz (helmholtz.js).
 */
export function hornGrid({ wall, nx, ny, outside = 0, nOut = 0, throatCap = false, grading = 3 }) {
  const [x0, h0] = wall[0], [xm, hm] = wall.at(-1);
  const angle = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  const thMouth = angle(wall.at(-2), wall.at(-1)), thThroat = angle(wall[0], wall[1]);

  // Wand nach Bogenlänge
  const s = [0];
  for (let i = 1; i < wall.length; i++) s.push(s[i - 1] + Math.hypot(wall[i][0] - wall[i - 1][0], wall[i][1] - wall[i - 1][1]));
  const wallAt = u => {
    const d = u * s.at(-1);
    let i = 1;
    while (i < wall.length - 1 && s[i] < d) i++;
    const f = s[i] > s[i - 1] ? (d - s[i - 1]) / (s[i] - s[i - 1]) : 0;
    return [wall[i - 1][0] + f * (wall[i][0] - wall[i - 1][0]), wall[i - 1][1] + f * (wall[i][1] - wall[i - 1][1])];
  };

  // Ränder quer (eta = 0 Achse, 1 Wand): Hals und Mund, eben oder als Kreisbogen um den Schnitt der Wandtangente mit der Achse
  const cap = (x, h, th, eta) => {
    if (th < 1e-4) return [x, eta * h];
    const R = h / Math.sin(th);
    return [x + R * (Math.cos(eta * th) - Math.cos(th)), R * Math.sin(eta * th)];
  };
  const throat = eta => throatCap ? cap(x0, h0, thThroat, eta) : [x0, eta * h0];
  const mouth = eta => cap(xm, hm, thMouth, eta);
  const a0 = throat(0)[0], a1 = mouth(0)[0];

  const cols = nx + (outside > 0 ? nOut : 0);
  const P = new Float64Array(2 * cols * ny);
  const at = (i, j) => i * ny + j;
  for (let i = 0; i < nx; i++) {
    const u = i / (nx - 1), top = wallAt(u), bottom = [a0 + u * (a1 - a0), 0], left = throat, right = mouth;
    for (let j = 0; j < ny; j++) {
      const v = j / (ny - 1), l = left(v), r = right(v);
      for (let k = 0; k < 2; k++) {                       // Coons-Fläche zwischen den vier Rändern
        const c00 = [a0, 0][k], c10 = [a1, 0][k], c01 = [x0, h0][k], c11 = [xm, hm][k];
        P[2 * at(i, j) + k] = (1 - v) * bottom[k] + v * top[k] + (1 - u) * l[k] + u * r[k]
          - ((1 - u) * (1 - v) * c00 + u * (1 - v) * c10 + (1 - u) * v * c01 + u * v * c11);
      }
    }
  }
  if (outside > 0) {
    const Ro = outside * hm;
    for (let i = 0; i < nOut; i++) {
      const u = (i + 1) / nOut, g = grading ? Math.expm1(grading * u) / Math.expm1(grading) : u;   // grading > 0: nahe am Mund dichter
      for (let j = 0; j < ny; j++) {
        const eta = j / (ny - 1), inner = mouth(eta), outer = [xm + Ro * Math.cos(eta * Math.PI / 2), Ro * Math.sin(eta * Math.PI / 2)];
        for (let k = 0; k < 2; k++) P[2 * at(nx + i, j) + k] = inner[k] + g * (outer[k] - inner[k]);
      }
    }
  }

  return { P, cols };
}

/**
 * @param wall    [[x, y], …] von der Halskante bis zur Mundkante
 * @param weight  (x, y) ⇒ Gewicht quer zum Schnitt [Länge]; Fläche einer Front = ∫ weight ds
 * @param nx, ny  Gitterpunkte längs (im Horn) und quer
 * @param nOut    Gitterpunkte im Außenraum
 * @param throatCap  Hals als Kugelkappe senkrecht zur Wand statt eben (Kontrolle am Konus)
 */
export function solveLaplace({ wall, weight, nx = 200, ny = 32, outside = 0, nOut = 60, throatCap = false }) {
  const { P, cols } = hornGrid({ wall, nx, ny, outside, nOut, throatCap });
  const at = (i, j) => i * ny + j;

  // Dreiecke und Elementmatrizen
  const tris = [];
  for (let i = 0; i < cols - 1; i++) {
    for (let j = 0; j < ny - 1; j++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
      tris.push([a, b, c], [a, c, d]);
    }
  }
  const elements = tris.map(t => {
    const [p0, p1, p2] = t.map(n => [P[2 * n], P[2 * n + 1]]);
    const e = [[p2[0] - p1[0], p2[1] - p1[1]], [p0[0] - p2[0], p0[1] - p2[1]], [p1[0] - p0[0], p1[1] - p0[1]]];
    const area = (e[2][0] * -e[1][1] - e[2][1] * -e[1][0]) / 2;
    if (!(area > 0)) throw new Error("Gitter gefaltet: Wandkontur passt nicht zur Anpassung");
    const w = weight((p0[0] + p1[0] + p2[0]) / 3, (p0[1] + p1[1] + p2[1]) / 3);
    return { t, e, area, w, k: w / (4 * area) };
  });

  // Gleichungen für die inneren Spalten (1 … cols−2), symmetrisch mit Bandbreite ny + 1
  const n = (cols - 2) * ny, band = ny + 1;
  const A = new Float64Array(n * (band + 1)), rhs = new Float64Array(n);
  const unknown = node => node - ny;                         // Spalte 0 hat φ = 0
  const isFree = node => node >= ny && node < (cols - 1) * ny;
  const isEnd = node => node >= (cols - 1) * ny;             // φ = 1
  for (const { t, e, k } of elements) {
    for (let r = 0; r < 3; r++) {
      if (!isFree(t[r])) continue;
      const row = unknown(t[r]);
      for (let c = 0; c < 3; c++) {
        const v = k * (e[r][0] * e[c][0] + e[r][1] * e[c][1]);
        if (isEnd(t[c])) rhs[row] -= v;
        else if (isFree(t[c])) {
          const col = unknown(t[c]);
          if (col <= row) A[row * (band + 1) + (row - col)] += v;   // untere Hälfte: [Zeile][Abstand zur Diagonale]
        }
      }
    }
  }
  solveBanded(A, rhs, n, band);

  const phi = new Float64Array(cols * ny);
  for (let i = 0; i < n; i++) phi[i + ny] = rhs[i];
  phi.fill(1, (cols - 1) * ny);

  // Leitwert = Fluss bei Potentialdifferenz 1
  let Q = 0;
  for (const { t, e, k } of elements) {
    let gx = 0, gy = 0;
    for (let r = 0; r < 3; r++) { gx += phi[t[r]] * e[r][0]; gy += phi[t[r]] * e[r][1]; }
    Q += k * (gx * gx + gy * gy);
  }
  return { P, phi, ny, cols, nx, elements, Q, weight, rim: phi[at(nx - 1, ny - 1)], outside };
}

/** Cholesky für eine symmetrische Bandmatrix (A[i][d] = Eintrag (i, i−d)), Lösung in b. */
function solveBanded(A, b, n, band) {
  const w = band + 1;
  for (let i = 0; i < n; i++) {
    for (let j = Math.max(0, i - band); j <= i; j++) {
      let sum = A[i * w + (i - j)];
      for (let k = Math.max(0, i - band, j - band); k < j; k++) sum -= A[i * w + (i - k)] * A[j * w + (j - k)];
      if (i === j) {
        if (!(sum > 0)) throw new Error("Matrix nicht positiv definit");
        A[i * w] = Math.sqrt(sum);
      } else A[i * w + (i - j)] = sum / A[j * w];
    }
  }
  for (let i = 0; i < n; i++) {
    let sum = b[i];
    for (let k = Math.max(0, i - band); k < i; k++) sum -= A[i * w + (i - k)] * b[k];
    b[i] = sum / A[i * w];
  }
  for (let i = n - 1; i >= 0; i--) {
    let sum = b[i];
    for (let k = i + 1; k <= Math.min(n - 1, i + band); k++) sum -= A[k * w + (k - i)] * b[k];
    b[i] = sum / A[i * w];
  }
}

/** Höchstes Potential, dessen Front noch im Horn liegt: mit Außenraum die Front durch die Mundkante, sonst das Mundende. */
export const lastLevel = sol => sol.outside > 0 ? sol.rim : 1;

/** Front zum Potential level: { x (Lage auf der Achse), S (Fläche), points [[x, y], …] von der Achse zur Wand }. */
export function frontAt(sol, level) {
  const { P, phi, ny, cols, weight } = sol;
  const points = [];
  for (let j = 0; j < ny; j++) {
    let i = 1;
    while (i < cols - 1 && phi[i * ny + j] < level) i++;
    const a = (i - 1) * ny + j, b = i * ny + j;
    const f = Math.max(0, Math.min(1, (level - phi[a]) / (phi[b] - phi[a])));
    points.push([P[2 * a] + f * (P[2 * b] - P[2 * a]), P[2 * a + 1] + f * (P[2 * b + 1] - P[2 * a + 1])]);
  }
  let S = 0;
  for (let j = 1; j < ny; j++) {
    const [ax, ay] = points[j - 1], [bx, by] = points[j];
    S += weight((ax + bx) / 2, (ay + by) / 2) * Math.hypot(bx - ax, by - ay);
  }
  return { x: points[0][0], S, points };
}

/** Volumen (mit Gewicht) zwischen Hals und der Front zum Potential level: Dreiecke mit linearem φ exakt geschnitten. */
export function volumeBelow(sol, level) {
  let V = 0;
  for (const { t, area, w } of sol.elements) {
    const [a, b, c] = t.map(n => sol.phi[n]).sort((p, q) => p - q);
    let share;
    if (level <= a) share = 0;
    else if (level >= c) share = 1;
    else if (level < b) share = (level - a) ** 2 / ((b - a) * (c - a));
    else share = 1 - (c - level) ** 2 / ((c - a) * (c - b));
    V += w * area * share;
  }
  return V;
}

/** n + 1 Potentialwerte vom Hals bis zur letzten Front, in der Achsenlage etwa gleich verteilt. */
function levels(sol, n) {
  const end = lastLevel(sol), { phi, P, ny, cols } = sol;
  const axisX = [], axisPhi = [];
  for (let i = 0; i < cols; i++) { axisX.push(P[2 * i * ny]); axisPhi.push(phi[i * ny]); }
  const xAt = v => { let i = 1; while (i < cols - 1 && axisPhi[i] < v) i++; return axisX[i - 1] + (v - axisPhi[i - 1]) / (axisPhi[i] - axisPhi[i - 1]) * (axisX[i] - axisX[i - 1]); };
  const phiAt = x => { let i = 1; while (i < cols - 1 && axisX[i] < x) i++; return axisPhi[i - 1] + (x - axisX[i - 1]) / (axisX[i] - axisX[i - 1]) * (axisPhi[i] - axisPhi[i - 1]); };
  const x0 = axisX[0], x1 = xAt(end);
  return Array.from({ length: n + 1 }, (_, k) => k === 0 ? 0 : k === n ? end : phiAt(x0 + (x1 - x0) * k / n));
}

/**
 * Flächenkurve nach den Fronten: x = Lage der Front auf der Achse, S = Fläche der Front (so rechnet dein Python-Code).
 * @returns { x: number[], S: number[] } in den Längeneinheiten der Eingabe
 */
export function frontCurve(sol, n = 300) {
  const x = [], S = [];
  for (const level of levels(sol, n)) {
    const front = frontAt(sol, level);
    if (x.length && front.x <= x.at(-1)) continue;
    x.push(front.x);
    S.push(front.S);
  }
  return { x, S };
}

/**
 * Flächenkurve, die bei tiefen Frequenzen Luftmasse und Federwirkung erhält: je Abschnitt zwischen zwei Fronten dasselbe Volumen ΔV
 * (Feder) und derselbe Strömungswiderstand Δφ/Q (Masse) wie in der Lösung, also S = √(Q·ΔV/Δφ) und Länge ΔV/S.
 * x ist damit eine wirksame Länge, nicht die Lage auf der Achse. Beim Konus mit Kugelkappen fällt beides zusammen.
 */
export function energyCurve(sol, n = 120) {
  const phis = levels(sol, n), V = phis.map(v => volumeBelow(sol, v));
  const x = [], S = [];
  let pos = 0;
  for (let k = 1; k < phis.length; k++) {
    const dV = V[k] - V[k - 1], dPhi = phis[k] - phis[k - 1];
    if (!(dV > 0 && dPhi > 0)) continue;
    const area = Math.sqrt(sol.Q * dV / dPhi), len = dV / area;
    x.push(pos + len / 2);
    S.push(area);
    pos += len;
  }
  // Enden: Fläche der ersten bzw. letzten Front, Länge bis zu den Rändern
  return { x: [0, ...x, pos], S: [frontAt(sol, 0).S, ...S, frontAt(sol, phis.at(-1)).S] };
}
