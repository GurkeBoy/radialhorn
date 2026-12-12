/**
 * Prüfung eines aus den Formeln gebauten Körpers gegen die Formel, unabhängig von seinem Aufbau (Tests; erprobt im Prototyp). Rund:
 * waagerechte Strahlen von der Achse nach außen – innen muss die Wand auf dem Profil liegen, außen auf der Hüllkurve aller Kreise vom
 * Radius t um das Profil (Definition der Wandstärke); am Mund Strahlen parallel zur geraden Wand gegen die Stirnfläche nach rim.js.
 */
import { traktrixPoints, clothoidPoints } from "../horn-math.js";
import { LS_APP, mouthEdgeOuter } from "./formen.js";
import { grid } from "./huelle.js";

const add = (p, n, k) => [p[0] + k * n[0], p[1] + k * n[1], p[2] + k * n[2]];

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

// ── Oval und rechteckig (huelle.js) ──

const QUADS = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
const quad = (p, q) => [p[0] * q[0], p[1] * q[1], p[2]];

/**
 * Normalenstrahlen je Stück (innen auf der Formelwand, außen genau t weiter, nur wo das Stück P → O stehen bleibt) und Mundstrahlen in
 * der Wand gegen die Stirnfläche aus der Formel; alle Strahlen in einem Boolean.
 *
 * Jeder Prüfpunkt in einem Viertel, reihum (alle vier kommen vor, die Spiegelung ist mitgeprüft): ein Strahl kostet gegen die großen
 * Spline-Flächen ≈ 0,2–0,45 s (gemessen 2026-12-11; mit allen vier Vierteln je Punkt rechteckig ≈ 7 min je Fall).
 */
export function hullFormulaCheck(F, d, body, w) {
  const { wall: t, mouthFlange: mf } = d, L = w.L, rays = [];
  const r = { strahlen: 0, innen: 0, aussen: 0, mundStrahlen: 0, mund: 0, mundSenkrecht: 0 };
  let i = 0;
  const zFlange = mf ? mf.z0 : Infinity;
  for (const pt of w.patches) for (const u of grid(1, L, 24)) for (const v of grid(0, 1, 6)) {
    const p = pt.P(u, v), n = pt.N(u, v), o = pt.O(u, v);
    if (o[2] < 0.5 || Math.max(p[2], o[2]) > zFlange - 0.5) continue;
    if (!mf && (w.side(p).h > -0.5 || w.side(o).h > -0.5)) continue;
    const q = QUADS[i++ % 4];
    rays.push({ ray: [quad(add(p, n, -2), q), quad(add(o, n, 2), q)], what: `Normalenstrahl ${pt.name} u ${u.toFixed(1)}, v ${v.toFixed(2)}`,
      take: sg => { r.strahlen++; r.innen = Math.max(r.innen, Math.abs(sg[0] - 2)); r.aussen = Math.max(r.aussen, Math.abs(sg[1] - 2 - t)); } });
  }
  if (!mf) for (const pt of w.patches) for (const fr of [0.02, 0.1, 0.3, 0.5, 0.7, 0.9, 0.98]) for (const v of grid(0, 1, 6)) {
    // Kurve C(u) = P + f·t·N in der Wand, Stelle u* auf der Stirnfläche, gerader Strahl entlang der Tangente dort
    const C = u => add(pt.P(u, v), pt.N(u, v), fr * t);
    const h = u => w.side(C(u)).h;
    let u1 = L + 2 * t + 2, u0 = u1;
    while (h(u0) > 0 && u0 > 1) u0 -= 2;
    for (let it = 0; it < 60; it++) { const um = (u0 + u1) / 2; if (h(um) > 0) u1 = um; else u0 = um; }
    const us = (u0 + u1) / 2, X = C(us), X1 = C(us + 1e-4), X0 = C(us - 1e-4), dl = Math.hypot(X1[0] - X0[0], X1[1] - X0[1], X1[2] - X0[2]);
    const dir = [0, 1, 2].map(k => (X1[k] - X0[k]) / dl), at = sv => add(X, dir, sv);
    let a0 = -3, a1 = 3;
    for (let it = 0; it < 60; it++) { const m = (a0 + a1) / 2; if (w.side(at(m)).h > 0) a1 = m; else a0 = m; }
    const sx = (a0 + a1) / 2;
    const q = QUADS[i++ % 4];
    rays.push({ ray: [quad(at(-5), q), quad(at(20), q)], what: `Mundstrahl ${pt.name} f ${fr}, v ${v.toFixed(2)}`, take: sg => {
      const sd = w.side(quad(at(sg[1] - 5), q));
      r.mundStrahlen++; r.mund = Math.max(r.mund, Math.abs(sg[1] - 5 - sx)); r.mundSenkrecht = Math.max(r.mundSenkrecht, Math.abs(sd.h) * sd.cos);
    } });
  }
  const hits = F.rayHitsMany(body, rays.map(x => x.ray));
  rays.forEach((x, k) => {
    if (hits[k].length !== 1) throw new Error(`Formelprüfung: ${x.what} trifft ${hits[k].length} Wandstücke`);
    x.take(hits[k][0]);
  });
  return r;
}

