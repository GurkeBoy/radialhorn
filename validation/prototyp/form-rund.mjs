/**
 * Bauform rund: Meridian aus der Traktrix-Wand (wand-traktrix.mjs), Wand als 2D-Streifen zwischen Profil und Versatz um t, Mundabschluss
 * nach rim.js bzw. Mundflansch (Platte, Bohrungen mit Senkung), um die Hornachse gedreht. Formelprüfung: waagerechte Strahlen gegen
 * Profil und Hüllkurve, Mundprüfung entlang der Wand. Aufruf: node validation/prototyp/lauf.mjs rund
 */
import { traktrixPoints, clothoidPoints } from "../../src/horn-math.js";
import { oc, segment, faceOf, polygon, cut, common, revolve, withMouthFlange, volumeOf, offsetStrip, envelope, densLine, along, hits, mouthCheck } from "./kern.mjs";
import { wallEdges, LS_APP, mouthEdgeOuter, outerParallelStart } from "./wand-traktrix.mjs";

export const CASES = [
  { name: "rund-rand", p: { hornShape: "round", showWandstaerke: true } },
  { name: "rund-mundflansch", p: { hornShape: "round", showWandstaerke: true, mouthFlangeOn: true } },
  // Prüfstein aus Schritt 2 (KNOWN "rund-mundflansch"): ohne gerade Wand, mit Mundflansch – heute Schale mit doppelten Flächen
  { name: "pruefstein-rund-mundflansch", p: { hornShape: "round", L: 100, Lt: 100, showWandstaerke: true, mouthFlangeOn: true } },
  // Übergang Traktrix → Gerade an den Rändern des Reglers (Klothoide 1 … 150 mm, Bogen) und mit Wand dicker als der kleinste
  // Krümmungsradius (Klothoide 1: R 28,9 mm, Bogen 30 mm, Traktrix-Ende 27,4 mm bei t = 60): dort faltet sich der äußere Versatz
  { name: "rund-klothoide-1", p: { hornShape: "round", showWandstaerke: true, clothoidOn: true, clothoidLength: 1 } },
  { name: "rund-klothoide-150", p: { hornShape: "round", showWandstaerke: true, clothoidOn: true, clothoidLength: 150 } },
  { name: "rund-bogen-200", p: { hornShape: "round", showWandstaerke: true, arcOn: true, arcRadius: 200 } },
  { name: "rund-klothoide-1-wand60", p: { hornShape: "round", showWandstaerke: true, wandstaerke: 60, clothoidOn: true, clothoidLength: 1 } },
  // Mundabschluss (rim.js): „Mundebene“ ist beim runden Horn dasselbe wie senkrecht zur Wand; Winkel 30° (Standard) und 80° (größter Wert)
  { name: "rund-mund-winkel-30", p: { hornShape: "round", showWandstaerke: true, rimMode: "angle", rimAngle: 30 } },
  { name: "rund-mund-winkel-80-wand60", p: { hornShape: "round", showWandstaerke: true, wandstaerke: 60, rimMode: "angle", rimAngle: 80 } },
  // gerade Wand (292 mm) kürzer als t·tan β (340 mm): die App setzt die Außenkante auf den Beginn S der äußeren Geraden
  // Gegenprobe zu …-auf-s: derselbe Entwurf mit senkrechtem Abschluss (Abweichung zum alten Weg ohne Einfluss des Mundes)
  { name: "rund-lt400-wand60", p: { hornShape: "round", showWandstaerke: true, wandstaerke: 60, Lt: 400 } },
  { name: "rund-mund-winkel-80-auf-s", p: { hornShape: "round", showWandstaerke: true, wandstaerke: 60, Lt: 400, rimMode: "angle", rimAngle: 80 } },
  { name: "rund-bogen-30-wand60", p: { hornShape: "round", showWandstaerke: true, wandstaerke: 60, arcOn: true, arcRadius: 30 } },
];


