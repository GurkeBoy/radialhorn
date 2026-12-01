/**
 * Radialhorn mit elliptischem Querschnitt: der Querschnitt jeder Wellenfront ist keine Ebene, sondern liegt **in der Wellenfront**: in der
 * abgewickelten Zeile (Bogenlänge quer über die Breite) × Höhe ist er eine Ellipse mit den Halbachsen B/2 (halbe Bogenlänge der Zeile) und h
 * (halbe Höhe des Profils an dieser Stelle). Jeder Punkt der Ellipse (u, y) liegt in der Draufsicht auf der Zeile bei der Bogenlänge B/2 + u –
 * im geraden Bereich auf dem Kreisbogen um den Fokus, im Eingang auf den Zeilen des Eingangs (horn-mesh.js: airRows). Am Throat ist die Zeile die
 * Gerade z = 0 und die Ellipse der Kreis des Treiberausgangs; am Mund liegt die Ellipse auf dem Mundbogen (Zylinder um den Fokus).
 * Koordinaten wie horn-mesh.js: [X, Y, Z] = [x, h, z] in mm. Wände wie beim runden Horn in vier Viertel um die Zeilenachse geteilt (je ein Gitter
 * Zeilen entlang des Horns × Spalten um die Ellipse), Nachbarflächen teilen sich die Randpunkte exakt.
 *
 * Fläche der Wellenfront: π/4 der Fläche des Radialhorns mit Rechteckquerschnitt (Bogenlänge × Höhe) – horn-math.js (crossSection, mouthArea).
 * Schale: die Innenfläche wird entlang ihrer Normalen (aus den Nachbarpunkten des Gitters) um t nach außen versetzt, am Throat bzw. an der
 * Flansch-Vorderseite eben abgeschnitten (jede Spalte wird auf gleich viele Zeilen umverteilt) und am Mund an der Außenkante der letzten Zeile
 * beendet (Stirnfläche senkrecht zur Wand); Flansch und Stützrippen wie bei der ovalen Form.
 */
import {
  airRows, resOf, DEFAULT_RES, zipper, resolveFlange, flangeSurfaces, flangeRounds,
} from "./horn-mesh.js";
import { flangeRibs } from "./flange-ribs.js";

/** Außenrichtung weg von der Zeilenachse (nur zum Orientieren der Dreiecke). */
const radialOut = ([x, h]) => { const r = Math.hypot(x, h) || 1; return [x / r, h / r, 0]; };
/**
 * Dreiecke eines Gitters mit einheitlichem Umlaufsinn, nach der Mehrheit gegen die Außenrichtung orientiert. Eine feste Außenrichtung je Dreieck
 * (triangulate) kippt bei steiler Wand (Normale fast senkrecht zu ihr); die Gitterzellen haben dagegen alle denselben Umlaufsinn.
 */
function orientedTriangles(grid, outward) {
  const tris = [];
  let net = 0;
  for (let i = 0; i < grid.length - 1; i++) for (let j = 0; j < grid[i].length - 1; j++) {
    const a = grid[i][j], b = grid[i][j + 1], c = grid[i + 1][j + 1], d = grid[i + 1][j];
    for (const tri of [[a, b, c], [a, c, d]]) {
      const [p, q, r] = tri, ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (Math.hypot(nx, ny, nz) < 1e-12) continue;
      const o = outward([(p[0] + q[0] + r[0]) / 3, (p[1] + q[1] + r[1]) / 3, (p[2] + q[2] + r[2]) / 3]);
      net += Math.sign(nx * o[0] + ny * o[1] + nz * o[2]);
      tris.push(tri);
    }
  }
  return net >= 0 ? tris : tris.map(([p, q, r]) => [p, r, q]);
}
/** Fläche aus einem Gitter: fertig orientierte Dreiecke samt Gitter (für STEP und Gitteransicht). */
const surface = (name, section, grid, outward) => ({ name, section, grid, triangles: orientedTriangles(grid, outward), oriented: true });
/**
 * Fläche aus einem Gitter, deren Umlaufsinn sich nach einer Nachbarfläche richtet (gemeinsame Kante liegt in entgegengesetzter Richtung): bei
 * steiler Wand ist die Außenrichtung der Stirnfläche (fast parallel zu ihr) als Mehrheit nicht verlässlich, der Nachbar legt sie topologisch fest.
 */
function surfaceAlong(name, section, grid, neighbour) {
  const key = p => p.map(v => Math.round(v * 1e4)).join(",");
  const edges = new Set();
  for (const [a, b, c] of neighbour.triangles) for (const [u, v] of [[a, b], [b, c], [c, a]]) edges.add(key(u) + ">" + key(v));
  let tris = [];
  for (let i = 0; i < grid.length - 1; i++) for (let j = 0; j < grid[i].length - 1; j++) {
    const a = grid[i][j], b = grid[i][j + 1], c = grid[i + 1][j + 1], d = grid[i + 1][j];
    tris.push([a, b, c], [a, c, d]);
  }
  const same = tris.some(([a, b, c]) => [[a, b], [b, c], [c, a]].some(([u, v]) => edges.has(key(u) + ">" + key(v))));
  if (same) tris = tris.map(([p, q, r]) => [p, r, q]);
  return { name, section, grid, triangles: tris, oriented: true };
}
/** Fläche mit umgedrehter Außenseite (Innenseite der Schale). */
const inverted = f => ({ ...f, triangles: f.triangles.map(([p, q, r]) => [p, r, q]) });

