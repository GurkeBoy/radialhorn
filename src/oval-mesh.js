/**
 * 3D-Körper der ovalen Bauform als Flächengitter: Luftvolumen. Koordinaten wie horn-mesh.js: [X, Y, Z] = [x, h, z] in mm, Z = Hornachse,
 * Throat in der Ebene z = 0, ebene Mundfläche bei z = L. Die Wand ist wie beim runden Horn in vier Viertel um die Achse geteilt (je ein
 * Gitter Zeilen entlang der Achse × Spalten um die Achse): so enthält keine Fläche ihre eigene Naht, das STEP-B-Rep bleibt einfach.
 * Jede Zeile ist der Querschnitt an der Stelle z: eine Ellipse (a(z)·cos φ, b(z)·sin φ) oder, rechteckige Form (s.box), ein Rechteck 2a × 2b
 * mit gerundeten Ecken (je Viertel drei Flächen: Seite, Ecke, Deckel). Throat-Scheibe und Mundscheibe schließen den Körper (Fächer).
 * Der Querschnitt kommt aus sectionOf (Punkt, Normale in der Querschnittsebene, Wandneigung) – Schale, Mundabschluss, Flansch und Rippen
 * sind damit für beide Formen dieselbe Rechnung.
 */
import { curvesOf, boxRadius } from "./oval.js";
import { mouthFlangeSurfaces, resolveMouthFlange } from "./mouth-flange.js";
import { mouthFlangeThickness } from "./rim.js";
import { resOf, DEFAULT_RES, zipper, resolveFlange, flangeSurfaces, flangeRounds, DRAFT_RES } from "./horn-mesh.js";
import { flangeRibs, surfaceTriangles } from "./flange-ribs.js";
import { mantleRibBodies, mantleStats } from "./mantle-ribs.js";

/**
 * Querschnitt: Spalten je Viertel (Q, von der +x- zur +y-Achse), die Flächen eines Viertels als Spaltenbereiche (parts) und point(row, j):
 * Punkt der Spalte j (0 … 4Q) an der Zeile row = { a, b, da, db, z } → [x, y, nx, ny, g]; (nx, ny) = Außennormale in der Querschnittsebene,
 * g = Änderung der Wand in dieser Richtung je mm Länge (die Flächennormale ist (nx, ny, −g)).
 */
function sectionOf(s, res) {
  const { round: steps } = resOf(res);
  if (!s.box) {
    return {
      Q: steps, parts: [["", 0, steps]],
      point: ({ a, b, da, db }, j) => {
        const phi = Math.PI / 2 * j / steps, cs = Math.cos(phi), sn = Math.sin(phi);
        const nx = b * cs, ny = a * sn, len = Math.hypot(nx, ny) || 1;
        return [a * cs, b * sn, nx / len, ny / len, (a * db * sn * sn + b * da * cs * cs) / len];
      },
    };
  }
  const flat = Math.max(4, Math.ceil(steps / 2)), Q = 2 * flat + steps;
  // erstes Viertel: Seite (x = a) von y = 0 aufwärts, Viertelkreis, Deckel (y = b) bis x = 0
  const first = ({ a, b, da, db, z }, i) => {
    const [r, dr] = boxRadius(s, z, a, b, da, db);
    if (i < flat) return [a, (b - r) * i / flat, 1, 0, da];
    if (i > flat + steps) return [(a - r) * (Q - i) / flat, b, 0, 1, db];
    const psi = Math.PI / 2 * (i - flat) / steps, cs = Math.cos(psi), sn = Math.sin(psi);
    return [a - r + r * cs, b - r + r * sn, cs, sn, da * cs + db * sn + dr * (1 - cs - sn)];
  };
  return {
    Q, parts: [["a", 0, flat], ["b", flat, flat + steps], ["c", flat + steps, Q]],
    point: (row, j) => {
      const q = Math.min(3, Math.floor(j / Q)), k = j - q * Q;
      const [x, y, nx, ny, g] = first(row, q % 2 ? Q - k : k);
      const sx = q === 1 || q === 2 ? -1 : 1, sy = q >= 2 ? -1 : 1;
      return [sx * x, sy * y, sx * nx, sy * ny, g];
    },
  };
}

/** Wandflächen eines Gitters aus vollen Zeilen (Spalten 0 … 4Q) in Viertel und deren Teile zerlegen. */
const wallPatches = (section, rows, prefix) => [0, 1, 2, 3].flatMap(q => section.parts.map(([part, from, to]) => ({
  name: `${prefix}ovalWallQ${q}${part}`, section: "linear",
  grid: rows.map(row => row.slice(q * section.Q + from, q * section.Q + to + 1)), outward: radialOut,
})));

