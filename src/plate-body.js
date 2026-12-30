// Senkrechte Platte entlang eines Wegs in der Draufsicht als geschlossener Körper aus ebenen Flächen: Grundlage der Lamellen
// (vanes.js) und der Wandrippen (wall-ribs.js). Dazu die Höhenabfrage gegen ein Dreiecksnetz (senkrechter Strahl), mit der
// beide ihre Unter- und Oberkante aus dem Netz des Horns lesen.
//
// Koordinaten wie horn-mesh.js: [x, h, z], Ursprung auf der Hornachse in der Throat-Ebene; der Weg ist [[x, z], …].

import { fitBSpline, evalBSpline } from "./export/bspline.js";

const SAME_NORMAL = 1e-9;      // Normalen gelten als gleich (ebene Fläche)
const SIMPLIFY_PLAN = 0.2;     // Ausdünnen der Plattenwege: Abweichung im Grundriss höchstens [mm]
const SIMPLIFY_HEIGHT = 0.2;   // … und an Ober- und Unterkante höchstens [mm]
const SIMPLIFY_ROOT = 0.02;    // … mit Kehle höchstens (ihr Fuß liegt nur ROOT_DIP unter der Fläche: mit 0,2 tauchte er zwischen
                               // den Stützstellen tiefer ein oder stand über der Fläche – die Kante der Kehle wellte sich) [mm]
const SIMPLIFY_ROOT_PLAN = 0.01; // … und im Grundriss (gebogene Querrippe am quer steigenden Deckel: die Sehnen des Vielecks lagen
                               // bis 0,2 mm neben dem Bogen, am Hang wurde daraus eine Welle der Kehlenkante) [mm]
const RULED_TOL = 0.2;         // Regelflächen (STEP): Abweichung des Splines von den Sehnen höchstens [mm] (= Ausdünnen)
const KINK_MIN = 2 * Math.PI / 180;   // Knick: Richtung dreht um mehr als 2° …
const KINK_RATIO = 3;                 // … und mehr als dreimal so stark wie an beiden Nachbarpunkten

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crossOf = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Dreieck so drehen, dass seine Normale in Richtung dir zeigt; entartete (Fläche 0) entfallen. */
export function oriented(a, b, c, dir) {
  const n = crossOf(sub(b, a), sub(c, a));
  if (Math.hypot(...n) < 1e-12) return [];
  return [n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2] >= 0 ? [a, b, c] : [a, c, b]];
}

/** Viereck a, b, c, d (in Umlaufreihenfolge) als zwei Dreiecke, nach dir orientiert. */
export const quad = (a, b, c, d, dir) => [...oriented(a, b, c, dir), ...oriented(a, c, d, dir)];

/** Rauminhalt eines geschlossenen, nach außen orientierten Dreiecksnetzes. */
export function volumeOf(tris) {
  let v = 0;
  for (const [a, b, c] of tris) {
    const n = crossOf(b, c);
    v += (a[0] * n[0] + a[1] * n[1] + a[2] * n[2]) / 6;
  }
  return v;
}

/** Normalen des Wegs (senkrecht zur Tangente, nach +x), aus den Nachbarpunkten; Länge 1. */
export function pathNormals(path) {
  return path.map((_, k) => {
    const a = path[Math.max(0, k - 1)], b = path[Math.min(path.length - 1, k + 1)];
    const tx = b[0] - a[0], tz = b[1] - a[1], len = Math.hypot(tx, tz) || 1;
    return [tz / len, -tx / len];
  });
}

/** Umriss der Platte in der Draufsicht: die beiden Seitenlinien (±Dicke/2 senkrecht zum Weg) [[x, z], …]; thickness: Zahl oder Dicke je Punkt. */
export function plateOutline(path, thickness) {
  const n = pathNormals(path), h = k => (Array.isArray(thickness) ? thickness[k] : thickness) / 2;
  return {
    left: path.map(([x, z], k) => [x - h(k) * n[k][0], z - h(k) * n[k][1]]),
    right: path.map(([x, z], k) => [x + h(k) * n[k][0], z + h(k) * n[k][1]]),
  };
}

/** Grundfläche der Platte in der Draufsicht (Länge × Dicke, mit veränderlicher Dicke) [mm²]. */
export function plateArea(path, widths) {
  let area = 0;
  for (let k = 0; k + 1 < path.length; k++) area += Math.hypot(path[k + 1][0] - path[k][0], path[k + 1][1] - path[k][1]) * (widths[k] + widths[k + 1]) / 2;
  return area;
}

/**
 * Geschlossene Platte: Seitenflächen senkrecht (aufeinanderfolgende Stücke gleicher Richtung zu einer ebenen Fläche
 * zusammengefasst), Deckel und Boden je Stück als Viereck (eben, wenn die Normalen gleich sind) sonst zwei Dreiecke,
 * Stirnflächen an beiden Enden.
 * @param path    Weg [[x, z], …], mindestens zwei Punkte
 * @param widths  Dicke je Punkt [mm]
 * @param rows    je Punkt { top, bottom }: Höhe h der Ober- und Unterkante (top > bottom); mit verrundeten Kanten dazu
 *                root und head (siehe shapeRow), gekippt dazu tilt und pivot (siehe tiltOf) – dann baut profileBody den Körper
 * @param options für ruled: { map, flip } (siehe ruledFaces)
 * @returns {{ triangles, faces, ruled }}  faces: ebene Flächen, je eine Liste von Dreiecken; ruled: dieselbe Platte aus
 *   Regelflächen (ruledFaces, für STEP)
 */
