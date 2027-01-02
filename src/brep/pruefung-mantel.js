/**
 * Formelprüfung des runden Horns mit Mantelrippen am fertigen, zurückgelesenen Körper.
 *
 * Statt einzelner Maße steht hier der ganze Sollkörper (Wand, Längsrippen mit Rampen, Ringe, Zylinder, Bohrungen) als Abstandsfunktion f(Punkt): > 0 im
 * Material, < 0 außerhalb, am Rand der Abstand zu ihm. Jeder Strahl wird auf ganzer Länge damit verglichen: Jeder gemessene Ein- und Austritt liegt auf
 * dem Rand des Sollkörpers (mantelAbweichung), und dazwischen ist Material, wo es sein soll (mantelFalsch). Dass sich Rippen treffen, überdecken oder dicht
 * nebeneinanderliegen, braucht so keine Ausnahme.
 *
 * Unabhängig vom Bau: Wandkurve aus planCurve als dichter Streckenzug; Höhe über der Wand = Abstand zum nächsten Punkt der Kurve. Gemeinsam mit dem Bau
 * sind die Auslegungsregeln (welche Ringe und Zylinder es gibt, gekürzte Rampen: mantelrippen.js); sie prüft der Test gegen das Netz.
 */
import { rampShape } from "../plate-body.js";
import { EPS_FORM, mouthEdgeOuter } from "./formen.js";
import { createSurfaces } from "./flaeche.js";
import { envelope, outerParallelStart, planCurve } from "./pruefung.js";
import { boreFloor, bossFits, headOf, rampLengths, ribBounds, ringFits } from "./mantelrippen.js";

const limit = d => 2 * EPS_FORM + 0.02 ** 2 / (8 * d.wall);   // Kurve der Wand und Kurve der Rampe darauf je EPS_FORM, dazu der Streckenzug (Δ ≤ 0,02 mm)
export const MANTLE_LIMITS = d => ({ mantelAbweichung: limit(d), mantelFalsch: 0 });

