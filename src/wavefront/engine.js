// Rechenkern der berechneten Wellenfronten (wavefront.worker.js): Geometrie rein → Flächenkurve S(x) und Abschluss am Mund.
import { hornColumns } from "./columns.js";
import { gridCurve } from "./laplace.js";

/**
 * @param geometry  { s, rt, hMouth, curve, hypexT, fillet, morph, wall?, driver? } (mm, wie für die Netze; columns.js)
 * @param mount     "baffle" (Schallwand, 2π) | "corner" (Raumecke, π; nur Radialhorn) | "free" (frei stehend, 4π)
 * @param options   an gridCurve (Zellgröße; für Tests gröber)
 * @returns {{ x: number[], S: number[], end: { radius, solidAngle } }}  SI, wie simulate es nimmt
 */
export function wavefrontCurve(geometry, mount = "baffle", options) {
  const horn = hornColumns(geometry, mount);
  const { x, S, radius } = gridCurve(horn, options);
  return { x, S, end: { radius, solidAngle: horn.solidAngle } };
}

/**
 * Wie wavefrontCurve, mit Fehlern als Ergebnis; die letzte Rechnung bleibt für denselben Schlüssel erhalten.
 * @returns run({ key, geometry, mount }) ⇒ { key, curve } oder { key, error }
 */
export function createWavefrontEngine(options) {
  let last = null;
  return function run({ key, geometry, mount }) {
    if (last?.key === key) return last;
    try {
      last = { key, curve: wavefrontCurve(geometry, mount, options) };
    } catch (error) {
      last = { key, error: String(error?.message ?? error) };
    }
    return last;
  };
}
