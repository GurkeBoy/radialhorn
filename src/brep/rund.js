/**
 * Runde Bauform aus den Formeln (STEP-Export „Formel statt Netz“; erprobt in validation/prototyp/form-rund.mjs): Meridian aus Traktrix,
 * Übergang (Klothoide oder Kreisbogen) und gerader Wand, Wand als 2D-Streifen zwischen Profil und seinem Versatz um t, Mundabschluss nach
 * rim.js bzw. Mundflansch, um die Hornachse gedreht. Ohne Wand das Luftvolumen mit der Mundkappe (Kugel um den Fokus) wie das Netz.
 *
 * Koordinaten wie die App: x Breite, h Höhe, z Hornachse (Throat bei z = 0); der Meridian liegt in der Ebene h = 0 (OpenCascade: y = 0).
 * Nicht abgedeckt (brepUncovered in export.js): Throat-Flansch, Rippen.
 */
import { hasTraktrix, clothoidPoints } from "../horn-math.js";
import { entrancePieces, LS_APP, EPS_FORM, mouthEdgeOuter } from "./formen.js";

/**
 * Wand im Meridian vom Throat zum Mund: Traktrix und Übergang als B-Spline auf EPS_FORM an der Formel, Tangenten aus der Konstruktion
 * (Übergang beginnt in der Richtung des Traktrix-Endes und endet in der Richtung der geraden Wand), gerade Wand exakt.
 * forms[i]: Formel der Kante i (null: Gerade). M: Mundkante innen.
 */
export function wallEdges(kit, s, rt, log) {
  const a = s.alpha2, dir = [Math.sin(a), Math.cos(a)], nrm = [Math.cos(a), -Math.sin(a)];
  const wall = [], forms = [];
  let T = [rt, 0];
  for (const p of hasTraktrix(s) ? entrancePieces(s) : []) {
    // Übergang: Endpunkt exakt der Beginn der geraden Wand (wie clothoidPoints in der App)
    const uebergang = p.name === "übergang", p1 = uebergang ? clothoidPoints(s, 2).at(-1) : p.P(1);
    const f = uebergang ? kit.fitForm(p, 0, 1, EPS_FORM, { p0: T, p1 }) : kit.fitForm(p, 0, 1);
    wall.push(f.edge); forms.push(p); log[p.name === "traktrix" ? "traktrix" : "uebergang"] = f.maxDev;
    T = p1;
  }
  const straight = s.Ls > LS_APP, M = straight ? [s.xMouth, s.zMouth] : T;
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
 * (Abweichung der Kurven gegen die Formel, Ecken des Versatzes). open (Mantelrippen bis an die Mundstirn, mantelrippen.js): Die Wand reicht
 * noch über die Stirn hinaus; meridian.cutMouth schneidet Wand und Rippen danach zusammen ab, so bleibt die Stirn eine Fläche.
 */
export function buildRound(kit, d, open = false) {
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
  const mf = d.mouthFlange, allEdges = [...edges, segment(M, Mx)], allForms = [...forms, null];
  const meridian = { edges: allEdges, forms: allForms, M, Ee: M, dir, rim: nrm, B, cutMouth: null };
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
    const l = Math.hypot(Ee[0] - M[0], Ee[1] - M[1]), rim = [(Ee[0] - M[0]) / l, (Ee[1] - M[1]) / l];
    Object.assign(meridian, { Ee, rim });
    if (open && Math.abs(rim[0] * dir[0] + rim[1] * dir[1]) < 1e-12) {   // Stirn senkrecht zur Wand; gekippt enden die Rippen davor (mantelrippen.js)
      const H = d.wallRibs.height + 10, on = (P, u) => [P[0] + u * rim[0], P[1] + u * rim[1]], a = on(M, -t), b = on(Ee, H / (rim[0] * nrm[0] + rim[1] * nrm[1]));   // bis über die Rippen
      shell2d = cut(shell2d, polygon([q(M, -t, 10), q(M, B, 10), q(M, B, B), q(M, -t, B)]));
      meridian.cutMouth = body => cut(body, revolve(polygon([a, b, q(b, 0, B), q(a, 0, B)])));
    } else shell2d = cut(shell2d, polygon([q(M, -t, 0), M, Ee, q(Ee, t, 0), q(Ee, t, B), q(M, -t, B)]));
  }
  // Kein ShapeUpgrade_UnifySameDomain: im Prototyp war das Ergebnis mit Mundflansch im Speicher gültig, zurückgelesen ungültig
  const turn = face => mf ? kit.withMouthFlange(revolve(face), mf, revolve(air2d), B) : revolve(face);
  const body = turn(shell2d);
  // air: Luft über Throat und Mund hinaus verlängert (Öffnung des Throat-Flanschs, flansch.js)
  // turned: Schale zusammen mit einer Platte außen herum (Querschnitt im Meridian, reicht bis zur Achse), als EIN Umriss gedreht: die
  // Halbebene z ≥ 0 ohne alles, was weder Schale noch Platte ist – zwischen beiden bleibt keine Naht. Von der Platte zählt nur das Stück
  // außerhalb der Schale; das im Kanal (es liegt an der Achse) fällt weg, sonst teilte sein Rand die Kanalwand.
  const turned = plate2d => {
    const half = polygon([[0, 0], [B, 0], [B, B], [0, B]]);
    const outside = kit.parts(cut(plate2d, shell2d), "TopAbs_FACE")
      .filter(f => !kit.parts(f, "TopAbs_VERTEX").some(v => Math.abs(kit.oc.BRep_Tool.Pnt(kit.oc.TopoDS.Vertex(v)).X()) < 1e-9));
    if (outside.length !== 1) throw new Error(`Throat-Flansch: Platte außerhalb der Schale aus ${outside.length} Stücken`);
    return turn(cut(half, cut(cut(half, shell2d), outside[0])));
  };
  return { body, log, air: () => revolve(air2d), turned, meridian };
}
