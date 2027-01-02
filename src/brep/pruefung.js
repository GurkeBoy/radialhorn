/**
 * Prüfung eines aus den Formeln gebauten Körpers gegen die Formel, unabhängig von seinem Aufbau (Tests; erprobt im Prototyp). Rund:
 * waagerechte Strahlen von der Achse nach außen – innen muss die Wand auf dem Profil liegen, außen auf der Hüllkurve aller Kreise vom
 * Radius t um das Profil (Definition der Wandstärke); am Mund Strahlen parallel zur geraden Wand gegen die Stirnfläche nach rim.js.
 */
import { bossShapes, ribsAtBosses } from "./zylinder.js";
import { hasRounding, entrancePoints, clothoidPoints, wavefrontAtAxis } from "../horn-math.js";
import { TIP_WIDTH, TIP_MAX_SHARE, MIN_CHANNEL } from "../vanes.js";
import { EPS_FORM, LS_APP, mouthEdgeOuter } from "./formen.js";
import { grid } from "./huelle.js";
import { filletClothoidForm, sideProfile } from "./radial.js";
import { kehleOuterHeight, edgePlan } from "./kanten.js";
import { flangeRim } from "./flansch.js";
import { createSurfaces } from "./flaeche.js";
import { ribPoint, slopeAt, ribThickness, ribPlan } from "./stuetzrippen.js";
import { deckGeometry } from "./wandrippen.js";
import { JOINT_GAP, deckRamps, rampLaw, ROUGH_EPS } from "./wandrippen-rampen.js";
import { outerCrease } from "./kehle.js";
import { onRule } from "./rippenseiten.js";
import { deckSection, endFoot, roundEnds, roundSides } from "./wandrippen-rundung.js";
import { rampShape } from "../plate-body.js";
import { step } from "./fortschritt.js";
import { flankGeometry, matched } from "./seitenrippen.js";
import { morphPlan, morphInner, outerNormal, rowPoint, shellPlan } from "./morph.js";
import { key } from "../mesh-check.js";
import { meshVolume as signedMeshVolume } from "../volume.js";
import { missingSpots } from "./enthalten.js";
import { insideMantleRib, mantleRibCheck, MANTLE_LIMITS } from "./pruefung-mantel.js";

const add = (p, n, k) => [p[0] + k * n[0], p[1] + k * n[1], p[2] + k * n[2]];
/** dicht (Tests) oder dünn (Export, formCheck): Anzahl je Strahlenschar. */
const pick = (dense, many, few) => dense ? many : few;
const MOUTH_F = [0.02, 0.1, 0.3, 0.5, 0.7, 0.9, 0.98], MOUTH_F_FEW = [0.1, 0.5, 0.9];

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
 * Strahlen gebündelt: alle in einem Boolean (flaeche.js rayHitsMany). Je Strahl ein eigener Boolean lässt im wasm-Speicher Zwischendaten
 * liegen (gemessen 2026-12-13 am Radialhorn mit gerundeten Kanten: ≈ 20 MB je Strahl auch nach Freigabe des Boolean-Objekts, die dichte
 * Prüfung +2,3 GB, im zweiten Fall Absturz; gebündelt 80 Strahlen +30 MB). rays: { ray: [A, B], take(segs) }, segs = Abschnitte [s0, s1] in
 * mm ab A.
 */
function shoot(kit, body, rays) {
  if (!rays.length) return;
  const hs = createSurfaces(kit).rayHitsMany(body, rays.map(x => x.ray));
  rays.forEach((x, k) => x.take(hs[k]));
}
/** Abschnitte auf einem achsparallelen Strahl A → B (B[k] > A[k]) als [min, max] der Koordinate k. */
const onAxis = (ray, k, segs) => {
  if (!(ray[1][k] > ray[0][k])) throw new Error("Strahlprüfung: Strahl nicht in +Achsrichtung");
  return segs.map(([s0, s1]) => [ray[0][k] + s0, ray[0][k] + s1]);
};

/** Abschnitte [s0, s1] des Körpers auf der Strecke A → B, in mm ab A (beliebige Richtung). */
function along3(kit, body, A, Bp) {
  const { oc } = kit, len = Math.hypot(Bp[0] - A[0], Bp[1] - A[1], Bp[2] - A[2]), dir = [0, 1, 2].map(k => (Bp[k] - A[k]) / len);
  const e = new oc.BRepBuilderAPI_MakeEdge(new oc.gp_Pnt(...A), new oc.gp_Pnt(...Bp)).Edge();
  return kit.parts(kit.common(e, body), "TopAbs_EDGE").map(x => {
    const ad = new oc.BRepAdaptor_Curve(oc.TopoDS.Edge(x));
    const s = [ad.FirstParameter(), ad.LastParameter()].map(u => { const q = ad.Value(u); return (q.X() - A[0]) * dir[0] + (q.Y() - A[1]) * dir[1] + (q.Z() - A[2]) * dir[2]; });
    return [Math.min(...s), Math.max(...s)];
  }).sort((x, y) => x[0] - y[0]);
}
/**
 * Lage eines Wandstrahls zum Throat-Flansch (Dicke th, 0 ohne Flansch): "wand" darüber, "platte" darin (Wand und Platte sind ein Stück:
 * nur die Innenseite gegen die Formel, der Strahl endet kurz hinter der Außenwand im Material), "aus" nahe der Ebene z = th (dort ist die
 * Außenseite weder Wand noch Platte eindeutig).
 */
const plateZone = (th, ...zs) => !(th > 0) || Math.min(...zs) > th + 0.5 ? "wand" : Math.max(...zs) < th - 0.5 && Math.min(...zs) > 0.5 ? "platte" : "aus";

/**
 * Mundabschluss gegen rim.js: Strahlen parallel zur geraden Wand im Abstand f·t (f 0,02 … 0,98) von der Innenwand, ringsum; jeder läuft
 * vom Wandinneren zum Mund und muss genau auf der Strecke M → E austreten (ein Wandstück). Abweichung entlang des Strahls und senkrecht
 * zur Stirnfläche. place(q, φ) bringt den Meridianpunkt q = [Abstand von der Wurzel, z] in den Raum (Vorgabe: rund, um die Achse gedreht);
 * phis: die Lagen φ (bei rund Winkel, beim Radialhorn [Seite, Höhe]).
 */
function mouthCheck(kit, body, M, T, E, a, t, place = (q, phi) => [q[0] * Math.cos(phi), q[0] * Math.sin(phi), q[1]],
  phis = [0, 1, 2, 3, 4, 5, 6, 7].map(k => k * Math.PI / 4), fs = MOUTH_F) {
  const dir = [Math.sin(a), Math.cos(a)], nrm = [Math.cos(a), -Math.sin(a)], rays = [];
  const len = Math.hypot(E[0] - M[0], E[1] - M[1]), D = [(E[0] - M[0]) / len, (E[1] - M[1]) / len];
  const cr = (u, v) => u[0] * v[1] - u[1] * v[0], straightLen = Math.hypot(M[0] - T[0], M[1] - T[1]), sin = Math.abs(cr(dir, D));
  const r = { mundStrahlen: 0, mund: 0, mundSenkrecht: 0 };
  for (const f of fs) {
    const O = [M[0] + f * t * nrm[0], M[1] + f * t * nrm[1]];
    const vExit = cr([M[0] - O[0], M[1] - O[1]], D) / cr(dir, D);          // O + v·dir liegt auf M + u·D
    const v0 = Math.max(vExit - 20, -0.999 * straightLen);                  // nur in der geraden Wand
    if (!(v0 < vExit)) throw new Error(`Mundprüfung: keine gerade Wand vor der Stirnfläche bei f ${f}`);
    for (const phi of phis) {
      // Strahl entlang der Wand (dir Einheitsvektor, place längentreu): die Stirn liegt im Abstand vExit − v0 von A
      const at = v => place([O[0] + v * dir[0], O[1] + v * dir[1]], phi);
      rays.push({ ray: [at(v0), at(vExit + 50)], take: segs => {
        if (segs.length !== 1) throw new Error(`Mundprüfung: Strahl f ${f}, ${typeof phi === "number" ? `φ ${(phi * 180 / Math.PI).toFixed(0)}°` : JSON.stringify(phi)} trifft ${segs.length} Wandstücke`);
        const dev = Math.abs(segs[0][1] - (vExit - v0));
        r.mundStrahlen++;
        r.mund = Math.max(r.mund, dev);
        r.mundSenkrecht = Math.max(r.mundSenkrecht, dev * sin);
      } });
    }
  }
  shoot(kit, body, rays);
  return r;
}

/**
 * Draufsicht-Innenwand als dichter Polygonzug [x, z] ab dem Throat (immer mit [rt, 0], auch ohne Traktrix),
 * optional vor dem Throat und hinter dem Mund um extra verlängert (für Hüllkurven-Prüfung).
 * T: Beginn der geraden Wand (oder Mundkante ohne gerade Wand), M: Mundkante innen, a: halber Öffnungswinkel.
 */
export function planCurve(s, rt, extra = 0, N = 20000) {
  const a = s.alpha2, ent = entrancePoints(s, N, N);
  const pts = ent.length ? ent : [[rt, 0]];
  const T = pts.at(-1), straight = s.Ls > LS_APP, M = straight ? [s.xMouth, s.zMouth] : T;
  if (straight) pts.push(...densLine(T, M));
  if (extra > 0) {
    pts.unshift([rt, -extra]);
    pts.push(...densLine(M, [M[0] + extra * Math.sin(a), M[1] + extra * Math.cos(a)]));
  }
  return { pts, T, M, a, straight };
}

/**
 * Winkel waagerechter Strahlen am runden Horn: neben der Naht der Drehflächen (φ = 0). Genau darauf lief ein Strahl je nach Entwurf leer
 * (gemessen 2027-01-02: Wand 3 mm mit Mundflansch, Körper in Ordnung, Export scheiterte an der Prüfung).
 */
const BESIDE_SEAM = [0.4, 2.1];
/**
 * Schale des runden Horns gegen die Formel (Körper in App-Koordinaten). Ergebnis: größte Abweichungen [mm] innen/außen entlang der Strahlen
 * und senkrecht zur Wand, am Mund (ohne Mundflansch, mit gerader Wand) entlang der Strahlen und senkrecht zur Stirnfläche.
 */
export function roundFormulaCheck(kit, d, body, dense = true) {
  const { s, rt, wall: t } = d;
  const { pts: wallPts, T: Tw, M, a, straight } = planCurve(s, rt, 2 * t);
  const xIn = along(wallPts), xOut = envelope(wallPts, t);
  // waagerechte Strahlen nur, solange außen die Wand liegt: bis zur Außenkante E der Stirnfläche bzw. bis vor den Mundflansch
  const Sw = outerParallelStart(xOut, Tw, t, a);
  const zMax = Math.min(straight ? mouthEdgeOuter(s, M, Sw, t)[1] : M[1] - t, d.mouthFlange ? d.mouthFlange.z0 : Infinity) - 0.5;
  const r = { strahlen: 0, innen: 0, aussen: 0, innenSenkrecht: 0, aussenSenkrecht: 0 };
  // Abstand senkrecht zur Wand = Abstand entlang des Strahls · |Normale·Strahl| = Δx / √(1 + (dx/dz)²)
  const cosOf = (f, z) => 1 / Math.hypot(1, (f(z + 0.05) - f(z - 0.05)) / 0.1);
  const nz = pick(dense, 15, 5);
  const th = d.flange?.thickness ?? 0, rays = [];
  r.platteAnschluss = 0;
  for (let i = 0; i <= nz; i++) {
    const z = 0.5 + (zMax - 0.5) * i / nz, zone = plateZone(th, z);
    if (zone === "aus") continue;
    const end = zone === "platte" ? xOut(z) + 1 : M[0] + 2 * t + 10;
    for (const phi of BESIDE_SEAM) rays.push({ ray: [[0, 0, z], [end * Math.cos(phi), end * Math.sin(phi), z]], take: segs => {
      if (segs.length !== 1) throw new Error(`Formelprüfung: Strahl bei z ${z.toFixed(1)} trifft ${segs.length} Wandstücke`);
      const di = Math.abs(segs[0][0] - xIn(z));
      r.strahlen++;
      r.innen = Math.max(r.innen, di); r.innenSenkrecht = Math.max(r.innenSenkrecht, di * cosOf(xIn, z));
      if (zone === "platte") { r.platteAnschluss = Math.max(r.platteAnschluss, Math.abs(segs[0][1] - end)); return; }
      const da = Math.abs(segs[0][1] - xOut(z));
      r.aussen = Math.max(r.aussen, da); r.aussenSenkrecht = Math.max(r.aussenSenkrecht, da * cosOf(xOut, z));
    } });
  }
  shoot(kit, body, rays);
  if (!d.mouthFlange && straight) Object.assign(r, dense ? mouthCheck(kit, body, M, Tw, mouthEdgeOuter(s, M, Sw, t), a, t)
    : mouthCheck(kit, body, M, Tw, mouthEdgeOuter(s, M, Sw, t), a, t, undefined, [0, 1, 2, 3].map(k => k * Math.PI / 2), MOUTH_F_FEW));
  return r;
}

/**
 * Luftvolumen des runden Horns gegen die Formel: waagerechte Strahlen von der Achse, Radius gegen das Profil (unterhalb der Mundkante) bzw.
 * gegen die Mundkappe (Kugel um den Fokus); Ergebnis: größte Abweichung senkrecht zur Fläche [mm]. Über das Volumen geht das nicht: BRepGProp rechnet die gedrehten B-Spline-Flächen je nach
 * Genauigkeitsvorgabe auf ≈ 2·10⁻⁵ relativ verschieden (gemessen 2026-12-11, kurzes Horn: Δ 27,3 / 28,6 / −1,6 mm³ bei 1e-5 / 1e-7 / 1e-9;
 * eine gedrehte Kugel exakt), mehr als die Baugenauigkeit EPS_FORM · Oberfläche.
 */
