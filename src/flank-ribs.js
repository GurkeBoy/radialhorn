// Seitliche Wandrippen: Rippen außen auf den Seitenwänden des Radialhorns (beide Seiten gleich), als Ergänzung zu den
// Rippen auf Deckel und Boden (wall-ribs.js).
//
// - Längsrippen stehen hochkant auf der Wand (senkrecht zur Wand, „Abstand von der Wand“ = Rippenhöhe) und laufen entlang
//   der Außenkontur, auf einem festen Anteil f der Wandhöhe an der Stelle (1 Rippe: auf Höhe der Hornachse; n Rippen
//   gleichmäßig wie die Längsrippen auf dem Deckel). Steigt der Deckel zum Mund hin, laufen sie mit auseinander.
// - Querrippen sind senkrechte Platten quer zur Wand (in der Ebene aus Wandnormale und Senkrechter) über die ganze
//   Wandhöhe, an eigenen Stellen oder an denen der Querrippen von Deckel und Boden.
// - Verbinden: die Querrippen von Deckel und Boden laufen über die Außenkante die Seite hinunter – zusammen ein Ring um
//   das Horn. Die Wellenfronten treffen die Wand senkrecht, die Deckelrippe kommt an der Kante also genau in Richtung der
//   Wandnormalen an. Außen an der Kante ist die Ecke gefüllt; ihr äußerer Rand ist gerundet (Radius 0 = eckig).
//
// Die Platten baut plateBody in einem Koordinatensystem an der Wand (Querrippe: entlang der Wand a, nach außen d, Höhe y –
// eine affine Abbildung, die Flächen bleiben eben; Längsrippe: Höhe y, nach außen d, Lauflänge s entlang der Kontur – im
// gekrümmten Eingang werden nicht mehr ebene Flächen in Dreiecke geteilt). Wo die Wand auf einer Höhe liegt, wird wie bei
// Deckel und Boden aus dem Außenkörper der Schale gelesen (senkrechter Strahl, Halbieren entlang der Normalen) – gerundete
// Längskanten, runder Throat und Mundverrundung gelten damit ohne eigene Formel.
//
// Koordinaten wie horn-mesh.js: [x, h, z]; Kontur der rechten Seite [[x, z], …] vom Throat (bzw. Flansch) bis zum
// Seitenwandende am Mund (shellPlanOutline). Die linke Seite ist das Spiegelbild.
import { wavefrontAtAxis } from "./horn-math.js";
import { cornerAngles, cornerStations, flushBreak, flushHeight, rampAt, rampGap, SIDE_END } from "./rib-corner.js";
import { plateBody, chainBody, pathNormals, volumeOf, cumulative, arcPosition, simplifyPlate, cylinderBody, cylinderFoot, cylinderArea, RAMP_SHAPES, rampShape, ROOT_DIP, rootFit, rowValues, shapeRow } from "./plate-body.js";

export const FLANK_CROSS_MODES = ["own", "deck"];

const STEP = 4;               // Stützstellen der Längsrippen entlang der Kontur [mm]
const Y_STEP = 1;             // Stützstellen der Querrippen über die Höhe [mm]
const MIN_JOIN = 0.05;        // gerades Stück bis zur Rundung einer durchgehenden Rippe mindestens so lang [mm], sonst beginnt sie am Zylinder
const MIN_RUN = 3;            // kürzestes Rippenstück [mm]
const BISECTIONS = 26;
const END_GAP = 0.3;          // freie Enden der Querrippen so weit unter der Deckelkante [mm]
const SIMPLIFY = 0.2;          // Ausdünnen: Abweichung der Kanten höchstens [mm]
const PLANAR = 1e-6;          // Abstand zur Ebene, bis zu dem eine Fläche als eben gilt [mm]
const CROSS_MOUTH_GAP = 5;    // letzte Querrippe höchstens so nah am Mund [mm] (wie auf dem Deckel)
const BOSS_MIN_WALL = 0.8;    // Wand des Zylinders um die Bohrung mindestens [mm] (wie auf dem Deckel)
const BORE_GAP = 0.25;        // Rippenstirn so weit vor der Bohrung eines Zylinders [mm] (wie auf dem Deckel)
const BOSS_RING = 16;         // Punkte je Kreis beim Abtasten der Wand unter einem Zylinder
const MIN_HEIGHT = 0.5;       // so weit muss ein Zylinder mindestens über die Wand reichen [mm]
const FRONT_FADE = 20;       // Längsrippen: Ende in der Throat-Ebene, die Zeilen stehen nach dieser Länge wieder quer zur Wand [mm]
const END_SNAP = 1;           // Längsrippen: so nah am Konturende (Mund, Throat) wird das Ende genau auf die Stirnebene gesetzt [mm]
const ARC_STEP = 0.5;         // Stützstellen im Eckbogen am Ende der Querrippen [mm]
const ARC_TOL = 0.02;         // … Ausdünnen der Höhen dort höchstens [mm] (sonst sind die Sehnen als Facetten zu sehen)
const ROOT_STEP = 1;          // … Stützstellen der Längsrippen mit Kehle [mm]
const ROOT_TOL = 0.01;        // Ausdünnen mit Kehle: Fußlinien (in der Welt) höchstens so weit neben den Stützstellen [mm] – mit 0,2
                              // standen sie auf der gekrümmten Seitenwand zwischen zwei Stützstellen über der Wand, die Kante wellte sich

const JOINT_STEP = 0.5;       // Säulen beim Messen der gemeinsamen Stücke an Kreuzungen, höchstens [mm]
const JOINT_MARGIN = 1;       // … so weit über Dicke und Kehlen hinaus [mm]

const fractions = n => Array.from({ length: n }, (_, i) => -1 + 2 * (i + 1) / (n + 1));

/** Achsenstellen der Querrippen (Anzahl, erste, letzte), begrenzt auf den Bereich der Wellenfronten vor dem Mund. */
export function crossAxes(cross, s) {
  const m = Math.round(cross.count);
  const zFirst = wavefrontAtAxis(s, -Infinity).zAxis, zLast = s.zApex - CROSS_MOUTH_GAP;
  const a = Math.min(Math.max(cross.from, zFirst), zLast), b = Math.min(Math.max(cross.to, zFirst), zLast);
  return m === 1 ? [a] : Array.from({ length: m }, (_, i) => a + (b - a) * i / (m - 1));
}

/** Lauflänge auf der Außenkontur, an der die Wellenfront mit Achsenstelle z die Wand trifft (sie trifft sie senkrecht). */
function stationOf(s, outline, z) {
  const w = wavefrontAtAxis(s, z);
  return arcPosition(outline, [w.radius * Math.sin(w.halfAngle), w.zCenter + w.radius * Math.cos(w.halfAngle)]);
}

/**
 * Seitliche Rippen auflösen (Lage auf der Kontur, ohne Netz).
 * @param s        Lösung (Radialhorn)
 * @param spec     { height, corner, long: { count, start: { mode, value }, end: { mode, value } } | null,
 *                   cross: { mode: "own" | "deck", count, from, to } | null, connect,
 *                   ramps: { long, cross: { start, end, through } }, bosses: { all, ids, boss: { d, h, bore, depth } } | null }
 * @param outline  Außenkontur der rechten Seite (shellPlanOutline)
 * @param deck     Querrippen auf Deckel/Boden: { zs: Achsenstellen, span, top, bottom } oder null
 * @returns {object | null}  { height, corner, outline, total, long: { fractions, from, to } | null,
 *   cross: [{ id, s, connect: { top, bottom } }], ramps, crossings: [{ id, s, f, long, cross }], bosses: [{ …Kreuzung, d, h, bore, depth }] }
 */