/** Wandkurve: dist(r, z) Abstand zur Innenwand (außen positiv) und Lauflänge s der Außenwand am Fußpunkt; at(z), atS(s): { P, T, N } der Außenwand. */
function wallField(all, t) {
  const pts = all.filter((p, i) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
  const n = pts.length, BS = 64, seg = pts.slice(1).map((q, i) => { const dx = q[0] - pts[i][0], dz = q[1] - pts[i][1], l = Math.hypot(dx, dz); return [dx / l, dz / l, l]; });
  const blocks = [];
  for (let i = 0; i < n - 1; i += BS) {
    const j = Math.min(n - 1, i + BS), c = [(pts[i][0] + pts[j][0]) / 2, (pts[i][1] + pts[j][1]) / 2];
    let r = 0;
    for (let k = i; k <= j; k++) r = Math.max(r, Math.hypot(pts[k][0] - c[0], pts[k][1] - c[1]));
    blocks.push({ i, j, c, r });
  }
  const nearest = (x, z) => {
    let best = Infinity, at = null;
    for (const b of blocks.map(b => ({ b, lo: Math.hypot(x - b.c[0], z - b.c[1]) - b.r })).sort((p, q) => p.lo - q.lo)) {
      if (b.lo >= best) break;
      for (let k = b.b.i; k < b.b.j; k++) {
        const [tx, tz, l] = seg[k], px = x - pts[k][0], pz = z - pts[k][1], u = Math.min(l, Math.max(0, px * tx + pz * tz)), d = Math.hypot(px - u * tx, pz - u * tz);
        if (d < best) { best = d; at = [k, u / l, px * tz - pz * tx < 0 ? -1 : 1]; }
      }
    }
    return { d: best * at[2], i: at[0], u: at[1] };
  };
  // Normalen in den Punkten (Mittel der Nachbarstrecken), Außenwand = Punkt + t·Normale, ohne die Stellen, an denen sich der Versatz faltet
  const nrm = pts.map((_, i) => { const a = seg[Math.max(0, i - 1)], b = seg[Math.min(n - 2, i)], x = a[0] * b[2] + b[0] * a[2], z = a[1] * b[2] + b[1] * a[2], l = Math.hypot(x, z); return [z / l, -x / l]; });
  const out = [], cum = new Array(n);
  let s = 0, last = null;
  // Länge zwischen zwei Punkten; liegt dazwischen eine Ecke (Falte ausgelassen), über den Schnitt der beiden Tangenten
  const length = (a, b) => {
    const v = [b.P[0] - a.P[0], b.P[1] - a.P[1]], A = [-a.N[1], a.N[0]], B = [-b.N[1], b.N[0]], den = A[0] * B[1] - A[1] * B[0];
    return b.i - a.i > 1 ? (v[0] * B[1] - v[1] * B[0]) / den + (A[0] * v[1] - A[1] * v[0]) / den : Math.hypot(...v);
  };
  pts.forEach((p, i) => {
    const o = [p[0] + t * nrm[i][0], p[1] + t * nrm[i][1]];
    if (nearest(...o).d > t - 1e-6) { if (last) s += length(last, { P: o, N: nrm[i], i }); last = { P: o, N: nrm[i], i }; out.push({ ...last, s }); }
    cum[i] = s;
  });
  const between = (key, v) => {
    let lo = 0, hi = out.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (key(out[m]) <= v) lo = m; else hi = m; }
    const A = out[lo], B = out[hi], u = (v - key(A)) / (key(B) - key(A)), mix = (a, b) => [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])], N = mix(A.N, B.N), l = Math.hypot(...N);
    N[0] /= l; N[1] /= l;
    return { P: mix(A.P, B.P), N, T: [-N[1], N[0]], s: A.s + u * (B.s - A.s) };
  };
  // Fußpunkt zwischen den Punkten: die Streckenrichtung springt, mit ihr der Fußpunkt (weit außen um mehr als die Prüfung zulässt); die Richtung in den
  // Punkten, dazwischen linear, läuft glatt durch. stretch: Lauflänge in der Höhe des Punkts je Lauflänge auf der Außenwand.
  const dist = (x, z) => {
    const q = nearest(x, z), side = k => (pts[k][0] - x) * nrm[k][1] - (pts[k][1] - z) * nrm[k][0];   // > 0: der Fußpunkt liegt weiter vorn
    let k = Math.min(n - 2, q.i), u = q.u;
    for (const j of [q.i, q.i - 1, q.i + 1]) if (j >= 0 && j < n - 1) { const a = side(j), b = side(j + 1); if (a >= 0 && b <= 0 && a > b) { k = j; u = a / (a - b); break; } }
    const at = h => Math.hypot(...[0, 1].map(c => pts[k + 1][c] - pts[k][c] + h * (nrm[k + 1][c] - nrm[k][c])));
    return { d: q.d, s: cum[k] + u * (cum[k + 1] - cum[k]), stretch: at(q.d) / at(t) };
  };
  return { dist, at: z => between(o => o.P[1], z), atS: v => between(o => o.s, v) };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1], sub = (a, b) => [a[0] - b[0], a[1] - b[1]];

