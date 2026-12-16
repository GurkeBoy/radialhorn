/**
 * Wand aus Traktrix, Übergang (Klothoide oder Kreisbogen) und gerader Wand – das horizontale Profil, das rundes Horn (Meridian) und
 * Radialhorn (Draufsicht) teilen, als Formel; dazu der Mundabschluss nach rim.js (Außenkante E, Beginn S der äußeren Geraden).
 */
import { traktrixPoints, clothoidPoints, xN, zN } from "../../src/horn-math.js";
import { rimEnd, rimDelta } from "../../src/rim.js";
import { oc, segment, fitForm, angleForm, EPS_FORM } from "./kern.mjs";

/**
 * Kurve aus der Formel, u ∈ [0, 1] in Laufrichtung: P(u) = [x, z], D(u) = dP/du, D2(u) = d²P/du². Die Traktrix analytisch
 * (P(t) = r0·[sech t, zN(tTh) − t + tanh t]); Seitenprofil des Radialhorns über die Höhenfunktion (sideForm in P3).
 */
export function traktrixForm(s) {
  const r0 = s.r0, z0 = zN(s.tTh), dt = s.tEnd - s.tTh, T = u => s.tTh + dt * u;
  return {
    P: u => { const t = T(u); return [r0 * xN(t), r0 * (z0 - zN(t))]; },
    D: u => { const t = T(u), sh = 1 / Math.cosh(t), th = Math.tanh(t); return [-r0 * sh * th * dt, -r0 * th * th * dt]; },
    D2: u => { const t = T(u), sh = 1 / Math.cosh(t), th = Math.tanh(t); return [r0 * (sh * th * th - sh ** 3) * dt * dt, -2 * r0 * th * sh * sh * dt * dt]; },
  };
}
/**
 * Übergang Traktrix → Gerade als Formel (Klothoide: Krümmung linear von κ0 auf κ1 = 0; Kreisbogen: κ1 = κ0): θ(σ) = θ0 + κ0·σ +
 * (κ1 − κ0)·σ²/2ℓ. Gemessen: die 64 Simpson-Schritte der App weichen höchstens 2,2·10⁻⁸ mm von 65 536 Schritten ab – die App-Rechnung
 * ist damit genau genug, um als Formel zu gelten.
 */
export function transitionForm(c) {
  const L = c.length, k0 = c.kappa0, k1 = c.kappa1 ?? 0;
  return angleForm(c.start, L, sg => c.theta0 + k0 * sg + (k1 - k0) * sg * sg / (2 * L), sg => k0 + (k1 - k0) * sg / L);
}
/**
 * Schwelle der App (innerWall), ob es eine gerade Wand gibt. Befund: solveHorn liefert bei Lₜ = L nicht Ls = 0, sondern 1,8e-7 mm –
 * beim Umbau in solveHorn beheben, dann hier s.Ls > 0.
 */
export const LS_APP = 1e-3;
/**
 * Wand im Meridian (rund) bzw. in der Draufsicht (radial) vom Throat zum Mund: Traktrix und Klothoide als B-Spline exakt durch die
 * Formelpunkte, Tangenten aus der Konstruktion (Traktrix analytisch; Klothoide beginnt in der Richtung des Traktrix-Endes und endet in der
 * Richtung der geraden Wand), gerade Wand exakt. Gemessen: das Traktrix-Ende hat in allen Fällen genau die Richtung der geraden Wand.
 */