/** Aufeinanderfolgende gleiche Punkte eines geschlossenen Rings entfernen (zusammengefallene Seiten und Ecken). */
const distinct = ring => ring.filter((p, i) => {
  const q = ring[(i + ring.length - 1) % ring.length];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 1e-9;
});

/** Außenrichtung weg von der Achse (Wandflächen). */
const radialOut = ([x, h]) => { const r = Math.hypot(x, h) || 1; return [x / r, h / r, 0]; };

/** Lagen z der Zeilen: dichter am Hals, wo die Kurven am stärksten gekrümmt sind. */
export const ovalStations = (L, n) => Array.from({ length: n + 1 }, (_, i) => L * (i / n) ** 1.6);

/** Fächer von der Mitte zu einem Ring (geschlossen), nach außen (Richtung) orientiert. */
const disc = (centre, ringPoints) => ringPoints.map((p, i) => [centre, p, ringPoints[(i + 1) % ringPoints.length]]);

/**
 * Luftvolumen der ovalen bzw. rechteckigen Form als geschlossener Körper (Wand, Throat-Scheibe, Mundscheibe).
 * @returns {{ surfaces: object[], throatLoop: number[][] }}  throatLoop: geschlossener Randzug am Throat [x, h, z]
 */
export function buildOvalHornGeometry(s, rt, res = DEFAULT_RES) {
  const { axial } = resOf(res);
  const { h: ch, v: cv } = curvesOf(s);
  const section = sectionOf(s, res);
  const rows = ovalStations(s.L, 3 * axial).map(z => {
    const row = { z, a: ch.r(z), b: cv.r(z), da: ch.slope(z), db: cv.slope(z) };
    return Array.from({ length: 4 * section.Q + 1 }, (_, j) => { const [x, y] = section.point(row, j % (4 * section.Q)); return [x, y, z]; });
  });

  const surfaces = wallPatches(section, rows, "");
  const throatRing = distinct(rows[0].slice(0, -1)), mouthRing = distinct(rows[rows.length - 1].slice(0, -1));
  surfaces.push(
    { name: "capThroat", section: "cap", triangles: disc([0, 0, 0], throatRing), outward: () => [0, 0, -1] },
    { name: "capMouth", section: "cap", triangles: disc([0, 0, s.L], mouthRing), outward: () => [0, 0, 1] },
  );
  return { surfaces, throatLoop: [...throatRing, throatRing[0]] };
}

// ── Schale ────────────────────────────────────────────────────────────────────────────────────────────────────────────


const flip = f => p => f(p).map(v => -v);

/**
 * Außenfläche der Schale: die Innenfläche um t entlang ihrer Normalen nach außen versetzt, an der Ebene z = zStart (Throat bzw. Flansch-
 * Vorderseite) und am Mund (z = L) eben abgeschnitten. Die Normale der Fläche P(z, φ) = (a·cos φ, b·sin φ, z) ist
 * N = (b·cos φ, a·sin φ, −(a·b′·sin²φ + b·a′·cos²φ)), die Wand ist also senkrecht zur Fläche genau t dick. Der Versatz zeigt nach hinten
 * (z fällt), deshalb beginnt die Außenfläche mit Innenpunkten bei z > zStart (dort wird abgeschnitten); hinter dem Mund wird die
 * Innenwand mit ihrer Tangente verlängert und der Versatz bei z = L abgeschnitten. Jede Spalte (feste φ) wird auf gleich viele Zeilen
 * umverteilt; die z-Werte einer Spalte laufen nie zurück (eine Schlaufe bei zu dicker Wand wird zu einem senkrechten Stück zusammengedrückt).
 *
 * Mundabschluss (s.rim): "plane" – Stirnfläche in der Mundebene z = L; "wall" – senkrecht zur Wand (Stirnfläche entlang der Flächennormalen,
 * die Wand endet genau t von der Innenkante); "angle" – Stirnfläche unter dem Winkel δ ≥ 0 zur Mundebene (δ = 0 ist die Mundebene, δ > 0 kippt
 * die Außenkante nach hinten; nach vorn gekippt entstünden lange Spitzen, deshalb nicht erlaubt). Die Stirnfläche geht von der Innenkante P_m(φ) in Richtung D = cos δ·n̂ − sin δ·ẑ (n̂: Normale der
 * Ellipse in der Mundebene; senkrecht zur Wand ist δ = δw(φ) mit tan δw = (a·b′·sin²φ + b·a′·cos²φ)/|(b·cos φ, a·sin φ)|); die Spalte
 * wird dort abgeschnitten, wo sie die Tangentialebene dieser Stirnfläche (durch P_m, aufgespannt von D und der Ellipsentangente) schneidet.
 * Rechteckige Form: dieselbe Rechnung mit Punkt und Normale aus sectionOf; die Außenecke hat dadurch den Radius r + t.
 * @returns {{ columnOf: (j: number) => number[][], columns: number, K: number, section: object }}  columnOf(j): Punkte [x, y, z] der Spalte j
 */
