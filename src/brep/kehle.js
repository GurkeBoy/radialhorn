/**
 * Runder Throat: die Außenseite ist am Beginn des steigenden Deckels ausgerundet (Entscheidung des Nutzers 2026-12-28). Ohne Verrundung knickt
 * das Profil dort; innen bleibt das so, außen lief der Knick als Kante über Deckel und Rundung und als Naht weiter über die glatte Seitenwand.
 * Neben einer Rippe blieb davon ein schmaler Streifen (0,2 mm), den kein CAD verrundet.
 *
 * Übergang von h = P (eben) auf die Parallele der Aufweitung: Polynom 7. Grades über w, an beiden Enden mit Höhe und den ersten drei Ableitungen der
 * Nachbarn. Ein Kreisbogen (2026-12-29 erprobt) genügt nicht: an seinen Enden springt die Krümmung. Dort trafen OpenCascades Schnittkurven die Fläche nur
 * auf 0,0002 mm, und die Seiten gekippter Rippen knickten, sodass viele Lagen keinen Stoß fanden. Beim 5. Grad springt noch die dritte Ableitung: die
 * Anpassung der Rippenseiten verfeinerte dort bis 1/2048 (72 statt 19 Stützreihen). Die Länge folgt aus der Füllung: das Material über der Ecke
 * ist höchstens FILL_MAX dick wie an gerundeten Längskanten (edge-limit.js). Innenseite, Kanal und Akustik ändern sich nicht. 3D-Ansicht und STL zeigen den
 * Knick weiter.
 *
 * Er beginnt nicht vor der Höhenlinie, die die Außenwand auf Höhe des Fokus trifft (dicke Wand): davor knicken die Höhenlinien, das kann die Schale am
 * runden Throat nicht.
 *
 * Zylinder so hoch wie die Rippen, an der Ecke (bossExits): träte eine Rippe im Übergang aus dem Zylinder, stünde sie um die Füllung über ihm – eine Stufe
 * von 0,01 mm, die kein CAD verrundet. Dort bleibt die Ecke scharf (cornerStays) und die Wand geteilt wie ohne Ausrundung. Verworfen (2026-12-29): den
 * Übergang erst hinter dem Zylinder beginnen lassen. Bis zur Ecke bleibt dort nur gut 1 mm; der Radius reichte für gekippte Rippen nicht mehr, und
 * der Rand der Deckelfläche lief durch die Ecke zwischen Rippe und Zylinder.
 */
import { hasRounding, makeProfile } from "../horn-math.js";
import { FILL_MAX, innerSide } from "../edge-limit.js";
import { entrancePieces, wallFold } from "./formen.js";

function bisect(g, lo, hi) { for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (g(m) < 0) lo = m; else hi = m; } return (lo + hi) / 2; }

/**
 * Zylinder, die auf dem Deckel so hoch sind wie die Rippen: Stellen w, an denen Rippen aus ihnen heraustreten; null: keine. Einmal am Entwurf bestimmt
 * (brepInput), damit Schale, Rippen und Prüfung dieselbe Kehle haben, auch wo die Rippen an Zylindern umgeformt sind.
 */
export function bossExits(d) {
  const w = d.wallRibs;
  if (!w?.bosses?.length) return null;
  const zF = d.s.zFocus, half = w.thickness / 2, at = [];
  for (const b of w.bosses) if (Math.abs(b.h - w.height) <= FILL_MAX) for (const { path } of w.ribs) for (let i = 1; i < path.length; i++) {
    const [p, q] = [path[i - 1], path[i]], D = [q[0] - p[0], q[1] - p[1]], l = Math.hypot(...D);
    if (!(l > 0)) continue;
    // Schnitt der Rippenseiten mit dem Umriss des Zylinders
    for (const e of [-half, half]) {
      const A = [p[0] + e * D[1] / l - b.center[0], p[1] - e * D[0] / l - b.center[1]], m = (A[0] * D[0] + A[1] * D[1]) / l, r = m * m - (A[0] ** 2 + A[1] ** 2 - b.d ** 2 / 4);
      if (r > 0) for (const s of [-m - Math.sqrt(r), -m + Math.sqrt(r)]) if (s >= 0 && s <= l) at.push(zF + Math.hypot(A[0] + b.center[0] + s * D[0] / l, A[1] + b.center[1] + s * D[1] / l - zF));
    }
  }
  return at.length ? at : null;
}