export function build(d) {
  const { s, rt, wall: t } = d;
  const log = {};
  const { wall: edges, forms, M, dir, nrm } = wallEdges(s, rt, log);
  // Reichweite der Hilfskörper aus der Größe des Entwurfs; B für „unendlich“ große Halbebenen
  const size = Math.hypot(M[0], M[1]) + t + (d.mouthFlange ? Math.hypot(d.mouthFlange.halfW, d.mouthFlange.halfH) : 0);
  const E = size, B = 10 * size;
  const Mx = [M[0] + E * dir[0], M[1] + E * dir[1]];

  // Luftquerschnitt: Achse – Throat – Profil – über den Mund hinaus verlängert
  const airEdges = [segment([0, -size], [rt, -size]), segment([rt, -size], [rt, 0]), ...edges, segment(M, Mx), segment(Mx, [0, Mx[1]]), segment([0, Mx[1]], [0, -size])];
  const air2d = faceOf(airEdges);
  // Wand: Streifen zwischen Profil und seinem Versatz um t nach außen (Punkt + t·Normale), über den Mund hinaus verlängert, ab z = 0.
  // Das Profil läuft vom Throat weg, rechts davon ist außen. Am Throat neigt sich die Wand nach außen: z = 0 schneidet das Band ab.
  log.versatz = [];
  const profileWire = [...edges, segment(M, Mx)], profileForms = [...forms, null];
  const info = {};
  let shell2d = common(offsetStrip(profileWire, 0, t, log.versatz, new Set(), profileForms, info), polygon([[-B, 0], [B, 0], [B, B], [-B, B]]));
  // Beginn der äußeren Geraden: Versatz der geraden Wand (Kante edges.length − 1), bei Faltung die Ecke; ohne gerade Wand die Verlängerung
  const S = info.outer.startOf(s.Ls > LS_APP ? edges.length - 1 : edges.length) ?? info.outer.startOf(edges.length);
  const mf = d.mouthFlange;
  if (mf) {
    // Wand endet in der Mundebene; die Platte überlappt sie auf ganzer Dicke (Durchdringung statt Berührung)
    shell2d = common(shell2d, polygon([[-B, -B], [B, -B], [B, mf.z1], [-B, mf.z1]]));
  } else {
    // Mundabschluss (rim.js): Stirnfläche von der Mundkante M zur Außenkante E – senkrecht zur Wand (Standard, auch „Mundebene“: beim runden
    // Horn steht die Kappe senkrecht zur Wand) oder unter dem Winkel β nach hinten gekippt; E vor dem Beginn S der äußeren Geraden wird S (wie die App)
    const E = mouthEdgeOuter(s, M, S, t), len = Math.hypot(E[0] - M[0], E[1] - M[1]), D = [(E[0] - M[0]) / len, (E[1] - M[1]) / len];
    log.mundabschluss = { winkelGegenWandGrad: Math.atan2(D[0] * dir[0] + D[1] * dir[1], D[0] * nrm[0] + D[1] * nrm[1]) * -180 / Math.PI, aufS: E.isS ?? false };
    // Weg kommt nur das Stück der Wand jenseits der Strecke M → E: Viereck zwischen Innen- und Außenparallele, über den Mund hinaus, seitlich
    // (−Normale innen in die Luft, +Normale außen) um t verbreitert. Eine Halbebene durch M und E schnitte die Wand ein zweites Mal, wo
    // sie sich vor der Geraden krümmt (gemessen: Lₜ 400, Winkel 80° – alles unter z ≈ 258 mm war weg).
    const q = (P, u, v) => [P[0] + u * nrm[0] + v * dir[0], P[1] + u * nrm[1] + v * dir[1]];
    shell2d = cut(shell2d, polygon([q(M, -t, 0), M, E, q(E, t, 0), q(E, t, B), q(M, -t, B)]));
  }
  let body = revolve(shell2d);
  if (mf) body = withMouthFlange(body, mf, revolve(air2d), B);
  // Kein ShapeUpgrade_UnifySameDomain: im Mundflansch-Fall war das Ergebnis im Speicher gültig, aus dem STEP zurückgelesen
  // aber ungültig (2,5 statt 98,9 Mio. mm³) – deshalb liest das Skript jeden STEP zurück und prüft ihn
  return { body, log, geo: { profileWire, profileForms, air2d, shell2d, M, dir, nrm, B, size } };
}


/**
 * Prüfung gegen die Formel, unabhängig vom Aufbau: waagerechte Strahlen von der Hornachse nach außen (in x- und y-Richtung). Innen muss
 * die Wand auf dem Profil liegen, außen auf der Hüllkurve aller Kreise vom Radius t um das Profil (Definition der Wandstärke).
 */