function outerColumns(s, t, res, zStart) {
  const { axial } = resOf(res);
  const { h: ch, v: cv } = curvesOf(s);
  const section = sectionOf(s, res);
  const L = s.L, n = 3 * axial, extra = Math.max(6, Math.ceil(n / 8));
  // Mundflansch: die Wand endet eben an der Rückseite der Platte (der Mundabschluss entfällt)
  const zEnd = s.mouthFlange ? L - mouthFlangeThickness(s.mouthFlange, L, zStart) : L;
  const rimMode = s.mouthFlange ? "plane" : s.rim?.mode ?? "plane", ext = t + 2;
  const at = (c, z) => z <= L
    ? { r: c.r(z), d: c.slope(z) }
    : { r: c.r(L) + c.slope(L) * (z - L), d: c.slope(L) };   // hinter dem Mund: Tangente
  const zs = [...ovalStations(L, n), ...Array.from({ length: extra }, (_, k) => L + ext * (k + 1) / extra)];
  const K = n;                                              // Zeilen der Außenfläche
  const columns = 4 * section.Q;
  const rowAt = z => { const A = at(ch, z), B = at(cv, z); return { z, a: A.r, b: B.r, da: A.d, db: B.d }; };
  const rows = zs.map(rowAt), mouthRow = rowAt(L);

  const columnOf = j => {
    const pts = rows.map(row => {
      const [x, y, nx, ny, g] = section.point(row, j), len = Math.hypot(nx, ny, g);
      return [x + t * nx / len, y + t * ny / len, row.z - t * g / len];
    });
    for (let i = 1; i < pts.length; i++) if (pts[i][2] < pts[i - 1][2]) pts[i][2] = pts[i - 1][2];   // z läuft nie zurück
    // Schnitt mit z = zStart und z = L (fortlaufende Zeilennummer u)
    const cut = (zc, from) => {
      let i = from === "start" ? 0 : pts.length - 1;
      if (from === "start") while (i < pts.length - 1 && pts[i][2] < zc) i++;
      else while (i > 0 && pts[i - 1][2] >= zc) i--;
      return i === 0 || pts[i][2] === pts[i - 1][2] ? i : i - 1 + (zc - pts[i - 1][2]) / (pts[i][2] - pts[i - 1][2]);
    };
    const u0 = cut(zStart, "start");
    // Ende der Spalte: Mundebene, genau der Versatz der Innenkante (senkrecht zur Wand: Station z = L) oder der Schnitt mit der Tangentialebene der
    // Stirnfläche. Bei senkrecht zur Wand berührt die Ebene die Außenfläche nur (Vorzeichenwechsel unsicher) – deshalb dort ohne Suche; beim
    // Winkel (δ ≥ 0, die Außenkante liegt hinter dem Versatz der Innenkante oder auf ihm) zählt der Vorzeichenwechsel, der der Station z = L am
    // nächsten liegt; gibt es keinen, endet die Spalte am Versatz der Innenkante
    let u1;
    if (rimMode === "plane") u1 = cut(zEnd, "end");
    else if (rimMode === "wall") u1 = n;
    else {
      const [mx, my, nmx, nmy] = section.point(mouthRow, j);
      const nxy = [nmx, nmy], tan = [-nmy, nmx];
      const delta = Math.max(0, s.rim.angle ?? 0);
      const D = [Math.cos(delta) * nxy[0], Math.cos(delta) * nxy[1], -Math.sin(delta)];
      let M = [tan[1] * D[2], -tan[0] * D[2], tan[0] * D[1] - tan[1] * D[0]];   // T × D
      if (M[2] < 0) M = M.map(v => -v);
      const Pm = [mx, my, L];
      const f = p => (p[0] - Pm[0]) * M[0] + (p[1] - Pm[1]) * M[1] + (p[2] - Pm[2]) * M[2];
      let best = null, f0 = f(pts[0]);
      for (let i = 0; i < pts.length - 1; i++) {
        const f1 = f(pts[i + 1]);
        if (f0 < 0 && f1 >= 0) { const u = i + (-f0) / (f1 - f0); if (best === null || Math.abs(u - n) < Math.abs(best - n)) best = u; }
        f0 = f1;
      }
      u1 = best ?? n;
    }
    return Array.from({ length: K + 1 }, (_, k) => {
      const u = k === 0 ? u0 : k === K ? u1 : u0 + (u1 - u0) * k / K, i = Math.min(Math.floor(u), pts.length - 2), f = u - i;
      const p = pts[i].map((v, c) => v + (pts[i + 1][c] - v) * f);
      if (k === 0) p[2] = zStart;
      if (k === K && rimMode === "plane") p[2] = zEnd;
      return p;
    });
  };
  return { columnOf, columns, K, section };
}

