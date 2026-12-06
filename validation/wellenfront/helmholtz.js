// Referenzrechnung: Helmholtz-Gleichung ∇²p + k²p = 0 für ein rundes Horn als Rotationsproblem, ohne jede Annahme über
// Wellenfronten oder Mundabstrahlung. Nur für die Studie (vergleich.js), nicht Teil der App.
//   Hals    ebener Kolben (überall gleiche Schnelle) – der Treiberausgang
//   Wände   schallhart, hinter dem Mund eine unendliche Schallwand
//   Außen   Halbkugel mit exakter Abstrahlbedingung: Entwicklung nach den geraden Legendre-Polynomen (schallharte Wand)
//           mit sphärischen Hankelfunktionen, keine künstlichen Reflexionen
// Biquadratische Elemente (9 Knoten) auf dem Gitter aus laplace.js, komplexer symmetrischer Bandlöser. e^{+jωt}.
import { hornGrid } from "./laplace.js";

const GAUSS = [[-Math.sqrt(3 / 5), 5 / 9], [0, 8 / 9], [Math.sqrt(3 / 5), 5 / 9]];
const GAUSS5 = [[-0.906179845938664, 0.236926885056189], [-0.538469310105683, 0.478628670499366], [0, 0.568888888888889],
  [0.538469310105683, 0.478628670499366], [0.906179845938664, 0.236926885056189]];
/** Quadratische Ansatzfunktionen auf [−1, 1] und ihre Ableitungen. */
const shape = t => [t * (t - 1) / 2, 1 - t * t, t * (t + 1) / 2];
const dshape = t => [t - 0.5, -2 * t, t + 0.5];

/** Legendre-Polynome P_0 … P_lmax an der Stelle mu. */
function legendre(mu, lmax) {
  const P = [1, mu];
  for (let l = 1; l < lmax; l++) P.push(((2 * l + 1) * mu * P[l] - l * P[l - 1]) / (l + 1));
  return P;
}

/**
 * γ_l = k·h_l'(x)/h_l(x) mit x = kR für die auslaufende Kugelwelle h⁽²⁾, l = 0 … lmax, als [Re, Im].
 * Über das Verhältnis q_l = h_l/h_{l−1} (Aufwärtsrekursion, für Hankelfunktionen stabil).
 */
export function outgoing(k, R, lmax) {
  const x = k * R, out = [[-1 / R, -k]];
  let qr = 1 / x, qi = 1;                       // q_1 = h_1/h_0 = 1/x + j
  for (let l = 1; l <= lmax; l++) {
    const n = qr * qr + qi * qi;
    const ir = qr / n, ii = -qi / n;            // 1/q_l
    out.push([k * (ir - (l + 1) / x), k * ii]);
    qr = (2 * l + 1) / x - ir;
    qi = -ii;
  }
  return out;
}

/** Elementzahlen für eine Frequenz: höchstens λ/perWave je biquadratischem Element, mindestens genug für die Geometrie. */
export function meshFor({ wall, f, c, perWave = 3, radius = 1.4 }) {
  let length = 0;
  for (let i = 1; i < wall.length; i++) length += Math.hypot(wall[i][0] - wall[i - 1][0], wall[i][1] - wall[i - 1][1]);
  const hm = wall.at(-1)[1], h = c / f / perWave;
  return {
    ex: Math.max(40, Math.ceil(1.3 * length / h)),
    ey: Math.max(10, Math.ceil(2 * hm / h)),
    eo: Math.max(12, Math.ceil(radius * hm / h)),
    radius,
  };
}

/**
 * @param wall  [[x, y], …] von der Halskante bis zur Mundkante, Längen in m
 * @param f     Frequenz [Hz]
 * @param c, rho  Luft
 * @param mesh  { ex, ey, eo, radius }: Elemente längs im Horn, quer, im Außenraum; radius = Außenradius / halbe Mundbreite
 * @param throatCap  Hals als Kugelkappe (Kontrolle an der atmenden Halbkugel)
 * @param rigidEnd   ohne Außenraum, Ende schallhart (Kontrolle am Rohr)
 * @returns {{ re, im }}  akustische Impedanz am Hals [Pa·s/m³]: mittlerer Druck / Volumenfluss
 */