/** Sollkörper: f(p), ribs(p) (nur die Rippen) für Punkte p = [x, y, z] um die Hornachse z; dazu die Bestandteile für die Wahl der Strahlen. */
function target(d) {
  const { s, rt, wall: t, wallRibs: w } = d, Hs = w.height, h2 = w.thickness / 2, mf = d.mouthFlange;
  const { pts, T, M, a } = planCurve(s, rt, 2 * (t + Hs)), F = wallField(pts, t);
  const Ee = mouthEdgeOuter(s, M, outerParallelStart(envelope(pts, t), T, t, a), t), bounds = ribBounds(d, mf ? mf.z0 : Ee[1]), { zStart, zEnd, e } = bounds;
  const shape = w.ramps?.long?.shape ?? "linear", stepped = L => !(L > 0) || (shape === "round" && L < Hs);
  const rings = w.rings.map(r => ({ ...r, f: F.at(r.z) })).filter(r => ringFits(r, r.f, w, bounds));
  const bosses = w.bosses.flatMap(b => {
    const l = w.long.find(x => x.id === b.long), r = rings.find(x => x.id === b.ring);
    return l && r && r.z >= l.from && r.z <= l.to && bossFits(b, r.f, bounds) ? [{ b, l, f: r.f, R: b.d / 2, floor: boreFloor(b) }] : [];
  });
  const longs = w.long.map(l => {
    const atStart = l.from <= zStart, atEnd = l.to >= w.L, f0 = F.at(atStart ? zStart : l.from), f1 = F.at(atEnd ? zEnd : l.to);
    const [la, lb] = rampLengths(w, f1.s - f0.s, bosses.filter(x => x.l === l).map(x => ({ b: x.b, s: x.f.s - f0.s })));
    return { ...l, atStart, atEnd, f0, f1, la, lb };
  });
  /** Höhe der Längsrippe an der Lauflänge x und der Kosinus ihrer Neigung (dort, wo ihre Oberkante verläuft: stretch). */
  const topOf = (l, x, stretch) => {
    const H = y => Hs * Math.min(rampShape(shape, y - l.f0.s, l.la, Hs), rampShape(shape, l.f1.s - y, l.lb, Hs)), g = 1e-4;
    return [H(x), 1 / Math.hypot(1, (H(x + g) - H(x - g)) / (2 * g * stretch))];
  };
  const rL = headOf(w, "long"), rR = headOf(w, "ring");
  /** Abstand zum Rand eines Querschnitts mit gerundetem Kopf: side, up Abstände zu Seite und Oberkante, steep: 1/cos der Neigung der Oberkante (Ellipse statt Kreis). */
  const capped = (side, up, r, steep = 1) => {
    if (!(side < r && up < r)) return Math.min(side, up / steep);
    const a = r - side, b = r - up, l = Math.hypot(a, b);
    return (r - l) * l / Math.hypot(a, b * steep);
  };
  const along = (q, f, phi) => {   // Lage zur Achse eines Zylinders: [Höhe über der Wand, Abstand von der Achse]
    const c = Math.cos(phi), sn = Math.sin(phi), v = [q[0] - f.P[0] * c, q[1] - f.P[0] * sn, q[2] - f.P[1]], h = (v[0] * c + v[1] * sn) * f.N[0] + v[2] * f.N[1];
    return [h, Math.sqrt(Math.max(0, v[0] ** 2 + v[1] ** 2 + v[2] ** 2 - h * h))];
  };
  const rim = sub(Ee, M), rl = Math.hypot(...rim), front = [rim[1] / rl, -rim[0] / rl];   // Normale der Mundstirn, zum Throat hin
  const parts = p => {
    const r = Math.hypot(p[0], p[1]), z = p[2], { d: dw, s: x, stretch } = F.dist(r, z), h = dw - t, lo = z - zStart;
    let ribs = -Infinity;
    for (const l of longs) {
      const c = Math.cos(l.phi), sn = Math.sin(l.phi), u = p[0] * c + p[1] * sn, v = Math.abs(p[1] * c - p[0] * sn);
      if (v > h2 + 30) continue;
      const [H, cs] = topOf(l, x, stretch);
      let g = Math.min(capped(h2 - v, H - h, rL, 1 / cs), u, dw, lo);
      if (!l.atStart && stepped(l.la)) g = Math.min(g, dot(sub([u, z], l.f0.P), l.f0.T));
      if (l.atStart && l.la > 0 && stepped(l.la)) g = Math.min(g, x - l.f0.s);
      if (stepped(l.lb) && !(l.atEnd && mf)) g = Math.min(g, -dot(sub([l.atEnd ? r : u, z], l.f1.P), l.f1.T));
      ribs = Math.max(ribs, g);
    }
    for (const q of rings) ribs = Math.max(ribs, q.mode === "plane" ? Math.min(capped(h2 - Math.abs(z - q.z), q.f.P[0] + Hs - r, rR), dw) : Math.min(capped(h2 - Math.abs(dot(sub([r, z], q.f.P), q.f.T)), Hs - h, rR), dw, lo));
    const ax = bosses.map(k => along(p, k.f, k.l.phi));
    bosses.forEach((k, i) => { if (k.b.h < Hs) ribs = Math.min(ribs, Math.max(ax[i][1] - k.R, k.b.h - ax[i][0])); });
    bosses.forEach((k, i) => { ribs = Math.max(ribs, Math.min(k.R - ax[i][1], k.b.h - ax[i][0], h + e, ax[i][0] + Math.min(k.R + e, k.f.P[0]))); });
    const shell = Math.min(dw, -h, z, mf ? Infinity : dot(sub([r, z], M), front)), bore = g => bosses.reduce((m, k, i) => k.floor === null ? m : Math.min(m, Math.max(ax[i][1] - k.b.bore / 2, k.floor - ax[i][0])), g);
    return [bore(Math.max(shell, ribs)), bore(ribs)];
  };
  return { f: p => parts(p)[0], ribs: p => parts(p)[1], F, longs, rings, bosses, zStart, zEnd, Hs, h2, rL, rR };
}

/** Liegt der Punkt in einer Mantelrippe? (für die Prüfung der Stützrippen) */
export const insideMantleRib = d => { const g = target(d).ribs; return p => g(p) > 0; };

