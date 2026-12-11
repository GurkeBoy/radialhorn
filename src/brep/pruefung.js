/**
 * Prüfung eines aus den Formeln gebauten Körpers gegen die Formel, unabhängig von seinem Aufbau (Tests; erprobt im Prototyp). Rund:
 * waagerechte Strahlen von der Achse nach außen – innen muss die Wand auf dem Profil liegen, außen auf der Hüllkurve aller Kreise vom
 * Radius t um das Profil (Definition der Wandstärke); am Mund Strahlen parallel zur geraden Wand gegen die Stirnfläche nach rim.js.
 */
import { traktrixPoints, clothoidPoints } from "../horn-math.js";
import { LS_APP, mouthEdgeOuter } from "./formen.js";

/** Hüllkurve nach außen: zu jedem z der größte Wert q.u + √(t² − (z − q.z)²) über die Punkte q = [u, z] eines dichten Polygonzugs. */
export const envelope = (pts, t) => z => {
  let best = -Infinity;
  for (const [u, zq] of pts) { const dz = z - zq; if (Math.abs(dz) <= t) best = Math.max(best, u + Math.sqrt(t * t - dz * dz)); }
  return best;
};
/** Punkte einer Strecke von A nach B (ohne A) im Abstand ≤ 0,02 mm: Hüllkurven-Fehler der Prüfung ≤ Δ²/(8t) ≈ 3·10⁻⁶ mm bei t = 20. */
export const densLine = (A, Bp) => {
  const n = Math.max(1, Math.ceil(Math.hypot(Bp[0] - A[0], Bp[1] - A[1]) / 0.02));
  return Array.from({ length: n }, (_, i) => [A[0] + (Bp[0] - A[0]) * (i + 1) / n, A[1] + (Bp[1] - A[1]) * (i + 1) / n]);
};
/** Lineare Auswertung eines nach z geordneten Polygonzugs [u, z]. */
export const along = pts => z => {
  const i = pts.findIndex(q => q[1] >= z);
  if (i <= 0) return pts[Math.max(i, 0)][0];
  const [u1, z1] = pts[i - 1], [u2, z2] = pts[i];
  return u1 + (u2 - u1) * (z - z1) / (z2 - z1);
};
/**
 * Beginn der äußeren Geraden aus der Hüllkurve env(z) (unabhängig vom Versatz-Code; Verfahren wie contourRight in der App): ab dem
 * Versatz des Geradenbeginns T, solange die Hüllkurve außerhalb der Parallelen liegt (Faltung), per Halbierung bis zum Übergang.
 * 1·10⁻⁹ mm: nur Rundung – ohne Faltung liegt die Hüllkurve der Polygonpunkte nie außerhalb der Parallelen.
 */
export function outerParallelStart(env, T, t, a) {
  const xs = T[0] + t * Math.cos(a), zs = T[1] - t * Math.sin(a), L = z => xs + (z - zs) * Math.tan(a), above = z => env(z) - L(z) > 1e-9;
  if (!above(zs)) return [xs, zs];
  let lo = zs, hi = zs + t;
  while (above(hi)) { lo = hi; hi += t; }
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (above(m)) lo = m; else hi = m; }
  return [L(hi), hi];
}

/** Abschnitte [min, max] des Körpers auf der Strecke a → b ([x, h, z]) in der Koordinate k, sortiert. */
function hits(kit, body, a, b, k) {
  const { oc } = kit, e = new oc.BRepBuilderAPI_MakeEdge(new oc.gp_Pnt(...a), new oc.gp_Pnt(...b)).Edge();
  return kit.parts(kit.common(e, body), "TopAbs_EDGE").map(x => {
    const ad = new oc.BRepAdaptor_Curve(oc.TopoDS.Edge(x)), p = ad.Value(ad.FirstParameter()), q = ad.Value(ad.LastParameter());
    const v = [[p.X(), q.X()], [p.Y(), q.Y()], [p.Z(), q.Z()]][k];
    return [Math.min(...v), Math.max(...v)];
  }).sort((x, y) => x[0] - y[0]);
}

/**
 * Mundabschluss gegen rim.js: Strahlen parallel zur geraden Wand im Abstand f·t (f 0,02 … 0,98) von der Innenwand, ringsum; jeder läuft
 * vom Wandinneren zum Mund und muss genau auf der Strecke M → E austreten (ein Wandstück). Abweichung entlang des Strahls und senkrecht
 * zur Stirnfläche.
 */
