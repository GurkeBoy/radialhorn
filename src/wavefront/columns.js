// Ein Horn als „Luft oder fest“ je Säule, abgelesen aus dem Luftkörper der App (bodies.js) – für jede Bauform und Option dieselbe
// Beschreibung, ohne eigene Formeln. SI-Einheiten.
// Nicht dabei: Lamellen (senkrechte Platten – eine Säule kann sie nicht beschreiben).
//   top(x, z)  Höhe der Luft über der Mittelebene an der Stelle (x seitlich, z Hornachse); 0: fest, Infinity: vor der Schallwand
// Schallwand bündig an der Mundkante: bei ebenem Mund die Mundebene; beim Radialhorn folgt sie bis zur halben Mundbreite dem
// Mundbogen (auch über und unter dem Horn), daneben die Ebene durch die Mundecken.
// Raumecke: zwei Wände unter 45° zur Achse, die sich an der Hut-Spitze treffen (wie in der App, unbegrenzt hoch, ohne Boden und
// Decke). Die Schallwand bleibt, sie schließt den Spalt zwischen Mundkante und Wand, falls das Horn kürzer als möglich ist.
// Frei stehend: keine Schallwand. Fest sind die Wand des Horns (Schale der App, samt Mundflansch) und hinter dem Hals der Treiber als
// Zylinder (Radialhorn: Treibermaße; sonst wie in der 3D-Ansicht, Ø 4·rt, Länge 2·rt + 10 mm). Außen um den Hornkörper ist Luft:
//   outer(x, z)  Höhe, ab der dort wieder Luft ist
// Boden (oder Decke, spiegelbildlich dasselbe): ebene Wand in der Tiefe floor unter der Hornachse, mit jeder Aufstellung kombinierbar.
// Sie halbiert den Raumwinkel.
import { makeProfile } from "../horn-math.js";
import { buildAir, buildShell } from "../bodies.js";
import { triangulate } from "../horn-mesh.js";

const CELL = 4;   // Kantenlänge der Suchfelder [mm]
/**
 * Frei stehend: dünnere Wände zählen mit dieser Dicke [mm]. Eine Wand, die zwischen zwei Zellflächen liegt, ließe sonst Luft durch
 * (Zellen am Horn 12 mm). Akustisch ist die Dicke fast ohne Bedeutung, die Wellenlängen sind viel größer.
 */
export const MIN_WALL = 18;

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
 * @param geometry  { s, rt, hMouth, curve, hypexT, fillet, morph, wall?, driver? } wie für die Netze (mm); wall (Wandstärke) und
 *   driver { dw, dh } zählen nur frei stehend; floor: Höhe der Hornachse über dem Boden (ohne: kein Boden)
 * @param mount     "baffle" (Schallwand) | "corner" (Raumecke, nur Radialhorn) | "free" (frei stehend)
 * @returns {{ top, outer?, floor?, size: {x, y, z}, back, rim: number[][], centre, apex, solidAngle, rt, profile }}  in m (profile: Rechenwert
 *   der App, mm); back: Länge hinter dem Hals, die mitgerechnet wird
 *   apex, solidAngle: Ursprung und Raumwinkel der Abstrahlung weit weg
 *   rim: Punkte [x, y, z] knapp innerhalb der Mundkante; centre: axiale Lage der Schallwand neben dem Horn
 */
