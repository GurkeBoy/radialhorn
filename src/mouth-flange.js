/**
 * Mundflansch (Formen mit ebener Mundkante: rund, oval, rechteckig): ebene Platte um den Mund, mit der das Horn von vorn in eine Box gesetzt
 * wird. Sie liegt bündig mit der Mundebene (z ∈ [zMund − Dicke, zMund]), die Hornwand endet hinten an ihr. Umriss: Rechteck mit gerundeten
 * Ecken, `width` über das Weiteste von Mundöffnung und Außenwand hinaus (je Richtung). Schraubenlöcher parallel zur Hornachse, auf der
 * Vorderseite wahlweise mit 90°-Senkung für Senkkopfschrauben.
 *
 * Die Vorgabe steht in s.mouthFlange:
 *   { thickness, width, radius, mode: "sides" | "even", nx, ny, count, angle, holeD, sinkD, edge }
 *   mode "sides": nx Löcher oben und unten, ny links und rechts, jeweils einschließlich der Ecklöcher;
 *   mode "even": count Löcher gleichmäßig auf der Lochlinie, ab 3 Uhr um angle [°] weitergedreht;
 *   sinkD: Durchmesser der Senkung an der Vorderseite (0: ohne); edge: Abstand Lochmitte – Außenrand (null: mittig im sichtbaren Ring zwischen
 *   Mundöffnung und Außenrand, links/rechts und oben/unten getrennt; so weit nach außen geschoben, wie die Wand dahinter es verlangt)
 */
import { planarFace, ring } from "./horn-mesh.js";
import { mouthFlangeThickness } from "./rim.js";

export const MOUTH_HOLE_MODES = ["sides", "even"];

const MARGIN = 0.5;        // kleinster Steg um ein Loch [mm]
const SINK_FLOOR = 0.8;    // so viel zylindrisches Loch bleibt unter der Senkung mindestens [mm]

/** Ist der Punkt (mit Abstand margin) innerhalb des gerundeten Rechtecks mit den Halbmaßen A, B und Eckradius R? */
function inOutline(x, y, A, B, R, margin = 0) {
  const ax = Math.abs(x), ay = Math.abs(y);
  if (ax > A - margin + 1e-9 || ay > B - margin + 1e-9) return false;
  const dx = ax - (A - R), dy = ay - (B - R);
  return dx <= 0 || dy <= 0 || Math.hypot(dx, dy) <= R - margin + 1e-9;
}

/** Abstand eines Punktes zu einem geschlossenen Randzug (positiv außerhalb, negativ innerhalb). */
function loopDistance([px, py], loop) {
  let best = Infinity, inside = false;
  for (let i = 0; i < loop.length; i++) {
    const [ax, ay] = loop[i], [bx, by] = loop[(i + 1) % loop.length];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const u = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(px - ax - u * dx, py - ay - u * dy));
    if ((ay > py) !== (by > py) && px < ax + (py - ay) / (by - ay) * dx) inside = !inside;
  }
  return inside ? -best : best;
}

/** Größtes u in [0, from], für das test(u) gilt (null: keines). */
function lastFit(test, from) {
  if (test(from)) return from;
  for (let u = from - 0.5; u >= 0; u -= 0.5) {
    if (!test(u)) continue;
    let lo = u, hi = u + 0.5;
    for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2; test(mid) ? (lo = mid) : (hi = mid); }
    return Math.max(0, lo - 1e-3);     // etwas Luft, damit die gespiegelten Löcher nicht an Rundungsresten scheitern
  }
  return null;
}

/**
 * Lochmitten auf der Lochlinie (Umriss um edge nach innen versetzt). Wo ein Loch nicht passt (fits), rückt es auf der Lochlinie an die nächste
 * freie Stelle – bei großem Eckradius ist zwischen Mundecke und Außenrand kein Platz.
 * @returns {number[][]}  [x, y]
 */
