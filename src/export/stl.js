// STL-Export: Schale (bei Wandstärke) oder Luftvolumen, jeweils als geschlossener Körper in mm.
import { triangulate, EXPORT_RES } from "../horn-mesh.js";
import { buildAir, buildShell } from "../bodies.js";
import { downloadFile } from "./download.js";
import { meshDefects } from "../mesh-check.js";
import { brepInput, brepUncovered } from "../brep/export.js";

// CAD-Achsen (STL und STEP): X = Breite, Y = Hornachse, Z = Höhe (Z nach oben, wie in CAD üblich).
// Eine Drehung, keine Spiegelung (deshalb −x): das Teil im CAD ist seitenrichtig wie in der 3D-Ansicht, die Umlaufrichtung bleibt.
// Zweimal angewandt ergibt wieder den Ausgangspunkt.
export const toCad = ([x, h, z]) => [-x, z, h];

/** Binäre STL aus Dreiecken [a, b, c] (gegen den Uhrzeigersinn von außen gesehen, [x, h, z]). */
export function stlBinary(triangles, header = "Radialhorn") {
  const buf = new ArrayBuffer(84 + 50 * triangles.length);
  const view = new DataView(buf);
  const text = new TextEncoder().encode(header.slice(0, 80));
  new Uint8Array(buf, 0, text.length).set(text);
  view.setUint32(80, triangles.length, true);
  let o = 84;
  const put = v => { for (const c of v) { view.setFloat32(o, c, true); o += 4; } };
  for (const tri of triangles) {
    const [a, b, c] = tri.map(toCad);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(...n) || 1;
    put(n.map(x => x / len));
    for (const p of [a, b, c]) put(p);
    o += 2;   // Attribut-Bytes
  }
  return buf;
}

/**
 * Flächen des geschlossenen Körpers: Schale bei wall > 0 (ggf. mit Flansch), sonst Luftvolumen.
 * res: Auflösung (Standard wie die 3D-Ansicht; der STL-Export nimmt EXPORT_RES).
 */
export function hornGeometry({ s, rt, profile, fillet, wall = 0, flange = null, edgeR = 0, morph = null, vanes = null, wallRibs = null }, res = undefined) {
  return wall > 0
    ? buildShell(s, rt, profile, fillet, wall, flange, edgeR, morph, res, vanes, wallRibs)
    : buildAir(s, rt, profile, fillet, morph, res);
}

/** Alle Dreiecke des geschlossenen Körpers (hornGeometry). */
export const hornTriangles = (design, res = undefined) => hornGeometry(design, res).surfaces.flatMap(triangulate);

/**
 * STL des Entwurfs. Wo der STEP aus den Formeln kommt (brepUncovered leer), auch das STL: der geprüfte Formelkörper, im Worker vernetzt
 * (brepStl). Sonst und wenn das scheitert aus dem Netz (EXPORT_RES); das Netz wird vor dem Schreiben geprüft (meshDefects), Fehler stehen
 * im Ergebnis als defects und die Meldung warnt – gespeichert wird trotzdem.
 * @param onProgress  optional, wie bei exportSTEP (Phasen "load" | "brep" | "check" | "mesh")
 * @returns Ergebnis wie downloadFile, dazu brep wie bei exportSTEP und bei Netzfehlern defects
 */
export async function exportSTL(design, { onProgress = () => {} } = {}) {
  const { s, rt, wall = 0 } = design;
  const kind = wall > 0 ? `schale_${wall}mm${design.flange ? "_flansch" : ""}` : "luftvolumen";
  const fname = `radialhorn_${s.round ? "rund_" : s.box ? "rechteck_" : ""}${Math.round(s.openingAngle)}deg_L${Math.round(design.L)}_T${(rt * 2).toFixed(0)}mm_${kind}.stl`;
  let defects = [], brep = null;
  const result = await downloadFile(async () => {
    const input = brepInput(design), why = brepUncovered(input);
    if (!why.includes("form")) {
      if (why.length) brep = { why };
      else {
        try {
          const { brepStlInWorker } = await import("./step-fuse-client.js");
          const { triangles: f } = await brepStlInWorker(input, onProgress);
          brep = { used: true };
          const tris = [];
          for (let i = 0; i < f.length; i += 9) tris.push([[f[i], f[i + 1], f[i + 2]], [f[i + 3], f[i + 4], f[i + 5]], [f[i + 6], f[i + 7], f[i + 8]]]);
          return stlBinary(tris);
        } catch (err) {
          brep = { failed: err?.message ?? String(err) };
        }
      }
    }
    // doppelte Auflösung: Facetten ≈ ¼ so tief wie in der Ansicht (≤ 0,02 mm statt ≤ 0,06 mm innen)
    const { surfaces } = hornGeometry(design, EXPORT_RES);
    defects = meshDefects(surfaces);
    return stlBinary(surfaces.flatMap(triangulate));
  }, fname, "model/stl");
  return { ...result, ...(brep ? { brep } : {}), ...(defects.length ? { defects } : {}) };
}