export function roundAirCheck(kit, d, body, dense = true) {
  const { s, rt } = d, { pts } = planCurve(s, rt);
  const zM = pts.at(-1)[1], top = s.zFocus + s.arcR, xIn = along(pts), cap = z => Math.sqrt(Math.max(0, s.arcR ** 2 - (z - s.zFocus) ** 2));
  // senkrecht zur Wand: Abstand entlang des Strahls · |Normale·Strahl| (wie roundFormulaCheck)
  const cosOf = (fn, z) => 1 / Math.hypot(1, (fn(z + 0.05) - fn(z - 0.05)) / 0.1);
  const r = { strahlen: 0, wand: 0, kappe: 0 }, rays = [], end = Math.max(pts.at(-1)[0], s.arcR) + 10;
  const nw = pick(dense, 15, 5), nc = pick(dense, 7, 2);
  for (let i = 0; i <= nw + 1 + nc; i++) {
    const inWall = i <= nw, z = inWall ? 0.5 + (zM - 1) * i / nw : zM + 0.5 + (top - zM - 1) * (i - nw - 1) / nc;
    for (const phi of BESIDE_SEAM) rays.push({ ray: [[0, 0, z], [end * Math.cos(phi), end * Math.sin(phi), z]], take: segs => {
      if (segs.length !== 1) throw new Error(`Luftprüfung: Strahl bei z ${z.toFixed(1)} trifft ${segs.length} Stücke`);
      const fn = inWall ? xIn : cap, dev = Math.abs(segs[0][1] - fn(z)) * cosOf(fn, z);
      r.strahlen++;
      if (inWall) r.wand = Math.max(r.wand, dev); else r.kappe = Math.max(r.kappe, dev);
    } });
  }
  shoot(kit, body, rays);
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
export function hullFormulaCheck(F, d, body, w, dense = true) {
  const { wall: t, mouthFlange: mf } = d, L = w.L, rays = [];
  const r = { strahlen: 0, innen: 0, aussen: 0, mundStrahlen: 0, mund: 0, mundSenkrecht: 0, platteAnschluss: 0 };
  let i = 0;
  const zFlange = mf ? mf.z0 : Infinity, th = d.flange?.thickness ?? 0;
  for (const pt of w.patches) for (const u of grid(1, L, pick(dense, 24, 4))) for (const v of pick(dense, grid(0, 1, 6), [0.5])) {
    const p = pt.P(u, v), n = pt.N(u, v), o = pt.O(u, v), zone = plateZone(th, p[2], o[2], add(o, n, 2)[2]);
    if (o[2] < 0.5 || Math.max(p[2], o[2]) > zFlange - 0.5 || zone === "aus") continue;
    if (!mf && (w.side(p).h > -0.5 || w.side(o).h > -0.5)) continue;
    const q = QUADS[i++ % 4];
    // in der Platte endet der Strahl (2 mm hinter der Außenwand) im Material
    rays.push({ ray: [quad(add(p, n, -2), q), quad(add(o, n, 2), q)], what: `Normalenstrahl ${pt.name} u ${u.toFixed(1)}, v ${v.toFixed(2)}`,
      take: sg => { r.strahlen++; r.innen = Math.max(r.innen, Math.abs(sg[0] - 2));
        if (zone === "platte") r.platteAnschluss = Math.max(r.platteAnschluss, Math.abs(sg[1] - 4 - t)); else r.aussen = Math.max(r.aussen, Math.abs(sg[1] - 2 - t)); } });
  }
  if (!mf) for (const pt of w.patches) for (const fr of pick(dense, MOUTH_F, [0.5])) for (const v of pick(dense, grid(0, 1, 6), [0.5])) {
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
 * (huelle.js innerOf), die hullFormulaCheck dicht prüft; neu am Luftkörper sind Deckel und Nähen. Deckel: Strahlen entlang der Achse durch
 * Throat (z = 0) und Mund (z = L) an Punkten innerhalb des Querschnitts (Randpunkt zur Achse gezogen; die Querschnitte sind konvex).
 */
export function hullAirCheck(F, sec, body, dense = true) {
  const rays = [], r = { strahlen: 0, wand: 0, deckelStrahlen: 0, deckel: 0 };
  let i = 0;
  for (const pt of sec.patches) for (const u of grid(3, sec.L - 3, pick(dense, 6, 3))) for (const v of pick(dense, grid(0, 1, 2), [0.5])) {
    const p = pt.P(u, v), n = pt.N(u, v), q = QUADS[i++ % 4];
    rays.push({ ray: [quad(add(p, n, -2), q), quad(add(p, n, 2), q)], what: `Normalenstrahl ${pt.name} u ${u.toFixed(1)}, v ${v.toFixed(2)}`,
      take: sg => { r.strahlen++; r.wand = Math.max(r.wand, Math.abs(sg[0]), Math.abs(sg[1] - 2)); } });
  }
  // Deckel: Strahl von z − 2 nach z + 2; am Throat liegt [2, 4] im Körper, am Mund [0, 2]
  for (const [z, inside] of [[0, [2, 4]], [sec.L, [0, 2]]]) for (const pt of sec.patches) for (const v of pick(dense, grid(0, 1, 2), [0.5])) for (const f of pick(dense, [0.2, 0.6, 0.95], [0.6])) {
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

// ── Radialhorn (radial.js) ──
// Höhenregel (koerper.md): halbe Höhe = Profil(zFocus + r), r = Abstand zum Fokus (z ≥ zFocus) bzw. (z − zFocus) + |x| (z < zFocus).

/** Seitenprofil als Formel: in der Klothoiden-Verrundung die Klothoide selbst (die Höhenfunktion der App ist dort ein Polygon), sonst das Profil. */
function radialHeight(d) {
  const fc = d.fillet?.kind === "clothoid" ? filletClothoidForm(d) : null, profile = sideProfile(d);
  return z => {
    if (!fc || z <= d.fillet.zT1 || z >= d.fillet.zT2) return profile(z);
    let lo = 0, hi = 1;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; fc.P(m)[1] < z ? (lo = m) : (hi = m); }
    return fc.P((lo + hi) / 2)[0];
  };
}
/** Draufsicht als Polygonzug [x, z]: vor dem Throat, Wand (Traktrix, Übergang, gerade Wand), dahinter verlängert; T: Beginn der geraden Wand. */
function radialPlan(d, extra) {
  const { pts: plan, T, M, a } = planCurve(d.s, d.rt, extra);
  return { plan, T, M, a };
}
const slopeOf = (f, z) => (f(z + 0.05) - f(z - 0.05)) / 0.1, perp = (dev, m) => dev / Math.hypot(1, m);

/**
 * Schale des Radialhorns gegen die Formel (Prototyp: form-radial.mjs, formulaCheck). Senkrechte Strahlen über der Luft: innen die Höhe nach
 * der Höhenregel, außen die Hüllkurve aller Kreise vom Radius t um das Seitenprofil (Definition „Wandstärke t“ im Seitenriss), Deckel
 * höchstens hMouth/2 + t; waagerechte Strahlen in der Mittelebene: innen die Wand, außen ihre Hüllkurve; am Mund Strahlen entlang der
 * geraden Wand gegen die Stirn nach rim.js. Abweichungen entlang der Strahlen und senkrecht zur Wand ("…S").
 */
export function radialFormulaCheck(kit, d, body, dense = true) {
  const { s, wall: t, hMouth } = d, zF = s.zFocus, N = 20000, B = 10000, hp = radialHeight(d);
  const side = Array.from({ length: N + 1 }, (_, i) => { const z = -2 * t + (s.zApex + 2 * t) * i / N; return [hp(z), z]; });
  // mit gerundeten Kanten und am runden Throat ist die Kehle am Aufweitungsbeginn außen ausgerundet (kanten.js, kehle.js): dort die Sollhöhe der Ausrundung
  const hEnv = envelope(side, t), kx = outerCrease(d), kehle = d.edgeR > 0 ? kehleOuterHeight(d) : kx ? w => w > kx.wq && w < kx.wb ? kx.at(w)[0] : null : null, hOut = kehle ? w => kehle(w) ?? hEnv(w) : hEnv;
  const { plan, T, M, a } = radialPlan(d, 2 * t), xIn = along(plan), xOut = envelope(plan, t);
  const r = { senkrecht: 0, waagerecht: 0, hInnen: 0, hAussen: 0, xInnen: 0, xAussen: 0, hInnenS: 0, hAussenS: 0, xInnenS: 0, xAussenS: 0, platteAnschluss: 0 };
  const th = d.flange?.thickness ?? 0, vr = d.vanes?.ok ? vaneReference(d) : null;
  // runder Throat: senkrechte Strahlen nur über dem Deckel, nicht durch die Rundung (die prüft radialMorphShellCheck)
  const inRound = hasRounding(d.morph) ? morphRoundZone(d) : () => false;
  // senkrechte Strahlen über der Luft, innerhalb des Mundbogens und mit Abstand t vor ihm (dort endet der Deckel). Steigung längs des
  // Strahls = f′ · |∇r| mit |∇r| = 1 vor dem Fokus, √2 dahinter
  const nv = pick(dense, 13, 5), nh = pick(dense, 12, 4), rays = [];
  for (let i = 1; i < nv; i++) for (const f of [0, 0.45, 0.9]) {
    const z = s.zMouth * i / nv, x = vr ? vr.free(z, f * xIn(z), xIn(z)) : f * xIn(z), rr = z >= zF ? Math.hypot(x, z - zF) : (z - zF) + Math.abs(x);
    const zone = plateZone(th, z);
    if (z >= zF && rr > s.arcR - t || zone === "aus" || inRound(x, z)) continue;
    const expIn = hp(zF + rr), expOut = Math.min(hOut(zF + rr), hMouth / 2 + t), end = zone === "platte" ? expOut + 1 : B;
    const ray = [[x, zone === "platte" ? 0 : -B, z], [x, end, z]];
    rays.push({ ray, take: all => {
      const segs = onAxis(ray, 1, all).filter(([lo]) => lo > 0);
      if (segs.length !== 1) throw new Error(`Formelprüfung: senkrechter Strahl bei x ${x.toFixed(1)}, z ${z.toFixed(1)} trifft oben ${segs.length} Wandstücke`);
      const [lo, hi] = segs[0], g = z >= zF ? 1 : Math.SQRT2, capped = hOut(zF + rr) > hMouth / 2 + t;
      r.senkrecht++; r.hInnen = Math.max(r.hInnen, Math.abs(lo - expIn));
      r.hInnenS = Math.max(r.hInnenS, perp(Math.abs(lo - expIn), slopeOf(hp, zF + rr) * g));
      if (zone === "platte") { r.platteAnschluss = Math.max(r.platteAnschluss, Math.abs(hi - end)); return; }
      r.hAussen = Math.max(r.hAussen, Math.abs(hi - expOut));
      r.hAussenS = Math.max(r.hAussenS, perp(Math.abs(hi - expOut), capped ? 0 : slopeOf(hOut, zF + rr) * g));
    } });
  }
  // waagerechte Strahlen in der Mittelebene, solange außen die Wand liegt: bis zur Außenkante E der Stirn (rim.js)
  const Er = mouthEdgeOuter(s, M, outerParallelStart(xOut, T, t, a), t);
  for (let i = 0; i <= nh; i++) {
    const z = 0.5 + (Er[1] - 0.5 - 0.5) * i / nh, zone = plateZone(th, z);
    if (zone === "aus") continue;
    // mit Lamellen ab der Mitte des äußersten Kanals (zwischen äußerster Lamelle und Wand)
    const end = zone === "platte" ? xOut(z) + 1 : B, x0 = vr ? vr.outerChannel(z, xIn(z)) : 0;
    const ray = [[x0, 0, z], [end, 0, z]];
    rays.push({ ray, take: all => {
      const segs = onAxis(ray, 0, all);
      if (segs.length !== 1) throw new Error(`Formelprüfung: waagerechter Strahl bei z ${z.toFixed(1)} trifft ${segs.length} Wandstücke`);
      const [lo, hi] = segs[0];
      r.waagerecht++; r.xInnen = Math.max(r.xInnen, Math.abs(lo - xIn(z))); r.xInnenS = Math.max(r.xInnenS, perp(Math.abs(lo - xIn(z)), slopeOf(xIn, z)));
      if (zone === "platte") { r.platteAnschluss = Math.max(r.platteAnschluss, Math.abs(hi - end)); return; }
      r.xAussen = Math.max(r.xAussen, Math.abs(hi - xOut(z))); r.xAussenS = Math.max(r.xAussenS, perp(Math.abs(hi - xOut(z)), slopeOf(xOut, z)));
    } });
  }
  shoot(kit, body, rays);
  // Stirn der Seitenwände: Strahlen entlang der geraden Wand, beide Seiten, in mehreren Höhen innerhalb der Mundhöhe
  if (s.Ls > LS_APP) Object.assign(r, mouthCheck(kit, body, M, T, Er, a, t, (q, [sd, h]) => [sd * q[0], h, q[1]],
    [1, -1].flatMap(sd => pick(dense, [0, 0.25, -0.25, 0.45, -0.45], [0.25, -0.45]).map(k => [sd, 2 * k * (hMouth / 2 - (d.morph?.mouth?.R ?? 0))])), pick(dense, MOUTH_F, MOUTH_F_FEW)));
  return r;
}

/**
 * Luftvolumen des Radialhorns mit rundem Throat gegen die Formel (morph.js, Rundung in den Zeilen). Je Abschnitt an Stellen w der Wand:
 * Rundung – Strahl vom Mittelpunkt des Viertelkreises (in der Zeile, Höhe H − r) durch den Flächenpunkt, der Körper endet in dessen Abstand;
 * Deckel – senkrecht von h = 0 auf halbem Weg zwischen q und der Achse, Ende bei H; Seite – entlang der Zeile auf die Wand, auf halber Höhe
 * der Seite. Throat: Strahlen entlang der Achse innerhalb des Kreises, Beginn bei z = 0. Mund: wie radialAirCheck (der Übergang endet vor dem
 * Mund). Stellen am oder hinter dem Mundbogen fallen weg (dort schneidet der Zylinder des Mundbogens).
 */
export function radialMorphAirCheck(kit, d, body, dense = true) {
  const { s, rt, hMouth } = d, zF = s.zFocus, p = morphPlan(d);
  const r = { strahlen: 0, rundung: 0, deckel: 0, seite: 0, throat: 0, mund: 0 }, rays = [];
  const sub = (a, c) => a.map((x, i) => x - c[i]), add = (a, c) => a.map((x, i) => x + c[i]), mul = (a, k) => a.map(x => x * k), len = a => Math.hypot(...a);
  const one = (segs, what) => { if (segs.length !== 1) throw new Error(`Formelprüfung Morph: ${what} trifft ${segs.length} Stücke`); return segs[0]; };
  const ray = (A, Bp, key, want, what) => rays.push({ ray: [A, Bp], take: segs => {
    const [s0, s1] = one(segs, what);
    r.strahlen++; r[key] = Math.max(r[key], Math.abs(s0), Math.abs(s1 - want));
  } });
  const ws = pick(dense, [0.05, 0.25, 0.5, 0.75, 0.95], [0.25, 0.75]), vs = pick(dense, [0.1, 0.3, 0.5, 0.7, 0.9], [0.2, 0.5, 0.8]);
  p.sections.forEach((sc, m) => {
    for (const w of ws) {
      const rw = p.gk(sc, w);
      if (Math.hypot(rw.P[0], rw.P[1] - zF) > s.arcR - 0.5) continue;
      const at = l => rowPoint(rw.P, rw.kappa, l);
      if (rw.r > 0) for (const v of vs) {
        const [cx, cz] = at(rw.r), C = [cx, rw.H - rw.r, cz], S = p.Fs[1][m](w, v), dv = sub(S, C);
        ray(C, add(C, mul(dv, 1.5)), "rundung", len(dv), `Rundung w ${w}, v ${v}`);
      }
      const [x, z] = at(rw.r + 0.5 * (rw.lAx - rw.r));
      ray([x, 0, z], [x, rw.H + 5, z], "deckel", rw.H, `Deckel x ${x.toFixed(1)}, z ${z.toFixed(1)}`);
      if (rw.H - rw.r > 0.5) {
        const [ax, az] = at(Math.min(2, rw.lAx / 2)), A = [ax, (rw.H - rw.r) / 2, az], dv = sub([rw.P[0], A[1], rw.P[1]], A);
        ray(A, add(A, mul(dv, 2)), "seite", len(dv), `Seite x ${rw.P[0].toFixed(1)}, z ${rw.P[1].toFixed(1)}`);
      }
    }
  });
  // Throat: innerhalb des Kreises vom Radius rt beginnt der Körper bei z = 0
  for (const f of pick(dense, [0, 0.3, 0.6, 0.9], [0.3, 0.9])) for (const a of pick(dense, [0, 30, 60, 90], [20, 70])) {
    const x = f * rt * Math.cos(a * Math.PI / 180), h = f * rt * Math.sin(a * Math.PI / 180);
    rays.push({ ray: [[x, h, -10], [x, h, 5]], take: segs => {
      const [s0] = one(segs, `Throatstrahl x ${x.toFixed(1)}, h ${h.toFixed(1)}`);
      r.strahlen++; r.throat = Math.max(r.throat, Math.abs(s0 - 10));
    } });
  }
  shoot(kit, body, rays);
  // Mund: auf den Mundbogen, Abstand senkrecht zum Bogen. Eigener Boolean: Mund- und Throatstrahl auf der Achse liegen auf derselben Geraden,
  // rayHitsMany ordnet Ergebniskanten über die Gerade zu (offener Befund) – gebündelt bekam der Throatstrahl das Stück des Mundstrahls
  const mouthRays = [];
  for (const f of pick(dense, [0, 0.3, 0.6, 0.9], [0.3, 0.9])) for (const hf of pick(dense, [0, 0.4, 0.8], [0.4])) {
    const xm = f * s.xMouth, hm = hf * hMouth / 2, rM = d.morph.mouth?.R ?? 0, zArc = zF + Math.sqrt(s.arcR ** 2 - xm * xm);
    if (rM > 0) { const l = s.arcR * (s.alpha2 - Math.atan2(xm, zArc - zF)), dl = Math.max(0, rM - l); if (hm > hMouth / 2 - rM + Math.sqrt(Math.max(0, rM * rM - dl * dl)) - 0.5) continue; }   // neben der Rundung ist keine Luft
    mouthRays.push({ ray: [[xm, hm, zArc - 5], [xm, hm, zArc + 20]], take: segs => {
      const [, top] = one(segs, `Mundstrahl x ${xm.toFixed(1)}, h ${hm.toFixed(1)}`);
      r.strahlen++; r.mund = Math.max(r.mund, Math.abs(top - 5) * (zArc - zF) / s.arcR);
    } });
  }
  shoot(kit, body, mouthRays);
  return r;
}

/** Runder Throat an der Schale: Außenpunkte der Rundung und gerundete Abschnitte der Wand (shellPlan bzw. edgePlan). */
const morphShellForm = d => (d.edgeR > 0 ? edgePlan(d) : shellPlan(d)).mo;

/** Gerundete Mundecken: Punkt des Rands zwischen der Rundung innen (Punkt I) und außen (Linie v) im Anteil w, gerade auf der abgewickelten Mundfläche */
function mouthRimAt(d) {
  const e = d.edgeR > 0 ? edgePlan(d) : shellPlan(d), at = e.rimOuter ?? (v => e.rim.outer(v, e.outer.round.secs.at(-1).a)), mp = e.rimPlan ?? e.rim.mp;
  return (I, v, w) => { const [l, h] = at(v), l0 = mp.l([I[0], I[2]]), [x, z] = mp.at(l0 + (l - l0) * w); return [x, I[1] + (h - I[1]) * w, z]; };
}

/**
 * Gerundete Mundecken: jede Linie v der Außenrundung endet auf der Mundfläche, vor dem Ende der Wand; dahinter gilt die Formel, aber dort ist kein
 * Körper. Ergebnis (Abschnitt, v) → u, bis zu dem der Körper reicht, null ganz dahinter. Mundfläche hier aus der Geometrie des Horns, nicht aus dem Bau.
 */
function mouthEnd(d, at) {
  const { s } = d, a = s.alpha2, M = [s.arcR * Math.sin(a), s.zFocus + s.arcR * Math.cos(a)];
  const beyond = (sc, u, v) => { const [x, , z] = at(sc.k, u, v), lat = (x - M[0]) * Math.cos(a) - (z - M[1]) * Math.sin(a); return (lat >= 0 ? (x - M[0]) * Math.sin(a) + (z - M[1]) * Math.cos(a) : Math.hypot(x, z - s.zFocus) - s.arcR) > 0; };
  return (sc, v) => {
    if (!beyond(sc, sc.u1, v)) return sc.u1;
    if (beyond(sc, sc.u0, v)) return null;
    let lo = sc.u0, hi = sc.u1;
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (beyond(sc, m, v)) hi = m; else lo = m; }
    return lo;
  };
}

/** Liegt (x, z) in der Draufsicht neben dem Deckel, also über der inneren oder äußeren Rundung? */
function morphRoundZone(d) {
  const { p, sections, at } = morphShellForm(d), table = [];
  for (const sc of sections) for (let i = 0; i <= 200; i++) { const u = sc.u0 + (sc.u1 - sc.u0) * i / 200; for (const q of [morphInner(p, sc.k, u, 1), at(sc.k, u, 1)]) table.push([q[2], q[0]]); }
  const zEnd = Math.max(...table.map(q => q[0]));
  // kleinste Breite des Deckels im Umkreis von 3 mm in z (die Stellen der Tabelle liegen dichter)
  return (x, z) => z <= zEnd + 1 && Math.abs(x) > Math.min(...table.filter(q => Math.abs(q[0] - z) <= 3).map(q => q[1]), Infinity) - 0.5;
}

/**
 * Abstand des Punkts P von der Oberfläche des Körpers [mm], wenn A außerhalb und B im Material liegt, sonst null. Der Abstand eines Punkts zum
 * Körper ist genau im Material 0 (BRepExtrema_DistShapeShape), zur Schale überall der zur Oberfläche.
 */
export function surfaceGap(kit, body, A, P, B) {
  const { oc } = kit, solid = kit.parts(body, "TopAbs_SOLID")[0], shell = kit.parts(body, "TopAbs_SHELL")[0];
  const gap = (Q, shape) => {
    const p = new oc.gp_Pnt(...Q), v = new oc.BRepBuilderAPI_MakeVertex(p), x = new oc.BRepExtrema_DistShapeShape(v.Vertex(), shape);
    try { if (!x.IsDone()) throw new Error("Formelprüfung: Abstand zur Oberfläche nicht bestimmt"); return x.Value(); } finally { x.delete(); v.delete(); p.delete(); }
  };
  return gap(A, solid) > 0 && gap(B, solid) === 0 ? gap(P, shell) : null;
}

/**
 * Schale des Radialhorns mit rundem Throat gegen die Formel (morph.js, morphTurn): innen Strahlen vom Mittelpunkt des Viertelkreises durch die
 * Rundung (dort beginnt die Wand), außen von 5 mm vor der Rundung entlang ihrer Normalen (dort beginnt sie von außen); am Throat Strahlen
 * entlang der Achse knapp außerhalb des Kreises (Wand ab z = 0). Auf den Flächengrenzen (Knick des Deckels) keine. Mit Throat-Flansch außen
 * nur über der Platte, innen zusätzlich ihre Öffnung auf halber Dicke.
 */
export function radialMorphShellCheck(kit, d, body, dense = true) {
  const { p, sections, at } = morphShellForm(d), vr = d.vanes?.ok ? vaneReference(d) : null, th = d.flange?.thickness ?? 0, out = 5, rays = [], r = { uebergangStrahlen: 0, uebergangInnen: 0, uebergangAussen: 0, uebergangThroat: 0 };
  let q = 0;
  const shootAt = (A, Bp, key, want, what) => { const m = QUADS[q++ % 4]; rays.push({ ray: [quad(A, m), quad(Bp, m)], take: segs => {
    r.uebergangStrahlen++;
    // Strahl ohne Durchstoß: ganz im Material oder ganz außerhalb. Liegen seine Enden aber auf verschiedenen Seiten, hat der Schnitt sich geirrt
    // (OpenCascade verfehlt vereinzelt eine Fläche) – dann der Abstand des Sollpunkts zur Oberfläche
    const l = Math.hypot(...Bp.map((x, i) => x - A[i])), crossed = segs.length && (segs[0][0] > 1e-9 || segs[0][1] < l - 1e-9);
    const P = A.map((x, i) => x + (Bp[i] - x) * want / l), dev = crossed ? Math.abs(segs[0][0] - want) : surfaceGap(kit, body, quad(A, m), quad(P, m), quad(Bp, m));
    if (dev === null) throw new Error(`Formelprüfung Übergang: ${what} trifft ${segs.length ? "keine Außenseite" : "nichts"}`);
    if (!crossed) r.uebergangAbstand = (r.uebergangAbstand ?? 0) + 1;
    if (dev > EPS_FORM && dev > r[key]) r[`${key}Ort`] = what;
    r[key] = Math.max(r[key], dev);
  } }); };
  const ws = pick(dense, [0.1, 0.3, 0.5, 0.7, 0.9], [0.3, 0.7]), vs = pick(dense, [0.15, 0.4, 0.6, 0.85], [0.3, 0.7]);
  const inside = (sc, w, v) => {
    const u = sc.u0 + (sc.u1 - sc.u0) * w, rw = p.gk({ k: sc.k, u0: 0, u1: 1 }, u), S = morphInner(p, sc.k, u, v), [cx, cz] = rowPoint(rw.P, rw.kappa, rw.r), C = [cx, rw.H - rw.r, cz];
    const dv = S.map((x, i) => x - C[i]), l = Math.hypot(...dv);
    // mit Lamellen: Beginn hinter der äußersten Lamelle, sonst träfe der Strahl zuerst sie; steht sie an der Rundung selbst, kein Strahl
    let from = 0;
    if (vr) { for (let i = 0; i <= 200; i++) if (!vr.outside(C[0] + dv[0] * i / 200, C[2] + dv[2] * i / 200)) from = (i + 1) / 200; if (from > 0.95) return; }
    shootAt(C.map((x, i) => x + from * dv[i]), S.map((x, i) => x + dv[i] / l * d.wall / 2), "uebergangInnen", l * (1 - from), `innen z ${S[2].toFixed(1)}, v ${v}`);
  };
  const rounded = p.sections.filter(p.rounded);
  for (const sc of rounded) for (const w of ws) for (const v of vs) inside(sc, w, v);
  // Öffnung der Platte: Stelle w des Abschnitts, der die halbe Dicke enthält
  if (th > 0) for (const v of vs) {
    const zAt = (sc, w) => morphInner(p, sc.k, sc.u0 + (sc.u1 - sc.u0) * w, v)[2] - th / 2, sc = rounded.find(c => zAt(c, 0) <= 0 && zAt(c, 1) > 0);
    if (!sc) throw new Error("Formelprüfung Übergang: Öffnung der Platte liegt hinter dem Übergang");
    let lo = 0, hi = 1;
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (zAt(sc, m) > 0) hi = m; else lo = m; }
    inside(sc, lo, v);
  }
  const endOf = d.morph.mouth ? mouthEnd(d, at) : sc => sc.u1;
  for (const sc of sections) for (const v of vs) {
    const u1 = endOf(sc, v);
    if (u1 === null) continue;
    for (const w of ws) {
      const u = sc.u0 + (u1 - sc.u0) * w, O = at(sc.k, u, v);
      if (O[2] < 1) continue;   // vor bzw. an der Throat-Ebene
      const N = outerNormal(p, at, sc.k, u, v);
      if (th > 0 && O[2] + Math.min(0, out * N[2]) < th + 1) continue;   // in bzw. aus der Platte
      shootAt(O.map((x, i) => x + out * N[i]), O.map((x, i) => x - d.wall / 2 * N[i]), "uebergangAussen", out, `außen z ${O[2].toFixed(1)}, v ${v}`);
    }
  }
  // Rand am Mund zwischen innerer und äußerer Rundung: auf dem Mundbogen bzw. der Stirn, von vorn entlang der Wand
  if (d.morph.mouth) {
    const rimAt = mouthRimAt(d), dir = [p.dir[0], 0, p.dir[1]];
    r.mundRand = 0;
    for (const v of pick(dense, [0.1, 0.3, 0.5, 0.7, 0.9], [0.25, 0.75])) for (const w of pick(dense, [0.2, 0.5, 0.8], [0.3, 0.7])) {
      const P = rimAt(morphInner(p, p.kStraight, 1, v), v, w);
      shootAt(P.map((x, i) => x + out * dir[i]), P.map((x, i) => x - d.wall / 2 * dir[i]), "mundRand", out, `Mundrand v ${v}, w ${w}`);
    }
  }
  if (d.morph.r > 0) for (const a of pick(dense, [10, 35, 60, 85], [20, 70])) {
    const c = Math.cos(a * Math.PI / 180), h = Math.sin(a * Math.PI / 180), R = d.rt + d.wall / 4;
    shootAt([R * c, R * h, -10], [R * c, R * h, 0.05], "uebergangThroat", 10, `Throat ${a}°`);
  }
  shoot(kit, body, rays);
  return r;
}

/**
 * Gerundete Längskanten des Radialhorns gegen die Formel (kanten.js): Strahlen von außen auf den Kugelmittelpunkt C, unter dem Winkel θ
 * zwischen Seiten- und Deckelnormale; der Körper beginnt im Abstand r von C (Rollkugel). Ein scharfer Körper beginnt auf der Diagonale
 * erst bei r·√2. Ausgelassen: Throat-Flansch und Mund (dort enden die Streifen an Platte, Stirn und Kappe; die prüfen die übrigen Strahlen).
 */
export function radialEdgeCheck(kit, d, body, dense = true) {
  const p = edgePlan(d), r = d.edgeR, th = d.flange?.thickness ?? 0, out = 5, res = { kantenStrahlen: 0, kante: 0 }, rays = [];
  const slerp = (A, B, v) => { const w = Math.acos(Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])), sw = Math.sin(w);
    return sw < 1e-12 ? A : [0, 1, 2].map(i => (Math.sin((1 - v) * w) * A[i] + Math.sin(v * w) * B[i]) / sw); };
  // alle Abschnitte, der letzte bis zum Ende der Seite: bis 2027-01-01 fehlten der erste und der letzte, und der reicht oft über die halbe Wand
  for (const [si, sc] of p.secs.entries()) for (const f of pick(dense, [0.125, 0.375, 0.625, 0.875], [0.5])) {
    const b = p.gk(sc, si === p.last ? f * p.uOf(si, 0, 1, 0) : f);
    if (b.C[2] < th + r + out || b.m > p.arcR - r - 1) continue;
    if (p.inMorph(b)) continue;   // Übergang am runden Throat: radialMorphShellCheck
    for (const v of pick(dense, [0.15, 0.5, 0.85], [0.5])) {
      const N = slerp(b.Ns, b.Nt, v), A = b.C.map((x, i) => x + (r + out) * N[i]);
      if (b.C[1] + r * N[1] > p.hcap - EPS_FORM) continue;   // dort schneidet die Kappe die Rundung ab
      rays.push({ ray: [A, b.C], take: segs => {
        if (!segs.length) throw new Error(`Formelprüfung: Kantenstrahl bei z ${b.C[2].toFixed(1)} trifft den Körper nicht`);
        res.kantenStrahlen++; res.kante = Math.max(res.kante, Math.abs(segs[0][0] - out));
      } });
    }
  }
  shoot(kit, body, rays);
  if (!res.kantenStrahlen && !p.mo) throw new Error("Formelprüfung: kein Kantenstrahl");
  return res;
}