export function plateBody(path, widths, rows, options) {
  if (rows.some(r => rounded(r) || tiltOf(r))) return profileBody(path, widths, rows, options);
  const { left, right } = plateOutline(path, widths), norms = pathNormals(path);
  const at = (side, k, h) => [side[k][0], h, side[k][1]];
  const rowsP = rows.map((r, k) => ({ top: at(right, k, r.top), bottom: at(right, k, r.bottom) }));
  const rowsM = rows.map((r, k) => ({ top: at(left, k, r.top), bottom: at(left, k, r.bottom) }));
  const up = [0, 1, 0], down = [0, -1, 0];
  const K = path.length - 1, same = k => Math.hypot(norms[k][0] - norms[k + 1][0], norms[k][1] - norms[k + 1][1]) < SAME_NORMAL;

  // Seitenflächen: aufeinanderfolgende Stücke mit gleicher Richtung bilden eine ebene Fläche
  const side = (rowsS, dirOf, line) => {
    const faces = [];
    let current = null;
    const heading = k => { const dx = line[k + 1][0] - line[k][0], dz = line[k + 1][1] - line[k][1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
    for (let k = 0; k < K; k++) {
      const a = rowsS[k], b = rowsS[k + 1], tris = quad(a.bottom, b.bottom, b.top, a.top, dirOf(k));
      const [h0, h1] = k ? [heading(k - 1), heading(k)] : [[0, 0], [1, 1]];
      if (current && Math.hypot(h0[0] - h1[0], h0[1] - h1[1]) < SAME_NORMAL) current.push(...tris);
      else faces.push(current = tris);
    }
    return faces;
  };
  const faceDir = sign => k => [sign * (norms[k][0] + norms[k + 1][0]), 0, sign * (norms[k][1] + norms[k + 1][1])];
  // Deckel und Boden: Viereck, wenn die Normalen gleich sind (eben), sonst zwei Dreiecke
  const lid = (key, dir) => {
    const faces = [];
    for (let k = 0; k < K; k++) {
      const a = [rowsP[k][key], rowsP[k + 1][key], rowsM[k + 1][key], rowsM[k][key]];
      if (same(k)) faces.push(quad(...a, dir));
      else faces.push(oriented(a[0], a[1], a[2], dir), oriented(a[0], a[2], a[3], dir));
    }
    return faces;
  };
  const cap = (k, dir) => quad(rowsP[k].bottom, rowsM[k].bottom, rowsM[k].top, rowsP[k].top, dir);
  const tangent = k => { const a = path[Math.max(0, k - 1)], b = path[Math.min(K, k + 1)]; return [b[0] - a[0], 0, b[1] - a[1]]; };

  const faces = [
    ...side(rowsP, faceDir(1), right), ...side(rowsM, faceDir(-1), left),
    ...lid("top", up), ...lid("bottom", down),
    cap(0, tangent(0).map(v => -v)), cap(K, tangent(K)),
  ].filter(f => f.length);
  return { triangles: faces.flat(), faces, ruled: ruledFaces(rowsP, rowsM, norms, [cap(0, tangent(0).map(v => -v)), cap(K, tangent(K))], options) };
}

// ---------------------------------------------------------------------------------------------
// Verrundete Kanten: Kehle an der Wurzel, Rundung am Kopf

export const ARC_SEG = 6;        // Stücke je Viertelbogen (Kehle, Kopf)
export const ROOT_DIP = 0.15;    // Fuß der Kehle so weit unter der Wandfläche [mm]: sie schneidet die Wand unter flachem Winkel,
                                 // statt sie nur zu berühren (berührende Flächen vereint OpenCascade schlecht; mit 0,05 und
                                 // 0,1 scheiterte die Vereinigung je nach Kantenradius, auch mit Toleranz)

/**
 * Kehle ausblenden, wo sie in einen Zylinder läuft: Anteil 0 … 1 ihrer Höhe im Abstand d vor dem Zylindermantel (d ≤ 0: im
 * Zylinder, flach in der Wand; ab len voll). Quer bleibt sie gleich, die Fußfläche liegt unter der Wandfläche.
 */
const SLOPE_GAP = 0.01;   // Fuß der Kehle an der Flanke mindestens so weit über der Unterkante [mm]
const SLOPE_MIN_V = 0.05; // geschert erst ab dieser Kehlenhöhe [mm]
const SLOPE_MAX = 1;      // … und höchstens bis zu dieser Steigung (45°; an der Kantenrundung weicht die Wand quer steiler zurück)

/**
 * Kehle an der Stirn einer Rippe im Zylinder (Radius R, Stirn im Abstand rho von der Achse, Dicke t, Kehle rW): Anteil, auf den
 * sie verkleinert wird, damit ihr Fuß (± (t/2 + rW·f)) im Mantel liegt; höchstens 1, mindestens MIN_FIT.
 */
export const rootFit = (R, rho, t, rW) => !(rW > 0) ? 1
  : Math.max(0.05, Math.min(1, (Math.sqrt(Math.max(0, (R - 0.05) ** 2 - rho * rho)) - t / 2) / rW));

/** Hat die Zeile eine Kehle oder Kopfrundung? */
const rounded = r => !!(r.root?.some(s => s?.a > 0) || r.head?.some(s => s?.a > 0));

/**
 * Gekippte Zeile (Rippe senkrecht zur Wand): die Hochachse des Querschnitts ist die Wandnormale N = (tilt, lean, c) in
 * (Normale des Wegs n, Richtung des Wegs t, Höhe) – tilt quer, lean entlang des Wegs, c = √(1 − tilt² − lean²). Der Querschnitt
 * steht senkrecht zur Richtung der Rippe auf der Fläche T = (0, 1, −lean/c) (dort steigt die Fläche um −lean/c): quer zeigt
 * B = T × N (nach +n). Ein Punkt (o, h) liegt bei P + o·B + (h − pivot)·N, P = (Weg, pivot). Ohne lean bleibt der Querschnitt
 * in seiner senkrechten Ebene, um (0, pivot) gedreht. null: nicht gekippt.
 */
export function tiltOf(row) {
  const s = row?.tilt || 0, l = row?.lean || 0;
  if (!(s || l) || !Number.isFinite(s) || !Number.isFinite(l)) return null;
  const c = Math.sqrt(Math.max(1e-12, 1 - s * s - l * l));
  const b = [c + l * l / c, -s * l / c, -s], bl = Math.hypot(...b);
  return { s, l, c, p: row.pivot ?? 0, B: b.map(v => v / bl) };
}
/** Punkt (o, h) des Querschnitts einer gekippten Zeile in (quer, hoch) seiner Ebene – den Versatz entlang des Wegs (lean) ohne;
 *  ungekippt unverändert. */
export function tiltPoint(tl, o, h) {
  if (!tl) return [o, h];
  const d = h - tl.p;
  return [o * tl.B[0] + d * tl.s, tl.p + o * tl.B[2] + d * tl.c];
}
/** Punkt (o, h) des Querschnitts einer gekippten Zeile als (entlang n, entlang t, Höhe). */
export function framePoint(tl, o, h) {
  const d = h - tl.p;
  return [o * tl.B[0] + d * tl.s, o * tl.B[1] + d * tl.l, tl.p + o * tl.B[2] + d * tl.c];
}

/**
 * Querschnitt einer Zeile auf zulässige Werte bringen. Je Seite (0: links = −Normale, 1: rechts = +Normale):
 *   root { a, v, base, slope }: Kehle – quer a (von der Flanke nach außen), hoch v (über der Fläche), Fuß auf der Höhe base
 *     (Wandfläche minus ROOT_DIP); slope: Steigung der Fläche von der Flanke nach außen (dh/da) – die Viertelellipse wird daran
 *     geschert, sie liegt am Fuß tangential an der geneigten Fläche und oben an der Flanke; darunter senkrecht bis zur
 *     Unterkante (in der Wand)
 *   head { a, b }: Kopfrundung – quer a (≤ halbe Dicke; = halbe Dicke: vollrund), hoch b
 * Quer bleibt a je Körper gleich (keine zusammenfallenden Punkte); wo die Höhe nicht reicht (Rampe, Zylinder), werden die
 * Höhen v und b anteilig gestaucht – die Kehle wird flach und verschwindet in der Wand.
 * @param hw  halbe Dicke [mm]
 * @returns {{ top, bottom, root: { a, v, base, slope }[], head: { a, b }[] }}
 */
export function shapeRow(row, hw) {
  const { top, bottom } = row;
  const side = s => {
    const r = row.root?.[s], h = row.head?.[s];
    const ra = r?.a > 0 ? r.a : 0, ha = h?.a > 0 ? Math.min(h.a, hw) : 0;
    const base = ra > 0 ? Math.min(Math.max(r.base, bottom), top) : bottom;
    // Fuß an der Flanke (base − slope·a) zwischen Unterkante und Oberkante
    let v = ra > 0 ? Math.max(0, r.v ?? ra) : 0, b = ha > 0 ? Math.max(0, h.b ?? ha) : 0;
    // ohne nennenswerte Kehle ungeschert (fast zusammenfallende Punkte ließen die STEP-Flächen nicht schließen)
    const slope = v >= SLOPE_MIN_V && Number.isFinite(r.slope)
      ? Math.min(Math.max(r.slope, -SLOPE_MAX, (base - top) / ra), SLOPE_MAX, (base - bottom - SLOPE_GAP) / ra) : 0;
    const avail = Math.max(0, top - (base - slope * ra));
    if (v + b > avail) { const k = avail / (v + b); v *= k; b *= k; }
    return { root: { a: ra, v, base, slope }, head: { a: ha, b } };
  };
  const L = side(0), R = side(1);
  return { top, bottom, root: [L.root, R.root], head: [L.head, R.head] };
}

/**
 * Höhe der Oberfläche des Querschnitts im Abstand o quer zum Weg (−: links, +: rechts) oder null außerhalb – für das Raster
 * der Überlappung (wall-ribs.js). Über der Kehle die Ellipse, über dem Kopf die Rundung.
 */
export function profileTop(row, hw, o) {
  const tl = tiltOf(row);
  if (tl) {
    // gekippt: oberster Schnitt der Senkrechten bei o mit dem gedrehten Umlauf (ohne den Versatz entlang des Wegs – fürs Raster)
    const { pts } = profileLoop(row, hw, loopFlags(row, hw));
    const w = pts.map(([a, h]) => tiltPoint(tl, a, h));
    let best = null;
    w.forEach((p, i) => {
      const q = w[(i + 1) % w.length], lo = Math.min(p[0], q[0]), hi = Math.max(p[0], q[0]);
      if (o < lo || o > hi || hi - lo < 1e-12) return;
      const y = p[1] + (q[1] - p[1]) * (o - p[0]) / (q[0] - p[0]);
      if (best === null || y > best) best = y;
    });
    return best;
  }
  const s = shapeRow(row, hw), side = o < 0 ? 0 : 1, d = Math.abs(o);
  const r = s.root[side], h = s.head[side];
  if (d > hw + r.a) return null;
  if (d > hw) { const u = (hw + r.a - d) / r.a; return r.base - r.slope * r.a * u + r.v - r.v * Math.sqrt(Math.max(0, 1 - u * u)); }
  if (h.a > 0 && d > hw - h.a) { const u = (d - (hw - h.a)) / h.a; return s.top - h.b + h.b * Math.sqrt(Math.max(0, 1 - u * u)); }
  return s.top;
}

/** Flags für profileLoop aus einer einzelnen Zeile (welche Kehlen und Rundungen sie hat, vollrund). */
function loopFlags(row, hw) {
  const root = [0, 1].map(s => row.root?.[s]?.a > 0), head = [0, 1].map(s => row.head?.[s]?.a > 0);
  return { root, head, full: head[0] && head[1] && Math.min(row.head[0].a, hw) + Math.min(row.head[1].a, hw) >= 2 * hw - 1e-9 };
}

/**
 * Umlauf des Querschnitts [[o, h], …] gegen den Uhrzeigersinn (o nach rechts, h nach oben), beginnend unten rechts, und
 * die Ecken (Grenzen zwischen glatten Flächen). Die Punktzahl hängt nur an flags (welche Kehlen und Rundungen es gibt).
 */
function profileLoop(row, hw, flags) {
  const s = shapeRow(row, hw), pts = [], corner = [];
  const push = (p, c) => { pts.push(p); corner.push(c); };
  const ang = i => Math.PI / 2 * i / ARC_SEG;
  // rechts nach oben
  const R = s.root[1], HR = s.head[1], L = s.root[0], HL = s.head[0];
  if (flags.root[1]) {
    push([hw + R.a, s.bottom], true);
    push([hw + R.a, R.base], true);
    for (let i = 1; i <= ARC_SEG; i++) push([hw + R.a - R.a * Math.sin(ang(i)), R.base - R.slope * R.a * Math.sin(ang(i)) + R.v - R.v * Math.cos(ang(i))], i === ARC_SEG);
  } else push([hw, s.bottom], true);
  if (flags.head[1]) {
    push([hw, s.top - HR.b], true);
    for (let j = 1; j <= ARC_SEG; j++) push([hw - HR.a + HR.a * Math.cos(ang(j)), s.top - HR.b + HR.b * Math.sin(ang(j))], j === ARC_SEG && !flags.full);
  } else push([hw, s.top], true);
  // links nach unten
  if (flags.head[0]) {
    for (let j = flags.full ? ARC_SEG - 1 : ARC_SEG; j >= 0; j--) push([-hw + HL.a - HL.a * Math.cos(ang(j)), s.top - HL.b + HL.b * Math.sin(ang(j))], j === ARC_SEG || j === 0);
  } else push([-hw, s.top], true);
  if (flags.root[0]) {
    for (let i = ARC_SEG; i >= 0; i--) push([-hw - L.a + L.a * Math.sin(ang(i)), L.base - L.slope * L.a * Math.sin(ang(i)) + L.v - L.v * Math.cos(ang(i))], i === ARC_SEG || i === 0);
    push([-hw - L.a, s.bottom], true);
  } else push([-hw, s.bottom], true);
  return { pts, corner };
}

/** Liegen die Punkte in einer Ebene (Abstand < 1e-7 mm)? Normale aus den Dreiecken. */
function planeOfTris(tris) {
  let n = [0, 0, 0];
  for (const [a, b, c] of tris) { const m = crossOf(sub(b, a), sub(c, a)); n = [n[0] + m[0], n[1] + m[1], n[2] + m[2]]; }
  const l = Math.hypot(...n);
  if (!(l > 1e-12)) return null;
  n = n.map(v => v / l);
  const o = tris[0][0], off = dot(o, n);
  return tris.every(t => t.every(p => Math.abs(dot(p, n) - off) < 1e-7)) ? { n, off } : null;
}

/**
 * Platte mit verrundetem Querschnitt (Kehle an der Wurzel, Rundung am Kopf; profileLoop). Aufbau wie plateBody: Flächen je
 * Stück und Seite des Querschnitts (ebene Nachbarstücke zusammengefasst), Stirnflächen als Fächer um einen Punkt knapp über
 * der Unterkante (der Querschnitt ist von dort aus sternförmig: die Kehlen sind von unten sichtbar). Für STEP je glatter Fläche
 * des Querschnitts (zwischen zwei Ecken) und Abschnitt ein Gitter: die Bögen als Gitter aus ARC_SEG + 1 Zeilen.
 */
function profileBody(path, widths, rows, { map = p => p, flip = false } = {}) {
  const norms = pathNormals(path), K = path.length - 1;
  const hws = widths.map(w => w / 2);
  const flags = {
    root: [0, 1].map(s => rows.some(r => r.root?.[s]?.a > 0)),
    head: [0, 1].map(s => rows.some(r => r.head?.[s]?.a > 0)),
  };
  // vollrund: beide Rundungen treffen sich oben in der Mitte (überall, a ist je Körper gleich)
  flags.full = flags.head[0] && flags.head[1] && rows.every((r, k) => Math.min(r.head[0].a, hws[k]) + Math.min(r.head[1].a, hws[k]) >= 2 * hws[k] - 1e-9);
  // Kehle auf einer Seite nur, wo sie es überall gibt (Punktzahl je Körper gleich)
  const fixed = rows.map(r => ({
    ...r,
    root: [0, 1].map(s => flags.root[s] ? { a: 0, v: 0, base: r.bottom, ...r.root?.[s] } : null),
    head: [0, 1].map(s => flags.head[s] ? { a: 0, b: 0, ...r.head?.[s] } : null),
  }));
  const loops = fixed.map((r, k) => profileLoop(r, hws[k], flags));
  const corner = loops[0].corner, N = loops[0].pts.length;
  const tilts = rows.map(tiltOf);
  // gekippt: entlang n und t (t = Richtung des Wegs im Grundriss) und in der Höhe
  const at = (k, [o0, h0]) => {
    const n = norms[k];
    if (!tilts[k]) return [path[k][0] + o0 * n[0], h0, path[k][1] + o0 * n[1]];
    const [a, b, h] = framePoint(tilts[k], o0, h0);
    return [path[k][0] + a * n[0] - b * n[1], h, path[k][1] + a * n[1] + b * n[0]];
  };
  const lines = Array.from({ length: N }, (_, i) => loops.map((l, k) => at(k, l.pts[i])));
  // Außenrichtung des Stücks i → i+1 des Querschnitts in Zeile k (3D); null, wenn es dort keine Länge hat
  const outDir = (i, k) => {
    const p = loops[k].pts[i], q = loops[k].pts[(i + 1) % N], dO = q[0] - p[0], dH = q[1] - p[1];
    if (Math.hypot(dO, dH) < 1e-12) return null;
    // (dH, −dO) quer/hoch; gekippt nO·B + nH·N
    const tl = tilts[k], n = norms[k];
    if (!tl) return [dH * n[0], -dO, dH * n[1]];
    const a = dH * tl.B[0] - dO * tl.s, b = dH * tl.B[1] - dO * tl.l, h = dH * tl.B[2] - dO * tl.c;
    return [a * n[0] - b * n[1], h, a * n[1] + b * n[0]];
  };

  // Flächen je Seite des Querschnitts; ebene Nachbarstücke zusammengefasst
  const faces = [];
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    let current = null, plane = null;
    for (let k = 0; k < K; k++) {
      const d0 = outDir(i, k), d1 = outDir(i, k + 1), dir = d0 && d1 ? d0.map((v, q) => v + d1[q]) : d0 ?? d1;
      if (!dir) continue;
      const a = lines[i][k], b = lines[i][k + 1], c = lines[j][k + 1], d = lines[j][k];
      const tris = quad(a, b, c, d, dir);
      if (!tris.length) continue;
      const pl = planeOfTris(tris);
      if (pl && current && plane && Math.hypot(...pl.n.map((v, q) => v - plane.n[q])) < SAME_NORMAL && Math.abs(pl.off - plane.off) < 1e-7) { current.push(...tris); continue; }
      if (pl) { faces.push(current = tris); plane = pl; }
      else { for (const t of tris) faces.push([t]); current = null; plane = null; }
    }
  }
  // Stirnflächen: Fächer um einen Punkt knapp über der Unterkante in der Mitte
  const tangent = k => { const a = path[Math.max(0, k - 1)], b = path[Math.min(K, k + 1)]; return [b[0] - a[0], 0, b[1] - a[1]]; };
  const cap = (k, dir) => {
    const s = shapeRow(fixed[k], hws[k]);
    const lows = [s.top, ...s.root.filter(r => r && r.a > 0).flatMap(r => [r.base, r.base - r.slope * r.a])].map(h => h - s.bottom);
    const hub = at(k, [0, s.bottom + Math.min(0.05, ...lows.map(v => v / 2))]);
    const ring = loops[k].pts.map(p => at(k, p));
    return ring.flatMap((p, i) => oriented(hub, p, ring[(i + 1) % N], dir));
  };
  const caps = [cap(0, tangent(0).map(v => -v)), cap(K, tangent(K))];
  faces.push(...caps.filter(c => c.length));

  // STEP: je glatter Fläche (zwischen zwei Ecken) und Abschnitt ein Gitter, Stirnflächen wie bei ruledFaces
  const mapped = lines.map(l => l.map(map));
  const cornerIdx = corner.flatMap((c, i) => c ? [i] : []);
  const cuts = ruledCuts(cornerIdx.map(i => mapped[i]));
  const ruled = [];
  for (let c = 0; c + 1 < cuts.length; c++) {
    const a = cuts[c], b = cuts[c + 1], m = Math.floor((a + b) / 2), along = commonParams(cornerIdx.map(i => mapped[i].slice(a, b + 1)));
    cornerIdx.forEach((from, q) => {
      const to = cornerIdx[(q + 1) % cornerIdx.length];
      const idx = [];
      for (let i = from; ; i = (i + 1) % N) { idx.push(i); if (i === to) break; }
      // Außenrichtung: Summe über die Stücke dieser Fläche in der mittleren Zeile
      const dir = idx.slice(0, -1).reduce((s, i) => { const d = outDir(i, m) ?? outDir(i, Math.min(K, m + 1)) ?? [0, 0, 0]; return s.map((v, w) => v + d[w]); }, [0, 0, 0]);
      const local = idx.map(i => lines[i].slice(a, b + 1));
      const sign = Math.sign(dot(gridArea(local), dir)) * (flip ? -1 : 1);
      ruled.push({ grid: idx.map(i => mapped[i].slice(a, b + 1)), sign: sign || 1, along });
    });
  }
  // nicht mehr eben (Seitenrippen an gekrümmter Wand): je Dreieck eine Fläche; corners: jeder Punkt ist eine Ecke (Mittelpunkt
  // des Fächers, Punkte der Bögen), sonst fänden die Ränder der Gitter keine passenden Kanten
  for (const tris of caps.filter(t => t.length)) {
    const m2 = tris.map(tri => { const q = tri.map(map); return flip ? [q[0], q[2], q[1]] : q; });
    if (flatTriangles(m2)) ruled.push({ triangles: m2 });
    else for (const tri of m2) ruled.push({ triangles: [tri], corners: true });
  }
  return { triangles: faces.flat(), faces, ruled };
}

/**
 * Lage der Zeilen eines Wegs in der Welt: je Punkt k eine Funktion (o, h) → Weltpunkt – quer o, hoch h wie profileBody (auch
 * gekippt), dann map. Für chainBody: Abschnitte mit je eigener Abbildung lassen sich so zu einer Kette verbinden.
 */
export function stationPlaces(path, rows, map = p => p) {
  const norms = pathNormals(path), tilts = rows.map(tiltOf);
  return path.map((P, k) => (o0, h0) => {
    const n = norms[k];
    if (!tilts[k]) return map([P[0] + o0 * n[0], h0, P[1] + o0 * n[1]]);
    const [a, b, h] = framePoint(tilts[k], o0, h0);
    return map([P[0] + a * n[0] - b * n[1], h, P[1] + a * n[1] + b * n[0]]);
  });
}

/**
 * Platte entlang einer Kette von Zeilen, deren Lage je Zeile eine eigene Abbildung bestimmt (Ring über die Kante: Deckelstück,
 * Ecke, Seite und weiter über die andere Seite), als EIN Körper. Querschnitt wie profileBody (Kehle, Kopf, gekippt).
 * Orientierung aus den Richtungen in der Welt (Ableitung der Abbildung je Zeile), Flächen und STEP-Gitter in Weltkoordinaten.
 * Früher waren Deckel, Ecke und Seite eigene Körper mit deckungsgleichen Stirnflächen: in der Ansicht ein Spalt, im CAD Linien,
 * beim Vereinen Probleme.
 * @param stations  [{ row, width, place(o, h) → Weltpunkt }] in Laufrichtung, ohne doppelte Zeilen
 * @param closed    geschlossener Ring: die letzte Zeile schließt an die erste an, keine Stirnflächen
 * @returns {{ triangles, faces, ruled }} in Weltkoordinaten
 */
export function chainBody(stations, { closed = false } = {}) {
  const rows = stations.map(s => s.row), hws = stations.map(s => s.width / 2), K = stations.length - 1;
  const flags = {
    root: [0, 1].map(s => rows.some(r => r.root?.[s]?.a > 0)),
    head: [0, 1].map(s => rows.some(r => r.head?.[s]?.a > 0)),
  };
  flags.full = flags.head[0] && flags.head[1] && rows.every((r, k) => Math.min(r.head[0].a, hws[k]) + Math.min(r.head[1].a, hws[k]) >= 2 * hws[k] - 1e-9);
  const fixed = rows.map(r => ({
    ...r,
    root: [0, 1].map(s => flags.root[s] ? { a: 0, v: 0, base: r.bottom, ...r.root?.[s] } : null),
    head: [0, 1].map(s => flags.head[s] ? { a: 0, b: 0, ...r.head?.[s] } : null),
  }));
  const loops = fixed.map((r, k) => profileLoop(r, hws[k], flags));
  const corner = loops[0].corner, N = loops[0].pts.length;
  const lines = Array.from({ length: N }, (_, i) => loops.map((l, k) => stations[k].place(...l.pts[i])));
  const next = k => closed ? (k + 1) % (K + 1) : k + 1, segs = closed ? K + 1 : K;
  // Außenrichtung des Stücks i → i+1 des Querschnitts in Zeile k: Normale im Querschnitt, durch die Abbildung geschoben
  const outDir = (i, k) => {
    const p = loops[k].pts[i], q = loops[k].pts[(i + 1) % N], dO = q[0] - p[0], dH = q[1] - p[1], l = Math.hypot(dO, dH);
    if (l < 1e-12) return null;
    const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], eps = 1e-3;
    return sub(stations[k].place(m[0] + eps * dH / l, m[1] - eps * dO / l), stations[k].place(...m));
  };
  // Orientierung topologisch: alle Vierecke mit derselben Umlaufregel (Querschnitt i → i+1, Kette k → k+1), ein gemeinsames
  // Vorzeichen aus der Mehrheit der Außenrichtungen. Einzeln nach der Außenrichtung orientiert kippten Vierecke, wo die
  // Abbildung örtlich spiegelt (Ecke um eine scharfe Kante: kleiner Radius, Punkte der Kehle jenseits des Mittelpunkts)
  const tri = (a, b, c) => Math.hypot(...crossOf(sub(b, a), sub(c, a))) < 1e-12 ? [] : [[a, b, c]];
  let vote = 0;
  for (let i = 0; i < N; i++) for (let k = 0; k < segs; k++) {
    const k1 = next(k), j = (i + 1) % N, d = outDir(i, k) ?? outDir(i, k1);
    if (!d) continue;
    const n = crossOf(sub(lines[i][k1], lines[j][k]), sub(lines[j][k1], lines[i][k]));
    vote += Math.sign(dot(n, d));
  }
  const flipAll = vote < 0;
  const quadOf = (a, b, c, d) => flipAll ? [...tri(a, c, b), ...tri(a, d, c)] : [...tri(a, b, c), ...tri(a, c, d)];
  const faces = [];
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    let current = null, plane = null;
    for (let k = 0; k < segs; k++) {
      const k1 = next(k);
      const tris = quadOf(lines[i][k], lines[i][k1], lines[j][k1], lines[j][k]);
      if (!tris.length) continue;
      const pl = planeOfTris(tris);
      if (pl && current && plane && Math.hypot(...pl.n.map((v, q) => v - plane.n[q])) < SAME_NORMAL && Math.abs(pl.off - plane.off) < 1e-7) { current.push(...tris); continue; }
      if (pl) { faces.push(current = tris); plane = pl; }
      else { for (const t of tris) faces.push([t]); current = null; plane = null; }
    }
  }
  const caps = [];
  if (!closed) {
    // Stirnflächen: Fächer um einen Punkt knapp über der Unterkante in der Mitte, nach außen entlang der Kette
    const hubOf = k => {
      const s = shapeRow(fixed[k], hws[k]);
      const lows = [s.top, ...s.root.filter(r => r && r.a > 0).flatMap(r => [r.base, r.base - r.slope * r.a])].map(h => h - s.bottom);
      return [0, s.bottom + Math.min(0.05, ...lows.map(v => v / 2))];
    };
    const cap = (k, other) => {
      const hub = hubOf(k), c = stations[k].place(...hub), dir = sub(c, stations[other].place(...hubOf(other)));
      const ring = lines.map(l => l[k]);
      return ring.flatMap((p, i) => oriented(c, p, ring[(i + 1) % N], dir));
    };
    caps.push(cap(0, Math.min(1, K)), cap(K, Math.max(0, K - 1)));
    faces.push(...caps.filter(c => c.length));
  }

  // STEP: je glatter Fläche des Querschnitts und Abschnitt ein Gitter (wie profileBody); geschlossen mit der ersten Zeile am Ende
  const ext = closed ? lines.map(l => [...l, l[0]]) : lines;
  const cornerIdx = corner.flatMap((c, i) => c ? [i] : []);
  const cuts = ruledCuts(cornerIdx.map(i => ext[i]));
  // geschlossen ohne Knick: eine einzige Fläche stieße mit Anfang und Ende an sich selbst (Naht doppelt) – in der Mitte teilen
  if (closed && cuts.length === 2) cuts.splice(1, 0, Math.floor(cuts[1] / 2));
  const ruled = [];
  for (let c = 0; c + 1 < cuts.length; c++) {
    const a = cuts[c], b = cuts[c + 1], along = commonParams(cornerIdx.map(i => ext[i].slice(a, b + 1)));
    cornerIdx.forEach((from, q) => {
      const to = cornerIdx[(q + 1) % cornerIdx.length];
      const idx = [];
      for (let i = from; ; i = (i + 1) % N) { idx.push(i); if (i === to) break; }
      // Zellen wie die Vierecke oben (entlang der Kette × Querschnitt): dasselbe gemeinsame Vorzeichen
      const grid = idx.map(i => ext[i].slice(a, b + 1));
      ruled.push({ grid, sign: flipAll ? -1 : 1, along });
    });
  }
  for (const tris of caps.filter(t => t.length)) {
    if (flatTriangles(tris)) ruled.push({ triangles: tris });
    else for (const tri of tris) ruled.push({ triangles: [tri], corners: true });
  }
  return { triangles: faces.flat(), faces, ruled };
}

