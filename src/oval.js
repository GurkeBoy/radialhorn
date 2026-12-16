/**
 * Ovale Bauform: Querschnitt = Ellipse mit den Halbachsen a(z) (horizontales Profil) und b(z) (vertikales Profil), beide aus den
 * Profilkurven (profiles.js) vom runden Treiberausgang (a = b = rt bei z = 0) bis zur ebenen Mundfläche bei z = L.
 * Das runde Horn ist der Sonderfall a = b. Reine Rechnung (ohne Netze: oval-mesh.js); die Lösung s ist klonbar (Daten, keine
 * Funktionen), die Kurven baut curvesOf daraus nach.
 *
 * Rechteckige Bauform (s.box = { r }): dieselben beiden Profile, der Querschnitt ist aber ein Rechteck 2a × 2b (das horizontale Profil nach
 * oben/unten, das vertikale zur Seite extrudiert) mit gerundeten Ecken. Der Eckradius läuft linear über die Länge vom Treiberkreis (rt, am
 * Throat a = b = r = rt) auf den Radius am Mund und ist nirgends größer als die kleinere Halbachse (boxRadius); hinter dem Mund mit der Tangente verlängert. s.oval bleibt dabei gesetzt:
 * alles, was nur an den beiden Profilen hängt, gilt für beide Formen.
 *
 * Fläche der Wellenfront (1D-Modell): die Wellenfront steht senkrecht zur Wand und ist näherungsweise eine Kugelkappe. Für a = b
 * ist sie das genau (Kappenfläche des runden Horns, 2π·R²(1 − cos θ) mit R = r/sin θ); mit verschiedenen Achsen werden r = √(a·b)
 * und der Wandwinkel θ = √(θa·θb) genommen: A = π·a·b·2/(1 + cos θ), ihre Lage auf der Achse z + r·tan(θ/2). Das ist eine Näherung
 * (die echte Wellenfront eines elliptischen Horns ist keine Kugelkappe); sie stimmt beim runden Horn und im Grenzfall kleiner
 * Winkel (A → π·a·b).
 */
import { makeCurve } from "./profiles.js";
import { RIM_MODES } from "./rim.js";

const D2R = Math.PI / 180;

/** Mundabschluss der Schale: Stirnfläche in der Mundebene, senkrecht zur Wand oder unter einem Winkel zur Mundebene. */
export const OVAL_RIM_MODES = RIM_MODES;

/** Spezifikation einer Achse für makeCurve aus den Entwurfswerten: volle Mundmaße und ganze Winkel (wie in der Oberfläche) → Halbmaße. */
export const ovalAxisSpec = ({ family, mouth, angle, Lt, T }) => ({ family, rm: mouth / 2, angle: angle / 2 * D2R, Lt, T });

/**
 * Lösung der ovalen Form.
 * @param spec  { rt, L, h, v, rim? } – h, v: Achsen-Spezifikationen (ovalAxisSpec); rim { mode, angle [rad] }: Mundabschluss der Schale (nur Schale)
 * @returns {{ s: object | null, problems: { axis: "h" | "v", reason: string, minLength?: number }[] }}
 */
export function ovalSolution({ rt, L, h, v, rim = { mode: "plane", angle: 0 }, box = null }) {
  const curves = { h: makeCurve({ ...h, rt, L }), v: makeCurve({ ...v, rt, L }) };
  const problems = ["h", "v"].filter(k => !curves[k].ok).map(k => ({ axis: k, reason: curves[k].reason, minLength: curves[k].minLength }));
  if (problems.length) return { s: null, problems };
  const s = {
    oval: true, rt, L, h, v, rim,
    // Felder, die allgemeine Verbraucher (Kennwerte, Exporte, Namen) von s lesen
    Lt: 0, zMouth: L, zApex: L, hatTipZ: 0,
    xMouth: curves.h.rm, yMouth: curves.v.rm,
    openingAngle: Math.round(2 * curves.h.mouthAngle / D2R * 10) / 10,
    throatAngleH: curves.h.throatAngle, throatAngleV: curves.v.throatAngle,
    mouthAngleH: curves.h.mouthAngle, mouthAngleV: curves.v.mouthAngle,
  };
  // rechteckig: Eckradius am Mund, höchstens die kleinere halbe Mundweite. dr: seine Steigung am Mund, von innen (boxRadius): die Rampe,
  // außer sie liegt knapp vor dem Mund über der kleineren Halbachse – dann die Steigung dieser Halbachse. Das ist genau dann, wenn der
  // Radius am Mund auf die Halbachse begrenzt ist und die Halbachse dort steiler wächst als die Rampe; bei gleichen Halbachsen gilt die
  // steilere (sie ist knapp vor dem Mund die kleinere).
  if (box) {
    const m = Math.min(curves.h.rm, curves.v.rm), r = Math.max(0, Math.min(box.r, m)), ramp = (r - rt) / L;
    const dm = curves.h.rm < curves.v.rm ? curves.h.slope(L) : curves.v.rm < curves.h.rm ? curves.v.slope(L) : Math.max(curves.h.slope(L), curves.v.slope(L));
    s.box = { r, dr: r < m ? ramp : Math.max(ramp, dm) };
  }
  return { s, problems: [] };
}

