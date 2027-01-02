/**
 * Runder Throat des Radialhorns aus den Formeln (Übergang rund → eckig, „Formel statt Netz“). Stufe 1: Luftvolumen (ohne Wand), nur der
 * Übergang am Throat (morph.r > 0, ohne Mundverrundung).
 *
 * Die vier inneren Längskanten sind in den Zeilen gerundet (wie das Netz, horn-mesh.js roundedRows): Zeile = senkrechte Zylinderfläche durch
 * den Wandpunkt P; im abgewickelten Zeilenbogen × Höhe ein Viertelkreis vom Radius r(s) (cornerRadius, s Bogenlänge der Wand), an der Wand
 * auf Höhe H − r, am Deckel bei ℓ = r entlang der Zeile. Die Zeilen:
 *   - gerader Bereich: Wellenfront-Bogen um den Fokus (Radius ρ) – Querschnitt genau der der Simulation, A − (4 − π)·r²;
 *   - Eingang (Traktrix, Übergangsbogen): Kreis mit Mittelpunkt auf der Achse durch P, Krümmung κ(s) = a·s + b·s² von 0 am Throat (die
 *     Gerade z = 0: die Rundung ist dort der Treiberkreis in der Treiberebene) bis 1/ρ am Wandpunkt q, an dem der Deckel zu steigen beginnt,
 *     dort mit derselben Ableitung wie die Bögen dahinter – ohne Knick (rowBlend). q ist die Naht; mit Verrundung im Seitenriss steigt der
 *     Deckel schon davor, ab dort sind die Zeilen auch im Eingang Bögen um den Fokus. Das Netz mischt zwischen Throat-Linie und Naht.
 * Die Rundung schließt ohne Knick an: an der Wand senkrecht (Zeilen sind senkrechte Zylinder), am Deckel waagerecht entlang einer Höhenlinie –
 * ab q hängt die Deckelhöhe nur vom Abstand zum Fokus ab, davor ist der Deckel eben (geprüft).
 *
 * Körper aus Flächen wie kanten.js: je Abschnitt der Wand drei Streifen mit gemeinsamem Gitter (Seite von h = 0 bis zur Berührlinie, Rundung,
 * Deckel von q bis zur Mittelebene x = 0); hinter dem Übergang (r = 0) nur Seite und Deckel, die Rundung endet in einem Punkt. Am Throat
 * schrumpfen Seite und Deckel auf einen Punkt (Dreiecksfläche mit Ecke im Throat-Punkt statt eines Streifens der Breite 0), die Kappe z = 0
 * ist eben. Am Mund enden alle Streifen genau auf dem Mundbogen (Zeile ρ = arcR); die Mundfläche ist die senkrechte Regelfläche zwischen der
 * Deckelkante dort und derselben Kurve auf Höhe 0 (Zylinder um die Fokusachse, an die Formel angepasst wie alle Flächen). Kein Schnitt mit
 * dem Zylinder des Mundbogens: der fiel leer aus, wo ein Rand genau auf ihm lag (Abschnittsgrenze, Ende des Übergangs am Mund; gemessen).
 * Ein Viertel, gespiegelt, genäht.
 *
 * Schale (shellPlan, buildRadialSewnShell): außen ist die Kehle am Beginn des steigenden Deckels ausgerundet (kehle.js) und der Radius über der Bogenlänge
 * der Außenwand geführt (innerTau) – die Wand hat vom Throat bis hinter die Traktrix keinen Knick. Seitenwand und Rundung sind dort eine Fläche ohne
 * innere Kanten (joinV, joinU in flaeche.js; Ende: schalennaht.js), die ebene Seite dahinter eine Ebene: neben einer Rippe bleibt kein Streifen.
 *
 * Nicht abgedeckt (wirft, der Export nimmt das Netz): ohne Traktrix (Linse), ohne gerade Wand, Wand nicht radial, Wand,
 * Deckel steigt schon hinter dem Fokus, Radius größer als die halbe Breite oder Höhe.
 */
import { outerCrease, cornerStays } from "./kehle.js";
import { hasTraktrix, flareStart, cornerRadius, mouthRadiusSlopes, hasRounding, makeProfile } from "../horn-math.js";
import { entrancePieces, wallFold, LS_APP, EPS_FORM, mouthEdgeOuter } from "./formen.js";
import { sideProfile, buildRadial, filletClothoidForm } from "./radial.js";
import { createSurfaces, finegrid, mouthRoundGrid } from "./flaeche.js";
import { vanePlanFaces } from "./lamellen.js";

/** Größter Unterschied der Richtungen zweier Wandabschnitte, die eine Fläche werden (rund 0,06°): darüber liegt dort ein Knick (echte: ab etwa 1°). */
const SMOOTH_JOINT = 1e-3;

/** Merkt sich Ergebnisse einer reinen Funktion, höchstens MEMO_MAX davon (dann von vorn): Seitenlängsrippen fragen Millionen verschiedener Stellen ab, 2026-12-29 lief ein Speicher ohne Grenze über. */
const MEMO_MAX = 1e5;
function remember(f) {
  const seen = new Map();
  return x => { let y = seen.get(x); if (y === undefined) { y = f(x); if (seen.size >= MEMO_MAX) seen.clear(); seen.set(x, y); } return y; };
}

function bisect(g, lo, hi, what) {
  let glo = g(lo);
  if ((glo < 0) === (g(hi) < 0)) throw new Error(`Morph: ${what}: kein Vorzeichenwechsel`);
  for (let i = 0; i < 200; i++) {
    const m = (lo + hi) / 2, gm = g(m);
    if ((gm < 0) === (glo < 0)) { lo = m; glo = gm; } else hi = m;
    if (hi - lo <= 1e-15 * (1 + Math.abs(lo))) break;
  }
  return (lo + hi) / 2;
}

/** sin(x)/x, stabil bei x → 0. */
const sinc = x => Math.abs(x) < 1e-6 ? 1 - x * x / 6 : Math.sin(x) / x;

/**
 * Punkt der Zeile durch P = [x, z] mit Krümmung κ (Mittelpunkt auf der Achse, hinter P), ℓ entlang der Zeile von P zur Achse hin.
 * Stabil auch für κ → 0 (Gerade z = z_P).
 */
export function rowPoint(P, kappa, l) {
  const [xP, zP] = P, sp = kappa * xP;
  if (!(sp <= 1)) throw new Error(`Morph: Zeile mit Krümmung ${kappa} erreicht die Wand nicht (x ${xP})`);
  const cp = Math.sqrt(1 - sp * sp), b = kappa * l;
  return [xP * Math.cos(b) - cp * l * sinc(b), zP - cp * l * Math.sin(b / 2) * sinc(b / 2) + xP * Math.sin(b)];
}
/** Länge der Zeile von P bis zur Achse (x = 0). */
export const rowToAxis = (P, kappa) => { const u = kappa * P[0]; return u === 0 ? P[0] : P[0] * Math.asin(u) / u; };

/**
 * Krümmung der Zeilen vor dem Wandpunkt q, an dem der Deckel zu steigen beginnt: κ(s) = a·s + b·s², 0 am Throat (s = 0), in q Wert und Ableitung
 * wie bei den Kreisen um den Fokus dahinter (κ = 1/ρ, dκ/ds = −(W − F)·D/(|D|·ρ³)).
 * @param W  Wandpunkt q [x, z];  D  Tangente dort;  sq  Bogenlänge dort
 */
function rowBlend(W, D, sq, zF) {
  const rho = Math.hypot(W[0], W[1] - zF), dk = -(W[0] * D[0] + (W[1] - zF) * D[1]) / (Math.hypot(...D) * rho ** 3);
  return { ka: 2 / (rho * sq) - dk, kb: (dk * sq - 1 / rho) / sq ** 2 };
}

/**
 * Formelteil (ohne OpenCascade): Wand, Zeilen, Radius, Abschnitte und Streifen F(w, v) je Abschnitt. Prüft, was er annimmt.
 * @param d  brepInput(exportDesign(…)): Radialhorn mit Rechteckquerschnitt, morph.r > 0
 */
