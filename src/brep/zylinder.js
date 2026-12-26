/**
 * Zylinder der Wandrippen auf Deckel und Boden als Formel (ohne OpenCascade), für Bau (wandrippen.js) und Prüfung (pruefung.js) – dieselben
 * Regeln wie das Netz (wall-ribs.js: wallRibBodies; Vergleich gegen das Netz: zylinder.test.js):
 * - Achse: senkrechte Rippen senkrecht durch den Kreuzungspunkt. Gekippte Rippen: senkrecht durch den Punkt, an dem sich ihre Mittelfasern auf
 *   halber Höhe kreuzen (Fußpunkt + H/2 entlang der Wandnormalen), oder entlang der Normalen durch den Fußpunkt (wallRibBossNormal).
 * - Oberseite quer zur Achse, h über der Fläche in der Mitte, mit Bauhöhe an ihrer höchsten Stelle darunter; Bohrtiefe ab dieser Oberseite,
 *   höchstens bis zur Fläche.
 */
import { MIN_HEIGHT, MIN_BORE, bossEndReach } from "../wall-ribs.js";

const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Winkel, unter denen die Fläche am Mantel und an der Bohrung abgetastet wird (nur Kleinst- und Größtwert). */
const ANGLES = Array.from({ length: 64 }, (_, i) => 2 * Math.PI * i / 64);

/** Wandnormale am Fußpunkt des Zylinders [Nx, Ny, Nz]; senkrechte Rippen: senkrecht. */
const normalOf = (G, [x, z]) => { if (!G.tilt) return [0, 1, 0]; const a = G.lift(x, z, 0), b = G.lift(x, z, 1); return a.map((v, k) => b[k] - v); };

/** Achse eines Zylinders: Fußpunkt in der Draufsicht (x, z), Richtung A; hm: halbe Rippenhöhe entlang der Normalen N. */
function axisOf(w, G, o) {
  const [x, z] = o.center, N = normalOf(G, o.center), H = w.height, h0 = G.outer().h(x, z);
  const top = w.cap === null ? H : Math.min(H, (w.cap - h0 - w.thickness / 2 * Math.sqrt(Math.max(0, 1 - N[1] ** 2))) / N[1]), hm = Math.max(0, top) / 2;
  const along = !G.tilt || w.bossNormal;
  return { N, hm, along, A: along ? N : [0, 1, 0], C: along ? [x, z] : [x + hm * N[0], z + hm * N[2]] };
}

/**
 * Körper der Zylinder, oben (h > 0; der Boden ist gespiegelt).
 * @returns je Zylinder { o, O, A, U, V, R, r, low, high, top, boreBottom } – O: Punkt der Fläche auf der Achse; A Achse, U, V quer; Lagen
 *   entlang A ab O; low, high: Fläche am Mantel; r = 0: ohne Bohrung; null, wenn über der Fläche nichts bleibt (wie das Netz)
 */
export function bossShapes(d, G) {
  const w = d.wallRibs, h = (x, z) => G.outer().h(x, z);
  return w.bosses.map(o => {
    const { A, C } = axisOf(w, G, o), O = [C[0], h(C[0], C[1]), C[1]], ul = Math.hypot(A[0], A[1]), U = [A[1] / ul, -A[0] / ul, 0], V = cross3(A, U);
    // Fläche auf der Achsparallelen im Abstand rad unter dem Winkel q
    const hit = (rad, q) => {
      const p = [0, 1, 2].map(k => O[k] + rad * (Math.cos(q) * U[k] + Math.sin(q) * V[k])), f = s => p[1] + s * A[1] - h(p[0] + s * A[0], p[2] + s * A[2]);
      let lo = -2 * rad - 1, hi = 2 * rad + 1;
      if (!(f(lo) < 0 && f(hi) > 0)) throw new Error(`Wandrippen: Zylinder ${o.id}: Fläche am Mantel nicht gefunden`);
      for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; }
      return (lo + hi) / 2;
    };
    const R = o.d / 2, mantle = ANGLES.map(q => hit(R, q)), low = Math.min(0, ...mantle), high = Math.max(0, ...mantle);
    const capAt = w.cap === null ? Infinity : (w.cap - O[1] - R * Math.sqrt(Math.max(0, 1 - A[1] ** 2))) / A[1], top = Math.min(o.h, capAt);
    if (top < high + MIN_HEIGHT) return null;
    let r = o.bore / 2, boreBottom = top;
    if (r > 0) boreBottom = Math.max(top - o.depth, 0, ...ANGLES.map(q => hit(r, q)));
    if (top - boreBottom < MIN_BORE) { r = 0; boreBottom = top; }
    return { o, O, A, U, V, R, r, low, high, top, boreBottom };
  });
}

/**
 * Rippenstücke mit ihren Enden in der Wand der Zylinder (bossEndReach, wie das Netz): der Bereich des Stücks endet dort, wo sein Weg den
 * berechneten Abstand vom Kreuzungspunkt hat – am senkrechten Zylinder gekippter Rippen wandert die Stirn mit der Höhe.
 */
export function ribsAtBosses(d, G) {
  const w = d.wallRibs;
  if (!w.bosses.length) return d;
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const ribs = w.ribs.map(rib => {
    const c = G.curveOf(rib, false), range = [...rib.range];
    for (const end of [0, 1]) {
      if (rib.free?.[end]) continue;
      const E = c.P(rib.range[end]), o = w.bosses.find(b => Math.abs(dist(E, b.center) - b.cut) < 0.05);
      if (!o) continue;
      const rho0 = dist(E, o.center), dir = [(E[0] - o.center[0]) / rho0, (E[1] - o.center[1]) / rho0], { N, hm, along } = axisOf(w, G, o);
      const { rho } = bossEndReach({ boss: o, t: w.thickness, hm, np: along ? [0, 0] : [N[0], N[2]], ny: along ? 1 : N[1], dir, ring: !!(rib.corner || rib.ring), root: 0 });
      if (Math.abs(rho - rho0) < 1e-6) continue;
      // auf der Formel des Wegs, auch über das bisherige Ende hinaus zur Achse hin: dort läuft die ganze Rippe weiter
      const form = G.formOf(rib), t0 = rib.range[end], step = (end === 0 ? 1 : -1) * (rib.range[1] - rib.range[0]) / Math.max(1, c.L) * 0.05, f = t => dist(form.P(t), o.center) - rho;
      const s = rho > rho0 ? step : -step;
      let a = t0, b = t0;
      for (let i = 0; f(b) * f(t0) > 0; i++) { a = b; b += s; if (i > 2000) throw new Error(`Wandrippen: Ende von ${rib.id} am Zylinder ${o.id} nicht gefunden`); }
      for (let i = 0; i < 80; i++) { const m = (a + b) / 2; if (f(m) * f(t0) > 0) a = m; else b = m; }
      range[end] = (a + b) / 2;
    }
    if (!(range[1] > range[0])) throw new Error(`Wandrippen: ${rib.id} ist zwischen den Zylindern zu kurz`);
    return range[0] === rib.range[0] && range[1] === rib.range[1] ? rib : { ...rib, range };
  });
  return { ...d, wallRibs: { ...w, ribs } };
}