/**
 * Luftvolumen des Radialhorns gegen die Formel: senkrechte Strahlen (Höhe nach der Höhenregel, im Mundbogen höchstens hMouth/2), waagerechte
 * in der Mittelebene (Breite = Wand), Strahlen entlang der Achse durch den Throat (z = 0) und den Mundbogen (z = zFocus + √(arcR² − x²)).
 * Abweichungen senkrecht zur Fläche.
 */
export function radialAirCheck(kit, d, body, dense = true) {
  const { s, rt, hMouth } = d, zF = s.zFocus, B = 10000, hp = radialHeight(d);
  const { plan } = radialPlan(d, 1), xIn = along(plan);
  const r = { strahlen: 0, hoehe: 0, breite: 0, throat: 0, mund: 0 };
  const one = (segs, what) => { if (segs.length !== 1) throw new Error(`Formelprüfung Luft: ${what} trifft ${segs.length} Stücke`); return segs[0]; };
  const nv = pick(dense, 13, 5), nh = pick(dense, 12, 4);
  for (let i = 1; i < nv; i++) for (const f of [0, 0.45, 0.9]) {
    const z = s.zMouth * i / nv, x = f * xIn(z), rr = z >= zF ? Math.hypot(x, z - zF) : (z - zF) + Math.abs(x);
    if (z >= zF && rr > s.arcR - 0.5) continue;
    const [lo, hi] = one(hits(kit, body, [x, -B, z], [x, B, z], 1), `senkrechter Strahl x ${x.toFixed(1)}, z ${z.toFixed(1)}`);
    const exp = Math.min(hp(zF + rr), hMouth / 2), m = exp < hMouth / 2 ? slopeOf(hp, zF + rr) * (z >= zF ? 1 : Math.SQRT2) : 0;
    r.strahlen++; r.hoehe = Math.max(r.hoehe, perp(Math.abs(hi - exp), m), perp(Math.abs(lo + exp), m));
  }
  for (let i = 0; i <= nh; i++) {
    const z = 0.5 + (s.zMouth - 1) * i / nh;
    const [lo, hi] = one(hits(kit, body, [-B, 0, z], [B, 0, z], 0), `waagerechter Strahl z ${z.toFixed(1)}`);
    const m = slopeOf(xIn, z);
    r.strahlen++; r.breite = Math.max(r.breite, perp(Math.abs(hi - xIn(z)), m), perp(Math.abs(lo + xIn(z)), m));
  }
  for (const f of pick(dense, [0, 0.3, 0.6, 0.9], [0.3, 0.9])) for (const hf of pick(dense, [0, 0.4, 0.8], [0.4])) {
    const x = f * Math.min(rt, s.xMouth), h = hf * Math.min(hp(0), hMouth / 2);
    const [lo] = one(hits(kit, body, [x, h, -10], [x, h, 5], 2), `Throatstrahl x ${x.toFixed(1)}, h ${h.toFixed(1)}`);
    r.strahlen++; r.throat = Math.max(r.throat, Math.abs(lo));
    const xm = f * s.xMouth, hm = hf * hMouth / 2, zArc = zF + Math.sqrt(s.arcR ** 2 - xm * xm);
    const segs = hits(kit, body, [xm, hm, zArc - 5], [xm, hm, zArc + 20], 2);
    const [, top] = one(segs, `Mundstrahl x ${xm.toFixed(1)}, h ${hm.toFixed(1)}`);
    // senkrecht zum Mundbogen: Abstand entlang z mal cos des Winkels zwischen z und der Normalen des Bogens
    r.strahlen++; r.mund = Math.max(r.mund, Math.abs(top - zArc) * (zArc - zF) / s.arcR);
  }
  return r;
}

// ── Lamellen (lamellen.js) ──

const TRACE_STEPS = 16000;   // Schritte der Strahlverfolgung in vaneReference (Fehler ∝ Schritt²)

/**
 * Mittellinien der Lamellen als Referenz, unabhängig vom Aufbau (lamellen.js) und von der Formel (rayAngle): der Schallstrahl, geometrisch
 * verfolgt – vom Beginn der geraden Wand (zJ, dort beim Winkel f·α) rückwärts, Schritt für Schritt entlang des Radius der Wellenfront bis zum
 * nächsten Bogen (Mittelpunktregel, TRACE_STEPS Schritte: Lage ≈ 2·10⁻⁸ mm), dazwischen der Winkel linear. Wellenfronten der App
 * (wavefrontAtAxis: Traktrix und gerade Wand geschlossen); im Übergang (Klothoide, Bogen) interpoliert wavefrontAtAxis linear in einer Tabelle mit 400
 * Punkten (Lage bis ≈ 10⁻⁴ mm daneben) – dort die Wellenfronten aus clothoidPoints (20 000 Punkte der App) mit der Tangente aus den
 * Nachbarpunkten. Am Throat (atThroat) bis z = 0 entlang der Tangente verlängert.
 * @returns { vanes: [{ f, C(zA), zS, zE, atThroat, atMouth, tg(zA), sigmaAt(zA), zAt(σ), L, width(σ), ext }], free, outerChannel }
 */
