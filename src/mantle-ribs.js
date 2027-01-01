// Wandrippen auf dem Mantel der übrigen Bauformen (Oval, Rechteck, Rund, Radial-Ellipse): Längsrippen unter festen Winkeln
// um die Achse, Ringe quer dazu und Zylinder an Kreuzungen. Das Radialhorn mit Rechteckquerschnitt hat eigene Rippen auf
// Deckel, Boden und Seiten (wall-ribs.js, flank-ribs.js).
//
// - Der Mantel (mantle.at(z, phi) → { P, N }) beschreibt die Außenfläche der Schale über der Wandstelle z in der Richtung phi
//   um die Achse (0 = +x, π/2 = oben, Blick vom Throat zum Mund) samt Außennormale N. Die Bauform liefert ihn (ovalMantle …).
// - Eine Rippe ist eine Platte entlang einer Mittellinie auf dem Mantel. Ihr Querschnitt steht senkrecht zur Mittellinie:
//   Höhe entlang H (Wandnormale; bei ebenen Ringen deren Anteil in der Ringebene), quer B = H × T. plateBody baut sie lokal
//   in (quer a, Höhe d, Lauflänge s); map bildet in die Welt ab: P(s) + a·B(s) + d·H(s).
// - Wo die Wand unter dem Querschnitt liegt, wird nicht gerechnet, sondern am Netz der Außenfläche gemessen (Strahl entlang
//   −H): die Sehnen des Netzes liegen bis zu einigen Zehnteln unter der glatten Fläche, mehr als die Kehle eintaucht (ROOT_DIP).
// - Längsrippen: Winkel, von/bis (Wandstelle z), gespiegelt links/rechts und/oder oben/unten. Ringe: Anzahl, erste und letzte
//   Stelle; „wave“ auf der Wellenfront (Wandstelle z fest, senkrecht zur Wand), „plane“ in der Ebene z = konst. der
//   Außenfläche (senkrecht im Raum). Ringe bestehen aus Stücken (an Zylindern bzw. vier Vierteln), die stumpf aneinanderstoßen.
// - Zylinder an Kreuzungen: Achse entlang der Wandnormalen; die Rippen enden in ihm wie auf dem Deckel (Kehle voll bis hinein).
import { plateBody, volumeOf, cylinderBody, cylinderArea, rampShape, ROOT_DIP, rootFit, profileTop } from "./plate-body.js";
import { LIST_ITEM_BOUNDS } from "./bounds.js";
import { mapFaces, simplifyMapped, embedded } from "./flank-ribs.js";

export const MANTLE_RING_MODES = ["wave", "plane"];
export const MANTLE_MIRRORS = ["none", "lr", "tb", "both"];

const EMBED_MAX = 3;          // Eintauchtiefe in die Wand, höchstens [mm] (wie auf dem Deckel)
const EMBED_FRACTION = 0.4;   // … und höchstens dieser Anteil der Wandstärke
const STEP = 3;               // Stützstellen der Rippen [mm]
const ROOT_STEP = 1;          // … mit Kehle [mm] (die Fußlinie folgt der gekrümmten Wand)
const ARC_STEP = 0.5;         // gebogene Rampen: Stützstellen an den Enden [mm]
const TABLE_STEP = 0.5;       // Lauflängen-Tabelle der Mittellinien: Schritt in z [mm]
const TABLE_DEG = 0.5;        // … bzw. im Winkel der Ringe [°]
const SIMPLIFY = 0.2;         // Ausdünnen: Abweichung der Kanten höchstens [mm]
const ARC_TOL = 0.02;         // … mit gebogenen Rampen [mm]
const MIN_RUN = 3;            // kürzestes Rippenstück [mm]
const BISECTIONS = 24;
const RAY_START = 15;         // Strahl beginnt so weit über der Mittellinie [mm] …
const RAY_DEPTH = 8;          // … und sucht bis so weit darunter [mm]
const BORE_GAP = 0.25;        // Rippenstirn so weit vor der Bohrung eines Zylinders [mm]
const BOSS_RING = 16;         // Punkte je Kreis beim Abtasten der Wand unter einem Zylinder
const MIN_HEIGHT = 0.5;       // so weit muss ein Zylinder mindestens über die Wand reichen [mm]
const RING_END_GAP = 5;       // Ringe höchstens so nah an Throat und Mund [mm] (wie die Querrippen des Radialhorns)
const FLANGE_OVERLAP = 0.5;   // so weit reicht eine Rippe in einen Throat- bzw. Mundflansch [mm]
const OVERLAP_GRID = 0.4;    // Raster der Überlappung an Kreuzungen und Zylindern, höchstens [mm]
const FRAME_STEP = 0.1;       // Rahmen-Tabelle einer Rippe für die Überlappung: Schritt in der Lauflänge [mm]
const LEAN_STEP = 0.5;        // Stützstellen im Übergang vor einem Zylinder [mm]
const TOP_STEP = 0.02;        // Tabelle der Oberkante eines Querschnitts: Schritt quer [mm]

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const D2R = Math.PI / 180;

/** Oberkante des Querschnitts einer Zeile über quer a als Tabelle: { reach (halbe Breite mit Kehlen), top, at(a) }. */
function topTable(row, hw) {
  const reach = hw + Math.max(0, ...(row.root ?? []).map(r => r?.a ?? 0));
  const n = Math.max(2, Math.ceil(2 * reach / TOP_STEP)), k = n / (2 * reach);
  const v = Float64Array.from({ length: n + 1 }, (_, i) => profileTop(row, hw, -reach + i / k) ?? -1e9);
  const at = a => {
    const x = (a + reach) * k;
    if (!(x >= 0 && x <= n)) return -1e9;
    const i = Math.min(n - 1, Math.floor(x));
    return v[i] + (v[i + 1] - v[i]) * (x - i);
  };
  return { reach, top: Math.max(...v), at };
}

/** Rahmen einer Mittellinie (frame) als Tabelle über [s0, s1] für ribMember: je Stelle P, T, B, H und die Normale der Ebene des Querschnitts. */
function frameTable(frame, s0, s1) {
  const n = Math.max(2, Math.ceil((s1 - s0) / FRAME_STEP)), ds = (s1 - s0) / n;
  const list = Array.from({ length: n + 1 }, (_, i) => {
    const f = frame(s0 + i * ds), nrm = unit(cross(f.B, f.H));
    return { P: f.P, B: f.B, H: f.H, n: nrm, tn: dot(f.T, nrm) || 1, c: dot(f.B, f.H) };
  });
  return { s0, ds, n, list };
}

