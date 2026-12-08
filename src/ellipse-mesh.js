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
 * Schale: die Außenfläche ist wieder eine Ellipse je Zeile, aber auf den Zeilen des Außenkörpers der Rechteckform (horn-mesh.js: shellRows –
 * Kontur und Höhe sind Einhüllende mit dem Abstand t). Ein Versatz Punkt für Punkt entlang der Normalen überschlug sich, wo die Wand enger
 * gekrümmt ist als t (Mundwinkel: Stirnfläche gezackt, Innen- und Außenfläche durchdrangen sich). Flansch und Stützrippen wie bei der ovalen
 * Form; der Mundabschluss (rim) wirkt nicht.
 */
import {
  airRows, shellRows, resOf, DEFAULT_RES, zipper, resolveFlange, flangeSurfaces, flangeRounds,
} from "./horn-mesh.js";
import { flangeRibs, surfaceTriangles } from "./flange-ribs.js";
import { mantleRibBodies, mantleStats } from "./mantle-ribs.js";

/*
 * Orientierung: alle Gitter (Wand, Mundkappe, Außenfläche, Stirnfläche) haben dieselbe Zellenregel – Zelle (i, j) mit a = (i, j), b = (i, j+1),
 * c = (i+1, j+1), d = (i+1, j), Dreiecke a-b-c und a-c-d. Wand und Mundkappe (deren erste Zeile die letzte der Wand ist) passen damit ohne Zutun
 * zueinander, die Throat-Scheibe läuft gegen die erste Zeile. Offen ist nur das gemeinsame Vorzeichen; es folgt aus dem Volumen des Luftkörpers.
 * Richtungs-Faustregeln (weg von der Achse, vom Fokus her) versagen, wo die Wand steil steht oder – Traktrix bis zum Mund – die Zeilen nur noch
 * in der Höhe weiterlaufen.
 */
const same = (p, q) => Math.abs(p[0] - q[0]) < 1e-7 && Math.abs(p[1] - q[1]) < 1e-7 && Math.abs(p[2] - q[2]) < 1e-7;
function cells(grid) {
  const tris = [];
  for (let i = 0; i < grid.length - 1; i++) for (let j = 0; j < grid[i].length - 1; j++) {
    const a = grid[i][j], b = grid[i][j + 1], c = grid[i + 1][j + 1], d = grid[i + 1][j];
    for (const [p, q, r] of [[a, b, c], [a, c, d]]) if (!same(p, q) && !same(q, r) && !same(r, p)) tris.push([p, q, r]);
  }
  return tris;
}
const flipped = tris => tris.map(([p, q, r]) => [p, r, q]);
/** Fläche aus einem Gitter: fertig orientierte Dreiecke (sign = ±1 nach der Zellenregel) samt Gitter (für STEP und Gitteransicht). */
const surface = (name, section, grid, sign) => ({ name, section, grid, triangles: sign > 0 ? cells(grid) : flipped(cells(grid)), oriented: true });
/** Fläche mit umgedrehter Außenseite (Innenseite der Schale). */
const inverted = f => ({ ...f, triangles: flipped(f.triangles) });
const volumeOf = tris => tris.reduce((sum, [a, b, c]) => sum
  + (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6, 0);

/**
 * Punkt [x, z] auf der Zeile bei der Bogenlänge u (Draufsicht), mit Kumulierten cum. Kubisch (Hermite, Tangenten aus den Nachbarpunkten):
 * die Spalten dicht an der Wand (cos φ ≈ 1) liegen weniger weit auseinander als die Punkte der Zeile, mit linearer Zwischenstufe zeichneten
 * sich die Knicke der Zeilen-Polylinie als Treppen in der Fläche ab.
 */
function at(row, cum, u) {
  const n = cum.length - 1;
  let lo = 0, hi = n;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; cum[mid] <= u ? (lo = mid) : (hi = mid); }
  const h = cum[hi] - cum[lo];
  if (!(h > 0)) return [row[lo][0], row[lo][2]];
  const f = (u - cum[lo]) / h, f2 = f * f, f3 = f2 * f;
  const h00 = 2 * f3 - 3 * f2 + 1, h10 = f3 - 2 * f2 + f, h01 = -2 * f3 + 3 * f2, h11 = f3 - f2;
  const slope = (i, c) => {   // Tangente nach der Bogenlänge, an den Enden einseitig
    const a = Math.max(0, i - 1), b = Math.min(n, i + 1), d = cum[b] - cum[a];
    return d > 0 ? (row[b][c] - row[a][c]) / d : 0;
  };
  const val = (c, k) => h00 * row[lo][k] + h10 * h * slope(lo, k) + h01 * row[hi][k] + h11 * h * slope(hi, k);
  return [val(0, 0), val(0, 2)];
}

