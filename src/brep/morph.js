/**
 * Runder Throat des Radialhorns aus den Formeln (Übergang rund → eckig, „Formel statt Netz“). Stufe 1: Luftvolumen (ohne Wand), nur der
 * Übergang am Throat (morph.r > 0, ohne Mundverrundung).
 *
 * Die vier inneren Längskanten sind in den Zeilen gerundet (wie das Netz, horn-mesh.js roundedRows): Zeile = senkrechte Zylinderfläche durch
 * den Wandpunkt P; im abgewickelten Zeilenbogen × Höhe ein Viertelkreis vom Radius r(s) (cornerRadius, s Bogenlänge der Wand), an der Wand
 * auf Höhe H − r, am Deckel bei ℓ = r entlang der Zeile. Die Zeilen:
 *   - gerader Bereich: Wellenfront-Bogen um den Fokus (Radius ρ) – Querschnitt genau der der Simulation, A − (4 − π)·r²;
 *   - Eingang (Traktrix, Übergangsbogen): Kreis mit Mittelpunkt auf der Achse durch P, Krümmung κ(s) = a·s + b·s² von 0 am Throat (die
 *     Gerade z = 0: die Rundung ist dort der Treiberkreis in der Treiberebene) bis 1/ρ an der Naht, dort mit derselben Ableitung wie die
 *     Bögen dahinter (κ = 1/ρ, dρ/ds = 1) – ohne Knick über die Naht. Das Netz mischt hier zwischen Throat-Linie und Naht nach dem Gitter.
 * Die Rundung schließt ohne Knick an: an der Wand senkrecht (Zeilen sind senkrechte Zylinder), am Deckel waagerecht entlang einer Höhenlinie –
 * im geraden Bereich hängt die Deckelhöhe nur vom Abstand zum Fokus ab, im Eingang muss der Deckel eben sein (geprüft, sonst nicht abgedeckt).
 *
 * Körper aus Flächen wie kanten.js: je Abschnitt der Wand drei Streifen mit gemeinsamem Gitter (Seite von h = 0 bis zur Berührlinie, Rundung,
 * Deckel von q bis zur Mittelebene x = 0); hinter dem Übergang (r = 0) nur Seite und Deckel, die Rundung endet in einem Punkt. Am Throat
 * schrumpfen Seite und Deckel auf einen Punkt (Dreiecksfläche mit Ecke im Throat-Punkt statt eines Streifens der Breite 0), die Kappe z = 0
 * ist eben. Am Mund enden alle Streifen genau auf dem Mundbogen (Zeile ρ = arcR); die Mundfläche ist die senkrechte Regelfläche zwischen der
 * Deckelkante dort und derselben Kurve auf Höhe 0 (Zylinder um die Fokusachse, an die Formel angepasst wie alle Flächen). Kein Schnitt mit
 * dem Zylinder des Mundbogens: der fiel leer aus, wo ein Rand genau auf ihm lag (Abschnittsgrenze, Ende des Übergangs am Mund; gemessen).
 * Ein Viertel, gespiegelt, genäht.
 *
 * Nicht abgedeckt (wirft, der Export nimmt das Netz): ohne Traktrix (Linse), ohne gerade Wand, Wand nicht radial, Mundverrundung, Wand,
 * Klothoiden-Verrundung im Seitenriss, Deckel im Eingang nicht eben, Radius größer als die halbe Breite oder Höhe.
 */
import { hasTraktrix, hasClothoid, flareStart, cornerRadius } from "../horn-math.js";
import { traktrixForm, transitionForm, LS_APP, EPS_FORM } from "./formen.js";
import { sideProfile } from "./radial.js";
import { createSurfaces } from "./flaeche.js";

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
 * Formelteil (ohne OpenCascade): Wand, Zeilen, Radius, Abschnitte und Streifen F(w, v) je Abschnitt. Prüft, was er annimmt.
 * @param d  brepInput(exportDesign(…)): Radialhorn mit Rechteckquerschnitt, morph.r > 0
 */
