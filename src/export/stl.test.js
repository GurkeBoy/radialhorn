// STL aus dem Netz mit EXPORT_RES: geschlossen, feiner als die Ansicht, mit Stützrippen und Randverrundung, Binärformat; Netzfehler werden gemeldet
import { describe, it, expect, afterEach } from "vitest";
import { solveHorn, makeProfile, throatMorph } from "../horn-math.js";
import { flangeLayout, triangulate, EXPORT_RES } from "../horn-mesh.js";
import { buildHornGeometry } from "../horn-mesh.js";
import { hornGeometry, hornTriangles, stlBinary, toCad, exportSTL } from "./stl.js";
import { exportSTEP } from "./step.js";
import { KNOWN } from "../test-designs.js";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { openEdges, trianglesOf, signedVolume, cross } from "../test-helpers.js";

const RT = 25.4;
const s = solveHorn(500, 60, RT, 120, 100);
const profile = makeProfile(s, RT, 200, "exponential", 0.5);
const morph = throatMorph(s, RT);
const FLANGE = { diameter: null, fallback: 120, thickness: 10, holes: { count: 4, circle: 101.6, diameter: 6.6, angle: 0 } };
const shell = { s, rt: RT, profile, fillet: null, wall: 12, edgeR: 12, morph, flange: flangeLayout(s, RT, profile, null, 12, FLANGE, 12, morph) };
const air = { s, rt: RT, profile, fillet: null, morph };


describe("STL-Export mit doppelter Auflösung (EXPORT_RES)", () => {
  it("geschlossen: Luftvolumen mit rundem Throat, Schale mit rundem Throat, Kanten r = t und Flansch", () => {
    expect(openEdges(hornTriangles(air, EXPORT_RES))).toBe(0);
    expect(openEdges(hornTriangles(shell, EXPORT_RES))).toBe(0);
  });

  it("feiner als die Ansicht: Gitter, Viertelkreise der Rundungen, Flanschrand und Bohrungen", () => {
    expect(hornTriangles(shell, EXPORT_RES).length).toBeGreaterThan(3 * hornTriangles(shell).length);
    const fine = hornGeometry(shell, EXPORT_RES).surfaces, coarse = hornGeometry(shell).surfaces;
    const cols = (list, name) => list.find(f => f.name === name).grid[0].length;
    expect(cols(fine, "flangeRim")).toBe(2 * 96 + 1);
    expect(cols(fine, "flangeHole0")).toBe(2 * 24 + 1);
    expect(cols(coarse, "flangeRim")).toBe(96 + 1);
    // Rundungsstreifen: Zeilen sind Viertelkreise aus round Stücken
    const arcPoints = list => list.find(f => f.name === "inner.roundTrakTopR").grid[0].length;
    expect(arcPoints(fine)).toBe(32 + 1);
    expect(arcPoints(coarse)).toBe(16 + 1);
  });
});

describe("STL mit Stützrippen und Verrundung", () => {
  const ribbed = {
    ...shell,
    flange: flangeLayout(s, RT, profile, null, 12, { ...FLANGE, diameter: 160, ribs: { thickness: 4, length: 30 }, round: 3 }, 12, morph),
  };

  it("die Rippen sind im Netz, jede ein eigener geschlossener Körper, das Gesamtnetz bleibt geschlossen", () => {
    const geometry = hornGeometry(ribbed, EXPORT_RES);                       // einmal bauen, daraus alles ableiten
    const ribs = geometry.surfaces.filter(f => f.rib);
    expect(ribs).toHaveLength(4);
    const all = geometry.surfaces.flatMap(triangulate), ribTriangles = ribs.flatMap(triangulate);
    expect(ribTriangles.length).toBeGreaterThan(4 * 12);                      // je Rippe mehrere Dreiecke
    expect(all.length).toBeGreaterThan(ribTriangles.length);
    expect(openEdges(ribTriangles)).toBe(0);                                  // die Rippen allein: geschlossen
    expect(openEdges(all)).toBe(0);                                           // und im Gesamtnetz
    expect(hornTriangles(ribbed, EXPORT_RES).length).toBe(all.length);       // der STL-Export schreibt genau diese Dreiecke
  });

  it("ohne Rippenvorgabe keine Rippenflächen", () => {
    expect(hornGeometry(shell).surfaces.some(f => f.rib)).toBe(false);
  });
});