/**
 * Dieselbe Platte als wenige glatte Flächen für STEP: Seiten, Ober- und Unterseite je Abschnitt eine Regelfläche (Gitter aus
 * zwei Zeilen; der STEP-Schreiber legt einen kubischen B-Spline durch die Wegpunkte), die Stirnflächen eben. OpenCascade
 * vereint eine Rippe aus 18 solchen Flächen ≈ 7× schneller als aus 286 ebenen Stücken (Messung: Ringrippe gegen das Horn
 * 64 → 9,4 s). Abschnitte so, dass der Spline höchstens RULED_TOL von den Sehnen zwischen den Wegpunkten (der Form aus
 * ebenen Stücken) abweicht und an echten Knicken (ruledCuts) – also an Stufen (Ring über der Hornkante), Rampenenden, Spitzen.
 * Ein Spline über eine Stufe schwang bis 19 mm über; eine lineare Fläche (exakt die ebenen Stücke, aber nur C0) vereinte
 * OpenCascade nicht.
 * @param options.map   Abbildung lokaler Punkte in die Welt (Seitenrippen), sonst unverändert
 * @param options.flip  die Abbildung dreht die Orientierung um
 * @returns {({ grid, sign, along } | { triangles })[]}  grid[0], grid[1]: die beiden Zeilen; sign: +1, wenn die Flächennormale
 *   des Gitters (Su × Sv, u entlang der Zeilen, v quer) nach außen zeigt, sonst −1; along: gemeinsame Parameter (commonParams)
 */