export function holePositions({ mode, nx, ny, count, angle = 0 }, A, B, R, edge, fits = () => true) {
  const [ex, ey] = Array.isArray(edge) ? edge : [edge, edge];   // [links/rechts, oben/unten]
  const a = Math.max(0, A - ex), b = Math.max(0, B - ey), r = Math.max(0, Math.min(R - Math.max(ex, ey), a, b));
  if (mode === "sides") {
    const k = 1 - Math.SQRT1_2, cx = a - r * k, cy = b - r * k;       // Eckloch auf der 45°-Mitte des Eckbogens
    const n = Math.max(2, Math.round(nx)), m = Math.max(2, Math.round(ny));
    const out = [];
    // passt das Eckloch nicht, rückt es auf der oberen bzw. unteren Reihe zur Mitte; die Reihe verteilt sich dann bis dorthin
    let xEnd = cx, yEnd = cy;
    if (!fits(cx, cy)) {
      const x = lastFit(u => fits(u, b), cx);
      if (x !== null) { xEnd = x; yEnd = b; }
    }
    for (let i = 0; i < n; i++) {
      const x = -xEnd + 2 * xEnd * i / (n - 1), end = i === 0 || i === n - 1;
      out.push([x, end ? yEnd : b], [x, end ? -yEnd : -b]);
    }
    // links/rechts: reicht das äußerste Loch zwischen den Ecken zu weit, rücken alle gleichmäßig zusammen
    const outer = cy * (1 - 2 / (m - 1));
    const reach = outer > 0 ? lastFit(v => fits(a, v), outer) : null;
    const squeeze = reach === null ? 1 : reach / outer;
    for (let i = 1; i < m - 1; i++) { const y = (-cy + 2 * cy * i / (m - 1)) * squeeze; out.push([a, y], [-a, y]); }
    return out;
  }
  // gleichmäßig nach Bogenlänge, gegen den Uhrzeigersinn ab (a, 0)
  const pieces = [], line = (p, q) => pieces.push({ len: Math.hypot(q[0] - p[0], q[1] - p[1]), at: u => [p[0] + u * (q[0] - p[0]), p[1] + u * (q[1] - p[1])] });
  const arc = (cx, cy, from) => pieces.push({ len: r * Math.PI / 2, at: u => [cx + r * Math.cos(from + u * Math.PI / 2), cy + r * Math.sin(from + u * Math.PI / 2)] });
  line([a, 0], [a, b - r]); arc(a - r, b - r, 0); line([a - r, b], [-(a - r), b]); arc(-(a - r), b - r, Math.PI / 2);
  line([-a, b - r], [-a, -(b - r)]); arc(-(a - r), -(b - r), Math.PI); line([-(a - r), -b], [a - r, -b]); arc(a - r, -(b - r), 3 * Math.PI / 2);
  line([a, -(b - r)], [a, 0]);
  const total = pieces.reduce((sum, p) => sum + p.len, 0), n = Math.max(0, Math.round(count));
  const at = s => {
    let d = ((s % total) + total) % total;
    for (const p of pieces) { if (d <= p.len && p.len > 0) return p.at(d / p.len); d -= p.len; }
    return [a, 0];
  };
  return Array.from({ length: n }, (_, i) => {
    const d = (angle / 360 + i / n) * total, wanted = at(d);
    if (fits(...wanted)) return wanted;
    for (let s = 0.5; s <= total / 8; s += 0.5) {
      // bei gleichem Abstand die Stelle näher an der Mitte der oberen bzw. unteren Seite: so bleibt das Bild spiegelgleich
      const free = [at(d + s), at(d - s)].filter(p => fits(...p)).sort((p, q) => Math.abs(p[0]) - Math.abs(q[0]));
      if (free.length) return free[0];
    }
    return wanted;
  });
}