/**
 * Rippenstück als Prüfung „Punkt drin?“ entlang der gekrümmten Mittellinie: Rahmen-Tabelle ft, Querschnitt tab, Lauflänge in
 * [sLo, sHi]. Die Stelle eines Punkts: die Ebene des Querschnitts (B, H) durch ihn, von der nächsten Stelle der Tabelle aus.
 */
const ribMember = (ft, tab, sLo = -Infinity, sHi = Infinity) => (x, y, z) => {
  const mid = ft.list[ft.n >> 1];
  let s = ft.s0 + (ft.n >> 1) * ft.ds + ((x - mid.P[0]) * mid.n[0] + (y - mid.P[1]) * mid.n[1] + (z - mid.P[2]) * mid.n[2]) / mid.tn;
  let f = null, r0 = 0, r1 = 0, r2 = 0, i = -1;
  for (let it = 0; it < 4; it++) {
    const k = Math.round((s - ft.s0) / ft.ds);
    if (k < 0 || k > ft.n) return false;
    if (k === i) break;
    i = k; f = ft.list[k];
    r0 = x - f.P[0]; r1 = y - f.P[1]; r2 = z - f.P[2];
    s = ft.s0 + k * ft.ds + (r0 * f.n[0] + r1 * f.n[1] + r2 * f.n[2]) / f.tn;
  }
  if (s < sLo || s > sHi) return false;
  // quer a, hoch d in der Ebene (B, H); B und H stehen fast senkrecht aufeinander
  const qb = r0 * f.B[0] + r1 * f.B[1] + r2 * f.B[2], qh = r0 * f.H[0] + r1 * f.H[1] + r2 * f.H[2], den = 1 - f.c * f.c;
  return (qh - f.c * qb) / den <= tab.at((qb - f.c * qh) / den);
};

/**
 * Überlappung der Körper über der Wand: Σ Volumen − Volumen der Vereinigung, gezählt im Raster des Quaders O + x·X + y·Y + z·Z
 * (X, Y, Z senkrecht zueinander, Länge 1). Je Achse Zellgrenzen auf den Kanten breaks (ebene Flächen: Flanken, Stirnen, Oberkanten
 * – sonst schnitte das Raster sie mitten durch die Zellen), dazwischen höchstens OVERLAP_GRID. Über der Wand: wall.above(p)
 * (gekrümmte Wand um die Stelle) – darunter rechnen Eintauchen (embedded) und Zylinderfuß schon richtig (dort liegt alles in der Wand).
 */
function overlapIn(O, X, Y, Z, xs, ys, zs, wall, members) {
  const cells = ([lo, hi, ...breaks]) => {
    const edges = [lo, hi, ...breaks.filter(b => b > lo && b < hi)].sort((a, b) => a - b), mids = [], widths = [];
    for (let k = 0; k + 1 < edges.length; k++) {
      const w = edges[k + 1] - edges[k];
      if (w < 1e-9) continue;
      const n = Math.ceil(w / OVERLAP_GRID - 1e-9);
      for (let i = 0; i < n; i++) { mids.push(edges[k] + (i + 0.5) * w / n); widths.push(w / n); }
    }
    return { mids, widths };
  };
  const cx = cells(xs), cy = cells(ys), cz = cells(zs);
  let sum = 0;
  cx.mids.forEach((x, i) => cy.mids.forEach((y, j) => {
    const q0 = O[0] + x * X[0] + y * Y[0], q1 = O[1] + x * X[1] + y * Y[1], q2 = O[2] + x * X[2] + y * Y[2], wxy = cx.widths[i] * cy.widths[j];
    cz.mids.forEach((z, k) => {
      const p0 = q0 + z * Z[0], p1 = q1 + z * Z[1], p2 = q2 + z * Z[2];
      if (!wall.above(p0, p1, p2)) return;
      let c = 0;
      for (const m of members) if (m(p0, p1, p2)) c++;
      if (c > 1) sum += (c - 1) * wxy * cz.widths[k];
    });
  }));
  return sum;
}

/**
 * Strahlabfrage gegen Dreiecke (Raster aus Würfeln, Amanatides-Woo): hit(O, D, tMax) → kleinster Parameter t ∈ [0, tMax] mit
 * O + t·D auf einem Dreieck, sonst null. D: Länge 1.
 */