function ruledFaces(rowsP, rowsM, norms, caps, { map = p => p, flip = false } = {}) {
  const up = [0, 1, 0];
  const local = [rowsP.map(r => r.bottom), rowsP.map(r => r.top), rowsM.map(r => r.top), rowsM.map(r => r.bottom)];
  const lines = local.map(l => l.map(map));
  const cuts = ruledCuts(lines);

  // Orientierung lokal bestimmt (dort sind die Richtungen bekannt), die Abbildung kehrt sie höchstens um
  const sign = (grid, dir) => Math.sign(dot(gridArea(grid), dir)) * (flip ? -1 : 1);
  const out = [];
  for (let c = 0; c + 1 < cuts.length; c++) {
    const a = cuts[c], b = cuts[c + 1], m = Math.floor((a + b) / 2), along = commonParams(lines.map(l => l.slice(a, b + 1)));
    const n = [norms[m][0] + norms[m + 1][0], 0, norms[m][1] + norms[m + 1][1]];
    for (const [i, j, dir] of [[0, 1, n], [3, 2, n.map(v => -v)], [1, 2, up], [0, 3, up.map(v => -v)]]) {
      const grid = [local[i].slice(a, b + 1), local[j].slice(a, b + 1)];
      out.push({ grid: [lines[i].slice(a, b + 1), lines[j].slice(a, b + 1)], sign: sign(grid, dir), along });
    }
  }
  // Stirnflächen: nach der Abbildung nicht mehr eben → zwei Dreiecke
  for (const tris of caps.filter(c => c.length)) {
    const mapped = tris.map(tri => { const q = tri.map(map); return flip ? [q[0], q[2], q[1]] : q; });
    if (flatTriangles(mapped)) out.push({ triangles: mapped });
    else for (const tri of mapped) out.push({ triangles: [tri] });
  }
  return out;
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Gemeinsame Parameter 0 … 1 entlang gleich langer Punktzüge: Mittel ihrer Sehnenlängen-Parameter. Alle Regelflächen eines
 * Abschnitts bekommen dieselben (`along`) – mit je eigenen Parametern passten die gemeinsamen Kanten von Seite und Ober- bzw.
 * Unterseite bei langen Abschnitten mit Rampe nicht genau aufeinander, und OpenCascade konnte die Rippen nicht vereinen.
 */
export function commonParams(lines) {
  const sum = lines[0].map(() => 0);
  let used = 0;
  for (const l of lines) {
    const d = l.map((p, k) => k ? Math.hypot(...sub(p, l[k - 1])) : 0);
    const total = d.reduce((x, y) => x + y, 0);
    if (!(total > 0)) continue;
    let acc = 0;
    d.forEach((v, k) => { acc += v; sum[k] += acc / total; });
    used++;
  }
  return used ? sum.map(v => v / used) : sum.map((_, k) => k / (sum.length - 1));
}

/**
 * Teilungsstellen für Regelflächen durch gleich lange Punktzüge (Zeilen): 0, …, n − 1. Immer an echten Knicken, dazwischen
 * so, dass ein kubischer Spline je Zug und Abschnitt höchstens RULED_TOL von den Sehnen abweicht (sonst am stärksten Knick).
 * Die Sehnen selbst liegen bis zur Ausdünn-Toleranz neben der wahren Form (Bogen R 150 mm: 0,1 mm), der Spline durch dieselben
 * Punkte dagegen auf ≈ 0,0001 mm – gemessen wird deshalb mit derselben Toleranz wie beim Ausdünnen, sonst wird jeder
 * ausgedünnte Bogen Stück für Stück geteilt (im CAD ließ sich die Kante nicht in einem Zug verrunden).
 */
export function ruledCuts(lines) {
  const K = lines[0].length - 1;
  const turn = j => Math.max(...lines.map(l => {
    const u = sub(l[j], l[j - 1]), v = sub(l[j + 1], l[j]);
    const cos = dot(u, v) / (Math.hypot(...u) * Math.hypot(...v) || 1);
    return Math.acos(Math.max(-1, Math.min(1, cos)));
  }));
  // größte Abweichung und das Stück (Index j: zwischen a + j und a + j + 1), in dem sie liegt
  // mit den gemeinsamen Parametern aller Linien des Abschnitts (commonParams) – so legt der STEP-Export die Flächen an; mit den
  // eigenen Parametern je Linie geprüft blieb es bei ≤ 0,13 mm, in der Datei wich die Fläche am Ende einer Rippe mit Rampe und
  // Höhenbegrenzung bis 0,7 mm ab (im CAD eine Kerbe an der oberen Ecke, im Netz unsichtbar)
  const deviation = (a, b) => {
    let worst = 0, at = -1;
    const along = b - a >= 2 ? commonParams(lines.map(l => l.slice(a, b + 1))) : null;
    for (const l of lines) {
      const pts = l.slice(a, b + 1);
      if (pts.length < 3) continue;
      const fit = fitBSpline(pts, along);
      if (!fit || fit.fitPoints.length !== pts.length) return { worst: Infinity, at: -1 };   // doppelte Punkte: lieber teilen
      const t = fit.params;
      for (let j = 0; j + 1 < pts.length; j++) for (const f of [0.25, 0.5, 0.75]) {
        const q = evalBSpline(fit, t[j] + (t[j + 1] - t[j]) * f);
        const d = Math.hypot(...q.map((c, k) => c - (pts[j][k] + (pts[j + 1][k] - pts[j][k]) * f)));
        if (d > worst) { worst = d; at = j; }
      }
    }
    return { worst, at };
  };
  // echte Knicke: dort dreht die Richtung deutlich stärker als an beiden Nachbarn (Stufe, Rampenende, Spitze) – ein gleichmäßig
  // abgetasteter Bogen dreht an jedem Punkt etwa gleich und bleibt eine Fläche
  const turns = Array.from({ length: K + 1 }, (_, j) => j > 0 && j < K ? turn(j) : 0);
  const cuts = [0, K];
  for (let j = 1; j < K; j++) if (turns[j] > KINK_MIN && turns[j] > KINK_RATIO * Math.max(turns[j - 1], turns[j + 1])) cuts.push(j);
  // geteilt am Ende des Stücks mit der größten Abweichung (das Ende mit dem stärkeren Knick, innen): dort schwingt der Spline
  // über, meist am Übergang Gerade → Bogen. Früher am stärksten Knick im ganzen Abschnitt – in einem gleichmäßigen Bogen
  // lag der irgendwo darin, der Übergang blieb im Teilstück, und der Bogen zerfiel Punkt für Punkt in Flächen (Ring über die
  // Kante: jede Station eine Fläche, im CAD ließ sich die Kante nicht in einem Zug verrunden)
  const refine = (a, b) => {
    if (b - a < 2) return;
    const dev = deviation(a, b);
    if (dev.worst <= RULED_TOL) return;
    let at;
    if (dev.at >= 0) {
      const p = a + dev.at, q = p + 1, inner = [p, q].filter(j => j > a && j < b);
      at = inner.reduce((x, j) => turns[j] > turns[x] ? j : x, inner[0]);
    } else {
      at = a + 1;
      for (let j = a + 2; j < b; j++) if (turns[j] > turns[at]) at = j;
    }
    cuts.push(at);
    refine(a, at);
    refine(at, b);
  };
  const sorted = [...cuts].sort((x, y) => x - y);
  for (let c = 0; c + 1 < sorted.length; c++) refine(sorted[c], sorted[c + 1]);
  return [...new Set(cuts)].sort((x, y) => x - y);
}

/** Summe der Zellnormalen eines Gitters (Su × Sv, über die Diagonalen). */
export function gridArea(grid) {
  const s = [0, 0, 0];
  for (let i = 0; i + 1 < grid.length; i++) for (let j = 0; j + 1 < grid[i].length; j++) {
    const n = crossOf(sub(grid[i][j + 1], grid[i + 1][j]), sub(grid[i + 1][j + 1], grid[i][j]));
    s[0] += n[0]; s[1] += n[1]; s[2] += n[2];
  }
  return s;
}

/** Liegen die Dreiecke in einer Ebene (Abstand < 1e-6 mm)? */
function flatTriangles(tris) {
  const [a, b, c] = tris[0], n = crossOf(sub(b, a), sub(c, a)), l = Math.hypot(...n);
  return l > 1e-12 && tris.every(t => t.every(p => Math.abs(dot(sub(p, a), n)) / l < 1e-6));
}


/**
 * Höchste und tiefste Höhe über dem Punkt (x, z): senkrechter Strahl gegen die Dreiecke (senkrechte Flächen zählen nicht).
 * Null, wenn der Strahl nichts trifft.
 */
export function heightsAt(tris, x, z) {
  let top = -Infinity, bottom = Infinity;
  const eps = 1e-9;
  for (const [A, B, C] of tris) {
    if ((x < A[0] - eps && x < B[0] - eps && x < C[0] - eps) || (x > A[0] + eps && x > B[0] + eps && x > C[0] + eps)) continue;
    if ((z < A[2] - eps && z < B[2] - eps && z < C[2] - eps) || (z > A[2] + eps && z > B[2] + eps && z > C[2] + eps)) continue;
    const d = (B[2] - C[2]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[2] - C[2]);
    if (Math.abs(d) < 1e-12) continue;
    const l1 = ((B[2] - C[2]) * (x - C[0]) + (C[0] - B[0]) * (z - C[2])) / d;
    const l2 = ((C[2] - A[2]) * (x - C[0]) + (A[0] - C[0]) * (z - C[2])) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < -eps || l2 < -eps || l3 < -eps) continue;
    const h = l1 * A[1] + l2 * B[1] + l3 * C[1];
    top = Math.max(top, h);
    bottom = Math.min(bottom, h);
  }
  return top === -Infinity ? null : { top, bottom };
}