// Kurven aus s nachbauen (s wird als Daten übertragen); wenige Einträge, Schlüssel = Spezifikation
const cache = new Map();
export function curvesOf(s) {
  const key = JSON.stringify([s.rt, s.L, s.h, s.v]);
  let c = cache.get(key);
  if (!c) {
    c = { h: makeCurve({ ...s.h, rt: s.rt, L: s.L }), v: makeCurve({ ...s.v, rt: s.rt, L: s.L }) };
    if (cache.size > 16) cache.clear();
    cache.set(key, c);
  }
  return c;
}

/**
 * Eckradius der rechteckigen Form an der Stelle z und seine Ableitung nach z. a, b, da, db: Halbachsen und Steigungen dort.
 * Vor dem Mund die Rampe vom Treiberkreis zum Radius am Mund, wo sie über der kleineren Halbachse läge, diese. Ab dem Mund (gedachte
 * Innenwand für die Außenwand und den Mundabschluss) mit der Tangente von innen verlängert wie a und b (s.box.r, s.box.dr), ebenfalls
 * höchstens die kleinere Halbachse. Am Mund selbst gilt so die Steigung von innen; früher entschied dort der Vergleich Rampe = Halbachse,
 * und beim größten Eckradius kam die Steigung der Rampe statt der Halbachse heraus.
 * @returns {[number, number]}
 */
export function boxRadius(s, z, a, b, da = 0, db = 0) {
  const slope = (s.box.r - s.rt) / s.L;
  const [ramp, dRamp] = z < s.L ? [s.rt + slope * z, slope] : [s.box.r + s.box.dr * (z - s.L), s.box.dr];
  if (ramp <= Math.min(a, b)) return [ramp, dRamp];
  return a < b ? [a, da] : [b, db];
}

/** Fläche des ebenen Querschnitts [mm²]: Ellipse bzw. Rechteck mit gerundeten Ecken. */
const sectionArea = (s, z, a, b) => s.box ? 4 * a * b - (4 - Math.PI) * boxRadius(s, z, a, b)[0] ** 2 : Math.PI * a * b;

/**
 * Wellenfront am Wandpunkt z (0 … L): Halbachsen a, b, Flächen-Wandwinkel θ, Fläche A [mm²] und Lage auf der Achse.
 * @returns {{ z: number, zAxis: number, a: number, b: number, theta: number, A: number }}
 */
export function ovalWavefront(s, z) {
  const { h, v } = curvesOf(s);
  const a = h.r(z), b = v.r(z);
  const theta = Math.sqrt(Math.atan(h.slope(z)) * Math.atan(v.slope(z)));
  const r = Math.sqrt(a * b);
  const cornerR = s.box ? boxRadius(s, z, a, b)[0] : 0;
  return { z, zAxis: z + r * Math.tan(theta / 2), a, b, theta, cornerR, A: sectionArea(s, z, a, b) * 2 / (1 + Math.cos(theta)) };
}

/**
 * Querschnittsfläche der Wellenfront entlang des Horns (wie crossSection, mit Ellipsen).
 * @returns {{z: number, A: number, B: number, part: string, zWall: number, cornerR: number, a: number, b: number, theta: number}[]}
 */
export function crossSectionOval(s, n = 100, zWallList = null) {
  const zWalls = zWallList ? [...zWallList] : Array.from({ length: n + 1 }, (_, i) => s.L * i / n);
  zWalls.sort((x, y) => x - y);
  const pts = zWalls.map(zWall => {
    const w = ovalWavefront(s, zWall);
    return { z: w.zAxis, A: w.A, B: 0, part: "linear", zWall, cornerR: w.cornerR, a: w.a, b: w.b, theta: w.theta };
  });
  return [{ ...pts[0], z: 0 }, ...pts];
}

/** Mundfläche [mm²]: Wellenfront am Mund (dieselbe Fläche wie am Ende von crossSectionOval und der Simulation). */
export const ovalMouthArea = s => ovalWavefront(s, s.L).A;