function vaneReference(d) {
  const { s, vanes: v } = d, N = 20000, M = 2000;
  const kp = clothoidPoints(s, N), fronts = [];
  for (let i = 1; i + 1 < kp.length; i++) {
    const [x, z] = kp[i], th = Math.atan2(kp[i + 1][0] - kp[i - 1][0], kp[i + 1][1] - kp[i - 1][1]), R = x / Math.sin(th), zc = z - x / Math.tan(th);
    fronts.push({ R, zc, th, zA: zc + R });
  }
  const front = zA => {
    const w = wavefrontAtAxis(s, zA);
    if (w.part !== "klothoide" || fronts.length < 2) return { R: w.radius, zc: w.zCenter, th: w.halfAngle };
    // hinter dem letzten Tabellenpunkt (die Tabelle endet einen Punkt vor dem Ende der Klothoide): vom Ende her, nicht vom Anfang
    let k = fronts.findIndex(q => q.zA >= zA);
    if (k < 0) k = fronts.length - 1;
    k = Math.min(Math.max(k, 1), fronts.length - 1);
    const p = fronts[k - 1], q = fronts[k], u = (zA - p.zA) / (q.zA - p.zA);
    return { R: p.R + u * (q.R - p.R), zc: p.zc + u * (q.zc - p.zc), th: p.th + u * (q.th - p.th) };
  };
  // Schallstrahlen: Wellenfronten auf dem Gitter (halbe Schritte) einmal, je Lamelle der Winkel ψ an den ganzen Schritten
  const zT = wavefrontAtAxis(s, -Infinity).zAxis;
  let lo = zT, hi = s.zApex;
  for (let k = 0; k < 80; k++) { const m = (lo + hi) / 2; wavefrontAtAxis(s, m).part === "linear" ? (hi = m) : (lo = m); }
  const zJ = hi, K = TRACE_STEPS, curved = zJ > zT + 1e-9;
  const grid = curved ? Array.from({ length: 2 * K + 1 }, (_, k) => front(zJ + (zT - zJ) * k / (2 * K))) : [];
  const meet = (P, u, w) => {   // P + t·u auf dem Bogen w (u zeigt zum Mittelpunkt, der nähere Schnitt)
    const dd = [P[0], P[1] - w.zc], b = dd[0] * u[0] + dd[1] * u[1], c = dd[0] * dd[0] + dd[1] * dd[1] - w.R * w.R, tt = -b - Math.sqrt(b * b - c);
    return [P[0] + tt * u[0], P[1] + tt * u[1]];
  };
  const toCenter = (P, w) => { const q = [-P[0], w.zc - P[1]], l = Math.hypot(q[0], q[1]); return [q[0] / l, q[1] / l]; };
  const trace = f => {
    const psi = new Float64Array(K + 1);
    if (!curved) return psi;
    let w = grid[0], P = [w.R * Math.sin(f * s.alpha2), w.zc + w.R * Math.cos(f * s.alpha2)];
    psi[0] = f * s.alpha2;
    for (let k = 1; k <= K; k++) {
      const wa = grid[2 * k - 1], wb = grid[2 * k], M = meet(P, toCenter(P, w), wa);
      P = meet(P, toCenter(M, wa), wb);
      w = wb;
      psi[k] = Math.atan2(P[0], P[1] - w.zc);
    }
    return psi;
  };
  const vanes = v.fractions.map((f, i) => {
    const psi = trace(f);
    const C = zA => {
      const w = front(zA);
      if (!curved || zA >= zJ) return [w.R * Math.sin(f * w.th), w.zc + w.R * Math.cos(f * w.th)];   // gerader Bereich: θ = α
      const x = Math.min(K, Math.max(0, (zJ - zA) / (zJ - zT) * K)), k = Math.min(K - 1, Math.floor(x)), a = psi[k] + (psi[k + 1] - psi[k]) * (x - k);
      return [w.R * Math.sin(a), w.zc + w.R * Math.cos(a)];
    };
    const tg = zA => { const a = C(zA - 1e-4), b = C(zA + 1e-4), l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const zS = v.starts[i], zE = v.zEnd, atThroat = v.atThroat && v.stages[i] === 0, atMouth = Math.abs(zE - s.zApex) < 1e-9;
    const zs = Array.from({ length: M + 1 }, (_, k) => zS + (zE - zS) * k / M), pts = zs.map(C);
    // Throat: Tangente am Beginn (einseitig) bis z = 0
    const t0 = (() => { const a = C(zS), b = C(zS + 1e-4), l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; })();
    const ext = atThroat && pts[0][1] > 0 ? pts[0][1] / t0[1] : 0;
    const cum = [ext];
    for (let k = 1; k <= M; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    const L = cum[M], t = v.thickness, cap = TIP_MAX_SHARE * L;
    const ls = v.tip.start ? Math.min(v.tip.want, cap) : 0, le = v.tip.end ? Math.min(v.tip.want, cap) : 0;
    const width = sg => Math.min(t, ls > 0 ? TIP_WIDTH + (t - TIP_WIDTH) * sg / ls : t, le > 0 ? TIP_WIDTH + (t - TIP_WIDTH) * (L - sg) / le : t);
    const zAt = sg => { const k = Math.max(1, cum.findIndex(c => c >= sg)); return zs[k - 1] + (zs[k] - zs[k - 1]) * (sg - cum[k - 1]) / (cum[k] - cum[k - 1]); };
    const start = ext > 0 ? [pts[0][0] - ext * t0[0], 0] : pts[0];
    // Polygonzug in z für das Ausweichen der Wandstrahlen
    const poly = [...(ext > 0 ? [start] : []), ...pts];
    const xAt = z => { if (z < poly[0][1] || z > poly.at(-1)[1]) return null; const k = Math.max(1, poly.findIndex(q => q[1] >= z)); const [x1, z1] = poly[k - 1], [x2, z2] = poly[k]; return x1 + (x2 - x1) * (z - z1) / ((z2 - z1) || 1); };
    return { f, C, tg, t0, zS, zE, atThroat, atMouth, L, ls, le, width, zAt, start, xAt, ext };
  });
  // Bänder der Lamellen bei z (volle Dicke + Rand MIN_CHANNEL/4 je Seite), sortiert
  const bands = z => vanes.map(q => q.xAt(z)).filter(x => x != null).map(x => [x - v.thickness / 2 - MIN_CHANNEL / 4, x + v.thickness / 2 + MIN_CHANNEL / 4]).sort((a, b) => a[0] - b[0]);
  /** x, oder – liegt x in einem Band – die Mitte des Kanals, in dem x liegt (zwischen den Bändern bzw. Band und Wand ±xw). */
  const free = (z, x, xw) => {
    const bs = bands(z), hit = bs.find(([a, b]) => x >= a && x <= b);
    if (!hit) return x;
    const edges = [-xw, ...bs.flat(), xw], k = edges.indexOf(hit[1]);
    return (hit[1] + edges[k + 1]) / 2;
  };
  /** Liegt (x, z), x ≥ 0, außerhalb der äußersten Lamelle (zwischen ihr und der Wand)? */
  const outside = (x, z) => { const bs = bands(z); return !bs.length || x > bs.at(-1)[1]; };
  /** Mitte des äußersten Kanals rechts (zwischen äußerster Lamelle und Wand xw); ohne Lamelle bei z: 0. */
  const outerChannel = (z, xw) => { const bs = bands(z); return bs.length ? (bs.at(-1)[1] + xw) / 2 : 0; };
  return { vanes, free, outside, outerChannel };
}

/**
 * Lamellen gegen die Formel (Referenz: vaneReference): waagerechte Strahlen quer durch die Lamelle (senkrecht zur Mittellinie, in mehreren
 * Höhen), Abstand der Seitenflächen von der Mittellinie = halbe Dicke (mit Spitzen); senkrechte Strahlen auf der Mittellinie: ein Stück von
 * Boden bis Deckel (Lamelle und Wand vereint); an Beginn und Ende Strahlen entlang der Tangente: die Stirn liegt am Endpunkt (am Mund auf dem
 * Mundbogen, am Throat in z = 0). Ein Strahl, der nicht genau ein Stück trifft, wirft.
 */
export function vaneCheck(kit, d, body, dense = true) {
  const { s, hMouth } = d, zF = s.zFocus, B = 10000, hp = radialHeight(d), { vanes } = vaneReference(d);
  const r = { lamellenStrahlen: 0, dicke: 0, stirn: 0, durchgehend: 0 };
  const one = (segs, what) => { if (segs.length !== 1) throw new Error(`Lamellenprüfung: ${what} trifft ${segs.length} Stücke`); return segs[0]; };
  const hIn = ([x, z]) => { const rr = z >= zF ? Math.hypot(x, z - zF) : (z - zF) + Math.abs(x); return Math.min(hp(zF + rr), hMouth / 2); };
  const gap = MIN_CHANNEL * 0.4;   // so weit reicht der Strahl über die Seitenflächen hinaus: kleiner als der halbe engste Kanal
  // Strahlen gebündelt (shoot): je Strahl ein eigener Boolean ließ im wasm-Speicher Zwischendaten liegen – an der genähten Schale mit
  // Lamellen (133 Flächen) nach 163 Strahlen Absturz (memory access out of bounds, gemessen 2026-12-16). Drei Bündel: Quer- und senkrechter
  // Strahl kreuzen sich auf der Mittellinie, in einem Boolean teilten sie einander (rayHitsMany lehnt das ab)
  const quer = [], senk = [], stirn = [];
  vanes.forEach((q, i) => {
    // Stellen entlang der Lamelle (Bogenlänge), dazu die Mitte jeder Spitze
    const fr = pick(dense, [0.05, 0.2, 0.4, 0.6, 0.8, 0.95], [0.15, 0.5]);   // dünn: eine Stelle im Eingang (gekrümmt), eine in der Mitte
    const sgs = [...fr.map(x => x * q.L), ...(q.ls > 0 ? [q.ls / 2] : []), ...(q.le > 0 ? [q.L - q.le / 2] : [])].filter(sg => sg >= q.ext + 0.5);
    for (const sg of sgs) {
      const zA = q.zAt(sg), P = q.C(zA), t = q.tg(zA), n = [t[1], -t[0]], w = q.width(sg), h0 = hIn(P);
      if (P[1] < 1) continue;
      for (const hf of pick(dense, [0, 0.45, -0.45], [0])) {
        const h = hf * h0, A = [P[0] - (w / 2 + gap) * n[0], h, P[1] - (w / 2 + gap) * n[1]], Bq = [P[0] + (w / 2 + gap) * n[0], h, P[1] + (w / 2 + gap) * n[1]];
        quer.push({ ray: [A, Bq], take: segs => {
          const [s0, s1] = one(segs, `Querstrahl Lamelle ${i + 1}, σ ${sg.toFixed(1)}, h ${h.toFixed(1)}`);
          r.lamellenStrahlen++; r.dicke = Math.max(r.dicke, Math.abs(s0 - gap), Math.abs(s1 - gap - w));
        } });
      }
      // in der Plattenzone nur bis in die Wand: weiter außen träfe der Strahl die Bohrungen des Throat-Flanschs
      const hEnd = P[1] < (d.flange?.thickness ?? 0) + 1 ? h0 + d.wall / 2 : B, ray = [[P[0], -hEnd, P[1]], [P[0], hEnd, P[1]]];
      senk.push({ ray, take: segs => {
        const [lo, hi] = one(onAxis(ray, 1, segs), `senkrechter Strahl Lamelle ${i + 1}, σ ${sg.toFixed(1)}`);
        if (!(lo < -h0 && hi > h0)) throw new Error(`Lamellenprüfung: Lamelle ${i + 1} bei σ ${sg.toFixed(1)} reicht nicht von Boden bis Deckel`);
        r.lamellenStrahlen++; r.durchgehend++;
      } });
    }
    // Stirnen: von 1 mm innen entlang der Tangente nach außen (h = 0)
    const ends = [[q.start, q.ext > 0 ? q.t0 : q.tg(q.zS), -1], [q.C(q.zE), q.tg(q.zE), 1]];
    for (const [E, t, sd] of ends) {
      const A = [E[0] - sd * t[0], 0, E[1] - sd * t[1]], Bq = [E[0] + sd * 5 * t[0], 0, E[1] + sd * 5 * t[1]];
      stirn.push({ ray: [A, Bq], take: segs => {
        const [, s1] = one(segs, `Stirnstrahl Lamelle ${i + 1} ${sd < 0 ? "Beginn" : "Ende"}`);
        r.lamellenStrahlen++; r.stirn = Math.max(r.stirn, Math.abs(s1 - 1));
      } });
    }
  });
  for (const rays of [quer, senk, stirn]) shoot(kit, body, rays);
  return r;
}

// ── Throat-Flansch (flansch.js) ──

/**
 * Platte des Throat-Flanschs gegen ihre Formel (alle Bauformen gleich): Strahlen entlang der Achse durch Rück- und Vorderseite (z = 0 und
 * Dicke), vom Ring außerhalb der Schale nach außen zum Rand (Radius R), von der Mitte des Viertelkreises der Randrundung nach außen (Abstand
 * = Randradius), entlang der Achse durch jede Bohrung (kein Material) und von der Bohrungsachse nach außen (Abstand = Bohrungsradius). Alle
 * Strahlen an Winkeln abseits der Bohrungen (auch der nicht gebohrten). Die Öffnung prüfen die Wandstrahlen (Innenseite in der Plattenzone).
 */
export function flangeCheck(kit, d, body, dense = true) {
  const fl = d.flange, R = fl.diameter / 2, th = fl.thickness, rr = flangeRim(fl), rh = fl.holes.diameter / 2;
  const r = { platteStrahlen: 0, seiten: 0, rand: 0, rundung: 0, bohrungen: 0, bohrungStrahlen: 0 };
  const one = (segs, what) => { if (segs.length !== 1) throw new Error(`Flanschprüfung: ${what} trifft ${segs.length} Stücke`); return segs[0]; };
  const loopMax = Math.max(...fl.loop.map(([x, h]) => Math.hypot(x, h))), all = [...fl.centers, ...fl.conflicts];
  // Winkel mit Abstand zu allen Bohrungen (Bogen auf deren Kreis größer als Radius + 2 mm)
  const free = a => all.every(([cx, cy]) => { const rc = Math.hypot(cx, cy), da = Math.abs(Math.atan2(Math.sin(a - Math.atan2(cy, cx)), Math.cos(a - Math.atan2(cy, cx)))); return rc * Math.min(da, Math.PI / 2) > rh + 2; });
  const angles = Array.from({ length: 48 }, (_, k) => k * Math.PI / 24).filter(free).filter((_, k, arr) => k % Math.max(1, Math.floor(arr.length / pick(dense, 8, 3))) === 0);
  if (!angles.length) throw new Error("Flanschprüfung: kein Winkel abseits der Bohrungen");
  const at = (rho, a, z) => [rho * Math.cos(a), rho * Math.sin(a), z];
  const ring = [loopMax + 2, R - rr - 1];
  for (const a of angles) {
    // Seiten: kurz über der Vorderseite liegt außerhalb des Randzugs (+ 2 mm) keine Schale
    for (const f of pick(dense, [0.2, 0.5, 0.8], [0.5])) {
      const rho = ring[0] + (ring[1] - ring[0]) * f, [s0, s1] = one(along3(kit, body, at(rho, a, -1), at(rho, a, th + 0.5)), `Seitenstrahl ρ ${rho.toFixed(1)}`);
      r.platteStrahlen++; r.seiten = Math.max(r.seiten, Math.abs(s0 - 1), Math.abs(s1 - 1 - th));
    }
    // Rand unterhalb der Rundung
    for (const z of pick(dense, [0.25, 0.5, 0.75], [0.5]).map(f => f * (th - rr))) {
      const [, s1] = one(along3(kit, body, at(ring[0], a, z), at(R + 5, a, z)), `Randstrahl z ${z.toFixed(1)}`);
      r.platteStrahlen++; r.rand = Math.max(r.rand, Math.abs(ring[0] + s1 - R));
    }
    // Rundung: vom Mittelkreis (R − rr, th − rr) nach außen
    if (rr > 0) for (const phi of pick(dense, [0.2, 0.5, 0.8], [0.5]).map(f => f * Math.PI / 2)) {
      const C = at(R - rr, a, th - rr), D = [Math.cos(phi) * Math.cos(a), Math.cos(phi) * Math.sin(a), Math.sin(phi)];
      const [, s1] = one(along3(kit, body, C, add(C, D, rr + 5)), `Rundungsstrahl φ ${(phi * 180 / Math.PI).toFixed(0)}°`);
      r.platteStrahlen++; r.rundung = Math.max(r.rundung, Math.abs(s1 - rr));
    }
  }
  for (const [cx, cy] of fl.centers) {
    const segs = along3(kit, body, [cx, cy, -1], [cx, cy, th + 0.5]);
    if (segs.length) throw new Error(`Flanschprüfung: Bohrung bei [${cx.toFixed(1)}, ${cy.toFixed(1)}] nicht frei`);
    // von der Bohrungsachse nach außen (weg von der Achse des Horns), Wand der Bohrung bei rh
    const a = Math.atan2(cy, cx), C = [cx, cy, th / 2], [s0] = one(along3(kit, body, C, add(C, [Math.cos(a), Math.sin(a), 0], rh + 0.4)), "Bohrungsstrahl");
    r.bohrungStrahlen++; r.bohrungen = Math.max(r.bohrungen, Math.abs(s0 - rh));
  }
  return r;
}

// ── Stützrippen (stuetzrippen.js) ──

/**
 * Grundriss der senkrechten Wandrippen: Punkt [x, h, z] in einer von ihnen (ohne Rücksicht auf die Höhe)? Verbundene Rippen laufen am Rand um die
 * Seitenhöhe geradeaus weiter, Seitenrippen stehen senkrecht auf der Wand. Gekippte: nie (ihr Grundriss hängt von der Höhe ab).
 */
function wallRibPlan(d) {
  const w = d.wallRibs;
  if (w?.mantle) return insideMantleRib(d);
  if (!w || w.normal) return () => false;
  const lines = w.ribs.map(rib => {
    const p = rib.path, on = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = rib.ring.side / l; return [b[0] + (b[0] - a[0]) * k, b[1] + (b[1] - a[1]) * k]; };
    return rib.ring ? [on(p[1], p[0]), ...p, on(p.at(-2), p.at(-1))] : p;
  });
  if (w.flank) { const F = flankGeometry(d); for (const c of F.cross) for (const m of [1, -1]) lines.push([0, F.Hs].map(a => [m * (c.P[0] + a * c.N[0]), c.P[1] + a * c.N[1]])); }
  return ([x, , z]) => lines.some(l => l.some((a, i) => {
    if (!i) return false;
    const o = l[i - 1], dx = a[0] - o[0], dz = a[1] - o[1], u = Math.min(1, Math.max(0, ((x - o[0]) * dx + (z - o[1]) * dz) / Math.max(1e-12, dx * dx + dz * dz)));
    return Math.hypot(o[0] + u * dx - x, o[1] + u * dz - z) <= w.thickness / 2;
  }));
}

/**
 * Stützrippen gegen ihre Lage (ribPlan aus dem Entwurf an der Schale ohne Flansch: Fuß E am Rand, Spitze T auf der Wand, Dicke bzw.
 * Verjüngung), alle Strahlen in einem Schnitt
 * (rayHitsMany: jeder Boolean belegt am ovalen Körper ≈ 40–50 MB). Quer zur Rippenebene an Punkten zwischen Außenwand und Schräge, je
 * 0,5 mm über die Seiten hinaus: genau ein Stück von −Dicke/2 bis +Dicke/2 (Seiten; weiter draußen kann seitlich die Wand liegen).
 * Von unter der Platte senkrecht nach oben zwischen Spitze und Rand, in der Mitte und um 0,4 der Dicke seitlich: das erste Stück
 * (Platte und Rippe) unten auf der Plattenrückseite z = 0,
 * oben auf der Schräge (senkrecht zur Schräge gemessen; darüber kann seitlich die Wand liegen). Dass der Körper ohne
 * Rippen (b.plain, gegen den die übrigen Prüfungen laufen) ganz im Körper mit Rippen liegt, prüft keepCheck.
 */
/** Halbe Dicke der Stützrippe im Punkt [ρ, z] ihrer Ebene, mit gerundetem Kopf: in der Tiefe t < r unter der Schräge um r − √(r² − (r − t)²) schmaler, verjüngt im Verhältnis der Dicke. */
function ribHalf(rib, p) {
  const { E, T, w, head: r } = rib, l = Math.hypot(E[0] - T[0], T[1] - E[1]);
  const t = ((E[0] - p[0]) * (T[1] - E[1]) - (p[1] - E[1]) * (E[0] - T[0])) / l, lost = t < r ? r - Math.sqrt(Math.max(0, r * r - (r - t) ** 2)) : 0;
  return ribThickness(rib, p) * (0.5 - lost / w);
}

export function ribCheck(kit, d, b, dense = true) {
  const r = { rippenStrahlen: 0, rippenSeiten: 0, rippenSchraege: 0, rippenBoden: 0 };
  const rays = [], th = d.flange.thickness;
  // Lage aus dem Entwurf und der Schale (ohne Flansch), nicht aus dem Bau der Rippen (sonst verschöbe ein Baufehler die Vorgabe mit)
  const ref = ribPlan(kit, b.shell, d.flange, d.wall);
  if (ref.length !== b.ribs.length) throw new Error(`Rippenprüfung: ${b.ribs.length} Rippen gebaut, ${ref.length} erwartet`);
  for (const rib of ref) {
    const { phi, E, T } = rib, cb = (E[0] - T[0]) / Math.hypot(E[0] - T[0], T[1] - E[1]);   // cos der Neigung der Schräge
    // quer: Höhen über der Platte, ρ mittig zwischen Spitze und Schräge (je 0,5 mm Abstand) – unterhalb der Spitze liegt die Außenwand
    // nicht weiter außen als die Spitze (die Wand läuft mit der Höhe nach außen)
    for (const f of pick(dense, [0.03, 0.25, 0.5, 0.75], [0.25, 0.6])) {
      const z = th + f * (T[1] - th), rS = E[0] + (T[0] - E[0]) * (z - th) / (T[1] - th), rW = T[0];
      if (rS - rW < 1.5) continue;
      const rho = (rW + 0.5 + rS - 0.5) / 2, h = ribHalf(rib, [rho, z]);
      // nur 0,5 mm über die Seiten hinaus (weiter draußen kann seitlich die Wand liegen); ein Strahl je Gerade (rayHitsMany ordnet die
      // Ergebniskanten der Geraden zu)
      rays.push({ what: `Querstrahl φ ${(phi * 180 / Math.PI).toFixed(0)}° ρ ${rho.toFixed(1)} z ${z.toFixed(1)}`, ray: [ribPoint(phi, rho, z, -h - 0.5), ribPoint(phi, rho, z, h + 0.5)],
        take: ([s0, s1]) => { r.rippenSeiten = Math.max(r.rippenSeiten, Math.abs(s0 - 0.5), Math.abs(s1 - 0.5 - 2 * h)); } });
    }
    // von unten (unter der Platte ist frei): zwischen Spitze und Rand, das erste Stück (Platte und Rippe) endet auf der Schräge; darüber
    // kann seitlich der Rippenmitte die Wand liegen (sie läuft dort weiter nach außen als in der Mitte) – nur das erste Stück zählt
    for (const f of pick(dense, [0.1, 0.4, 0.7, 0.95], [0.3, 0.8])) for (const g of pick(dense, [-0.4, 0, 0.4], [0])) {
      const rho = T[0] + f * (E[0] - T[0]), zTop = slopeAt(rib, rho), o = g * ribThickness(rib, [rho, zTop]);
      let lo = th, zs = zTop;   // gerundeter Kopf: so hoch, wie die Rippe noch |o| breit ist
      if (rib.head > 0 && ribHalf(rib, [rho, zTop]) < Math.abs(o)) for (let j = 0; j < 60; j++) { const m = (lo + zs) / 2; if (ribHalf(rib, [rho, m]) < Math.abs(o)) zs = m; else lo = m; }
      rays.push({ what: `Strahl von unten φ ${(phi * 180 / Math.PI).toFixed(0)}° ρ ${rho.toFixed(1)} quer ${o.toFixed(1)}`, first: true, to: (zs + 1) / (T[1] + 2), ray: [ribPoint(phi, rho, -1, o), ribPoint(phi, rho, T[1] + 1, o)], take: ([s0, s1]) => {
        r.rippenSchraege = Math.max(r.rippenSchraege, Math.abs(s1 - 1 - zs) * cb); r.rippenBoden = Math.max(r.rippenBoden, Math.abs(s0 - 1));
      } });
    }
  }
  // Durch eine Wandrippe hindurch sagt ein Strahl nichts über die Stützrippe (die Rippen dürfen sich berühren)
  const inWallRib = wallRibPlan(d), clear = rays.filter(({ ray: [p, q], to = 1 }) => !Array.from({ length: 201 }, (_, i) => p.map((v, k) => v + (q[k] - v) * to * i / 200)).some(inWallRib));
  const hits = createSurfaces(kit).rayHitsMany(b.body, clear.map(x => x.ray));
  clear.forEach((x, k) => {
    if (hits[k].length !== 1 && !(x.first && hits[k].length > 1)) throw new Error(`Rippenprüfung: ${x.what} trifft ${hits[k].length} Stücke (${JSON.stringify(hits[k].map(s => s.map(v => +v.toFixed(3))))})`);
    x.take(hits[k][0]); r.rippenStrahlen++;
  });
  return r;
}

// ── Wandrippen (wandrippen.js) ──

/**
 * Wandrippen auf Deckel/Boden gegen ihre Formel, Strahlen gebündelt (wenige Schnitte, siehe unten), beide Seiten (Boden: gespiegelt). Je Rippenstück an
 * Stellen des Wegs (≥ 6 mm von den Enden; nicht an Zylindern, Kreuzungen, Stützrippen):
 * - senkrecht: von oben Oberkante − Fläche (am Körper ohne Rippen, b.plain) = H bzw. bis zur Bauhöhe (Fläche höher als die Bauhöhe: keine Rippe); quer auf halber Höhe ein Stück der
 *   Breite Dicke.
 * - gekippt: entlang der Normalen der Bezugsfläche vom Fuß (1 mm darunter) Oberkante bei 1 + H bzw. an der Bauhöhe (nicht in den Rundungen der Bezugsfläche:
 *   dort steht der Fuß bis ≈ 0,1 mm neben der Wand, die Höhe zählt von der Wand); die Seiten: der Fußpunkt der Seite (Versatz ±Dicke/2 auf
 *   der Fläche) auf H/2 gehoben liegt auf dem Rand – Strahl quer von 2 mm außen, erster Eintritt bei 2.
 * Dazu: der Körper ohne Rippen liegt ganz im Körper mit Rippen (falls nicht schon ribCheck das prüft).
 */
export function wallRibCheck(kit, d0, b, dense = true) {
  const r = { wandrippeStrahlen: 0, wandrippeHoehe: 0, wandrippeSeiten: 0, zylinderStrahlen: 0, zylinderHoehe: 0, zylinderRadius: 0 };
  const S = createSurfaces(kit), G = deckGeometry(d0), d = ribsAtBosses(d0, G), w = d.wallRibs, H = w.height, half = w.thickness / 2, BIG = 10000;
  const sides = w.side === "both" ? [1, -1] : w.side === "top" ? [1] : [-1];
  // Stützrippen am Flansch reichen bis zur Spitze T auf der Wand (z = T[1]); davor prüft ribCheck
  const zFlangeRibs = b.ribs?.length ? Math.max(...b.ribs.map(x => x.T[1])) + w.thickness : -Infinity;
  // Rampen (wandrippen-rampen.js): Sollhöhe H · Anteil der Regel an der Lauflänge; dazu je Rampe zwei eigene Stellen
  const ramps = new Map(deckRamps(d, G).map(R => [R.rib, R]));
  // Enden auf der gerundeten Außenkante (wandrippen-rundung.js): bis zum Stoß prüft sie roundCheck, dahinter ist die Rippe dort voll hoch
  const rounds = roundEnds(d, G), endsOf = rib => rounds.filter(X => X.rib === rib);
  const spots = [];
  const spot = (rib, sp, t) => {
    const [x, z] = sp.P(t), D = sp.D(t), l = Math.hypot(D[0], D[1]);
    if (z < zFlangeRibs) return;
    // Zylinder: gekippt wandern Rippe und Achse mit der Höhe gegeneinander (bis zur Neigung der Normalen · Höhe)
    if (w.bosses.some(o => Math.hypot(o.center[0] - x, o.center[1] - z) < o.d / 2 + 2 + (G.tilt ? Math.max(H, o.h) * Math.hypot(...[0, 2].map(k => G.lift(...o.center, 1)[k] - G.lift(...o.center, 0)[k])) : 0))) return;
    // Kreuzung: ein anderes Rippenstück näher als Dicke + 2 mm (der Querstrahl träfe beide)
    if (w.ribs.some(o => o !== rib && o.path.some(p => Math.hypot(p[0] - x, p[1] - z) < w.thickness + 2))) return;
    // in einer Rundung der Bezugsfläche steht der Fuß neben der Wand: nur die Seiten prüfen, nicht die Höhe (bis 2026-12-25 ganz ausgelassen –
    // genau dort war die Rippe oben zu dünn)
    const bent = !!G.tilt && G.fillets.some(fl => G.wOf(x, z) > fl.a - w.thickness && G.wOf(x, z) < fl.b + w.thickness);
    // dieselbe Stelle nur einmal (eine Stelle der Teilung kann mit einer Rampenstelle zusammenfallen, z. B. ¾ der Rippe = Mitte einer Rampe
    // über die halbe Rippe): zwei gleiche Strahlen in einem Bündel verschmelzen im Boolean, einer bliebe leer (gemessen 2026-12-21)
    if (spots.some(o => o.rib === rib && Math.hypot(o.x - x, o.z - z) < 1e-9)) return;
    const R = ramps.get(rib), mine = endsOf(rib), along = X => { const a = X.m.aOf(t); return X.side ? X.m.L - a : a; };
    if (mine.some(X => along(X) < X.joint + 1)) return;
    const f = !R ? 1 : !mine.length ? R.factor(R.m.aOf(t))
      : Math.min(1, ...R.ends.filter(E => !mine.some(X => X.side === E.side)).map(E => rampShape(E.shape, E.side ? R.m.L - R.m.aOf(t) : R.m.aOf(t), E.Lr, H)));
    spots.push({ rib, sp, t, x, z, n: [D[1] / l, -D[0] / l], f, bent });
  };
  for (const rib of w.ribs) {
    const sp = G.curveOf(rib, false);
    for (const f of pick(dense, [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9], [0.25, 0.5, 0.75])) {
      if (f * sp.L < 6 || (1 - f) * sp.L < 6) continue;
      spot(rib, sp, sp.a + f * (sp.b - sp.a));
    }
    // dicht vor beiden Enden: ein abgeschnittenes Ende läge sonst zwischen der letzten Stelle und dem Rand
    const near = Math.max(6, 2 * w.thickness) / sp.L;
    if (near < 0.25) for (const f of [near, 1 - near]) spot(rib, sp, sp.a + f * (sp.b - sp.a));
    const R = ramps.get(rib);
    if (R) for (const E of R.ends) for (const s of [E.Lr / 2, 0.9 * E.Lr]) if (s >= 6) spot(rib, R.sp, E.at(s));
  }
  // Strahlen gebündelt (jeder Schnitt ist ein Boolean gegen den ganzen Körper und belegt im wasm-Speicher, der nur wächst, Hunderte MB).
  // Gekippt je Seite drei Schnitte – Normalen, „+“, „−“: der Seitenstrahl kreuzt den Normalenstrahl derselben Stelle in der Rippe (ein
  // Argument mit sich schneidenden Kanten verliert im Boolean Stücke), „+“ und „−“ liegen auf derselben Geraden, und rayHitsMany ordnet ein
  // Stück der Geraden zu, durch deren Verlängerung seine Mitte läuft – wo die Wand eben ist, liefe die Normale des Bodens durch die Mitte
  // des Seitenstrahls am Deckel (gemessen 2026-12-14, beim Versuch, Deckel und Boden zusammenzulegen). Senkrecht: ein Strahl durch beide
  // Seiten am Körper, derselbe an der Schale, dann quer.
  // Oben und unten im selben Bündel (gespiegelt an der Mittelebene, sie kreuzen sich nicht): jeder Schnitt mit dem Horn hält rund 270 MB wasm-Speicher fest,
  // gleich ob 11 oder 66 Strahlen (gemessen 2026-12-31); mit sechs Bündeln kam die Prüfung bei dicker Wand an die 4 GB einer Instanz
  const batches = [[], [], []], at = (f, o, lam) => [0, 1, 2].map(k => f.P[k] + o * f.B[k] + lam * f.N[k]);
  const shoot = (k, ray, what, take, empty = false) => batches[k].push({ ray, what, take, empty });
  const where = q => `${q.rib.id} bei x ${q.x.toFixed(1)}, z ${q.z.toFixed(1)}`;
  const fr = G.tilt ? spots.map(q => G.frame(q.sp, q.t)) : null;
  const deckY = new Map(), upright = q => [[q.x, -BIG, q.z], [q.x, BIG, q.z]];
  // |h| oben, unten; negativ: auf dieser Seite der Mittelebene kein Stück (ohne jedes Stück auf beiden), das klärt die Nachmessung unten
  const edge = hs => hs.length ? [hs.at(-1)[1] - BIG, BIG - hs[0][0]] : [-BIG, -BIG];
  for (const sg of sides) {
    const my = p => [p[0], sg * p[1], p[2]];
    spots.forEach((q, i) => {
      if (G.tilt) {
        // Rampen: Sollhöhe H · Anteil entlang der Normalen (wandrippen-rampen.js)
        // Bauhöhe: entlang der Normalen nur bis zur Ebene (unter 1 mm Rest nicht geprüft)
        const Hq = w.cap === null || fr[i].N[1] < 1e-9 ? H * q.f : Math.min(H * q.f, (w.cap - fr[i].P[1]) / fr[i].N[1]);
        if (w.cap !== null && Hq < 1) return;
        if (!q.bent) shoot(0, [my(at(fr[i], 0, -1)), my(at(fr[i], 0, H + 20))], `Normale ${where(q)}`, hs => { r.wandrippeHoehe = Math.max(r.wandrippeHoehe, Math.abs(hs.at(-1)[1] - (1 + Hq))); });
        // Seitenfläche: Fußpunkt der Seite auf halbe Höhe gehoben, Strahl von 2 mm außen quer durch die Rippe, erster Eintritt bei 2 (unter
        // 1 mm Rippenhöhe nicht: der Strahl streifte die Wand)
        if (Hq >= 1) for (const e of [1, -1]) {
          const P = onRule(G.sideOf(q.sp, e, half, q.rib.range).rule, q.t, Hq / 2);
          shoot(e > 0 ? 1 : 2, [my(P.map((v, k) => v + e * 2 * fr[i].B[k])), my(P.map((v, k) => v - e * (w.thickness + 4) * fr[i].B[k]))], `Seite ${e > 0 ? "+" : "−"} ${where(q)}`,
            hs => { const dd = Math.abs(hs[0][0] - 2); if (dd > r.wandrippeSeiten) r.wandrippeSeitenOrt = `Seite ${e > 0 ? "+" : "−"} ${where(q)}, Stücke ${hs.length}`; r.wandrippeSeiten = Math.max(r.wandrippeSeiten, dd); });
        }
      } else if (sg === sides[0]) {
        // senkrecht ein Strahl durch das ganze Horn (Deckel und Boden auf derselben Geraden): Oberkante oben = Ende des letzten Stücks,
        // unten = Beginn des ersten; dieselben Strahlen an der Schale ohne Rippen (zweiter Schnitt) geben die Fläche. Quer auf halber Höhe
        // die Breite – die Querstrahlen hängen von der Fläche ab und folgen im dritten Schritt.
        shoot(0, upright(q), `senkrecht ${where(q)}`, hs => { deckY.set(i, { ...deckY.get(i), top: edge(hs) }); }, true);
        shoot(1, upright(q), `Fläche ${where(q)}`, hs => { deckY.set(i, { ...deckY.get(i), deck: edge(hs) }); }, true);
      }
    });
  }
  // Befund bei einem Fehlschuss: derselbe Strahl einzeln und 0,05 mm versetzt (trifft der versetzte, liegt der Strahl auf einer Kante bzw.
  // Naht des Körpers – ein Fall für die Strahlzuordnung, kein fehlendes Material)
  const probe = ray => {
    const out = { einzeln: S.rayHitsMany(body0, [ray])[0].length };
    for (const [n, dv] of [["y+", [0, 0.05, 0]], ["y−", [0, -0.05, 0]], ["x+", [0.05, 0, 0]], ["z+", [0, 0, 0.05]]]) out[n] = S.rayHitsMany(body0, [ray.map(p => p.map((v, k) => v + dv[k]))])[0].length;
    return JSON.stringify(out);
  };
  let body0 = null;
  const run = (body, list) => list.length && S.rayHitsMany(body, list.map(x => x.ray)).forEach((hs, k) => {
    if (!hs.length && !list[k].empty) {
      body0 = body;
      // Nachbarn im selben Bündel: kürzester Abstand der Strecken < 1 mm
      const seg = (a, b) => { const d = (p, q) => Math.hypot(...p.map((v, i) => v - q[i])); let m = Infinity;
        for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) m = Math.min(m, d(a[0].map((v, c) => v + (a[1][c] - v) * i / 20), b[0].map((v, c) => v + (b[1][c] - v) * j / 20))); return m; };
      const near = list.filter((x, j) => j !== k && seg(x.ray, list[k].ray) < 1).map(x => `${x.what} (${seg(x.ray, list[k].ray).toFixed(3)} mm)`);
      throw new Error(`Wandrippenprüfung: ${list[k].what} trifft nichts (Stücke: ${probe(list[k].ray)}, Strahl ${JSON.stringify(list[k].ray.map(p => p.map(v => +v.toFixed(3))))}, Nachbarn: ${near.join("; ") || "keine"}, Bündel ${list.length})`);
    }
    list[k].take(hs); r.wandrippeStrahlen++;
  });
  run(b.body, batches[0]);
  run(G.tilt ? b.body : b.plain ?? b.body, batches[1]);
  if (G.tilt) run(b.body, batches[2]);
  if (!G.tilt) {
    // OpenCascade übersieht das Stück einer Seite manchmal ganz (2027-01-01: Ellipsenrampe an den Mundecken, ein 0,03 mm breiter Streifen, FreeCAD
    // misst dort die volle Rippe; wie bei den Seitenrippen, longBands). Ob das Material dort fehlt, sagt ein Quader an derselben Stelle (bandAt; er
    // mittelt über 0,1 mm und liegt in einer gekrümmten Rampe um einige 1e-5 mm daneben), die Höhe misst der Strahl 0,5 mm weiter gegen den
    // Sollwert dort. Ist der Quader leer oder fehlt das Stück auch daneben, ist es ein Fehler.
    const lost = (v, k) => v[k] < 0;
    spots.slice().forEach((q, i) => {
      const { top, deck } = deckY.get(i), ks = sides.map(sg => sg > 0 ? 0 : 1);
      if (!ks.some(k => lost(top, k) || lost(deck, k))) return;
      const plain = b.plain ?? b.body;
      for (const k of ks) for (const [body, v] of [[b.body, top], [plain, deck]]) {
        if (lost(v, k) && !S.bandAt(body, q.x, q.z, ...(k ? [-BIG, 0] : [0, BIG]))) throw new Error(`Wandrippenprüfung: ${where(q)} kein Material ${k ? "unten" : "oben"}`);
      }
      const n = spots.length, l = Math.hypot(...q.sp.D(q.t));
      for (const ds of [0.5, -0.5]) if (spots.length === n) spot(q.rib, q.sp, q.t + ds / l);
      if (spots.length === n) throw new Error(`Wandrippenprüfung: neben ${where(q)} keine Stelle zum Nachmessen`);
      const next = spots.pop(), again = { top: edge(S.rayHits(b.body, ...upright(next))), deck: edge(S.rayHits(plain, ...upright(next))) };
      if (ks.some(k => lost(again.top, k) || lost(again.deck, k))) throw new Error(`Wandrippenprüfung: ${where(next)} auch neben der ersten Stelle kein Stück`);
      spots[i] = next; deckY.set(i, again); r.wandrippeNachgemessen = (r.wandrippeNachgemessen ?? 0) + 1;
    });
    const across = [];
    for (const sg of sides) spots.forEach((q, i) => {
      const k = sg > 0 ? 0 : 1, top = deckY.get(i).top[k], deck = deckY.get(i).deck[k], want = w.cap !== null ? Math.max(deck, Math.min(deck + H * q.f, w.cap)) : deck + H * q.f;
      r.wandrippeHoehe = Math.max(r.wandrippeHoehe, Math.abs(top - want));
      // liegt die Fläche über der Bauhöhe, steht dort keine Rippe (Oberkante = Fläche, eben geprüft); unter 1 mm streifte der Strahl die Wand
      // (ebenso vor dem Beginn einer Rampe, deren Bogen die Fläche erst dahinter erreicht)
      if (want - deck < 1) return;
      const y = sg * (deck + (want - deck) / 2), e = half + 2;   // kurz: Nachbarrippen und Zylinder bleiben außerhalb
      across.push({ ray: [[q.x - e * q.n[0], y, q.z - e * q.n[1]], [q.x + e * q.n[0], y, q.z + e * q.n[1]]], what: `quer ${where(q)}`, take: hs => {
        if (hs.length !== 1) throw new Error(`Wandrippenprüfung: Querstrahl ${where(q)} trifft ${hs.length} Stücke`);
        r.wandrippeSeiten = Math.max(r.wandrippeSeiten, Math.abs(hs[0][1] - hs[0][0] - w.thickness));
      } });
    });
    run(b.body, across);
  }
  Object.assign(r, rampStartCheck(kit, d, G, b.body, ramps, sides), { mundNaehte: mouthSeams(kit, d, b.body) });
  if (w.ribs.length && !spots.length && !rounds.length) throw new Error("Wandrippenprüfung: keine Stelle zum Prüfen");
  if (w.bosses.length) Object.assign(r, bossCheck(S, d, G, b, sides));
  return r;
}