/** Freie Winkel: Mitten der Lücken zwischen den Längsrippen, breiteste zuerst. */
function gaps(longs) {
  const phis = [...new Set(longs.map(l => ((l.phi % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)))].sort((a, b) => a - b);
  if (!phis.length) return [0.37, 1.94];
  return phis.map((p, i) => [p, (phis[i + 1] ?? phis[0] + 2 * Math.PI) - p]).sort((a, b) => b[1] - a[1]).map(([p, g]) => p + g / 2);
}

/** Kleinster Abstand zweier Strecken < 1e-3? (Strahlen eines Schnitts dürfen sich nicht kreuzen, flaeche.js) */
function near([A, B], [C, D]) {
  const s3 = (p, q) => p.map((v, k) => v - q[k]), d3 = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], cl = x => Math.min(1, Math.max(0, x));
  const u = s3(B, A), v = s3(D, C), w = s3(A, C), uu = d3(u, u), vv = d3(v, v), uv = d3(u, v), uw = d3(u, w), vw = d3(v, w), den = uu * vv - uv * uv;
  const at = (x, y) => Math.hypot(...w.map((q, k) => q + x * u[k] - y * v[k]));
  const inner = den > 1e-12 * uu * vv ? cl((uv * vw - vv * uw) / den) : 0, y = cl((uv * inner + vw) / vv);
  return Math.min(at(cl((uv * y - uw) / uu), y), at(0, cl(vw / vv)), at(1, cl((uv + vw) / vv)), at(cl(-uw / uu), 0), at(cl((uv - uw) / uu), 1)) < 1e-3;
}