export function morphPlan(d, opts = {}) {
  const { s, rt } = d, zF = s.zFocus, a2 = s.alpha2;
  // ohne Übergang (scharf): r = 0 überall, nur Seite und Deckel
  const morph = hasRounding(d.morph) ? d.morph : null, sharp = !morph, mouth = morph?.mouth ?? null;
  if (d.wall > 0 && !opts.shell) throw new Error("Morph: mit Wand nicht abgedeckt");
  if (!hasTraktrix(s)) throw new Error("Morph: ohne Traktrix (Linse) nicht abgedeckt");
  if (!(s.Ls > LS_APP)) throw new Error("Morph: ohne gerade Wand nicht abgedeckt");
  if (!(a2 < Math.PI / 2)) throw new Error("Morph: Öffnungswinkel ab 180° nicht abgedeckt");
  const hp = sideProfile(d), flatEnd = d.fillet ? d.fillet.zT1 : flareStart(s);
  // Stellen der Verrundung, an denen der Deckel nicht glatt genug für eine Fläche ist: Beginn, Ende, bei der Klothoide auch die Mitte (Ableitung der Krümmung springt)
  const fc = d.fillet?.kind === "clothoid" ? filletClothoidForm(d) : null, zKn = fc ? fc.P(fc.uKnick)[1] : null;
  const filletW = d.fillet ? [d.fillet.zT1, ...(fc ? [zKn] : []), d.fillet.zT2] : [];
  // Deckel über der Meridiankoordinate w (Abstand zum Fokus + zFocus vor dem Fokus, z + |x| dahinter); am Mundbogen w = zApex
  const deck = w => hp(w);
  const wOf = (x, z) => z >= zF ? zF + Math.hypot(x, z - zF) : z + Math.abs(x);
  if (Math.abs(hp(0) - rt) > 1e-12) throw new Error(`Morph: Deckel am Throat ${hp(0)} statt ${rt}`);

  // ── Wand (rechte Seite) mit Bogenlänge: Traktrix, Übergangsbogen, Gerade bis zum Mund ──
  let sum = 0;
  const pieces = entrancePieces(s).map(p => { const s0 = sum; sum += p.length; return { ...p, sOf: u => s0 + p.lengthTo(u) }; });
  const T0 = pieces.at(-1).P(1), sSeam = pieces.at(-1).sOf(1), dir = [Math.sin(a2), Math.cos(a2)];
  const rhoS = Math.hypot(T0[0], T0[1] - zF);
  if (Math.abs(T0[0] * dir[1] - (T0[1] - zF) * dir[0]) > 1e-9 * rhoS) throw new Error("Morph: gerade Wand nicht radial zum Fokus");
  const len = s.arcR - rhoS, M = [T0[0] + len * dir[0], T0[1] + len * dir[1]];
  if (Math.hypot(M[0] - s.xMouth, M[1] - s.zMouth) > 1e-9 * s.arcR) throw new Error("Morph: Mundbogen nicht um den Fokus durch die Mundkante");
  // Übergang bis zum Mund (morph.length = morph.max, die Wandlänge der App bis zum Mund): die Bogenlänge endet am Mund genau auf der Länge des
  // Übergangs, r ist dort 0 – die eigene Rechnung der Wandlänge weicht davon nur in der Rundung ab
  const sMouth = morph && morph.length >= morph.max ? morph.length : sSeam + len;
  pieces.push({ name: "gerade", P: u => [T0[0] + len * u * dir[0], T0[1] + len * u * dir[1]], D: () => [len * dir[0], len * dir[1]], sOf: u => sSeam + (sMouth - sSeam) * u, rho: u => rhoS + len * u });
  const kStraight = pieces.length - 1;

  // ── Zeilen: ab dem Wandpunkt q, an dem der Deckel zu steigen beginnt, seine Höhenlinien (Kreise um den Fokus); davor Krümmung a·s + b·s² mit
  // gleichem Wert und gleicher Ableitung in q (rowBlend). q ist die Naht, mit Verrundung im Seitenriss die Stelle w = zT1 davor im Eingang ──
  const focal = P => 1 / Math.hypot(P[0], P[1] - zF);
  const wallCut = (k, w) => { const g = u => wOf(...pieces[k].P(u)) - w; return g(0) < 0 && g(1) > 0 ? bisect(g, 0, 1, `Wandpunkt bei w ${w}`) : null; };
  let rise = { k: kStraight, u: 0 };
  if (d.fillet) for (let k = 0; k < kStraight; k++) { const u = wallCut(k, flatEnd); if (u !== null) { rise = { k, u }; break; } }
  const W = pieces[rise.k].P(rise.u), sRise = pieces[rise.k].sOf(rise.u);
  if (!sharp && !(W[1] > zF)) throw new Error("Morph: Deckel steigt schon hinter dem Fokus (nicht abgedeckt)");
  const { ka, kb } = rowBlend(W, pieces[rise.k].D(rise.u), sRise, zF);
  const kappaOf = (k, u) => k > rise.k || k === rise.k && u >= rise.u ? focal(pieces[k].P(u)) : (sv => ka * sv + kb * sv * sv)(pieces[k].sOf(u));
  const radius = sv => sharp ? 0 : cornerRadius(sv, morph);

  /** Zeile am Wandpunkt (Stück k, Parameter u): P, κ, r, H, Länge bis zur Achse. */
  const cache = new Map();
  function row(k, u) {
    const key = k + ":" + u;
    if (cache.has(key)) return cache.get(key);
    const P = pieces[k].P(u), kappa = kappaOf(k, u), sv = pieces[k].sOf(u);
    const H = deck(wOf(P[0], P[1])), r = radius(sv), lAx = rowToAxis(P, kappa);
    const res = { P, kappa, r, H, lAx, sv };
    if (cache.size >= MEMO_MAX) cache.clear();
    cache.set(key, res);
    return res;
  }
  const pt = (rw, l, h) => { const [x, z] = rowPoint(rw.P, rw.kappa, l); return [x, h, z]; };
  // Deckel an der Stelle ℓ der Zeile: Höhe aus der Formel (im geraden Bereich und wo gerundet ist sie entlang der Zeile ohnehin H)
  const deckPt = (rw, l) => { const [x, z] = rowPoint(rw.P, rw.kappa, l); return [x, deck(wOf(x, z)), z]; };

  // ── Abschnitte: Stückgrenzen, Ende des Übergangs (r = 0), im geraden Stück die Bruchstellen des Seitenprofils (Beginn der Aufweitung,
  // Verrundung) ──
  const sections = [];
  const L = morph ? morph.length : 0;
  // Beginn des Anstiegs nach dem gleich bleibenden Stück: dort springt die Krümmung (kein Knick)
  const law = [];
  if (mouth?.bend.u0 > 0) pieces.forEach((p, k) => { const sv = mouth.bend.u0 * mouth.S; if (p.sOf(0) < sv && sv < p.sOf(1)) law.push([k, bisect(u => p.sOf(u) - sv, 0, 1, "Beginn des Anstiegs")]); });
  pieces.forEach((p, k) => {
    const cuts = [0, 1];
    if (p.sOf(0) < L && L < p.sOf(1)) cuts.push(bisect(u => p.sOf(u) - L, 0, 1, "Ende des Übergangs"));
    for (const [kl, u] of law) if (kl === k && u > 1e-7 && u < 1 - 1e-7) cuts.push(u);
    if (k === kStraight) {
      for (const w of [flatEnd, ...filletW]) { const u = (w - zF - rhoS) / len; if (u > 1e-12 && u < 1 - 1e-12) cuts.push(u); }
    } else cuts.push(...filletW.map(w => wallCut(k, w)).filter(u => u !== null));
    const cs = cuts.sort((x, y) => x - y).filter((x, i, a) => i === 0 || x - a[i - 1] > 1e-7);
    for (let i = 0; i + 1 < cs.length; i++) sections.push({ k, u0: cs[i], u1: cs[i + 1] });
  });
  const gk = (sc, w) => row(sc.k, sc.u0 + (sc.u1 - sc.u0) * w);
  const rounded = sc => gk(sc, 0.5).r > 0;
  const anyRounded = sections.some(rounded);
  // Radius gleich der halben Höhe (Treiberkreis, solange der Deckel eben ist): dort gibt es keine Seite
  const noSide = sc => [0.2, 0.5, 0.8].every(w => { const rw = gk(sc, w); return rw.r > 0 && rw.H - rw.r <= 1e-9; });

  // ── Annahmen prüfen: Deckel entlang der Zeile gleich hoch, Radius in Breite und Höhe ──
  for (const sc of sections) for (let i = 0; i <= 40; i++) {
    const rw = gk(sc, i / 40);
    if (rw.lAx < rw.r - 1e-12) throw new Error(`Morph: Eckradius ${rw.r.toFixed(3)} größer als die halbe Breite (${rw.lAx.toFixed(3)} entlang der Zeile)`);
    if (rw.H < rw.r - 1e-12) throw new Error(`Morph: Eckradius ${rw.r.toFixed(3)} größer als die halbe Höhe ${rw.H.toFixed(3)}`);
    // mit Rundung: der Deckel ist entlang der ganzen Zeile gleich hoch (vor q eben, dahinter ist die Zeile eine Höhenlinie), sonst schlösse die
    // Rundung an q nicht waagerecht an. Geprüft wird die Höhe gegen die Baugenauigkeit, nicht die Lage: das Ende des Übergangsbogens liegt um den
    // Rest des Lösers (2·10⁻⁹ … 1,3·10⁻⁸ mm bei Klothoide 60 … 300) hinter flareStart, der Deckel dort 3·10⁻⁹ mm höher (gemessen 2026-12-23)
    if (sc.k !== kStraight && anyRounded) for (let j = 0; j <= 20; j++) {
      const [x, z] = rowPoint(rw.P, rw.kappa, rw.lAx * j / 20), off = Math.abs(deck(wOf(x, z)) - rw.H);
      if (off > EPS_FORM) throw new Error(`Morph: Deckel entlang der Zeile nicht gleich hoch (${off.toExponential(1)} mm)`);
    }
  }

  const strips = [
    (rw, v) => [rw.P[0], v * (rw.H - rw.r), rw.P[1]],                                                                  // Seite
    (rw, v) => { const th = v * Math.PI / 2; return pt(rw, rw.r * (1 - Math.cos(th)), rw.H - rw.r + rw.r * Math.sin(th)); },  // Rundung
    (rw, v) => deckPt(rw, rw.r + v * (rw.lAx - rw.r)),                                                                // Deckel
  ];
  // scharf: ohne den Rundungsstreifen (Fs, strips in derselben Reihenfolge wie die Flächen von buildRadialMorph)
  const used = anyRounded ? strips : [strips[0], strips[2]];
  const Fs = used.map(F => sections.map(sc => (w, v) => F(gk(sc, w), v)));
  /**
   * Radius am Stück k, Parameter u; auf der Geraden über den Mund hinaus mit Steigung und Krümmung am Mund fortgesetzt, wenn er sich dort noch ändert. Ein
   * Sprung läge bei Kantenradius < Wand mitten in der letzten Fläche, ihr Gitter wuchs daran auf 448 × 373 Stützstellen und füllte den Speicher (2027-01-02).
   */
  const [past1, past2] = mouth ? mouthRadiusSlopes(mouth) : [morph && morph.length >= morph.max ? -morph.r / L : 0, 0];
  const rAt = (k, u) => { if (!(k === kStraight && u > 1)) return row(k, u).r; const x = len * (u - 1); return row(k, 1).r + past1 * x + past2 * x * x / 2; };
  return { Fs, sections, law, noSide, mouth, rAt, rounded, anyRounded, sharp, gk, strips: used, pieces, zF, arcR: s.arcR, rt, kappaOf, deck, wOf, L, sSeam, rhoS, kStraight, len, dir, flatEnd, hp, deckPt, fc, zKn };
}

/**
 * Rundung der Außenseite am runden Throat: Ausgang ist die Kante ohne Übergang – scharf (e = 0) die Kante aus Parallele und Außendeckel, mit
 * Kantenradius e der Kreis der Rollkugel (kanten.js). Jeder ihrer Punkte X (Winkel θ) wird um die senkrechte Achse durch den Mittelpunkt der
 * äußeren Zeile zur Mittelebene hin gedreht, um den Winkel r·(1 − cos θ)·κ, und um r·(1 − sin θ) gesenkt – genau die Bewegung, die auf der
 * Innenseite aus der scharfen Kante die Rundung macht. Der Radius ist damit außen R = r + e (wie das Netz, outerRows), und
 *   - θ = 0 bleibt auf der Parallele der Wand, tangential;
 *   - θ = 90° bleibt auf dem Außendeckel, tangential: er ist im Eingang eben, und sobald er steigt (Wandpunkt q), ist der Mittelpunkt der
 *     Zeile der Fokus, um den er gedreht ist – sein Knick (Aufweitungsbeginn, Begrenzung) läuft als Zeile durch die Rundung und ist eine
 *     Flächengrenze;
 *   - wo innen und außen um den Fokus gedreht wird und e = t ist, liegt der Außenpunkt genau t vom Innenpunkt.
 * Krümmung κ der äußeren Zeile: 0 am Throat, ab q 1/ρ (Kreis um den Fokus durch den Wandpunkt), davor a·s + b·s² mit gleichem Wert und
 * gleicher Ableitung in q.
 * @param q  { s, W: [x, z], D: [dx, dz] }  Wandpunkt, an dem der Außendeckel zu steigen beginnt
 * @returns {{ rOf(s), turn(X, W, s, v) }}
 */
export function morphTurn(p, q) {
  const { zF } = p, { ka, kb } = rowBlend(q.W, q.D, q.s, zF);
  if (!(q.W[1] > zF)) throw new Error("Morph: Schale: Außendeckel steigt schon hinter dem Fokus (nicht abgedeckt)");
  /** r: Radius der Innenseite an dieser Stelle (morphPlan, rAt) */
  const turn = (X, W, sv, v, r) => {
    if (r === 0) return X;
    const kappa = sv >= q.s ? 1 / Math.hypot(W[0], W[1] - zF) : ka * sv + kb * sv * sv, sp = kappa * W[0];
    if (!(sp <= 1)) throw new Error("Morph: Schale: äußere Zeile erreicht die Wand nicht");
    const th = v * Math.PI / 2, l = r * (1 - Math.cos(th)), b = kappa * l, cp = Math.sqrt(1 - sp * sp), dz = X[2] - W[1];
    return [X[0] * Math.cos(b) - dz * Math.sin(b) - cp * l * sinc(b), X[1] - r * (1 - Math.sin(th)), W[1] + X[0] * Math.sin(b) + dz * Math.cos(b) - cp * l * Math.sin(b / 2) * sinc(b / 2)];
  };
  return { turn };
}

/** Innenpunkt der Rundung (Stück k, Parameter u, v = θ/90°) aus morphPlan. */
export function morphInner(p, k, u, v) {
  const rw = p.gk({ k, u0: 0, u1: 1 }, u), th = v * Math.PI / 2, [x, z] = rowPoint(rw.P, rw.kappa, rw.r * (1 - Math.cos(th)));
  return [x, rw.H - rw.r + rw.r * Math.sin(th), z];
}

/**
 * Flächennormale der Außenrundung nach außen aus at(k, u, v) (Differenzen); wirft, wo sie sich faltet (die Normale zeigt dann nicht mehr in den
 * Quadranten zwischen Seiten- und Deckelnormale). at.wall(k, u): Richtung der Wand dort, wenn der Parameter außen anders läuft als innen (Innenkante).
 */
export function outerNormal(p, at, k, u, v) {
  const h = 1e-5, a = at(k, u + h, v), b = at(k, u - h, v), v1 = Math.min(1, v + h), v0 = Math.max(0, v - h), c = at(k, u, v1), d = at(k, u, v0);
  const A = a.map((x, m) => x - b[m]), C = c.map((x, m) => x - d[m]), n = [A[1] * C[2] - A[2] * C[1], A[2] * C[0] - A[0] * C[2], A[0] * C[1] - A[1] * C[0]], l = Math.hypot(...n);
  const D = at.wall ? at.wall(k, u) : p.pieces[k].D(u), dl = Math.hypot(...D), th = v * Math.PI / 2, m = [Math.cos(th) * D[1] / dl, Math.sin(th), -Math.cos(th) * D[0] / dl];
  const N = n.map(x => -x / l);
  if (!(N[0] * m[0] + N[1] * m[1] + N[2] * m[2] > 0.5)) throw new Error("Morph: Schale: Rundung außen faltet sich");
  return N;
}

