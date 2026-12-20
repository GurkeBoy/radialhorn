// Gemeinsame Hilfen der Tests für 3D-Netze (keine Testdatei: kein *.test.js).
import { triangulate } from "./horn-mesh.js";
import { key, bodiesOf, edgeCheck } from "./mesh-check.js";
import { meshVolume } from "./volume.js";
import { surfaceTriangles, sliceSegments, rayReach } from "./flange-ribs.js";

// Netzprüfung: eine Quelle für Tests und Export (mesh-check.js)
export { key, bodiesOf, edgeCheck };

export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Alle Dreiecke eines Körpers (Flächen aus buildHornGeometry / buildShellGeometry). */
export const trianglesOf = geo => geo.surfaces.flatMap(triangulate);

/** Volumen eines geschlossenen, nach außen orientierten Netzes (negativ bei nach innen zeigenden Flächen). */
export const signedVolume = meshVolume;

/** Zahl der Kanten ohne Gegenkante. */
export const openEdges = tris => edgeCheck(tris).open;

/**
 * Punkte eines Körpers im Luftkanal: jedes Dreieck auf einem Raster (n Teilungen je Seite) abgetastet, Punkt im Schnitt des Luftkörpers
 * bei seiner Höhe z (gerade Strahl-Kreuzungen in x). Für Rippen, die nur in der Wand verankert sein dürfen.
 * @returns {{ count, worst }}  worst: der Punkt mit dem größten z
 */
export function pointsInAir(surfaces, airSurfaces, n = 6) {
  const air = surfaceTriangles(airSurfaces), slices = new Map();
  const slice = z => { const k = z.toFixed(2); if (!slices.has(k)) slices.set(k, sliceSegments(air, +k)); return slices.get(k); };
  const inside = (p, segs) => { let m = 0; for (const [a, b] of segs) if ((a[1] > p[1]) !== (b[1] > p[1]) && a[0] + (p[1] - a[1]) * (b[0] - a[0]) / (b[1] - a[1]) > p[0]) m++; return m % 2 === 1; };
  let count = 0, worst = null;
  for (const [A, B, C] of surfaceTriangles(surfaces)) for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) {
    const a = i / n, b = j / n, p = [0, 1, 2].map(k => A[k] * (1 - a - b) + B[k] * a + C[k] * b);
    if (inside(p, slice(p[2]))) { count++; if (!worst || p[2] > worst[2]) worst = p; }
  }
  return { count, worst };
}

/**
 * Punkte einer Stützrippe über der Höhe zMax (Plattendicke + Länge), die nicht in der Außenwand liegen: über der Spitze auf der Wand
 * läuft die Schräge noch ein Stück in die Wand (flange-ribs.js), sichtbar darf dort nichts sein. Wand je Höhe aus dem Schnitt der
 * Außenflächen, gemessen in der Rippenebene φ im seitlichen Abstand des Punkts.
 */
const outerCache = new WeakMap();
export function ribAboveOutside(geo, rib, phi, zMax, margin = 1e-6) {
  // Außenflächen und Schnitte je Höhe einmal je Körper (die Punkte einer Rippe teilen sich ihre Höhen)
  if (!outerCache.has(geo)) outerCache.set(geo, { tris: surfaceTriangles(geo.surfaces.filter(f => f.name.startsWith("outer."))), slices: new Map() });
  const { tris, slices } = outerCache.get(geo), c = Math.cos(phi), s = Math.sin(phi);
  const sliceAt = z => { if (!slices.has(z)) slices.set(z, sliceSegments(tris, z)); return slices.get(z); };
  return triangulate(rib).flat().filter(([x, h, z]) => {
    if (z <= zMax + margin) return false;
    const rho = c * x + s * h, side = -s * x + c * h, wall = rayReach(sliceAt(z), c, s, side);
    return wall === null || rho > wall + margin;
  });
}