export function mantleRibCheck(kit, d, b, dense = false) {
  const K = target(d), { F, longs, rings, bosses, zStart, zEnd, Hs, h2, rL, rR } = K, t = d.wall, rays = [], tol = limit(d);
  const p3 = (phi, q, o = 0) => [q[0] * Math.cos(phi) - o * Math.sin(phi), q[0] * Math.sin(phi) + o * Math.cos(phi), q[1]];
  const line = (f, a, v) => [f.P[0] + a * f.T[0] + v * f.N[0], f.P[1] + a * f.T[1] + v * f.N[1]];
  const far = F.at(zEnd).P[0] + 2 * Hs + 60, free = gaps(longs).slice(0, dense ? 3 : 1), r0 = 0.5 * d.rt;
  const normal = (phi, f, top, o = 0.13 * h2) =>   // (neben der Rippenmitte: dort liegen die Nähte der Drehflächen)
    rays.push([p3(phi, line(f, 0, top + 8), o), p3(phi, line(f, 0, -t / 2), o)]);
  const radial = (phi, z, o = 0) => rays.push([p3(phi, [r0, z], o), p3(phi, [far, z], o)]);
  const zs = dense ? [0.04, 0.2, 0.4, 0.6, 0.8, 0.96] : [0.3, 0.75];
  for (const phi of free) for (const x of zs) radial(phi, zStart + x * (zEnd - zStart));
  for (const l of longs) {
    const at = x => F.atS(l.f0.s + x), len = l.f1.s - l.f0.s, flat = [l.la, len - l.lb];
    for (const x of zs) radial(l.phi, l.f0.P[1] + x * (l.f1.P[1] - l.f0.P[1]), 0.3 * h2);
    const spots = [...(l.la > 0 ? [0.3, 0.8].map(x => x * l.la) : []), ...(flat[1] - flat[0] > 1 ? (dense ? [0.15, 0.5, 0.85] : [0.5]).map(x => flat[0] + x * (flat[1] - flat[0])) : []), ...(l.lb > 0 ? [0.3, 0.8].map(x => len - x * l.lb) : [])];
    for (const x of spots) {
      const f = at(x), h = Hs * Math.min(rampAt(d, x, l.la), rampAt(d, len - x, l.lb));
      normal(l.phi, f, Hs);
      if (dense) normal(l.phi, f, Hs, 0.8 * h2);
      if (rL > 0) normal(l.phi, f, Hs, 0.3 * rL - h2);   // durch die Kopfrundung
      rays.push([p3(l.phi, line(f, 0, h / 2), -h2 - 3), p3(l.phi, line(f, 0, h / 2), h2 + 3)]);
    }
    for (const f of [l.f0, l.f1]) for (const v of dense ? [0.25, 0.75] : [0.5]) rays.push([p3(l.phi, line(f, -4, v * Hs), 0.2 * h2), p3(l.phi, line(f, 4, v * Hs), 0.2 * h2)]);
  }
  for (const q of rings) for (const phi of free) {
    normal(phi, q.f, Hs);
    if (rR > 0) { const a = h2 - 0.3 * rR; rays.push(q.mode === "plane" ? [p3(phi, [q.f.P[0] + Hs + 8, q.z + a]), p3(phi, [q.f.P[0] - t / 2, q.z + a])] : [p3(phi, line(q.f, a, Hs + 8)), p3(phi, line(q.f, a, -t / 2))]); }
    radial(phi, q.z, 0.1);
    const m = q.mode === "plane" ? [q.f.P[0] + Hs / 2, q.z] : line(q.f, 0, Hs / 2), dir = q.mode === "plane" ? [0, 1] : q.f.T;
    rays.push([p3(phi, [m[0] - (h2 + 3) * dir[0], m[1] - (h2 + 3) * dir[1]]), p3(phi, [m[0] + (h2 + 3) * dir[0], m[1] + (h2 + 3) * dir[1]])]);
  }
  for (const k of bosses) {
    const { f, l } = k, mid = (k.b.bore / 2 + k.R) / 2 * Math.SQRT1_2;
    normal(l.phi, f, k.b.h);
    rays.push([p3(l.phi, line(f, -mid, k.b.h + 8), mid), p3(l.phi, line(f, -mid, -t / 2), mid)]);
    for (const v of dense ? [0.3, 0.9] : [0.7]) for (const g of [1, -1]) { const R = (k.R + 3) * Math.SQRT1_2; rays.push([p3(l.phi, line(f, -g * R, v * k.b.h), -R), p3(l.phi, line(f, g * R, v * k.b.h), R)]); }
  }

  // Nur was die Formel hier beschreibt: zwischen Throat(-Flansch) und Mund(-Flansch), abseits der Stützrippen (ribCheck)
  const clip = ([A, B]) => {
    let u0 = 0, u1 = 1;
    const dz = B[2] - A[2], lo = d.flange ? zStart + 0.01 : -Infinity, hi = d.mouthFlange ? zEnd - 0.01 : Infinity;
    if (dz === 0) return A[2] > lo && A[2] < hi ? [A, B] : null;
    for (const [lim, sg] of [[lo, 1], [hi, -1]]) { const u = (lim - A[2]) / dz; if (sg * dz > 0) u0 = Math.max(u0, u); else u1 = Math.min(u1, u); }
    const at = u => A.map((v, k) => v + u * (B[k] - v));
    return u1 - u0 > 1e-3 ? [at(u0), at(u1)] : null;
  };
  const inSupport = p => (b.ribs ?? []).some(q => p[2] < q.T[1] + 0.1 && p[0] * Math.cos(q.phi) + p[1] * Math.sin(q.phi) > 0 && Math.abs(p[1] * Math.cos(q.phi) - p[0] * Math.sin(q.phi)) < q.w / 2 + 0.1);
  const use = rays.map(clip).filter(Boolean).map(([A, B]) => {
    const len = Math.hypot(...B.map((v, k) => v - A[k])), at = x => A.map((v, k) => v + x / len * (B[k] - v)), n = Math.ceil(len / 0.25);
    return { ray: [A, B], at, len, xs: Array.from({ length: n }, (_, i) => (i + 0.5) * len / n) };
  }).filter(r => !r.xs.some(x => inSupport(r.at(x))));
  const batches = [];
  for (const r of use) { const g = batches.find(x => x.every(q => !near(q.ray, r.ray))); if (g) g.push(r); else batches.push([r]); }
  const S = createSurfaces(kit), out = { mantelStrahlen: use.length, mantelAbweichung: 0, mantelFalsch: 0 };
  for (const g of batches) S.rayHitsMany(b.body, g.map(r => r.ray)).forEach((segs, i) => {
    const r = g[i];
    for (const x of segs.flat()) if (x > 1e-6 && x < r.len - 1e-6) { const v = Math.abs(K.f(r.at(x))); if (v > out.mantelAbweichung) { out.mantelAbweichung = v; out.mantelAbweichungOrt = r.at(x).map(c => +c.toFixed(2)).join(" "); } }
    for (const x of r.xs) { const v = K.f(r.at(x)), solid = segs.some(([p, q]) => x > p && x < q); if (Math.abs(v) > tol && v > 0 !== solid) { out.mantelFalsch++; out.mantelFalschOrt ??= `${r.at(x).map(c => +c.toFixed(2)).join(" ")} soll ${v.toFixed(3)}`; } }
  });
  return out;
}

const rampAt = (d, x, L) => rampShape(d.wallRibs.ramps?.long?.shape ?? "linear", x, L, d.wallRibs.height);