/**
 * Mantel der Schale (Außenfläche) für Wandrippen (mantle-ribs.js): at(z, phi) → { P, N } – Punkt der Außenfläche über der Wandstelle z
 * (0 … L) in der Richtung phi [rad] um die Achse (Winkel des Innenpunkts in der Querschnittsebene, 0 = +x, π/2 = oben) und die
 * Außennormale dort (die der Innenwand, die Schale ist um t entlang ihr versetzt). zStart: Beginn der Schale (Flansch), zEnd: Ende an der
 * Mundebene bzw. Rückseite des Mundflanschs; plane: der Mantel endet dort eben (sonst am Wandende z = L mit dem Mundabschluss).
 * @returns {{ at: (z: number, phi: number) => { P: number[], N: number[] }, L: number, zStart: number, zEnd: number, plane: boolean }}
 */
export function ovalMantle(s, t, zStart = 0) {
  const { h: ch, v: cv } = curvesOf(s);
  const section = sectionOf(s, DEFAULT_RES), Q = section.Q, L = s.L;
  const rowAt = z => ({ z, a: ch.r(z), b: cv.r(z), da: ch.slope(z), db: cv.slope(z) });
  // Spalte zur Richtung phi: im Viertel q steigt der Winkel des Innenpunkts mit der Spalte (Halbieren)
  const columnOf = (row, phi) => {
    const f = ((phi % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), q = Math.min(3, Math.floor(f / (Math.PI / 2))), goal = f - q * Math.PI / 2;
    const local = k => { const [x, y] = section.point(row, q * Q + k), th = Math.atan2(Math.abs(y), Math.abs(x)); return q % 2 ? Math.PI / 2 - th : th; };
    let lo = 0, hi = Q;
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; local(mid) < goal ? (lo = mid) : (hi = mid); }
    return q * Q + (lo + hi) / 2;
  };
  const at = (z, phi) => {
    const row = rowAt(Math.min(Math.max(z, 0), L)), [x, y, nx, ny, g] = section.point(row, columnOf(row, phi)), len = Math.hypot(nx, ny, g);
    return { P: [x + t * nx / len, y + t * ny / len, z - t * g / len], N: [nx / len, ny / len, -g / len] };
  };
  const plane = s.mouthFlange || (s.rim?.mode ?? "plane") === "plane";
  const zEnd = s.mouthFlange ? L - mouthFlangeThickness(s.mouthFlange, L, zStart) : L;
  return { at, L, zStart, zEnd, plane };
}

function ovalOuterBody(s, t, res, zStart = 0) {
  const { columnOf, columns, K, section } = outerColumns(s, t, res, zStart);
  const cols = Array.from({ length: columns }, (_, j) => columnOf(j));
  const rows = Array.from({ length: K + 1 }, (_, k) => Array.from({ length: columns + 1 }, (_, j) => cols[j % columns][k]));
  const surfaces = wallPatches(section, rows, "outer.");
  const loop = k => { const r = distinct(cols.map(c => c[k])); return [...r, r[0]]; };
  return { surfaces, throatLoop: loop(0), mouthLoop: loop(K) };
}

/**
 * Außenumriss der Schale in den beiden Hauptschnitten (für die Profilansichten): horizontal die Spalte φ = 0 als [x, z], vertikal die
 * Spalte φ = 90° als [y, z] – dort liegt die Normale in der Schnittebene, der Abstand zur Innenwand ist genau t.
 * @returns {{ h: number[][], v: number[][] }}
 */
export function ovalShellOutline(s, t, zStart = 0, res = DRAFT_RES) {
  const { columnOf, columns } = outerColumns(s, t, res, zStart);
  return { h: columnOf(0).map(p => [p[0], p[2]]), v: columnOf(columns / 4).map(p => [p[1], p[2]]) };
}