/** Höhenlinie w durch den Punkt der Außenwand (Grundriss) auf Höhe des Fokus. */
function wallAtFocus(d) {
  const zF = d.s.zFocus, pieces = entrancePieces(d.s, d.rt);
  const out = (P, D) => { const l = Math.hypot(...D); return [P[0] + d.wall * D[1] / l, P[1] - d.wall * D[0] / l]; };
  // Schlaufe der Parallele: die Wand der Traktrix nur bis zum Schnitt mit der Geraden
  const dir = [Math.sin(d.s.alpha2), Math.cos(d.s.alpha2)], fold = wallFold(pieces, dir, d.wall);
  for (const p of pieces) { const X = u => out(p.P(u), p.D(u)), u1 = fold && p === pieces.at(-1) ? fold.ua : 1; if (X(0)[1] < zF && X(u1)[1] >= zF) return zF + X(bisect(u => X(u)[1] - zF, 0, u1))[0]; }
  // in der geraden Wand dahinter
  const X = fold ? fold.X : out(pieces.at(-1).P(1), dir);
  return X[1] < zF ? zF + X[0] + (zF - X[1]) * dir[0] / dir[1] : -Infinity;
}

/**
 * @param d  brepInput
 * @returns {{ P, wq, wb, zq, R, at(w) → [h, h′, h″], side }} oder null (kein Knick, nicht ausgerundet)
 *   wq, wb: Beginn und Ende; zq: Profilpunkt der Innenseite, dessen Normale in wb endet; R: kleinster Krümmungsradius
 */
export function outerCrease(d) { const k = creaseForm(d); return k?.stays ? null : k; }

/** Bleibt die Ecke wegen eines Zylinders scharf? Dann darf dort keine Fläche durchlaufen (morph.js, join). */
export const cornerStays = d => !!creaseForm(d)?.stays;

function creaseForm(d) {
  if (!(d.wall > 0) || !(hasRounding(d.morph)) || d.fillet || d.edgeR > 0) return null;
  const t = d.wall, side = innerSide(d.s, makeProfile(d.s, d.rt, d.hMouth, d.curve, d.hypexT)), z0 = side.zK + 1e-9, P = side.h0 + t;
  if (!(side.par(z0).m > 0)) return null;   // Profil beginnt ohne Steigung: kein Knick
  // Parallele der Aufweitung über dem Profilpunkt z: Stelle w, Höhe, Steigung, zweite Ableitung nach w
  const wAt = z => { const q = side.par(z); return z - t * q.m * q.n; }, hAt = z => { const q = side.par(z); return q.h + t * q.n; };
  const rise = w => {
    const z = bisect(x => wAt(x) - w, z0, w + t + 1), q = side.par(z), e = 1e-2, dm = (-side.dh(z + 2 * e) + 8 * side.dh(z + e) - 8 * side.dh(z - e) + side.dh(z - 2 * e)) / (12 * e);
    return { z, h: q.h + t * q.n, m: q.m, k: dm / (1 - t * dm * q.n ** 3) };
  };
  const wc = wAt(bisect(z => hAt(z) - P, z0, z0 + 4 * t + 50)), mc = rise(wc).m;
  const blend = half => {
    const wq = wc - half, wb = wc + half, L = 2 * half, b = rise(wb), D = b.h - P, M = L * b.m, K = L * L * b.k, e = 0.05, J = L ** 3 * (rise(wb + e).k - rise(wb - e).k) / (2 * e);
    const c = [35 * D - 15 * M + 5 * K / 2 - J / 6, -84 * D + 39 * M - 7 * K + J / 2, 70 * D - 34 * M + 13 * K / 2 - J / 2, -20 * D + 10 * M - 2 * K + J / 6];   // x⁴ … x⁷
    const at = w => {
      const x = (w - wq) / L;
      return [P + x ** 4 * (c[0] + x * (c[1] + x * (c[2] + x * c[3]))), x ** 3 * (4 * c[0] + x * (5 * c[1] + x * (6 * c[2] + 7 * x * c[3]))) / L, x * x * (12 * c[0] + x * (20 * c[1] + x * (30 * c[2] + 42 * x * c[3]))) / (L * L)];
    };
    return { P, wq, wb, zq: b.z, at };
  };
  const fill = half => (blend(half).at(wc)[0] - P) * Math.cos(Math.atan(mc) / 2);
  const bends = k => Array.from({ length: 199 }, (_, i) => { const [, m, c] = k.at(k.wq + (k.wb - k.wq) * (i + 1) / 200); return c / Math.hypot(1, m) ** 3; }), radius = k => 1 / Math.max(...bends(k));
  let hi = 1;
  while (fill(hi) < FILL_MAX) { hi *= 2; if (hi > 1e3) throw new Error("Kehle außen: keine Länge gefunden"); }
  let half = bisect(x => fill(x) - FILL_MAX, hi / 2 > 0.5 ? hi / 2 : 1e-3, hi);
  const focus = wallAtFocus(d) + 1e-6;
  if (focus < wc) half = Math.min(half, wc - focus);
  const k = blend(half);
  if (d.bossExits?.some(w => w > k.wq && w < wc)) return { stays: true };
  if (Math.min(...bends(k)) < 0) throw new Error("Kehle außen: Übergang nicht durchgehend hohl");
  return { ...k, R: radius(k), side };
}