export function rayIndex(tris, cell = 4) {
  const grid = new Map(), key = (i, j, k) => `${i},${j},${k}`;
  const put = (c, n) => { const list = grid.get(c); list ? list.push(n) : grid.set(c, [n]); };
  // Zellen eines Dreiecks: große Dreiecke (Kegel der geraden Wand des runden Horns: zwei Zeilen über die ganze Länge) nicht über
  // ihren ganzen Hüllquader, sondern entlang ihrer Ebene – je Streifen der ersten Achse die Spanne der zweiten (Projektion), darin
  // je Zelle die Spanne der dritten (Achse mit dem größten Anteil der Normalen) aus der Ebene
  tris.forEach((tri, n) => {
    const nrm = cross(sub(tri[1], tri[0]), sub(tri[2], tri[0])), aN = nrm.map(Math.abs);
    const k = aN[0] >= aN[1] && aN[0] >= aN[2] ? 0 : aN[1] >= aN[2] ? 1 : 2, a = (k + 1) % 3, b = (k + 2) % 3;
    const lo = [0, 1, 2].map(q => Math.floor(Math.min(tri[0][q], tri[1][q], tri[2][q]) / cell));
    const hi = [0, 1, 2].map(q => Math.floor(Math.max(tri[0][q], tri[1][q], tri[2][q]) / cell));
    const flat = !(aN[k] > 1e-12), d = dot(nrm, tri[0]);
    const kAt = (x, y) => (d - nrm[a] * x - nrm[b] * y) / nrm[k];
    for (let i = lo[a]; i <= hi[a]; i++) {
      const a0 = i * cell, a1 = a0 + cell, bs = [];
      for (let e = 0; e < 3; e++) {
        const p = tri[e], q = tri[(e + 1) % 3];
        if (p[a] >= a0 && p[a] <= a1) bs.push(p[b]);
        for (const x of [a0, a1]) {
          if ((p[a] - x) * (q[a] - x) < 0) bs.push(p[b] + (q[b] - p[b]) * (x - p[a]) / (q[a] - p[a]));
        }
      }
      if (!bs.length) continue;
      const j0 = Math.max(lo[b], Math.floor(Math.min(...bs) / cell)), j1 = Math.min(hi[b], Math.floor(Math.max(...bs) / cell));
      for (let j = j0; j <= j1; j++) {
        let k0 = lo[k], k1 = hi[k];
        if (!flat) {
          const ks = [[a0, j * cell], [a1, j * cell], [a0, (j + 1) * cell], [a1, (j + 1) * cell]].map(([x, y]) => kAt(x, y));
          k0 = Math.max(k0, Math.floor(Math.min(...ks) / cell)); k1 = Math.min(k1, Math.floor(Math.max(...ks) / cell));
        }
        for (let m = k0; m <= k1; m++) { const c = [0, 0, 0]; c[a] = i; c[b] = j; c[k] = m; put(key(...c), n); }
      }
    }
  });
  const stamp = new Int32Array(tris.length);
  let query = 0;
  // Möller-Trumbore
  const hitTri = (O, D, [a, b, c]) => {
    const e1 = sub(b, a), e2 = sub(c, a), p = cross(D, e2), det = dot(e1, p);
    if (Math.abs(det) < 1e-14) return null;
    const inv = 1 / det, s = sub(O, a), u = dot(s, p) * inv;
    if (u < -1e-9 || u > 1 + 1e-9) return null;
    const q = cross(s, e1), v = dot(D, q) * inv;
    if (v < -1e-9 || u + v > 1 + 1e-9) return null;
    return dot(e2, q) * inv;
  };
  return (O, D, tMax) => {
    query++;
    const cellOf = q => Math.floor(O[q] / cell);
    const idx = [0, 1, 2].map(cellOf), stepQ = D.map(d => (d > 0 ? 1 : d < 0 ? -1 : 0));
    const tNext = [0, 1, 2].map(q => D[q] === 0 ? Infinity : ((idx[q] + (stepQ[q] > 0 ? 1 : 0)) * cell - O[q]) / D[q]);
    const tDelta = [0, 1, 2].map(q => D[q] === 0 ? Infinity : cell / Math.abs(D[q]));
    let best = null, tCell = 0;
    while (tCell <= tMax) {
      const list = grid.get(key(...idx));
      if (list) for (const n of list) {
        if (stamp[n] === query) continue;
        stamp[n] = query;
        const t = hitTri(O, D, tris[n]);
        if (t !== null && t >= 0 && t <= tMax && (best === null || t < best)) best = t;
      }
      const q = tNext[0] < tNext[1] ? (tNext[0] < tNext[2] ? 0 : 2) : (tNext[1] < tNext[2] ? 1 : 2);
      // Treffer vor dem Ende dieser Zelle: kein späterer liegt näher
      if (best !== null && best <= tNext[q]) break;
      tCell = tNext[q];
      idx[q] += stepQ[q];
      tNext[q] += tDelta[q];
    }
    return best;
  };
}

/** Winkel [°] einer Längsrippe samt Spiegelungen (lr: an der senkrechten Mittelebene, tb: an der waagerechten), ohne doppelte. */
function mirroredAngles(angle, mirror) {
  const list = [angle];
  if (mirror === "lr" || mirror === "both") list.push(180 - angle);
  if (mirror === "tb" || mirror === "both") list.push(-angle);
  if (mirror === "both") list.push(180 + angle);
  const norm = a => ((a % 360) + 360) % 360;
  return list.map(norm).filter((a, i, all) => all.findIndex(b => Math.abs(b - a) < 1e-6 || Math.abs(Math.abs(b - a) - 360) < 1e-6) === i);
}

/** Eintrag der Längsrippenliste (Einstellung wallRibMantleLong): Winkel [°], von/bis (Wandstelle z [mm]), Spiegelung. */
export const MANTLE_LONG_DEFAULT = { angle: 90, from: 0, to: 300, mirror: "tb" };
const MAX_LONG = 24;

/** Längsrippenliste prüfen (Projektdatei, gespeicherte Einstellungen): nur gültige Einträge, fehlende Felder mit Standard. */
export function checkMantleLong(value) {
  if (!Array.isArray(value)) return { value: [], invalid: true };
  let invalid = value.length > MAX_LONG;
  const num = (v, d, [lo, hi]) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : (invalid = true, d));
  const out = value.slice(0, MAX_LONG).flatMap(r => {
    if (!r || typeof r !== "object" || Array.isArray(r)) { invalid = true; return []; }
    const mirror = MANTLE_MIRRORS.includes(r.mirror) ? r.mirror : (invalid = true, MANTLE_LONG_DEFAULT.mirror);
    return [{
      angle: num(r.angle, MANTLE_LONG_DEFAULT.angle, LIST_ITEM_BOUNDS.mantleAngle),
      from: num(r.from, MANTLE_LONG_DEFAULT.from, LIST_ITEM_BOUNDS.mantleZ),
      to: num(r.to, MANTLE_LONG_DEFAULT.to, LIST_ITEM_BOUNDS.mantleZ),
      mirror,
    }];
  });
  return { value: out, invalid };
}

/**
 * Winkel der Längsrippen gleichmäßig um den Umfang verteilen: n Einträge im Abstand 360°/n ab dem Winkel des ersten, ohne
 * Spiegelung (die Verteilung ist schon symmetrisch, wenn n gerade ist); von/bis bleiben.
 */
export function spreadMantleLong(list) {
  const n = list.length;
  if (!n) return list;
  const a0 = list[0].angle;
  return list.map((r, i) => ({ ...r, angle: Math.round(((a0 + 360 * i / n + 180) % 360 + 360) % 360 - 180), mirror: "none" }));
}

/** Vorgabe der Mantelrippen (resolveMantleRibs) aus den Reglerwerten; die Regler teilen sich die Werte der Wandrippen des Radialhorns. */
export const mantleRibSpec = p => {
  const long = { head: p.wallRibLongHeadR, root: p.wallRibLongRootR };
  return {
    thickness: p.wallRibThickness, height: p.wallRibHeight,
    edges: { long, ring: p.wallRibLongOn && p.wallRibCrossEdgesLikeLong ? long : { head: p.wallRibCrossHeadR, root: p.wallRibCrossRootR } },
    ramps: { long: { start: p.wallRibLongRampStartOn ? p.wallRibLongRampStart : 0, end: p.wallRibLongRampEndOn ? p.wallRibLongRampEnd : 0, through: p.wallRibLongRampThrough, shape: p.wallRibLongRampShape } },
    long: p.wallRibLongOn ? (p.wallRibMantleLong ?? []).map(r => ({ ...r })) : [],
    rings: p.wallRibCrossOn ? { count: p.wallRibCrossCount, from: p.wallRibCrossFrom, to: p.wallRibCrossTo, mode: p.wallRibRingMode } : null,
    bosses: p.wallRibCrossBossOn && p.wallRibLongOn && p.wallRibCrossOn ? {
      all: p.wallRibCrossBossAll, ids: p.wallRibCrossBossIds ?? [],
      boss: { d: p.wallRibCrossBossD, h: p.wallRibCrossBossH, bore: p.wallRibCrossBoreD, depth: p.wallRibCrossBoreDepth },
    } : null,
  };
};