export function throatImpedance({ wall, f, c, rho, mesh, throatCap = false, rigidEnd = false }) {
  const { ex, ey, eo, radius } = mesh;
  const k = 2 * Math.PI * f / c, ny = 2 * ey + 1, nx = 2 * ex + 1, nOut = rigidEnd ? 0 : 2 * eo;
  const { P, cols } = hornGrid({ wall, nx, ny, outside: rigidEnd ? 0 : radius, nOut, throatCap, grading: 0 });
  const n = cols * ny, band = 2 * ny + 2, w = band + 1;
  const Ar = new Float64Array(n * w), Ai = new Float64Array(n * w), br = new Float64Array(n);
  const add = (a, b, vr, vi) => { if (b <= a) { Ar[a * w + a - b] += vr; Ai[a * w + a - b] += vi; } };

  // Steifigkeit − k²·Masse, Gewicht 2πy
  const nodes = new Int32Array(9), N = new Float64Array(9), gx = new Float64Array(9), gy = new Float64Array(9), Ke = new Float64Array(81);
  for (let ei = 0; ei < (cols - 1) / 2; ei++) {
    for (let ej = 0; ej < ey; ej++) {
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) nodes[3 * a + b] = (2 * ei + a) * ny + 2 * ej + b;
      Ke.fill(0);
      for (const [s, ws] of GAUSS) {
        for (const [t, wt] of GAUSS) {
          const Ns = shape(s), Nt = shape(t), Ds = dshape(s), Dt = dshape(t);
          let x_s = 0, x_t = 0, y_s = 0, y_t = 0, y = 0;
          for (let m = 0; m < 9; m++) {
            const a = (m / 3) | 0, b = m % 3, X = P[2 * nodes[m]], Y = P[2 * nodes[m] + 1];
            N[m] = Ns[a] * Nt[b];
            x_s += Ds[a] * Nt[b] * X; x_t += Ns[a] * Dt[b] * X;
            y_s += Ds[a] * Nt[b] * Y; y_t += Ns[a] * Dt[b] * Y;
            y += N[m] * Y;
          }
          const det = x_s * y_t - x_t * y_s;
          if (!(det > 0)) throw new Error("Gitter gefaltet: Wandkontur passt nicht zur Anpassung");
          for (let m = 0; m < 9; m++) {
            const a = (m / 3) | 0, b = m % 3, ds = Ds[a] * Nt[b], dt = Ns[a] * Dt[b];
            gx[m] = (y_t * ds - y_s * dt) / det;
            gy[m] = (x_s * dt - x_t * ds) / det;
          }
          const fac = ws * wt * det * 2 * Math.PI * y;
          for (let m = 0; m < 9; m++) for (let q = 0; q <= m; q++) Ke[9 * m + q] += fac * (gx[m] * gx[q] + gy[m] * gy[q] - k * k * N[m] * N[q]);
        }
      }
      for (let m = 0; m < 9; m++) for (let q = 0; q <= m; q++) add(nodes[m], nodes[q], Ke[9 * m + q], 0);
    }
  }

  // Hals: Volumenfluss 1 gleichmäßig über die Fläche, rechte Seite ∮ v·jωρ·u dS (rein imaginär; reell gerechnet, am Ende ·jωρ)
  let S = 0;
  for (let ej = 0; ej < ey; ej++) {
    for (const [t, wt] of GAUSS) {
      const Nt = shape(t), Dt = dshape(t);
      let x_t = 0, y_t = 0, y = 0;
      for (let b = 0; b < 3; b++) {
        const node = 2 * ej + b;
        x_t += Dt[b] * P[2 * node]; y_t += Dt[b] * P[2 * node + 1]; y += Nt[b] * P[2 * node + 1];
      }
      const dS = 2 * Math.PI * y * Math.hypot(x_t, y_t) * wt;
      S += dS;
      for (let b = 0; b < 3; b++) br[2 * ej + b] += Nt[b] * dS;
    }
  }
  for (let j = 0; j < ny; j++) br[j] /= S;

  // Außenrand: −∮ v·∂p/∂r dS mit ∂p/∂r = Σ γ_{2m}·(4m+1)·(∫ p·P_{2m} dμ)·P_{2m}, μ = cos θ ∈ [0, 1], dS = 2πR² dμ
  if (!rigidEnd) {
    const first = (cols - 1) * ny, cx = wall.at(-1)[0], R = radius * wall.at(-1)[1];
    const modes = Math.min(Math.ceil((k * R + 12) / 2), ey + 2);   // l = 0, 2, …, 2·modes
    const F = Array.from({ length: modes + 1 }, () => new Float64Array(ny));
    for (let ej = 0; ej < ey; ej++) {
      for (const [t, wt] of GAUSS5) {
        const Nt = shape(t), Dt = dshape(t);
        let x = 0, y = 0, x_t = 0, y_t = 0;
        for (let b = 0; b < 3; b++) {
          const node = first + 2 * ej + b;
          x += Nt[b] * P[2 * node]; y += Nt[b] * P[2 * node + 1];
          x_t += Dt[b] * P[2 * node]; y_t += Dt[b] * P[2 * node + 1];
        }
        const r = Math.hypot(x - cx, y), mu = (x - cx) / r;
        const dmu = wt * Math.abs((x_t * y - y_t * (x - cx)) * y) / (r * r * r);   // |dμ/dt|
        const Pl = legendre(mu, 2 * modes + 1);
        for (let m = 0; m <= modes; m++) for (let b = 0; b < 3; b++) F[m][2 * ej + b] += Nt[b] * Pl[2 * m] * dmu;
      }
    }
    const gamma = outgoing(k, R, 2 * modes);
    for (let m = 0; m <= modes; m++) {
      const [gr, gi] = gamma[2 * m], fac = -2 * Math.PI * R * R * (4 * m + 1);
      for (let a = 0; a < ny; a++) for (let b = 0; b <= a; b++) add(first + a, first + b, fac * gr * F[m][a] * F[m][b], fac * gi * F[m][a] * F[m][b]);
    }
  }

  const load = br.slice(0, ny);
  const bi = new Float64Array(n);
  solveComplexBanded(Ar, Ai, br, bi, n, band);

  // p = jωρ·(br + j·bi), Z = mittlerer Druck / 1
  let sr = 0, si = 0;
  for (let j = 0; j < ny; j++) { sr += load[j] * br[j]; si += load[j] * bi[j]; }
  const wr = 2 * Math.PI * f * rho;
  return { re: -wr * si, im: wr * sr };
}