export function morphPlan(d) {
  const { s, rt, morph } = d, zF = s.zFocus, a2 = s.alpha2;
  if (!morph || !(morph.r > 0)) throw new Error("Morph: kein Übergang am Throat");
  if (morph.mouth) throw new Error("Morph: Mundverrundung nicht abgedeckt");
  if (d.wall > 0) throw new Error("Morph: mit Wand nicht abgedeckt");
  if (!hasTraktrix(s)) throw new Error("Morph: ohne Traktrix (Linse) nicht abgedeckt");
  if (!(s.Ls > LS_APP)) throw new Error("Morph: ohne gerade Wand nicht abgedeckt");
  if (d.fillet?.kind === "clothoid") throw new Error("Morph: Klothoiden-Verrundung im Seitenriss nicht abgedeckt");
  if (!(a2 < Math.PI / 2)) throw new Error("Morph: Öffnungswinkel ab 180° nicht abgedeckt");
  const hp = sideProfile(d), flatEnd = d.fillet ? d.fillet.zT1 : flareStart(s);
  // Deckel über der Meridiankoordinate w (Abstand zum Fokus + zFocus vor dem Fokus, z + |x| dahinter); am Mundbogen w = zApex
  const deck = w => hp(w);
  const wOf = (x, z) => z >= zF ? zF + Math.hypot(x, z - zF) : z + Math.abs(x);
  if (Math.abs(hp(0) - rt) > 1e-12) throw new Error(`Morph: Deckel am Throat ${hp(0)} statt ${rt}`);

  // ── Wand (rechte Seite) mit Bogenlänge: Traktrix, Übergangsbogen, Gerade bis zum Mund ──
  const r0 = s.r0, tTh = s.tTh, dtT = s.tEnd - s.tTh;
  const pieces = [{ name: "traktrix", ...traktrixForm(s), sOf: u => r0 * Math.log(Math.cosh(tTh) / Math.cosh(tTh + dtT * u)) }];
  const sTrak = pieces[0].sOf(1);
  if (hasClothoid(s)) { const c = s.clothoid; pieces.push({ name: "übergang", ...transitionForm(c), sOf: u => sTrak + c.length * u }); }
  const T0 = pieces.at(-1).P(1), sSeam = pieces.at(-1).sOf(1), dir = [Math.sin(a2), Math.cos(a2)];
  const rhoS = Math.hypot(T0[0], T0[1] - zF);
  if (Math.abs(T0[0] * dir[1] - (T0[1] - zF) * dir[0]) > 1e-9 * rhoS) throw new Error("Morph: gerade Wand nicht radial zum Fokus");
  const len = s.arcR - rhoS, M = [T0[0] + len * dir[0], T0[1] + len * dir[1]];
  if (Math.hypot(M[0] - s.xMouth, M[1] - s.zMouth) > 1e-9 * s.arcR) throw new Error("Morph: Mundbogen nicht um den Fokus durch die Mundkante");
  // Übergang bis zum Mund (morph.length = morph.max, die Wandlänge der App bis zum Mund): die Bogenlänge endet am Mund genau auf der Länge des
  // Übergangs, r ist dort 0 – die eigene Rechnung der Wandlänge weicht davon nur in der Rundung ab
  const sMouth = morph.length >= morph.max ? morph.length : sSeam + len;
  pieces.push({ name: "gerade", P: u => [T0[0] + len * u * dir[0], T0[1] + len * u * dir[1]], D: () => [len * dir[0], len * dir[1]], sOf: u => sSeam + (sMouth - sSeam) * u, rho: u => rhoS + len * u });
  const kStraight = pieces.length - 1;

  // ── Zeilen: Krümmung über s; im Eingang a·s + b·s², an der Naht 1/ρs mit Ableitung −1/ρs² ──
  const kb = -(1 / rhoS ** 2 + 1 / (rhoS * sSeam)) / sSeam, ka = 2 / (rhoS * sSeam) + 1 / rhoS ** 2;
  const kappaOf = (k, u) => k === kStraight ? 1 / pieces[k].rho(u) : (sv => ka * sv + kb * sv * sv)(pieces[k].sOf(u));

  /** Zeile am Wandpunkt (Stück k, Parameter u): P, κ, r, H, Länge bis zur Achse. */
  const cache = new Map();
  function row(k, u) {
    const key = k + ":" + u;
    if (cache.has(key)) return cache.get(key);
    const P = pieces[k].P(u), kappa = kappaOf(k, u), sv = pieces[k].sOf(u), r = cornerRadius(sv, morph);
    const H = deck(wOf(P[0], P[1])), lAx = rowToAxis(P, kappa);
    const res = { P, kappa, r, H, lAx, sv };
    cache.set(key, res);
    return res;
  }
  const pt = (rw, l, h) => { const [x, z] = rowPoint(rw.P, rw.kappa, l); return [x, h, z]; };

  // ── Abschnitte: Stückgrenzen, Ende des Übergangs (r = 0), im geraden Stück die Bruchstellen des Seitenprofils (Beginn der Aufweitung,
  // Verrundung) ──
  const sections = [];
  const L = morph.length;
  pieces.forEach((p, k) => {
    const cuts = [0, 1];
    if (p.sOf(0) < L && L < p.sOf(1)) cuts.push(bisect(u => p.sOf(u) - L, 0, 1, "Ende des Übergangs"));
    if (k === kStraight) {
      for (const w of [flatEnd, ...(d.fillet ? [d.fillet.zT1, d.fillet.zT2] : [])]) { const u = (w - zF - rhoS) / len; if (u > 1e-12 && u < 1 - 1e-12) cuts.push(u); }
    }
    const cs = [...new Set(cuts)].sort((x, y) => x - y);
    for (let i = 0; i + 1 < cs.length; i++) sections.push({ k, u0: cs[i], u1: cs[i + 1] });
  });
  const gk = (sc, w) => row(sc.k, sc.u0 + (sc.u1 - sc.u0) * w);
  const rounded = sc => gk(sc, 0.5).r > 0;

  // ── Annahmen prüfen: Deckel im Eingang eben, Radius in Breite und Höhe ──
  for (const sc of sections) for (let i = 0; i <= 40; i++) {
    const rw = gk(sc, i / 40);
    if (rw.lAx < rw.r - 1e-12) throw new Error(`Morph: Eckradius ${rw.r.toFixed(3)} größer als die halbe Breite (${rw.lAx.toFixed(3)} entlang der Zeile)`);
    if (rw.H < rw.r - 1e-12) throw new Error(`Morph: Eckradius ${rw.r.toFixed(3)} größer als die halbe Höhe ${rw.H.toFixed(3)}`);
    if (sc.k !== kStraight) for (let j = 0; j <= 20; j++) {
      const [x, z] = rowPoint(rw.P, rw.kappa, rw.lAx * j / 20);
      if (wOf(x, z) > flatEnd + 1e-9) throw new Error(`Morph: Deckel im Eingang nicht eben (w ${wOf(x, z).toFixed(3)} > ${flatEnd.toFixed(3)})`);
    }
  }

  const strips = [
    (rw, v) => [rw.P[0], v * (rw.H - rw.r), rw.P[1]],                                                                  // Seite
    (rw, v) => { const th = v * Math.PI / 2; return pt(rw, rw.r * (1 - Math.cos(th)), rw.H - rw.r + rw.r * Math.sin(th)); },  // Rundung
    (rw, v) => pt(rw, rw.r + v * (rw.lAx - rw.r), rw.H),                                                              // Deckel
  ];
  const Fs = strips.map(F => sections.map(sc => (w, v) => F(gk(sc, w), v)));
  return { Fs, sections, rounded, gk, strips, pieces, zF, arcR: s.arcR, rt, kappaOf, deck, wOf, L, sSeam, rhoS };
}

