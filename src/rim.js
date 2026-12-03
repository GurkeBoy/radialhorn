/**
 * Mundabschluss der Wand (Radialhorn, rundes Horn): wie die Stirnfläche der Schale am Mund steht.
 * Bezug ist die **Mundfläche** (beim Radialhorn der Mundbogen um den Fokus, beim runden Horn die Kappe): sie steht senkrecht zur Wand, die
 * Stirnfläche geht also von der Mundkante in Richtung der Mundfläche nach außen (senkrecht zur Wand, Standard). Der Winkel β kippt die
 * Außenkante von dort aus nach hinten (zum Throat): 0° = senkrecht zur Wand, positive Werte fasen die Außenkante. "plane" gilt hier wie
 * "wall" (Mundfläche und Wand stehen senkrecht aufeinander). Die ovale Form hat einen ebenen Mund: dort ist die Mundebene z = L der Bezug,
 * ihr Mundabschluss wird in oval-mesh.js gerechnet.
 * In der Schnittebene (Draufsicht bzw. Meridian) geht die Stirnfläche von der Mundkante M in der Richtung D = (cos δ, −sin δ) [x, z] mit
 * δ = α + β (α: Wandwinkel gegen die Achse) bis zur Außenparallelen der Wand. Rein funktional.
 */

export const RIM_MODES = ["plane", "wall", "angle"];
export const RIM_ANGLE_MAX = 80 * Math.PI / 180;

/**
 * Richtung δ der Stirnfläche gegen die Ebene z = const [rad] bei Wandwinkel alpha gegen die Achse; rim = { mode, angle [rad] } oder null
 * (= senkrecht zur Wand: δ = α). Der Winkel β ∈ [0°, 80°] kippt die Außenkante von der Mundfläche aus nach hinten: δ = α + β.
 */
export const rimDelta = (rim, alpha) => rim && rim.mode === "angle"
  ? alpha + Math.min(RIM_ANGLE_MAX, Math.max(0, rim.angle ?? 0))
  : alpha;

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

/** Außenkontur [[x, z]] bei z = zEnd abschneiden; endet sie davor, wird sie in Richtung der geraden Wand (Winkel alpha) dorthin verlängert. */
export function clipAt(points, zEnd, alpha) {
  const i = points.findIndex(p => p[1] >= zEnd - 1e-9);
  if (i < 0) {
    const [x, z] = points[points.length - 1];
    return [...points, [x + (zEnd - z) * Math.tan(alpha), zEnd]];
  }
  if (i === 0) return [[points[0][0], zEnd]];
  const [x0, z0] = points[i - 1], [x1, z1] = points[i];
  const end = [x0 + (x1 - x0) * (zEnd - z0) / (z1 - z0), zEnd];
  const head = points.slice(0, i);
  return Math.hypot(end[0] - x0, end[1] - z0) > 1e-3 ? [...head, end] : [...head.slice(0, -1), end];
}

const BEHIND = 5;   // so viel Horn bleibt zwischen Throat bzw. Throat-Flansch und Mundflansch [mm]

/** Dicke der Mundflansch-Platte (mouth-flange.js), begrenzt auf den Platz zwischen zStart (Throat bzw. Throat-Flansch) und Mund. */
export const mouthFlangeThickness = (spec, zMouth, zStart = 0) => Math.max(1, Math.min(spec.thickness, zMouth - zStart - BEHIND));
