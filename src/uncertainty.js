// Unsicherheitsband des Frequenzgangs: wie weit die 1D-Rechnung bei anderen Hörnern von einer 3D-Wellenrechnung lag. Eine Erfahrung,
// keine Fehlergrenze für das eigene Horn und kein Vergleich mit einer Messung (Daten: uncertainty-data.js).
import { UNCERTAINTY, UNCERTAINTY_F } from "./uncertainty-data.js";

/**
 * Wann es kein Band gibt: mit Lamellen (nicht verglichen) und für π/2 (kein Vergleichsfall).
 * @returns null oder der Grund: "vanes" | "mouth"
 */
export const uncertaintyGap = ({ vanes, mouth }) => vanes ? "vanes" : mouth === "pi/2" ? "mouth" : null;

/**
 * @param computed  mit berechneten Wellenfronten gerechnet
 * @param f         Frequenzen [Hz]
 * @returns je Frequenz { most, worst } [dB] oder null außerhalb des verglichenen Bereichs
 */
export function uncertaintyBand(computed, f) {
  const data = UNCERTAINTY[computed ? "computed" : "assumed"], first = UNCERTAINTY_F[0], last = UNCERTAINTY_F.at(-1);
  return f.map(v => {
    if (v < first * 0.999 || v > last * 1.001) return null;
    let i = 1;
    while (i < UNCERTAINTY_F.length - 1 && UNCERTAINTY_F[i] < v) i++;
    const t = Math.max(0, Math.min(1, Math.log(v / UNCERTAINTY_F[i - 1]) / Math.log(UNCERTAINTY_F[i] / UNCERTAINTY_F[i - 1])));
    const at = values => values[i - 1] + t * (values[i] - values[i - 1]);
    return { most: at(data.most), worst: at(data.worst) };
  });
}