/**
 * Kanten zwischen zwei Teilflächen des Mundzylinders: am Ende einer Rippe treffen sich dort sonst vier Kanten statt drei, NX verrundet die Ecke nicht
 * (Befund 2026-12-31). Soll 0: Rand der Schale und Rippenenden sind eine Fläche.
 */
function mouthSeams(kit, d, body) {
  const { oc, parts } = kit, { arcR, zFocus } = d.s;
  const own = parts(body, "TopAbs_FACE").map(f => oc.TopoDS.Face(f)).filter(f => {
    const a = new oc.BRepAdaptor_Surface(f, true);
    if (a.GetType() !== "GeomAbs_Cylinder") return false;
    const c = a.Cylinder(), p = c.Axis().Location();
    return Math.abs(c.Radius() - arcR) < 1e-5 && Math.abs(c.Axis().Direction().Y()) > 1 - 1e-9 && Math.hypot(p.X(), p.Z() - zFocus) < 1e-5;
  });
  const edges = own.flatMap(f => parts(f, "TopAbs_EDGE"));
  return edges.filter((e, i) => edges.some((o, j) => j > i && o.IsSame(e))).length;
}

/**
 * Rampen der Längsrippen am Throat und am Mund (ohne Flansch): beide Seiten beginnen auf der Kante (z = 0 bzw. Mundbogen) in der Höhe der Regel. Der Ort dort aus
 * den Wegen der Rippen (Seitenlinie ± Dicke/2 auf der Kante), nicht aus dem Bau. rampeKante: Abstand der nächsten Ecke des Körpers, und wie hoch eine Ecke über
 * der Kante darüber liegt.
 */
function rampStartCheck(kit, d, G, body, ramps, sides) {
  const { oc, parts } = kit, w = d.wallRibs, half = w.thickness / 2, r = { rampeKante: 0, rampeKanteStellen: 0 }, want = [];
  const inside = side => side ? (x, z) => d.s.arcR - Math.hypot(x, z - d.s.zFocus) : (x, z) => z;   // Abstand von der Kante
  for (const { rib, sp, ends } of ramps.values()) for (const E of ends) {
    const edge = inside(E.side);
    if (rib.kind !== "long" || !rib.rim?.[E.side] || Math.abs(edge(...sp.P(E.at(0)))) > 1e-6) continue;
    const law = rampLaw(E.shape, E.Lr, w.height);
    if (law.start > 0) continue;   // Bogen mit Radius über H: beginnt erst hinter der Kante
    for (const q of [half, -half]) {
      const foot = s => { const t = E.at(s); if (G.tilt) return G.onLine(G.frame(sp, t), q, 0).p; const [x, z] = sp.P(t), D = sp.D(t), l = Math.hypot(...D), X = x + q * D[1] / l, Z = z - q * D[0] / l; return [X, G.outer().h(X, Z), Z]; };
      let lo = -E.Lr / 2, hi = E.Lr / 2;
      for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; const f = foot(m); if (edge(f[0], f[2]) < 0) lo = m; else hi = m; }
      const [x, h, z] = foot(lo), up = w.height * rampShape(E.shape, 0, E.Lr, w.height);
      for (const sg of sides) want.push({ x, h, z, up, sg, edge });
    }
  }
  if (!want.length) return r;
  const corners = parts(body, "TopAbs_VERTEX").map(v => { const p = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v)), q = [p.X(), p.Y(), p.Z()]; p.delete(); return q; });
  for (const { x, h, z, up, sg, edge } of want) {
    const near = Math.min(...corners.map(q => Math.hypot(q[0] - x, sg * q[1] - h, q[2] - z)));
    const over = Math.max(0, ...corners.filter(q => Math.abs(edge(q[0], q[2])) < 1e-6 && Math.hypot(q[0] - x, q[2] - z) < 1e-3 && sg * q[1] > h - 1e-3).map(q => sg * q[1] - h - up));
    r.rampeKante = Math.max(r.rampeKante, near, over); r.rampeKanteStellen++;
  }
  return r;
}

/** Ring an der scharfen Kante: die gedachte Rundung liegt in der Wand; so weit entlang der Höhenrichtung reicht die Wand über den Fuß (Viertelkreis bzw.
 *  -ellipse bis an Deckel oder Seitenwand). */
function underEdge(X, sc, x, tilt) {
  if (sc.deck || sc.wall) return 0;
  const th = sc.at(x).v * Math.PI / 2, sn = Math.sin(th), cs = Math.cos(th), a = tilt ? X.r : X.s1(0);
  return Math.min(sn > 1e-9 ? X.r * (1 - sn) / sn : Infinity, cs > 1e-9 ? a * (1 - cs) / cs : Infinity);
}

/**
 * Rippen auf der gerundeten Außenkante am runden Throat (wandrippen-rundung.js) gegen ihre Formel: je Abschnitt über Winkel bzw. Höhe Strahlen
 * vom Fuß (1 mm darunter) entlang der Höhenrichtung – letzter Austritt bei 1 + h –, und auf halber Höhe quer von außen auf beide Seiten, Beginn
 * näher als jede andere Rippe (JOINT_GAP). Strahlen durch den Flansch und seine Stützrippen (Körper ohne Wandrippen, b.plain) entfallen.
 * Über einer Grenze der Wand (rough) eigene Werte, Grenze ROUGH_EPS. Abweichung entlang der Höhe senkrecht zur Fläche umgerechnet (Steigung der
 * Rampe). Strahlen durch Zylinder der Seitenrippen entfallen.
 */
export function roundCheck(kit, d0, b, dense = true) {
  const r = { rundungStrahlen: 0, rundungHoehe: 0, rundungSeiten: 0, rundungGlatt: 0 };
  const G = deckGeometry(d0), d = ribsAtBosses(d0, G), w = d.wallRibs, rounds = roundEnds(d, G), sides = roundSides(d, G, rounds), half = w.thickness / 2, S = createSurfaces(kit);
  const flips = w.side === "both" ? [1, -1] : w.side === "top" ? [1] : [-1], my = p => [p[0], -p[1], p[2]], mx = p => [-p[0], p[1], p[2]], same = p => p;
  const all = [...rounds.map(X => ({ rib: X.rib, what: `${X.rib.id} ${X.side ? "Ende" : "Beginn"}`, rough: sc => sc.deck ? X.roughDeck : X.rough, secs: [...(X.capped?.seam ? X.capped.secs : X.lean?.secs ?? X.secs), deckSection(G, X)], foot: (sc, x, vq) => endFoot(X, sc, x, vq), under: X.rib.sharp ? (sc, x) => underEdge(X, sc, x, G.tilt) : () => 0, maps: flips.map(f => f > 0 ? same : my) })),
    ...sides.own.map(X => ({ what: `Seite ${X.c.id}`, rough: () => X.rough, secs: X.secs, foot: X.foot, under: () => 0, maps: [same, mx] }))];
  const bosses = w.flank ? flankGeometry(d).bosses : [], list = [];
  // Beginnt ein Seitenstrahl in einer anderen Deckelrippe (dünne Wand: sie mündet dort schräg ein), sagt er nichts über die eigene Seite
  const lines = w.ribs.map(rib => { const c = G.curveOf(rib); return { rib, pts: Array.from({ length: 4001 }, (_, i) => c.P(c.a + (c.b - c.a) * i / 4000)) }; });
  const inOther = (X, q) => lines.some(l => l.rib !== X.rib && l.pts.some(p => Math.hypot(Math.abs(p[0]) - Math.abs(q[0]), p[1] - q[2]) < half));
  // ebenso in einer Seitenlängsrippe oder dicht an ihrer Kante (0,1 mm wie bei den Zylindern, inBoss): genau auf der Kante entschied die Rundung, ob der
  // Strahl sie trifft – fünf Rippen, eckiger Throat, Wand 10: Fehlalarm 0,4 mm, die ganze Länge bis zum Strahlbeginn (2026-12-29)
  const FG = w.flank ? flankGeometry(d) : null, longs = (FG?.long ?? []).map(L => Array.from({ length: 1001 }, (_, i) => { const t = L.a + (L.b - L.a) * i / 1000, { P, N } = FG.frame(t); return { P, N, yc: L.yc(t), h: Math.min(FG.Hs, L.hOf(t) + 0.1) }; }));
  const gap = longs.map(pts => Math.max(...pts.slice(1).map((s, i) => Math.hypot(s.P[0] - pts[i].P[0], s.P[1] - pts[i].P[1]))));   // Abstand der Stellen längs
  // Höhe über der Wand auf der Normalen einer Stelle: hinter den Enden und über einer Rampe ist keine Längsrippe (ein Kreis um die Stellen ließ dort bis Hs weit nichts prüfen)
  const inLong = q => longs.some((pts, i) => pts.some(s => {
    const x = Math.abs(q[0]) - s.P[0], z = q[2] - s.P[1];
    return Math.abs(q[1] - s.yc) <= FG.t / 2 + 0.1 && Math.abs(x * s.N[1] - z * s.N[0]) <= gap[i] && Math.abs(x * s.N[0] + z * s.N[1]) <= s.h;
  }));
  // Bauhöhe: Deckelrippen (und mit ihnen durchgehende) reichen entlang der Höhenrichtung nur bis zur Ebene; unter ihr steht nichts (h ≤ 0)
  const capped = (X, f) => { const top = X.rib && w.cap !== null && f.N[1] > 1e-9 ? (w.cap - f.P[1]) / f.N[1] : Infinity; return top < f.h ? { ...f, h: top, flat: true } : f; };
  const START = 0.8 * JOINT_GAP, plus = (p, n, k) => p.map((v, i) => v + k * n[i]), dist = (p, q) => Math.hypot(...p.map((v, i) => v - q[i]));
  // Läuft der Strahl durch einen Zylinder der Seitenrippen (Abstand zu dessen Achse, quer zu ihr gemessen), mäße er diesen
  const inBoss = ray => { const [p, q] = ray.map(v => [Math.abs(v[0]), v[1], v[2]]); return bosses.some(o => {
    const [a, c] = [p, q].map(v => [(v[0] - o.P[0]) * o.T[0] + (v[2] - o.P[1]) * o.T[1], v[1] - o.yc]), D = [c[0] - a[0], c[1] - a[1]];
    const k = Math.max(0, Math.min(1, -(a[0] * D[0] + a[1] * D[1]) / (D[0] ** 2 + D[1] ** 2 || 1)));
    return Math.hypot(a[0] + k * D[0], a[1] + k * D[1]) < o.R + 0.1;
  }); };
  const measure = x => { if (!inBoss(x.ray)) list.push(x); };
  for (const X of all) for (const sc of X.secs) for (const x of pick(dense, [0.15, 0.5, 0.85], [0.5])) {
    const f = capped(X, X.foot(sc, x, 0)), low = X.under(sc, x);
    if ((f.flat ? Math.abs(f.h - low) : f.h) < 0.3) continue;
    const dx = 1e-4, a = X.foot(sc, x - dx, 0), c = X.foot(sc, x + dx, 0), k = f.flat ? 0 : (c.h - a.h) / Math.max(1e-12, dist(plus(a.P, a.N, f.h), plus(c.P, c.N, f.h)));
    const note = (key, dev) => { const q = X.rough(sc) ? "rundungGlatt" : key; if (dev > r[q]) { r[q] = dev; r[`${q}Ort`] = `${X.what}, w ${x}, Winkel ${sc.deck ? "Deckel" : sc.at ? sc.at(x).v.toFixed(3) : "Wand"}`; } };
    for (const m of X.maps) {
      // Bauhöhe unter der Außenfläche: über der Wand steht nichts
      if (f.h < low) { measure({ from: 0, none: true, ray: [m(plus(f.P, f.N, low + 0.3)), m(plus(f.P, f.N, low + 20))], what: `Rundung über der Bauhöhe ${X.what}`, take: hs => note("rundungHoehe", hs[0][1] - hs[0][0]) }); continue; }
      // Oberkante in einer Seitenlängsrippe (nur oben verbundene Rippen enden in ihr): der Strahl misst deren Höhe
      if (!inLong(m(plus(f.P, f.N, f.h)))) measure({ from: 1 + EPS_FORM, ray: [m(plus(f.P, f.N, -1)), m(plus(f.P, f.N, f.h + 20))], what: `Rundung Höhe ${X.what}`, take: hs => note("rundungHoehe", Math.abs(hs.at(-1)[1] - (1 + f.h)) / Math.hypot(1, k)) });
      if (f.h - low >= 1) for (const e of [1, -1]) {
        const q = X.foot(sc, x, e * half), o = X.foot(sc, x, -e * half), B = q.P.map((v, i) => v - o.P[i]), l = Math.hypot(...B), n = B.map(v => v / l), Q = sc.side ? sc.side(x, e * half) : plus(q.P, q.N, (low + Math.min(q.h, f.h)) / 2);
        measure({ from: 0, ray: [m(plus(Q, n, START)), m(plus(Q, n, -half / 2))], what: `Rundung Seite ${X.what}`, take: hs => {
          // … oder kreuzt er auf dem Weg zur Seite eine Seitenlängsrippe (er läuft auf der Rundung schräg, an ihrer Kante 0,0006 bis 0,13 mm), misst er deren Rand
          if (!inOther(X, plus(Q, n, START)) && !Array.from({ length: 21 }, (_, i) => START * i / 20).some(k => inLong(m(plus(Q, n, k))))) note("rundungSeiten", Math.abs(hs[0][0] - START)); } });
      }
    }
  }
  const other = d.flange && list.length ? S.rayHitsMany(b.plain, list.map(x => x.ray)).map((hs, i) => hs.some(h => h[1] > list[i].from + 1e-3)) : [];
  // Stützrippen (nicht in b.plain): Platte der Dicke w in der Ebene φ unter der Schräge E → T
  const inRib = p => (b.ribs ?? []).some(R => {
    const rho = p[0] * Math.cos(R.phi) + p[1] * Math.sin(R.phi), off = p[1] * Math.cos(R.phi) - p[0] * Math.sin(R.phi);
    return rho > 0 && rho <= R.E[0] && Math.abs(off) <= R.w / 2 && p[2] <= slopeAt(R, rho);
  });
  list.forEach((x, i) => { for (let k = 0; k <= 100 && !other[i]; k++) if (inRib(x.ray[0].map((v, j) => v + (x.ray[1][j] - v) * k / 100))) other[i] = true; });
  if (list.length) S.rayHitsMany(b.body, list.map(x => x.ray)).forEach((hs, i) => {
    if (other[i]) return;
    if (!hs.length && list[i].none) { r.rundungStrahlen++; return; }
    if (!hs.length) throw new Error(`Wandrippenprüfung: ${list[i].what} trifft nichts (Strahl ${JSON.stringify(list[i].ray.map(p => p.map(v => +v.toFixed(3))))})`);
    list[i].take(hs); r.rundungStrahlen++;
  });
  return r;
}