export function resolveFlankRibs(s, spec, outline, deck) {
  if (!spec || !(spec.height > 0) || !outline?.length) return null;
  const total = cumulative(outline).at(-1);
  const zFirst = wavefrontAtAxis(s, -Infinity).zAxis, zMouth = s.zApex;
  const at = z => stationOf(s, outline, Math.min(Math.max(z, zFirst), zMouth));

  let long = null;
  if (spec.long && spec.long.count >= 1) {
    const from = spec.long.start.mode === "z" ? at(spec.long.start.value) : 0;
    const to = spec.long.end.mode === "z" ? at(spec.long.end.value) : total;
    if (to - from >= MIN_RUN) long = { fractions: fractions(Math.round(spec.long.count)), from, to };
  }

  const cross = [];
  const add = (sPos, id, connect, z) => {
    const near = cross.find(c => Math.abs(c.s - sPos) < 1);
    const deckId = connect.top || connect.bottom ? id : undefined;   // verbunden: Kennung der Deckelrippe
    if (near) { near.connect.top ||= connect.top; near.connect.bottom ||= connect.bottom; near.deck ??= deckId; return; }
    if (sPos > 0 && sPos < total) cross.push({ id, s: sPos, z, connect: { ...connect }, ...(deckId ? { deck: deckId } : {}) });
  };
  const none = { top: false, bottom: false };
  if (spec.cross) {
    if (spec.cross.mode === "deck") (deck?.zs ?? []).forEach((z, i) => add(at(z), `Q${i + 1}`, none, z));
    else if (spec.cross.count >= 1) crossAxes(spec.cross, s).forEach((z, i) => add(at(z), `S${i + 1}`, none, z));
  }
  // verbinden: nur mit Querrippen von Wand zu Wand (zwischen den Längsrippen enden sie vor der Kante)
  if (spec.connect && deck?.span === "wall") deck.zs.forEach((z, i) => add(at(z), `Q${i + 1}`, { top: deck.top, bottom: deck.bottom }, z));
  cross.sort((a, b) => a.s - b.s);

  if (!long && !cross.length) return null;

  // Kreuzungen seitlicher Längs- und Querrippen („SL1S2“: Längsrippe 1, Querrippe S2), Zylinder an allen oder ausgewählten
  const crossings = [];
  if (long) long.fractions.forEach((f, i) => cross.forEach(c => {
    if (c.s > long.from && c.s < long.to) crossings.push({ id: `SL${i + 1}${c.id}`, s: c.s, f, long: i, cross: c.id });
  }));
  const bosses = [], b = spec.bosses;
  if (b && b.boss?.d > 0) for (const x of crossings) if (b.all || (b.ids ?? []).includes(x.id)) {
    const bore = b.boss.bore > 0 ? b.boss.bore : 0;
    bosses.push({ ...x, d: Math.max(b.boss.d, bore + 2 * BOSS_MIN_WALL), h: b.boss.h, bore, depth: b.boss.depth });
  }
  const ramp = r => ({ start: r?.start > 0 ? r.start : 0, end: r?.end > 0 ? r.end : 0, through: !!r?.through, flush: !!r?.flush, shape: RAMP_SHAPES.includes(r?.shape) ? r.shape : "linear" });
  return {
    height: spec.height, corner: Math.max(0, spec.corner ?? 0), outline, total, long, cross,
    ramps: { long: ramp(spec.ramps?.long), cross: ramp(spec.ramps?.cross) }, crossings, bosses,
  };
}

/** Rahmen der Kontur bei der Lauflänge s: Punkt P, Richtung T, Normale N nach außen (Länge 1). */
function frameOf(outline) {
  const cum = cumulative(outline), normals = pathNormals(outline), total = cum.at(-1);
  return s => {
    const a = Math.min(Math.max(s, 0), total);
    let k = 0;
    while (k < outline.length - 2 && cum[k + 1] < a) k++;
    const u = (a - cum[k]) / ((cum[k + 1] - cum[k]) || 1);
    const P = [outline[k][0] + (outline[k + 1][0] - outline[k][0]) * u, outline[k][1] + (outline[k + 1][1] - outline[k][1]) * u];
    const n = [normals[k][0] + (normals[k + 1][0] - normals[k][0]) * u, normals[k][1] + (normals[k + 1][1] - normals[k][1]) * u];
    const l = Math.hypot(...n) || 1, N = [n[0] / l, n[1] / l];
    return { P, N, T: [-N[1], N[0]] };   // pathNormals: N = (tz, −tx) → T = (−Nz, Nx)
  };
}

/** Flächen abbilden (lokal → Welt), bei umgekehrter Orientierung umdrehen; nicht mehr ebene Flächen in Dreiecke teilen. */
export function mapFaces(faces, map, flip) {
  const out = [];
  for (const face of faces) {
    const tris = face.map(tri => { const m = tri.map(map); return flip ? [m[0], m[2], m[1]] : m; });
    if (tris.length > 1 && !planar(tris)) out.push(...tris.map(t => [t]));
    else out.push(tris);
  }
  return out;
}

function planar(tris) {
  const [a, b, c] = tris[0];
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n);
  if (l < 1e-12) return false;
  return tris.every(t => t.every(p => Math.abs((p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1] + (p[2] - a[2]) * n[2]) / l < PLANAR));
}

// Spiegeln an x = 0 kehrt die Orientierung um: Gitter behalten ihre Zeilen, das Vorzeichen dreht sich
const mirror = p => [-p[0], p[1], p[2]];
const mirrorRuled = ruled => ruled.map(f => f.grid
  ? { grid: f.grid.map(row => row.map(mirror)), sign: -f.sign }
  : { triangles: f.triangles.map(([a, b, c]) => [mirror(a), mirror(c), mirror(b)]), ...(f.corners ? { corners: true } : {}) });
const mirrorFaces = faces => faces.map(f => f.map(([a, b, c]) => [[-a[0], a[1], a[2]], [-c[0], c[1], c[2]], [-b[0], b[1], b[2]]]));

/**
 * Plattenweg in lokalen Koordinaten ausdünnen (Douglas-Peucker), gemessen an der Lage in der Welt: ein Punkt entfällt, wenn
 * die Sehne seiner Nachbarn die abgebildete Unter- und Oberkante um höchstens SIMPLIFY [mm] verfehlt; mit Kehle auch die
 * Fußlinien der Kehlen (hw: halbe Dicke), dann höchstens ROOT_TOL.
 */
export function simplifyMapped(path, rows, map, tol = SIMPLIFY, hw = 0) {
  const edge = key => path.map(([a, b], k) => map([a, rows[k][key], b]));
  const lines = [edge("bottom"), edge("top")];
  if (rows.some(r => r.root?.some(x => x?.a > 0))) {
    tol = Math.min(tol, ROOT_TOL);
    const norms = pathNormals(path), shaped = rows.map(r => shapeRow(r, hw));
    for (const q of [0, 1]) {
      const foot = path.map(([a, b], k) => {
        const r = shaped[k].root?.[q];
        if (!(r?.a > 0)) return null;
        const o = (q ? 1 : -1) * (hw + r.a);
        return map([a + o * norms[k][0], r.base, b + o * norms[k][1]]);
      });
      if (foot.every(Boolean)) lines.push(foot);
    }
  }
  const keep = new Array(path.length).fill(false);
  keep[0] = keep[path.length - 1] = true;
  const stack = [[0, path.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    let worst = -1, at = -1;
    const shaped = rows[a].root || rows[a].head, va = rowValues(rows[a]), vb = rowValues(rows[b]), span = path[b][1] - path[a][1] || 1;
    for (let k = a + 1; k < b; k++) {
      let err = Math.max(...lines.map(line => chordDistance(line[a], line[b], line[k])));
      // verrundete Kanten: Fuß und Höhe der Kehlen, Kopfhöhe linear über die Lauflänge
      const u = (path[k][1] - path[a][1]) / span, vk = rowValues(rows[k]);
      if (shaped) for (let q = 2; q < vk.length; q++) err = Math.max(err, Math.abs(va[q] + (vb[q] - va[q]) * u - vk[q]));
      if (err > worst) { worst = err; at = k; }
    }
    if (worst > tol) { keep[at] = true; stack.push([a, at], [at, b]); }
  }
  return { path: path.filter((_, k) => keep[k]), rows: rows.filter((_, k) => keep[k]) };
}

/** Abstand des Punkts p zur Strecke a–b im Raum. */
function chordDistance(a, b, p) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1;
  const u = Math.min(1, Math.max(0, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l2));
  return Math.hypot(a[0] + u * d[0] - p[0], a[1] + u * d[1] - p[1], a[2] + u * d[2] - p[2]);
}

/** Eingebettetes Volumen einer Platte: je Stück Dicke × (Wand − Unterkante) × Länge, Trapez [mm³]; t: Zahl oder Dicke je Punkt (quer zum Weg). */
export function embedded(path, rows, t) {
  let v = 0;
  const width = (r, k) => (Array.isArray(t) ? t[k] : t) + (r.root ?? []).reduce((s, x) => s + (x?.a ?? 0), 0);   // mit Kehlen breiter
  for (let k = 0; k + 1 < path.length; k++) {
    const len = Math.hypot(path[k + 1][0] - path[k][0], path[k + 1][1] - path[k][1]);
    v += len * (width(rows[k], k) * Math.max(0, rows[k].w - rows[k].bottom) + width(rows[k + 1], k + 1) * Math.max(0, rows[k + 1].w - rows[k + 1].bottom)) / 2;
  }
  return v;
}