/**
 * Wo die Außenrundung am runden Throat in der Draufsicht liegt: zwischen dem Rand des Deckels (θ = 90°) und der Seitenwand (θ = 0). Für die
 * Wandrippen (wandrippen.js): außerhalb davon ist die Außenfläche dieselbe wie ohne runden Throat.
 * @param sp  shellPlan(d) mit rundem Throat
 * @returns {(x: number, z: number, r: number) => boolean}  berührt der Kreis um (x, z) mit Radius r die Rundung? (rechts und links gleich)
 */
export function roundingTouched(sp) {
  const line = v => sp.mo.sections.flatMap(sc => Array.from({ length: 101 }, (_, i) => { const q = sp.mo.at(sc.k, sc.u0 + (sc.u1 - sc.u0) * i / 100, v); return [q[0], q[2]]; }));
  const poly = [...line(1), ...line(0).reverse()], n = poly.length;   // der Deckelrand läuft bei langen Übergängen in z ein Stück zurück
  return (x0, z, r) => {
    const x = Math.abs(x0);
    let inside = false;
    for (let i = 0; i < n; i++) {
      const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % n], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      const u = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      if (Math.hypot(ax + u * dx - x, az + u * dz - z) <= r) return true;
      if ((az > z) !== (bz > z) && x < ax + dx * (z - az) / dz) inside = !inside;
    }
    return inside;
  };
}

/**
 * Luftvolumen des Radialhorns mit rundem Throat, App-Koordinaten.
 * @returns {{ body, log }}
 */
export function buildRadialMorph(kit, d) {
  const { oc } = kit, S = createSurfaces(kit), p = morphPlan(d), { sections } = p;
  const grid = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1], vgrid = [0, 0.25, 0.5, 0.75, 1];
  const last = sections.length - 1, rEnd = p.gk(sections[last], 1), mouth = rEnd.r > 0 ? mouthSection({ ...p, M: rEnd.P }, rEnd.H, rEnd.r, false) : null;
  const fit = S.fitPatches(p.Fs.map((row, k) => mouth ? [...row, mouth[k]] : row), [...sections, ...(mouth ? [0] : [])].map(() => grid), p.Fs.map(() => vgrid), EPS_FORM);
  const [SS, RR, DK] = p.anyRounded ? fit.surfaces : [fit.surfaces[0], null, fit.surfaces[1]];
  const sh = sf => sf.get ? sf.get() : sf;
  const isoU = (sf, u) => new oc.BRepBuilderAPI_MakeEdge(sh(sf).UIso(u)).Edge();
  const nonDeg = e => { const ad = new oc.BRepAdaptor_Curve(e), a = ad.Value(ad.FirstParameter()), m = ad.Value((ad.FirstParameter() + ad.LastParameter()) / 2), b = ad.Value(ad.LastParameter()); return a.Distance(m) + m.Distance(b) > 1e-9; };
  const quarter = [];
  sections.forEach((sc, m) => {
    if (!p.noSide(sc)) quarter.push(S.faceOfSurface(SS[m]));
    if (p.rounded(sc)) quarter.push(S.faceOfSurface(RR[m]));
    quarter.push(S.faceOfSurface(DK[m]));
  });
  // Throat-Kappe z = 0: gerundet ist der Rand allein der Kreis aus den vier Vierteln der Rundung (Seite und Deckel sind dort Punkte);
  // scharf das Rechteck aus Seite und Deckel
  const throatEdges = [isoU(SS[0], 0), ...(p.rounded(sections[0]) ? [isoU(RR[0], 0)] : []), isoU(DK[0], 0)].filter(nonDeg);
  const want = p.gk(sections[0], 0).r > 0 ? 1 : 2;
  if (throatEdges.length !== want) throw new Error(`Morph: Throat-Rand aus ${throatEdges.length} Kurven statt ${want}`);
  // Mund: Regelfläche (mouthFace)
  const faces = [...quarter.flatMap(f => S.fourQuarters(f)), S.capOf(throatEdges.flatMap(e => S.fourQuarters(e)))];
  if (mouth) {
    faces.push(...mouthSectionFaces(kit, S, [SS, RR, DK].map(x => x[last + 1]), rEnd.H, rEnd.r).faces.flatMap(f => S.fourQuarters(f)));
  } else faces.push(...S.fourQuarters(mouthFace(kit, S, rEnd.H, isoU(DK[last], 1))));
  const body = S.solidOf(faces);
  return { body, log: { morph: { maxDev: fit.maxDev, gitter: fit.gitter, flaechen: faces.length, abschnitte: sections.length } } };
}

/**
 * Mundfläche des Viertels: senkrechte Regelfläche zwischen der Deckelkante der Mundzeile und derselben Kurve auf Höhe 0 – der Deckel ist
 * entlang der Zeile eben, die Ränder sind dieselben Kurven wie an den Nachbarflächen (Seite und Achse: Strecken).
 */
function mouthFace(kit, S, H, deckEdge) {
  const { oc } = kit, tr = new oc.gp_Trsf();
  tr.SetTranslation(new oc.gp_Vec(0, -H, 0));
  const base = oc.TopoDS.Edge(new oc.BRepBuilderAPI_Transform(deckEdge, tr, true, false).Shape());
  return S.ruledFace(deckEdge, base);
}

/**
 * Mundfläche der Schale abgewickelt: ℓ > 0 auf dem Zylinder des Mundbogens (Bogenlänge ab der Mundkante M zur Achse hin), ℓ < 0 auf der Ebene senkrecht zur
 * Wand durch M. Beide berühren sich in M tangential, die Abwicklung hat dort keinen Knick.
 * @returns {{ at(ℓ) → [x, z], l([x, z]) → ℓ, beyond([x, z]) → Abstand dahinter }}
 */
export function mouthPlan({ zF, arcR, M, dir }) {
  const n = [dir[1], -dir[0]], phiM = Math.atan2(M[0], M[1] - zF), side = ([x, z]) => (x - M[0]) * n[0] + (z - M[1]) * n[1];
  return {
    at: l => l >= 0 ? [arcR * Math.sin(phiM - l / arcR), zF + arcR * Math.cos(phiM - l / arcR)] : [M[0] - l * n[0], M[1] - l * n[1]],
    l: X => { const q = side(X); return q >= 0 ? -q : arcR * (phiM - Math.atan2(X[0], X[1] - zF)); },
    beyond: X => side(X) >= 0 ? (X[0] - M[0]) * dir[0] + (X[1] - M[1]) * dir[1] : Math.hypot(X[0], X[1] - zF) - arcR,
  };
}

/**
 * Mundfläche des Luftvolumens bei gerundeten Mundecken als weiterer Abschnitt hinter dem letzten: Er setzt Seite, Rundung und Deckel auf dem Zylinder des Mundbogens
 * fort und teilt so ihre Ränder, statt den Zylinder mit angepassten Kurven zu beschneiden (die liegen bis EPS_FORM daneben; FreeCAD meldete
 * InvalidCurveOnSurface). Seite: Rechteck bis ℓ = r; Rundung: Viertelkreis bis zu seinem Mittelpunkt; Deckel: Streifen bis zur Höhe H − r.
 * @param fromAxis  Deckel mit v = 0 auf der Mittelebene (Schale) statt an der Rundung (Luft)
 */
function mouthSection({ zF, arcR, M, dir }, H, r, fromAxis) {
  const mp = mouthPlan({ zF, arcR, M, dir }), lA = mp.l([0, zF + arcR]), P = (l, h) => { const [x, z] = mp.at(l); return [x, h, z]; };
  return [
    (w, v) => P(w * r, v * (H - r)),
    (w, v) => { const th = v * Math.PI / 2; return P(r * (1 - Math.cos(th) * (1 - w)), H - r + r * Math.sin(th) * (1 - w)); },
    (w, v) => P(fromAxis ? lA + (r - lA) * v : r + (lA - r) * v, H - w * r),
  ];
}
/** Flächen dieses Abschnitts (Viertel) und ihre Unterkanten bei h = 0 */
function mouthSectionFaces(kit, S, [side, round, deck], H, r) {
  const { oc } = kit, sh = sf => sf.get ? sf.get() : sf, tr = new oc.gp_Trsf(), edge = c => new oc.BRepBuilderAPI_MakeEdge(c).Edge();
  tr.SetTranslation(new oc.gp_Vec(0, r - H, 0));
  const low = edge(sh(deck).UIso(1)), foot = oc.TopoDS.Edge(new oc.BRepBuilderAPI_Transform(low, tr, true, false).Shape());
  return { faces: [side, round, deck].map(S.faceOfSurface).concat([S.ruledFace(low, foot)]), foot: [edge(sh(side).VIso(0)), foot] };
}

// ── Schale genäht (scharf), statt Außenkörper − Luft mit Booleans (radial.js). Befund 2026-12-15 (entscheidungen.md, Bohrungen): an der
// Kante Seitenwand/Deckel der mit Booleans gebauten Körper scheitern in OpenCascade Bohrungen, am genähten Körper nicht. ──

/** Maximum einer auf [a, b] unimodalen Funktion (Goldener Schnitt, Ränder eingeschlossen). */
function maxOn(f, a, b) {
  if (!(b > a)) return f(a);
  const g = (Math.sqrt(5) - 1) / 2;
  let lo = a, hi = b, x1 = hi - g * (hi - lo), x2 = lo + g * (hi - lo), f1 = f(x1), f2 = f(x2);
  for (let i = 0; i < 100 && hi - lo > 1e-13 * (1 + Math.abs(lo)); i++) {
    if (f1 < f2) { lo = x1; x1 = x2; f1 = f2; x2 = lo + g * (hi - lo); f2 = f(x2); } else { hi = x2; x2 = x1; f2 = f1; x1 = hi - g * (hi - lo); f1 = f(x1); }
  }
  return Math.max(f(a), f(b), f1, f2);
}

/**
 * Formelteil der genähten Schale (scharf). Gliederung nach der Höhenregel (halbe Höhe = Profil(w), w = zFocus + Abstand zum Fokus vor dem
 * Fokus, z + |x| dahinter):
 *   - flach (Profil = rt innen, rt + t außen): eine ebene Fläche je Seite, vom Throat bis zur Höhenlinie, an der die Höhe zu steigen beginnt;
 *   - steigend: Streifen aus Bögen um den Fokus (dort die Höhenlinien) von der Achse bis zur Wand bzw. ihrer Parallele (hinter dem Fokus
 *     Bogen bis z = zFocus und ein zweiter Streifen aus Strecken z + |x| = const), Abschnitte in ρ an
 *     jedem Knick des Profils und jeder Stückgrenze der Wand – jeder Knick liegt auf einer Flächengrenze;
 *   - außen ab der Deckelbegrenzung hMouth/2 + t eben bis zur Stirn.
 * Seitenwände senkrecht, mit denselben Abschnitten (Oberkante = Deckelrand aus derselben Formel). Außenhöhe nach der Definition „Wandstärke
 * t im Seitenriss“ (Hüllkurve der Kreise vom Radius t um das Seitenprofil, wie radialFormulaCheck; hinter dem Scheitel gerade verlängert wie
 * radial.js); Draufsicht außen: Parallele zur Wand im Abstand t, am Mund die Stirn senkrecht zur Wand (rim.js).
 * Runder Throat (morph.r > 0): Seite, Rundung und steigender Deckel in gemeinsamen Abschnitten längs der Wand (roundSide), innen wie das
 * Luftvolumen, außen morphTurn aus der scharfen Außenkante (R = r); die ebenen Deckel (flach, Begrenzung) beginnen an der Rundung.
 */
