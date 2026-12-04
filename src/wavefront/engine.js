// Rechenkern der berechneten Wellenfronten (wavefront.worker.js): Geometrie rein → Flächenkurve S(x) und Abschluss am Mund.
import { hornColumns } from "./columns.js";
import { gridCurve } from "./laplace.js";

/**
 * @param geometry  { s, rt, hMouth, curve, hypexT, fillet, morph } (mm, wie für die Netze)
 * @param corners   Raumecke (nur Radialhorn): Abstrahlung in π statt 2π
 * @param options   an gridCurve (Zellgröße; für Tests gröber)
 * @returns {{ x: number[], S: number[], end: { radius, solidAngle } }}  SI, wie simulate es nimmt
 */
export function wavefrontCurve(geometry, corners = false, options) {
  const horn = hornColumns(geometry, corners);
  const { x, S, radius } = gridCurve(horn, options);
  return { x, S, end: { radius, solidAngle: horn.solidAngle } };
}

/**
 * Wie wavefrontCurve, mit Fehlern als Ergebnis; die letzte Rechnung bleibt für denselben Schlüssel erhalten.
 * @returns run({ key, geometry, corners }) ⇒ { key, curve } oder { key, error }
 */
export function createWavefrontEngine(options) {
  let last = null;
  return function run({ key, geometry, corners }) {
    if (last?.key === key) return last;
    try {
      last = { key, curve: wavefrontCurve(geometry, corners, options) };
    } catch (error) {
      last = { key, error: String(error?.message ?? error) };
    }
    return last;
  };
}