export function hornColumns({ s, rt, hMouth, curve, hypexT, fillet, morph, wall, driver, floor }, mount = "baffle") {
  const profile = s.round || s.oval ? () => rt : makeProfile(s, rt, hMouth, curve, hypexT, fillet);
  const extent = triangles => {
    let x = 0, y = 0, z = 0;
    for (const tri of triangles) for (const [a, b, c] of tri) { x = Math.max(x, a); y = Math.max(y, b); z = Math.max(z, c); }
    return { x, y, z };
  };
  const triangles = buildAir(s, rt, profile, fillet, morph).surfaces.flatMap(triangulate);
  const air = extent(triangles), width = air.x;
  const flat = Boolean(s.round || s.oval), mouth = s.zMouth;
  const front = x => flat || x >= width ? mouth : s.zFocus + Math.sqrt(s.arcR ** 2 - x ** 2);
  const mesh = highest(triangles);
  const corner = mount === "corner", free = mount === "free";
  const apex = corner ? s.hatTipZ : mouth;
  const inside = (x, z) => x < width && z >= front(x) ? Infinity : x >= width ? 0 : mesh(x, Math.max(z, 1e-6)) ?? 0;
  // Schallwand: neben und über dem Mund ist ab der Mundebene offen (Mundebene bzw. durch die Mundecken)
  const baffled = (x, z) => z >= front(x) ? Infinity : inside(x, z);

  let top = corner ? (x, z) => x >= z - apex ? 0 : baffled(x, z) : baffled;
  let outer = null, size = air, back = 0, bottom = air.y;   // bottom: tiefster Punkt unter der Achse
  if (free) {
    const t = Math.max(wall || 0, MIN_WALL);
    const body = s.mouthFlange ? { ...s, mouthFlange: { ...s.mouthFlange, thickness: Math.max(s.mouthFlange.thickness, MIN_WALL) } } : s;
    const shell = buildShell(body, rt, profile, fillet, t, null, 0, morph).surfaces.flatMap(triangulate);
    const surface = highest(shell), reach = extent(shell);
    size = { x: reach.x, y: reach.y, z: Math.max(air.z, reach.z) };
    const flatDriver = s.round || s.oval || !driver;
    const radius = Math.max(flatDriver ? 2 * rt : driver.dw / 2, rt + t);
    back = flatDriver ? 2 * rt + 10 : driver.dh;
    bottom = Math.max(reach.y, radius);
    top = (x, z) => z < 0 ? 0 : inside(x, z);
    outer = (x, z) => {
      if (z < 0) return z >= -back && x < radius ? Math.sqrt(radius ** 2 - x ** 2) : 0;
      const within = inside(x, z);
      if (within === Infinity) return Infinity;
      return Math.max(within, surface(x, Math.max(z, 1e-6)) ?? within);
    };
  }

  if (floor && floor < bottom - 1e-6) throw new Error(`Der Boden schneidet das Horn (tiefster Punkt ${bottom.toFixed(0)} mm unter der Achse)`);

  // Mundkante, knapp innen: 2 mm hinter dem Mund oben entlang der Breite, dann an der Seite hinauf. Wie weit die Luft dort zur Seite
  // reicht, wird gesucht – bei steiler Wand endet sie schon deutlich vor der halben Mundbreite.
  const inset = 2, open = x => top(x, front(x) - inset) > 0;
  let side = 0, beyond = width;
  for (let i = 0; i < 40; i++) {
    const mid = (side + beyond) / 2;
    open(mid) ? (side = mid) : (beyond = mid);
  }
  const edge = x => [x, 0.98 * top(x, front(x) - inset), front(x) - inset];
  const [xs, ys, zs] = edge(0.99 * side);
  const rim = Array.from({ length: 41 }, (_, i) => [edge(0.99 * side * i / 40), [xs, ys * i / 40, zs]]).flat();
  const metres = height => (x, z) => height(x * 1000, z * 1000) / 1000;
  return {
    top: metres(top), outer: outer ? metres(outer) : undefined,
    size: { x: size.x / 1000, y: size.y / 1000, z: size.z / 1000 }, back: back / 1000,
    rim: rim.map(p => p.map(v => v / 1000)), centre: mouth / 1000, apex: apex / 1000,
    solidAngle: (free ? 4 * Math.PI : corner ? Math.PI : 2 * Math.PI) / (floor ? 2 : 1), floor: floor ? floor / 1000 : undefined,
    rt: rt / 1000, profile,
  };
}