/**
 * Rippen auf dem Mantel auflösen: Längsrippen (gespiegelt ausgeschrieben, Nummer id = L1, L2 …), Ringe (Q1, Q2 …) und
 * Kreuzungen (L1Q1 …) mit Zylinder.
 * @param spec    { thickness, height, edges: { long, ring }: { head, root }, ramps: { long }, long: [{ angle, from, to, mirror }],
 *                  rings: { count, from, to, mode } | null, bosses: { all, ids, boss: { d, h, bore, depth } } | null }
 * @param mantle  { at, L, zStart, zEnd } (ovalMantle …)
 * @returns {object | null}
 */
export function resolveMantleRibs(spec, mantle) {
  if (!spec || !mantle) return null;
  const { L } = mantle, u0 = mantle.uMin ?? 0, clampZ = z => Math.min(Math.max(z, u0), L);
  const long = [], longOf = [];   // longOf: Zahl der Rippen je Eintrag (mit Spiegelungen; 0: zu kurz)
  for (const r of spec.long ?? []) {
    const from = clampZ(Math.min(r.from, r.to)), to = clampZ(Math.max(r.from, r.to));
    if (!(to - from >= MIN_RUN)) { longOf.push(0); continue; }
    const angles = mirroredAngles(r.angle, r.mirror);
    longOf.push(angles.length);
    for (const angle of angles) long.push({ id: `L${long.length + 1}`, angle, phi: angle * D2R, from, to });
  }
  const rings = [];
  const rs = spec.rings;
  if (rs && rs.count >= 1) {
    // Ringe höchstens RING_END_GAP vor Throat und Mund (dort stünde ihr Querschnitt über das Wandende)
    // (mit Zylindern deren Radius + 1 mm, sonst entfielen sie am letzten Ring)
    const gap = Math.max(RING_END_GAP, spec.bosses ? spec.bosses.boss.d / 2 + 1 : 0);
    const n = Math.round(rs.count), lo = (rs.mode === "plane" ? mantle.zStart : u0) + gap, hi = (rs.mode === "plane" ? mantle.zEnd : L) - gap;
    const a = Math.min(Math.max(rs.from, lo), hi), b = Math.min(Math.max(rs.to, lo), hi);
    for (let i = 0; i < n; i++) rings.push({ id: `Q${i + 1}`, z: n === 1 ? a : a + (b - a) * i / (n - 1), mode: rs.mode === "plane" ? "plane" : "wave" });
  }
  const crossings = [];
  for (const l of long) for (const q of rings) crossings.push({ id: `${l.id}${q.id}`, long: l.id, ring: q.id });
  const bs = spec.bosses;
  const bossAt = bs ? crossings.filter(c => bs.all || (bs.ids ?? []).includes(c.id)).map(c => ({ ...c, ...bs.boss })) : [];
  return {
    mantle: true, thickness: spec.thickness, height: spec.height, edges: spec.edges ?? null, ramps: spec.ramps ?? null,
    long, longOf, rings, crossings, bosses: bossAt, L,
  };
}

/**
 * Mittellinie auf dem Mantel mit Lauflänge s: frame(s) → { P, T, H, B } (Länge 1), uOf(s)/sOf(u) zwischen Parameter u (Wandstelle z
 * bzw. Winkel) und Lauflänge. closed: Ring (u = 0 … 2π).
 */
function track(point, heightDir, u0, u1, du, closed) {
  const n = Math.max(2, Math.ceil((u1 - u0) / du)), us = [], cum = [];
  let prev = null, total = 0;
  for (let i = 0; i <= n; i++) {
    const u = u0 + (u1 - u0) * i / n, P = point(u).P;
    if (prev) total += Math.hypot(...sub(P, prev));
    us.push(u); cum.push(total); prev = P;
  }
  const lookup = (xs, ys, x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs.at(-1)) return ys.at(-1);
    let lo = 0, hi = xs.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; xs[m] <= x ? (lo = m) : (hi = m); }
    return ys[lo] + (ys[hi] - ys[lo]) * (x - xs[lo]) / ((xs[hi] - xs[lo]) || 1);
  };
  const uOf = s => lookup(cum, us, closed ? ((s % total) + total) % total : s);
  const sOf = u => lookup(us, cum, u);
  const cache = new Map(), h = du / 4;
  const frame = s => {
    const k = Math.round(s * 1e6);
    let f = cache.get(k);
    if (f) return f;
    const u = uOf(s), { P, N } = point(u);
    const a = closed || u - h >= u0 ? u - h : u, b = closed || u + h <= u1 ? u + h : u;
    const T = unit(sub(point(b).P, point(a).P)), H = heightDir(N), B = unit(cross(H, T));
    f = { P, T, H, B, N, u };
    cache.set(k, f);
    return f;
  };
  return { frame, uOf, sOf, length: total };
}

/**
 * Körper der Rippen auf dem Mantel.
 * @param resolved   resolveMantleRibs-Ergebnis
 * @param mantle     { at, L, zStart, zEnd, plane, flanges: { throat, mouth } }
 * @param outerTris  Dreiecke der Außenfläche (nur Mantel, ohne Stirnflächen)
 * @param wall       Wandstärke [mm]
 * @returns {{ surfaces, count, volume, overlap, bosses, droppedBosses, limitedBores, droppedRings, joints }}  joints: Überlappung über
 *   der Wand je Zylinder bzw. Kreuzung [{ id, overlap }] (in overlap enthalten)
 */