function mouthCheck(kit, body, M, T, E, a, t) {
  const { oc } = kit, dir = [Math.sin(a), Math.cos(a)], nrm = [Math.cos(a), -Math.sin(a)];
  const len = Math.hypot(E[0] - M[0], E[1] - M[1]), D = [(E[0] - M[0]) / len, (E[1] - M[1]) / len];
  const cr = (u, v) => u[0] * v[1] - u[1] * v[0], straightLen = Math.hypot(M[0] - T[0], M[1] - T[1]), sin = Math.abs(cr(dir, D));
  const place = (q, phi) => [q[0] * Math.cos(phi), q[0] * Math.sin(phi), q[1]];
  const r = { mundStrahlen: 0, mund: 0, mundSenkrecht: 0 };
  for (const f of [0.02, 0.1, 0.3, 0.5, 0.7, 0.9, 0.98]) {
    const O = [M[0] + f * t * nrm[0], M[1] + f * t * nrm[1]];
    const vExit = cr([M[0] - O[0], M[1] - O[1]], D) / cr(dir, D);          // O + v·dir liegt auf M + u·D
    const v0 = Math.max(vExit - 20, -0.999 * straightLen);                  // nur in der geraden Wand
    if (!(v0 < vExit)) throw new Error(`Mundprüfung: keine gerade Wand vor der Stirnfläche bei f ${f}`);
    for (let k = 0; k < 8; k++) {
      const phi = k * Math.PI / 4, at = v => place([O[0] + v * dir[0], O[1] + v * dir[1]], phi), A = at(v0), X = at(vExit);
      const segs = kit.parts(kit.common(new oc.BRepBuilderAPI_MakeEdge(new oc.gp_Pnt(...A), new oc.gp_Pnt(...at(vExit + 50))).Edge(), body), "TopAbs_EDGE");
      if (segs.length !== 1) throw new Error(`Mundprüfung: Strahl f ${f}, φ ${k * 45}° trifft ${segs.length} Wandstücke`);
      const ad = new oc.BRepAdaptor_Curve(oc.TopoDS.Edge(segs[0]));
      const far = [ad.Value(ad.FirstParameter()), ad.Value(ad.LastParameter())].map(p => [p.X(), p.Y(), p.Z()])
        .sort((p, q) => Math.hypot(q[0] - A[0], q[1] - A[1], q[2] - A[2]) - Math.hypot(p[0] - A[0], p[1] - A[1], p[2] - A[2]))[0];
      const dev = Math.hypot(far[0] - X[0], far[1] - X[1], far[2] - X[2]);
      r.mundStrahlen++;
      r.mund = Math.max(r.mund, dev);
      r.mundSenkrecht = Math.max(r.mundSenkrecht, dev * sin);
    }
  }
  return r;
}

/**
 * Schale des runden Horns gegen die Formel (Körper in App-Koordinaten). Ergebnis: größte Abweichungen [mm] innen/außen entlang der Strahlen
 * und senkrecht zur Wand, am Mund (ohne Mundflansch, mit gerader Wand) entlang der Strahlen und senkrecht zur Stirnfläche.
 */
