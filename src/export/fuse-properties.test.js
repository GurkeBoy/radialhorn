/** Eigenschaftstest Vereinen (Stufe "occ"): zufällige Rippen-Entwürfe bis zum vereinten STEP, die kleinen Entwürfe; Regeln in fuse-properties-helfer.js. */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGNS, checkDesigns, lostBodies, solidsOf, stepOf, volumeOf } from "./fuse-properties-helfer.js";

describe("Vereinen zufälliger Rippen-Entwürfe mit OpenCascade", () => {
  checkDesigns([0, 2, 3, 4, 5, 6], 900000);

  it("verlorene Körper werden erkannt: gegen das Horn allein fehlen alle Rippen", async () => {
    const oc = await initOC();
    const parts = solidsOf(oc, stepOf(DESIGNS[2]));   // ovales Horn mit 9 Körpern (siehe festgehaltener Stand)
    const big = parts.reduce((m, s, k) => volumeOf(oc, s) > volumeOf(oc, parts[m]) ? k : m, 0);
    const lost = lostBodies(oc, parts, parts[big]);
    expect(lost).toEqual(parts.map((_, k) => k + 1).filter(k => k !== big + 1));
  }, 600000);
});
