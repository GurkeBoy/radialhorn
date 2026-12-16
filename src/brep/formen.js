/**
 * Formeln der Wandkurven für den STEP-Export aus den Formeln („Formel statt Netz“, Review 2026-12) – reine Rechnung ohne OpenCascade.
 * Eine Kurvenformel ist { P(u), D(u), D2(u) } mit u ∈ [0, 1] in Laufrichtung, P = [x, z] (x: Abstand von der Achse bzw. Breite, z: Hornachse).
 */
import { xN, zN } from "../horn-math.js";
import { rimEnd, rimDelta } from "../rim.js";

/** Genauigkeitsziel (Nutzer 2026-12-11): größte Abweichung jeder angenäherten Kurve gegen ihre Formel, in mm. */
export const EPS_FORM = 1e-5;

/**
 * Kurve über ihren Tangentenwinkel, u ∈ [0, 1], Bogenlänge σ = L·u: Richtung [sin θ(σ), cos θ(σ)] (θ von der z-Achse zur ersten
 * Koordinate), Lage P = start + ∫ Richtung dσ durch Simpson-Integration – von einer Tabelle mit 4096 Schritten aus und einem
 * Simpson-Schritt bis σ. theta und dtheta (= Krümmung) analytisch.
 */
export function angleForm(start, L, theta, dtheta) {
  const NT = 4096, ds = L / NT, tab = [[start[0], start[1]]];
  for (let k = 0; k < NT; k++) {
    const a = theta(k * ds), m = theta((k + 0.5) * ds), b = theta((k + 1) * ds), q = tab[k];
    tab.push([q[0] + ds / 6 * (Math.sin(a) + 4 * Math.sin(m) + Math.sin(b)), q[1] + ds / 6 * (Math.cos(a) + 4 * Math.cos(m) + Math.cos(b))]);
  }
  return {
    P: u => {
      const sg = Math.max(0, Math.min(L, L * u)), k = Math.min(NT - 1, Math.floor(sg / ds)), s0 = k * ds, h = sg - s0;
      const a = theta(s0), m = theta(s0 + h / 2), b = theta(sg);
      return [tab[k][0] + h / 6 * (Math.sin(a) + 4 * Math.sin(m) + Math.sin(b)), tab[k][1] + h / 6 * (Math.cos(a) + 4 * Math.cos(m) + Math.cos(b))];
    },
    D: u => { const t = theta(L * u); return [L * Math.sin(t), L * Math.cos(t)]; },
    D2: u => { const t = theta(L * u), w = dtheta(L * u) * L * L; return [w * Math.cos(t), -w * Math.sin(t)]; },
  };
}

/** Traktrix analytisch: P(t) = r0·[sech t, zN(tTh) − zN(t)], t von tTh bis tEnd. */
export function traktrixForm(s) {
  const r0 = s.r0, z0 = zN(s.tTh), dt = s.tEnd - s.tTh, T = u => s.tTh + dt * u;
  return {
    P: u => { const t = T(u); return [r0 * xN(t), r0 * (z0 - zN(t))]; },
    D: u => { const t = T(u), sh = 1 / Math.cosh(t), th = Math.tanh(t); return [-r0 * sh * th * dt, -r0 * th * th * dt]; },
    D2: u => { const t = T(u), sh = 1 / Math.cosh(t), th = Math.tanh(t); return [r0 * (sh * th * th - sh ** 3) * dt * dt, -2 * r0 * th * sh * sh * dt * dt]; },
  };
}

/**
 * Übergang Traktrix → Gerade (Klothoide: Krümmung linear von κ0 auf κ1 = 0; Kreisbogen: κ1 = κ0): θ(σ) = θ0 + κ0·σ + (κ1 − κ0)·σ²/2ℓ.
 * Gemessen (Prototyp): die 64 Simpson-Schritte der App weichen höchstens 2,2·10⁻⁸ mm von 65 536 Schritten ab.
 */
export function transitionForm(c) {
  const L = c.length, k0 = c.kappa0, k1 = c.kappa1 ?? 0;
  return angleForm(c.start, L, sg => c.theta0 + k0 * sg + (k1 - k0) * sg * sg / (2 * L), sg => k0 + (k1 - k0) * sg / L);
}

/**
 * Schwelle der App (innerWall), ob es eine gerade Wand gibt. Befund (Prototyp): solveHorn liefert bei Lₜ = L nicht Ls = 0, sondern
 * 1,8e-7 mm – beim Umbau von solveHorn beheben, dann hier s.Ls > 0.
 */
export const LS_APP = 1e-3;

/** Außenkante E der Stirnfläche am Mund nach rim.js; S = Beginn der äußeren Geraden. E.isS: E fällt auf S (gerade Wand zu kurz). */
export function mouthEdgeOuter(s, M, S, t) {
  const a = s.alpha2, E = rimEnd(M, a, t, rimDelta(s.rim, a), S);
  if (E[0] === S[0] && E[1] === S[1]) E.isS = true;
  return E;
}
