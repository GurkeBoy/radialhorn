/**
 * Runde Bauform aus den Formeln (STEP-Export „Formel statt Netz“; erprobt in validation/prototyp/form-rund.mjs): Meridian aus Traktrix,
 * Übergang (Klothoide oder Kreisbogen) und gerader Wand, Wand als 2D-Streifen zwischen Profil und seinem Versatz um t, Mundabschluss nach
 * rim.js bzw. Mundflansch, um die Hornachse gedreht. Ohne Wand das Luftvolumen mit der Mundkappe (Kugel um den Fokus) wie das Netz.
 *
 * Koordinaten wie die App: x Breite, h Höhe, z Hornachse (Throat bei z = 0); der Meridian liegt in der Ebene h = 0 (OpenCascade: y = 0).
 * Nicht abgedeckt (roundCovered): Throat-Flansch, runder Throat, gerundete Kanten, Rippen, Lamellen.
 */
import { traktrixPoints, clothoidPoints } from "../horn-math.js";
import { traktrixForm, transitionForm, LS_APP, EPS_FORM, mouthEdgeOuter } from "./formen.js";

/**
 * Was am Entwurf (exportDesign) nicht aus den Formeln gebaut wird – leer: alles. Das Netz des runden Horns (bodies.js → round-mesh.js)
 * nimmt außer s, rt und t nur Throat-Flansch (mit Stützrippen) und Mantelrippen; runder Throat, Kanten, Übergang und Lamellen gibt es
 * beim runden Horn nicht.
 */
export function roundUncovered(d) {
  const why = [];
  if (!d.s?.round) why.push("form");
  if (d.flange) why.push("throatFlange");
  if (d.wallRibs) why.push("ribs");
  return why;
}

/**
 * Wand im Meridian vom Throat zum Mund: Traktrix und Übergang als B-Spline auf EPS_FORM an der Formel, Tangenten aus der Konstruktion
 * (Übergang beginnt in der Richtung des Traktrix-Endes und endet in der Richtung der geraden Wand), gerade Wand exakt.
 * forms[i]: Formel der Kante i (null: Gerade). M: Mundkante innen.
 */
export function wallEdges(kit, s, rt, log) {
  const a = s.alpha2, dir = [Math.sin(a), Math.cos(a)], nrm = [Math.cos(a), -Math.sin(a)];
  const wall = [], forms = [], tp = traktrixPoints(s, 400), kp = clothoidPoints(s, 400);
  if (tp.length) {
    const tf = traktrixForm(s), f = kit.fitForm(tf, 0, 1);
    wall.push(f.edge); forms.push(tf); log.traktrix = f.maxDev;
    if (kp.length) {
      // Übergang als Formel; Endpunkt exakt der Beginn der geraden Wand (wie clothoidPoints in der App)
      const cf = transitionForm(s.clothoid), g = kit.fitForm(cf, 0, 1, EPS_FORM, { p0: tp.at(-1), p1: kp.at(-1) });
      wall.push(g.edge); forms.push(cf); log.uebergang = g.maxDev;
    }
  }
  const T = [...tp, ...kp].at(-1) ?? [rt, 0], straight = s.Ls > LS_APP, M = straight ? [s.xMouth, s.zMouth] : T;
  if (straight) { wall.push(kit.segment(T, M)); forms.push(null); }
  return { wall, forms, M, T, dir, nrm };
}

/** Luftvolumen: Throat-Scheibe, Wand, Mundkappe (Kugel um den Fokus von der Mundkante bis zum Scheitel auf der Achse), gedreht. */
function buildRoundAir(kit, d, log) {
  const { s, rt } = d;
  const { wall, M } = wallEdges(kit, s, rt, log);
  const top = [0, s.zFocus + s.arcR], phiM = Math.atan2(M[0], M[1] - s.zFocus), mid = [s.arcR * Math.sin(phiM / 2), s.zFocus + s.arcR * Math.cos(phiM / 2)];
  const cap = kit.arcEdge(M, mid, top);
  return kit.revolve(kit.faceOfAny([kit.segment([0, 0], [rt, 0]), ...wall, cap, kit.segment(top, [0, 0])]));
}