/**
 * Vorgabe gegen den Mund auflösen.
 * @param spec        s.mouthFlange
 * @param mouthLoop   offener Randzug der Mundöffnung [x, y, z]
 * @param backLoop    offener Randzug der Außenwand an der Rückseite der Platte [x, y, z]
 * @returns {object}  thickness, z0 (Rückseite), z1 (Vorderseite), halfW, halfH, radius, radiusLimited, edges, holeD, sinkD, sinkDepth,
 *                    holes (Mitten [x, y]), conflicts (Löcher, die nicht in den Ring passen – sie entfallen), backHalfW/H (Halbmaße der Wand an der
 *                    Rückseite – so groß muss der Ausschnitt in der Schallwand mindestens sein)
 */
export function resolveMouthFlange(spec, mouthLoop, backLoop, zStart = 0) {
  const z1 = mouthLoop[0][2], thickness = mouthFlangeThickness(spec, z1, zStart);
  const all = [...mouthLoop, ...backLoop];
  const halfW = Math.max(...all.map(p => Math.abs(p[0]))) + spec.width;
  const halfH = Math.max(...all.map(p => Math.abs(p[1]))) + spec.width;
  // Eckradius: höchstens das kleinere Halbmaß und nicht in Mund oder Wand hinein
  const fits = R => all.every(([x, y]) => inOutline(x, y, halfW, halfH, R, 1));
  let radius = Math.max(0, Math.min(spec.radius, halfW, halfH));
  if (!fits(radius)) {
    let lo = 0, hi = radius;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; fits(mid) ? (lo = mid) : (hi = mid); }
    radius = lo;
  }
  const radiusLimited = radius < spec.radius - 0.5;
  const holeD = spec.holeD;
  const sinkD = spec.sinkD > holeD ? Math.min(spec.sinkD, holeD + 2 * Math.max(0, thickness - SINK_FLOOR)) : 0;
  const sinkDepth = sinkD > holeD ? (sinkD - holeD) / 2 : 0;       // 90°-Senkung
  const rFront = Math.max(holeD, sinkD) / 2, rBack = holeD / 2;
  // Randabstand je Richtung [links/rechts, oben/unten]; automatisch mittig im sichtbaren Ring, hinten aber frei von der Wand
  const centred = (half, axis) => {
    const mouth = Math.max(...mouthLoop.map(p => Math.abs(p[axis]))), back = Math.max(...backLoop.map(p => Math.abs(p[axis])));
    return Math.max(rFront + MARGIN, Math.min((half - mouth) / 2, half - back - rBack - 2 * MARGIN));
  };
  const edges = spec.edge === null || spec.edge === undefined ? [centred(halfW, 0), centred(halfH, 1)] : [spec.edge, spec.edge];
  const holes = [], conflicts = [];
  // frei: im Umriss, neben der Mundöffnung (vorn mit Senkung) und neben der Wand (hinten)
  const free = (x, y) => inOutline(x, y, halfW, halfH, radius, rFront + MARGIN)
    && loopDistance([x, y], mouthLoop) > rFront + MARGIN && loopDistance([x, y], backLoop) > rBack + MARGIN;
  for (const [x, y] of holePositions(spec, halfW, halfH, radius, edges, free)) {
    const apart = holes.every(([hx, hy]) => Math.hypot(x - hx, y - hy) > 2 * rFront + MARGIN);
    (free(x, y) && apart ? holes : conflicts).push([x, y]);
  }
  const backHalfW = Math.max(...backLoop.map(p => Math.abs(p[0]))), backHalfH = Math.max(...backLoop.map(p => Math.abs(p[1])));
  return { backHalfW, backHalfH, thickness, z0: z1 - thickness, z1, halfW, halfH, radius, radiusLimited, edges, holeD, sinkD: sinkDepth > 0 ? sinkD : 0, sinkDepth, holes, conflicts };
}

