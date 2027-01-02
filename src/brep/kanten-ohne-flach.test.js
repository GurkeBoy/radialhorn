/**
 * Schneller Formeltest (ohne OpenCascade) für steigenden Deckel schon am Throat (PATCH-61-ohne-flach):
 *   - Alle 4 Fälle aus Seed 20270105 (i = 9, 140, 146, 219, alle zF < 0) haben noFlat === true, iFlat === -1
 *     und laufen fehlerfrei durch edgePlan.
 *   - Gegenprobe: Referenzfall mit flachem Deckel am Throat hat noFlat === false und iFlat >= 0.
 */
import { describe, it, expect } from "vitest";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { DESIGN_DEFAULTS } from "../project.js";
import { hasTraktrix } from "../horn-math.js";
import { brepUncovered, brepInput } from "./export.js";
import { edgePlan } from "./kanten.js";

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleCases(indices) {
  const eng = createGeometryEngine(), rGen = rng(20270105);
  const pick = arr => arr[Math.floor(rGen() * arr.length)], unif = (lo, hi) => lo + rGen() * (hi - lo);
  const out = new Map();
  let total = 0;
  for (let i = 0; i < 600 && total < 200; i++) {
    const blend = pick(["off", "arc", "clothoid"]);
    const filletMode = pick(["off", "arc", "clothoid"]);
    const wall = Math.round(unif(5, 28));
    const edgeR = Math.max(1, Math.round(unif(1, wall)));
    const q = {
      ...DESIGN_DEFAULTS,
      hornShape: "radial", crossShape: "rect", showWandstaerke: true, wandstaerke: wall, edgeOn: true, edgeR,
      openingAngle: Math.round(unif(70, 150)), L: Math.round(unif(260, 720)),
      Lt: Math.round(unif(25, 160)), hMouth: Math.round(unif(100, 320)),
      curve: pick(["exponential", "hypex", "conical"]), showRaumecke: rGen() < 0.5,
      clothoidOn: blend === "clothoid", clothoidLength: Math.round(unif(15, 100)),
      arcOn: blend === "arc", arcRadius: Math.round(unif(50, 260)),
      filletOn: filletMode === "arc", filletR: Math.round(unif(15, 220)),
      filletClothoidOn: filletMode === "clothoid", filletClothoidLength: Math.round(unif(20, 150)),
    };
    const v = eng(q).values;
    if (!v.s || !hasTraktrix(v.s)) continue;
    const d = brepInput(exportDesign(q, v));
    if (brepUncovered(d).length > 0) continue;
    total++;
    if (indices.includes(i)) out.set(i, d);
  }
  return out;
}

describe("kanten.js: steigender Deckel schon am Throat (noFlat)", () => {
  it("alle 4 Fälle (i = 9, 140, 146, 219) haben noFlat === true, iFlat === -1 und planen fehlerfrei", () => {
    const ids = [9, 140, 146, 219];
    const cases = sampleCases(ids);
    expect(cases.size).toBe(ids.length);
    for (const i of ids) {
      const p = edgePlan(cases.get(i));
      expect(p.noFlat, `i=${i}: noFlat`).toBe(true);
      expect(p.iFlat, `i=${i}: iFlat`).toBe(-1);
      expect(typeof p.capRev, `i=${i}: capRev`).toBe("function");
      expect(p.glatt, `i=${i}: glatt > 0`).toBeGreaterThan(0);
    }
  });

  it("Gegenprobe: Referenzfall mit flachem Deckel am Throat hat noFlat === false und iFlat >= 0", () => {
    const eng = createGeometryEngine();
    const q = { ...DESIGN_DEFAULTS, hornShape: "radial", crossShape: "rect", showWandstaerke: true, wandstaerke: 15, edgeOn: true, edgeR: 8, openingAngle: 120, L: 450, Lt: 60, hMouth: 180 };
    const p = edgePlan(brepInput(exportDesign(q, eng(q).values)));
    expect(p.noFlat).toBe(false);
    expect(p.iFlat).toBeGreaterThanOrEqual(0);
    expect(p.capRev).toBeNull();
  });
});