describe("stlBinary (Luftvolumen, Standardhorn)", () => {
  const H_MOUTH = 200;
  const tris = trianglesOf(buildHornGeometry(s, RT, profile));
  const buf = stlBinary(tris);
  const view = new DataView(buf);

  it("Größe und Dreiecksanzahl", () => {
    expect(buf.byteLength).toBe(84 + 50 * tris.length);
    expect(view.getUint32(80, true)).toBe(tris.length);
  });

  it("Normalen zeigen nach außen (positives Volumen in STL-Koordinaten)", () => {
    let V = 0;
    for (let t = 0; t < tris.length; t++) {
      const p = [0, 1, 2].map(k => [0, 1, 2].map(c => view.getFloat32(84 + 50 * t + 12 + 12 * k + 4 * c, true)));
      const c = cross(p[1], p[2]);
      V += (p[0][0] * c[0] + p[0][1] * c[1] + p[0][2] * c[2]) / 6;
    }
    expect(V / signedVolume(tris)).toBeCloseTo(1, 4);
  });

  it("Hochachse Z: Höhe des Mundes ±hMouth/2", () => {
    let zMax = -Infinity;
    for (let t = 0; t < tris.length; t++) for (let k = 0; k < 3; k++) zMax = Math.max(zMax, view.getFloat32(84 + 50 * t + 12 + 12 * k + 8, true));
    expect(zMax).toBeCloseTo(H_MOUTH / 2, 3);
  });
});

describe("CAD-Achsen", () => {
  it("toCad dreht nur (kein Spiegelbild): Y ist die Hornachse, Z die Höhe", () => {
    const [a, b, c] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(toCad);
    const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    expect(det).toBe(1);
    expect(toCad([1, 2, 3])).toEqual([-1, 3, 2]);
    expect(toCad(toCad([1, 2, 3]))).toEqual([1, 2, 3]);
  });

  it("die STL schreibt die Ecken gedreht und in gleicher Reihenfolge", () => {
    const tri = [[1, 2, 3], [4, 2, 3], [1, 7, 3]];
    const view = new DataView(stlBinary([tri]));
    const corner = k => [0, 1, 2].map(i => view.getFloat32(84 + 12 + 12 * k + 4 * i, true));
    expect([0, 1, 2].map(corner)).toEqual(tri.map(toCad));
  });
});

// Netzfehler beim Export melden statt still speichern (meshDefects); jeder Export prüft sein eigenes Netz (STL in EXPORT_RES, STEP in der
// Auflösung der Ansicht – die Fehler hängen an der Auflösung). Fehlerhafte Netze: bekannte Verstöße (test-designs.js; ist einer behoben,
// ein anderes Beispiel aus KNOWN nehmen) – schale-offen-kurz für STL, luft-uebergang-doppelt für STEP (Morph: aus dem Netz)
describe("Export meldet Netzfehler", () => {
  const save = () => { globalThis.showSaveFilePicker = async () => ({ createWritable: async () => ({ write: async () => {}, close: async () => {} }) }); };
  afterEach(() => { delete globalThis.showSaveFilePicker; });
  const designOf = example => { const p = { ...DESIGN_DEFAULTS, ...example }; return exportDesign(p, createGeometryEngine()(p).values); };
  const known = id => designOf(KNOWN.find(k => k.id === id).example);

  it("STL: fehlerhaftes Netz gespeichert, defects im Ergebnis", async () => {
    save();
    const stl = await exportSTL(known("schale-offen-kurz"));
    expect(stl.status).toBe("saved");
    expect(stl.defects).toEqual([expect.objectContaining({ body: "main" })]);
    expect(stl.defects[0].open).toBeGreaterThan(0);
  });

  it("STEP aus dem Netz: fehlerhaftes Netz gespeichert, defects im Ergebnis", async () => {
    save();
    const step = await exportSTEP(known("luft-uebergang-doppelt"));
    expect(step.status).toBe("saved");
    expect(step.source.kind).not.toBe("formulas");
    expect(step.defects).toEqual([expect.objectContaining({ body: "main", open: 0 })]);
    expect(step.defects[0].flipped).toBeGreaterThan(0);
  });

  it("dichtes Netz: keine defects", async () => {
    save();
    expect((await exportSTL(designOf({ morphOn: true }))).defects).toBeUndefined();
    expect((await exportSTEP(designOf({ morphOn: true }))).defects).toBeUndefined();
  });
});
