/**
 * Mundabschluss der Wand (Radialhorn, rundes Horn): wie die Stirnfläche der Schale am Mund steht.
 *   "wall"  – im rechten Winkel zur Wand (Standard; die Außenkante liegt genau t von der Innenkante),
 *   "plane" – in der Mundebene (senkrecht zur Hornachse, δ = 0°),
 *   "angle" – unter dem Winkel δ zur Mundebene (0° … 80°, positiv kippt die Außenkante nach hinten).
 * In der Schnittebene (Draufsicht bzw. Meridian) geht die Stirnfläche von der Mundkante M in der Richtung D = (cos δ, −sin δ) [x, z] bis zur
 * Außenparallelen der Wand. Rein funktional; die ovale Form rechnet ihren Mundabschluss in oval-mesh.js (dort ist die Wand eine Fläche).
 */

export const RIM_MODES = ["plane", "wall", "angle"];
export const RIM_ANGLE_MAX = 80 * Math.PI / 180;

/** Winkel δ der Stirnfläche zur Mundebene [rad] bei Wandwinkel alpha gegen die Achse; rim = { mode, angle [rad] } oder null (= "wall"). */
export const rimDelta = (rim, alpha) => !rim || rim.mode === "wall" ? alpha
  : rim.mode === "plane" ? 0
    : Math.min(RIM_ANGLE_MAX, Math.max(0, rim.angle ?? 0));

/**
 * Außenkante der Stirnfläche [x, z]: Schnitt des Strahls von M unter δ mit der Außenparallelen der Wand (Abstand t, Richtung (sin α, cos α)
 * durch E_wall = M + t·(cos α, −sin α)). Sie liegt um s·sin(α − δ) vor (δ < α) bzw. hinter (δ > α) E_wall mit s = t/cos(δ − α); die
 * Außenparallele gibt es nur ab ihrem Beginn S (Beginn der geraden Wand): wäre die Kante dahinter, ist sie S.
 * @param M      Mundkante innen [x, z]
 * @param alpha  Wandwinkel gegen die Achse [rad]
 * @param S      Beginn der Außenparallelen [x, z] (davor krümmt sich die Außenkontur) oder null
 */
export function rimEnd(M, alpha, t, delta, S = null) {
  const wallEnd = [M[0] + t * Math.cos(alpha), M[1] - t * Math.sin(alpha)];
  if (Math.abs(delta - alpha) < 1e-12) return wallEnd;
  const s = t / Math.max(Math.cos(delta - alpha), 1e-3);
  const E = [M[0] + s * Math.cos(delta), M[1] - s * Math.sin(delta)];
  if (S) {
    const back = (wallEnd[0] - S[0]) * Math.sin(alpha) + (wallEnd[1] - S[1]) * Math.cos(alpha);   // verfügbare Länge der Außenparallelen hinter E_wall
    const along = (E[0] - wallEnd[0]) * Math.sin(alpha) + (E[1] - wallEnd[1]) * Math.cos(alpha);
    if (along < -back) return [...S];
  }
  return E;
}
