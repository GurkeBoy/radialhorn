/**
 * STL aus den Formeln (brepStl): der geprüfte STEP-Körper, in einer frischen Instanz vernetzt. brepStl wirft selbst, wenn das Netz nicht
 * dicht oder falsch herum ist (meshDefects) oder sein Volumen um mehr als Fläche · STL_LIN vom Körper abweicht. Hier dazu unabhängig: die
 * Dreiecke liegen in App-Koordinaten dort, wo das Netz-STL liegt (Hüllquader gleich bis 0,05 mm; fängt eine falsche CAD → App-Umrechnung).
 * Je Bauform ein Fall; rechteckig mit Spitzen am Throat (Dreiecke ohne Fläche fallen weg, meshTriangles).
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { brepInput, brepUncovered, brepStl } from "./export.js";
import { hornTriangles } from "../export/stl.js";
import { EXPORT_RES } from "../horn-mesh.js";

const CASES = {
  "Radialhorn, Wand": { showWandstaerke: true },
  "Radialhorn, Luftvolumen": {},
  "Radialhorn, Luftvolumen mit rundem Throat": { morphOn: true },
  "rund, Wand": { hornShape: "round", showWandstaerke: true },
  "oval, Wand": { hornShape: "oval", showWandstaerke: true },
  "rechteckig, Wand": { hornShape: "box", showWandstaerke: true },
  "Throat-Flansch mit Stützrippen": { showWandstaerke: true, flangeOn: true, ribsOn: true },
};

const box = pts => [0, 1, 2].flatMap(i => { let lo = Infinity, hi = -Infinity; for (const p of pts) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } return [lo, hi]; });

describe("STL aus den Formeln", () => {
  it.each(Object.entries(CASES))("%s", async (_, o) => {
    const p = { ...DESIGN_DEFAULTS, ...o }, d0 = exportDesign(p, createGeometryEngine()(p).values), d = brepInput(d0);
    expect(brepUncovered(d)).toEqual([]);
    const { triangles: f, volume } = await brepStl(() => initOC(), d);
    expect(volume).toBeGreaterThan(0);
    const pts = [];
    for (let i = 0; i < f.length; i += 3) pts.push([f[i], f[i + 1], f[i + 2]]);
    const mine = box(pts), mesh = box(hornTriangles(d0, EXPORT_RES).flat());
    mine.forEach((v, i) => expect(Math.abs(v - mesh[i]), `Hüllquader ${i}: ${v} gegen Netz ${mesh[i]}`).toBeLessThan(0.05));
  }, 600000);
});