const CROWD_CELL = 0.2;   // Raster für ineinander steckende Zylinder [mm]
/**
 * Werkstoff, den die Summe der Körper doppelt zählt, wenn zwei benachbarte Zylinder einer Querrippe dichter stehen als ihr Durchmesser (eine
 * Seite): je Rasterzelle quer zur Achse die gezählten Höhen gegen die wirkliche; eine Bohrung geht auch durch den Nachbarn.
 * @param A,B  Zylinder { yc, R, r, W, mean, rim, top, bore }, A unten: Höhe der Achse, Radien, Wand (in der Mitte, im Mittel, am Rand unten und
 *             oben), Oberseite und Bohrungsgrund entlang der Achse
 */
export function crowdedOverlap(A, B) {
  const gap = B.yc - A.yc, from = gap - B.R, span = A.R - from;
  if (!(span > 0)) return 0;
  const n = Math.ceil(span / CROWD_CELL), m = Math.ceil(Math.min(A.R, B.R) / CROWD_CELL), cy = span / n, ca = Math.min(A.R, B.R) / m;
  // Wand: Parabel durch Mitte und Rand des näheren Zylinders
  const wall = (o, v) => { const [lo, hi] = o.rim; return o.W + (hi - lo) / 2 * (v / o.R) + ((hi + lo) / 2 - o.W) * (v / o.R) ** 2; };
  let sum = 0;
  for (let j = 0; j < n; j++) for (let k = 0; k < m; k++) {
    const y = from + (j + 0.5) * cy, a = (k + 0.5) * ca, da = Math.hypot(a, y), db = Math.hypot(a, gap - y);
    if (da >= A.R || db >= B.R) continue;
    const hA = da < A.r ? A.bore : A.top, hB = db < B.r ? B.bore : B.top;
    const real = da < A.r || db < B.r ? Math.min(da < A.r ? A.bore : Infinity, db < B.r ? B.bore : Infinity) : Math.max(hA, hB);
    sum += 2 * cy * ca * (hA - A.mean + hB - B.mean - real + (y < gap / 2 ? wall(A, y) : wall(B, y - gap)));
  }
  return sum;
}

/**
 * Berichtigung des Überlapps für ein Stück der Querrippe an einem oder zwischen zwei Zylindern (null: freies Ende). Je Zylinder und Seite ist
 * `end` schon abgezogen – zu viel, wenn es das Stück nicht gibt (zu kurz) oder es ganz oder teilweise in beiden Zylindern steckt.
 */
export function pieceOverlap(A, B, run, t, Hs) {
  const ends = (A?.end ?? 0) + (B?.end ?? 0);
  if (run < MIN_RUN) return -ends;
  if (!A || !B) return Math.min(0, run * t * Hs - ends);
  const gap = B.yc - A.yc;
  if (gap >= A.R + B.R) return 0;
  const n = 100, half = (R, v) => Math.sqrt(Math.max(0, R * R - v * v));
  let bare = 0;   // Rippe außerhalb beider Zylinder: Streifen quer zu ihr
  for (let k = 0; k < n; k++) { const a = (k + 0.5) / n * t / 2; bare += t / n * Math.max(0, gap - half(A.R, a) - half(B.R, a)); }
  return (run * t - bare) * Hs - ends;
}

/**
 * Körper der seitlichen Rippen (beide Seiten).
 * @param flank   resolveFlankRibs-Ergebnis
 * @param probe   Höhenabfrage des Außenkörpers (heightIndex)
 * @param wall    Wandstärke [mm]
 * @param o       { thickness, embed, cap (Bauhöhe oder null), edgeRound (z ↦ Radius der äußeren Längskante, sonst gemessen),
 *                 cornerRound (z ↦ davon runder Throat bzw. Mundecke), wallRound (dasselbe am Punkt der Innenwand mit der Achsenstelle z), normal (senkrecht zur Wand gekippt), mate (z, ±1 ↦ Deckel- bzw. Bodenrippe dort: { line, lo } oder null),
 *                 throatPlane (ohne Throat-Flansch: Längsrippen enden in der Ebene z = 0),
 *                 edges ({ head, root }: Kopfradius und Kehle [mm], wie auf dem Deckel) };
 *                 Rampen und Zylinder aus flank (ramps, bosses).
 *                 Verbundene Querrippen baut wall-ribs.js als Ring (die Deckelrippe läuft die Seite hinunter).
 * @returns {{ surfaces, count, volume, overlap, bosses, droppedBosses, limitedBores, cylinders }}  volume: Rauminhalt der Körper;
 *   overlap: davon in Wand, Deckelrippe bzw. Zylinder; cylinders: gebaute Zylinder [{ …Kreuzung, yc, rc }] (Höhe der Achse,
 *   Radius, bis zu dem eine Rippe hineinreicht) – der Ring einer verbundenen Querrippe wird dort ausgespart (wall-ribs.js);
 *   joints: Kreuzungen ohne Zylinder [{ O, N, T, half, ribHalf, wallAt }] für jointOverlap;
 *   links, corners: Stücke und Rundungen, die mit einer Deckelrippe eine durchgehende Rippe bilden (rib-corner.js, joinedCorner)
 */