export function roundFormulaCheck(kit, d, body) {
  const { s, rt, wall: t } = d, N = 20000;
  const wallPts = [[rt, -2 * t], ...traktrixPoints(s, N), ...clothoidPoints(s, N).slice(1)];
  const T = wallPts.at(-1), straight = s.Ls > LS_APP, M = straight ? [s.xMouth, s.zMouth] : T, a = s.alpha2;
  if (straight) wallPts.push(...densLine(T, M));
  wallPts.push(...densLine(M, [M[0] + 2 * t * Math.sin(a), M[1] + 2 * t * Math.cos(a)]));
  const xIn = along(wallPts), xOut = envelope(wallPts, t);
  // waagerechte Strahlen nur, solange außen die Wand liegt: bis zur Außenkante E der Stirnfläche bzw. bis vor den Mundflansch
  const Tw = straight ? (clothoidPoints(s, 2).at(-1) ?? traktrixPoints(s, 2).at(-1) ?? [rt, 0]) : M, Sw = outerParallelStart(xOut, Tw, t, a);
  const zMax = Math.min(straight ? mouthEdgeOuter(s, M, Sw, t)[1] : M[1] - t, d.mouthFlange ? d.mouthFlange.z0 : Infinity) - 0.5;
  const r = { strahlen: 0, innen: 0, aussen: 0, innenSenkrecht: 0, aussenSenkrecht: 0 };
  // Abstand senkrecht zur Wand = Abstand entlang des Strahls · |Normale·Strahl| = Δx / √(1 + (dx/dz)²)
  const cosOf = (f, z) => 1 / Math.hypot(1, (f(z + 0.05) - f(z - 0.05)) / 0.1);
  for (let i = 0; i <= 15; i++) {
    const z = 0.5 + (zMax - 0.5) * i / 15;
    for (const k of [0, 1]) {
      const segs = hits(kit, body, [0, 0, z], k ? [0, 10000, z] : [10000, 0, z], k);
      if (segs.length !== 1) throw new Error(`Formelprüfung: Strahl bei z ${z.toFixed(1)} trifft ${segs.length} Wandstücke`);
      const di = Math.abs(segs[0][0] - xIn(z)), da = Math.abs(segs[0][1] - xOut(z));
      r.strahlen++;
      r.innen = Math.max(r.innen, di); r.aussen = Math.max(r.aussen, da);
      r.innenSenkrecht = Math.max(r.innenSenkrecht, di * cosOf(xIn, z)); r.aussenSenkrecht = Math.max(r.aussenSenkrecht, da * cosOf(xOut, z));
    }
  }
  if (!d.mouthFlange && straight) Object.assign(r, mouthCheck(kit, body, M, Tw, mouthEdgeOuter(s, M, Sw, t), a, t));
  return r;
}

/**
 * Luftvolumen des runden Horns gegen die Formel: waagerechte Strahlen von der Achse, Radius gegen das Profil (unterhalb der Mundkante) bzw.
 * gegen die Mundkappe (Kugel um den Fokus); Ergebnis: größte Abweichung senkrecht zur Fläche [mm]. Über das Volumen geht das nicht: BRepGProp rechnet die gedrehten B-Spline-Flächen je nach
 * Genauigkeitsvorgabe auf ≈ 2·10⁻⁵ relativ verschieden (gemessen 2026-12-11, kurzes Horn: Δ 27,3 / 28,6 / −1,6 mm³ bei 1e-5 / 1e-7 / 1e-9;
 * eine gedrehte Kugel exakt), mehr als die Baugenauigkeit EPS_FORM · Oberfläche.
 */
export function roundAirCheck(kit, d, body) {
  const { s, rt } = d, N = 20000, pts = [[rt, 0], ...traktrixPoints(s, N), ...clothoidPoints(s, N).slice(1)];
  if (s.Ls > LS_APP) pts.push(...densLine(pts.at(-1), [s.xMouth, s.zMouth]));
  const zM = pts.at(-1)[1], top = s.zFocus + s.arcR, xIn = along(pts), cap = z => Math.sqrt(Math.max(0, s.arcR ** 2 - (z - s.zFocus) ** 2));
  // senkrecht zur Wand: Abstand entlang des Strahls · |Normale·Strahl| (wie roundFormulaCheck)
  const cosOf = (fn, z) => 1 / Math.hypot(1, (fn(z + 0.05) - fn(z - 0.05)) / 0.1);
  const r = { strahlen: 0, wand: 0, kappe: 0 };
  for (let i = 0; i <= 23; i++) {
    const inWall = i < 16, z = inWall ? 0.5 + (zM - 1) * i / 15 : zM + 0.5 + (top - zM - 1) * (i - 16) / 7;
    for (const k of [0, 1]) {
      const segs = hits(kit, body, [0, 0, z], k ? [0, 10000, z] : [10000, 0, z], k);
      if (segs.length !== 1) throw new Error(`Luftprüfung: Strahl bei z ${z.toFixed(1)} trifft ${segs.length} Stücke`);
      const fn = inWall ? xIn : cap, dev = Math.abs(segs[0][1] - fn(z)) * cosOf(fn, z);
      r.strahlen++;
      if (inWall) r.wand = Math.max(r.wand, dev); else r.kappe = Math.max(r.kappe, dev);
    }
  }
  return r;
}
