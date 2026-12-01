/**
 * 3D-Körper der ovalen Bauform als Flächengitter: Luftvolumen. Koordinaten wie horn-mesh.js: [X, Y, Z] = [x, h, z] in mm, Z = Hornachse,
 * Throat in der Ebene z = 0, ebene Mundfläche bei z = L. Die Wand ist wie beim runden Horn in vier Viertel um die Achse geteilt (je ein
 * Gitter Zeilen entlang der Achse × Spalten um die Achse): so enthält keine Fläche ihre eigene Naht, das STEP-B-Rep bleibt einfach.
 * Jede Zeile ist eine Ellipse (a(z)·cos φ, b(z)·sin φ); Throat-Scheibe und Mundscheibe schließen den Körper (Fächer).
 * Schale und Flansch gibt es für die ovale Form noch nicht.
 */
import { curvesOf } from "./oval.js";
import { resOf, DEFAULT_RES } from "./horn-mesh.js";

/** Winkel der Spalten um die Achse: steps Schritte je Viertel (q = 0 … 3), von 0 bis 2π. */
const quadrantAngles = (q, steps) => Array.from({ length: steps + 1 }, (_, j) => Math.PI / 2 * (q * steps + j) / steps);

/** Außenrichtung weg von der Achse (Wandflächen). */
const radialOut = ([x, h]) => { const r = Math.hypot(x, h) || 1; return [x / r, h / r, 0]; };

/** Lagen z der Zeilen: dichter am Hals, wo die Kurven am stärksten gekrümmt sind. */
export const ovalStations = (L, n) => Array.from({ length: n + 1 }, (_, i) => L * (i / n) ** 1.6);

/** Fächer von der Mitte zu einem Ring (geschlossen), nach außen (Richtung) orientiert. */
const disc = (centre, ringPoints) => ringPoints.map((p, i) => [centre, p, ringPoints[(i + 1) % ringPoints.length]]);

/**
 * Luftvolumen der ovalen Form als geschlossener Körper (Wand, Throat-Scheibe, Mundscheibe).
 * @returns {{ surfaces: object[], throatLoop: number[][] }}  throatLoop: geschlossener Randzug am Throat [x, h, z]
 */
export function buildOvalHornGeometry(s, rt, res = DEFAULT_RES) {
  const { round: steps, axial } = resOf(res);
  const { h: ch, v: cv } = curvesOf(s);
  const zs = ovalStations(s.L, 3 * axial);
  const rows = zs.map(z => ({ z, a: ch.r(z), b: cv.r(z) }));
  const ellipse = ({ z, a, b }, angles) => angles.map(phi => [a * Math.cos(phi), b * Math.sin(phi), z]);
  const ringOf = row => [0, 1, 2, 3].flatMap(q => ellipse(row, quadrantAngles(q, steps).slice(0, -1)));

  const surfaces = [0, 1, 2, 3].map(q => {
    const angles = quadrantAngles(q, steps);
    return { name: `ovalWallQ${q}`, section: "linear", grid: rows.map(row => ellipse(row, angles)), outward: radialOut };
  });
  const throatRing = ringOf(rows[0]), mouthRing = ringOf(rows[rows.length - 1]);
  surfaces.push(
    { name: "capThroat", section: "cap", triangles: disc([0, 0, 0], throatRing), outward: () => [0, 0, -1] },
    { name: "capMouth", section: "cap", triangles: disc([0, 0, s.L], mouthRing), outward: () => [0, 0, 1] },
  );
  return { surfaces, throatLoop: [...throatRing, throatRing[0]] };
}