export function wallEdges(s, rt, log) {
  const a = s.alpha2, dir = [Math.sin(a), Math.cos(a)], nrm = [Math.cos(a), -Math.sin(a)];
  const wall = [], forms = [], tp = traktrixPoints(s, 400), kp = clothoidPoints(s, 400);
  if (tp.length) {
    const tf = traktrixForm(s), f = fitForm(tf, 0, 1);
    wall.push(f.edge); forms.push(tf); log.traktrix = f.maxDev; log.traktrixStuetzpunkte = f.stuetzpunkte;
    // Krümmungsradius der B-Spline gegen die Formel (P(t) = r0·[sech t, z0 − t + tanh t]), größte relative Abweichung
    const ad = new oc.BRepAdaptor_Curve(f.edge), ua = ad.FirstParameter(), ub = ad.LastParameter();
    const Rf = x => { const t = Math.acosh(Math.max(1, s.r0 / x)), sh = 1 / Math.cosh(t), th = Math.tanh(t), d1 = [-sh * th, -(th * th)], d2 = [sh * th * th - sh ** 3, -2 * th * sh * sh];
      return s.r0 * Math.hypot(...d1) ** 3 / Math.abs(d1[0] * d2[1] - d1[1] * d2[0]); };
    log.traktrixKruemmung = 0;
    for (let k = 0; k <= 2000; k++) { const q = new oc.gp_Pnt(), v1 = new oc.gp_Vec(), v2 = new oc.gp_Vec(); ad.D2(ua + (ub - ua) * k / 2000, q, v1, v2);
      const R = Math.hypot(v1.X(), v1.Z()) ** 3 / Math.abs(v1.X() * v2.Z() - v1.Z() * v2.X()), rf = Rf(q.X());
      log.traktrixKruemmung = Math.max(log.traktrixKruemmung, Math.abs(R - rf) / rf); }
    if (kp.length) {
      // Übergang (Klothoide oder Bogen) als Formel; Endpunkt exakt der Beginn der geraden Wand (wie clothoidPoints in der App)
      const cf = transitionForm(s.clothoid), g = fitForm(cf, 0, 1, EPS_FORM, { p0: tp.at(-1), p1: kp.at(-1) });
      wall.push(g.edge); forms.push(cf); log.uebergang = g.maxDev; log.uebergangStuetzpunkte = g.stuetzpunkte;
      // gemessen, nicht angenommen: Knick zwischen Traktrix-Ende und Übergangsbeginn, Lücke am Ende zur Formel
      const a = tf.D(1), b = cf.D(0);
      log.knickTraktrixUebergang = Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]));
      const e = cf.P(1); log.uebergangEndeLuecke = Math.hypot(e[0] - kp.at(-1)[0], e[1] - kp.at(-1)[1]);
    }
  }
  const T = [...tp, ...kp].at(-1) ?? [rt, 0], straight = s.Ls > LS_APP, M = straight ? [s.xMouth, s.zMouth] : T;
  if (straight) { wall.push(segment(T, M)); forms.push(null); }
  return { wall, forms, M, T, dir, nrm };
}
// ── neu: aus der Formel ────────────────────────────────────────────────

/**
 * Außenkante E der Stirnfläche am Mund nach rim.js; S = Beginn der äußeren Geraden. Im Bau aus dem Versatz (startOf: bei Faltung die
 * Ecke, sonst Versatz des Beginns T der geraden Wand), in der Prüfung aus der Hüllkurve (outerParallelStart, wie contourRight in der App).
 */
export function mouthEdgeOuter(s, M, S, t) {
  const a = s.alpha2, E = rimEnd(M, a, t, rimDelta(s.rim, a), S);
  if (E[0] === S[0] && E[1] === S[1]) E.isS = true;
  return E;
}
/**
 * Beginn der äußeren Geraden aus der Hüllkurve env(z) (Prüfung, unabhängig vom Versatz-Code; Verfahren wie contourRight): ab dem Versatz
 * des Geradenbeginns T, solange die Hüllkurve außerhalb der Parallelen L liegt (Faltung: Kreise früherer Wandpunkte reichen weiter), per
 * Halbierung bis zum Übergang. 1·10⁻⁹ mm: nur Rundung – ohne Faltung liegt die Hüllkurve der Polygonpunkte nie außerhalb von L.
 */
export function outerParallelStart(env, T, t, a) {
  const xs = T[0] + t * Math.cos(a), zs = T[1] - t * Math.sin(a), L = z => xs + (z - zs) * Math.tan(a), above = z => env(z) - L(z) > 1e-9;
  if (!above(zs)) return [xs, zs];
  let lo = zs, hi = zs + t;
  while (above(hi)) { lo = hi; hi += t; }
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; above(m) ? (lo = m) : (hi = m); }
  return [L(hi), hi];
}
