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
import { plateBody, pathNormals, volumeOf, cumulative, arcPosition, simplifyPlate, cylinderBody, cylinderArea, RAMP_SHAPES, rampShape, ROOT_DIP, rootFit, rowValues, shapeRow } from "./plate-body.js";

export const FLANK_CROSS_MODES = ["own", "deck"];

const STEP = 4;               // Stützstellen der Längsrippen entlang der Kontur [mm]
const Y_STEP = 1;             // Stützstellen der Querrippen über die Höhe [mm]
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
const END_SNAP = 1;           // Längsrippen: so nah am Konturende (Mund, Throat) wird das Ende genau auf die Stirnebene gesetzt [mm]
const ARC_STEP = 0.5;         // Stützstellen im Eckbogen am Ende der Querrippen [mm]
const ARC_TOL = 0.02;         // … Ausdünnen der Höhen dort höchstens [mm] (sonst sind die Sehnen als Facetten zu sehen)
const ROOT_STEP = 1;          // … Stützstellen der Längsrippen mit Kehle [mm]
const ROOT_TOL = 0.01;        // Ausdünnen mit Kehle: Fußlinien (in der Welt) höchstens so weit neben den Stützstellen [mm] – mit 0,2
                              // standen sie auf der gekrümmten Seitenwand zwischen zwei Stützstellen über der Wand, die Kante wellte sich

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
  const ramp = r => ({ start: r?.start > 0 ? r.start : 0, end: r?.end > 0 ? r.end : 0, through: !!r?.through, shape: RAMP_SHAPES.includes(r?.shape) ? r.shape : "linear" });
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

/**
 * Körper der seitlichen Rippen (beide Seiten).
 * @param flank   resolveFlankRibs-Ergebnis
 * @param probe   Höhenabfrage des Außenkörpers (heightIndex)
 * @param wall    Wandstärke [mm]
 * @param o       { thickness, embed, cap (Bauhöhe oder null), edgeRound (z ↦ Radius der äußeren Längskante, sonst gemessen),
 *                 edges ({ head, root }: Kopfradius und Kehle [mm], wie auf dem Deckel) };
 *                 Rampen und Zylinder aus flank (ramps, bosses).
 *                 Verbundene Querrippen baut wall-ribs.js als Ring (die Deckelrippe läuft die Seite hinunter).
 * @returns {{ surfaces, count, volume, overlap, bosses, droppedBosses, limitedBores, cylinders }}  volume: Rauminhalt der Körper;
 *   overlap: davon in Wand, Deckelrippe bzw. Zylinder; cylinders: gebaute Zylinder [{ …Kreuzung, yc, rc }] (Höhe der Achse,
 *   Radius, bis zu dem eine Rippe hineinreicht) – der Ring einer verbundenen Querrippe wird dort ausgespart (wall-ribs.js)
 */