/**
 * Seitenrippen (seitenrippen.js) gegen die Formel, beide Seiten, in drei Bündeln (Strahlen eines Bündels kreuzen sich nicht):
 * - senkrecht: Längsrippen bei Abstand Hs/2 auf der Normalen der Stelle τ – je Rippe ein Stück f·Y(τ) ± t/2 (die Senkrechte liegt auf der
 *   Normalen, trifft die Bänder also genau bei τ); Querrippen bei Hs/2 und im Eckbogen (Hs − Ro/2): ein Stück ±min(yTop, Bogen);
 * - quer (entlang T): Querrippen in einer Höhe fern der Längsrippen, ein Stück der Dicke t, mittig;
 * - entlang der Normalen von außen: Eintritt bei Hs (Längsrippen auf Mitte yc, Querrippen in der Höhe des Querstrahls);
 * - Zylinder: Achse (Bohrungsboden bzw. Oberseite), Ring (Oberseite), diagonal durch die Achse (Radien, Bohrung) – eigenes Bündel.
 */
export function flankRibCheck(kit, d, b, dense = true) {
  const round = hasRounding(d.morph) || d.wallRibs.ribs.some(r => r.sharp) ? roundSides(d, deckGeometry(d)) : { own: [], skip: new Set(), joined: [] }, onRound = round.skip;   // auf der gerundeten Außenkante: roundCheck
  const S = createSurfaces(kit), G = flankGeometry(d, round.joined), { Hs, t, frame, Y } = G, BIG = 10000;
  const r = { seiteStrahlen: 0, seiteLaengs: 0, seiteAussen: 0, seiteQuerDicke: 0, seiteQuerOben: 0, seiteZylinderOben: 0, seiteZylinderRadius: 0, seiteRampe: 0 };
  const bundles = [[], [], [], [], []], at = (P, N, T, a, dd, y) => [P[0] + a * T[0] + dd * N[0], y, P[1] + a * T[1] + dd * N[1]];
  const mx = p => [-p[0], p[1], p[2]];
  const shoot = (k, ray, what, take) => { for (const m of [false, true]) bundles[k].push({ ray: m ? ray.map(mx) : ray, what: `${what}${m ? " links" : ""}`, take }); };
  const outside = dev => (hs, what) => { const v = dev(hs); if (v > r.seiteAussen) Object.assign(r, { seiteAussen: v, seiteAussenOrt: what }); };
  // Bänder der Längsrippen auf einem senkrechten Strahl. OpenCascade findet den Schnitt Gerade × Rippenseite nicht immer (2026-12-28: drei Rippen,
  // 10 mm Wand, eine von vier gleichen Rippen fehlte im Strahl, FreeCAD ebenso, das Volumen dort war vollständig). Was der Strahl nicht meldet,
  // misst ein Quader an derselben Stelle (bandAt) mit derselben Grenze; ist auch er leer, fehlt die Rippe.
  const longBands = (hs, want, ray, what) => {
    const got = hs.map(([a0, a1]) => [a0 - BIG, a1 - BIG]), bad = n => { throw new Error(`Seitenrippenprüfung: ${what} ${n} Stücke statt ${want.length}`); };
    const mine = want.map(y => got.filter(([lo, hi]) => lo < y && hi > y));
    if (mine.some(m => m.length > 1) || new Set(mine.flat()).size !== got.length || mine.flat().length !== got.length) bad(got.length);
    const bands = want.map((y, i) => {
      if (mine[i].length) return mine[i][0];
      const gap = Math.min(1, ...want.filter((_, j) => j !== i).map(o => (Math.abs(o - y) - t) / 2));
      r.seiteQuader = (r.seiteQuader ?? 0) + 1;
      return S.bandAt(b.body, ray[0][0], ray[0][2], y - t / 2 - gap, y + t / 2 + gap);
    });
    if (bands.includes(null)) bad(bands.filter(Boolean).length);
    bands.forEach(([lo, hi], i) => { r.seiteLaengs = Math.max(r.seiteLaengs, Math.abs(lo - (want[i] - t / 2)), Math.abs(hi - (want[i] + t / 2))); });
  };
  const reach = Math.max(t, ...G.bosses.map(b => 2 * b.R)) + 4;
  // Querrippen, wo sie wirklich stehen: eine durchgehende ohne „Verbinden“ folgt dem Bogen der Wellenfront, steht also neben c.P und schräg zur
  // Wandnormalen (bei Wand 26 und 147° 5 mm und 20°: ein Strahl auf die Längsrippe lief in sie, gemessen 2026-12-31), bei ihr zählt darum auch der Abstand außen in der Höhe Hs
  const mid = (a, b) => a.map((v, k) => (v + b[k]) / 2), seats = G.cross.map(c => { const j = round.joined.find(x => x.c.id === c.id); return j ? { P: mid(j.faces[0].P, j.faces[1].P), N: mid(j.faces[0].N, j.faces[1].N), hs: [0, Hs] } : { P: c.P, N: c.N, hs: [0] }; });
  const near = tau => { const { P, N } = frame(tau); return seats.some(s => s.hs.some(h => Math.hypot(...[0, 1].map(k => P[k] + h * N[k] - s.P[k] - h * s.N[k])) < reach)); };
  // voll hoch (nicht in einer Rampe): dort die Höhe Hs
  const full = tau => G.long.every(l => l.hOf(tau) >= Hs - 1e-9);
  for (const L of G.long.slice(0, 1)) for (const f of pick(dense, [0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 0.97], [0.3, 0.7])) {
    const tau = L.a + (L.b - L.a) * f;
    // in der Schleife einer Faltung (τ1, τ2) endet die Zeile innen – die Außenkante dort prüft der Strahl auf die Kante X
    if (near(tau) || !full(tau) || G.long.some(l => l.folds.some(F => tau > F.t1 && tau < F.t2))) continue;
    const { P, N, T } = frame(tau), want = G.long.map(l => l.yc(tau)).sort((x, y) => x - y);
    shoot(0, [at(P, N, T, 0, Hs / 2, -BIG), at(P, N, T, 0, Hs / 2, BIG)], `Längsrippen senkrecht bei τ ${tau.toFixed(3)}`, (hs, what, ray) => {
      longBands(hs, want, ray, `senkrecht bei τ ${tau.toFixed(3)}`);
    });
    for (const l of G.long) { const b = l.base(tau); shoot(2, [at(b.P, b.N, T, 0, Hs + 3, l.yc(tau)), at(b.P, b.N, T, 0, 1, l.yc(tau))], `Längsrippe außen bei τ ${tau.toFixed(3)}`, outside(hs => Math.abs(hs[0][0] - 3 + l.raise(tau)))); }
  }
  // Faltung: Kante X (Selbstschnitt der Parallele) – Strahl auf der Winkelhalbierenden der Normalen bei τ1 und τ2, Eintritt genau in X;
  // daneben je eine Zeile außerhalb der Schleife mit voller Höhe. Eigenes Bündel: der Strahl auf X kreuzt die Nachbarn fast parallel
  for (const L of G.long) for (const F of L.folds) {
    const A = frame(F.t1), B = frame(F.t2), m = [A.N[0] + B.N[0], A.N[1] + B.N[1]], lm = Math.hypot(...m), M = [m[0] / lm, m[1] / lm];
    const y = L.yc((F.t1 + F.t2) / 2), Xp = (dd) => [F.X[0] + dd * M[0], y, F.X[1] + dd * M[1]];
    // nicht an Querrippe oder Zylinder: der Strahl begänne darin
    if (!near(F.t1) && !near(F.t2)) shoot(4, [Xp(3), Xp(-1)], `Längsrippe Kante der Faltung τ ${F.t1.toFixed(4)}/${F.t2.toFixed(4)}`, outside(hs => Math.abs(hs[0][0] - 3)));
    // Fächer: senkrecht durch die Mitte der Zeile bei (τ1 + τ2)/2 (von der Einbettung nach X), Band f·Y ± t/2 dieser Stelle
    // (nicht in einer Querrippe oder einem Zylinder: dort mäße der Strahl deren Höhe; über die Kante durchgehende liegen neben c.P: seats)
    const tm = (F.t1 + F.t2) / 2, Q = [0, 1].map(k => (frame(tm).P[k] - G.e * frame(tm).N[k] + F.X[k]) / 2);
    if (L === G.long[0] && !G.cross.some((c, i) => c.ring ? Math.hypot(Q[0] - seats[i].P[0], Q[1] - seats[i].P[1]) < reach : Math.abs((Q[0] - c.P[0]) * c.T[0] + (Q[1] - c.P[1]) * c.T[1]) <= Math.max(t / 2, ...G.bosses.filter(b => b.cross === c.id).map(b => b.R)))) {
      const want = G.long.map(l => l.yc(tm)).sort((x, y) => x - y);
      shoot(3, [[Q[0], -BIG, Q[1]], [Q[0], BIG, Q[1]]], `Längsrippen senkrecht im Fächer τ ${tm.toFixed(4)}`, (hs, what, ray) => {
        longBands(hs, want, ray, "Fächer");
      });
    }
    for (const tau of [F.t1 - (F.tc - F.t1) / 2, F.t2 + (F.t2 - F.te) * 50]) {
      if (near(tau)) continue;
      const { P, N, T } = frame(tau);
      shoot(2, [at(P, N, T, 0, Hs + L.back(tau) + 3, L.yc(tau)), at(P, N, T, 0, L.back(tau) + 1, L.yc(tau))], `Längsrippe außen neben der Faltung τ ${tau.toFixed(4)}`, outside(hs => Math.abs(hs[0][0] - 3)));
    }
  }
  // Querrippe an einer Längsrippe: Außenseite c.top, auf der Höhe jeder Längsrippe, bis kurz vor den Rand
  for (const c of G.cross) if (matched(c, round)) for (const L of G.long) {
    const yc = L.yc(c.tau), top = (c.levels.find(l => Math.abs(yc) >= l.lo && Math.abs(yc) <= l.hi) ?? c).top;
    if (c.ramp && Math.abs(yc) > c.yTop - Math.max(c.ramp.start, c.ramp.end)) continue;
    for (const f of pick(dense, [-0.95, -0.5, 0.5, 0.95], [-0.95, 0.95])) shoot(4, [at(c.P, c.N, c.T, f * t / 2, Hs + 3, yc), at(c.P, c.N, c.T, f * t / 2, 1, yc)], `Querrippe ${c.id} an der Längsrippe, quer ${f}`, outside(hs => Math.abs(hs[0][0] - (Hs + 3 - top(f * t / 2)))));
  }
  // Ende in der Throat-Ebene: längs der Hornachse von vorn auf die Stirn, auf halber Höhe – vor der Ebene steht nichts
  for (const L of G.long) if (L.front?.ahead && (!L.ramp?.start || L.front.full)) {
    const { T } = frame(L.a), { P, N } = L.base(L.a), hm = Hs / 2, x = P[0] + hm * N[0] - (P[1] + hm * N[1]) / T[1] * T[0];
    shoot(3, [[x, L.yc(L.a), -30], [x, L.yc(L.a), 2]], `Längsrippe f ${L.f.toFixed(2)} Stirn am Throat`, outside(hs => Math.abs(hs[0][0] - 30)));
  }
  // Rampen der Längsrippen: entlang N von außen bis in die Wand, Eintritt bei der Höhe Hs · rampShape (über die Lauflänge, nicht über den
  // Parameter des Baus)
  for (const L of G.long) if (L.ramp) {
    const R = L.ramp, xs = pick(dense, [0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95], [0.3, 0.7]);
    const taus = [...(R.start > 0 ? xs.map(f => G.tauAtArc(R.sa + f * R.start)) : []), ...(R.end > 0 ? xs.map(f => G.tauAtArc(R.sb - f * R.end)) : [])];
    for (const tau of taus) {
      // auf der Rundung liegt die Oberseite am Fuß auf der Wand (foot), nicht mehr genau auf der Normalen der Stelle: der Strahl läuft durch ihren Punkt
      // (am Fuß unter der Wand: Eintritt an der Wand, Höhe 0)
      const { P, N } = frame(tau), h = L.hOf(tau), top = L.topAt(tau, h, 0, R.foot[G.arcOf(tau) - R.sa <= R.start ? 0 : 1]);
      const Q = (top[0] - P[0]) * N[0] + (top[2] - P[1]) * N[1] < L.back(tau) ? L.topAt(tau, 0, 0, null) : top;
      if (near(tau) || L.front && Q[2] < 0.05) continue;   // vor der Throat-Ebene abgeschnitten
      const sv = G.arcOf(tau), q = 1e-4;
      const k = (L.hOf(G.tauAtArc(sv + q)) - L.hOf(G.tauAtArc(sv - q))) / (2 * q);
      shoot(2, [[Q[0] + 3 * N[0], Q[1], Q[2] + 3 * N[1]], [Q[0] - (h + 1) * N[0], Q[1], Q[2] - (h + 1) * N[1]]], `Längsrippe Rampe bei τ ${tau.toFixed(3)}`, hs => { r.seiteRampe = Math.max(r.seiteRampe, slanted(hs[0][0] - 3, k)); });
    }
  }
  // Abweichung entlang N an einer Stelle mit Steigung k (Höhe über der Lauflänge): senkrecht zur Fläche |Δ| / √(1 + k²) – die Anpassung
  // hält den Abstand ein, entlang N wächst er an steilen Stellen der Rampe (Ellipse am Ende senkrecht)
  const slanted = (dev, k) => Math.abs(dev) / Math.hypot(1, k);
  // Höhe oben bzw. unten, auf der die Außenkante der Querrippe auf dd fällt (d(y) fällt zum Ende hin)
  const reachY = (c, dd, sign) => {
    if (c.dOut(0) < dd) return 0;
    let lo = 0, hi = c.yTop;
    if (c.dOut(sign * hi) >= dd) return hi;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; c.dOut(sign * m) >= dd ? (lo = m) : (hi = m); }
    return lo;
  };
  for (const c of G.cross) {
    if (onRound.has(c.id)) continue;
    const { P, N, T, Ro, cy, yTop } = c, mine = G.bosses.filter(b => b.P === P);
    const bands = [...G.long.map(l => [l.yc(c.tau), t / 2 + 1]), ...mine.map(b => [b.yc, b.R + 1])];
    // Höhe fern der Längsrippen und Zylinder (Mitte der größten Lücke zwischen ihren Bändern und ±0,8·cy)
    const edges = [-0.8 * Math.min(cy, yTop), ...bands.flatMap(([y, h]) => [y - h, y + h]), 0.8 * Math.min(cy, yTop)].sort((x, y) => x - y);
    let yq = 0, gap = -1;
    for (let i = 0; i + 1 < edges.length; i += 2) if (edges[i + 1] - edges[i] > gap) { gap = edges[i + 1] - edges[i]; yq = (edges[i] + edges[i + 1]) / 2; }
    if (!(gap > 0)) throw new Error(`Seitenrippenprüfung: Querrippe ${c.id} ohne freie Höhe`);
    // senkrecht durch die Mitte der Rippe; nicht durch eine Bohrung (die teilte das Stück)
    for (const dd of (Ro > 0.5 ? [Hs / 2, Hs - Ro / 2] : [Hs / 2]).filter(x => !mine.some(b => b.r > 0 && x > b.bore - 1e-6))) {
      // ohne Rampe aus dem Bogen (unabhängig von dOut), mit Rampe aus dOut
      const u = dd - (Hs - Ro), top = c.ramp ? reachY(c, dd, 1) : Ro > 0 && u > 0 ? Math.min(yTop, cy + Math.sqrt(Ro * Ro - u * u)) : yTop;
      const bot = c.ramp ? reachY(c, dd, -1) : top;
      // mit Rampe senkrecht zur Außenkante gemessen (der Strahl läuft in der Höhe, die Kante fällt mit d'(y)): |Δy| · |d'| / √(1 + d'²)
      const across = (dy, y) => { if (!c.ramp) return Math.abs(dy); const k = (c.dOut(y + 1e-4) - c.dOut(y - 1e-4)) / 2e-4; return Math.abs(dy) * Math.abs(k) / Math.hypot(1, k); };
      shoot(0, [at(P, N, T, 0, dd, -BIG), at(P, N, T, 0, dd, BIG)], `Querrippe ${c.id} senkrecht bei ${dd.toFixed(1)}`, hs => {
        if (hs.length !== 1) throw new Error(`Seitenrippenprüfung: Querrippe ${c.id} senkrecht ${hs.length} Stücke`);
        r.seiteQuerOben = Math.max(r.seiteQuerOben, across(hs[0][0] - BIG + bot, -bot), across(hs[0][1] - BIG - top, top));
      });
    }
    shoot(1, [at(P, N, T, -t / 2 - 3, Hs / 2, yq), at(P, N, T, t / 2 + 3, Hs / 2, yq)], `Querrippe ${c.id} quer`, hs => {
      if (hs.length !== 1) throw new Error(`Seitenrippenprüfung: Querrippe ${c.id} quer ${hs.length} Stücke`);
      r.seiteQuerDicke = Math.max(r.seiteQuerDicke, Math.abs(hs[0][0] - 3), Math.abs(hs[0][1] - 3 - t));
    });
    shoot(2, [at(P, N, T, 0, Hs + 3, yq), at(P, N, T, 0, -1, yq)], `Querrippe ${c.id} außen`, outside(hs => Math.abs(hs[0][0] - (Hs + 3 - c.dOut(yq)))));
    // Rampen: entlang N in der Rampe, fern der Längsrippen und Zylinder
    if (c.ramp) for (const [L0, sign] of [[c.ramp.start, -1], [c.ramp.end, 1]]) if (L0 > 0) for (const f of pick(dense, [0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95], [0.3, 0.7])) {
      const y = sign * (yTop - f * L0);
      if (bands.some(([yb, hb]) => Math.abs(y - yb) < hb)) continue;
      const k = (c.dOut(y + 1e-4) - c.dOut(y - 1e-4)) / 2e-4;
      shoot(2, [at(P, N, T, 0, Hs + 3, y), at(P, N, T, 0, -1, y)], `Querrippe ${c.id} Rampe bei ${y.toFixed(2)}`, hs => { r.seiteRampe = Math.max(r.seiteRampe, slanted(hs[0][0] - (Hs + 3 - c.dOut(y)), k)); });
    }
  }
  // Zylinder: entlang der Achse von außen (Eintritt am Boden der Bohrung bzw. an der Oberseite), entlang N im Ring (Oberseite), diagonal
  // in der Ebene aus T und Senkrechter durch die Achse (außerhalb des Radius liegt die Diagonale neben beiden Rippen): Radien
  for (const b of G.bosses) {
    const P3 = (a, y, dd) => [b.P[0] + a * b.T[0] + dd * b.N[0], b.yc + y, b.P[1] + a * b.T[1] + dd * b.N[1]], q = Math.SQRT1_2;
    const floor = b.r > 0 ? b.bore : b.top, ring = (b.R + b.r) / 2;
    // Zylinder dichter als ihr Durchmesser stecken ineinander: Strahlen, die im Nachbarn begännen oder durch ihn liefen, mäßen diesen
    const taken = p => G.bosses.some(o => { if (o === b) return false; const v = [p[0] - o.P[0], p[1] - o.yc, p[2] - o.P[1]], l = v[0] * o.N[0] + v[2] * o.N[1]; return Math.hypot(...v) ** 2 - l * l < (o.R + 0.1) ** 2; });
    shoot(2, [P3(0, 0, b.top + 3), P3(0, 0, 1)], `Zylinder ${b.id} Achse`, hs => { r.seiteZylinderOben = Math.max(r.seiteZylinderOben, Math.abs(hs[0][0] - (b.top + 3 - floor))); });
    if (!taken(P3(ring * q, ring * q, b.top))) shoot(2, [P3(ring * q, ring * q, b.top + 3), P3(ring * q, ring * q, 1)], `Zylinder ${b.id} Ring`, hs => { r.seiteZylinderOben = Math.max(r.seiteZylinderOben, Math.abs(hs[0][0] - 3)); });
    const dm = b.r > 0 ? (b.bore + b.top) / 2 : 0.6 * b.top, E = b.R + 3;
    if (Array.from({ length: 41 }, (_, i) => (i / 20 - 1) * E * q).some(x => taken(P3(x, x, dm)))) continue;
    shoot(3, [P3(-E * q, -E * q, dm), P3(E * q, E * q, dm)], `Zylinder ${b.id} diagonal`, hs => {
      const want = b.r > 0 ? [[3, 3 + b.R - b.r], [3 + b.R + b.r, 3 + 2 * b.R]] : [[3, 3 + 2 * b.R]];
      if (hs.length !== want.length) throw new Error(`Seitenrippenprüfung: Zylinder ${b.id} diagonal ${hs.length} Stücke statt ${want.length}`);
      hs.forEach((h, i) => { r.seiteZylinderRadius = Math.max(r.seiteZylinderRadius, Math.abs(h[0] - want[i][0]), Math.abs(h[1] - want[i][1])); });
    });
  }
  for (const list of bundles) if (list.length) S.rayHitsMany(b.body, list.map(x => x.ray)).forEach((hs, k) => {
    if (!hs.length && !list[k].what.startsWith("Längsrippen senkrecht")) throw new Error(`Seitenrippenprüfung: ${list[k].what} trifft nichts`);
    list[k].take(hs, list[k].what, list[k].ray); r.seiteStrahlen++;
  });
  if (!r.seiteStrahlen && !onRound.size) throw new Error("Seitenrippenprüfung: keine Stelle zum Prüfen");
  return r;
}