export function flankRibBodies(flank, probe, wall, o) {
  const out = { surfaces: [], count: 0, volume: 0, overlap: 0, bosses: 0, droppedBosses: 0, limitedBores: 0, cylinders: [], joints: [], links: [], corners: new Map() };
  if (!flank || !(wall > 0)) return out;
  const t = o.thickness, e = o.embed, Hs = flank.height, frame = frameOf(flank.outline);
  // verrundete Kanten: Kehle an der Wand, Rundung am Kopf (außen); Zeilen in lokalen Koordinaten, Höhe = Abstand von der Wand
  const rW = o.edges?.root > 0 ? o.edges.root : 0, rK = o.edges?.head > 0 ? Math.min(o.edges.head, t / 2) : 0, dip = Math.min(ROOT_DIP, e / 2);
  // flanks: Wand an den Flanken (links, rechts) – die Kehle liegt an der zwischen Flanke und Fuß geneigten Wand tangential an
  const edgesOf = (feet, f, flanks) => ({
    ...(rK > 0 ? { head: [{ a: rK, b: rK }, { a: rK, b: rK }] } : {}),
    ...(rW > 0 ? { root: feet.map((w, s) => ({ a: rW * f, v: rW * f, base: w - dip, slope: (w - flanks[s]) / rW })) } : {}),
  });
  const has = (p, y) => { const hs = probe(p[0], p[1]); return !!hs && (y >= 0 ? hs.top >= y : hs.bottom <= y); };
  // Radius der Rundung (runder Throat, Mundecke) an der Innenwand gegenüber von P
  const roundAt = (P, N) => o.wallRound?.(P[1] - wall * N[1]) ?? 0;
  // Lage der Wand auf der Höhe y entlang der Normalen (0 = Kontur bei h = 0): äußerste Stelle mit Schale auf dieser Höhe, von außen nach innen gesucht.
  // Bis 2027-01-02 musste die tiefste Stelle selbst in der Schale liegen; sie liegt am Mund aber vor dem Mundbogen (Tiefe d hinter der Mundkante:
  // um d²/2R), mit verrundeten Mundecken endeten die Längsrippen dadurch Millimeter vor dem Mund
  const wallAt = (P, N, y) => {
    const pt = d => [P[0] + d * N[0], P[1] + d * N[1]];
    const deepest = -2 * wall - roundAt(P, N);   // in der Kantenrundung weicht die Wand bis um die Wandstärke zurück, am runden Throat um dessen Radius mehr
    let lo = 0, hi = 1;
    if (has(pt(hi), y)) return hi;
    while (!has(pt(lo), y)) {
      if (lo <= deepest) return null;
      hi = lo;
      lo = Math.max(deepest, lo - wall / 2);   // die Seitenwand ist am Mund noch um die Wandstärke tief
    }
    for (let i = 0; i < BISECTIONS; i++) { const mid = (lo + hi) / 2; has(pt(mid), y) ? (lo = mid) : (hi = mid); }
    return lo;
  };
  // Höhe des Deckels bzw. Bodens an der Innenwand (dort ist die Schale voll dick, auch mit gerundeten Kanten); am runden Throat und an
  // Mundecken erst hinter der Rundung – in ihr gemessen lagen die Rippen bei 8 mm Wand bis 3 mm zu nah an der Mitte (2026-12-27). Liegt die Stelle vor
  // dem Mundbogen oder dem Throat, gilt die nächste auf dem Deckel entlang der Wand
  const deckAt = (P, N, T) => {
    const depth = wall + roundAt(P, N);
    const at = shift => probe(P[0] - depth * N[0] + shift * T[0], P[1] - depth * N[1] + shift * T[1]);
    let hs = at(0);
    for (let d = 1; !hs && d < 2 * depth; d *= 2) for (const sign of [-1, 1]) {
      hs = at(sign * d);
      if (!hs) continue;
      let out = d > 1 ? d / 2 : 0, on = d;
      for (let i = 0; i < BISECTIONS; i++) { const mid = (out + on) / 2, h = at(sign * mid); if (h) { on = mid; hs = h; } else out = mid; }
      break;
    }
    return hs ? { top: hs.top, bottom: -hs.bottom } : null;
  };
  const push = (name, faces, path, rows, ruled, widths = t, along = false) => {
    for (const [suffix, f, r] of [["R", faces, ruled], ["L", mirrorFaces(faces), mirrorRuled(ruled)]]) {
      const triangles = f.flat();
      out.surfaces.push({ name: `${name}${suffix}`, section: "wandrippen", oriented: true, rib: true, wallRib: true, flank: true, along, triangles, faces: f, ruled: r });
      out.volume += volumeOf(triangles);
      out.overlap += embedded(path, rows, widths);
      out.count++;
    }
  };

  // Rampenfaktor über die Lauflänge a ∈ [lo, hi]: an freien Enden von 0 auf voll (Form r.shape); zusammen länger als das
  // Stück → beide anteilig gekürzt (wie auf dem Deckel)
  const rampFactor = (r, lo, hi, freeLo, freeHi) => {
    let Ls = freeLo ? r.start : 0, Le = freeHi ? r.end : 0;
    if (Ls + Le > hi - lo) { const k = (hi - lo) / (Ls + Le || 1); Ls *= k; Le *= k; }
    return a => Math.max(0, Math.min(rampShape(r.shape, a - lo, Ls, Hs), rampShape(r.shape, hi - a, Le, Hs)));
  };
  // Rampe eines Stücks [lo, hi] auf der ganzen Rippe [from, to]; durch Zylinder: über die ganze Rippe gemessen
  const pieceRamp = (r, from, to, lo, hi, free) => r.through
    ? rampFactor(r, from, to, free[0], free[1])
    : rampFactor(r, lo, hi, free[0] && lo <= from + 1e-6, free[1] && hi >= to - 1e-6);
  // Höhe einer Längsrippe auf der Wand (Anteil f der Deckelhöhe, mit Abstand zur Kante); null ohne Deckel bzw. zu niedrig
  const longY = (dk, f) => {
    const Y = f >= 0 ? dk.top : dk.bottom;
    if (Y < t / 2 + END_GAP) return null;
    return { Y, y: Math.max(-(Y - t / 2 - END_GAP), Math.min(Y - t / 2 - END_GAP, f * Y)) };
  };
  // Stirn einer Rippe im Zylinder: zwischen Bohrung und Außenwand, die Ecken (± t/2) noch in der Wand (wie auf dem Deckel).
  // Mit Kehle so tief, dass deren Fuß (± (t/2 + rW)) im Mantel liegt – die Kehle läuft voll bis in den Zylinder (vorher wurde
  // sie zum Mantel hin flach ausgeblendet und hörte sichtbar auf); geht das vor der Bohrung nicht (reicht sie bis in die Höhe
  // der Rippe), so tief wie möglich und die Kehle an der Stirn verkleinert (fit)
  const cutRadius = (b, boreFloor, W) => {
    const R = b.d / 2, r = b.bore / 2, c = r > 0 ? r + 0.35 * (R - r) : 0.5 * R;
    const base = Math.min(c, Math.sqrt(Math.max(0, R * R - t * t / 4)) - 0.05);
    if (!(rW > 0)) return { rc: base, fit: 1 };
    const lo = r > 0 && boreFloor < W + Hs ? r + BORE_GAP : 0.2, full = Math.sqrt(Math.max(0, (R - 0.05) ** 2 - (t / 2 + rW) ** 2));
    const rc = full >= lo ? Math.min(base, full) : Math.min(base, lo);
    return { rc, fit: rootFit(R, rc, t, rW) };
  };

  // ---- Zylinder an Kreuzungen: Achse entlang der Wandnormalen, lokal [a, d, y] wie die Querrippen
  const built = [];
  for (const b of flank.bosses ?? []) {
    const { P, N, T } = frame(b.s), dk = deckAt(P, N, T), ly = dk && longY(dk, b.f);
    const R = b.d / 2, r = b.bore / 2;
    if (!ly || Math.abs(ly.y) + R > ly.Y - END_GAP) { out.droppedBosses++; continue; }
    const yc = ly.y, W = wallAt(P, N, yc);
    const ring = rad => Array.from({ length: BOSS_RING }, (_, q) => {
      const a = rad * Math.cos(2 * Math.PI * q / BOSS_RING), yy = yc + rad * Math.sin(2 * Math.PI * q / BOSS_RING);
      return wallAt([P[0] + a * T[0], P[1] + a * T[1]], N, yy);
    });
    const outer = ring(R);
    if (W === null || outer.some(w => w === null)) { out.droppedBosses++; continue; }
    const top = W + b.h, high = Math.max(W, ...outer), foot = cylinderFoot(W, outer, R, e, wall);
    if (top < high + MIN_HEIGHT || !foot) { out.droppedBosses++; continue; }
    const bottom = foot.low;
    // Wand im Mittel unter dem Zylinder: auf einer gerundeten Wand liegt sie tiefer als in der Mitte (für eine Wölbung 2. Ordnung genau)
    const mean = (W + outer.reduce((a, w) => a + w, 0) / outer.length) / 2;
    let bore = r > 0 ? top - b.depth : top;
    if (r > 0) {
      const highBore = Math.max(W, ...ring(r).map(w => w ?? W));
      if (bore < highBore) { bore = highBore; out.limitedBores++; }
      if (top - bore < 0.3) bore = top;   // Bohrung zu flach: keine
    }
    const rr = bore < top ? r : 0;
    let ends = 0;
    for (const [suffix, m] of [["R", 1], ["L", -1]]) {
      const body = cylinderBody(`flankBoss${b.id}_${suffix}`, [m * P[0], yc, P[1]], [m * N[0], 0, N[1]], [m * T[0], 0, T[1]], [0, 1, 0], R, rr, bottom, top, bore, "wandrippen", [foot.u, foot.v]);
      for (const f of body.surfaces) f.flank = true;
      out.surfaces.push(...body.surfaces);
      out.volume += body.volume;
      // eingebettet: Kreis × (Wand − Boden); Rippenenden im Zylinder (je Kreuzung vier: Fläche zwischen der Stirn bei rc und dem Mantel über
      // die Dicke, ∫ √(R² − a²) da − t·rc für |a| ≤ t/2, × Höhe). Bis 2026-12-16 mit dem Rechteck t·(√(R² − t²/4) − rc): ohne den Bogen
      // zwischen den Ecken, je Ende ≈ 9 mm³ zu wenig (R 6, t 4, Hs 10; gemessen am STEP aus den Formeln, seitenrippen.js)
      const { rc } = cutRadius(b, bore, W), h2 = Math.min(t / 2, R), chord = h2 * Math.sqrt(R * R - h2 * h2) + R * R * Math.asin(h2 / R);
      const end = Math.max(0, chord - 2 * h2 * rc) * Math.min(Hs, b.h);
      out.overlap += cylinderArea(R) * (mean - bottom) + 4 * end;
      ends = end;
      out.bosses++;
    }
    built.push({ ...b, yc, ...cutRadius(b, bore, W), R, r: rr, W, mean, rim: [outer[3 * BOSS_RING / 4], outer[BOSS_RING / 4]], top, bore: rr > 0 ? bore : top, end: ends });
  }
  for (const c of new Set(built.map(b => b.cross))) {
    const row = built.filter(b => b.cross === c).sort((a, b) => a.yc - b.yc);
    row.slice(1).forEach((b, i) => { out.overlap += 2 * crowdedOverlap(row[i], b); });
  }
  out.cylinders = built;
  // Kreuzungen ohne Zylinder: dort stecken Längs- und Querrippe ineinander (auch der Ring einer verbundenen Querrippe)
  for (const x of flank.long ? flank.crossings ?? [] : []) {
    if (built.some(b => b.id === x.id)) continue;
    const { P, N, T } = frame(x.s), dk = deckAt(P, N, T), ly = dk && longY(dk, x.f);
    if (!ly) continue;
    for (const m of [1, -1]) out.joints.push({
      O: [m * P[0], ly.y, P[1]], N: [m * N[0], 0, N[1]], T: [m * T[0], 0, T[1]], ribHalf: t / 2, half: t / 2 + rW + JOINT_MARGIN,
      wallAt: (a, y) => wallAt([P[0] + a * T[0], P[1] + a * T[1]], N, y),
    });
  }

  // ---- Längsrippen: lokal [y, d, s] (Höhe, nach außen, Lauflänge)
  if (flank.long) {
    const { from, to } = flank.long, len = to - from;
    const ramp = flank.ramps?.long ?? { start: 0, end: 0, through: false };
    // mit Kehle dichter: die Fußlinie folgt der gekrümmten Wand (mit 4 mm stand sie zwischen den Stützstellen bis 0,08 mm ab)
    const m = Math.max(2, Math.ceil(len / (rW > 0 ? ROOT_STEP : STEP)));
    // gebogene Rampe: an den Enden dicht (ARC_STEP), auch an den Zylindern (Rampe endet dort)
    const curvedLong = ramp.shape !== "linear" && (ramp.start > 0 || ramp.end > 0);
    const rampLen = Math.max(ramp.start, ramp.end);
    const base = Array.from({ length: m + 1 }, (_, i) => from + len * i / m);
    const flip = (() => { const { N, T } = frame((from + to) / 2); return -N[0] * T[1] + T[0] * N[1] < 0; })();
    const along = ([y, d, sv]) => { const { P, N } = frame(sv); return [P[0] + d * N[0], y, P[1] + d * N[1]]; };
    // Ende in der Throat-Ebene z = 0 (Entscheidung des Nutzers 2026-12-27, wie die Deckelrippen und der STEP-Export): eine Stirn entlang der Normalen
    // stand außen bis 3,7 mm davor. Die Rippe beginnt, wo ihre Außenkante hinter der Ebene liegt (s1); darunter ziehen die Zeilen nach vorn bis an
    // die Ebene – vor dem Beginn der Kontur geradeaus –, über FRONT_FADE auslaufend. Kürzt path und rows; null: nichts steht davor
    const throatEnd = (path, rows, rowAt) => {
      const place = (sv, d) => { const { P, N, T } = frame(sv), x = Math.min(0, sv); return [P[0] + d * N[0] + x * T[0], P[1] + d * N[1] + x * T[1]]; };
      const zTop = (r, sv) => place(sv, r.top)[1];
      // letzte Zeile davor, nicht die erste dahinter: am Fuß einer steilen Rampe liegt die erste Zeile in der Ebene, erst die nächsten stehen davor
      // (Zeilen ohne Höhe sind 0,001 mm hoch, rowAt)
      const first = path.findLastIndex(([, sv], i) => zTop(rows[i], sv) < -1e-3) + 1;
      if (first === 0) return null;
      if (first >= path.length) { path.length = 0; return null; }
      let lo = path[first - 1][1], hi = path[first][1], best = rows[first];
      for (let i = 0; i < BISECTIONS; i++) { const mid = (lo + hi) / 2, r = rowAt(mid, hi); if (r && zTop(r, mid) >= 0) { hi = mid; best = r; } else lo = mid; }
      const s1 = hi, ys = path.map(p => [p[1], p[0]]);
      const yAt = sv => { let i = 0; while (i < ys.length - 2 && ys[i + 1][0] < sv) i++; const u = Math.min(1, Math.max(0, (sv - ys[i][0]) / (ys[i + 1][0] - ys[i][0] || 1))); return ys[i][1] + (ys[i + 1][1] - ys[i][1]) * u; };
      // Stelle, an der die Parallele im Abstand d die Ebene erreicht, nicht vor dem eingestellten Beginn
      const reach = d => { let a = from > 1e-9 ? from : -2 * wall, b = s1; if (place(a, d)[1] >= 0) return a; if (place(b, d)[1] <= 0) return b; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; place(m, d)[1] < 0 ? (a = m) : (b = m); } return (a + b) / 2; };
      path.splice(0, first, [best.y, s1]);
      rows.splice(0, first, best);
      if (path.length > 1 && path[1][1] - s1 < 1e-6) { path.splice(1, 1); rows.splice(1, 1); }
      const shift = d => s1 - reach(d);
      const map = ([y, d, sv]) => {
        const x = 1 - (sv - s1) / FRONT_FADE, sq = x > 0 ? sv - x * shift(d) : sv;
        const p = place(sq, d);
        return [p[0], y + yAt(sq) - yAt(sv), p[1]];
      };
      return { map, embedded: (best.w - best.bottom) * (shift(best.bottom) + shift(best.w)) / 2 };
    };
    flank.long.fractions.forEach((f, ri) => {
      // Zylinder auf dieser Rippe: dort ist sie unterbrochen, die Stirn liegt in der Zylinderwand
      const cuts = built.filter(b => b.long === ri).map(b => [b.s - b.rc, b.s + b.rc]).sort((a, b) => a[0] - b[0]);
      const inCut = sv => cuts.some(([a, b]) => sv > a + 1e-6 && sv < b - 1e-6);
      const ends = [from, to, ...cuts.flat()];
      const dense = curvedLong ? ends.flatMap(a => Array.from({ length: Math.ceil(rampLen / ARC_STEP) * 2 + 1 }, (_, i) => a + (i - Math.ceil(rampLen / ARC_STEP)) * ARC_STEP)) : [];
      // je Zylinder auch seine Mitte: dort ist die Rippe sicher unterbrochen (Zeile ohne Höhen)
      const stations = [...base, ...cuts.flat(), ...cuts.map(([a, b]) => (a + b) / 2), ...dense].filter(sv => sv >= from && sv <= to).sort((a, b) => a - b)
        .filter((sv, i, list) => i === 0 || sv - list[i - 1] > 1e-6);
      // Stück zwischen zwei Schnitten: für die Rampe ohne „durch Zylinder“
      const piece = sv => {
        let lo = from, hi = to;
        for (const [a, b] of cuts) { if (b <= sv + 1e-6) lo = Math.max(lo, b); if (a >= sv - 1e-6) hi = Math.min(hi, a); }
        return [lo, hi];
      };
      // Kehle voll bis in den Zylinder, an der Stirn darin so klein, dass sie im Mantel bleibt
      const fadeOf = sv => built.find(b => b.long === ri && Math.abs(Math.abs(sv - b.s) - b.rc) < 1e-6)?.fit ?? 1;
      const rowAt = (sv, pieceOf = sv) => {
        if (inCut(sv)) return null;
        const { P, N, T } = frame(sv), dk = deckAt(P, N, T), ly = dk && longY(dk, f);
        if (!ly) return null;
        const y = ly.y;
        const ws = [y, y - t / 2, y + t / 2].map(yy => wallAt(P, N, yy));
        if (ws.some(w => w === null)) return null;
        // Fuß der Kehlen (links = −y, rechts = +y); über die Deckelkante hinaus: Wand an der Rippe
        const feet = rW > 0 ? [y - t / 2 - rW, y + t / 2 + rW].map(yy => wallAt(P, N, yy) ?? ws[0]) : [];
        const [lo, hi] = piece(pieceOf), factor = pieceRamp(ramp, from, to, lo, hi, [true, true])(sv);
        return { y, w: ws[0], bottom: Math.min(...ws, ...feet) - e, top: Math.max(ws[0] + Hs * factor, Math.max(...ws) + 1e-3), ...edgesOf(feet, fadeOf(sv), [ws[1], ws[2]]) };
      };
      const rows = stations.map(sv => rowAt(sv));
      // Übergänge ohne Zylinder (Mund, Throat, Wand zu Ende) genau suchen: an der letzten Stützstelle direkt auf der Stirnfläche
      // findet die Abfrage keine Wand mehr, die Rippe endete sonst eine Stützstelle (bis 4 mm) vor dem Mund
      for (let k = stations.length - 2; k >= 0; k--) {
        if (!rows[k] === !rows[k + 1]) continue;
        const [a, b] = rows[k] ? [k, k + 1] : [k + 1, k];
        if (inCut(stations[b])) continue;
        let lo = stations[a], hi = stations[b], best = null;
        for (let it = 0; it < BISECTIONS; it++) {
          const mid = (lo + hi) / 2, r = rowAt(mid, stations[a]);
          if (r) { lo = mid; best = { sv: mid, r }; } else hi = mid;
        }
        if (!best) continue;
        // am Mund bzw. Throat (Ende der Kontur): genau in die Stirnebene – sie geht durch das Konturende entlang der Normalen,
        // knapp davor liegt die Abfrage schon jenseits des Mundbogens (Pfeilhöhe t²/2R)
        const edge = [from, to].find(x => Math.abs(stations[b] - x) < 1e-9 && Math.abs(best.sv - x) < END_SNAP);
        if (edge !== undefined) { rows[b] = best.r; stations[b] = edge; continue; }
        if (Math.abs(best.sv - stations[a]) < 1e-3) continue;
        stations.splice(k + 1, 0, best.sv);
        rows.splice(k + 1, 0, best.r);
      }
      let k = 0;
      while (k < rows.length) {
        if (!rows[k]) { k++; continue; }
        let q = k;
        while (q + 1 < rows.length && rows[q + 1]) q++;
        const path = stations.slice(k, q + 1).map((sv, i) => [rows[k + i].y, sv]), pr = rows.slice(k, q + 1);
        k = q + 1;
        const end = o.throatPlane && path[0][1] - from < 1e-9 ? throatEnd(path, pr, rowAt) : null;
        if (path.length < 2 || path.at(-1)[1] - path[0][1] < MIN_RUN) continue;
        const map = end?.map ?? along;
        // ausdünnen in Weltkoordinaten: in Wandkoordinaten (Höhe × Lauflänge) ist der Weg fast gerade, die Abbildung auf die
        // gekrümmte Kontur aber nicht – ausgedünnt vor der Abbildung blieb eine Sehne quer durch die Luft
        const kept = simplifyMapped(path, pr, map, curvedLong ? ARC_TOL : SIMPLIFY, t / 2);
        // Dicke t senkrecht (in der Höhe), nicht quer zum Weg: der Weg (Höhe, Lauflänge) steigt mit dem Deckel, quer zu ihm gemessen ist die
        // Breite t·cos φ (Normale (cos φ, −sin φ) des Wegs) – senkrecht gemessen dann t. Bis 2026-12-16 quer zum Weg t: an der steigenden
        // Wand dicker als eingestellt (Steigung 0,3: 4,19 statt 4 mm) und anders als der STEP-Export aus den Formeln (seitenrippen.js)
        const widths = pathNormals(kept.path).map(n => t * Math.abs(n[0]));
        const { faces, ruled } = plateBody(kept.path, widths, kept.rows, { map, flip });
        push(`flankLong${ri}_${path[0][1].toFixed(0)}`, mapFaces(faces, map, flip), kept.path, kept.rows, ruled, widths, true);
        if (end) out.overlap += 2 * widths[0] * end.embedded;   // Einbettung vor dem Beginn der Außenkante
      }
    });
  }

  // ---- Querrippen an der Kantenrundung (runder Throat, Mundecken): gerades Stück der Wand, darüber und darunter der Rundung nach bis kurz
  // vor ihre Mitte (SIDE_END); Höhe überall Hs entlang der Flächennormalen, das Ende stumpf und senkrecht zur Wand. Rampen zählen
  // entlang der Fläche. Lauflänge l: auf der Wand die Höhe, auf der Rundung cu + φ·rv (nach unten negativ).
  // Früher am Deckel mitten in der Rundung gemessen und ab der Ebene der Seitenwand gerechnet: die Außenkante sank in die Fläche
  // Überlappt sie dort die Deckel- bzw. Bodenrippe derselben Stelle (Rampe „bündig“, mate), baut wall-ribs.js die Rundung als Teil der
  // Deckelrippe (corners); hier bleibt das gerade Stück, das über Schlüssel an sie anschließt (links)
  const onCorner = (c, P0, N0) => {
    if (c.z === undefined || !o.edgeRound || !(o.cornerRound?.(c.z) > 0)) return false;
    const re = o.edgeRound(c.z);
    if (re < e + 1) return false;
    // überlappt sie dort die Deckelrippe derselben Stelle, deren Fußpunkt und Richtung an der Außenkontur: beide liegen dann in einer Spur (gekippt bleibt die
    // Wandnormale: auf sie dreht sich dort auch die Zeile der Rundung)
    const r = flank.ramps?.cross ?? { start: 0, end: 0, through: false }, flush = [r.flush && r.start > 0, r.flush && r.end > 0], endAt = flush.map(f => f ? Math.PI / 2 : SIDE_END);
    const mates = [-1, 1].map(sg => o.mate?.(c.z, sg) ?? null), line = mates.find((q, i) => q?.lo.some(lo => lo !== null && lo < endAt[i]))?.line ?? null;
    const P = line?.P ?? P0, N = (o.normal ? null : line?.N) ?? N0, T = [-N[1], N[0]];
    const hs = probe(P[0] - (re + 1) * N[0], P[1] - (re + 1) * N[1]);
    if (!hs) return false;
    const sides = [-hs.bottom, hs.top].map(ref => { const cu = Math.max(0, ref - re); return { cu, rv: ref - cu }; });   // unten, oben
    // Rampe „bündig“: über die ganze Rundung bis in die Ebene von Deckel bzw. Boden (unten: Beginn, oben: Ende)
    const lenOf = sides.map((q, i) => q.cu + endAt[i] * q.rv), lo = -lenOf[0], hi = lenOf[1];
    // Zylinder: Grenzen als Höhe → Lauflänge (auf der Rundung an der Stelle, an der die Rippe auf halber Höhe die Grenze trifft)
    const lengthAt = y => { const { cu, rv } = sides[y > 0 ? 1 : 0], a = Math.abs(y); return Math.sign(y) * (a <= cu ? a : cu + rv * Math.asin(Math.min(1, (a - cu) / (rv + (Hs - e) / 2)))); };
    const cuts = built.filter(b => b.cross === c.id).map(b => ({ a: lengthAt(b.yc - b.rc), b: lengthAt(b.yc + b.rc), fit: b.fit, boss: b })).sort((p, q) => p.a - q.a);
    let from = lo;
    const pieces = [];
    for (const q of cuts) { pieces.push([from, q.a]); from = q.b; }
    pieces.push([from, hi]);
    pieces.forEach(([a, b], i) => { if (cuts.length) out.overlap += 2 * pieceOverlap(cuts[i - 1]?.boss, cuts[i]?.boss, b - a, t, Hs); });
    const across = [-t / 2, 0, t / 2].map(a => [P[0] + a * T[0], P[1] + a * T[1]]), feetAt = rW > 0 ? [-t / 2 - rW, t / 2 + rW].map(a => [P[0] + a * T[0], P[1] + a * T[1]]) : [];
    for (const m of [1, -1]) for (const piece of pieces) {   // rechts, links
      const world = (a, d, y) => [m * (P[0] + a * T[0] + d * N[0]), y, P[1] + a * T[1] + d * N[1]];
      let [p0, p1] = piece;
      if (p1 - p0 < MIN_RUN) continue;
      // Rampen an den freien Enden dieses Stücks bzw. durch die Zylinder über die ganze Rippe
      const [a0, a1] = r.through ? [lo, hi] : [p0, p1];
      let Ls = a0 <= lo + 1e-9 ? r.start : 0, Le = a1 >= hi - 1e-9 ? r.end : 0;
      if (Ls + Le > a1 - a0) { const k = (a1 - a0) / (Ls + Le); Ls *= k; Le *= k; }
      const start = { length: Ls, shape: r.shape }, stop = { length: Le, shape: r.shape };
      // Abstand zum Ende: entlang der Fläche, bündig quer zu Deckel bzw. Boden (Höhe über der Achse)
      const yOf = l => { const { cu, rv } = sides[l > 0 ? 1 : 0], a = Math.abs(l); return Math.sign(l) * (a <= cu ? a : cu + rv * Math.sin(Math.min(Math.PI / 2, (a - cu) / rv))); };
      const heightAt = l => Hs * Math.min(rampAt(start, flush[0] ? yOf(l) + sides[0].cu + sides[0].rv : l - a0, Hs), rampAt(stop, flush[1] ? sides[1].cu + sides[1].rv - yOf(l) : a1 - l, Hs));
      // Kreisbogen größer als die Rippenhöhe: das freie Ende liegt dort, wo er die Fläche erreicht
      const trim = (i, ramp, end) => {
        const { cu, rv } = sides[i], gap = rampGap(ramp, Hs);
        if (!gap || Math.abs(end) < lenOf[i] - 1e-9) return end;
        const y = cu + rv - gap, l = !flush[i] ? lenOf[i] - gap : y <= cu ? y : cu + rv * Math.asin((y - cu) / rv);
        return i ? l : -l;
      };
      p0 = trim(0, start, p0);
      p1 = trim(1, stop, p1);
      if (p1 - p0 < MIN_RUN) continue;
      const stations = [], keys = [null, null];
      let under = 0;
      // Höhe und Winkel der Rippe auf der Rundung (i: 0 unten, 1 oben) von near bis far
      const profile = (i, near, far) => {
        const { cu, rv } = sides[i], sg = i ? 1 : -1, f0 = Math.max(0, (near - cu) / rv), f1 = (far - cu) / rv, free = i ? stop : start;
        const knick = flush[i] ? flushBreak(rv, Hs, free) : null;
        const angles = cornerAngles(f0, f1, { rv, H: Hs, root: rW > 0, ramp: flush[i] ? null : free, end: f1, extra: knick === null ? [] : [Math.PI / 2 - knick] });
        return { hi: f1, angles, height: phi => flush[i] ? flushHeight(Math.PI / 2 - phi, { rv, H: Hs, ramp: free }) : heightAt(sg * (cu + phi * rv)) };
      };
      // Überlappung mit der Deckel- (oben) bzw. Bodenrippe: Rundung abgeben, hier nur bis zu ihrem Beginn
      for (const i of [0, 1]) {
        const lo2 = mates[i]?.lo[m > 0 ? 0 : 1] ?? null, { cu, rv } = sides[i], near = Math.max(0, i ? p0 : -p1), far = i ? p1 : -p0;
        if (lo2 === null || Math.abs(far - (i ? trim(1, stop, hi) : -trim(0, start, lo))) > 1e-9 || far <= cu || (far - cu) / rv <= lo2) continue;
        const key = `${c.z.toFixed(6)}:${i ? 1 : -1}:${m}`, straight = cu - near > MIN_JOIN || (near === 0 && !cuts.length);
        out.corners.set(key, { from: straight ? 0 : Math.max(0, (near - cu) / rv), key: straight ? key : null, full: Hs, rW, rK, ...profile(i, near, far) });
        keys[i] = key;
        if (i) p1 = straight ? cu : p0; else p0 = straight ? -cu : p1;
      }
      if (keys[0] === null && keys[1] === null ? p1 - p0 < MIN_RUN : p1 < p0 || (p1 === p0 && cuts.length)) continue;
      const corner = sg => {   // sg +1 oben, −1 unten; Zeilen von der Wand zum Ende
        const { cu, rv } = sides[sg > 0 ? 1 : 0], near = Math.max(0, sg > 0 ? p0 : -p1), far = sg > 0 ? p1 : -p0;
        if (far <= cu + 1e-6) return [];
        const { angles: phis, height } = profile(sg > 0 ? 1 : 0, near, far);
        const res = cornerStations((a, d, u) => has([P[0] + a * T[0] + d * N[0], P[1] + a * T[1] + d * N[1]], sg * u), (a, d, u) => world(a, d, sg * u), phis,
          height, { rv, cu, t, e, rW, rK, dip, normal: o.normal, limit: o.cap ?? Infinity, H: Hs, tip: phis.at(-1) });
        under += res.embedded;
        return near <= cu && !stub ? res.stations.slice(1) : res.stations;   // die erste Zeile (φ = 0) stellt das gerade Stück
      };
      // gerades Stück zwischen Zylinder und Rundung praktisch ohne Länge: der Körper beginnt mit der Rundung (zwei fast gleiche Zeilen
      // geben der Stirnfläche keine Richtung)
      const y0 = Math.max(p0, -sides[0].cu), y1 = Math.min(p1, sides[1].cu), stub = y1 >= y0 && y1 - y0 < MIN_JOIN && keys[0] === null && keys[1] === null;
      stations.push(...corner(-1).reverse());
      if (y1 >= y0 && !stub) {
        const n = Math.max(1, Math.ceil((y1 - y0) / (r.shape !== "linear" && (Ls > 0 || Le > 0) ? ARC_STEP : Y_STEP)));
        const ys = y1 - y0 < 1e-6 ? [y0] : Array.from({ length: n + 1 }, (_, i) => y0 + (y1 - y0) * i / n);
        const rows = ys.map(y => {
          const ws = across.map(p => wallAt(p, N, y) ?? 0), feet = feetAt.map(p => wallAt(p, N, y) ?? ws[1]);
          const cut = cuts.find(q => Math.abs(q.a - y) < 1e-9 || Math.abs(q.b - y) < 1e-9);
          return { w: ws[1], bottom: Math.min(...ws, ...feet) - e, top: ws[1] + Math.max(1e-3, heightAt(y)), ...edgesOf(feet, cut?.fit ?? 1, [ws[0], ws[2]]) };
        });
        stations.push(...rows.map((row, i) => ({ row, width: t, place: (a, d) => world(a, d, ys[i]) })));
        under += embedded(ys.map(y => [0, y]), rows, t);
      }
      stations.push(...corner(1));
      const name = `flankCross${c.id}_${pieces.length > 1 ? `${p0.toFixed(0)}_` : ""}${m > 0 ? "R" : "L"}`;
      if (keys[0] !== null || keys[1] !== null) {
        const added = stations.length > 1 ? volumeOf(chainBody(stations).triangles) - under : 0;
        out.links.push({ stations, startKey: keys[0], endKey: keys[1], extra: added, name });
        continue;
      }
      if (stations.length < 2) continue;
      const { triangles, faces, ruled } = chainBody(stations);
      out.surfaces.push({ name, section: "wandrippen", oriented: true, rib: true, wallRib: true, flank: true, triangles, faces, ruled });
      out.volume += volumeOf(triangles);
      out.overlap += under;
      out.count++;
    }
    return true;
  };

  // ---- Querrippen: lokal [a, d, y] (entlang der Wand, nach außen, Höhe) – affin, die Flächen bleiben eben
  for (const c of flank.cross) {
    if (c.connect.top || c.connect.bottom) continue;   // verbunden: die Deckelrippe läuft als Ring die Seite hinunter (wall-ribs.js)
    const { P, N, T } = frame(c.s), dk = deckAt(P, N, T);
    if (!dk) continue;
    if (onCorner(c, P, N)) continue;
    const W = wallAt(P, N, 0) ?? 0;
    const across = [-t / 2, 0, t / 2].map(a => [P[0] + a * T[0], P[1] + a * T[1]]);
    const feetAt = rW > 0 ? [-t / 2 - rW, t / 2 + rW].map(a => [P[0] + a * T[0], P[1] + a * T[1]]) : [];
    // Kehle voll bis in den Zylinder, an der Stirn darin so klein, dass sie im Mantel bleibt
    const fadeOf = y => built.find(b => b.cross === c.id && Math.abs(Math.abs(y - b.yc) - b.rc) < 1e-6)?.fit ?? 1;
    const inner = y => {
      const ws = across.map(p => wallAt(p, N, y));
      if (ws.some(w => w === null)) return null;
      const feet = feetAt.map(p => wallAt(p, N, y) ?? ws[1]);
      return { w: ws[1], bottom: Math.min(...ws, ...feet) - e, ...edgesOf(feet, fadeOf(y), [ws[0], ws[2]]) };
    };
    // Ende oben (sign +1) bzw. unten (−1): Zeilen von der Wand nach außen, |y| steigend. Am freien Ende folgt die Außenkante
    // der Kantenrundung der Schale (Radius re), um Hs nach außen versetzt: ein Bogen mit Ro = re + Eckradius, der bündig auf
    // Höhe des Deckels in die Wand läuft (wie der Ring ohne Deckelrippe darüber)
    const edgeR = c.z !== undefined && o.edgeRound ? o.edgeRound(c.z) : null;
    const end = sign => {
      const Y = sign > 0 ? dk.top : dk.bottom, rows = [];
      let re = edgeR;
      if (re === null) {   // gemessen: wie weit die Wand auf Deckelhöhe zurückweicht
        const w = wallAt(P, N, sign * (Y - END_GAP));
        re = w === null ? 0 : Math.max(0, W - w);
      }
      const Ro = re + Math.min(flank.corner, Hs), cy = Y - Ro;
      const outer = y => y <= cy ? W + Hs : W + Hs - Ro + Math.sqrt(Math.max(0, Ro * Ro - (y - cy) ** 2));
      for (let y = 0; ; y = Math.min(y + (y + Y_STEP > cy ? ARC_STEP : Y_STEP), Y - END_GAP)) {
        let r = inner(sign * y);
        if (!r && rows.length) {   // Schale über der Rippenbreite zu Ende (Deckel steigt quer zur Rippe): Ende genau suchen
          let lo = Math.abs(rows.at(-1).y), hi = y;
          for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; inner(sign * mid) ? (lo = mid) : (hi = mid); }
          if (lo - Math.abs(rows.at(-1).y) > 0.05) { y = lo; r = inner(sign * y); }
        }
        if (!r) break;
        rows.push({ ...r, y: sign * y, top: Math.max(outer(y), r.w + 1e-3) });
        if (y >= Y - END_GAP) break;
      }
      return rows;
    };
    let rows = [...end(-1).slice(1).reverse(), ...end(1)];
    if (rows.length < 2 || rows.at(-1).y - rows[0].y < MIN_RUN) continue;
    const yFrom = rows[0].y, yTo = rows.at(-1).y;
    // Zylinder auf dieser Rippe: Zeilen im Schnitt entfallen, an seinen Grenzen eigene Zeilen
    const own = built.filter(b => b.cross === c.id).sort((a, b) => a.yc - b.yc), cuts = own.map(b => [b.yc - b.rc, b.yc + b.rc]);
    if (own.length) for (let i = 0; i <= own.length; i++) out.overlap += 2 * pieceOverlap(own[i - 1], own[i], (cuts[i]?.[0] ?? yTo) - (cuts[i - 1]?.[1] ?? yFrom), t, Hs);
    for (const [a, b] of cuts) {
      const edge = [a, b].flatMap(y => { const r = inner(y); return r ? [{ ...r, y, top: W + Hs, cut: true }] : []; });
      rows = [...rows.filter(r => r.y <= a - 1e-6 || r.y >= b + 1e-6), ...edge].sort((p, q) => p.y - q.y);
    }
    const free = [!c.connect.bottom, !c.connect.top];
    const ramp = flank.ramps?.cross ?? { start: 0, end: 0, through: false };
    const flip = -T[0] * N[1] + N[0] * T[1] < 0;
    const map = ([a, d, y]) => [P[0] + a * T[0] + d * N[0], y, P[1] + a * T[1] + d * N[1]];
    // Stücke zwischen den Zylindern
    const pieces = [];
    let cur = [];
    for (const r of rows) {
      const before = r.cut && cuts.some(([a]) => Math.abs(r.y - a) < 1e-9);   // Grenze vor dem Zylinder: Stück endet
      if (r.cut && !before) { if (cur.length) pieces.push(cur); cur = [r]; continue; }
      cur.push(r);
      if (before) { pieces.push(cur); cur = []; }
    }
    if (cur.length) pieces.push(cur);
    for (const pr of pieces) {
      if (pr.length < 2 || pr.at(-1).y - pr[0].y < MIN_RUN) continue;
      const factor = pieceRamp(ramp, yFrom, yTo, pr[0].y, pr.at(-1).y, free);
      const shaped = pr.map(r => ({ ...r, top: Math.max(r.block ? r.bottom + 0.5 : r.w + 1e-3, W + (r.top - W) * factor(r.y)) }));
      const kept = simplifyPlate(shaped.map(r => [0, r.y]), shaped, undefined, ARC_TOL);
      const { faces, ruled } = plateBody(kept.path, kept.path.map(() => t), kept.rows, { map, flip });
      push(`flankCross${c.id}_${pieces.length > 1 ? `${pr[0].y.toFixed(0)}_` : ""}`, mapFaces(faces, map, flip), kept.path, kept.rows, ruled);
    }
  }
  return out;
}