/** Punkt auf der Polylinie [x, ., z] bei der Bogenlänge u (Draufsicht), mit Kumulierten cum. */
function at(row, cum, u) {
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; cum[mid] <= u ? (lo = mid) : (hi = mid); }
  const f = cum[hi] > cum[lo] ? (u - cum[lo]) / (cum[hi] - cum[lo]) : 0;
  return [row[lo][0] + (row[hi][0] - row[lo][0]) * f, row[lo][2] + (row[hi][2] - row[lo][2]) * f];
}

/**
 * Ellipsenpunkte [x, y, z] aller Zeilen und Spalten des Luftkanals (Spalte k bei φ = 2π·k/(4·steps)); Zeile i, Spalte k.
 * @returns {{ pts: number[][][], rows: number[][][], steps: number, columns: number, rowInfo: { S, h, cum }[] }}
 */
export function ellipsePoints(s, rt, profile, fillet, res = DEFAULT_RES) {
  const { round: steps } = resOf(res), columns = 4 * steps;
  const rows = airRows(s, rt, profile, fillet, res);
  const rowInfo = rows.map(row => {
    const cum = [0];
    for (let j = 1; j < row.length; j++) cum.push(cum[j - 1] + Math.hypot(row[j][0] - row[j - 1][0], row[j][2] - row[j - 1][2]));
    const m = row.length >> 1, h = row.length % 2 ? row[m][1] : (row[m - 1][1] + row[m][1]) / 2;   // Höhe in der Mitte der Zeile
    return { S: cum.at(-1), h, cum };
  });
  const pts = rows.map((row, i) => {
    const { S, h, cum } = rowInfo[i];
    return Array.from({ length: columns }, (_, k) => {
      const phi = 2 * Math.PI * k / columns, [x, z] = at(row, cum, S / 2 * (1 + Math.cos(phi)));
      return [x, h * Math.sin(phi), z];
    });
  });
  return { pts, rows, rowInfo, steps, columns };
}

/** Viertel q der Fläche aus dem Punktefeld: Zeilen × Spalten q·steps … (q + 1)·steps (zyklisch). */
const quadrant = (pts, q, steps) => pts.map(row => Array.from({ length: steps + 1 }, (_, j) => row[(q * steps + j) % row.length]));
const disc = (centre, ring) => ring.map((p, i) => [centre, p, ring[(i + 1) % ring.length]]);

/**
 * Luftvolumen als geschlossener Körper: Wandflächen (vier Viertel), Throat-Scheibe (Fächer) und Mundkappe (Gitter mit Pol auf dem Mundbogen).
 * @returns {{ surfaces: object[], throatLoop: number[][] }}
 */
export function buildEllipseHornGeometry(s, rt, profile, fillet, res = DEFAULT_RES) {
  const { pts, rows, rowInfo, steps, columns } = ellipsePoints(s, rt, profile, fillet, res);
  const surfaces = [0, 1, 2, 3].map(q => surface(`ellipseWallQ${q}`, "linear", quadrant(pts, q, steps), radialOut));
  const throatRing = pts[0], last = rows.length - 1, { S, h, cum } = rowInfo[last];
  // Mundkappe: die Ellipse der letzten Zeile, auf den Mittelpunkt (Pol) zusammengezogen – liegt auf dem Mundbogen
  const rings = Math.max(8, steps >> 1);
  const capPts = Array.from({ length: rings + 1 }, (_, i) => {
    const rho = 1 - i / rings;
    return Array.from({ length: columns }, (_, k) => {
      const phi = 2 * Math.PI * k / columns, [x, z] = at(rows[last], cum, S / 2 * (1 + rho * Math.cos(phi)));
      return [x, rho * h * Math.sin(phi), z];
    });
  });
  const capOut = ([x, , z]) => [x, 0, z - s.zFocus];
  for (let q = 0; q < 4; q++) surfaces.push(surface(`capMouthQ${q}`, "cap", quadrant(capPts, q, steps), capOut));
  surfaces.push({ name: "capThroat", section: "cap", triangles: disc([0, 0, 0], throatRing), outward: () => [0, 0, -1] });
  return { surfaces, throatLoop: [...throatRing, throatRing[0]] };
}

/** Normale (Einheitsvektor nach außen) im Punkt (i, k) des Punktefeldes aus den Nachbarpunkten. */
function normalAt(pts, i, k) {
  const C = pts[0].length, n = pts.length - 1;
  const a = pts[i][(k + 1) % C], b = pts[i][(k - 1 + C) % C], c = pts[Math.min(n, i + 1)][k], d = pts[Math.max(0, i - 1)][k];
  const tk = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], ti = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
  let N = [tk[1] * ti[2] - tk[2] * ti[1], tk[2] * ti[0] - tk[0] * ti[2], tk[0] * ti[1] - tk[1] * ti[0]];
  const len = Math.hypot(...N) || 1;
  N = N.map(v => v / len);
  const p = pts[i][k], out = radialOut(p);
  return N[0] * out[0] + N[1] * out[1] + N[2] * out[2] < 0 ? N.map(v => -v) : N;
}