/**
 * Zylinder der Wandrippen gegen ihre Formel (zylinder.js; Achse senkrecht oder entlang der Wandnormalen), je Zylinder und Seite in einer
 * Richtung fern der ansetzenden Rippen (Mitte der größten Lücke zwischen ihnen):
 * - Fläche auf der Achse am Körper ohne Rippen: die Formel der Außenfläche stimmt mit der gebauten Schale überein;
 * - entlang der Achse von oben: mit Bohrung deren Grund, ohne die Oberseite; daneben (zwischen Bohrung und Mantel) die Oberseite;
 * - quer zur Achse: mit Bohrung in deren Höhe von innen nach außen, ein Stück von Bohrungs- bis Außenradius; ohne Bohrung von außen.
 * Vier Schnitte: Fläche, Achsen oben, Achsen unten, quer – Strahlen eines Schnitts kreuzen sich nicht und liegen nicht auf einer Geraden.
 */
function bossCheck(S, d, G, b, sides) {
  const r = { zylinderStrahlen: 0, zylinderHoehe: 0, zylinderRadius: 0 }, w = d.wallRibs, half = w.thickness / 2, OVER = 5;
  const shapes = bossShapes(d, G).filter(Boolean);
  // Strahlen je Seite in eigenen Bündeln: senkrechte Achsen oben und unten liegen auf derselben Geraden
  const batches = { flaeche: [], obenT: [], obenB: [], quer: [] };
  shapes.forEach((s, i) => {
    const { o, O, A, R, r: rb, top, boreBottom, high } = s;
    // Richtungen der Rippen am Zylinder: Wegpunkte im Ring bis 3 mm über den Rand
    const dirs = w.ribs.flatMap(rib => rib.path.filter(p => { const q = Math.hypot(p[0] - o.center[0], p[1] - o.center[1]); return q > 0 && q < R + 3; })
      .map(p => Math.atan2(p[1] - o.center[1], p[0] - o.center[0]))).sort((a, c) => a - c);
    let phi = 0, gap = 2 * Math.PI;
    if (dirs.length) {
      gap = 0;
      dirs.forEach((a, k) => { const nx = k + 1 < dirs.length ? dirs[k + 1] : dirs[0] + 2 * Math.PI; if (nx - a > gap) { gap = nx - a; phi = (a + nx) / 2; } });
    }
    // am Außenrand muss der Strahl mehr als halbe Rippendicke + 0,5 mm neben jeder Rippe liegen
    if (R * Math.sin(Math.min(gap / 2, Math.PI / 2)) < half + 0.5) throw new Error(`Zylinderprüfung: Zylinder ${i + 1} ohne freie Richtung`);
    // freie Richtung quer zur Achse
    const e = [Math.cos(phi), 0, Math.sin(phi)], ea = e[0] * A[0] + e[2] * A[2], v = e.map((x, k) => x - ea * A[k]), lv = Math.hypot(...v);
    const at = (q, a) => O.map((x, k) => x + q * v[k] / lv + a * A[k]);
    for (const sg of sides) {
      const my = p => [p[0], sg * p[1], p[2]], oben = sg > 0 ? "obenT" : "obenB";
      batches.flaeche.push({ ray: [my([O[0], O[1] + OVER, O[2]]), my([O[0], O[1] - d.wall / 4, O[2]])], take: hs => { r.zylinderHoehe = Math.max(r.zylinderHoehe, Math.abs(hs[0][0] - OVER)); } });
      // Achse: Grund der Bohrung bzw. Oberseite; daneben die Oberseite
      batches[oben].push({ ray: [my(at(0, top + OVER)), my(at(0, 0))], take: hs => { r.zylinderHoehe = Math.max(r.zylinderHoehe, Math.abs(hs[0][0] - (OVER + top - boreBottom))); } });
      batches[oben].push({ ray: [my(at(rb > 0 ? (rb + R) / 2 : R / 2, top + OVER)), my(at(rb > 0 ? (rb + R) / 2 : R / 2, 0))], take: hs => { r.zylinderHoehe = Math.max(r.zylinderHoehe, Math.abs(hs[0][0] - OVER)); } });
      if (rb > 0) {
        const y = (boreBottom + top) / 2;
        batches.quer.push({ ray: [my(at(0, y)), my(at(R + 2, y))], take: hs => { r.zylinderRadius = Math.max(r.zylinderRadius, Math.abs(hs[0][0] - rb), Math.abs(hs[0][1] - R)); } });
      } else batches.quer.push({ ray: [my(at(R + 2, (high + top) / 2)), my(at(0, (high + top) / 2))], take: hs => { r.zylinderRadius = Math.max(r.zylinderRadius, Math.abs(hs[0][0] - 2)); } });
    }
  });
  for (const [name, list] of Object.entries(batches)) if (list.length) S.rayHitsMany(name === "flaeche" ? b.plain ?? b.body : b.body, list.map(x => x.ray)).forEach((hs, k) => {
    if (!hs.length) throw new Error(`Zylinderprüfung: Strahl ${name} ${k + 1} trifft nichts`);
    r.zylinderStrahlen++; list[k].take(hs);
  });
  return r;
}

// ── Prüfung im Export ──

/**
 * Netz des Körpers dicht, jede Kante genau einmal je Richtung? Findet Häute ohne Dicke: sie haben kein Volumen, OpenCascade meldet den Körper
 * als gültig, und die Strahlen durch die Wand treffen sie nicht (gemessen 2026-12-23: Haut über der ganzen Mundöffnung der gerundeten Schale).
 * Abweichung 0,1 mm: geprüft wird der Zusammenhang der Flächen, nicht ihre Form. Je Fläche zählt daher nur der Rand ihrer Dreiecke: der
 * Vernetzer faltet manchmal Dreiecke im Inneren einer Fläche (Oberseite einer Querrippe bei 0,1 mm, nicht bei 0,05 und 0,2; gemessen
 * 2026-12-26), der Körper ist dabei in Ordnung. Das STL prüft jedes Dreieck (export.js, brepStl).
 */
export function meshTight(kit, body) {
  const { triangles, byFace } = kit.meshTriangles(body, 0.1, 0.3), all = new Map(), rev = e => e.split(">").reverse().join(">");
  for (const list of byFace) {
    const own = new Map();
    for (const t of list) { const k = t.map(key); for (let i = 0; i < 3; i++) { const e = `${k[i]}>${k[(i + 1) % 3]}`; own.set(e, (own.get(e) ?? 0) + 1); } }
    for (const [e, n] of own) { const rand = n - (own.get(rev(e)) ?? 0); if (rand > 0) all.set(e, (all.get(e) ?? 0) + rand); }
  }
  let netzFehler = 0;
  for (const [e, n] of all) netzFehler += (n > 1) + !all.has(rev(e));
  return { netzFehler: netzFehler || (signedMeshVolume(triangles) > 0 ? 0 : 1) };
}

/**
 * Nichts verloren: der Körper ohne Rippen (b.plain) und jede Seitenrippe samt Zylindern (b.ribParts) stecken ganz im fertigen Körper (enthalten.js).
 * Beide Netze liegen etwa KEEP_LIN neben ihren Flächen, tiefer als die Summe gilt ein Punkt als verdächtig. Verdächtige werden an den Flächen
 * nachgemessen: Der Punkt p des Netzes liegt e neben der Oberfläche des Körpers und a neben der des Teils – a > e + KEEP_LIN, dann läuft die
 * Oberfläche wirklich durch das Teil. (Am Fuß der Wand im Flansch lag ein Netz über 0,1 mm daneben, 44 falsche Punkte, gemessen 2026-12-24.)
 * In den Bohrungen der Seitenrippen (b.holes) fehlt Material mit Absicht; ausgespart nach den Maßen.
 * verloren: Zahl der Stellen (nach der ersten bestätigten je Teil wird nicht weiter gemessen).
 */
const KEEP_LIN = 0.05;
export function keepCheck(kit, b) {
  const mesh = shape => kit.meshTriangles(shape, KEEP_LIN, 0.3).triangles;
  const inHole = p => (b.holes ?? []).some(h => {
    const v = p.map((x, k) => x - h.O[k]), s = v.reduce((a, x, k) => a + x * h.A[k], 0);
    return s >= h.from - 2 * KEEP_LIN && s <= h.to && Math.hypot(...v.map((x, k) => x - s * h.A[k])) <= h.r + 2 * KEEP_LIN;
  });
  const whole = mesh(b.body), toBody = kit.distToFaces(b.body), spots = [];
  for (const part of [b.plain, ...(b.ribParts ?? [])].flatMap(x => kit.parts(x, "TopAbs_SOLID"))) {
    const toPart = kit.distToFaces(part);
    let hit = false;
    spots.push(...missingSpots([mesh(part)], whole, 2 * KEEP_LIN, p => !hit && (hit = toPart(p) > toBody(p) + KEEP_LIN), inHole));
  }
  return { verloren: spots.length, ...(spots.length ? { verlorenOrt: spots[0].map(v => v.toFixed(1)).join(", ") } : {}) };
}

// Rippen auf der Rundung am runden Throat, auch Ringe an der scharfen Kante
const hasRounds = d => hasRounding(d.morph) || d.wallRibs.ribs.some(x => x.sharp);
/** Abschnitte der Formelprüfung eines Horns mit Wandrippen, für je eine eigene OpenCascade-Instanz (checkStep). */
export const checkParts = d => d.wallRibs?.mantle ? ["schale", "mantelrippen"]
  : ["schale", "wandrippen", ...(hasRounds(d) || d.wallRibs.flank ? ["rippenenden"] : [])];

/**
 * Körper aus buildBody (export.js) gegen die Formel, mit denselben Grenzen wie die Tests: EPS_FORM, wo die Prüfung gegen eine Hüllkurve
 * aus Punkten misst plus deren eigener Fehler Δ²/(8t) (envelope; Δ = 0,02 mm in der Draufsicht bzw. der Abstand der Profilpunkte im
 * Seitenriss). dense = false: dünne Stufe für den Export (≈ 20–40 Strahlen statt 100–600). Fängt vor allem, was die übrigen Proben nicht
 * sehen: ein Vereinen oder Schneiden, das still ein Stück des Körpers verliert (gültig, ein Körper – gemessen 2026-12-12, Radialhorn
 * Klothoide 150: drei Viertel der Schale fehlten). Ein Strahl, der nicht genau ein Wandstück trifft, wirft.
 * dense = true hört nach dem ersten Abschnitt mit einer Überschreitung auf (r enthält dann nur die Abschnitte bis dahin).
 * part: nur dieser Abschnitt (checkParts), null: alle in dieser Instanz.
 * @returns {{ r, over: string[] }}  over: Kennwerte über ihrer Grenze (leer: bestanden)
 */
export function formCheck(kit, d, b, dense = false, part = null) {
  const t = d.wall, shell = t > 0, planErr = shell ? 0.02 ** 2 / (8 * t) : 0;
  // mit Stützrippen: Schale und Flansch am Körper ohne Rippen (b.plain; die Strahlen dort würden die Rippen treffen), die Rippen für sich
  // (ribCheck); dass b.plain ganz in b.body liegt, prüft keepCheck
  const body = b.plain ?? b.body;
  let r = {}, lim = {};
  const on = name => part === null || part === name;
  const result = () => ({ r, over: Object.entries(lim).filter(([k, v]) => r[k] > v).map(([k, v]) => `${k} ${r[k].toExponential(1)} > ${v.toExponential(1)}${r[k + "Ort"] ? ` bei ${r[k + "Ort"]}` : ""}`) });
  // dicht (Tests): nach dem ersten Abschnitt mit einer Überschreitung aufhören
  const failed = () => dense && result().over.length > 0;
  if (!on("schale")) step(`Prüfung: Abschnitt ${part}`);
  else if (d.s.round) {
    r = (step("Prüfung: Schale"), shell) ? roundFormulaCheck(kit, d, body, dense) : roundAirCheck(kit, d, body, dense);
    lim = shell ? { innenSenkrecht: EPS_FORM + planErr, aussenSenkrecht: EPS_FORM + planErr, mundSenkrecht: EPS_FORM } : { wand: EPS_FORM, kappe: EPS_FORM };
  } else if (d.s.oval) {
    r = (step("Prüfung: Schale"), shell) ? hullFormulaCheck(b.F, d, body, b.w, dense) : hullAirCheck(b.F, b.sec, body, dense);
    lim = shell ? { innen: EPS_FORM, aussen: EPS_FORM, mundSenkrecht: EPS_FORM } : { wand: EPS_FORM, deckel: EPS_FORM };
  } else {
    const sideErr = shell ? ((d.s.zApex + 2 * t) / 20000) ** 2 / (8 * t) : 0;
    if (!shell && hasRounding(d.morph)) {
      step("Prüfung: Luft");
      r = radialMorphAirCheck(kit, d, body, dense);
      lim = { rundung: EPS_FORM, deckel: EPS_FORM, seite: EPS_FORM, throat: EPS_FORM, mund: EPS_FORM };
    } else {
      r = (step("Prüfung: Schale"), shell) ? radialFormulaCheck(kit, d, body, dense) : radialAirCheck(kit, d, body, dense);
      lim = shell ? { hInnenS: EPS_FORM + sideErr, hAussenS: EPS_FORM + sideErr, xInnenS: EPS_FORM + planErr, xAussenS: EPS_FORM + planErr, mundSenkrecht: EPS_FORM }
        : { hoehe: EPS_FORM, breite: EPS_FORM, throat: EPS_FORM, mund: EPS_FORM };
    }
  }
  if (shell && on("schale")) lim.platteAnschluss = EPS_FORM;
  if (failed()) return result();
  if (on("schale") && shell && !d.s.round && !d.s.oval && d.edgeR > 0) {
    Object.assign(r, (step("Prüfung: gerundete Kanten"), radialEdgeCheck)(kit, d, body, dense));
    lim.kante = EPS_FORM;
  }
  if (failed()) return result();
  if (on("schale") && shell && !d.s.round && !d.s.oval && hasRounding(d.morph)) {
    Object.assign(r, (step("Prüfung: runder Throat"), radialMorphShellCheck)(kit, d, body, dense));
    Object.assign(lim, { uebergangInnen: EPS_FORM, uebergangAussen: EPS_FORM, uebergangThroat: EPS_FORM, mundRand: EPS_FORM });
  }
  if (failed()) return result();
  if (on("schale") && shell && !d.s.round && !d.s.oval && d.vanes?.ok) {
    Object.assign(r, (step("Prüfung: Lamellen"), vaneCheck)(kit, d, body, dense));
    Object.assign(lim, { dicke: EPS_FORM, stirn: EPS_FORM });
  }
  if (failed()) return result();
  if (on("schale") && shell && d.flange) {
    Object.assign(r, (step("Prüfung: Throat-Flansch"), flangeCheck)(kit, d, body, dense));
    Object.assign(lim, { seiten: EPS_FORM, rand: EPS_FORM, rundung: EPS_FORM, bohrungen: EPS_FORM });
  }
  if (failed()) return result();
  if (on("schale") && b.ribs) {
    Object.assign(r, (step("Prüfung: Stützrippen"), ribCheck)(kit, d, b, dense));
    Object.assign(lim, { rippenSeiten: EPS_FORM, rippenSchraege: EPS_FORM, rippenBoden: EPS_FORM });
  }
  if (failed()) return result();
  if (on("wandrippen") && d.wallRibs && !d.wallRibs.mantle) {
    Object.assign(r, (step("Prüfung: Wandrippen"), wallRibCheck)(kit, d, b, dense));
    // gekippt zwei Anpassungen hintereinander: die Ecken des Grundrisses sind Schnitte der angepassten Seitenlinien (≤ EPS_FORM neben der
    // Formel), die Seitenfläche geht an ihren Enden durch diese Ecken (sonst teilten Nachbarflächen keine Kante) und ist selbst auf
    // EPS_FORM angepasst – Schranke 2·EPS_FORM (gemessen 2026-12-14: bis 1,013·10⁻⁵ mm, Verrundung im Seitenriss)
    Object.assign(lim, { rampeKante: 2 * EPS_FORM, mundNaehte: 0, wandrippeHoehe: EPS_FORM, wandrippeSeiten: d.wallRibs.normal ? 2 * EPS_FORM : EPS_FORM, zylinderHoehe: EPS_FORM, zylinderRadius: EPS_FORM });
  }
  if (failed()) return result();
  if (on("mantelrippen") && d.wallRibs?.mantle) {
    Object.assign(r, (step("Prüfung: Mantelrippen"), mantleRibCheck)(kit, d, b, dense));
    Object.assign(lim, MANTLE_LIMITS(d));
  }
  if (failed()) return result();
  if (on("rippenenden") && d.wallRibs && !d.wallRibs.mantle) {
    if (hasRounds(d)) {
      Object.assign(r, (step("Prüfung: Rippen auf der Rundung"), roundCheck)(kit, d, b, dense));
      Object.assign(lim, { rundungHoehe: EPS_FORM, rundungSeiten: EPS_FORM, rundungGlatt: ROUGH_EPS + EPS_FORM });
    }
    if (failed()) return result();
    if (d.wallRibs.flank) {
      Object.assign(r, (step("Prüfung: Seitenrippen"), flankRibCheck)(kit, d, b, dense));
      Object.assign(lim, { seiteLaengs: EPS_FORM, seiteAussen: EPS_FORM, seiteQuerDicke: EPS_FORM, seiteQuerOben: EPS_FORM, seiteZylinderOben: EPS_FORM, seiteZylinderRadius: EPS_FORM, seiteRampe: EPS_FORM });
    }
  }
  if (failed()) return result();
  if (!on("schale")) return result();
  // zuletzt (das Vernetzen legt sein Netz am Körper ab)
  Object.assign(r, (step("Prüfung: Netz dicht"), meshTight)(kit, b.body));
  lim.netzFehler = 0;
  if (b.plain && b.plain !== b.body) {
    Object.assign(r, (step("Prüfung: nichts verloren"), keepCheck)(kit, b));
    lim.verloren = 0;
  }
  return result();
}