/**
 * Gemeinsames Stück von Längs- und Querrippe an einer Kreuzung über der Wand [mm³]. Gemessen an den gebauten Netzen mit
 * Säulen entlang der Wandnormalen – Rampen, Kehlen, Kopfrundung und Ringe gelten damit ohne eigene Formel. Unter der Wand zählt die
 * Einbettung je Platte (embedded).
 * @param joint   Eintrag aus flankRibBodies().joints
 * @param along   geschlossene Dreiecksnetze der Längsrippen der Seite, across: die der übrigen Rippen. Je Gruppe die Vereinigung: die beiden
 *                Hälften eines Rings überlappen sich an der Achshöhe, das zählt wall-ribs.js schon selbst nur einmal
 */
export function jointOverlap({ O, N, T, half, ribHalf, wallAt }, along, across) {
  const local = p => { const d = [p[0] - O[0], p[1] - O[1], p[2] - O[2]]; return [d[0] * T[0] + d[2] * T[2], d[1], d[0] * N[0] + d[2] * N[2]]; };
  const near = [along, across].map(group => group.map(tris => tris.map(tri => tri.map(local)).filter(tri => [0, 1].every(k => Math.min(...tri.map(p => p[k])) < half && Math.max(...tri.map(p => p[k])) > -half))).filter(list => list.length));
  if (near.some(group => !group.length)) return 0;
  // Zellgrenzen auf den Flanken der Rippen; Säule knapp neben der Zellmitte: sie träfe sonst genau auf Netzkanten
  const cells = [[-half, -ribHalf], [-ribHalf, ribHalf], [ribHalf, half]].flatMap(([lo, hi]) => {
    const n = Math.ceil((hi - lo) / JOINT_STEP), w = (hi - lo) / n;
    return Array.from({ length: n }, (_, i) => ({ at: lo + (i + 0.5137) * w, w }));
  });
  const hits = (tris, a, y) => {
    const list = [];
    for (const [p, q, r] of tris) {
      const det = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]);
      if (Math.abs(det) < 1e-12) continue;
      const u = ((a - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (y - p[1])) / det, v = ((q[0] - p[0]) * (y - p[1]) - (a - p[0]) * (q[1] - p[1])) / det;
      if (u >= 0 && v >= 0 && u + v <= 1) list.push(p[2] + u * (q[2] - p[2]) + v * (r[2] - p[2]));
    }
    return list.sort((x, z) => x - z);
  };
  let sum = 0;
  for (const a of cells) for (const y of cells) {
    const spans = near.map(group => group.map(tris => hits(tris, a.at, y.at)).filter(h => h.length > 1));
    if (spans.some(group => !group.length)) continue;
    const wall = wallAt(a.at, O[1] + y.at);
    if (wall === null) continue;
    const ev = spans.flatMap((group, g) => group.flatMap(h => Array.from({ length: h.length >> 1 }, (_, i) => [Math.max(h[2 * i], wall), h[2 * i + 1]])
      .filter(([lo, hi]) => hi > lo).flatMap(([lo, hi]) => [[lo, 1, g], [hi, -1, g]])));
    ev.sort((p, q) => p[0] - q[0]);
    const count = [0, 0];
    let last = 0;
    for (const [d, step, g] of ev) { if (count[0] && count[1]) sum += (d - last) * a.w * y.w; count[g] += step; last = d; }
  }
  return sum;
}

