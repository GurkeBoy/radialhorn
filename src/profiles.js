/**
 * Profilkurven: Halbmaß r(z) (Radius bzw. halbe Breite/Höhe) von der Treibermündung (z = 0, r = rt) bis zum Mund (z = L).
 * Rein funktional; gedacht für beide Achsen der ovalen Bauform (horizontal wie vertikal), eine Kurve je Achse.
 *
 * Familien (id → Eingaben):
 *   exponential      rm            r = rt·(rm/rt)^(z/L)
 *   hypex            rm, T         r = rt·(cosh(m·z/L) + T·sinh(m·z/L)), m so, dass r(L) = rm (T = 1: exponentiell; wie im Seitenriss)
 *   conic            rm | angle    gerade Wand (Konus)
 *   hyperbola        rm | angle    r² = rt² + (z·tan α)²: am Hals parallel zur Achse, später ein Kegel (Asymptote α) – Profil des
 *                                  Oblate-Spheroidal-Wellenleiters
 *   tractrix         rm            reine Traktrix bis zum Mundradius rm (Wand am Mund fast senkrecht zur Achse); r0 aus der Länge
 *   tractrixStraight angle, Lt     Traktrix, bis ihre Tangente den Winkel α erreicht (Länge Lt), dann gerade Wand unter α bis z = L
 *                                  – dieselbe Kurve wie das horizontale Profil des Radialhorns (ohne Klothoide)
 *
 * Traktrix: x = r0/cosh t, z = r0·(zN(tTh) − zN(t)) mit zN(t) = t − tanh t, cosh tTh = r0/rt; die Tangente schneidet die Achse nach r0.
 *
 * makeCurve liefert { ok, family, rt, L, rm, r(z), slope(z), throatAngle, mouthAngle, … }. Winkel sind Halbwinkel der Wand gegen die
 * Achse [rad]. Bei unlösbaren Vorgaben ok = false mit reason (und, wo es hilft, dem Grenzwert).
 */

export const PROFILE_FAMILIES = ["exponential", "hypex", "conic", "hyperbola", "tractrix", "tractrixStraight"];

/** Eingaben je Familie: "mouth" (Mundmaß rm), "angle" (Halbwinkel α), "T", "Lt". Familien mit Auswahl ("mouth|angle") nehmen eines von beiden. */
export const PROFILE_INPUTS = {
  exponential:      ["mouth"],
  hypex:            ["mouth", "T"],
  conic:            ["mouth|angle"],
  hyperbola:        ["mouth|angle"],
  tractrix:         ["mouth"],
  tractrixStraight: ["angle", "Lt"],
};

const zN = t => t - Math.tanh(t);

/** Umkehrung t ↦ zN(t) = t − tanh t (monoton steigend ab 0): Newton, mit Halbieren abgesichert. */
function invZN(c) {
  if (c <= 0) return 0;
  let lo = 0, hi = Math.max(1, c + 2), t = Math.cbrt(3 * c);
  for (let i = 0; i < 100; i++) {
    const g = zN(t) - c;
    if (Math.abs(g) < 1e-14 * Math.max(1, c)) break;
    g < 0 ? (lo = t) : (hi = t);
    const d = Math.tanh(t) ** 2;
    let next = d > 1e-12 ? t - g / d : (lo + hi) / 2;
    if (!(next > lo && next < hi)) next = (lo + hi) / 2;
    t = next;
  }
  return t;
}

/** Kleinste Länge der reinen Traktrix vom Hals rt zum Mundradius rm (Wand am Mund senkrecht zur Achse: r0 = rm). */
export const tractrixMinLength = (rt, rm) => rm > rt ? rm * zN(Math.acosh(rm / rt)) : 0;

/** Wurzel von f (monoton steigend) in [lo, ∞): hi wird verdoppelt, bis f(hi) ≥ 0, dann Halbieren. */
function solveIncreasing(f, lo) {
  let hi = Math.max(2 * lo, lo + 1);
  for (let i = 0; i < 80 && f(hi) < 0; i++) hi *= 2;
  for (let i = 0; i < 200 && hi - lo > 1e-12 * hi; i++) {
    const mid = (lo + hi) / 2;
    f(mid) < 0 ? (lo = mid) : (hi = mid);
  }
  return (lo + hi) / 2;
}

const finish = (c, rt, L) => ({
  ok: true, rt, L, ...c,
  rm: c.r(L),
  throatAngle: Math.atan(c.slope(0)),
  mouthAngle: Math.atan(c.slope(L)),
});
const fail = (family, reason, extra = {}) => ({ ok: false, family, reason, ...extra });

/**
 * @param spec  { family, rt, L, rm?, angle?, T?, Lt? } – rt [mm] Hals, L [mm] Länge bis zur Mundebene, rm Mundmaß [mm],
 *              angle Halbwinkel [rad], T Hypex-Parameter, Lt Länge der Traktrix [mm]
 */