export function shellPlan(d, opts = {}) {
  const t = d.wall;
  if (!(t > 0)) throw new Error("Schale genäht: ohne Wand");
  if (d.edgeR > 0) throw new Error("Schale genäht: gerundete Längskanten nicht abgedeckt");
  const p = morphPlan(d, { shell: true }), { s, rt, hMouth, fillet } = d, { pieces, zF, kStraight, hp, flatEnd, fc, zKn } = p;
  const cap = hMouth / 2 + t, z1 = s.zApex, arcR = s.arcR, K = pieces.length;

  // ── Profil, hinter dem Scheitel gerade verlängert (Steigung wie radial.js: einseitig vierter Ordnung, Schritt 0,01 mm, am Profil ohne
  // Verrundung – die liegt weit vor dem Scheitel); glatte Stücke für die Hüllkurve ──
  const fRaw = makeProfile(s, rt, hMouth, d.curve, d.hypexT), hq = 1e-2;
  const slope1 = -(-25 * fRaw(z1) + 48 * fRaw(z1 - hq) - 36 * fRaw(z1 - 2 * hq) + 16 * fRaw(z1 - 3 * hq) - 3 * fRaw(z1 - 4 * hq)) / (12 * hq);
  const h1 = hp(z1), hpExt = b => b <= 0 ? rt : b <= z1 ? hp(b) : h1 + slope1 * (b - z1);
  const z0 = flareStart(s);
  // Verrundung: Kreis (R) oder Klothoide (kleinster Radius 1/κmax; in der Mitte springt die Ableitung ihrer Krümmung: Abschnittsgrenze)
  const Rf = fc ? 1 / fc.kappaMax : fillet?.R;
  if (fillet && !(Rf > t)) throw new Error(`Schale genäht: Verrundung R ${Rf} nicht größer als die Wand ${t}`);
  const sinEnd = fc ? (D => D[0] / Math.hypot(D[0], D[1]))(fc.D(1)) : fillet ? (fillet.zT2 - fillet.zc) / fillet.R : 0;
  const brk = fillet ? [fillet.zT1, ...(fc ? [zKn] : []), fillet.zT2, z1] : [z0, z1];
  const parts = [-Infinity, ...brk, Infinity].slice(0, -1).map((a, i, arr) => [a, i + 1 < arr.length ? arr[i + 1] : Infinity]);
  const envPart = ([a, b], w) => { const lo = Math.max(a, w - t), hi = Math.min(b, w + t); return hi < lo ? -Infinity : maxOn(x => hpExt(x) + Math.sqrt(Math.max(0, t * t - (x - w) ** 2)), lo, hi); };
  // runder Throat ohne Verrundung: die Kehle am Beginn des steigenden Deckels ist außen ausgerundet (kehle.js)
  const crease = outerCrease(d), env = w => crease && w > crease.wq && w < crease.wb ? crease.at(w)[0] : Math.max(...parts.map(bd => envPart(bd, w)));
  const hOut = w => Math.min(env(w), cap);

  // ── Höhenlinien, an denen sich etwas ändert (w) ──
  // innen: Ende des flachen Stücks, Verrundungsende; außen: Ende des flachen Stücks (ohne Verrundung: wo die Parallele der Aufweitung die
  // des flachen Stücks kreuzt; mit Verrundung: zT1, der Bogen schließt tangential an), Bild des Verrundungsendes und des Scheitels (Normale
  // um t versetzt), Beginn der Deckelbegrenzung
  const nImg = (zb, m) => zb - t * m / Math.hypot(1, m);
  const wFlatOut = fillet ? fillet.zT1 : crease ? crease.wq : bisect(w => envPart(parts[0], w) - envPart(parts[1], w), z0 - t, z1, "Ende flach außen");
  if (!(env(z1) > cap + 1e-12)) throw new Error("Schale genäht: Profil am Scheitel flach, Deckelbegrenzung erst hinter dem Mund – nicht abgedeckt");
  const wCap = bisect(w => env(w) - cap, wFlatOut, z1, "Beginn der Deckelbegrenzung");
  const innerW = [flatEnd, ...(fc ? [zKn] : []), ...(fillet ? [fillet.zT2] : []), z1];
  // Der steigende Deckel ist mit dem Übergang der Kehle eine Fläche; sie darf schon davor auf dem ebenen Stück beginnen (deckStart, schalennaht.js): ihr Rand liegt dann
  // abseits der Querrippen statt an dessen Beginn
  const outerW = [wFlatOut, ...(crease ? [crease.wb] : []), ...(fc ? [zKn - t * Math.sin(fc.thetaKnick)] : []), ...(fillet ? [fillet.zT2 - t * sinEnd] : []), nImg(z1, slope1), wCap].filter(w => w >= wFlatOut && w <= wCap);

  const smooth = crease ? [crease.wq, crease.wb] : [];

  // ── Wand und Parallele über τ = Stück + u; Punkt bei der Höhenkoordinate w (w wächst entlang beider, geprüft – ρ allein nicht: am
  // Throat läuft die Wand auf den Fokus zu) ──
  const at = tau => { const k = Math.min(K - 1, Math.max(0, Math.floor(tau))); return [k, tau - k]; };
  const wallAt = tau => { const [k, u] = at(tau); return pieces[k].P(u); };
  // Wand dicker als der Krümmungsradius am Ende der Traktrix (wallFold): die Parallele ohne ihre Schlaufe. Ihr Parameter σ läuft wie τ, übersprungen ist
  // das Stück zwischen den beiden Fußpunkten τa und τb der Innenkante; sie liegt bei σ = K − 1
  const fold = p.sharp ? null : wallFold(pieces.slice(0, -1), p.dir, t);
  if (fold && !(fold.foot < p.len)) throw new Error("Schale genäht: Innenkante der Außenwand liegt hinter dem Mund (nicht abgedeckt)");
  const tauA = fold ? K - 2 + fold.ua : K - 1, tauB = fold ? K - 1 + fold.foot / p.len : K - 1;
  const footOf = sg => !fold || sg <= K - 2 ? sg : sg < K - 1 ? K - 2 + (sg - K + 2) * fold.ua : tauB + (sg - K + 1) * (K - tauB);
  const offAt = sg => { const [k, u] = at(footOf(sg)), P = pieces[k].P(u), D = pieces[k].D(u), n = Math.hypot(D[0], D[1]); return [P[0] + t * D[1] / n, P[1] - t * D[0] / n]; };
  // Richtung der Wand (Innenwand und Parallele haben dieselbe Tangente), aus der Ableitung der Formel
  const tanAt = tau => { const [k, u] = at(tau), D = pieces[k].D(u), n = Math.hypot(D[0], D[1]); return [D[0] / n, D[1] / n]; };
  // Krümmung der Innenwand in Richtung der Außennormalen N = (D₁, −D₀)/|D| (> 0: Mittelpunkt außen, von außen gesehen hohl), aus der zweiten
  // Ableitung der Formel; die Gerade hat keine
  // kk: Stück erzwingen (an der Stückgrenze der Grenzwert von links)
  const curvAt = (tau, kk) => { const [k0] = at(tau), k = kk ?? k0, u = tau - k, pc = pieces[k]; if (!pc.D2) return 0; const D = pc.D(u), D2 = pc.D2(u), n = Math.hypot(D[0], D[1]); return (D2[0] * D[1] - D2[1] * D[0]) / (n * n * n); };
  const rhoOf = X => Math.hypot(X[0], X[1] - zF);
  const tauQ0 = bisect(tau => offAt(tau)[1], 0, K, "Parallele bei z = 0");
  // Höhenkoordinate außen am runden Throat: überall der Abstand vom Fokus, auch wo die dicke Wand hinter ihn reicht (dort liegt nur Wand, keine Luft).
  // Mit z + |x| knickten die Höhenlinien in der Ebene des Fokus, und die Rundung dreht um den Fokus. Vor dem Fokus sind beide Regeln gleich. Der
  // Abstand wächst ab dem Punkt tauN der Parallele, der dem Fokus am nächsten liegt; davor ist der Deckel eben
  const away = tau => { const X = offAt(tau), D = tanAt(footOf(tau)); return X[0] * D[0] + (X[1] - zF) * D[1]; };
  const tauN = p.sharp || away(tauQ0) >= 0 ? tauQ0 : bisect(away, tauQ0, K, "Außenwand am nächsten am Fokus");
  const wIn = X => p.wOf(X[0], X[1]), wOut = p.sharp ? wIn : X => zF + rhoOf(X), wBy = f => f === offAt ? wOut : wIn;
  for (const [f, a] of [[wallAt, 0], [offAt, tauN]]) for (let i = 0; i < 400; i++) {
    const ta = a + (K - a) * i / 400, tb = a + (K - a) * (i + 1) / 400;
    if (!(wBy(f)(f(tb)) > wBy(f)(f(ta)))) throw new Error("Schale genäht: Höhenkoordinate wächst nicht entlang der Wand");
  }
  // am Mund (w = zApex) endet die Wand genau dort: der Endpunkt gilt ohne Suche (Rundung des Abstands)
  const tauAt = (f, a, rho) => { const wAt = wBy(f), g = tau => wAt(f(tau)) - (zF + rho); return Math.abs(g(K)) <= 1e-9 * (1 + rho) ? K : bisect(g, a, K, `Punkt bei ρ ${rho}`); };

  // Abschnitte in ρ: Höhenlinien und Stückgrenzen (Wand: ρ der Stückenden; Parallele: deren Bild)
  const cutsOf = (ws, f, a) => {
    const wAt = wBy(f), rs = ws.map(w => w - zF), r0 = rs[0], r1 = rs.at(-1);
    for (let k = 1; k < K; k++) { const r = wAt(f(k)) - zF; if (r > r0 + 1e-9 && r < r1 - 1e-9) rs.push(r); }
    // wo die Wand die Höhe des Fokus kreuzt, ändert die Höhenlinie ihre Form (dahinter Bogen + Strecke)
    if (wAt === wIn && f(a)[1] < zF) { const r = f(bisect(tau => f(tau)[1] - zF, a, K, "Wand auf Höhe des Fokus"))[0]; if (r > r0 + 1e-9 && r < r1 - 1e-9) rs.push(r); }
    const us = [...new Set(rs)].sort((x, y) => x - y);
    if (wAt(f(a)) - zF > r0) throw new Error("Schale genäht: steigender Deckel beginnt vor dem Throat");
    return us.slice(0, -1).map((r, i) => [r, us[i + 1]]);
  };
  const inSecs = cutsOf(innerW, wallAt, 0), outSecs = cutsOf(outerW, offAt, tauN);
  // Höhenlinie ρ: vor dem Fokus der Bogen von der Achse (φ = 0) bis zum Punkt X der Wand bzw. Parallele; liegt X hinter dem Fokus, der Bogen bis
  // φ = 90° und von dort die Strecke z + |x| = zFocus + ρ bis X (Knick der Höhenregel in der Ebene z = zFocus: Flächengrenze)
  const isBehind = (rho, f, a) => f(tauAt(f, a, rho))[1] < zF - 1e-9;
  const arcPt = (rho, X, v) => { const phi = v * (X[1] < zF ? Math.PI / 2 : Math.atan2(X[0], X[1] - zF)); return [rho * Math.sin(phi), zF + rho * Math.cos(phi)]; };
  // Höhenkoordinate außen über dem ganzen Grundriss (Wandrippen, Formelprüfung). Dahinter gilt z + |x|, davor der Abstand vom Fokus; die Grenze ist die
  // Ebene des Fokus, wo der Deckel dort noch eben ist (beide Regeln geben dieselbe Höhe). Steigt er schon hinter dem Fokus, ist es die Ebene durch
  // den fokusnächsten Punkt der Außenwand: innerhalb der Wand liegt dahinter alles auf dem ebenen Stück
  const zTurn = !p.sharp && offAt(tauAt(offAt, tauN, wFlatOut - zF))[1] < zF ? offAt(tauN)[1] : zF;
  // halbe Breite des ebenen Deckelstücks dahinter (radial.js, heightBody): mitten zwischen der Außenwand und der Stelle, an der der Deckel davor steigt
  const xTurn = zTurn === zF ? null : (offAt(tauN)[0] + Math.sqrt((wFlatOut - zF) ** 2 - (zTurn - zF) ** 2)) / 2;
  const wDeck = (x, z) => z >= zTurn ? zF + Math.hypot(x, z - zF) : z + Math.abs(x);
  if (!p.sharp) for (const [r0] of inSecs) {
    const X = wallAt(tauAt(wallAt, 0, r0));
    if (X[1] < zF - 1e-9) throw new Error(`Schale genäht: Höhenlinie ρ ${r0.toFixed(3)} reicht hinter den Fokus (mit rundem Throat nicht abgedeckt)`);
  }
  const behindOf = (secs, f, a) => secs.map(([r0]) => isBehind(r0, f, a));
  const arcFamily = (secs, f, a, H) => {
    const end = ([r0, r1], w) => { const rho = r0 + (r1 - r0) * w; return [rho, f(tauAt(f, a, rho))]; };
    const behind = behindOf(secs, f, a);
    return [
      secs.map(sc => (w, v) => { const [rho, X] = end(sc, w); return [X[0], v * H(zF + rho), X[1]]; }),                           // Seite, h 0 → H
      secs.map(sc => (w, v) => { const [rho, X] = end(sc, w), [x, z] = arcPt(rho, X, v); return [x, H(zF + rho), z]; }),           // Deckel, Achse → Wand
      // Deckel hinter dem Fokus, Strecke von [ρ, zFocus] zur Wand; Abschnitte ganz davor: Platzhalter (eine Ebene, buildRadialSewnShell)
      ...(behind.some(Boolean) ? [secs.map((sc, i) => behind[i] ? (w, v) => { const [rho, X] = end(sc, w), x = rho + v * (X[0] - rho); return [x, H(zF + rho), zF + rho - x]; } : (w, v) => [v, 0, w])] : []),
    ];
  };
  // flache Seitenwand: τ vom Anfang bis zum Beginn des steigenden Deckels, Abschnitte an den Stückgrenzen
  const flatSide = (f, a, rho, h) => {
    // fällt das Ende auf eine Stückgrenze (ohne Verrundung beginnt die Aufweitung an der Naht), gilt die Grenze: kein Stück der Länge 0
    const tr = tauAt(f, a, rho), tb = Math.abs(tr - Math.round(tr)) <= 1e-9 ? Math.round(tr) : tr;
    const us = [a, ...Array.from({ length: K }, (_, k) => k).filter(k => k > a && k < tb), tb];
    return us.slice(0, -1).map((u, i) => (w, v) => { const X = f(u + (us[i + 1] - u) * w); return [X[0], v * h, X[1]]; });
  };
  let inner, outer, mo = null, rim = null;
  if (p.sharp) {
    inner = { arcs: arcFamily(inSecs, wallAt, 0, w => hp(w)), flat: flatSide(wallAt, 0, inSecs[0][0], rt), h: rt, behind: behindOf(inSecs, wallAt, 0) };
    outer = { arcs: arcFamily(outSecs, offAt, tauQ0, hOut), flat: flatSide(offAt, tauQ0, outSecs[0][0], rt + t), h: rt + t, behind: behindOf(outSecs, offAt, tauQ0) };
  } else {
    const sAt = tau => { const [k, u] = at(tau); return pieces[k].sOf(u); }, tauL = p.L >= sAt(K) ? K : bisect(tau => sAt(tau) - p.L, 0, K, "Ende des Übergangs");
    // Beginn und Ende des steigenden Deckels als Stelle der Wand; außen dahinter die Begrenzung (eben)
    const snap = tau => Math.abs(tau - Math.round(tau)) <= 1e-9 ? Math.round(tau) : tau;
    const inFlat = snap(tauAt(wallAt, 0, inSecs[0][0])), riseOut = snap(tauAt(offAt, tauN, outSecs[0][0])), early = crease && opts.deckStart?.tau < riseOut, outFlat = early ? opts.deckStart.tau : riseOut, outCap = tauAt(offAt, tauN, wCap - zF);
    // Stelle der Innenwand, deren Radius und Mittelpunkt außen gelten. Bei gleichem τ knickte die Rundung außen am Ende der Traktrix (bis 17°,
    // Wand 20 mm; 2026-12-28): die Parallele ist dort um t·Δα kürzer oder länger als die Wand, ds/dS springt mit deren Krümmung. Deshalb s über der
    // Bogenlänge S der Parallele als ein Hermite-Stück vom Throat bis zur Geraden, dort mit Steigung 1 (dahinter sind beide Längen gleich).
    // dα/ds am Throat aus der Formel der Wand (für die Steigung ds/dS dort)
    const curvIn = tau => { const h = 1e-6; return (angle(tau + h) - angle(tau)) / (sAt(tau + h) - sAt(tau)); };
    const angle = tau => { const D = tanAt(tau); return Math.atan2(D[0], D[1]); }, SRaw = tau => sAt(tau) - t * (angle(tau) - angle(0));
    // mit Innenkante: Bogenlänge ohne die Schlaufe, hinter der Kante wieder gleich lang wie innen
    const SAt = sg => !fold || sg < K - 1 ? SRaw(footOf(sg)) : SRaw(tauA) + sAt(footOf(sg)) - sAt(tauB);
    // Mit Innenkante läuft s bis zu ihr auf den Fußpunkt τb der Geraden: Radius und Mittelpunkt der Rundung sind an der Kante dieselben, sie läuft
    // als Linie durch die Rundung
    const s1 = sAt(tauB), S0 = p.mouth && !(d.morph.r > 0) ? SAt(tauQ0) : 0, S1 = SAt(K - 1) - S0, m0 = 1 / (1 - t * curvIn(0)), even = !!fold || opts.even !== false && tauL > K - 1;
    if (fold && !(Math.max(1, m0) <= 3 * s1 / S1)) throw new Error("Morph: Schale: Stelle der Innenwand wächst nicht bis zur Innenkante (nicht abgedeckt)");
    const innerAt = remember(tau => { const x = Math.max(0, SAt(tau) - S0) / S1, y = x * x * (3 - 2 * x) * s1 + S1 * (x * (1 - x) ** 2 * m0 - x * x * (1 - x)); return y <= 0 ? 0 : y >= s1 ? tauB : bisect(q => sAt(q) - y, 0, tauB, "Stelle der Innenwand zur Außenrundung"); });   // an den Enden rundet y
    const innerTau = tau => tau >= K - 1 ? footOf(tau) : !even || tau <= 0 ? tau : innerAt(tau);
    // Ende des Übergangs auf der Außenwand
    const endOut = !fold ? tauL : tauL >= tauB ? K - 1 + (tauL - tauB) / (K - tauB) : bisect(sg => innerTau(sg) - tauL, 0, K - 1, "Ende des Übergangs außen");
    // die Drehung der Rundung beginnt am steigenden Stück selbst, gleich wo die Fläche des Deckels beginnt
    const qi = innerTau(snap(tauAt(offAt, tauN, wFlatOut - zF))), [kq, uq] = at(qi), T = morphTurn(p, { s: sAt(qi), W: wallAt(qi), D: pieces[kq].D(uq) });
    // Grenzen des Eckradius: innen Stellen der Wand, außen dieselben Stellen über innerTau zurückgerechnet
    const rTau = tau => p.rAt(...at(tau)), lawIn = p.law.map(([k, u]) => k + u), lawOut = lawIn.map(x => x >= tauB ? (fold ? K - 1 + (x - tauB) / (K - tauB) : x) : even ? bisect(q => innerTau(q) - x, 0, K - 1, "Grenze des Eckradius außen") : x);
    const cutsAt = (a, ws, f, a0, tl, more = []) => [...new Set([a, ...(f === wallAt ? lawIn : lawOut), ...Array.from({ length: K - 1 }, (_, k) => k + 1), tl, ...more, ...ws.map(w => snap(tauAt(f, a0, w - zF))), K])].sort((x, y) => x - y).filter((x, i, arr) => i === 0 || x - arr[i - 1] > 1e-9);
    // Höhe außen je Bereich: an den Grenzen stimmen flach, steigend und begrenzt überein
    const hAt = (tau, part) => part === "flach" ? rt + t : part === "begrenzt" ? cap : hOut(wOut(offAt(tau)));
    const outAt = (tau, v, part) => { const X = offAt(tau), q = innerTau(tau); return T.turn([X[0], hAt(tau, part), X[1]], wallAt(q), sAt(q), v, rTau(q)); };
    const inAt = (tau, v) => { const [k, u] = at(tau); return morphInner(p, k, u, v); };
    // außen beginnt jede Linie θ in z = 0 (die Parallele schneidet die Throat-Ebene erst hinter dem Wandanfang)
    const startOf = new Map(), start = (v, b) => { if (!startOf.has(v)) startOf.set(v, bisect(tau => outAt(tau, v, "flach")[2], 0, b, "Rundung außen bei z = 0")); return startOf.get(v); };
    // join: { end, ratio }: bis τ = end sind Seite und Rundung je Abschnitt eine Fläche (joinV); w läuft dort nach der Bogenlänge der Parallele (am
    // Ende der Traktrix ohne Sprung, die Stückgrenze teilt nicht), v der Seite so, dass die Ableitung am Rand der Rundung auf deren passt
    // Im ersten Abschnitt beginnt jede Linie v woanders (first): w läuft so, dass die Geschwindigkeit am Ende trotzdem für alle v gleich ist (joinU)
    const roundSide = (cuts, partOf, F, first, tl, join = null, end = null) => {
      const secs = cuts.slice(0, -1).map((a, i) => ({ a, b: cuts[i + 1], part: partOf((a + cuts[i + 1]) / 2), rounded: a < tl - 1e-9, joined: !!join && a < join.end - 1e-9 }));
      for (const sc of secs) sc.noSide = F((sc.a + sc.b) / 2, 0, sc.part)[1] <= 1e-9;
      const U = (sc, i, w, v) => {
        const a = i === 0 && first ? first(v, sc.b) : sc.a;
        const b = end && i === secs.length - 1 ? end(v, sc.a) : sc.b;
        if (!sc.joined || w === 0 || w === 1) return w === 1 ? b : a + (b - a) * w;
        const Sb = SAt(sc.b), len = lens[i];
        return tauAtS(Sb - len * (1 - w) + (SAt(a) - Sb + len) * (1 - w) ** 2);
      };
      const lens = secs.map((sc, i) => sc.joined ? SAt(sc.b) - SAt(i === 0 && first ? first(0, sc.b) : sc.a) : null);
      if (join) return { secs, lens, ratio: join.ratio, Fs: joinedFs(secs, U, F, join.ratio, lens) };
      return {
        secs,
        Fs: [
          secs.map((sc, i) => (w, v) => { const q = F(U(sc, i, w, 0), 0, sc.part); return [q[0], v * q[1], q[2]]; }),   // Seite
          secs.map((sc, i) => (w, v) => F(U(sc, i, w, v), v, sc.part)),                                                  // Rundung
          // Deckel von der Achse zur Rundung: Bogen um den Fokus (Höhenlinie); in den ebenen Bereichen Platzhalter (eine Ebene, buildRadialSewnShell)
          secs.map((sc, i) => (w, v) => { const q = F(U(sc, i, w, 1), 1, sc.part); if (sc.part !== "steigend") return [q[0] - v, q[1], q[2]]; const rho = Math.hypot(q[0], q[2] - zF), phi = v * Math.atan2(q[0], q[2] - zF); return [rho * Math.sin(phi), q[1], zF + rho * Math.cos(phi)]; }),
        ],
      };
    };
    const byS = new Map(), tauAtS = S => { if (!byS.has(S)) byS.set(S, bisect(q => SAt(q) - S, 0, K, "Bogenlänge der Außenwand")); return byS.get(S); };
    /** Streifen wie in roundSide, Seite und Rundung mit Ableitungen an ihren Rändern (dv0, dv1). Der Abschnitt hinter dem letzten verbundenen läuft auf die gleichmäßige Teilung der Seite zurück. */
    const joinedFs = (secs, U, F, c, lens) => {
      const last = secs.findLastIndex(sc => sc.joined), up = h => [0, h, 0];
      const side = secs.map((sc, i) => {
        const top = w => F(U(sc, i, w, 0), 0, sc.part), slope = (w, H) => { const m = c * rTau(innerTau(U(sc, i, w, 0))) * Math.PI / 2; return i <= last ? m : i === last + 1 ? m + (H - m) * w : H; };
        const G = (w, v) => { const q = top(w), m = slope(w, q[1]); return [q[0], v === 1 ? q[1] : ((2 * q[1] - m) + (m - q[1]) * v) * v, q[2]]; };
        G.dv0 = w => { const H = top(w)[1]; return up(2 * H - slope(w, H)); }; G.dv1 = w => up(slope(w, top(w)[1]));
        return G;
      });
      const round = secs.map((sc, i) => {
        const G = (w, v) => F(U(sc, i, w, v), v, sc.part), h = 1e-3, D = [25 / 12, -4, 3, -4 / 3, 1 / 4];
        G.dv0 = w => up(sc.rounded ? rTau(innerTau(U(sc, i, w, 0))) * Math.PI / 2 : 0);
        G.dv1 = w => { const Q = D.map((_, k) => G(w, 1 - k * h)); return [0, 1, 2].map(j => D.reduce((acc, f, k) => acc + f * Q[k][j], 0) / h); };
        return G;
      });
      // (auf dem ebenen Stück vor dem Bogen darf der Bogen um den Fokus hinter ihn reichen: dort ist jede Teilung recht)
      const deck = secs.map((sc, i) => (w, v) => { const q = F(U(sc, i, w, 1), 1, sc.part); if (sc.part !== "steigend") return [q[0] - v, q[1], q[2]]; const rho = Math.hypot(q[0], q[2] - zF), phi = v * Math.atan2(q[0], q[2] - zF); return [rho * Math.sin(phi), q[1], zF + rho * Math.cos(phi)]; });
      // Ableitungen längs an den Enden der verbundenen Abschnitte; am Stoß zweier gilt eine für beide, im Verhältnis ihrer Längen (joinU)
      const h = 1e-3, D5 = [25 / 12, -4, 3, -4 / 3, 1 / 4], diff = (f, at1) => { const Q = D5.map((_, k) => f(at1 ? 1 - k * h : k * h)); return [0, 1, 2].map(j => (at1 ? 1 : -1) * D5.reduce((acc, x, k) => acc + x * Q[k][j], 0) / h); };
      // chained(i): Abschnitt i setzt die Fläche von i − 1 fort (der ebene Deckel ist eine eigene Fläche, der steigende beginnt für sich)
      const along = (Gs, chained = i => i > 0) => {
        const ends = (i, f) => {
          const own = diff(f(Gs[i]), false), to = diff(f(Gs[i]), true);
          if (!chained(i)) return [own, to];
          // die Ableitung des Vorgängers gilt für beide: nur richtig, wo die Wand glatt ist. Ein Knick dort darf nicht unbemerkt weggeglättet werden
          const from = diff(f(Gs[i - 1]), true).map(x => x * lens[i] / lens[i - 1]), off = Math.hypot(...from.map((x, k) => x - own[k])) / lens[i];
          if (off > SMOOTH_JOINT) throw new Error(`Schale genäht: Knick zwischen verbundenen Abschnitten (${off.toExponential(1)} je mm)`);
          return [from, to];
        };
        for (let i = 0; i <= last; i++) {
          const seen = new Map(), of = v => { if (!seen.has(v)) seen.set(v, ends(i, G => w => G(w, v))); return seen.get(v); };
          Object.assign(Gs[i], { du0: v => of(v)[0], du1: v => of(v)[1] });
          if (Gs[i].dv0) Gs[i].duv = [ends(i, G => G.dv0), ends(i, G => G.dv1)];
        }
        return Gs;
      };
      return [along(side), along(round), along(deck, i => i > 0 && secs[i].part === "steigend" && secs[i - 1].part === "steigend")];
    };
    const mid = (a, b) => tau => tau < a ? "flach" : tau > b ? "begrenzt" : "steigend";
    inner = { h: rt, round: roundSide(cutsAt(0, innerW, wallAt, 0, tauL), mid(inFlat, K), inAt, null, tauL) };
    const partOut = mid(outFlat, outCap);
    const outCuts = cutsAt(0, outerW, offAt, tauN, endOut, early ? [outFlat] : []);
    // gerundete Mundecken: jede Linie θ der Außenrundung endet auf der Mundfläche (Mundbogen bzw. Stirn)
    const mp = mouthPlan({ zF, arcR, M: wallAt(K), dir: p.dir }), ends = new Map(), rMouth = rTau(K);
    const outEnd = (v, lo) => { if (v === 0) return K; if (!ends.has(v)) ends.set(v, bisect(tau => { const q = outAt(tau, v, "begrenzt"); return mp.beyond([q[0], q[2]]); }, lo, K, "Rundung außen an der Mundfläche")); return ends.get(v); };
    if (rMouth > 0) rim = { r: rMouth, mp, outer: (v, lo) => { const q = outAt(outEnd(v, lo), v, "begrenzt"); return [mp.l([q[0], q[2]]), q[1]]; } };
    let join = null;
    if (even && !fold && opts.join !== false && !cornerStays(d) && !p.mouth) {
      const end = opts.joinEnd ?? tauAtS((S1 + SAt(tauL)) / 2);
      // Steigung der Seite am Rand der Rundung höchstens ihre Höhe: dann wächst die Höhe über v überall
      let ratio = Infinity;
      for (let i = 0; i <= 400; i++) { const tau = end * i / 400, q = outAt(tau, 0, partOut(tau)); ratio = Math.min(ratio, q[1] / (rTau(innerTau(tau)) * Math.PI / 2)); }
      join = { end, ratio };
    }
    const own = join ? [...outCuts.filter(x => !(Number.isInteger(x) && x > 0 && x < join.end)), join.end].sort((x, y) => x - y) : outCuts;
    outer = { h: rt + t, round: roundSide(own, partOut, outAt, start, endOut, join, rMouth > 0 ? outEnd : null) };
    if (rMouth > 0 && !opts.sharpOut) {
      // dort geht der Rand außen vom Mundbogen auf die Stirn über: die Krümmung springt
      const lo = outer.round.secs.at(-1).a;
      if (rim.outer(1, lo)[0] > 0) { const vb = outer.round.vb = bisect(v => rim.outer(v, lo)[0], 0, 1, "Übergang von der Stirn zum Mundbogen"); for (const F of outer.round.Fs[1]) F.vb = vb; }
    }
    if (!(outer.round.secs[0].b > tauQ0)) throw new Error("Morph: Schale: erster Abschnitt endet vor der Throat-Ebene");
    // Grenzen für die Rippen: die Enden der ausgerundeten Kehle zählen nicht, dort ist die Wand glatt
    const bounds = cutsAt(0, outerW.filter(w => !smooth.includes(w)), offAt, tauN, endOut);
    mo = { p, tauL: endOut, sections: bounds.slice(0, -1).map((a, i) => ({ a, b: bounds[i + 1] })).filter(sc => sc.a < endOut - 1e-9).map(({ a, b }) => { const k = Math.min(K - 1, Math.floor((a + b) / 2)); return { k, u0: a - k, u1: b - k }; }), at: Object.assign((k, u, v) => outAt(k + u, v, partOut(k + u)), fold && { wall: (k, u) => tanAt(footOf(k + u)) }) };
    // Annahmen: keine Faltung, der Deckelrand bleibt auf seiner Seite der Mittelebene
    for (const sc of mo.sections) for (let i = 1; i < 20; i++) for (let j = 0; j <= 8; j++) {
      const u = sc.u0 + (sc.u1 - sc.u0) * i / 20, q = mo.at(sc.k, u, j / 8);
      if (q[2] < 0) continue;
      if (q[0] < -1e-9) throw new Error("Morph: Schale: Rundung außen reicht über die Mittelebene");
      outerNormal(p, mo.at, sc.k, u, j / 8);
    }
  }

  // Mund: Stirn senkrecht zur Wand (rim.js „wall“) – E = M + t·n, die Parallele endet dort; der begrenzte Deckel liegt auf der geraden Parallele
  const M = pieces[kStraight].P(1), E = offAt(K), Er = mouthEdgeOuter(s, M, offAt(kStraight), t);
  if (Math.hypot(Er[0] - E[0], Er[1] - E[1]) > 1e-9) throw new Error("Schale genäht: Mundabschluss nicht senkrecht zur Wand nicht abgedeckt");
  const rCap = wCap - zF, Ocap = offAt(tauAt(offAt, tauN, rCap));
  if (rCap < rhoOf(offAt(kStraight))) throw new Error("Schale genäht: Deckelbegrenzung beginnt vor der geraden Wand (nicht abgedeckt)");
  if (Math.abs(rhoOf(M) - arcR) > 1e-9 * arcR) throw new Error("Schale genäht: Mundkante nicht auf dem Mundbogen");
  return { rim, crease, fold, inner, outer, mo, inSecs, outSecs, M, E, Ocap, rCap, Q0: offAt(tauQ0), P0: wallAt(0), t, cap, rt, zF, arcR, hMouth, hOut, hp, env, wallAt, offAt, footOf, tanAt, curvAt, tauQ0, tauN, zTurn, xTurn, K, wOf: p.wOf, wOut, wDeck, dir: p.dir, w: { innen: innerW, aussen: outerW, knicke: outerW.filter(w => !smooth.includes(w)) } };
}