/** LDLᵀ ohne Pivotsuche für eine komplexe symmetrische Bandmatrix (A[i][d] = Eintrag (i, i−d)), Lösung in b. */
function solveComplexBanded(Ar, Ai, br, bi, n, band) {
  const w = band + 1, cr = new Float64Array(band + 1), ci = new Float64Array(band + 1);
  for (let j = 0; j < n; j++) {
    const dr = Ar[j * w], di = Ai[j * w], norm = dr * dr + di * di;
    if (!(norm > 0)) throw new Error("Matrix singulär");
    const ir = dr / norm, ii = -di / norm, last = Math.min(n - 1, j + band) - j;
    for (let a = 1; a <= last; a++) { cr[a] = Ar[(j + a) * w + a]; ci[a] = Ai[(j + a) * w + a]; }
    for (let a = 1; a <= last; a++) {
      const lr = cr[a] * ir - ci[a] * ii, li = cr[a] * ii + ci[a] * ir;
      const row = (j + a) * w;
      Ar[row + a] = lr; Ai[row + a] = li;
      if (lr === 0 && li === 0) continue;
      for (let m = 1; m <= a; m++) {
        Ar[row + a - m] -= lr * cr[m] - li * ci[m];
        Ai[row + a - m] -= lr * ci[m] + li * cr[m];
      }
    }
  }
  for (let i = 0; i < n; i++) {
    let sr = br[i], si = bi[i];
    for (let d = Math.min(i, band); d >= 1; d--) {
      const lr = Ar[i * w + d], li = Ai[i * w + d], vr = br[i - d], vi = bi[i - d];
      sr -= lr * vr - li * vi; si -= lr * vi + li * vr;
    }
    br[i] = sr; bi[i] = si;
  }
  for (let i = 0; i < n; i++) {
    const dr = Ar[i * w], di = Ai[i * w], norm = dr * dr + di * di;
    const vr = br[i], vi = bi[i];
    br[i] = (vr * dr + vi * di) / norm; bi[i] = (vi * dr - vr * di) / norm;
  }
  for (let i = n - 1; i >= 0; i--) {
    let sr = br[i], si = bi[i];
    for (let d = 1; d <= band && i + d < n; d++) {
      const lr = Ar[(i + d) * w + d], li = Ai[(i + d) * w + d], vr = br[i + d], vi = bi[i + d];
      sr -= lr * vr - li * vi; si -= lr * vi + li * vr;
    }
    br[i] = sr; bi[i] = si;
  }
}