export function roundFormulaCheck(d, body) {
  const { s, rt, wall: t } = d, N = 20000;
  const wallPts = [[rt, -2 * t], ...traktrixPoints(s, N), ...clothoidPoints(s, N).slice(1)];
  const T = wallPts.at(-1), straight = s.Ls > LS_APP, M = straight ? [s.xMouth, s.zMouth] : T, a = s.alpha2;
  if (straight) wallPts.push(...densLine(T, M));
  wallPts.push(...densLine(M, [M[0] + 2 * t * Math.sin(a), M[1] + 2 * t * Math.cos(a)]));
  const xIn = along(wallPts), xOut = envelope(wallPts, t);
  // waagerechte Strahlen nur, solange außen die Wand liegt: bis zur Außenkante E der Stirnfläche (rim.js) bzw. bis vor den Mundflansch
  const Tw = straight ? (clothoidPoints(s, 2).at(-1) ?? traktrixPoints(s, 2).at(-1) ?? [rt, 0]) : M, Sw = outerParallelStart(xOut, Tw, t, a);
  const zMax = Math.min(straight ? mouthEdgeOuter(s, M, Sw, t)[1] : M[1] - t, d.mouthFlange ? d.mouthFlange.z0 : Infinity) - 0.5, r = { strahlen: 0, innen: 0, aussen: 0, innenSenkrecht: 0, aussenSenkrecht: 0 };
  // Abstand senkrecht zur Wand = Abstand entlang des Strahls · |Normale·Strahl| = Δx / √(1 + (dx/dz)²); dort gilt das Genauigkeitsziel
  const cosOf = (f, z) => { const m = (f(z + 0.05) - f(z - 0.05)) / 0.1; return 1 / Math.hypot(1, m); };
  for (let i = 0; i <= 15; i++) {
    const z = 0.5 + (zMax - 0.5) * i / 15;
    for (const k of [0, 1]) {
      const segs = hits(body, [0, 0, z], k ? [0, 10000, z] : [10000, 0, z], k);
      if (segs.length !== 1) throw new Error(`Formelprüfung: Strahl bei z ${z.toFixed(1)} trifft ${segs.length} Wandstücke`);
      const di = Math.abs(segs[0][0] - xIn(z)), da = Math.abs(segs[0][1] - xOut(z));
      r.strahlen++; r.innen = Math.max(r.innen, di); r.aussen = Math.max(r.aussen, da);
      r.innenSenkrecht = Math.max(r.innenSenkrecht, di * cosOf(xIn, z)); r.aussenSenkrecht = Math.max(r.aussenSenkrecht, da * cosOf(xOut, z));
    }
  }
  if (!d.mouthFlange && straight) Object.assign(r, mouthCheck(body, M, Tw, mouthEdgeOuter(s, M, Sw, t), a, t, (q, phi) => [q[0] * Math.cos(phi), q[0] * Math.sin(phi), q[1]]));
  return r;
}


// ── Ausgaben für lauf.mjs ──

export const describe = (c, p, d) => `${c.name}: L ${p.L}, Lₜ ${p.Lt}, t ${d.wall} mm, Mundflansch ${d.mouthFlange ? "ja" : "nein"}`;
export const details = (d, { log }) => [`Profil: ${JSON.stringify(log, (k, v) => typeof v === "number" && !Number.isInteger(v) ? Number(v.toExponential(2)) : v)}`];
export function check(d, { body }) {
  const fc = roundFormulaCheck(d, body);
  return [`Formelprüfung ${fc.strahlen} Strahlen; größte Abweichung [mm] innen ${fc.innen.toExponential(1)}, außen ${fc.aussen.toExponential(1)} entlang der Strahlen; senkrecht zur Wand innen ${fc.innenSenkrecht.toExponential(1)}, außen ${fc.aussenSenkrecht.toExponential(1)}` + (fc.mundStrahlen ? `; Mund ${fc.mundStrahlen} Strahlen entlang der Wand: ${fc.mund.toExponential(1)} entlang, ${fc.mundSenkrecht.toExponential(1)} senkrecht zur Stirnfläche` : "; Mund nicht geprüft (Mundflansch oder keine gerade Wand)")];
}
export const slices = d => [-20, 0, 10, 20, 40, 80, 160, 320, 640, d.s.zMouth - 30, d.s.zMouth - 12, d.s.zMouth, d.s.zMouth + 50].filter(z => z <= d.s.zMouth + 50);
/** Mundflansch: Platte radial zerlegen (innen Öffnung und Wandansatz, Mitte Bohrungen, außen Umriss) – CAD: Y = Hornachse. */
export function compare(d, alt, neu) {
  if (!d.mouthFlange) return [];
  const { z0, z1, halfW } = d.mouthFlange, rM = d.s.xMouth, out = [];
  const cyl = r => new oc.BRepPrimAPI_MakeCylinder(new oc.gp_Ax2(new oc.gp_Pnt(0, z0 - 1, 0), new oc.gp_Dir(0, 1, 0)), r, z1 - z0 + 2).Shape();
  const plate = new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(-5000, z0, -5000), new oc.gp_Pnt(5000, z1, 5000)).Shape();
  let prevA = 0, prevN = 0;
  for (const r of [rM + 1, rM + d.wall + 1, halfW - 20, halfW * 2]) {
    const c = common(cyl(r), plate), va = volumeOf(common(alt, c)), vn = volumeOf(common(neu, c));
    out.push(`  Platte r < ${r.toFixed(1)}: alt ${(va - prevA).toFixed(1)}, neu ${(vn - prevN).toFixed(1)}, Δ ${(vn - va - prevN + prevA).toFixed(1)}`);
    prevA = va; prevN = vn;
  }
  return out;
}