/**
 * Höhenabfrage wie heightsAt, aber über ein Raster der Draufsicht (Zellen cell mm): jede Abfrage prüft nur die Dreiecke
 * ihrer Zelle – für viele Abfragen gegen große Netze (Außenkörper der Schale).
 * @returns {(x: number, z: number) => { top, bottom } | null}
 */
export function heightIndex(tris, cell = 10) {
  const bins = new Map(), key = (i, j) => i * 100003 + j;
  for (const tri of tris) {
    const xs = tri.map(p => p[0]), zs = tri.map(p => p[2]);
    // senkrechte Dreiecke treffen keinen senkrechten Strahl
    const d = (tri[1][2] - tri[2][2]) * (tri[0][0] - tri[2][0]) + (tri[2][0] - tri[1][0]) * (tri[0][2] - tri[2][2]);
    if (Math.abs(d) < 1e-12) continue;
    const i0 = Math.floor(Math.min(...xs) / cell), i1 = Math.floor(Math.max(...xs) / cell);
    const j0 = Math.floor(Math.min(...zs) / cell), j1 = Math.floor(Math.max(...zs) / cell);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = key(i, j);
      let list = bins.get(k);
      if (!list) bins.set(k, list = []);
      list.push(tri);
    }
  }
  return (x, z) => {
    const list = bins.get(key(Math.floor(x / cell), Math.floor(z / cell)));
    return list ? heightsAt(list, x, z) : null;
  };
}