/**
 * Körper des runden Horns in App-Koordinaten: mit Wand (d.wall > 0) die Schale, sonst das Luftvolumen. log: Kennzahlen des Aufbaus
 * (Abweichung der Kurven gegen die Formel, Ecken des Versatzes).
 */
export function buildRound(kit, d) {
  const { s, rt, wall: t } = d, log = {};
  if (!(t > 0)) return { body: buildRoundAir(kit, d, log), log };
  const { wall: edges, forms, M, dir, nrm } = wallEdges(kit, s, rt, log);
  // Reichweite der Hilfskörper aus der Größe des Entwurfs; B für „unendlich“ große Halbebenen
  const size = Math.hypot(M[0], M[1]) + t + (d.mouthFlange ? Math.hypot(d.mouthFlange.halfW, d.mouthFlange.halfH) : 0);
  const E = size, B = 10 * size, Mx = [M[0] + E * dir[0], M[1] + E * dir[1]];
  const { segment, polygon, faceOf, common, cut, revolve } = kit;
  // Luftquerschnitt (für den Mundflansch): Achse – Throat – Profil – über den Mund hinaus verlängert
  const air2d = faceOf([segment([0, -size], [rt, -size]), segment([rt, -size], [rt, 0]), ...edges, segment(M, Mx), segment(Mx, [0, Mx[1]]), segment([0, Mx[1]], [0, -size])]);
  // Wand: Streifen zwischen Profil und seinem Versatz um t nach außen, über den Mund hinaus verlängert, ab z = 0 (am Throat neigt
  // sich die Wand nach außen: z = 0 schneidet das Band ab)
  log.versatz = [];
  const info = {};
  let shell2d = common(kit.offsetStrip([...edges, segment(M, Mx)], 0, t, log.versatz, new Set(), [...forms, null], info), polygon([[-B, 0], [B, 0], [B, B], [-B, B]]));
  // Beginn S der äußeren Geraden: Versatz der geraden Wand, bei Faltung die Ecke; ohne gerade Wand die Verlängerung
  const S = info.outer.startOf(s.Ls > LS_APP ? edges.length - 1 : edges.length) ?? info.outer.startOf(edges.length);
  const mf = d.mouthFlange;
  if (mf) {
    // Wand endet in der Mundebene; die Platte überlappt sie auf ganzer Dicke (Durchdringung statt Berührung)
    shell2d = common(shell2d, polygon([[-B, -B], [B, -B], [B, mf.z1], [-B, mf.z1]]));
  } else {
    // Mundabschluss (rim.js): Stirnfläche von der Mundkante M zur Außenkante E – senkrecht zur Wand oder unter dem Winkel nach hinten
    // gekippt; E vor dem Beginn S der äußeren Geraden wird S (wie die App). Weg kommt nur das Stück der Wand jenseits der Strecke M → E:
    // Viereck zwischen Innen- und Außenparallele, über den Mund hinaus, seitlich um t verbreitert (eine Halbebene durch M und E schnitte
    // die Wand ein zweites Mal, wo sie sich vor der Geraden krümmt – gemessen im Prototyp: Lₜ 400, Winkel 80°)
    const Ee = mouthEdgeOuter(s, M, S, t), q = (P, u, v) => [P[0] + u * nrm[0] + v * dir[0], P[1] + u * nrm[1] + v * dir[1]];
    log.mundAufS = Ee.isS ?? false;
    shell2d = cut(shell2d, polygon([q(M, -t, 0), M, Ee, q(Ee, t, 0), q(Ee, t, B), q(M, -t, B)]));
  }
  let body = revolve(shell2d);
  // Kein ShapeUpgrade_UnifySameDomain: im Prototyp war das Ergebnis mit Mundflansch im Speicher gültig, zurückgelesen ungültig
  if (mf) body = kit.withMouthFlange(body, mf, revolve(air2d), B);
  return { body, log };
}
