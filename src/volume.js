// Volumen des Horns aus den geschlossenen 3D-Netzen (dieselben wie 3D-Ansicht, STL und STEP):
// Summe der vorzeichenbehafteten Tetraeder zum Ursprung (Divergenzsatz). Läuft im Web Worker
// (volume.worker.js, useVolumes).
import { makeProfile } from "./horn-math.js";
import { triangulate } from "./horn-mesh.js";
import { buildAir, buildShell } from "./bodies.js";

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Volumen [mm³] eines geschlossenen, einheitlich nach außen orientierten Dreiecksnetzes [[a, b, c], …]. */
export function meshVolume(tris) {
  let V = 0;
  for (const [a, b, c] of tris) {
    const n = cross(b, c);
    V += (a[0] * n[0] + a[1] * n[1] + a[2] * n[2]) / 6;
  }
  return V;
}

/**
 * Rauminhalt [mm³] und Schwerpunkt [x, h, z] eines geschlossenen, einheitlich nach außen orientierten Netzes: Summe der
 * vorzeichenbehafteten Tetraeder zum Ursprung, jeder mit seinem Schwerpunkt (a + b + c)/4 gewichtet. Nullvolumen: Schwerpunkt null.
 */
export function meshMoments(tris) {
  let V = 0, mx = 0, my = 0, mz = 0;
  for (const [a, b, c] of tris) {
    const n = cross(b, c), v = (a[0] * n[0] + a[1] * n[1] + a[2] * n[2]) / 6;
    V += v;
    mx += v * (a[0] + b[0] + c[0]) / 4; my += v * (a[1] + b[1] + c[1]) / 4; mz += v * (a[2] + b[2] + c[2]) / 4;
  }
  return { volume: V, centroid: V ? [mx / V, my / V, mz / V] : null };
}

const momentsOf = geometry => meshMoments(geometry.surfaces.flatMap(triangulate));

/**
 * @param input  { s, rt, hMouth, curve, hypexT, fillet, morph, wall, flange, edgeR, vanes, wallRibs }
 * @returns {{ air: number, shell: number|null, outer: number|null, shellCentroid: number[]|null, wallRibs: object|null }}
 *   Rauminhalte in mm³; shell (Wandmaterial inkl. Flansch) und outer (Luft + Wand) nur bei wall > 0; Schwerpunkt der Schale
 *   [x, h, z] in mm (gleichmäßige Dichte; Rippen und Lamellen überlappen die Wand ein wenig, ihr Überlapp zählt im Moment doppelt).
 *   Einen Luftschwerpunkt gibt es nicht: ohne Wandstärke ist der Entwurf kein Bauteil, der Schwerpunkt wäre ohne Aussage.
 */
export function computeVolumes({ s, rt, hMouth, curve, hypexT, fillet, morph = null, wall, flange = null, edgeR = 0, vanes = null, wallRibs = null }) {
  const profile = makeProfile(s, rt, hMouth, curve, hypexT, fillet);
  const airBody = buildAir(s, rt, profile, fillet, morph, undefined, wall > 0 ? null : vanes);
  const airVolume = meshVolume(airBody.surfaces.filter(f => !f.vane).flatMap(triangulate));
  // ohne Wandstärke nehmen die Lamellen dem Luftkanal ebenfalls ihr Volumen (cavity)
  if (!(wall > 0)) return { air: airVolume - (airBody.vanes?.cavity ?? 0), shell: null, outer: null, shellCentroid: null, wallRibs: null };
  const geometry = buildShell(s, rt, profile, fillet, wall, flange, edgeR, morph, undefined, vanes, wallRibs);
  const shellMoments = momentsOf(geometry);
  // Rippen und Lamellen reichen in Platte bzw. Wand hinein; Lamellen nehmen dem Luftkanal ihr Volumen. Wandrippen und Zylinder liegen außen:
  // Außenkörper = Luft + Schale gilt mit ihnen nicht mehr als Hülle (sie stehen über), der Wert bleibt Luft + Werkstoff
  const shell = shellMoments.volume - (geometry.ribs?.overlap ?? 0) - (geometry.vanes?.overlap ?? 0) - (geometry.wallRibs?.overlap ?? 0);
  const air = airVolume - (geometry.vanes?.cavity ?? 0);
  return { air, shell, outer: air + shell, shellCentroid: shellMoments.centroid, wallRibs: geometry.wallRibs ?? null };
}