/**
 * Umriss in Stücken (gegen den Uhrzeigersinn ab (halfW, −(halfH − R))): Geraden mit zwei Punkten, Eckbögen mit n + 1 Punkten [x, y].
 */
export function outlinePieces({ halfW: A, halfH: B, radius: R }, n = 12) {
  const pieces = [];
  const line = (p, q) => { if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-6) pieces.push({ name: "Side", points: [p, q] }); };
  const arc = (cx, cy, from) => {
    if (R <= 1e-6) return;
    pieces.push({ name: "Corner", centre: [cx, cy], points: Array.from({ length: n + 1 }, (_, i) => {
      const a = from + Math.PI / 2 * i / n;
      return [cx + R * Math.cos(a), cy + R * Math.sin(a)];
    }) });
  };
  line([A, -(B - R)], [A, B - R]); arc(A - R, B - R, 0); line([A - R, B], [-(A - R), B]); arc(-(A - R), B - R, Math.PI / 2);
  line([-A, B - R], [-A, -(B - R)]); arc(-(A - R), -(B - R), Math.PI); line([-(A - R), -B], [A - R, -B]); arc(A - R, -(B - R), 3 * Math.PI / 2);
  // Anschlüsse bitgleich: jedes Stück beginnt im letzten Punkt des vorigen
  pieces.forEach((p, i) => { p.points[0] = pieces[(i + pieces.length - 1) % pieces.length].points.at(-1); });
  return pieces;
}

const closedRing = points => [...points, points[0]];

/**
 * Flächen der Platte: Vorderseite (Umriss − Mundöffnung − Senkungen), Rückseite (Umriss − Außenwand − Löcher), Rand und Lochwände.
 * @param res  { nRim: Teile je Eckbogen × 4, nHole: Ecken der Lochkreise }
 */
export function mouthFlangeSurfaces(layout, mouthLoop, backLoop, { nRim, nHole }) {
  const { z0, z1, holes, holeD, sinkD, sinkDepth } = layout;
  const pieces = outlinePieces(layout, Math.max(4, Math.round(nRim / 8)));
  const outline = z => pieces.flatMap(p => p.points.slice(0, -1).map(([x, y]) => [x, y, z]));
  const rf = (sinkD || holeD) / 2, rb = holeD / 2, zs = z1 - sinkDepth;
  const front = holes.map(([x, y]) => ring(x, y, rf, z1, nHole));
  const middle = holes.map(([x, y]) => ring(x, y, rb, zs, nHole));
  const back = holes.map(([x, y]) => ring(x, y, rb, z0, nHole));
  const toAxis = (cx, cy) => ([x, y]) => [cx - x, cy - y, 0];
  const band = (a, b) => [closedRing(a), closedRing(b)];
  return [
    { name: "mouthFlangeFront", section: "flansch", oriented: true, triangles: planarFace(outline(z1), [mouthLoop, ...front], 1) },
    { name: "mouthFlangeBack", section: "flansch", oriented: true, triangles: planarFace(outline(z0), [backLoop, ...back], -1) },
    ...pieces.map((p, i) => ({
      name: `mouthFlange${p.name}${i}`, section: "flansch",
      grid: [p.points.map(([x, y]) => [x, y, z0]), p.points.map(([x, y]) => [x, y, z1])],
      outward: p.centre ? ([x, y]) => [x - p.centre[0], y - p.centre[1], 0]
        : (() => { const [[ax, ay], [bx, by]] = p.points, n = [by - ay, ax - bx, 0]; return () => n; })(),
    })),
    ...holes.flatMap(([cx, cy], i) => [
      { name: `mouthHole${i}`, section: "flansch", grid: band(back[i], sinkDepth > 0 ? middle[i] : front[i]), outward: toAxis(cx, cy) },
      ...(sinkDepth > 0 ? [{ name: `mouthSink${i}`, section: "flansch", grid: band(middle[i], front[i]), outward: toAxis(cx, cy) }] : []),
    ]),
  ];
}