/**
 * Außenfläche: Innenfläche um t entlang der Normalen versetzt, je Spalte an z = zStart abgeschnitten und bis zur Außenkante der letzten Zeile geführt;
 * die Spalte wird auf gleich viele Zeilen umverteilt, z läuft nie zurück (eine Schlaufe bei zu dicker Wand wird zu einem senkrechten Stück).
 */
function outerBody(s, rt, profile, fillet, t, res, zStart = 0) {
  const { pts, steps, columns } = ellipsePoints(s, rt, profile, fillet, res);
  const R = pts.length;
  const cols = Array.from({ length: columns }, (_, k) => {
    const off = pts.map((row, i) => { const N = normalAt(pts, i, k); return [row[k][0] + t * N[0], row[k][1] + t * N[1], row[k][2] + t * N[2]]; });
    for (let i = 1; i < R; i++) if (off[i][2] < off[i - 1][2]) off[i][2] = off[i - 1][2];
    let i0 = 0;
    while (i0 < R - 1 && off[i0][2] < zStart) i0++;
    const u0 = i0 === 0 || off[i0][2] === off[i0 - 1][2] ? i0 : i0 - 1 + (zStart - off[i0 - 1][2]) / (off[i0][2] - off[i0 - 1][2]);
    const u1 = R - 1;
    return Array.from({ length: R }, (_, r) => {
      const u = r === 0 ? u0 : r === R - 1 ? u1 : u0 + (u1 - u0) * r / (R - 1), i = Math.min(Math.floor(u), R - 2), f = u - i;
      const p = off[i].map((v, c) => v + (off[i + 1][c] - v) * f);
      if (r === 0) p[2] = zStart;
      return p;
    });
  });
  const surfaces = [0, 1, 2, 3].map(q => surface(`outer.ellipseWallQ${q}`, "linear",
    Array.from({ length: R }, (_, r) => Array.from({ length: steps + 1 }, (_, j) => cols[(q * steps + j) % columns][r])), radialOut));
  const loop = r => { const ring = cols.map(c => c[r]); return [...ring, ring[0]]; };
  return { surfaces, throatLoop: loop(0), mouthLoop: loop(R - 1) };
}

/** Flansch gegen den Randzug der Außenfläche bei z = Dicke auflösen. */
export function ellipseFlangeLayout(s, rt, profile, fillet, t, flange, res = DEFAULT_RES) {
  const outer = outerBody(s, rt, profile, fillet, t, res, flange.thickness);
  return resolveFlange(outer.throatLoop.slice(0, -1), flange, res);
}

/**
 * Schale mit Wandstärke t: Außenfläche + Innenfläche (Luftvolumen, umgedreht) + Throat bündig (ebener Ring) oder Flansch (samt Stützrippen) +
 * Stirnfläche am Mund (je Viertel eine Regelfläche von der Innen- zur Außenkante der letzten Zeile, senkrecht zur Wand).
 */
export function buildEllipseShellGeometry(s, rt, profile, fillet, t, flange = null, res = DEFAULT_RES) {
  const { flange: nRim } = resOf(res);
  const layout = flange && (flange.centers ? flange : ellipseFlangeLayout(s, rt, profile, fillet, t, flange, res));
  const air = buildEllipseHornGeometry(s, rt, profile, fillet, res);
  const outer = outerBody(s, rt, profile, fillet, t, res, layout ? layout.thickness : 0);
  const inner = air.surfaces.filter(f => f.name.startsWith("ellipseWall")).map(f => ({ ...inverted(f), name: `inner.${f.name}` }));
  const throat = layout
    ? flangeSurfaces(layout, air.throatLoop, outer.throatLoop, res)
    : [{ name: "rimThroat", section: "rim", triangles: zipper(air.throatLoop, outer.throatLoop), outward: () => [0, 0, -1] }];
  const ribs = layout?.ribs ? flangeRibs(outer.surfaces, layout, nRim, t, flangeRounds(layout, nRim).rim) : null;
  // Stirnfläche am Mund: Regelfläche von der Innen- zur Außenkante der letzten Zeile; der Umlaufsinn folgt der Außenfläche (gemeinsame Kante entgegengesetzt)
  const rimMouth = [0, 1, 2, 3].map(q => surfaceAlong(`rimMouthQ${q}`, "rim", [air.surfaces[q].grid.at(-1), outer.surfaces[q].grid.at(-1)], outer.surfaces[q]));
  return {
    surfaces: [...outer.surfaces, ...inner, ...throat, ...(ribs?.surfaces ?? []), ...rimMouth],
    ribs: ribs && { count: ribs.count, length: ribs.length, overlap: ribs.overlap, shapes: ribs.shapes, thickness: layout.ribs.thickness },
  };
}
