// Senkrechte Platte entlang eines Wegs in der Draufsicht als geschlossener Körper aus ebenen Flächen: Grundlage der Lamellen
// (vanes.js) und der Wandrippen (wall-ribs.js). Dazu die Höhenabfrage gegen ein Dreiecksnetz (senkrechter Strahl), mit der
// beide ihre Unter- und Oberkante aus dem Netz des Horns lesen.
//
// Koordinaten wie horn-mesh.js: [x, h, z], Ursprung auf der Hornachse in der Throat-Ebene; der Weg ist [[x, z], …].

import { fitBSpline, evalBSpline } from "./export/bspline.js";

const SAME_NORMAL = 1e-9;      // Normalen gelten als gleich (ebene Fläche)
const SIMPLIFY_PLAN = 0.2;     // Ausdünnen der Plattenwege: Abweichung im Grundriss höchstens [mm]
const SIMPLIFY_HEIGHT = 0.2;   // … und an Ober- und Unterkante höchstens [mm]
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
 * @param rows    je Punkt { top, bottom }: Höhe h der Ober- und Unterkante (top > bottom)
 * @param options für ruled: { map, flip } (siehe ruledFaces)
 * @returns {{ triangles, faces, ruled }}  faces: ebene Flächen, je eine Liste von Dreiecken; ruled: dieselbe Platte aus
 *   Regelflächen (ruledFaces, für STEP)
 */
export function plateBody(path, widths, rows, options) {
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
  const deviation = (a, b) => Math.max(...lines.map(l => {
    const pts = l.slice(a, b + 1);
    if (pts.length < 3) return 0;
    const fit = fitBSpline(pts);
    if (!fit || fit.fitPoints.length !== pts.length) return Infinity;   // doppelte Punkte: lieber teilen
    const t = fit.params;
    let worst = 0;
    for (let j = 0; j + 1 < pts.length; j++) for (const f of [0.25, 0.5, 0.75]) {
      const q = evalBSpline(fit, t[j] + (t[j + 1] - t[j]) * f);
      worst = Math.max(worst, Math.hypot(...q.map((c, k) => c - (pts[j][k] + (pts[j + 1][k] - pts[j][k]) * f))));
    }
    return worst;
  }));
  // echte Knicke: dort dreht die Richtung deutlich stärker als an beiden Nachbarn (Stufe, Rampenende, Spitze) – ein gleichmäßig
  // abgetasteter Bogen dreht an jedem Punkt etwa gleich und bleibt eine Fläche
  const turns = Array.from({ length: K + 1 }, (_, j) => j > 0 && j < K ? turn(j) : 0);
  const cuts = [0, K];
  for (let j = 1; j < K; j++) if (turns[j] > KINK_MIN && turns[j] > KINK_RATIO * Math.max(turns[j - 1], turns[j + 1])) cuts.push(j);
  const refine = (a, b) => {
    if (b - a < 2 || deviation(a, b) <= RULED_TOL) return;
    let at = a + 1;
    for (let j = a + 2; j < b; j++) if (turns[j] > turns[at]) at = j;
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

/**
 * Rippenstück ausdünnen (Douglas-Peucker): ein Punkt entfällt, wenn der Weg ohne ihn im Grundriss höchstens SIMPLIFY_PLAN und
 * Ober-/Unterkante höchstens SIMPLIFY_HEIGHT abweichen. Weniger Flächen je Körper – OpenCascade braucht beim Vereinen
 * (STEP) je Fläche spürbar Zeit (Querrippe mit 181 Punkten: 185 s), die Form bleibt auf 0,2 mm gleich (die Einbettung in die Wand ist ein Vielfaches).
 */
export function simplifyPlate(path, rows, planTol = SIMPLIFY_PLAN, heightTol = SIMPLIFY_HEIGHT) {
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
      // Höhen linear über die Lauflänge zwischen a und b (genähert über die Projektion)
      const top = rows[a].top + (rows[b].top - rows[a].top) * u, bottom = rows[a].bottom + (rows[b].bottom - rows[a].bottom) * u;
      const err = Math.max(plan / planTol, Math.abs(top - rows[k].top) / heightTol, Math.abs(bottom - rows[k].bottom) / heightTol);
      if (err > worst) { worst = err; at = k; }
    }
    if (worst > 1) { keep[at] = true; stack.push([a, at], [at, b]); }
  }
  return { path: path.filter((_, k) => keep[k]), rows: rows.filter((_, k) => keep[k]) };
}

const CYLINDER_SEGMENTS = 48;   // Ecken der Zylinder

/**
 * Zylinder mit Bohrung als geschlossener Körper: Mantel und Bohrungswand als Kreisgitter (STEP: Zylinderflächen), Deckring,
 * Bohrungsgrund und Boden eben. Lage: Punkt C + R·(cos·U + sin·V) + u·A, u entlang der Achse A (Boden bottom, Deckel top,
 * Grund der Bohrung bore); U, V, A paarweise senkrecht, Länge 1. r = 0: ohne Bohrung.
 * @returns {{ surfaces, volume }}  surfaces mit body: name (ein Körper im STEP)
 */
export function cylinderBody(name, C, A, U, V, R, r, bottom, top, bore, section = "wandrippen") {
  const at = (rad, a, u) => [0, 1, 2].map(i => C[i] + rad * (Math.cos(a) * U[i] + Math.sin(a) * V[i]) + u * A[i]);
  const ring = (rad, u) => Array.from({ length: CYLINDER_SEGMENTS }, (_, q) => at(rad, 2 * Math.PI * q / CYLINDER_SEGMENTS, u));
  const radial = p => { const d = sub(p, C), k = d[0] * A[0] + d[1] * A[1] + d[2] * A[2]; return [d[0] - k * A[0], d[1] - k * A[1], d[2] - k * A[2]]; };
  const closed = row => [...row, row[0]];
  const up = A, down = [-A[0], -A[1], -A[2]];
  const axis = u => [C[0] + u * A[0], C[1] + u * A[1], C[2] + u * A[2]];
  const fanTris = (loop, center, dir) => loop.flatMap((p, q) => oriented(center, p, loop[(q + 1) % loop.length], dir));
  const outTop = ring(R, top), outBottom = ring(R, bottom);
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
