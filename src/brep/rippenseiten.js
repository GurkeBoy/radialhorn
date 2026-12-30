/**
 * Seitenflächen gekippter Wandrippen als Formel (ohne OpenCascade), für Bau und Prüfung.
 *
 * Beide Seiten einer Rippe richten sich nach ihrer Mitte: Fußpunkt P auf der Bezugsfläche, Höhenrichtung N (Normale dort), quer B. Die Seiten sind
 * die Geraden P ± Dicke/2 · B + λ · N – in jeder Höhe genau die Dicke auseinander. Bis 2026-12-25 nahm jede Seite die Normale an ihrem eigenen
 * Fuß: über einer Kehle liefen sie oben zusammen (gemessen: 2,64 statt 4 mm bei Radius 22,4 und Höhe 15).
 *
 * Eine Regel (rule) ist u → { E, N }: Punkt der Seitenlinie (λ = 0) und Richtung der Geraden.
 */
import { EPS_FORM } from "./formen.js";

/** Punkt der Seitenfläche in der Höhe λ. */
export const onRule = (rule, u, lam) => { const { E, N } = rule(u); return E.map((v, k) => v + lam * N[k]); };

/** Stirn quer zur Rippe zwischen zwei Punkten derselben Stelle (gleiche Richtung N): Form im Grundriss mit Regel. */
export function capForm(r0, r1) {
  const mix = u => r0.E.map((v, k) => v + (r1.E[k] - v) * u), d = [r1.E[0] - r0.E[0], r1.E[2] - r0.E[2]];
  return { P: u => { const E = mix(u); return [E[0], E[2]]; }, D: () => d, rule: u => ({ E: mix(u), N: r0.N }), cuts: () => [], turnsIn: () => false };
}

const det3 = (a, b, c) => a[0] * (b[1] * c[2] - b[2] * c[1]) - b[0] * (a[1] * c[2] - a[2] * c[1]) + c[0] * (a[1] * b[2] - a[2] * b[1]);
const sub = (a, b) => a.map((v, k) => v - b[k]);

/**
 * Gemeinsame Kante zweier Seitenflächen A und B, die sich im Grundriss (λ = 0) bei ua bzw. ub treffen: je Höhe λ auf A der Punkt auf beiden.
 * Laufen beide dort in derselben Geraden (glatter Anschluss, Stirn einer Rippe), ist es diese; sonst die Schnittkurve (die Richtungen zweier
 * Rippen sind verschieden, sie schneiden sich nicht in einer Geraden).
 * @returns λ → { K: Punkt, a: [u, λ] auf A, b: [u, λ] auf B }
 */
export function cornerOf(A, ua, B, ub, [lo, hi], scaleA, scaleB) {
  const gap = lam => Math.hypot(...sub(onRule(A, ua, lam), onRule(B, ub, lam)));
  if (Math.max(gap(lo), gap(hi)) < SAME) return { straight: true, at: lam => { const p = onRule(A, ua, lam), q = onRule(B, ub, lam); return { K: p.map((v, k) => (v + q[k]) / 2), a: [ua, lam], b: [ub, lam] }; } };
  const memo = new Map(), ha = 1e-6 * scaleA, hb = 1e-6 * scaleB;
  const solve = (lam, u0, v0, m0) => {
    let u = u0, v = v0, m = m0, last = Infinity;
    for (let i = 0; i < 60; i++) {
      const F = sub(onRule(A, u, lam), onRule(B, v, m)), e = Math.hypot(...F);
      if (e < EPS_FORM / 100 && e >= last / 2 || e === 0) return [u, v, m];   // bis zum Rauschen der Normalen (≈ 3·10⁻⁹ je mm Höhe)
      last = e;
      const cu = sub(onRule(A, u + ha, lam), onRule(A, u - ha, lam)).map(x => x / (2 * ha)), cv = sub(onRule(B, v - hb, m), onRule(B, v + hb, m)).map(x => x / (2 * hb)), cm = B(v).N.map(x => -x);
      const D = det3(cu, cv, cm), R = F.map(x => -x);
      u += det3(R, cv, cm) / D; v += det3(cu, R, cm) / D; m += det3(cu, cv, R) / D;
      if (![u, v, m].every(Number.isFinite)) break;
    }
    throw new Error("Rippenseiten: Schnitt zweier Seitenflächen nicht gefunden (nicht abgedeckt)");
  };
  // von λ = 0 (dort treffen sie sich im Grundriss) in Schritten nach außen, damit Newton auf demselben Ast bleibt
  const N = 16, start = solve(0, ua, ub, 0), up = [start], down = [start];
  for (let i = 1; i <= N; i++) { up.push(solve(hi * i / N, ...up[i - 1])); down.push(solve(lo * i / N, ...down[i - 1])); }
  return { straight: false, at: lam => {
    if (!memo.has(lam)) {
      const list = lam >= 0 ? up : down, x = lam / (lam >= 0 ? hi : lo) * N, i = Math.min(N - 1, Math.max(0, Math.floor(x))), g = list[i].map((v, k) => v + (list[i + 1][k] - v) * (x - i));
      const [u, v, m] = solve(lam, ...g);
      memo.set(lam, { K: onRule(A, u, lam), a: [u, lam], b: [v, m] });
    }
    return memo.get(lam);
  } };
}
/** Enden zweier Kanten, die dieselbe Gerade meinen: angepasst (≤ EPS_FORM) und beschnitten liegen sie so nah beieinander [mm]. */
const SAME = 1e-4;