/**
 * Winkel der Spalte k von columns: gleichmäßig, an den Viertelgrenzen (0°, 90°, …) fest, aber dichter an den Ellipsenspitzen (φ = 0, π), wo die
 * Fläche am engsten gekrümmt ist (sonst ≈ 30° je Spalte, so ≈ 15° – genau an der Glättungsschwelle der Ansicht, die Schattierung zackt dort).
 */
const TIP_DENSITY = 0.5;
const phiOf = (k, columns) => { const th = 2 * Math.PI * k / columns; return th - TIP_DENSITY * Math.sin(2 * th) / 2; };

/**
 * Ellipsenpunkte [x, y, z] aller Zeilen und Spalten des Luftkanals (Spalte k bei φ = 2π·k/(4·steps)); Zeile i, Spalte k.
 * @returns {{ pts: number[][][], rows: number[][][], steps: number, columns: number, rowInfo: { S, h, cum }[] }}
 */
export function ellipsePoints(s, rt, profile, fillet, res = DEFAULT_RES) {
  return pointsOn(airRows(s, rt, profile, fillet, res), res);
}

/**
 * Ellipse je Zeile: Halbachsen halbe Bogenlänge der Zeile und Höhe in ihrer Mitte. Mit offset (Außenfläche) sind diese die Maße samt Wand:
 * gezeichnet wird die Parallelkurve im Abstand offset zur um offset kleineren Ellipse – eine Ellipse mit beiden Halbachsen + t wäre zwischen den
 * Achsen dünner als t (bei Achsverhältnis 3 : 1 um ≈ 15 %).
 */
