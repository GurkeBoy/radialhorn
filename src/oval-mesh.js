/**
 * 3D-Körper der ovalen Bauform als Flächengitter: Luftvolumen. Koordinaten wie horn-mesh.js: [X, Y, Z] = [x, h, z] in mm, Z = Hornachse,
 * Throat in der Ebene z = 0, ebene Mundfläche bei z = L. Die Wand ist wie beim runden Horn in vier Viertel um die Achse geteilt (je ein
 * Gitter Zeilen entlang der Achse × Spalten um die Achse): so enthält keine Fläche ihre eigene Naht, das STEP-B-Rep bleibt einfach.
 * Jede Zeile ist eine Ellipse (a(z)·cos φ, b(z)·sin φ); Throat-Scheibe und Mundscheibe schließen den Körper (Fächer).
 * Schale und Flansch gibt es für die ovale Form noch nicht.
 */
import { curvesOf } from "./oval.js";
import { resOf, DEFAULT_RES, zipper, resolveFlange, flangeSurfaces, flangeRounds, DRAFT_RES } from "./horn-mesh.js";
import { flangeRibs } from "./flange-ribs.js";

/** Winkel der Spalten um die Achse: steps Schritte je Viertel (q = 0 … 3), von 0 bis 2π. */
const quadrantAngles = (q, steps) => Array.from({ length: steps + 1 }, (_, j) => Math.PI / 2 * (q * steps + j) / steps);

/** Außenrichtung weg von der Achse (Wandflächen). */
const radialOut = ([x, h]) => { const r = Math.hypot(x, h) || 1; return [x / r, h / r, 0]; };

/** Lagen z der Zeilen: dichter am Hals, wo die Kurven am stärksten gekrümmt sind. */
export const ovalStations = (L, n) => Array.from({ length: n + 1 }, (_, i) => L * (i / n) ** 1.6);

/** Fächer von der Mitte zu einem Ring (geschlossen), nach außen (Richtung) orientiert. */
const disc = (centre, ringPoints) => ringPoints.map((p, i) => [centre, p, ringPoints[(i + 1) % ringPoints.length]]);

/**
 * Luftvolumen der ovalen Form als geschlossener Körper (Wand, Throat-Scheibe, Mundscheibe).
 * @returns {{ surfaces: object[], throatLoop: number[][] }}  throatLoop: geschlossener Randzug am Throat [x, h, z]
 */