/** Flansch gegen den Randzug der Außenfläche bei z = Dicke auflösen (wie roundFlangeLayout). */
export function ovalFlangeLayout(s, rt, t, flange, res = DEFAULT_RES) {
  const outer = ovalOuterBody(s, t, res, flange.thickness);
  return resolveFlange(outer.throatLoop.slice(0, -1), flange, res);
}

/** Mundflansch (s.mouthFlange) gegen Mundöffnung und Außenwand auflösen; zStart: Dicke des Throat-Flanschs. */
export function ovalMouthFlangeLayout(s, rt, t, zStart = 0, res = DEFAULT_RES) {
  const air = buildOvalHornGeometry(s, rt, res), outer = ovalOuterBody(s, t, res, zStart);
  const mouth = air.surfaces.find(f => f.name === "capMouth").triangles.map(([, p]) => p);
  return resolveMouthFlange(s.mouthFlange, mouth, outer.mouthLoop.slice(0, -1), zStart);
}

/**
 * Schale der ovalen Form mit Wandstärke t: Außenfläche (ovalOuterBody) + Innenfläche (Luftvolumen, umgedreht) + Throat bündig (ebener
 * Ring) oder Flansch (flangeSurfaces, samt Stützrippen) + ebener Ring am Mund.
 */
export function buildOvalShellGeometry(s, rt, t, flange = null, res = DEFAULT_RES, wallRibs = null) {
  const { flange: nRim } = resOf(res);
  const layout = flange && (flange.centers ? flange : ovalFlangeLayout(s, rt, t, flange, res));
  const air = buildOvalHornGeometry(s, rt, res);
  const outer = ovalOuterBody(s, t, res, layout ? layout.thickness : 0);
  const inner = air.surfaces.filter(f => f.name.startsWith("ovalWall")).map(f => ({ ...f, name: `inner.${f.name}`, outward: flip(f.outward) }));
  const airWall = air.surfaces.filter(f => f.name.startsWith("ovalWall"));
  const mouthLoop = air.surfaces.find(f => f.name === "capMouth").triangles.map(([, p]) => p);
  const throat = layout
    ? flangeSurfaces(layout, air.throatLoop, outer.throatLoop, res)
    : [{ name: "rimThroat", section: "rim", triangles: zipper(air.throatLoop, outer.throatLoop), outward: () => [0, 0, -1] }];
  // Mundabschluss: Mundflansch, sonst in der Mundebene ein ebener Ring bzw. je Viertel eine Regelfläche (zwei Zeilen) von innen nach außen
  const backLoop = outer.mouthLoop.slice(0, -1);
  const rimMouth = s.mouthFlange
    ? mouthFlangeSurfaces(resolveMouthFlange(s.mouthFlange, mouthLoop, backLoop, layout ? layout.thickness : 0), mouthLoop, backLoop, { nRim, nHole: resOf(res).hole })
    : (s.rim?.mode ?? "plane") === "plane"
    ? [{ name: "rimMouth", section: "rim", triangles: zipper([...mouthLoop, mouthLoop[0]], outer.mouthLoop), outward: () => [0, 0, 1] }]
    : airWall.map((f, i) => ({
      name: `rimMouth${f.name.slice("ovalWall".length)}`, section: "rim",
      grid: [f.grid.at(-1), outer.surfaces[i].grid.at(-1)], outward: () => [0, 0, 1],
    }));
  const ribs = layout?.ribs ? flangeRibs(outer.surfaces, layout, nRim, t, flangeRounds(layout, nRim).rim) : null;
  // Wandrippen auf dem Mantel (mantle-ribs.js): Wand am Netz der Außenfläche gemessen
  const zStart = layout ? layout.thickness : 0;
  const ribSet = wallRibs?.mantle
    ? mantleRibBodies(wallRibs, { ...ovalMantle(s, t, zStart), flanges: { throat: !!layout, mouth: !!s.mouthFlange } }, surfaceTriangles(outer.surfaces), t) : null;
  return {
    surfaces: [
      ...outer.surfaces, ...inner, ...throat, ...(ribs?.surfaces ?? []), ...(ribSet?.surfaces ?? []),
      ...rimMouth,
    ],
    ribs: ribs && { count: ribs.count, length: ribs.length, overlap: ribs.overlap, shapes: ribs.shapes, thickness: layout.ribs.thickness },
    wallRibs: mantleStats(ribSet),
  };
}