export function mantleRibBodies(resolved, mantle, outerTris, wall) {
  const out = { surfaces: [], count: 0, volume: 0, overlap: 0, bosses: 0, droppedBosses: 0, limitedBores: 0, droppedRings: 0, joints: [] };
  if (!resolved || !(wall > 0) || !(resolved.thickness > 0) || !(resolved.height > 0)) return out;
  const t = resolved.thickness, Hs = resolved.height, e = Math.min(EMBED_MAX, EMBED_FRACTION * wall), dip = Math.min(ROOT_DIP, e / 2);
  const hit = rayIndex(outerTris);
  // Lage der Wand (Abstand entlang H) unter dem Punkt P + a·B; null ohne Wand
  const wallAt = (f, a, H = f.H) => {
    const O = add(add(f.P, f.B, a), H, RAY_START), r = hit(O, H.map(v => -v), RAY_START + RAY_DEPTH);
    return r === null ? null : RAY_START - r;
  };
  // Grenzen in z: am Throat (bis in den Flansch), am Mund (Mundebene bzw. in den Mundflansch)
  const zLo = mantle.flanges?.throat ? mantle.zStart - FLANGE_OVERLAP : mantle.zStart;
  const zHi = mantle.plane ? (mantle.flanges?.mouth ? mantle.zEnd + FLANGE_OVERLAP : mantle.zEnd) : Infinity;
  const edgesOf = kind => {
    const ed = resolved.edges?.[kind] ?? {};
    return { rW: ed.root > 0 ? ed.root : 0, rK: ed.head > 0 ? Math.min(ed.head, t / 2) : 0 };
  };
  const pushBody = (name, path, rows, map, tol) => {
    const kept = simplifyMapped(path, rows, map, tol, t / 2);
    const { faces, ruled } = plateBody(kept.path, kept.path.map(() => t), kept.rows, { map, flip: false });
    const mapped = mapFaces(faces, map, false), triangles = mapped.flat();
    out.surfaces.push({ name, section: "wandrippen", oriented: true, rib: true, wallRib: true, mantle: true, triangles, faces: mapped, ruled });
    out.volume += volumeOf(triangles);
    out.overlap += embedded(kept.path, kept.rows, t);
    out.count++;
  };

  // Querschnitt einer Zeile an der Stelle s einer Mittellinie: Wand unter Mitte, Flanken und Kehlenfüßen; null ohne Wand oder
  // außerhalb der Grenzen in z. factor: Rampe (Anteil der Höhe), fit: Kehle an der Stirn im Zylinder
  const rowOf = (tr, kind, s, factor = 1, fit = 1) => {
    const f = tr.frame(s), { rW, rK } = edgesOf(kind);
    const ws = [-t / 2, 0, t / 2].map(a => wallAt(f, a));
    if (ws.some(w => w === null)) return null;
    const feet = rW > 0 ? [-t / 2 - rW * fit, t / 2 + rW * fit].map(a => wallAt(f, a) ?? ws[1]) : [];
    const bottom = Math.min(...ws, ...feet) - e, top = Math.max(ws[1] + Hs * factor, Math.max(...ws) + 1e-3);
    // Ecken des Querschnitts innerhalb der Grenzen in z
    const reach = t / 2 + rW;
    for (const [a, d] of [[-reach, bottom], [reach, bottom], [-t / 2, top], [t / 2, top]]) {
      const z = f.P[2] + a * f.B[2] + d * f.H[2];
      if (z < zLo - 1e-9 || z > zHi + 1e-9) return null;
    }
    return {
      w: ws[1], bottom, top,
      ...(rK > 0 ? { head: [{ a: rK, b: rK }, { a: rK, b: rK }] } : {}),
      ...(rW > 0 ? { root: feet.map((w, q) => ({ a: rW * fit, v: rW * fit, base: w - dip, slope: (w - ws[q ? 2 : 0]) / rW })) } : {}),
    };
  };
  const mapOf = tr => ([a, d, s]) => { const f = tr.frame(s); return add(add(f.P, f.B, a), f.H, d); };
  // Vor einem Zylinder neigt sich die Rippe entlang ihres Wegs, bis ihre Stirn parallel zur Achse A steht (H → A ohne den Anteil
  // quer): auf stark gekrümmter Wand (Seiten des Ovals) dreht die Wandnormale schon innerhalb des Zylinders merklich – die Stirn
  // senkrecht zur Wand liefe oben aus dem Zylinder hinaus (Spalt) bzw. auf die Bohrung zu. Übergang über den Radius des Zylinders.
  const leanOf = (tr, cuts, closed) => !cuts?.length ? tr : {
    ...tr,
    frame: s => {
      const f = tr.frame(s);
      let lam = 0, A = null;
      for (const c of cuts) {
        let d = Math.abs(s - c.s);
        if (closed) { d %= tr.length; d = Math.min(d, tr.length - d); }
        d -= c.rc;
        const l = d <= 0 ? 1 : d >= c.blend ? 0 : 0.5 * (1 + Math.cos(Math.PI * d / c.blend));
        if (l > lam) { lam = l; A = c.A; }
      }
      if (!(lam > 0)) return f;
      const G = unit(sub(A, f.B.map(v => v * dot(A, f.B))));
      return { ...f, H: unit(add(f.H.map(v => v * (1 - lam)), G, lam)) };
    },
  };
  // Stützstellen im Übergang vor den Zylindern (Lauflänge relativ zur Stirn, nach außen)
  const leanStations = cuts => cuts.flatMap(c => Array.from({ length: Math.ceil(c.blend / LEAN_STEP) }, (_, k) => (k + 1) * LEAN_STEP)
    .flatMap(d => [c.s - c.rc - d, c.s + c.rc + d]));
  // Wand um C (Normale N) als quadratische Fläche n(u, v) über der Tangentialebene, aus 3 × 3 Strahlen im Abstand r gemessen
  // (die Wand ist entlang der Mittellinie gekrümmt: über einer Kreuzung weicht sie merklich von der Tangentialebene ab)
  const wallPatch = (C, N, r) => {
    const E = unit(cross(N, Math.abs(N[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), F = cross(N, E);
    const w = (i, j) => wallAt({ P: add(add(C, E, i * r), F, j * r), B: E, H: N }, 0) ?? 0;
    const w00 = w(0, 0), wp0 = w(1, 0), wm0 = w(-1, 0), w0p = w(0, 1), w0m = w(0, -1);
    const cuu = (wp0 - 2 * w00 + wm0) / (2 * r * r), cvv = (w0p - 2 * w00 + w0m) / (2 * r * r);
    const cu = (wp0 - wm0) / (2 * r), cv = (w0p - w0m) / (2 * r);
    const cuv = (w(1, 1) - w(1, -1) - w(-1, 1) + w(-1, -1)) / (4 * r * r);
    return {
      above: (x, y, z) => {
        const d0 = x - C[0], d1 = y - C[1], d2 = z - C[2];
        const u = d0 * E[0] + d1 * E[1] + d2 * E[2], v = d0 * F[0] + d1 * F[1] + d2 * F[2];
        return d0 * N[0] + d1 * N[1] + d2 * N[2] > w00 + cu * u + cv * v + cuu * u * u + cvv * v * v + cuv * u * v;
      },
    };
  };

  // ---- Mittellinien
  const longs = resolved.long.map(l => ({
    ...l, tr: track(z => mantle.at(z, l.phi), N => N, l.from, l.to, TABLE_STEP, false),
  }));
  const planeH = N => { const h = [N[0], N[1], 0]; return Math.hypot(...h) > 1e-9 ? unit(h) : N; };
  // ebener Ring: Wandstelle z je Winkel, an der die Außenfläche die Ebene z = Z trifft (Halbieren; z der Außenfläche steigt mit der Wandstelle)
  // (Sekante im Intervall, das die Lösung einschließt – deutlich weniger Auswertungen als Halbieren)
  const zwOf = (Z, phi) => {
    let lo = mantle.uMin ?? 0, hi = mantle.L, flo = mantle.at(lo, phi).P[2] - Z, fhi = mantle.at(hi, phi).P[2] - Z;
    if (flo > 0 || fhi < 0) return null;
    for (let i = 0; i < 60 && hi - lo > 1e-7; i++) {
      // Regula falsi (Illinois), bei schlechtem Fortschritt halbieren
      let m = lo - flo * (hi - lo) / (fhi - flo);
      if (!(m > lo && m < hi) || i % 4 === 3) m = (lo + hi) / 2;
      const fm = mantle.at(m, phi).P[2] - Z;
      if (Math.abs(fm) < 1e-9) return m;
      if (fm < 0) { lo = m; flo = fm; } else { hi = m; fhi = fm; }
    }
    return (lo + hi) / 2;
  };
  const rings = [];
  for (const q of resolved.rings) {
    const plane = q.mode === "plane";
    if (plane && [0, 1, 2, 3].some(k => zwOf(q.z, k * Math.PI / 2) === null)) { out.droppedRings++; continue; }
    const point = phi => mantle.at(plane ? zwOf(q.z, phi) : q.z, phi);
    rings.push({ ...q, plane, tr: track(point, plane ? planeH : N => N, 0, 2 * Math.PI, TABLE_DEG * D2R, true) });
  }

  // ---- Zylinder an Kreuzungen: Achse entlang der Wandnormalen
  const cutsOf = new Map();   // id der Rippe → [{ s, rc, fit }]
  const builtBosses = [];     // für die Überlappung: Zylinder samt Rippenstirnen
  const addCut = (id, c) => { const list = cutsOf.get(id); list ? list.push(c) : cutsOf.set(id, [c]); };
  for (const b of resolved.bosses) {
    const l = longs.find(x => x.id === b.long), q = rings.find(x => x.id === b.ring);
    if (!l || !q) { out.droppedBosses++; continue; }
    const zw = q.plane ? zwOf(q.z, l.phi) : q.z;
    if (zw === null || zw < l.from || zw > l.to) { out.droppedBosses++; continue; }
    const { P: C, N: A } = mantle.at(zw, l.phi);
    const lf = l.tr.frame(l.tr.sOf(zw));
    const U = unit(sub(lf.T, A.map(v => v * dot(lf.T, A)))), V = cross(A, U);
    const R = b.d / 2, r = b.bore / 2;
    const disk = rad => Array.from({ length: BOSS_RING }, (_, k) => {
      const c = Math.cos(2 * Math.PI * k / BOSS_RING), s = Math.sin(2 * Math.PI * k / BOSS_RING);
      return wallAt({ P: C, B: [c * U[0] + s * V[0], c * U[1] + s * V[1], c * U[2] + s * V[2]], H: A }, rad, A);
    });
    const W = wallAt({ P: C, B: U, H: A }, 0, A), outer = disk(R);
    if (W === null || outer.some(w => w === null)) { out.droppedBosses++; continue; }
    const top = W + b.h, low = Math.min(W, ...outer), high = Math.max(W, ...outer);
    if (top < high + MIN_HEIGHT) { out.droppedBosses++; continue; }
    // ganzer Zylinder innerhalb der Grenzen in z
    const zs = [R, -R].flatMap(a => [low - e, top].map(d => C[2] + a * U[2] + d * A[2]));
    if (Math.min(...zs) < zLo || Math.max(...zs) > zHi) { out.droppedBosses++; continue; }
    const bottom = low - e;
    let bore = r > 0 ? top - b.depth : top;
    if (r > 0) {
      const highBore = Math.max(W, ...disk(r).map(w => w ?? W));
      if (bore < highBore) { bore = highBore; out.limitedBores++; }
      if (top - bore < 0.3) bore = top;
    }
    const rr = bore < top ? r : 0;
    const body = cylinderBody(`mantleBoss${b.id}`, C, A, U, V, R, rr, bottom, top, bore);
    for (const f of body.surfaces) f.mantle = true;
    out.surfaces.push(...body.surfaces);
    out.volume += body.volume;
    out.bosses++;
    const ends = [];
    // Rippenstirn im Zylinder: Ecken (± t/2) in der Wand; mit Kehle so tief, dass deren Fuß im Mantel liegt, aber vor der Bohrung
    for (const [rib, kind] of [[l, "long"], [q, "ring"]]) {
      const { rW } = edgesOf(kind);
      const base = Math.min(rr > 0 ? rr + 0.35 * (R - rr) : 0.5 * R, Math.sqrt(Math.max(0, R * R - t * t / 4)) - 0.05);
      let rc = base;
      if (rW > 0) {
        const lo = rr > 0 && bore < W + Hs ? rr + BORE_GAP : 0.2, full = Math.sqrt(Math.max(0, (R - 0.05) ** 2 - (t / 2 + rW) ** 2));
        rc = full >= lo ? Math.min(base, full) : Math.min(base, lo);
      }
      const s = rib === l ? l.tr.sOf(zw) : q.tr.sOf(l.phi);
      const cut = { s, rc, fit: rootFit(R, rc, t, rW), A, blend: Math.max(2, R) };
      addCut(rib.id, cut);
      ends.push({ rib, ...cut });
    }
    // Fuß in der Wand; über der Wand zählt overlapIn (unten)
    out.overlap += cylinderArea(R) * (W - bottom);
    builtBosses.push({ id: b.id, C, A, U, V, R, rr, top, bore, ends });
  }

  // ---- Längsrippen
  const rampLong = resolved.ramps?.long ?? { start: 0, end: 0, through: false, shape: "linear" };
  const curved = rampLong.shape !== "linear" && (rampLong.start > 0 || rampLong.end > 0);
  const rampFactor = (r, lo, hi, freeLo, freeHi) => {
    let Ls = freeLo ? r.start : 0, Le = freeHi ? r.end : 0;
    if (Ls + Le > hi - lo) { const k = (hi - lo) / (Ls + Le || 1); Ls *= k; Le *= k; }
    return x => Math.max(0, Math.min(rampShape(r.shape, x - lo, Ls, Hs), rampShape(r.shape, hi - x, Le, Hs)));
  };
  for (const l of longs) {
    const { rW } = edgesOf("long"), len = l.tr.length;
    const cuts = (cutsOf.get(l.id) ?? []).map(c => ({ ...c, a: c.s - c.rc, b: c.s + c.rc })).sort((p, q) => p.a - q.a);
    const tr = l.ltr = leanOf(l.tr, cuts, false);
    const m = Math.max(2, Math.ceil(len / (rW > 0 ? ROOT_STEP : STEP)));
    const rampLen = Math.max(rampLong.start, rampLong.end);
    const ends = [0, len, ...cuts.flatMap(c => [c.a, c.b])];
    const dense = curved ? ends.flatMap(a => Array.from({ length: Math.ceil(rampLen / ARC_STEP) * 2 + 1 }, (_, i) => a + (i - Math.ceil(rampLen / ARC_STEP)) * ARC_STEP)) : [];
    const inCut = s => cuts.some(c => s > c.a + 1e-6 && s < c.b - 1e-6);
    const stations = [...Array.from({ length: m + 1 }, (_, i) => len * i / m), ...ends, ...cuts.map(c => c.s), ...dense, ...leanStations(cuts)]
      .filter(s => s >= 0 && s <= len).sort((a, b) => a - b).filter((s, i, list) => i === 0 || s - list[i - 1] > 1e-6);
    const piece = s => {
      let lo = 0, hi = len;
      for (const c of cuts) { if (c.b <= s + 1e-6) lo = Math.max(lo, c.b); if (c.a >= s - 1e-6) hi = Math.min(hi, c.a); }
      return [lo, hi];
    };
    const fitAt = s => cuts.find(c => Math.abs(s - c.a) < 1e-6 || Math.abs(s - c.b) < 1e-6)?.fit ?? 1;
    const rowAt = (s, pieceOf = s) => {
      if (inCut(s)) return null;
      const [lo, hi] = piece(pieceOf);
      const factor = rampLong.through ? rampFactor(rampLong, 0, len, true, true)(s) : rampFactor(rampLong, lo, hi, lo <= 1e-6, hi >= len - 1e-6)(s);
      return rowOf(tr, "long", s, factor, fitAt(s));
    };
    l.rowAt = rowAt;
    const rows = stations.map(s => rowAt(s));
    // Übergänge ohne Zylinder (Throat, Mund, Wand zu Ende) genau suchen
    for (let k = stations.length - 2; k >= 0; k--) {
      if (!rows[k] === !rows[k + 1]) continue;
      const [a, b] = rows[k] ? [k, k + 1] : [k + 1, k];
      if (inCut(stations[b])) continue;
      let lo = stations[a], hi = stations[b], best = null;
      for (let it = 0; it < BISECTIONS; it++) {
        const mid = (lo + hi) / 2, r = rowAt(mid, stations[a]);
        if (r) { lo = mid; best = { s: mid, r }; } else hi = mid;
      }
      if (!best || Math.abs(best.s - stations[a]) < 1e-3) continue;
      stations.splice(k + 1, 0, best.s);
      rows.splice(k + 1, 0, best.r);
    }
    const map = mapOf(tr);
    let k = 0;
    while (k < rows.length) {
      if (!rows[k]) { k++; continue; }
      let q = k;
      while (q + 1 < rows.length && rows[q + 1]) q++;
      const path = stations.slice(k, q + 1).map(s => [0, s]), pr = rows.slice(k, q + 1);
      k = q + 1;
      if (path.length < 2 || path.at(-1)[1] - path[0][1] < MIN_RUN) continue;
      pushBody(`mantleLong${l.id}_${path[0][1].toFixed(0)}`, path, pr, map, curved ? ARC_TOL : SIMPLIFY);
      (l.pieces ??= []).push([path[0][1], path.at(-1)[1]]);
    }
  }

  // ---- Ringe: Stücke zwischen den Zylindern, ohne Zylinder vier Viertel (je mit eigener Stirn, sie stoßen stumpf aneinander)
  for (const q of rings) {
    const { rW } = edgesOf("ring"), len = q.tr.length;
    const cuts = (cutsOf.get(q.id) ?? []).map(c => ({ ...c, a: c.s - c.rc, b: c.s + c.rc })).sort((p, r) => p.s - r.s);
    const tr = q.ltr = leanOf(q.tr, cuts, true);
    // Stücke [lo, hi] in Lauflänge (über 0 hinweg fortlaufend)
    const pieces = cuts.length
      ? cuts.map((c, i) => { const nx = cuts[(i + 1) % cuts.length]; return { lo: c.b, hi: nx.a + (i + 1 === cuts.length ? len : 0), fitLo: c.fit, fitHi: nx.fit }; })
      : [0, 1, 2, 3].map(i => { const s0 = q.tr.sOf(Math.PI / 4 + i * Math.PI / 2); return { s0 }; })
        .map((p, i, all) => ({ lo: p.s0, hi: all[(i + 1) % 4].s0 + (i === 3 ? len : 0), fitLo: 1, fitHi: 1 }));
    const lean = leanStations(cuts).flatMap(x => [x - len, x, x + len]);
    const rows = [];
    let ok = true;
    for (const p of pieces) {
      const span = p.hi - p.lo;
      if (!(span >= MIN_RUN)) continue;
      const m = Math.max(2, Math.ceil(span / (rW > 0 ? ROOT_STEP : STEP)));
      const stations = [...Array.from({ length: m + 1 }, (_, i) => p.lo + span * i / m), ...lean.filter(x => x > p.lo && x < p.hi)]
        .sort((a, b) => a - b).filter((x, i, list) => i === 0 || x - list[i - 1] > 1e-6);
      const path = [], pr = [];
      for (const [i, x] of stations.entries()) {
        const r = rowOf(tr, "ring", x, 1, i === 0 ? p.fitLo : i === stations.length - 1 ? p.fitHi : 1);
        if (!r) { ok = false; break; }
        path.push([0, x]); pr.push(r);
      }
      if (!ok) break;
      rows.push({ path, pr });
    }
    if (!ok) { out.droppedRings++; continue; }
    const map = mapOf(tr);
    rows.forEach(({ path, pr }, i) => pushBody(`mantleRing${q.id}_${i}`, path, pr, map, SIMPLIFY));
    q.pieces = rows.map(({ path }) => [path[0][1], path.at(-1)[1]]);
  }

  // ---- Überlappung über der Wand an Zylindern und Kreuzungen (Kehlen, Kopfrundung, Rampen, Neigung der Ringe, Krümmung)
  const ringRow = (q, s, fit = 1) => rowOf(q.ltr, "ring", s, 1, fit);
  // gebautes Stück einer Rippe um die Stelle s (Ring: über 0 hinweg auf den Zweig um s verschoben) bzw. das, das bei s endet
  // (end: −1) oder beginnt (end: +1); null ohne
  const pieceAt = (rib, s, end = 0) => {
    const len = rib.tr.length, shifts = rings.includes(rib) ? [-len, 0, len] : [0];
    for (const [lo0, hi0] of rib.pieces ?? []) for (const k of shifts) {
      const lo = lo0 + k, hi = hi0 + k;
      if (end < 0 ? Math.abs(hi - s) < 1e-3 : end > 0 ? Math.abs(lo - s) < 1e-3 : s >= lo - 1e-6 && s <= hi + 1e-6) return [lo, hi];
    }
    return null;
  };
  const sym = v => [-v, v];
  for (const b of builtBosses) {
    const members = [(x, y, z) => {
      const r0 = x - b.C[0], r1 = y - b.C[1], r2 = z - b.C[2];
      const n = r0 * b.A[0] + r1 * b.A[1] + r2 * b.A[2];
      if (n > b.top) return false;
      const rad2 = r0 * r0 + r1 * r1 + r2 * r2 - n * n;
      return rad2 <= b.R * b.R && !(b.rr > 0 && n > b.bore && rad2 < b.rr * b.rr);
    }];
    // Zellgrenzen: entlang der Längsrippe (U) deren Stirnen und Flanken des Rings, quer (V) umgekehrt; hoch die Oberkanten
    const us = [-b.R, b.R, ...sym(b.rr)], vs = [-b.R, b.R, ...sym(b.rr)], hs = [-1, b.top, b.bore];
    for (const e of b.ends) {
      const isLong = longs.includes(e.rib);
      if (!e.rib.pieces?.length) continue;
      const ft = frameTable(e.rib.ltr.frame, e.s - b.R - 3, e.s + b.R + 3);
      const { rW } = edgesOf(isLong ? "long" : "ring");
      (isLong ? us : vs).push(...sym(e.rc));
      (isLong ? vs : us).push(...sym(t / 2), ...sym(t / 2 + rW * e.fit), ...sym(t / 2 + rW));
      // Stirn vor und hinter dem Zylinder, je mit ihrer Endzeile (Kehle angepasst)
      for (const side of [-1, 1]) {
        const piece = pieceAt(e.rib, e.s + side * e.rc, side);
        const row = piece && (isLong ? e.rib.rowAt(e.s + side * e.rc) : ringRow(e.rib, e.s + side * e.rc, e.fit));
        if (!row) continue;
        const tab = topTable(row, t / 2);
        hs.push(tab.top);
        members.push(ribMember(ft, tab, piece[0], piece[1]));
      }
    }
    const v = members.length > 1
      ? overlapIn(b.C, b.U, b.V, b.A, us, vs, [-1, Math.max(...hs) + 1, ...hs], wallPatch(b.C, b.A, b.R), members) : 0;
    out.overlap += v;
    out.joints.push({ id: b.id, overlap: v });
  }
  const withBoss = new Set(builtBosses.map(b => b.id));
  for (const c of resolved.crossings) {
    if (withBoss.has(c.id)) continue;
    const l = longs.find(x => x.id === c.long), q = rings.find(x => x.id === c.ring);
    if (!l?.pieces?.length || !q?.pieces?.length) continue;
    const zw = q.plane ? zwOf(q.z, l.phi) : q.z;
    if (zw === null || zw < l.from || zw > l.to) continue;
    const sA = l.tr.sOf(zw), sB = q.tr.sOf(l.phi);
    const pA = pieceAt(l, sA), pB = pieceAt(q, sB);
    const rowA = pA && l.rowAt(sA), rowB = pB && ringRow(q, sB);
    if (!rowA || !rowB) continue;
    const fA = l.ltr.frame(sA), fB = q.ltr.frame(sB), tabA = topTable(rowA, t / 2), tabB = topTable(rowB, t / 2);
    const { rW: rWA } = edgesOf("long"), { rW: rWB } = edgesOf("ring");
    // Quader im Rahmen des Rings (quer X, hoch Y, entlang Z): quer und hoch über dessen Querschnitt, entlang so weit, wie die
    // Längsrippe quer reicht; Zellgrenzen auf den Flanken beider Rippen und den Oberkanten
    const ys = [Math.min(rowB.bottom, 0), Math.max(tabB.top, dot(sub(add(fA.P, fA.H, tabA.top), fB.P), fB.H)) + 0.5];
    const tz = Math.max(0.1, Math.abs(dot(fB.T, fA.B))), z0 = -dot(sub(fB.P, fA.P), fA.B) / (dot(fB.T, fA.B) || 1);
    const reachZ = (tabA.reach + tabB.reach * Math.abs(dot(fB.B, fA.B)) + Math.max(...ys.map(Math.abs)) * Math.abs(dot(fB.H, fA.B))) / tz + OVERLAP_GRID;
    const zs = [z0 - reachZ, z0 + reachZ, ...[t / 2, t / 2 + rWA].flatMap(a => [z0 - a / tz, z0 + a / tz])];
    const xs = [-tabB.reach, tabB.reach, ...sym(t / 2), ...sym(t / 2 + rWB)];
    const yTops = [0, tabB.top, dot(sub(add(fA.P, fA.H, tabA.top), fB.P), fB.H)];
    const S = Math.hypot(tabB.reach, Math.max(...ys.map(Math.abs)), Math.abs(z0) + reachZ) + 2;
    const { N } = mantle.at(zw, l.phi);
    const v = overlapIn(fB.P, fB.B, fB.H, fB.T, xs, [...ys, ...yTops], zs, wallPatch(fA.P, N, Math.max(tabA.reach, tabB.reach)),
      [ribMember(frameTable(l.ltr.frame, sA - S, sA + S), tabA, ...pA), ribMember(frameTable(q.ltr.frame, sB - S, sB + S), tabB, ...pB)]);
    out.overlap += v;
    out.joints.push({ id: c.id, overlap: v });
  }
  return out;
}

/** Kennwerte der Mantelrippen für Volumen und Karte (wie die Wandrippen des Radialhorns); null ohne Körper. */
export const mantleStats = set => set && (set.count > 0 || set.bosses > 0) ? {
  count: set.count, bosses: set.bosses, overlap: set.overlap, volume: set.volume, limitedBores: set.limitedBores,
  droppedBosses: set.droppedBosses, droppedRings: set.droppedRings,
} : null;