export function buildOvalHornGeometry(s, rt, res = DEFAULT_RES) {
  const { round: steps, axial } = resOf(res);
  const { h: ch, v: cv } = curvesOf(s);
  const zs = ovalStations(s.L, 3 * axial);
  const rows = zs.map(z => ({ z, a: ch.r(z), b: cv.r(z) }));
  const ellipse = ({ z, a, b }, angles) => angles.map(phi => [a * Math.cos(phi), b * Math.sin(phi), z]);
  const ringOf = row => [0, 1, 2, 3].flatMap(q => ellipse(row, quadrantAngles(q, steps).slice(0, -1)));

  const surfaces = [0, 1, 2, 3].map(q => {
    const angles = quadrantAngles(q, steps);
    return { name: `ovalWallQ${q}`, section: "linear", grid: rows.map(row => ellipse(row, angles)), outward: radialOut };
  });
  const throatRing = ringOf(rows[0]), mouthRing = ringOf(rows[rows.length - 1]);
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
 * @returns {{ columnOf: (j: number) => number[][], columns: number, K: number }}  columnOf(j): Punkte [x, y, z] der Spalte j (φ = 2π·j/columns)
 */
function outerColumns(s, t, res, zStart) {
  const { round: steps, axial } = resOf(res);
  const { h: ch, v: cv } = curvesOf(s);
  const L = s.L, n = 3 * axial, extra = Math.max(6, Math.ceil(n / 8));
  const rimMode = s.rim?.mode ?? "plane", ext = t + 2;
  const at = (c, z) => z <= L
    ? { r: c.r(z), d: c.slope(z) }
    : { r: c.r(L) + c.slope(L) * (z - L), d: c.slope(L) };   // hinter dem Mund: Tangente
  const zs = [...ovalStations(L, n), ...Array.from({ length: extra }, (_, k) => L + ext * (k + 1) / extra)];
  const K = n;                                              // Zeilen der Außenfläche
  const columns = 4 * steps;

  const columnOf = j => {
    const phi = 2 * Math.PI * j / columns, cs = Math.cos(phi), sn = Math.sin(phi);
    const pts = zs.map(z => {
      const A = at(ch, z), B = at(cv, z);
      const nx = B.r * cs, ny = A.r * sn, nz = -(A.r * B.d * sn * sn + B.r * A.d * cs * cs);
      const len = Math.hypot(nx, ny, nz);
      return [A.r * cs + t * nx / len, B.r * sn + t * ny / len, z + t * nz / len];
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
    if (rimMode === "plane") u1 = cut(L, "end");
    else if (rimMode === "wall") u1 = n;
    else {
      const Am = ch.r(L), Bm = cv.r(L);
      const nl = Math.hypot(Bm * cs, Am * sn) || 1, tl = Math.hypot(Am * sn, Bm * cs) || 1;
      const nxy = [Bm * cs / nl, Am * sn / nl], tan = [-Am * sn / tl, Bm * cs / tl];
      const delta = Math.max(0, s.rim.angle ?? 0);
      const D = [Math.cos(delta) * nxy[0], Math.cos(delta) * nxy[1], -Math.sin(delta)];
      let M = [tan[1] * D[2], -tan[0] * D[2], tan[0] * D[1] - tan[1] * D[0]];   // T × D
      if (M[2] < 0) M = M.map(v => -v);
      const Pm = [Am * cs, Bm * sn, L];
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
      if (k === K && rimMode === "plane") p[2] = L;
      return p;
    });
  };
  return { columnOf, columns, K };
}

function ovalOuterBody(s, t, res, zStart = 0) {
  const { round: steps } = resOf(res);
  const { columnOf, columns, K } = outerColumns(s, t, res, zStart);
  const cols = Array.from({ length: columns }, (_, j) => columnOf(j));
  const col = j => cols[((j % columns) + columns) % columns];
  const surfaces = [0, 1, 2, 3].map(q => ({
    name: `outer.ovalWallQ${q}`, section: "linear",
    grid: Array.from({ length: K + 1 }, (_, k) => Array.from({ length: steps + 1 }, (_, j) => col(q * steps + j)[k])),
    outward: radialOut,
  }));
  const loop = k => { const r = cols.map(c => c[k]); return [...r, r[0]]; };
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

/**
 * Schale der ovalen Form mit Wandstärke t: Außenfläche (ovalOuterBody) + Innenfläche (Luftvolumen, umgedreht) + Throat bündig (ebener
 * Ring) oder Flansch (flangeSurfaces, samt Stützrippen) + ebener Ring am Mund.
 */
export function buildOvalShellGeometry(s, rt, t, flange = null, res = DEFAULT_RES) {
  const { flange: nRim } = resOf(res);
  const layout = flange && (flange.centers ? flange : ovalFlangeLayout(s, rt, t, flange, res));
  const air = buildOvalHornGeometry(s, rt, res);
  const outer = ovalOuterBody(s, t, res, layout ? layout.thickness : 0);
  const inner = air.surfaces.filter(f => f.name.startsWith("ovalWall")).map(f => ({ ...f, name: `inner.${f.name}`, outward: flip(f.outward) }));
  const mouthLoop = air.surfaces.find(f => f.name === "capMouth").triangles.map(([, p]) => p);
  const throat = layout
    ? flangeSurfaces(layout, air.throatLoop, outer.throatLoop, res)
    : [{ name: "rimThroat", section: "rim", triangles: zipper(air.throatLoop, outer.throatLoop), outward: () => [0, 0, -1] }];
  // Mundabschluss: in der Mundebene ein ebener Ring, sonst je Viertel eine Regelfläche (zwei Zeilen) von der Innen- zur Außenkante
  const rimMouth = (s.rim?.mode ?? "plane") === "plane"
    ? [{ name: "rimMouth", section: "rim", triangles: zipper([...mouthLoop, mouthLoop[0]], outer.mouthLoop), outward: () => [0, 0, 1] }]
    : [0, 1, 2, 3].map(q => ({
      name: `rimMouthQ${q}`, section: "rim",
      grid: [air.surfaces[q].grid.at(-1), outer.surfaces[q].grid.at(-1)], outward: () => [0, 0, 1],
    }));
  const ribs = layout?.ribs ? flangeRibs(outer.surfaces, layout, nRim, t, flangeRounds(layout, nRim).rim) : null;
  return {
    surfaces: [
      ...outer.surfaces, ...inner, ...throat, ...(ribs?.surfaces ?? []),
      ...rimMouth,
    ],
    ribs: ribs && { count: ribs.count, length: ribs.length, overlap: ribs.overlap, shapes: ribs.shapes, thickness: layout.ribs.thickness },
  };
}
