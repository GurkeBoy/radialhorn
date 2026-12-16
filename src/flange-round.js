/**
 * Randverrundung der Throat-Flanschplatte (aus horn-mesh.js herausgelöst, damit auch der STEP-Bau aus den Formeln – brep/, im Worker ohne
 * Netzcode – dieselbe Begrenzung nimmt).
 */

const ROUND_GAP = 0.3;   // so viel Platz bleibt neben einer Verrundung zu Schale, Rand und Nachbarn [mm]

/**
 * Wirksamer Verrundungsradius des Außenrands der Flanschplatte auf der Hornseite (rim; die Bohrungen
 * bleiben scharfkantig). Der gewünschte Radius flange.round wird begrenzt, damit die Verrundung
 * nicht in die Schale, über die Dicke oder in die Bohrungen reicht.
 * @param flange     aufgelöster Flansch (flangeLayout)
 * @param nRim       Ecken des Flanschrands (res.flange)
 */
export function flangeRounds(flange, nRim) {
  const want = flange.round ?? 0;
  if (!(want > 0)) return { rim: 0 };
  const R = flange.diameter / 2, rh = flange.holes.diameter / 2, cosN = Math.cos(Math.PI / nRim);
  const loop = flange.loop, cs = flange.centers;
  const maxLoop = Math.max(...loop.map(([x, h]) => Math.hypot(x, h)));
  const rim = Math.min(want, 0.9 * flange.thickness, R - (maxLoop + ROUND_GAP) / cosN,
    ...cs.map(c => R - Math.hypot(...c) - rh - ROUND_GAP));
  return { rim: rim < 0.05 ? 0 : rim };
}