/** Länge eines Wegs und Lauflänge je Punkt. */
export function cumulative(path) {
  const cum = [0];
  for (let k = 1; k < path.length; k++) cum.push(cum[k - 1] + Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]));
  return cum;
}

/** Lauflänge [mm] des Punkts p auf dem Weg (nächster Punkt auf den Strecken). */
export function arcPosition(path, p) {
  let best = Infinity, at = 0, run = 0;
  for (let k = 0; k + 1 < path.length; k++) {
    const a = path[k], b = path[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    const u = L > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (L * L))) : 0;
    const d = Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dz);
    if (d < best) { best = d; at = run + u * L; }
    run += L;
  }
  return at;
}

/** Höhen einer Zeile, die beim Ausdünnen erhalten bleiben sollen: Ober-, Unterkante, Fuß und Höhe der Kehlen, Kopfhöhe. */
export const rowValues = r => [r.top, r.bottom,
  ...[0, 1].flatMap(i => [r.root?.[i]?.base ?? r.bottom, r.root?.[i]?.v ?? 0, (r.root?.[i]?.slope ?? 0) * (r.root?.[i]?.a ?? 0), r.head?.[i]?.b ?? 0]),
  // gekippt: Drehpunkt und Versatz durch die Neigung über Höhe und Breite des Querschnitts (Kehlen eingeschlossen)
  r.pivot ?? r.bottom, ...[r.tilt ?? 0, r.lean ?? 0].map(v => v * (r.top - r.bottom + 2 * Math.max(0, ...(r.root ?? []).map(x => x?.a ?? 0))))];   // immer gleich lang

