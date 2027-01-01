/**
 * Runder Throat mit Wandrippen: wo die gemeinsame Fläche aus Seitenwand und Rundung endet (morph.js, roundSide, join). Dahinter sind beide
 * getrennt, der Rand der Rundung ist wieder eine Kante der Schale; die Naht selbst läuft an der Seitenwand senkrecht und auf dem Deckel auf einer
 * Höhenlinie, also gleichlaufend zu den Querrippen. Beides gehört nicht zur Form des Horns. Läge die Naht zufällig neben einer Rippenseite
 * oder kreuzte dort eine Längsrippe den Rand der Rundung, bliebe ein schmaler Streifen, den kein CAD verrundet (2026-12-28). Die Lage der
 * Rippen ist bekannt: hinter der letzten solchen Kreuzung in die Mitte der größten Lücke zwischen den Querrippen.
 * Ebenso der Beginn der steigenden Deckelfläche (deckStart): auf dem ebenen Stück davor, in der größten Lücke.
 */
import { hasRounding } from "../horn-math.js";
import { shellPlan } from "./morph.js";
import { deckGeometry } from "./wandrippen.js";
import { flankGeometry } from "./seitenrippen.js";

/** Bereiche, die Querrippen und ihre Zylinder belegen, im Maß zF + ρ (ρ Abstand vom Fokus): die Höhenkoordinate der Außenseite (shellPlan, wOut). */
function taken(d, sp, F) {
  const w = d.wallRibs, half = w.thickness / 2, G = w.ribs.length ? deckGeometry(d) : null, out = [], wAt = (x, z) => sp.zF + Math.hypot(x, z - sp.zF);
  const rows = (P, N, r) => [-r, r].map(e => wAt(P[0] + e * N[0], P[1] + e * N[1]));
  for (const rib of w.ribs) if (rib.kind === "cross") {
    const c = G.curveOf(rib), ws = Array.from({ length: 101 }, (_, i) => { const t = c.a + (c.b - c.a) * i / 100, P = c.P(t), D = c.D(t), l = Math.hypot(...D); return rows(P, [D[1] / l, -D[0] / l], half); }).flat();
    out.push([Math.min(...ws), Math.max(...ws)]);
  }
  for (const b of w.bosses ?? []) { const m = wAt(...b.center); out.push([m - b.d / 2, m + b.d / 2]); }
  for (const c of F?.cross ?? []) { const m = wAt(...c.P), r = Math.max(half, ...F.bosses.filter(b => b.cross === c.id).map(b => b.R)); out.push([m - r, m + r]); }
  return out;
}

/** Mitte der größten Lücke zwischen den Bereichen in [lo, hi]; undefined: keine. */
function middle(ranges, lo, hi) {
  const gaps = [];
  let from = lo;
  for (const [a, b] of ranges.filter(([a, b]) => b > lo && a < hi).sort((x, y) => x[0] - y[0])) { if (a > from) gaps.push([from, a]); from = Math.max(from, b); }
  if (hi > from) gaps.push([from, hi]);
  if (!gaps.length) return undefined;
  const [a, b] = gaps.reduce((x, y) => y[1] - y[0] > x[1] - x[0] ? y : x);
  return (a + b) / 2;
}

const starts = new WeakMap();
/**
 * Beginn der steigenden Deckelfläche: Stelle tau der Außenwand (shellPlan) und w = z + |x| bzw. Abstand vom Fokus dort, der Beginn des ebenen Stücks im
 * Seitenprofil (radial.js, wandrippen.js). Die Stelle, nicht w: vor dem fokusnächsten Punkt der Außenwand gehören zu einem w zwei Stellen. undefined: am Übergang der Kehle (keine Rippen, keine Kehle, kurze Rundung, kein Platz).
 * Ihr Rand läuft auf dem Deckel als Bogen um den Fokus durch den Deckelrand der Rundung.
 */
export function deckStart(d) {
  if (!d.wallRibs || !(hasRounding(d.morph)) || !(d.wall > 0) || d.edgeR > 0) return undefined;
  if (!starts.has(d)) starts.set(d, findStart(d));
  return starts.get(d);
}

function findStart(d) {
  const sp = shellPlan(d), { crease, mo, K, zF } = sp;
  // endet die Rundung schon in der Traktrix, sind die Abschnitte des Deckels nicht verbunden: ein früherer Beginn ersetzte keine Kante, sondern
  // gäbe eine weitere, und er läge vor dem Fokus, wo die Bögen ihren Rand nicht treffen (offene Schale, 2026-12-29)
  if (!crease || !(mo.tauL > K - 1)) return undefined;
  const find = (g, a, b) => { for (let i = 0; i < 80; i++) { const m = (a + b) / 2; if (g(m) < 0) a = m; else b = m; } return (a + b) / 2; };
  const rim = tau => { const k = Math.min(K - 1, Math.floor(tau)); return mo.at(k, tau - k, 1); }, line = tau => { const q = rim(tau); return zF + Math.hypot(q[0], q[2] - zF); };
  const hi = find(tau => sp.wOut(sp.offAt(tau)) - crease.wq, sp.tauN, K);
  // so weit nach vorn, wie die Bögen auf dem Deckel einander nicht kreuzen und die Rundung hinter der Throat-Ebene liegt
  let lo = hi;
  for (let i = 1; i <= 200; i++) { const tau = hi - (hi - sp.tauQ0) * i / 200; if (!(line(tau) < line(lo) - 1e-6) || rim(tau)[2] < 2 || sp.offAt(tau)[1] < 2) break; lo = tau; }
  if (lo === hi) return undefined;
  const goal = middle(taken(d, sp, d.wallRibs.flank ? flankGeometry(d) : null), line(lo), line(hi));
  if (goal === undefined) return undefined;
  const tau = find(x => line(x) - goal, lo, hi);
  return { tau, w: sp.wOf(...sp.offAt(tau)) };
}

/** Ende der gemeinsamen Fläche als Stelle τ der Wand; undefined: ohne Wandrippen (morph.js nimmt die Mitte). */
export function joinEnd(d) {
  if (!d.wallRibs || !hasRounding(d.morph) || !(d.wall > 0) || d.edgeR > 0) return undefined;
  const sp = shellPlan(d), { K, mo } = sp, wOut = tau => sp.wOut(sp.offAt(tau));
  if (!(mo.tauL > K - 1)) return undefined;
  const F = d.wallRibs.flank ? flankGeometry(d) : null, kMax = mo.sections.at(-1).k, edge = tau => { const k = Math.min(kMax, Math.floor(tau)); return mo.at(k, tau - k, 0)[1]; };
  // letzte Stelle, an der eine Kante einer Längsrippe den Rand der Rundung kreuzt
  let first = K - 1;
  const n = 800, at = i => K - 1 + (mo.tauL - (K - 1)) * i / n;
  for (const L of F?.long ?? []) for (const e of [F.t / 2, -F.t / 2]) for (let i = 0; i < n; i++) {
    const g = tau => edge(tau) - Math.abs(L.yc(Math.max(tau, L.a)) + e);
    if ((g(at(i)) < 0) !== (g(at(i + 1)) < 0)) first = Math.max(first, at(i + 1));
  }
  const goal = middle(taken(d, sp, F), wOut(first), wOut(mo.tauL));
  if (goal === undefined) return undefined;
  let l = first, h = mo.tauL;
  for (let i = 0; i < 80; i++) { const m = (l + h) / 2; if (wOut(m) < goal) l = m; else h = m; }
  return (l + h) / 2;
}
