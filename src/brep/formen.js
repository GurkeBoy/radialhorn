/**
 * Formeln der Wandkurven für den STEP-Export aus den Formeln („Formel statt Netz“, Review 2026-12) – reine Rechnung ohne OpenCascade.
 * Eine Kurvenformel ist { P(u), D(u), D2(u) } mit u ∈ [0, 1] in Laufrichtung, P = [x, z] (x: Abstand von der Achse bzw. Breite, z: Hornachse).
 */
import { xN, zN, hasClothoid, SOLVE_TOL } from "../horn-math.js";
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
 * Gekrümmte Stücke der Innenwand ab dem Throat [rt, 0] mit ihrer Länge: Traktrix, dann der Übergangsbogen. Passt der Übergangsbogen gerade so,
 * beginnt er am Throat, und von der Traktrix bleibt nur der Rest der Suche (SOLVE_TOL; Lₜ 60, Klothoide 150: 5·10⁻⁷ mm). Als eigenes Stück gäbe
 * das eine Fläche ohne Breite (drei Flächen an einer Kante, 2026-12-23): dann entfällt es, und der Bogen beginnt genau am Throat (Anfang
 * gerade auf den Throat gezogen, das Ende bleibt).
 */
export function entrancePieces(s, rt) {
  const lenOf = t => s.r0 * Math.log(Math.cosh(s.tTh) / Math.cosh(t)), trak = lenOf(s.tEnd), empty = hasClothoid(s) && trak < SOLVE_TOL;
  const pieces = empty ? [] : [{ name: "traktrix", ...traktrixForm(s), length: trak, lengthTo: u => lenOf(s.tTh + (s.tEnd - s.tTh) * u) }];
  if (hasClothoid(s)) {
    const c = s.clothoid, f = transitionForm(c), dx = empty ? rt - c.start[0] : 0, dz = empty ? -c.start[1] : 0;
    pieces.push({ name: "übergang", ...f, length: c.length, lengthTo: u => c.length * u,
      ...(empty && { P: u => { const [x, z] = f.P(u); return [x + (1 - u) * dx, z + (1 - u) * dz]; }, D: u => { const [x, z] = f.D(u); return [x - dx, z - dz]; } }) });
  }
  return pieces;
}

/**
 * Außenwand (Draufsicht) an einer Wand, die dicker ist als der Krümmungsradius am Ende der Traktrix: die Parallele läuft dort in eine Schlaufe.
 * Außenwand ist die Hüllkurve der Kreise vom Radius t (contourRight im Netz): Parallele der Traktrix bis zum Schnitt X mit der Parallele der
 * geraden Wand, ab dort diese; in X bleibt eine Innenkante. Der Abstand d(u) der Parallele von der Parallele der Geraden fällt ab dem Throat bis zur
 * Spitze der Schlaufe (Krümmungsradius = t) und steigt danach bis 0 an der Naht: d = 0 liegt genau einmal davor.
 * @param pieces  entrancePieces
 * @param dir     Richtung der geraden Wand [sin α, cos α]
 * @returns {{ ua, foot, X }} | null (keine Schlaufe): ua Stelle auf der Traktrix, foot Fußpunkt von X auf der geraden Wand als Abstand ab der
 *   Naht [mm]
 */
export function wallFold(pieces, dir, t) {
  const p = pieces.at(-1);
  if (p?.name !== "traktrix") return null;
  const radius = u => { const D = p.D(u), Q = p.D2(u), n = Math.hypot(D[0], D[1]); return n * n * n / (Q[0] * D[1] - Q[1] * D[0]); };
  if (!(radius(1) < t)) return null;
  const root = (g, a, b) => { for (let i = 0; i < 100; i++) { const m = (a + b) / 2; if (g(m) > 0) a = m; else b = m; } return (a + b) / 2; };
  const T = p.P(1), off = u => { const [x, z] = p.P(u), D = p.D(u), n = Math.hypot(D[0], D[1]); return [x + t * D[1] / n, z - t * D[0] / n]; };
  const d = u => { const [x, z] = off(u); return (x - T[0]) * dir[1] - (z - T[1]) * dir[0] - t; };
  if (!(radius(0) > t && d(0) > 0)) throw new Error("Wandstärke: die Parallele der Traktrix liegt ganz hinter der Parallele der Geraden (nicht abgedeckt)");
  const ua = root(d, 0, root(u => radius(u) - t, 0, 1)), X = off(ua);
  return { ua, X, foot: (X[0] - T[0]) * dir[0] + (X[1] - T[1]) * dir[1] };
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