/**
 * Rippenstück ausdünnen (Douglas-Peucker): ein Punkt entfällt, wenn der Weg ohne ihn im Grundriss höchstens SIMPLIFY_PLAN und
 * Ober-/Unterkante höchstens SIMPLIFY_HEIGHT abweichen. Weniger Flächen je Körper – OpenCascade braucht beim Vereinen
 * (STEP) je Fläche spürbar Zeit (Querrippe mit 181 Punkten: 185 s), die Form bleibt auf 0,2 mm gleich (die Einbettung in die Wand ist ein Vielfaches).
 */
export function simplifyPlate(path, rows, planTol = SIMPLIFY_PLAN, heightTol = SIMPLIFY_HEIGHT) {
  if (rows.some(r => r.root?.some(x => x?.a > 0))) { heightTol = Math.min(heightTol, SIMPLIFY_ROOT); planTol = Math.min(planTol, SIMPLIFY_ROOT_PLAN); }
  const keep = new Array(path.length).fill(false);
  keep[0] = keep[path.length - 1] = true;
  const stack = [[0, path.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    const [ax, az] = path[a], [bx, bz] = path[b], dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1;
    let worst = -1, at = -1;
    for (let k = a + 1; k < b; k++) {
      const u = Math.min(1, Math.max(0, ((path[k][0] - ax) * dx + (path[k][1] - az) * dz) / len2));
      const plan = Math.hypot(ax + u * dx - path[k][0], az + u * dz - path[k][1]);
      // Höhen linear über die Lauflänge zwischen a und b (genähert über die Projektion); mit verrundeten Kanten auch Fuß und
      // Höhe der Kehlen und die Höhe der Kopfrundung
      const va = rowValues(rows[a]), vb = rowValues(rows[b]), vk = rowValues(rows[k]);
      let err = plan / planTol;
      for (let q = 0; q < vk.length; q++) err = Math.max(err, Math.abs(va[q] + (vb[q] - va[q]) * u - vk[q]) / heightTol);
      if (err > worst) { worst = err; at = k; }
    }
    if (worst > 1) { keep[at] = true; stack.push([a, at], [at, b]); }
  }
  return { path: path.filter((_, k) => keep[k]), rows: rows.filter((_, k) => keep[k]) };
}

const CYLINDER_SEGMENTS = 48;   // Ecken der Zylinder
const FOOT_SHARE = 0.8, FOOT_MIN = 0.5;   // Boden eines Zylinders: höchstens so tief in der Wand (Anteil der Wandstärke), mindestens so tief [mm]

/**
 * Boden eines Zylinders auf der Wand: eine Ebene mit deren Neigung, damit er überall ähnlich tief steckt. Eben quer zur Achse reichte er auf einer
 * gerundeten Wand auf der einen Seite bis in den Hornkanal, um auf der anderen nicht in der Luft zu hängen (bei 8 mm Wand 3,4 mm, 2026-12-27).
 * @param W     Wand in der Mitte, Abstand entlang der Achse
 * @param rim   Wand am Rand, gleichmäßig rundum: der Punkt i liegt bei R·(cos, sin)(2π·i/n) entlang (U, V)
 * @param e     Einbettung der Rippen; der Zylinder steckt halb so tief: gleich tief berührte sein Boden an der tiefsten Stelle deren Unterseite, und
 *              OpenCascade verlor beim Vereinen Stücke (2026-12-27). wall: Wandstärke
 * @returns {{ low, u, v } | null}  Boden low + u·a + v·b am Punkt (a, b) quer zur Achse; null: die Wand ist zu dünn dafür
 */
export function cylinderFoot(W, rim, R, e, wall) {
  const n = rim.length, cs = rim.map((_, i) => [Math.cos(2 * Math.PI * i / n), Math.sin(2 * Math.PI * i / n)]);
  const [u, v] = [0, 1].map(k => 2 / (n * R) * rim.reduce((a, w, i) => a + w * cs[i][k], 0));
  const over = [W, ...rim.map((w, i) => w - R * (u * cs[i][0] + v * cs[i][1]))], lo = Math.min(...over), arch = Math.max(...over) - lo;
  const room = FOOT_SHARE * wall * Math.hypot(1, u, v) - arch;   // entlang der Achse gemessen, senkrecht zur Wand ist es weniger
  return room < FOOT_MIN ? null : { low: lo - Math.min(e / 2, room), u, v };
}

/**
 * Zylinder mit Bohrung als geschlossener Körper: Mantel und Bohrungswand als Kreisgitter (STEP: Zylinderflächen), Deckring,
 * Bohrungsgrund und Boden eben. Lage: Punkt C + R·(cos·U + sin·V) + u·A, u entlang der Achse A (Boden bottom, Deckel top,
 * Grund der Bohrung bore); U, V, A paarweise senkrecht, Länge 1. r = 0: ohne Bohrung. lean [u, v]: Neigung des Bodens (cylinderFoot).
 * @returns {{ surfaces, volume }}  surfaces mit body: name (ein Körper im STEP)
 */
export function cylinderBody(name, C, A, U, V, R, r, bottom, top, bore, section = "wandrippen", lean = [0, 0]) {
  const at = (rad, a, u) => [0, 1, 2].map(i => C[i] + rad * (Math.cos(a) * U[i] + Math.sin(a) * V[i]) + u * A[i]);
  const ring = (rad, u) => Array.from({ length: CYLINDER_SEGMENTS }, (_, q) => at(rad, 2 * Math.PI * q / CYLINDER_SEGMENTS, u));
  const radial = p => { const d = sub(p, C), k = d[0] * A[0] + d[1] * A[1] + d[2] * A[2]; return [d[0] - k * A[0], d[1] - k * A[1], d[2] - k * A[2]]; };
  const closed = row => [...row, row[0]];
  const up = A, down = [-A[0], -A[1], -A[2]];
  const axis = u => [C[0] + u * A[0], C[1] + u * A[1], C[2] + u * A[2]];
  const fanTris = (loop, center, dir) => loop.flatMap((p, q) => oriented(center, p, loop[(q + 1) % loop.length], dir));
  const outTop = ring(R, top), outBottom = Array.from({ length: CYLINDER_SEGMENTS }, (_, q) => { const a = 2 * Math.PI * q / CYLINDER_SEGMENTS; return at(R, a, bottom + R * (lean[0] * Math.cos(a) + lean[1] * Math.sin(a))); });
  const surfaces = [
    { name: `${name}.mantel`, section, body: name, outward: radial, grid: [closed(outBottom), closed(outTop)] },
    { name: `${name}.boden`, section, body: name, oriented: true, triangles: fanTris(outBottom, axis(bottom), down) },
  ];
  if (r > 0) {
    const inTop = ring(r, top), inBottom = ring(r, bore);
    const annulus = outTop.flatMap((p, q) => {
      const n = (q + 1) % CYLINDER_SEGMENTS;
      return [...oriented(p, outTop[n], inTop[n], up), ...oriented(p, inTop[n], inTop[q], up)];
    });
    surfaces.push(
      { name: `${name}.deckel`, section, body: name, oriented: true, triangles: annulus },
      { name: `${name}.bohrung`, section, body: name, outward: p => radial(p).map(x => -x), grid: [closed(inBottom), closed(inTop)] },
      { name: `${name}.grund`, section, body: name, oriented: true, triangles: fanTris(inBottom, axis(bore), up) },
    );
  } else {
    surfaces.push({ name: `${name}.deckel`, section, body: name, oriented: true, triangles: fanTris(outTop, axis(top), up) });
  }
  // Rauminhalt des Vielecks (Kreis als 48-Eck)
  const area = rad => CYLINDER_SEGMENTS / 2 * rad * rad * Math.sin(2 * Math.PI / CYLINDER_SEGMENTS);
  return { surfaces, volume: area(R) * (top - bottom) - (r > 0 ? area(r) * (top - bore) : 0) };
}

/** Polygonfläche eines Kreises (wie cylinderBody) [mm²]. */
export const cylinderArea = rad => CYLINDER_SEGMENTS / 2 * rad * rad * Math.sin(2 * Math.PI / CYLINDER_SEGMENTS);

/** Formen der Rampen an Rippenenden: linear, Kreisbogen (Radius = Rampenlänge), Viertelellipse (Länge × Rippenhöhe). */
export const RAMP_SHAPES = ["linear", "round", "ellipse"];

/**
 * Höhenanteil (0 … 1) einer Rampe im Abstand x vom freien Ende.
 * @param shape  "linear" | "round" | "ellipse"
 * @param x      Abstand vom Ende [mm]
 * @param L      Länge der Rampe [mm] (Kreisbogen: Radius)
 * @param H      volle Rippenhöhe [mm] (nur Kreisbogen: ist der Radius kleiner, beginnt die Rippe mit H − R)
 */
export function rampShape(shape, x, L, H) {
  if (!(L > 1e-6) || x >= L) return 1;
  const u = Math.max(0, x) / L;
  if (shape === "ellipse") return Math.sqrt(Math.max(0, 1 - (1 - u) ** 2));
  if (shape === "round") {
    if (!(H > 0)) return 1;
    const h = H - L + Math.sqrt(Math.max(0, L * L - (L - Math.max(0, x)) ** 2));   // Bogen tangential an die Oberkante
    return Math.min(1, Math.max(0, h / H));
  }
  return u;
}
