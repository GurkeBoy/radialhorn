/**
 * Bauform oval (Prototyp „Formel statt Netz“): Querschnitt Ellipse a(z)·cos ψ, b(z)·sin ψ aus den beiden Profilen (src/oval.js). Die
 * Bauform liefert nur ihren Querschnitt: ein Stück je Viertel, Innenwand als Tensorfläche – längs die Profile als Hermite-Splines über z,
 * quer der rationale Viertelkreis (der Querschnitt ist exakt eine Ellipse, die Fläche so genau wie die Profile). Hülle, Throat, Mund,
 * Mundflansch und Prüfung: huelle.mjs. Aufruf: node validation/prototyp/lauf.mjs oval
 */
import { curvesOf } from "../../src/oval.js";
import { tensorSurface, QUARTER, quarterCs as cs } from "./flaeche.mjs";
import { buildHull, hullCheck, extendedCurve, profileBreaks } from "./huelle.mjs";

const oval = { hornShape: "oval", showWandstaerke: true };
export const CASES = [
  { name: "oval-ebene", p: { ...oval } },
  { name: "oval-wand", p: { ...oval, ovalRimMode: "wall" } },
  { name: "oval-winkel-30", p: { ...oval, ovalRimMode: "angle", ovalRimAngle: 30 } },
  { name: "oval-winkel-80", p: { ...oval, ovalRimMode: "angle", ovalRimAngle: 80 } },
  { name: "oval-wand60", p: { ...oval, wandstaerke: 60, ovalRimMode: "wall" } },
  { name: "oval-mundflansch", p: { ...oval, mouthFlangeOn: true } },
];

const unit = n => { const l = Math.hypot(...n); return n.map(c => c / l); };

/** Querschnitt für huelle.mjs. */
export function section(d) {
  const s = d.s, L = s.L, { h, v } = curvesOf(s);
  const [a, da] = extendedCurve(h, L), [b, db] = extendedCurve(v, L);
  const breaks = [...new Set([...profileBreaks(h, L), ...profileBreaks(v, L)])].sort((x, y) => x - y);
  return {
    L, breaks, fns: [[a, da], [b, db]],
    patches: [{
      name: "ellipse",
      P: (u, w) => { const [c, sn] = cs(w); return [a(u) * c, b(u) * sn, u]; },
      // Normale der Fläche (a·cos ψ, b·sin ψ, z): (b·cos ψ, a·sin ψ, −(a·b′·sin²ψ + b·a′·cos²ψ)), wie die App
      N: (u, w) => { const [c, sn] = cs(w), A = a(u), B = b(u); return unit([B * c, A * sn, -(A * db(u) * sn * sn + B * da(u) * c * c)]); },
      surface: fit => { const A = fit.poles(0), B = fit.poles(1), Z = fit.zPoles(); return tensorSurface(fit, { ...QUARTER, degree: 2 }, (i, j) => [A[i] * QUARTER.x[j], B[i] * QUARTER.y[j], Z[i]]); },
    }],
    // halber kleinster Krümmungsradius der Mundellipse (b²/a bzw. a²/b an den Achsenenden)
    innerReach: () => 0.5 * Math.min(b(L) ** 2 / a(L), a(L) ** 2 / b(L)),
    log: { knicke: breaks },
  };
}

export function build(d) {
  const sec = section(d), hull = buildHull(sec, d);
  return { body: hull.body, log: { ...sec.log, ...hull.log }, w: hull.w };
}

const e2 = (k, v) => typeof v === "number" && !Number.isInteger(v) ? Number(v.toExponential(2)) : v;
export const describe = (c, p, d) => `${c.name}: L ${d.s.L}, Mund ${(2 * d.s.xMouth).toFixed(0)} × ${(2 * d.s.yMouth).toFixed(0)}, t ${d.wall} mm, Abschluss ${d.mouthFlange ? "Mundflansch" : `${d.s.rim.mode}${d.s.rim.mode === "angle" ? ` ${(d.s.rim.angle * 180 / Math.PI).toFixed(0)}°` : ""}`}`;
export const details = (d, { log }) => [`Flächen: ${JSON.stringify(log, e2)}`];
export function check(d, { body, w }) {
  const r = hullCheck(d, body, w);
  return [`Formelprüfung ${r.strahlen} Normalenstrahlen; größte Abweichung [mm] innen ${r.innen.toExponential(1)}, außen ${r.aussen.toExponential(1)}` +
    (r.mundStrahlen ? `; Mund ${r.mundStrahlen} Strahlen: entlang ${r.mund.toExponential(1)}, senkrecht zur Stirnfläche ${r.mundSenkrecht.toExponential(1)}` : "")];
}
export const slices = d => [-20, 0, 10, 20, 40, 80, 160, d.s.L - 30, d.s.L - 12, d.s.L, d.s.L + 50];