// ── Genähte Schale des Radialhorns (morph.js, buildRadialSewnShell): Volumen und Bohrungen gegen die Formel ──
// Beides ohne den Aufbau des Körpers: die Schale ist nach der Höhenregel gegliedert (eben bis zur ersten Höhenlinie, dann Bögen um den Fokus,
// außen ab der Deckelbegrenzung eben), das Volumen also Fläche × Höhe der ebenen Stücke plus ∫ h(ρ)·ρ·φ(ρ) dρ der steigenden.

const shoelace = pts => pts.reduce((a, p, i) => { const r = pts[(i + 1) % pts.length]; return a + p[0] * r[1] - r[0] * p[1]; }, 0) / 2;
const simpson = (f, a, b, n) => { const h = (b - a) / n; let s = f(a) + f(b); for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * f(a + i * h); return s * h / 3; };

/** Volumen der Schale aus der Formel, mit n Teilen je Rand bzw. Integral. */
function sewnShellVolumeN(sp, n) {
  const xz = p => [p[0], p[2]], { zF } = sp;
  const side = (X, secs, hFlat, start) => {
    const pts = [[0, 0], [start[0], start[1]]];
    for (const F of X.flat) for (let i = 1; i <= n; i++) pts.push(xz(F(i / n, 0)));
    for (let i = n; i >= 0; i--) pts.push(xz(X.arcs[1][0](0, i / n)));
    let v = Math.abs(shoelace(pts)) * hFlat;
    X.arcs[1].forEach((_, m) => {
      const [r0, r1] = secs[m];
      // ∫ h·ρ·φ dρ, φ am Punkt der Wand; liegt er hinter dem Fokus, φ = 90° und dazu die Strecke z + |x| = const (Fläche dx·dρ, x von ρ bis zur Wand)
      v += simpson(w => { const P = X.arcs[0][m](w, 1), rho = r0 + (r1 - r0) * w; return P[1] * (P[2] >= zF ? rho * Math.atan2(P[0], P[2] - zF) : rho * Math.PI / 2 + P[0] - rho); }, 0, 1, n) * (r1 - r0);
    });
    return v;
  };
  const capPts = [], last = sp.outer.arcs[1].at(-1), phiM = Math.atan2(sp.M[0], sp.M[1] - zF);
  for (let i = 0; i <= n; i++) capPts.push(xz(last(1, i / n)));
  capPts.push([sp.E[0], sp.E[1]], [sp.M[0], sp.M[1]]);
  for (let i = 1; i <= n; i++) { const ph = phiM * (1 - i / n); capPts.push([sp.arcR * Math.sin(ph), zF + sp.arcR * Math.cos(ph)]); }
  return 4 * (side(sp.outer, sp.outSecs, sp.rt + sp.t, sp.Q0) + Math.abs(shoelace(capPts)) * sp.cap - side(sp.inner, sp.inSecs, sp.rt, sp.P0));
}

/**
 * Wanddicke der Schale entlang der Senkrechten durch (x, z) aus der Formel: über der Luft 2·(hOut − hIn), im Wandband 2·hOut, sonst 0.
 * Wand und Parallele als x(z) dicht tabelliert (z wächst entlang beider; über das Ende gerade verlängert).
 */
function sewnShellThickness(sp, d) {
  const { zF, arcR, M, dir, K } = sp, n = 100000;
  const table = (f, a) => { const zs = [], xs = []; for (let i = 0; i <= n; i++) { const X = f(a + (K - a) * i / n); zs.push(X[1]); xs.push(X[0]); } return { zs, xs }; };
  const lookup = ({ zs, xs }) => z => {
    if (z >= zs.at(-1)) return xs.at(-1) + (z - zs.at(-1)) * dir[0] / dir[1];
    let lo = 0, hi = zs.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; zs[m] <= z ? (lo = m) : (hi = m); }
    return xs[lo] + (xs[hi] - xs[lo]) * (z - zs[lo]) / (zs[hi] - zs[lo]);
  };
  const xIn = lookup(table(sp.wallAt, 0)), xOut = lookup(table(sp.offAt, sp.tauQ0)), zA = d.s.zApex;
  return (xa, z) => {
    const x = Math.abs(xa);
    if (z < 0) return 0;
    const w = sp.wOf(x, z), beyondArc = z >= zF && Math.hypot(x, z - zF) > arcR;
    if (x <= (z <= sp.P0[1] ? sp.P0[0] : xIn(z))) return beyondArc ? 0 : 2 * (sp.hOut(sp.wDeck(x, z)) - sp.hp(Math.min(w, zA)));
    if (z < sp.Q0[1] || !(x <= xOut(z)) || (x - M[0]) * dir[0] + (z - M[1]) * dir[1] > 0) return 0;
    return 2 * sp.hOut(sp.wDeck(x, z));
  };
}

/**
 * Genähte Schale gegen die Formel: Volumen (Grenze: Anpassung EPS_FORM × Oberfläche, eigene Fehlerschätzung von OpenCascade, Unterschied
 * der Integrale mit n und n/2 Teilen) und senkrechte Bohrungen Ø 5 nahe der Innenwand, der Außenwand und im Deckel: der Rest ist gültig und
 * ein Körper, das Schnittstück A ∩ T (Volumen aus dem Netz, meshVolume) gleich dem Integral der Wanddicke über die Kreisscheibe
 * (Mittelpunktregel auf n und 2n Gitter; Grenze: dreifacher Unterschied der Gitter, Anpassung der getroffenen Wandflächen 4·EPS_FORM·Kreisfläche
 * und die Schranke des Netzvolumens). Bei den mit Booleans gebauten Körpern
 * scheiterten solche Bohrungen in OpenCascade an der Kante Seitenwand/Deckel (entscheidungen.md, 2026-12-15).
 */
export function sewnShellCheck(kit, d, body, dense = true) {
  const { oc } = kit, sp = shellPlan(d), A = kit.report(body), area = kit.areaOf(body);
  const nV = 20000, vRef = sewnShellVolumeN(sp, nV), vErr = Math.abs(vRef - sewnShellVolumeN(sp, nV / 2));
  const r = { volumen: Math.abs(A.volume - vRef), volumenGrenze: EPS_FORM * area + A.volumeError * A.volume + vErr, bohrungen: 0, bohrungHart: 0, bohrungUeber: 0, bohrungMax: 0 };
  const thick = sewnShellThickness(sp, d), RB = 2.5, ng = pick(dense, 240, 120);
  const disk = (x0, z0, n) => {
    let s = 0, c = 0; const h = 2 * RB / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const x = -RB + (i + 0.5) * h, z = -RB + (j + 0.5) * h; if (x * x + z * z <= RB * RB) { s += thick(x0 + x, z0 + z); c++; } }
    return s * Math.PI * RB * RB / c;   // Gewichte auf die genaue Kreisfläche
  };
  // Stellen: Innenwand und Parallele (auf der Linie und 1,2 mm daneben, beidseits), Deckel in der Mitte
  const pts = [];
  for (const [f, a] of [[sp.wallAt, 0], [sp.offAt, sp.tauQ0]]) for (const fr of pick(dense, [0.15, 0.4, 0.65, 0.9], [0.4, 0.9])) {
    const tau = a + (sp.K - a) * fr, X = f(tau), X2 = f(tau + 1e-4), L = Math.hypot(X2[0] - X[0], X2[1] - X[1]), n = [(X2[1] - X[1]) / L, -(X2[0] - X[0]) / L];
    for (const o of [-1.2, 0, 1.2]) pts.push([X[0] + o * n[0], X[1] + o * n[1]]);
  }
  pts.push([0, sp.zF + sp.arcR / 2]);
  const H = sp.cap + 10;
  for (const [x, z] of pts) {
    const ref = disk(x, z, 2 * ng), refErr = Math.abs(ref - disk(x, z, ng));
    if (!(ref > 0)) continue;
    r.bohrungen++;
    const T = new oc.BRepPrimAPI_MakeCylinder(new oc.gp_Ax2(new oc.gp_Pnt(x, -H, z), new oc.gp_Dir(0, 1, 0)), RB, 2 * H).Shape();
    let R, C;
    try { R = kit.report(kit.cut(body, T)); C = kit.common(body, T); } catch { r.bohrungHart++; continue; }
    if (!R.valid || R.solids !== 1 || !kit.report(C).valid) { r.bohrungHart++; continue; }
    const m = meshVolume(kit, C), dev = Math.abs(m.volume - ref), bound = 3 * refErr + 4 * EPS_FORM * Math.PI * RB * RB + m.error;
    r.bohrungMax = Math.max(r.bohrungMax, dev);
    if (dev > bound) r.bohrungUeber++;
  }
  return r;
}

// ── Bohrungen in die Schale oval/rechteckig (huelle.js) gegen die Formel ──

/**
 * Wanddicke der Schale oval/rechteckig entlang der Senkrechten (Höhe y) durch (x, z), x ≥ 0, aus der Formel: Innenwand P(z, v) mit
 * P_x = x (P_z = u genau), Außenwand O = P + t·N mit O_x = x, O_z = z (Newton in u, v). Beide Wände oben und unten: 2·(y_O − y_P).
 * null, wo die Senkrechte die Innenwand nicht trifft.
 */
function hullThickness(w) {
  const P = w.patches;
  const inner = (x, z) => {
    for (const pt of P) {
      const f = v => pt.P(z, v)[0] - x;
      let v0 = 0, v1 = 1, f0 = f(v0), f1 = f(v1);
      if (f0 * f1 > 0) continue;
      for (let i = 0; i < 80; i++) { const m = (v0 + v1) / 2, fm = f(m); if (f0 * fm <= 0) { v1 = m; f1 = fm; } else { v0 = m; f0 = fm; } }
      const v = (v0 + v1) / 2;
      return { pt, v, y: pt.P(z, v)[1] };
    }
    return null;
  };
  const outer = (x, z, start) => {
    const order = [start.pt, ...P.filter(pt => pt !== start.pt)];
    for (const pt of order) {
      let u = z, v = pt === start.pt ? start.v : 0.5;
      for (let it = 0; it < 50; it++) {
        const o = pt.O(u, v), e = [o[0] - x, o[2] - z];
        if (Math.hypot(...e) < 1e-11) break;
        const h = 1e-6, ou = pt.O(u + h, v), ov = pt.O(u, v + h);
        const J = [[(ou[0] - o[0]) / h, (ov[0] - o[0]) / h], [(ou[2] - o[2]) / h, (ov[2] - o[2]) / h]], det = J[0][0] * J[1][1] - J[0][1] * J[1][0];
        u -= (J[1][1] * e[0] - J[0][1] * e[1]) / det; v -= (J[0][0] * e[1] - J[1][0] * e[0]) / det;
      }
      const o = pt.O(u, v);
      if (v >= -1e-9 && v <= 1 + 1e-9 && Math.hypot(o[0] - x, o[2] - z) < 1e-9) return o[1];
    }
    throw new Error(`Bohrprüfung: Außenwand über (${x}, ${z}) nicht gefunden`);
  };
  return (xa, z) => { const x = Math.abs(xa), i = inner(x, z); return i ? 2 * (outer(x, z, i) - i.y) : null; };
}

/**
 * Volumen eines (kleinen) Stücks aus dem Netz: in seiner Mitte vernetzt (BRepMesh, Abstand zur Fläche ≤ LIN_BORE), Summe der Tetraeder
 * vom Ursprung. Fehlerschranke LIN_BORE × Oberfläche des Netzes: jedes Dreieck liegt höchstens LIN_BORE neben seiner Fläche. Nicht die
 * Integration von OpenCascade (Volume): die verrechnete sich an einzelnen Flächen – bis 1,8 mm³ an einem Bohrstück der genähten Schale
 * (Randkurve anders geteilt als an der Spiegelstelle), am runden Horn örtlich bis 1100 mm³ an Kegel- und Drehflächen; aus dem Netz gingen
 * dieselben Bilanzen auf ≤ 0,13 mm³ auf (gemessen 2026-12-16 in FreeCAD, entscheidungen.md). Die frühere Schranke aus den Kantentoleranzen
 * fing das Rauschen nur ab.
 */
const LIN_BORE = 1e-4;
function meshVolume(kit, shape) {
  const { oc } = kit, bb = new oc.Bnd_Box(); oc.BRepBndLib.Add(shape, bb, false);
  const c = bb.CornerMin(), e = bb.CornerMax(), tr = new oc.gp_Trsf();
  tr.SetTranslation(new oc.gp_Vec(-(c.X() + e.X()) / 2, -(c.Y() + e.Y()) / 2, -(c.Z() + e.Z()) / 2));
  const moved = new oc.BRepBuilderAPI_Transform(shape, tr, true, false).Shape();
  let volume = 0, area = 0;
  for (const [a, b, d] of kit.meshTriangles(moved, LIN_BORE, 0.5).triangles) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    area += Math.hypot(...n) / 2;
    volume += (a[0] * (b[1] * d[2] - b[2] * d[1]) + a[1] * (b[2] * d[0] - b[0] * d[2]) + a[2] * (b[0] * d[1] - b[1] * d[0])) / 6;
  }
  return { volume, error: LIN_BORE * area };
}

/** Gauß-Legendre-Stützstellen und Gewichte auf [−1, 1] (Newton auf P_n). */
function gaussLegendre(n) {
  const xs = [], ws = [];
  for (let i = 1; i <= n; i++) {
    let x = Math.cos(Math.PI * (i - 0.25) / (n + 0.5)), dp = 0;
    for (let it = 0; it < 100; it++) {
      let p0 = 1, p1 = x;
      for (let k = 2; k <= n; k++) { const p2 = ((2 * k - 1) * x * p1 - (k - 1) * p0) / k; p0 = p1; p1 = p2; }
      dp = n * (x * p1 - p0) / (x * x - 1);
      const dx = p1 / dp; x -= dx;
      if (Math.abs(dx) < 1e-15) break;
    }
    xs.push(x); ws.push(2 / ((1 - x * x) * dp * dp));
  }
  return [xs, ws];
}

/**
 * Senkrechte Bohrungen Ø 5 durch Deckel und Boden der Schale oval/rechteckig (Abschluss in der Mundebene): der Rest A − T ist gültig und ein
 * Körper, das Schnittstück A ∩ T gültig mit dem Volumen des Integrals der Wanddicke über die Kreisscheibe (hullThickness; Integration
 * siehe unten). V(A ∩ T) statt V(A) − V(A − T): das kleine Stück rechnet OpenCascade genau, die Differenz zweier großer Volumen nicht
 * (gemessen 2026-12-16 in FreeCAD: Tausende mm³). Grenze: dreifacher Unterschied der Integrationsstufen, Anpassung der vier getroffenen Wandflächen
 * (4·EPS_FORM·Kreisfläche) und die Schranke des Netzvolumens (meshVolume). Stellen im Inneren des Querschnitts (Senkrechte trifft die Innenwand auf der
 * ganzen Scheibe), darunter die, an denen die frühere rationale Innenwand in FreeCAD scheiterte (entscheidungen.md, 2026-12-16).
 * Integration: die Wanddicke ist auf der Scheibe glatt (keine Seitenwand darin) – Gauß-Legendre im Radius, gleich verteilte Winkel (für
 * periodische Funktionen spektral genau), zwei Stufen; die Mittelpunktregel auf einem Gitter konvergierte am Kreisrand unregelmäßig, ihr
 * Gitterunterschied unterschätzte den Fehler (gemessen 2026-12-16: Abweichung 1–6·10⁻³ mm³ bei 8·10⁻⁴ geschätzt, wo die Dicke variiert).
 */
export function hullBoreCheck(kit, d, b, dense = true) {
  const { oc } = kit, w = b.w, L = w.L, RB = 2.5, thick = hullThickness(w), ng = pick(dense, 24, 12), area = Math.PI * RB * RB;
  if (w.mode !== "plane") throw new Error("Bohrprüfung: nur Abschluss in der Mundebene");
  const disk = (x0, z0, nr) => {
    const [xs, ws] = gaussLegendre(nr), nt = 4 * nr;
    let s = 0;
    for (let i = 0; i < nr; i++) {
      const rho = RB * (xs[i] + 1) / 2;
      for (let k = 0; k < nt; k++) {
        const ph = 2 * Math.PI * k / nt, t = thick(x0 + rho * Math.cos(ph), z0 + rho * Math.sin(ph));
        if (t === null) return null;
        s += ws[i] * rho * t;
      }
    }
    return s * (RB / 2) * (2 * Math.PI / nt);
  };
  const half = z => w.patches[0].P(z, 0)[0];   // halbe Breite innen
  const spots = [[12.5, 184.3], [37.6, 272.5], [137.7, 272.5], [162.7, 282.3], [187.8, 272.5], [12.5, 262.7]];
  for (const fz of pick(dense, [0.3, 0.55, 0.8, 0.93], [0.55, 0.93])) for (const fx of pick(dense, [0.05, 0.45, 0.8], [0.45])) spots.push([fx * half(fz * L), fz * L]);
  const r = { bohrungen: 0, bohrungHart: 0, bohrungUeber: 0, bohrungMax: 0, liste: [] }, H = 4 * Math.max(...w.patches.map(pt => pt.O(L, 1)[1])) + 10;
  for (const [x, z] of spots) {
    if (!(z - RB > 0.1 * L && z + RB < L - 1 && x + RB < half(z + RB) - 1)) continue;
    const ref = disk(x, z, 2 * ng), ref1 = disk(x, z, ng);
    if (ref === null || ref1 === null) continue;
    r.bohrungen++;
    const T = new oc.BRepPrimAPI_MakeCylinder(new oc.gp_Ax2(new oc.gp_Pnt(x, -H / 2, z), new oc.gp_Dir(0, 1, 0)), RB, H).Shape();
    let R, C;
    try { R = kit.report(kit.cut(b.body, T)); C = kit.report(kit.common(b.body, T)); } catch { r.bohrungHart++; r.liste.push({ x, z, ref, hart: "wirft" }); continue; }
    if (!R.valid || R.solids !== 1 || !C.valid) { r.bohrungHart++; r.liste.push({ x, z, ref, hart: `Rest ${R.valid ? "gültig" : "ungültig"}, ${R.solids} Körper, Schnittstück ${C.valid ? "gültig" : "ungültig"}` }); continue; }
    const m = meshVolume(kit, kit.common(b.body, T));
    const dev = Math.abs(m.volume - ref), bound = 3 * Math.abs(ref - ref1) + 4 * EPS_FORM * area + m.error;
    r.liste.push({ x, z, ref, V: m.volume, dev, bound });
    if (dev > bound) r.bohrungUeber++;
    r.bohrungMax = Math.max(r.bohrungMax, dev);
  }
  return r;
}
