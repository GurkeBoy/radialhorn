// Ein Horn als „Luft oder fest“ je Säule, abgelesen aus dem Luftkörper der App (bodies.js) – für jede Bauform und Option dieselbe
// Beschreibung, ohne eigene Formeln. Gemeinsam für den Löser (laplace-grid.js) und die 3D-Referenz (fdtd.js). SI-Einheiten.
// Nicht dabei: Lamellen (senkrechte Platten – eine Säule kann sie nicht beschreiben). Nur für die Studie.
//   top(x, z)  Höhe der Luft über der Mittelebene an der Stelle (x seitlich, z Hornachse); 0: fest, Infinity: vor der Schallwand
// Schallwand bündig an der Mundkante: bei ebenem Mund die Mundebene; beim Radialhorn folgt sie bis zur halben Mundbreite dem
// Mundbogen (auch über und unter dem Horn), daneben die Ebene durch die Mundecken.
// Raumecke: zwei Wände unter 45° zur Achse, die sich an der Hut-Spitze treffen (wie in der App, unbegrenzt hoch, ohne Boden und
// Decke). Die Schallwand bleibt, sie schließt den Spalt zwischen Mundkante und Wand, falls das Horn kürzer als möglich ist.
import { createGeometryEngine } from "../../src/geometry.js";
import { makeProfile } from "../../src/horn-math.js";
import { buildAir } from "../../src/bodies.js";
import { triangulate } from "../../src/horn-mesh.js";

const CELL = 4;   // Kantenlänge der Suchfelder [mm]

/** Höchster Punkt der Dreiecke [x, h, z] über (x, z); null, wo keines liegt. */
function highest(triangles) {
  const buckets = new Map(), key = (i, k) => i * 100000 + k;
  for (const [a, b, c] of triangles) {
    const area = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
    const xs = [a[0], b[0], c[0]], zs = [a[2], b[2], c[2]];
    // senkrechte Wände und Kappen haben von oben keine Fläche
    if (Math.abs(area) < 1e-9 || Math.max(...xs) < -1e-9 || Math.max(a[1], b[1], c[1]) <= 0) continue;
    const entry = [a, b, c, area];
    for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.floor(Math.max(...xs) / CELL); i++) {
      for (let k = Math.floor(Math.min(...zs) / CELL); k <= Math.floor(Math.max(...zs) / CELL); k++) {
        if (!buckets.has(key(i, k))) buckets.set(key(i, k), []);
        buckets.get(key(i, k)).push(entry);
      }
    }
  }
  return (x, z) => {
    let best = null;
    for (const [a, b, c, area] of buckets.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / area;
      const v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / area;
      if (u < -1e-7 || v < -1e-7 || u + v > 1 + 1e-7) continue;
      const h = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]);
      if (best === null || h > best) best = h;
    }
    return best;
  };
}

/**
 * @param input  Entwurf (wie DESIGN_DEFAULTS)
 * @returns {{ top, size: {x, y, z}, rim: number[][], centre, apex, solidAngle, rt, s, profile, g }}  in m (s, profile, g: Rechenwerte
 *   der App, mm); apex, solidAngle: Ursprung und Raumwinkel der Abstrahlung weit weg
 *   rim: Punkte [x, y, z] knapp innerhalb der Mundkante; centre: axiale Lage der Schallwand neben dem Horn
 */
export function hornOf(input, engine = createGeometryEngine()) {
  const g = engine(input).values, s = g.s, rt = input.throatDiam / 2;
  const profile = s.round || s.oval ? () => rt : makeProfile(s, rt, input.hMouth, input.curve, input.hypexT, g.fillet);
  const triangles = buildAir(s, rt, profile, g.fillet, g.morph).surfaces.flatMap(triangulate);
  let width = 0, height = 0, length = 0;
  for (const tri of triangles) for (const [x, h, z] of tri) {
    width = Math.max(width, x); height = Math.max(height, h); length = Math.max(length, z);
  }
  const flat = Boolean(s.round || s.oval), corner = s.zMouth;
  const front = x => flat || x >= width ? corner : s.zFocus + Math.sqrt(s.arcR ** 2 - x ** 2);
  const mesh = highest(triangles);
  const corners = Boolean(input.showRaumecke && !s.round && !s.oval);
  const apex = corners ? s.hatTipZ : corner;
  const inside = (x, z) => z >= front(x) ? Infinity : x >= width ? 0 : mesh(x, Math.max(z, 1e-6)) ?? 0;
  const air = corners ? (x, z) => x >= z - apex ? 0 : inside(x, z) : inside;

  // Mundkante, knapp innen: 2 mm hinter der Schallwand oben entlang der Breite, dann an der Seite hinauf. Wie weit die Luft dort
  // zur Seite reicht, wird gesucht – bei steiler Wand endet sie schon deutlich vor der halben Mundbreite.
  const inset = 2, open = x => air(x, front(x) - inset) > 0;
  let side = 0, beyond = width;
  for (let i = 0; i < 40; i++) {
    const mid = (side + beyond) / 2;
    open(mid) ? (side = mid) : (beyond = mid);
  }
  const edge = x => [x, 0.98 * air(x, front(x) - inset), front(x) - inset];
  const [xs, ys, zs] = edge(0.99 * side);
  const rim = Array.from({ length: 41 }, (_, i) => [edge(0.99 * side * i / 40), [xs, ys * i / 40, zs]]).flat();
  return {
    top: (x, z) => air(x * 1000, z * 1000) / 1000,
    size: { x: width / 1000, y: height / 1000, z: length / 1000 },
    rim: rim.map(p => p.map(v => v / 1000)), centre: corner / 1000, apex: apex / 1000, solidAngle: corners ? Math.PI : 2 * Math.PI, rt: rt / 1000, s, profile, g,
  };
}