/**
 * Luftvolumen oval/rechteckig: Normalenstrahlen durch die Innenwand (von 2 mm innen nach 2 mm außen) – der Strahl muss genau 2 mm im Körper
 * laufen; die Deckel am Throat und am Mund sind eben und exakt. u mit Abstand zu den Deckeln (der Strahl kippt um höchstens 2 mm in z).
 * Weniger Strahlen als bei der Schale, je Strahl reihum ein Viertel: ein Strahl kostet gegen die großen Spline-Flächen ≈ 0,45 s (gemessen
 * 2026-12-11, rechteckig, Common wie Section, linear in der Zahl), und die Innenflächen kommen aus derselben Rechnung wie bei der Schale
 * (surface(fit)), die hullFormulaCheck dicht prüft; neu am Luftkörper sind Deckel und Nähen. Deckel: Strahlen entlang der Achse durch
 * Throat (z = 0) und Mund (z = L) an Punkten innerhalb des Querschnitts (Randpunkt zur Achse gezogen; die Querschnitte sind konvex).
 */
export function hullAirCheck(F, sec, body) {
  const rays = [], r = { strahlen: 0, wand: 0, deckelStrahlen: 0, deckel: 0 };
  let i = 0;
  for (const pt of sec.patches) for (const u of grid(3, sec.L - 3, 6)) for (const v of grid(0, 1, 2)) {
    const p = pt.P(u, v), n = pt.N(u, v), q = QUADS[i++ % 4];
    rays.push({ ray: [quad(add(p, n, -2), q), quad(add(p, n, 2), q)], what: `Normalenstrahl ${pt.name} u ${u.toFixed(1)}, v ${v.toFixed(2)}`,
      take: sg => { r.strahlen++; r.wand = Math.max(r.wand, Math.abs(sg[0]), Math.abs(sg[1] - 2)); } });
  }
  // Deckel: Strahl von z − 2 nach z + 2; am Throat liegt [2, 4] im Körper, am Mund [0, 2]
  for (const [z, inside] of [[0, [2, 4]], [sec.L, [0, 2]]]) for (const pt of sec.patches) for (const v of grid(0, 1, 2)) for (const f of [0.2, 0.6, 0.95]) {
    const p = pt.P(z, v), q = QUADS[i++ % 4], A = [p[0] * f, p[1] * f, z - 2];
    rays.push({ ray: [quad(A, q), quad([A[0], A[1], z + 2], q)], what: `Deckelstrahl z ${z}, ${pt.name} v ${v}, f ${f}`,
      take: sg => { r.deckelStrahlen++; r.deckel = Math.max(r.deckel, Math.abs(sg[0] - inside[0]), Math.abs(sg[1] - inside[1])); } });
  }
  const hits = F.rayHitsMany(body, rays.map(x => x.ray));
  rays.forEach((x, k) => {
    if (hits[k].length !== 1) throw new Error(`Formelprüfung Luft: ${x.what} trifft ${hits[k].length} Stücke`);
    x.take(hits[k][0]);
  });
  return r;
}