export function makeCurve(spec) {
  const { family, rt, L } = spec;
  if (!(rt > 0) || !(L > 0)) return fail(family, "range");
  const cylinder = rm => Math.abs(rm - rt) < 1e-9 * rt;

  if (family === "conic" || family === "hyperbola") {
    let { rm, angle } = spec;
    if (rm === undefined && angle === undefined) return fail(family, "input");
    if (rm !== undefined && !(rm >= rt)) return fail(family, "mouth");
    if (angle !== undefined && !(angle >= 0 && angle < Math.PI / 2)) return fail(family, "angle");
    if (family === "conic") {
      const k = rm !== undefined ? (rm - rt) / L : Math.tan(angle);
      return finish({ family, r: z => rt + k * z, slope: () => k, params: { k } }, rt, L);
    }
    const k2 = rm !== undefined ? (rm * rm - rt * rt) / (L * L) : Math.tan(angle) ** 2;   // tan²α
    return finish({ family, r: z => Math.sqrt(rt * rt + k2 * z * z), slope: z => k2 * z / Math.sqrt(rt * rt + k2 * z * z), params: { tanAngle: Math.sqrt(k2) } }, rt, L);
  }

  if (family === "exponential") {
    const { rm } = spec;
    if (!(rm >= rt)) return fail(family, "mouth");
    const k = Math.log(rm / rt) / L;
    return finish({ family, r: z => rt * Math.exp(k * z), slope: z => rt * k * Math.exp(k * z), params: { k } }, rt, L);
  }

  if (family === "hypex") {
    const { rm, T } = spec;
    if (!(rm >= rt) || !(T >= 0)) return fail(family, T >= 0 ? "mouth" : "T");
    if (cylinder(rm)) return finish({ family, r: () => rt, slope: () => 0, params: { m: 0, T } }, rt, L);
    // (1 + T)·u² − 2ρ·u + (1 − T) = 0 mit u = e^m, ρ = rm/rt
    const rho = rm / rt;
    const u = (rho + Math.sqrt(rho * rho - (1 - T * T))) / (1 + T);
    const m = Math.log(u);
    return finish({
      family,
      r: z => rt * (Math.cosh(m * z / L) + T * Math.sinh(m * z / L)),
      slope: z => rt * m / L * (Math.sinh(m * z / L) + T * Math.cosh(m * z / L)),
      params: { m, T },
    }, rt, L);
  }

  if (family === "tractrix") {
    const { rm } = spec;
    if (!(rm >= rt)) return fail(family, "mouth");
    if (cylinder(rm)) return finish({ family, r: () => rt, slope: () => 0, params: { r0: Infinity } }, rt, L);
    const min = tractrixMinLength(rt, rm);
    if (L < min) return fail(family, "short", { minLength: min });
    const length = r0 => r0 * (zN(Math.acosh(r0 / rt)) - zN(Math.acosh(r0 / rm)));
    const r0 = L - min < 1e-9 * L ? rm : solveIncreasing(x => length(x) - L, rm);
    const tTh = Math.acosh(r0 / rt), zTh = zN(tTh);
    const tOf = z => invZN(zTh - z / r0);
    return finish({
      family,
      r: z => r0 / Math.cosh(tOf(Math.min(z, L))),
      slope: z => 1 / Math.sinh(Math.max(1e-9, tOf(Math.min(z, L)))),
      params: { r0 },
    }, rt, L);
  }

  if (family === "tractrixStraight") {
    const { angle, Lt } = spec;
    if (!(angle > 0 && angle < Math.PI / 2)) return fail(family, "angle");
    if (!(Lt >= 0)) return fail(family, "Lt");
    const tEnd = Math.asinh(1 / Math.tan(angle)), tan = Math.tan(angle);
    if (Lt < 1e-9) return finish({ family, r: z => rt + tan * z, slope: () => tan, params: { r0: rt / Math.sin(angle), Lt: 0, tan } }, rt, L);   // Gerade ab dem Hals
    const length = r0 => r0 * (zN(Math.acosh(r0 / rt)) - zN(tEnd));
    const r0 = solveIncreasing(x => length(x) - Lt, rt / Math.sin(angle));   // ab dort ist Lt ≥ 0 (Tangente am Hals = α)
    const tTh = Math.acosh(r0 / rt), zTh = zN(tTh), rEnd = r0 / Math.cosh(tEnd);
    const inTrak = z => z <= Lt;
    return finish({
      family,
      r: z => inTrak(z) ? r0 / Math.cosh(invZN(zTh - z / r0)) : rEnd + (z - Lt) * tan,
      slope: z => inTrak(z) ? 1 / Math.sinh(Math.max(1e-9, invZN(zTh - z / r0))) : tan,
      params: { r0, Lt, tan, rEnd },
      trakShorter: Lt > L,   // die Traktrix reicht über die Mundebene hinaus: abgeschnitten, Wandwinkel am Mund kleiner als α
    }, rt, L);
  }

  return fail(family, "family");
}