/** Umrisse in der Draufsicht (h = 0): Querrippen als Rechteck an der Wand, Längsrippen als Band entlang der Kontur, beide Seiten. */
export function flankOutlines(flank, thickness, throatPlane = false) {
  if (!flank) return [];
  const frame = frameOf(flank.outline), Hs = flank.height, list = [];
  const both = o => [o, { left: o.left.map(([x, z]) => [-x, z]), right: o.right.map(([x, z]) => [-x, z]) }];
  if (flank.long) {
    const m = Math.max(2, Math.ceil((flank.long.to - flank.long.from) / STEP));
    const fr = Array.from({ length: m + 1 }, (_, i) => frame(flank.long.from + (flank.long.to - flank.long.from) * i / m));
    let right = fr.map(f => [f.P[0] + Hs * f.N[0], f.P[1] + Hs * f.N[1]]);
    // Ende in der Throat-Ebene (flankRibBodies)
    const n = right.findIndex(p => p[1] >= 0);
    if (throatPlane && n > 0) { const [a, b] = [right[n - 1], right[n]], u = a[1] / (a[1] - b[1]); right = [[a[0] + (b[0] - a[0]) * u, 0], ...right.slice(n)]; }
    list.push(...both({ left: fr.map(f => f.P), right }));
  }
  for (const c of flank.cross) {
    const { P, N, T } = frame(c.s), a = [P[0] - thickness / 2 * T[0], P[1] - thickness / 2 * T[1]], b = [P[0] + thickness / 2 * T[0], P[1] + thickness / 2 * T[1]];
    list.push(...both({ left: [a, [a[0] + Hs * N[0], a[1] + Hs * N[1]]], right: [b, [b[0] + Hs * N[0], b[1] + Hs * N[1]]] }));
  }
  return list;
}