/**
 * Schale des Radialhorns genäht (scharf), App-Koordinaten. Viertel (x ≥ 0, h ≥ 0) nach shellPlan, Throat-Ring z = 0 (eben), am Mund die
 * Stirn auf dem Mundbogen (Regelfläche zwischen innerem Deckelrand und dem Bogen auf Höhe hMouth/2 + t) und die Stirn der Seitenwand (eben,
 * senkrecht zur Wand durch die Mundkante); gespiegelt, genäht.
 * @param opts  { joinEnd, deckStart }: runder Throat, Ende der gemeinsamen Fläche aus Seitenwand und Rundung, Beginn der Deckelfläche (schalennaht.js); { outer }: Außenseite von außen vorgegeben (gerundete Kanten, kanten.js) statt aus shellPlan: { faces: Flächen des Viertels ohne
 *   Throat und Mund, throat: Randkanten bei z = 0 von [0, H, 0] bis zur Wand, throatX: x der Wand dort, capArc: Mundbogen auf der Oberkante,
 *   stirn: Kanten der Stirn von [M, cap] bis [E, 0], E: [x, z] }
 * @returns {{ body, log }}
 */
export function buildRadialSewnShell(kit, d, opts = {}) {
  const { oc } = kit, S = createSurfaces(kit), sp = shellPlan(d, { joinEnd: opts.joinEnd, deckStart: opts.deckStart }), { zF, cap, rt, t } = sp;
  const grid = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1], vgrid = [0, 0.25, 0.5, 0.75, 1], v2 = [0, 1];
  const sh = sf => sf.get ? sf.get() : sf;
  const isoU = (sf, u) => new oc.BRepBuilderAPI_MakeEdge(sh(sf).UIso(u)).Edge(), isoV = (sf, v) => new oc.BRepBuilderAPI_MakeEdge(sh(sf).VIso(v)).Edge();
  const collapsed = e => { const c = new oc.BRepAdaptor_Curve(e), a = c.FirstParameter(), b = c.LastParameter(), at = f => c.Value(a + (b - a) * f); return at(0).Distance(at(0.5)) + at(0.5).Distance(at(1)) <= 1e-9; };
  const P3 = ([x, h, z]) => new oc.gp_Pnt(x, h, z), seg = (a, b) => new oc.BRepBuilderAPI_MakeEdge(P3(a), P3(b)).Edge();
  const log = { maxDev: 0 }, xyz = q => [q.X(), q.Y(), q.Z()];
  const fitted = (Fs, n, vs, own = null) => { const r = S.fitPatches(Fs, Array.from({ length: n }, () => grid), own ?? Fs.map(() => vs), EPS_FORM); log.maxDev = Math.max(log.maxDev, r.maxDev); (log.gitter ??= []).push(r.gitter.v.join("/")); return r.surfaces; };
  const quarter = [];
  // gerundete Mundecken: Bogen auf der Deckelbegrenzung von der Mittelebene bis zur äußeren Rundung (Mundbogen, hinter der Mundkante gerade die Stirn)
  // Mundfläche: der Zylinder des Mundbogens und daneben die Ebene der Stirn, keine angepasste Regelfläche (bis 0,02 mm neben dem Bogen). Die Enden der
  // Wandrippen liegen auf demselben Zylinder, am fertigen Körper sind Rand und Rippenende eine Fläche (wandrippen.js, oneMouth)
  const phiM = Math.atan2(sp.M[0], sp.M[1] - zF), Mc = [sp.M[0], cap, sp.M[1]], Mi = [sp.M[0], sp.hMouth / 2 - (sp.rim?.r ?? 0), sp.M[1]];
  const mouthArc = (h, a) => kit.mouthArc(zF, sp.arcR, h, 0, a);
  const onMouth = edges => S.onMouth(zF, sp.arcR, edges);
  let rimCap = null;
  if (sp.rim) {
    const { mp } = sp.rim, lA = mp.l([0, zF + sp.arcR]), l1 = opts.outer ? opts.outer.l1 : sp.rim.outer(1, sp.outer.round.secs.at(-1).a)[0];
    const [x1, z1] = mp.at(l1);
    rimCap = l1 < 0 ? [mouthArc(cap, phiM), seg(Mc, [x1, cap, z1])] : [mouthArc(cap, (lA - l1) / sp.arcR)];
  }
  const deckSteps = finegrid(sp.arcR * phiM ** 4), roundSteps = r => mouthRoundGrid(sp.arcR, r);
  const side = shp => {
    const innen = shp === sp.inner;
    if (shp.round) {
      const { secs, Fs, ratio, lens } = shp.round, mouth = shp === sp.inner && sp.rim ? mouthSection({ zF, arcR: sp.arcR, M: sp.M, dir: sp.dir }, sp.hMouth / 2, sp.rim.r, true) : null, [RS, RR, RD] = fitted((mouth ? Fs.map((row, k) => [...row, mouth[k]]) : Fs).map((row, k) => innen && k > 0 ? row.map(F => F.dv0 ? F : S.clamped(F)) : row), secs.length + (mouth ? 1 : 0), vgrid, innen ? [vgrid, sp.rim ? roundSteps(sp.rim.r) : vgrid, deckSteps] : shp.round.vb ? [vgrid, [...[...vgrid.filter(v => v < shp.round.vb), ...roundSteps(sp.rim.r + t).filter(v => v > shp.round.vb)].filter(v => Math.abs(v - shp.round.vb) > 1e-3 || v === 0 || v === 1), shp.round.vb].sort((x, y) => x - y), vgrid] : null), chain = part => secs.flatMap((sc, i) => sc.part === part ? [isoV(sc.rounded ? RR[i] : RS[i], 1)] : []);
      const mouthSurfs = mouth ? [RS, RR, RD].map(x => x.pop()) : null;
      const one = secs.map((sc, i) => sc.joined ? S.joinV(RS[i], RR[i], ratio) : null);
      // Seitenwand dahinter: eben (gerade Wand), eine Fläche bis zur Stirn. Ihre Teilungen kamen nur von den Knicken des Deckels; neben denen der
      // Rippen ließen sie am Mund Kanten von 0,1 mm (2026-12-28)
      const from = one.findIndex(x => !x), p0 = from > 0 ? xyz(sh(RS[from]).Value(0, 0)) : null, p1 = from > 0 ? xyz(sh(RS.at(-1)).Value(1, 0)) : null;
      const flat = from > 0 ? { face: S.capOf([isoU(RS[from], 0), ...RS.slice(from).map(sf => isoV(sf, 1)), isoU(RS.at(-1), 1), seg(p1, p0)]) } : null;
      // alles bis dorthin ist glatt: eine Fläche; auf dem Deckel ebenso, soweit er steigt
      const whole = from > 0 ? S.joinU(one.slice(0, from), lens.slice(0, from)) : null, rise = secs.flatMap((sc, i) => sc.joined && sc.part === "steigend" ? [i] : []);
      const DK = [...(rise.length ? [S.joinU(rise.map(i => RD[i]), rise.map(i => lens[i]))] : []), ...RD.filter((_, i) => secs[i].part === "steigend" && !rise.includes(i))];
      quarter.push(...(whole ? [whole] : []), ...(flat ? [flat] : RS.filter((_, i) => !secs[i].noSide)), ...RR.filter((_, i) => secs[i].rounded && !one[i]), ...DK);
      return { mouthSurfs, noSideEnd: secs.at(-1).noSide, SD: RS, DK, RS, RR, chain, foot: flat ? [isoV(whole, 0), seg(p0, p1)] : RS.map(sf => isoV(sf, 0)), throat: whole ? [isoU(whole, 0)] : [isoU(RR[0], 0), isoU(RS[0], 0)] };
    }
    const [SD, DK, D0 = []] = fitted(shp.arcs.map((row, k) => innen && k === 1 ? row.map(S.clamped) : row), shp.arcs[0].length, vgrid, innen ? shp.arcs.map((_, k) => k === 1 ? deckSteps : vgrid) : null), FL = fitted([shp.flat], shp.flat.length, v2)[0], DH = D0.filter((_, i) => shp.behind[i]);
    quarter.push(...SD, ...DK, ...DH, ...FL);
    return { SD, DK, DH, FL };
  };
  const I = side(sp.inner), innerFaces = [...quarter], X = opts.outer ?? null, O = X ? null : side(sp.outer);
  const outerFaces = quarter.slice(innerFaces.length);
  let capEdge = null;   // Mundbogen auf der Deckelbegrenzung (outside)
  const faceOf = sf => sf.face ?? S.faceOfSurface(sf), faces = quarter.map(faceOf);
  // flache Deckel: Throat-Strecke, Oberkanten der flachen Seitenwand, erste Höhenlinie, Achse
  // runder Throat: statt der Throat-Strecke bis zur Wand der Rand der Rundung (innen beginnt er auf der Achse, außen auf der Throat-Ebene)
  const start3 = sf => xyz(sh(sf).Value(0, 1));
  const flatDeck = (X, Pstart, h, rho0) => {
    const Q = X.RR ? start3(X.RR[0]) : [Pstart[0], h, Pstart[1]];
    if (X.RR) rho0 = xyz(sh(X.DK[0]).Value(0, 0))[2] - zF;   // vor dem Bogen liegt der Deckelrand der Rundung nicht genau auf der Höhenlinie der Wand
    return S.capOf([...(Math.hypot(Q[0], Q[2]) > 1e-9 ? [seg([0, h, 0], Q)] : []), ...(X.RR ? X.chain("flach") : X.FL.map(sf => isoV(sf, 1))), isoU(X.DK[0], 0), ...(X.DH?.length ? [isoU(X.DH[0], 0)] : []), seg([0, h, zF + rho0], [0, h, 0])]);
  };
  const lastI = I.DK.length - 1, axisRim = seg([0, sp.hMouth / 2, zF + sp.arcR], [0, cap, zF + sp.arcR]);
  const E0 = [sp.E[0], 0, sp.E[1]], M0 = [sp.M[0], 0, sp.M[1]];
  faces.push(flatDeck(I, sp.P0, rt, sp.inSecs[0][0]));
  if (X) {
    // Außenseite vorgegeben: nur Throat-Ring, Mundbogen und Stirn zwischen innen und außen. Kein Abziehen der Luft vom vollen Außenkörper:
    // beide endeten auf demselben Mundbogen, und im Boolean blieb dort eine Haut ohne Dicke über der Mundöffnung stehen (2026-12-23)
    const inner0 = I.RR && d.morph.r > 0 ? [isoU(I.RR[0], 0)] : [isoU((I.FL ?? I.SD)[0], 0), seg([0, rt, 0], [sp.P0[0], rt, 0])];
    faces.push(...X.faces, S.capOf([...inner0, seg([0, rt, 0], [0, rt + t, 0]), ...X.throat, seg([X.throatX, 0, 0], [sp.P0[0], 0, 0])]));
    if (rimCap) faces.push(X.capFace(...rimCap), ...rimFaces(X.roundEnd, X.sideEnd));
    else faces.push(onMouth([isoU(I.DK[lastI], 1), axisRim, X.capArc, seg(Mi, Mc)]),
      S.capOf([isoU(I.SD.at(-1), 1), seg(Mi, Mc), ...X.stirn, seg([X.E[0], 0, X.E[1]], [sp.M[0], 0, sp.M[1]])]));
  } else outside();
  /** Mund zwischen innen und außen: der Zylinder bis zur Senkrechten durch die Mundkante M, daneben die Stirn eben */
  function rimFaces(roundEnd, sideEnd) {
    const end = (e, last) => { const c = new oc.BRepAdaptor_Curve(e); return xyz(c.Value(last ? c.LastParameter() : c.FirstParameter())); };
    const inner = [isoU(I.DK[lastI], 1), isoU(I.RR.at(-1), 1)], side = I.noSideEnd ? [] : [isoU(I.SD.at(-1), 1)], start = end(inner[1], false);
    if (rimCap.length > 1) return [onMouth([...inner, axisRim, rimCap[0], seg(start, Mc)]), S.capOf([...side, seg(start, Mc), rimCap[1], roundEnd, sideEnd, seg(E0, M0)])];
    // die äußere Rundung kreuzt die Senkrechte: dort geteilt
    const c = new oc.BRepAdaptor_Curve(roundEnd), a = c.FirstParameter(), b = c.LastParameter(), l = u => { const q = c.Value(u); return sp.rim.mp.l([q.X(), q.Z()]); };
    const ub = bisect(l, a, b, "Übergang von der Stirn zum Mundbogen"), V = xyz(c.Value(ub)), curve = c.BSpline(), part = (p, q) => new oc.BRepBuilderAPI_MakeEdge(curve, p, q).Edge();
    return [onMouth([...inner, axisRim, rimCap[0], part(ub, b), seg(V, start)]), S.capOf([...side, seg(start, V), part(a, ub), sideEnd, seg(E0, M0)])];
  }
  function outside() {
    faces.push(flatDeck(O, sp.Q0, rt + t, sp.outSecs[0][0]));
    // Throat-Ring z = 0
    faces.push(I.RR
      ? S.capOf([...(d.morph.r > 0 ? [isoU(I.RR[0], 0)] : [isoU(I.SD[0], 0), seg([0, rt, 0], [sp.P0[0], rt, 0])]), seg([0, rt, 0], [0, rt + t, 0]), seg([0, rt + t, 0], start3(O.RR[0])), ...O.throat.filter(e => !collapsed(e)), seg([sp.Q0[0], 0, 0], [sp.P0[0], 0, 0])])
      : S.capOf([isoU(I.FL[0], 0), seg([0, rt, 0], [sp.P0[0], rt, 0]), seg([0, rt, 0], [0, rt + t, 0]), seg([0, rt + t, 0], [sp.Q0[0], rt + t, 0]),
        isoU(O.FL[0], 0), seg([sp.Q0[0], 0, 0], [sp.P0[0], 0, 0])]));
    // außen begrenzt: Seitenwand auf der geraden Parallele von der letzten Höhenlinie bis E, Deckel bis Stirn und Mundbogen
    const Oc = [sp.Ocap[0], cap, sp.Ocap[1]], Ec = [sp.E[0], cap, sp.E[1]];
    const lastO = O.DK.length - 1;
    const capArc = mouthArc(cap, phiM);
    capEdge = capArc;
    if (rimCap) {
      faces.push(S.capOf([isoU(O.DK[lastO], 1), ...O.chain("begrenzt"), ...rimCap, seg([0, cap, zF + sp.arcR], [0, cap, zF + sp.rCap])]), ...rimFaces(isoU(O.RR.at(-1), 1), isoU(O.SD.at(-1), 1)));
      return;
    }
    // (runder Throat: die Seitenwand läuft in ihren Abschnitten bis E durch, der Deckel beginnt an der Rundung)
    if (!O.RR) faces.push(S.capOf([isoU(O.SD[lastO], 1), seg(Oc, Ec), seg(Ec, [sp.E[0], 0, sp.E[1]]), seg([sp.E[0], 0, sp.E[1]], [sp.Ocap[0], 0, sp.Ocap[1]])]));
    faces.push(S.capOf([isoU(O.DK[lastO], 1), ...(O.RR ? O.chain("begrenzt") : [seg(Oc, Ec)]), seg(Ec, Mc), capArc, seg([0, cap, zF + sp.arcR], [0, cap, zF + sp.rCap])]));
    // Mund: Stirn auf dem Mundbogen (innen hMouth/2 → cap), Stirn der Seitenwand (eben durch M und E)
    faces.push(onMouth([isoU(I.DK[lastI], 1), axisRim, capArc, seg(Mi, Mc)]));
    faces.push(S.capOf([isoU(I.SD.at(-1), 1), seg(Mi, Mc), seg(Mc, Ec), seg(Ec, [sp.E[0], 0, sp.E[1]]), seg([sp.E[0], 0, sp.E[1]], [sp.M[0], 0, sp.M[1]])]));
  }
  let body = S.solidOf(faces.flatMap(f => S.fourQuarters(f)));
  const arc0 = mouthArc(0, phiM);
  const airMouth = () => {
    if (!rimCap) return { faces: [S.ruledFace(isoU(I.DK[lastI], 1), arc0)], foot: [arc0] };
    return mouthSectionFaces(kit, S, I.mouthSurfs, sp.hMouth / 2, sp.rim.r);
  };
  // Luft aus denselben Innenflächen (Öffnung des Throat-Flanschs, Stützrippen): Seitenwand, Deckelstreifen, ebener Deckel wie die Schale;
  // vor dem Throat um 1 mm gerade verlängert (die Wand beginnt dort parallel zur Achse: Traktrix), damit sie die Platte ganz durchsetzt; am
  // Mund die senkrechte Fläche über dem Mundbogen (Deckel dort auf hMouth/2)
  let air = null;
  function airOf() {
    const Pt = sp.P0, z0 = -1;
    if (I.RR) {
      // runder Throat: vor der Throat-Ebene der Kreis gerade verlängert, Stirn als eine ebene Fläche aus den vier Vierteln
      if (d.morph.r === 0) return sharpThroatAir(airMouth);
      const c0 = isoU(I.RR[0], 0), tr = new oc.gp_Trsf(); tr.SetTranslation(new oc.gp_Vec(0, 0, z0));
      const c1 = oc.TopoDS.Edge(new oc.BRepBuilderAPI_Transform(c0, tr, true, false).Shape());
      const qf = [...innerFaces.map(sf => S.faceOfSurface(sf)), flatDeck(I, Pt, rt, sp.inSecs[0][0]), S.ruledFace(c0, c1), ...airMouth().faces];
      return S.solidOf([...qf.flatMap(f => S.fourQuarters(f)), S.capOf(S.fourQuarters(c1))]);
    }
    const af = [...[...I.SD, ...I.DK, ...I.DH, ...I.FL].map(sf => S.faceOfSurface(sf)), flatDeck(I, Pt, rt, sp.inSecs[0][0]),
      S.capOf([seg([Pt[0], 0, 0], [Pt[0], rt, 0]), seg([Pt[0], rt, 0], [Pt[0], rt, z0]), seg([Pt[0], rt, z0], [Pt[0], 0, z0]), seg([Pt[0], 0, z0], [Pt[0], 0, 0])]),
      S.capOf([seg([0, rt, 0], [Pt[0], rt, 0]), seg([Pt[0], rt, 0], [Pt[0], rt, z0]), seg([Pt[0], rt, z0], [0, rt, z0]), seg([0, rt, z0], [0, rt, 0])]),
      S.capOf([seg([0, 0, z0], [Pt[0], 0, z0]), seg([Pt[0], 0, z0], [Pt[0], rt, z0]), seg([Pt[0], rt, z0], [0, rt, z0]), seg([0, rt, z0], [0, 0, z0])]),
      S.ruledFace(isoU(I.DK[lastI], 1), arc0)];
    return S.solidOf(af.flatMap(f => S.fourQuarters(f)));
  }
  /** Luft, deren Rundung am Throat bei 0 beginnt (nur Mundecken): vor der Throat-Ebene ein Quader über dem quadratischen Throat */
  function sharpThroatAir(airMouth) {
    const x = sp.P0[0], z0 = -1, box = [[0, 0], [x, 0], [x, rt], [0, rt]], at = ([a, h], z) => [a, h, z], quad = (...q) => S.capOf(q.map((p, i) => seg(p, q[(i + 1) % q.length])));
    const af = [...innerFaces.map(sf => S.faceOfSurface(sf)), flatDeck(I, sp.P0, rt, sp.inSecs[0][0]), quad(at(box[1], 0), at(box[2], 0), at(box[2], z0), at(box[1], z0)), quad(at(box[2], 0), at(box[3], 0), at(box[3], z0), at(box[2], z0)), quad(...box.map(b => at(b, z0))), ...airMouth().faces];
    return S.solidOf(af.flatMap(f => S.fourQuarters(f)));
  }
  // Lamellen (lamellen.js): Grundriss senkrecht hochgezogen, mit der Luft geschnitten – Ober- und Unterseite sind so die Innenflächen
  // selbst, die Seiten kreuzen den Deckel nicht; ab der Throat-Ebene an die Schale. Die Luft für Flansch und Wandrippen ist dann der Kanal
  // ohne die Lamellen (wie radial.js), damit die Lamellen durch die Öffnung des Throat-Flanschs laufen.
  function vaneTools() {
    const B = 1e5, upright = face => {
      const tr = new oc.gp_Trsf(); tr.SetTranslation(new oc.gp_Vec(0, -B, 0));
      return new oc.BRepPrimAPI_MakePrism(new oc.BRepBuilderAPI_Transform(face, tr, true, false).Shape(), new oc.gp_Vec(0, 2 * B, 0), false, true).Shape();
    };
    return vanePlanFaces(kit, d, log).map(upright);
  }
  if (d.vanes?.ok) {
    const B = 1e5, tools = vaneTools(), raw = airOf();
    const front = new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(-B, -B, 0), new oc.gp_Pnt(B, B, B)).Shape();
    for (const tool of tools) body = kit.fuse(body, kit.common(kit.common(tool, raw), front));
    air = tools.reduce((a, tool) => kit.cut(a, tool), raw);
  }
  /**
   * Alles unter der Außenfläche + H (Körper der senkrechten Wandrippen, wandrippen.js) – die Oberkante der Rippe folgt so der Fläche,
   * auch der Rundung am runden Throat. Gebaut statt geschnitten: Außenflächen der Schale um H gehoben, die Seitenwand (senkrecht) darunter um H
   * verlängert; an der Seite liegt er damit auf derselben Fläche wie die Schale, nicht auf einer zweiten Anpassung derselben Kurve (an der
   * scheiterte das Vereinen, entscheidungen.md 2026-12-23). Halb (x ≥ 0) gebaut und gespiegelt.
   * Unterseite nicht bei h = 0: dort liegen die Nähte der Schale (Viertel), das Zerschneiden gab überlappende Teilflächen. h0 liegt unter dem
   * tiefsten Beginn der Rundung (Seitenwand mindestens t hoch), vor der Seitenwand also in der Wand, sonst im Kanal (die Luft wird abgezogen).
   */
  function ribTop(H) {
    // H < 0: alles bis |H| unter der Außenfläche (zum Abziehen: die Rippen enden in der Wand), Unterseite 1 mm unter h = −|H|
    // gerundete Mundecken: Unterseite bei h = 0, dort endet auch die Mundfläche der Luft
    const h0 = Math.min(t, rt, H) / 2, D = H > 0 ? (rimCap ? H : H - h0) : 1;
    const lift = (shape, dy) => { const tr = new oc.gp_Trsf(); tr.SetTranslation(new oc.gp_Vec(0, dy, 0)); return new oc.BRepBuilderAPI_Transform(shape, tr, true, false).Shape(); };
    // senkrecht über bzw. unter einer Kante: aus Bogen und Strecke genau Zylinder und Ebene
    const upright = (e, dy) => oc.TopoDS.Face(new oc.BRepPrimAPI_MakePrism(e, new oc.gp_Vec(0, dy, 0), false, true).Shape());
    const lower = (e, dy) => oc.TopoDS.Edge(lift(e, dy)), low = ([x, , z]) => [x, -D, z], ax = zF + sp.arcR;
    const Q = [sp.Q0[0], 0, 0], E0 = [sp.E[0], 0, sp.E[1]], Ec = [sp.E[0], cap, sp.E[1]], M0 = [sp.M[0], -D, sp.M[1]];
    const Oc = [sp.Ocap[0], cap, sp.Ocap[1]], O0 = [sp.Ocap[0], 0, sp.Ocap[1]], sides = O.RR ? O.RS : [...O.FL, ...O.SD];
    // Unterkanten der Seitenwand bei h = 0; scharf ist ihr letztes Stück (unter der Deckelbegrenzung) eine Ebene
    const foot = O.RR ? O.foot : [...sides.map(sf => isoV(sf, 0)), seg(O0, E0)];
    // Mund mit gerundeten Ecken: nach oben (H > 0) steht über der Oberkante des Rands eine senkrechte Wand der Höhe H, darunter der Rand der Schale selbst.
    // Zum Abziehen (H < 0) läuft die Außenfläche um t über den Mund hinaus gerade weiter (in z) und endet dort senkrecht: auf dem
    // Mundbogen berührte ihr Rand den der Schale in der Mittelebene, die Rippe dort bekam doppelte Ecken (Volumen nach STEP 22 mm³ daneben, 2026-12-30)
    const rimTop = rimCap ? [...rimCap, isoU(O.RR.at(-1), 1)] : [], flat = (e, i) => {
      if (i < rimCap.length) return lower(e, -D - cap);
      const c = new oc.Geom_BSplineCurve(new oc.BRepAdaptor_Curve(e).BSpline());
      for (let i = 1; i <= c.NbPoles(); i++) { const q = c.Pole(i); c.SetPole(i, new oc.gp_Pnt(q.X(), -D, q.Z())); }
      return new oc.BRepBuilderAPI_MakeEdge(c).Edge();
    };
    const mouthFaces = () => H > 0
      ? { faces: [...rimTop.map((e, i) => i < rimCap.length ? upright(e, -H) : S.ruledFace(e, lower(e, -H))), ...[...rimFaces(rimTop.at(-1), isoU(O.SD.at(-1), 1)), ...airMouth().faces].map(x => oc.TopoDS.Face(lift(x, -H)))], foot: [...airMouth().foot.map(e => lower(e, -H)), seg(low(E0), M0)] }
      : (() => {
        const on = e => { const tr = new oc.gp_Trsf(); tr.SetTranslation(new oc.gp_Vec(0, 0, t)); return oc.TopoDS.Edge(new oc.BRepBuilderAPI_Transform(e, tr, true, false).Shape()); }, front = rimTop.map(on);
        const c = new oc.BRepAdaptor_Curve(rimTop.at(-1)), at = p => { const q = c.Value(p); return [q.X(), q.Y(), q.Z()]; }, A = at(c.FirstParameter()), J = at(c.LastParameter()), ahead = ([x, h, z]) => [x, h, z + t];
        // der ebene Deckel reicht als eine Fläche bis nach vorn: eine Kante auf seiner Begrenzung liefe neben der Mittelebene fast auf dem Rand der Schale
        // entlang, dort blieb eine 2 mm lange Fläche ohne Inhalt (FreeCAD: Selbstschnitt, 2026-12-30)
        return {
          deck: [seg(J, ahead(J)), ...front.slice(0, -1)],
          faces: [S.ruledFace(rimTop.at(-1), front.at(-1)), ...front.map((e, i) => i < rimCap.length ? upright(e, -D - cap) : S.ruledFace(e, flat(e, i))), S.capOf([seg(low(A), A), seg(A, ahead(A)), seg(ahead(A), low(ahead(A))), seg(low(ahead(A)), low(A))])],
          foot: [seg(low(A), low(ahead(A))), ...front.map(flat), seg([0, -D, ax + t], [0, -D, ax])],
        };
      })();
    const mouth = rimCap ? mouthFaces() : { faces: [upright(capEdge, -D - cap), S.capOf([seg(M0, Mc), seg(Mc, Ec), seg(Ec, E0), seg(E0, low(E0)), seg(low(E0), M0)])], foot: [seg(low(E0), M0), lower(capEdge, -D - cap)] };
    const half = [
      ...outerFaces.map(faceOf), flatDeck(O, sp.Q0, rt + t, sp.outSecs[0][0]),
      ...(O.RR ? [] : [S.capOf([isoU(O.SD.at(-1), 1), seg(Oc, Ec), seg(Ec, E0), seg(E0, O0)])]),
      S.capOf([isoU(O.DK.at(-1), 1), ...(O.RR ? O.chain("begrenzt") : [seg(Oc, Ec)]), ...(rimCap ? mouth.deck ?? rimCap : [seg(Ec, Mc), capEdge]), seg([0, cap, mouth.deck ? ax + t : ax], [0, cap, zF + sp.rCap])]),
      ...foot.map(e => S.ruledFace(e, lower(e, -D))),
      S.capOf([seg([0, -D, 0], [0, rt + t, 0]), ...(O.RR ? [seg([0, rt + t, 0], start3(O.RR[0])), ...O.throat.filter(e => !collapsed(e))] : [seg([0, rt + t, 0], [Q[0], rt + t, 0]), isoU(sides[0], 0)]), seg(Q, low(Q)), seg(low(Q), [0, -D, 0])]),
      ...mouth.faces,
      S.capOf([seg([0, -D, 0], low(Q)), ...foot.map(e => lower(e, -D)), ...mouth.foot, seg([0, -D, ax], [0, -D, 0])]),
    ];
    return lift(S.solidOf(half.flatMap(f => S.fourQuarters(f).slice(0, 2))), H);
  }
  // deck für die Wandrippen: Draufsicht und Höhenkörper außen aus radial.js (ohne dessen Schale) – die Rippen kreuzen den Deckel quer oder
  // liegen mit ihrer Unterseite in der Wand (wandrippen.js), keine Fläche fällt mit der genähten Außenwand zusammen
  let deck = null;
  return { body, air: () => (air ??= airOf()), get deck() { return (deck ??= { ...buildRadial(kit, d, { deckOnly: true, deckStart: opts.deckStart, zTurn: sp.zTurn, xTurn: sp.xTurn }).deck, ...(O ? { ribTop } : {}) }); }, log: { schaleGenaeht: { ...log, flaechenViertel: faces.length, abschnitte: { innen: sp.inSecs.length, aussen: X ? null : sp.outSecs.length }, w: sp.w } } };
}