export function flankRibBodies(flank, probe, wall, o) {
  const out = { surfaces: [], count: 0, volume: 0, overlap: 0, bosses: 0, droppedBosses: 0, limitedBores: 0, cylinders: [] };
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
  // Lage der Wand auf der Höhe y entlang der Normalen (0 = Kontur bei h = 0): äußerste Stelle mit Schale auf dieser Höhe
  const wallAt = (P, N, y) => {
    const pt = d => [P[0] + d * N[0], P[1] + d * N[1]];
    let lo = -2 * wall, hi = 1;   // in der Kantenrundung weicht die Wand bis um die Wandstärke zurück
    if (!has(pt(lo), y)) return null;
    if (has(pt(hi), y)) return hi;
    for (let i = 0; i < BISECTIONS; i++) { const mid = (lo + hi) / 2; has(pt(mid), y) ? (lo = mid) : (hi = mid); }
    return lo;
  };
  // Höhe des Deckels bzw. Bodens über der Innenwand (dort ist die Schale voll dick, auch mit gerundeten Kanten)
  const deckAt = (P, N, T) => {
    for (const shift of [0, 1, -1, 2, -2]) {
      const hs = probe(P[0] - wall * N[0] + shift * T[0], P[1] - wall * N[1] + shift * T[1]);
      if (hs) return { top: hs.top, bottom: -hs.bottom };
    }
    return null;
  };
  const push = (name, faces, path, rows, ruled, widths = t) => {
    for (const [suffix, f, r] of [["R", faces, ruled], ["L", mirrorFaces(faces), mirrorRuled(ruled)]]) {
      const triangles = f.flat();
      out.surfaces.push({ name: `${name}${suffix}`, section: "wandrippen", oriented: true, rib: true, wallRib: true, flank: true, triangles, faces: f, ruled: r });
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
    const top = W + b.h, low = Math.min(W, ...outer), high = Math.max(W, ...outer);
    if (top < high + MIN_HEIGHT) { out.droppedBosses++; continue; }
    const bottom = low - e;
    let bore = r > 0 ? top - b.depth : top;
    if (r > 0) {
      const highBore = Math.max(W, ...ring(r).map(w => w ?? W));
      if (bore < highBore) { bore = highBore; out.limitedBores++; }
      if (top - bore < 0.3) bore = top;   // Bohrung zu flach: keine
    }
    const rr = bore < top ? r : 0;
    for (const [suffix, m] of [["R", 1], ["L", -1]]) {
      const body = cylinderBody(`flankBoss${b.id}_${suffix}`, [m * P[0], yc, P[1]], [m * N[0], 0, N[1]], [m * T[0], 0, T[1]], [0, 1, 0], R, rr, bottom, top, bore);
      for (const f of body.surfaces) f.flank = true;
      out.surfaces.push(...body.surfaces);
      out.volume += body.volume;
      // eingebettet: Kreis × (Wand − Boden); Rippenenden im Zylinder (je Kreuzung vier: Fläche zwischen der Stirn bei rc und dem Mantel über
      // die Dicke, ∫ √(R² − a²) da − t·rc für |a| ≤ t/2, × Höhe). Bis 2026-12-16 mit dem Rechteck t·(√(R² − t²/4) − rc): ohne den Bogen
      // zwischen den Ecken, je Ende ≈ 9 mm³ zu wenig (R 6, t 4, Hs 10; gemessen am STEP aus den Formeln, seitenrippen.js)
      const { rc } = cutRadius(b, bore, W), h2 = Math.min(t / 2, R), chord = h2 * Math.sqrt(R * R - h2 * h2) + R * R * Math.asin(h2 / R);
      out.overlap += cylinderArea(R) * (W - bottom) + 4 * Math.max(0, chord - 2 * h2 * rc) * Math.min(Hs, b.h);
      out.bosses++;
    }
    built.push({ ...b, yc, ...cutRadius(b, bore, W) });
  }
  out.cylinders = built;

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
    const map = ([y, d, sv]) => { const { P, N } = frame(sv); return [P[0] + d * N[0], y, P[1] + d * N[1]]; };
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
        if (path.length < 2 || path.at(-1)[1] - path[0][1] < MIN_RUN) continue;
        // ausdünnen in Weltkoordinaten: in Wandkoordinaten (Höhe × Lauflänge) ist der Weg fast gerade, die Abbildung auf die
        // gekrümmte Kontur aber nicht – ausgedünnt vor der Abbildung blieb eine Sehne quer durch die Luft
        const kept = simplifyMapped(path, pr, map, curvedLong ? ARC_TOL : SIMPLIFY, t / 2);
        // Dicke t senkrecht (in der Höhe), nicht quer zum Weg: der Weg (Höhe, Lauflänge) steigt mit dem Deckel, quer zu ihm gemessen ist die
        // Breite t·cos φ (Normale (cos φ, −sin φ) des Wegs) – senkrecht gemessen dann t. Bis 2026-12-16 quer zum Weg t: an der steigenden
        // Wand dicker als eingestellt (Steigung 0,3: 4,19 statt 4 mm) und anders als der STEP-Export aus den Formeln (seitenrippen.js)
        const widths = pathNormals(kept.path).map(n => t * Math.abs(n[0]));
        const { faces, ruled } = plateBody(kept.path, widths, kept.rows, { map, flip });
        push(`flankLong${ri}_${path[0][1].toFixed(0)}`, mapFaces(faces, map, flip), kept.path, kept.rows, ruled, widths);
      }
    });
  }

  // ---- Querrippen: lokal [a, d, y] (entlang der Wand, nach außen, Höhe) – affin, die Flächen bleiben eben
  for (const c of flank.cross) {
    if (c.connect.top || c.connect.bottom) continue;   // verbunden: die Deckelrippe läuft als Ring die Seite hinunter (wall-ribs.js)
    const { P, N, T } = frame(c.s), dk = deckAt(P, N, T);
    if (!dk) continue;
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
    const cuts = built.filter(b => b.cross === c.id).map(b => [b.yc - b.rc, b.yc + b.rc]).sort((a, b) => a[0] - b[0]);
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

/** Umrisse in der Draufsicht (h = 0): Querrippen als Rechteck an der Wand, Längsrippen als Band entlang der Kontur, beide Seiten. */
export function flankOutlines(flank, thickness) {
  if (!flank) return [];
  const frame = frameOf(flank.outline), Hs = flank.height, list = [];
  const both = o => [o, { left: o.left.map(([x, z]) => [-x, z]), right: o.right.map(([x, z]) => [-x, z]) }];
  if (flank.long) {
    const m = Math.max(2, Math.ceil((flank.long.to - flank.long.from) / STEP));
    const fr = Array.from({ length: m + 1 }, (_, i) => frame(flank.long.from + (flank.long.to - flank.long.from) * i / m));
    list.push(...both({ left: fr.map(f => f.P), right: fr.map(f => [f.P[0] + Hs * f.N[0], f.P[1] + Hs * f.N[1]]) }));
  }
  for (const c of flank.cross) {
    const { P, N, T } = frame(c.s), a = [P[0] - thickness / 2 * T[0], P[1] - thickness / 2 * T[1]], b = [P[0] + thickness / 2 * T[0], P[1] + thickness / 2 * T[1]];
    list.push(...both({ left: [a, [a[0] + Hs * N[0], a[1] + Hs * N[1]]], right: [b, [b[0] + Hs * N[0], b[1] + Hs * N[1]]] }));
  }
  return list;
}