/**
 * Luftvolumen des Radialhorns mit rundem Throat, App-Koordinaten.
 * @returns {{ body, log }}
 */
export function buildRadialMorph(kit, d) {
  const { oc } = kit, S = createSurfaces(kit), p = morphPlan(d), { sections } = p;
  const grid = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1], vgrid = [0, 0.25, 0.5, 0.75, 1];
  const fit = S.fitPatches(p.Fs, sections.map(() => grid), p.Fs.map(() => vgrid), EPS_FORM);
  const [SS, RR, DK] = fit.surfaces;
  const sh = sf => sf.get ? sf.get() : sf;
  const isoU = (sf, u) => new oc.BRepBuilderAPI_MakeEdge(sh(sf).UIso(u)).Edge();
  const nonDeg = e => { const ad = new oc.BRepAdaptor_Curve(e), a = ad.Value(ad.FirstParameter()), m = ad.Value((ad.FirstParameter() + ad.LastParameter()) / 2), b = ad.Value(ad.LastParameter()); return a.Distance(m) + m.Distance(b) > 1e-9; };
  const quarter = [];
  sections.forEach((sc, m) => {
    quarter.push(S.faceOfSurface(SS[m]));
    if (p.rounded(sc)) quarter.push(S.faceOfSurface(RR[m]));
    quarter.push(S.faceOfSurface(DK[m]));
  });
  // Throat-Kappe z = 0: der Rand ist allein der Kreis aus den vier Vierteln der Rundung (Seite und Deckel sind dort Punkte)
  const throatEdges = [isoU(SS[0], 0), isoU(RR[0], 0), isoU(DK[0], 0)].filter(nonDeg);
  if (throatEdges.length !== 1) throw new Error(`Morph: Throat-Rand aus ${throatEdges.length} Kurven statt dem Viertelkreis`);
  // Mund: Regelfläche (mouthFace)
  const last = sections.length - 1, rEnd = p.gk(sections[last], 1);
  if (rEnd.r > 0) throw new Error("Morph: Rundung reicht bis zum Mund (Mundverrundung)");
  const faces = [...quarter.flatMap(f => S.fourQuarters(f)), S.capOf(throatEdges.flatMap(e => S.fourQuarters(e)))];
  faces.push(...S.fourQuarters(mouthFace(kit, S, rEnd.H, isoU(DK[last], 1))));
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