function pointsOn(rows, res, offset = 0) {
  const steps = 2 * resOf(res).round, columns = 4 * steps;   // doppelt so viele Spalten wie die Rundungen der anderen Formen: der Mund ist die Silhouette der Ellipse und soll rund wirken
  const rowInfo = rows.map(row => {
    const cum = [0];
    for (let j = 1; j < row.length; j++) cum.push(cum[j - 1] + Math.hypot(row[j][0] - row[j - 1][0], row[j][2] - row[j - 1][2]));
    const m = row.length >> 1, h = row.length % 2 ? row[m][1] : (row[m - 1][1] + row[m][1]) / 2;   // Höhe in der Mitte der Zeile
    return { S: cum.at(-1), h, cum };
  });
  const pts = rows.map((row, i) => {
    const { S, h, cum } = rowInfo[i];
    return Array.from({ length: columns }, (_, k) => {
      const phi = phiOf(k, columns), c = Math.cos(phi), sn = Math.sin(phi), a = S / 2 - offset, b = h - offset, len = Math.hypot(b * c, a * sn) || 1;
      const u = a * c + offset * b * c / len, [x, z] = at(row, cum, S / 2 + u);
      return [x, b * sn + offset * a * sn / len, z];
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
  const throatRing = pts[0], last = rows.length - 1, { S, h, cum } = rowInfo[last];
  // Mundkappe: die Ellipse der letzten Zeile, auf den Mittelpunkt (Pol) zusammengezogen – liegt auf dem Mundbogen
  const rings = Math.max(8, steps >> 1);
  const capPts = Array.from({ length: rings + 1 }, (_, i) => {
    const rho = 1 - i / rings;
    return Array.from({ length: columns }, (_, k) => {
      const phi = phiOf(k, columns), [x, z] = at(rows[last], cum, S / 2 * (1 + rho * Math.cos(phi)));
      return [x, rho * h * Math.sin(phi), z];
    });
  });
  const wallGrids = [0, 1, 2, 3].map(q => quadrant(pts, q, steps)), capGrids = [0, 1, 2, 3].map(q => quadrant(capPts, q, steps));
  const throatDisc = disc([0, 0, 0], throatRing).map(([o, p, q]) => [o, q, p]);   // gegen die erste Zeile der Wand
  const sign = volumeOf([...wallGrids, ...capGrids].flatMap(cells).concat(throatDisc)) > 0 ? 1 : -1;
  const surfaces = [
    ...wallGrids.map((g, q) => surface(`ellipseWallQ${q}`, "linear", g, sign)),
    ...capGrids.map((g, q) => surface(`capMouthQ${q}`, "cap", g, sign)),
    { name: "capThroat", section: "cap", triangles: sign > 0 ? throatDisc : flipped(throatDisc), oriented: true, outward: () => [0, 0, -1] },
  ];
  return { surfaces, throatLoop: [...throatRing, throatRing[0]], sign };
}

/** Außenfläche: Ellipsen auf den Zeilen des Außenkörpers, ab zStart (Throat bzw. Flansch-Vorderseite); sign wie beim Luftkörper. */
function outerBody(s, rt, profile, fillet, t, res, zStart = 0, sign = buildEllipseHornGeometry(s, rt, profile, fillet, res).sign) {
  const { pts, steps } = pointsOn(shellRows(s.rim ? { ...s, rim: undefined } : s, rt, profile, fillet, t, res, zStart), res, t);
  const surfaces = [0, 1, 2, 3].map(q => surface(`outer.ellipseWallQ${q}`, "linear", quadrant(pts, q, steps), sign));
  const loop = row => [...row, row[0]];
  return { surfaces, throatLoop: loop(pts[0]), mouthLoop: loop(pts.at(-1)) };
}

/**
 * Mantel der Schale (Außenfläche) für Wandrippen (mantle-ribs.js), wie ovalMantle: at(z, phi) → { P, N } – z ist die Achsenstelle der
 * Zeilenmitte (Wellenfront), phi der Parameter der Ellipse (0 = rechte Spitze, π/2 = oben). Je Zeile wie pointsOn (Parallele im Abstand t),
 * zwischen den Zeilen Catmull-Rom (so knickt die Mittellinie einer Längsrippe an den Zeilen nicht); N aus den Ableitungen, nach außen.
 */
export function ellipseMantle(s, rt, profile, fillet, t, zStart = 0, res = DEFAULT_RES) {
  const rows = shellRows(s.rim ? { ...s, rim: undefined } : s, rt, profile, fillet, t, res, zStart);
  const info = rows.map(row => {
    const cum = [0];
    for (let j = 1; j < row.length; j++) cum.push(cum[j - 1] + Math.hypot(row[j][0] - row[j - 1][0], row[j][2] - row[j - 1][2]));
    const m = row.length >> 1, h = row.length % 2 ? row[m][1] : (row[m - 1][1] + row[m][1]) / 2, S = cum.at(-1);
    const [cx, cz] = at(row, cum, S / 2);
    return { cum, S, h, c: [cx, 0, cz] };
  });
  // Zeilen mit fortschreitender Mitte (die erste kann bei z = zStart mehrfach liegen)
  const keep = info.map((r, i) => i).filter((i, k, all) => k === 0 || info[i].c[2] > info[all[k - 1]].c[2] + 1e-6);
  const zc = keep.map(i => info[i].c[2]);
  const rowPoint = (k, phi) => {
    const i = keep[Math.min(Math.max(k, 0), keep.length - 1)], { cum, S, h } = info[i];
    const c = Math.cos(phi), sn = Math.sin(phi), a = S / 2 - t, b = h - t, len = Math.hypot(b * c, a * sn) || 1;
    const [x, z] = at(rows[i], cum, S / 2 + a * c + t * b * c / len);
    return [x, b * sn + t * a * sn / len, z];
  };
  const point = (z, phi) => {
    const zq = Math.min(Math.max(z, zc[0]), zc.at(-1));
    let lo = 0, hi = zc.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; zc[m] <= zq ? (lo = m) : (hi = m); }
    const f = hi > lo ? (zq - zc[lo]) / (zc[hi] - zc[lo]) : 0, f2 = f * f, f3 = f2 * f;
    const p0 = rowPoint(lo - 1, phi), p1 = rowPoint(lo, phi), p2 = rowPoint(hi, phi), p3 = rowPoint(hi + 1, phi);
    return [0, 1, 2].map(q => 0.5 * (2 * p1[q] + (p2[q] - p0[q]) * f + (2 * p0[q] - 5 * p1[q] + 4 * p2[q] - p3[q]) * f2 + (3 * p1[q] - p0[q] - 3 * p2[q] + p3[q]) * f3));
  };
  const centre = z => {
    const zq = Math.min(Math.max(z, zc[0]), zc.at(-1));
    let k = 0;
    while (k < zc.length - 2 && zc[k + 1] < zq) k++;
    const u = zc[k + 1] > zc[k] ? (zq - zc[k]) / (zc[k + 1] - zc[k]) : 0, A = info[keep[k]].c, B = info[keep[Math.min(k + 1, keep.length - 1)]].c;
    return [A[0] + (B[0] - A[0]) * u, 0, A[2] + (B[2] - A[2]) * u];
  };
  const dz = 0.05, dp = 1e-3;
  const atFn = (z, phi) => {
    const P = point(z, phi);
    const za = Math.max(zc[0], z - dz), zb = Math.min(zc.at(-1), z + dz);
    const Pz = zb > za ? point(zb, phi).map((v, q) => v - point(za, phi)[q]) : [0, 0, 1];
    const Pp = point(z, phi + dp).map((v, q) => v - point(z, phi - dp)[q]);
    let N = [Pz[1] * Pp[2] - Pz[2] * Pp[1], Pz[2] * Pp[0] - Pz[0] * Pp[2], Pz[0] * Pp[1] - Pz[1] * Pp[0]];
    const C = centre(z), l = Math.hypot(...N) || 1;
    if (N[0] * (P[0] - C[0]) + N[1] * (P[1] - C[1]) + N[2] * (P[2] - C[2]) < 0) N = N.map(v => -v);
    return { P, N: N.map(v => v / l) };
  };
  return { at: atFn, L: zc.at(-1), uMin: zc[0], zStart, zEnd: Infinity, plane: false };
}

/** Flansch gegen den Randzug der Außenfläche bei z = Dicke auflösen. */
export function ellipseFlangeLayout(s, rt, profile, fillet, t, flange, res = DEFAULT_RES) {
  const outer = outerBody(s, rt, profile, fillet, t, res, flange.thickness);
  return resolveFlange(outer.throatLoop.slice(0, -1), flange, res);
}

/**
 * Schale mit Wandstärke t: Außenfläche + Innenfläche (Luftvolumen, umgedreht) + Throat bündig (ebener Ring) oder Flansch (samt Stützrippen) +
 * Stirnfläche am Mund (je Viertel eine Regelfläche von der Innen- zur Außenkante der letzten Zeile).
 */
export function buildEllipseShellGeometry(s, rt, profile, fillet, t, flange = null, res = DEFAULT_RES, wallRibs = null) {
  const { flange: nRim } = resOf(res);
  const layout = flange && (flange.centers ? flange : ellipseFlangeLayout(s, rt, profile, fillet, t, flange, res));
  const air = buildEllipseHornGeometry(s, rt, profile, fillet, res);
  const outer = outerBody(s, rt, profile, fillet, t, res, layout ? layout.thickness : 0, air.sign);
  const inner = air.surfaces.filter(f => f.name.startsWith("ellipseWall")).map(f => ({ ...inverted(f), name: `inner.${f.name}` }));
  const throat = layout
    ? flangeSurfaces(layout, air.throatLoop, outer.throatLoop, res)
    : [{ name: "rimThroat", section: "rim", triangles: zipper(air.throatLoop, outer.throatLoop), outward: () => [0, 0, -1] }];
  const ribs = layout?.ribs ? flangeRibs(outer.surfaces, layout, nRim, t, flangeRounds(layout, nRim).rim) : null;
  // Stirnfläche am Mund: Regelfläche von der Innen- zur Außenkante der letzten Zeile, gegen die Zellenregel (so läuft sie gegen beide Nachbarn)
  const rimMouth = [0, 1, 2, 3].map(q => surface(`rimMouthQ${q}`, "rim", [air.surfaces[q].grid.at(-1), outer.surfaces[q].grid.at(-1)], -air.sign));
  // Wandrippen auf dem Mantel (mantle-ribs.js): Wand am Netz der Außenfläche gemessen
  const zStart = layout ? layout.thickness : 0;
  const ribSet = wallRibs?.mantle
    ? mantleRibBodies(wallRibs, { ...ellipseMantle(s, rt, profile, fillet, t, zStart, res), flanges: { throat: !!layout, mouth: false } }, surfaceTriangles(outer.surfaces), t) : null;
  return {
    surfaces: [...outer.surfaces, ...inner, ...throat, ...(ribs?.surfaces ?? []), ...(ribSet?.surfaces ?? []), ...rimMouth],
    ribs: ribs && { count: ribs.count, length: ribs.length, overlap: ribs.overlap, shapes: ribs.shapes, thickness: layout.ribs.thickness },
    wallRibs: mantleStats(ribSet),
  };
}
