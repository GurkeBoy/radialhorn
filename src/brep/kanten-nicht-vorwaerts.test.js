/**
 * Schneller Formeltest (ohne OpenCascade) für Ursache 2c (PATCH-61-nicht-vorwaerts):
 *   - Alle 10 2c-Fälle (#1, #20 sowie i = 18, 51, 86, 96, 136, 138, 207, 217 aus Seed 20270105) haben
 *     d.fillet.atEnd === true, d.fillet.zT2 === d.s.zApex und laufen fehlerfrei durch edgePlan.
 *   - Gegenprobe 1: i = 1 (echte Außenprofil-Faltung Rf 19 < t 22) wirft weiterhin "nicht vorwärts".
 *   - Gegenprobe 2: am Throat begrenzte Verrundung (zT1 ≈ 0, zT2 < zApex) hat limited === true, atEnd === false.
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

describe("kanten.js & horn-math.js: Verrundung bis Profilende (atEnd, Ursache 2c)", () => {
  const eng = createGeometryEngine();
  const make = ov => {
    const q = { ...DESIGN_DEFAULTS, hornShape: "radial", crossShape: "rect", showWandstaerke: true, edgeOn: true, ...ov };
    return brepInput(exportDesign(q, eng(q).values));
  };

  it("alle 10 2c-Fälle (#1, #20 und 8 aus Seed 20270105) haben atEnd === true, zT2 === zApex und planen fehlerfrei", () => {
    const ids = [18, 51, 86, 96, 136, 138, 207, 217];
    const fromSample = sampleCases(ids);
    expect(fromSample.size).toBe(ids.length);

    const cases = [
      ["Sweep #1", make({ openingAngle: 123, L: 380, Lt: 87, hMouth: 128, curve: "hypex", showRaumecke: true, wandstaerke: 8, edgeR: 4, filletOn: true, filletR: 170, clothoidOn: true, clothoidLength: 90 })],
      ["Sweep #20", make({ openingAngle: 112, L: 326, Lt: 105, hMouth: 126, curve: "hypex", showRaumecke: true, wandstaerke: 27, edgeR: 20, filletOn: true, filletR: 183, arcOn: true, arcRadius: 88 })],
      ...ids.map(i => [`Seed i=${i}`, fromSample.get(i)]),
    ];

    for (const [label, d] of cases) {
      expect(d.fillet.limited, `${label}: limited`).toBe(true);
      expect(d.fillet.atEnd, `${label}: atEnd`).toBe(true);
      expect(d.fillet.zT2, `${label}: zT2 === zApex`).toBe(d.s.zApex);
      const p = edgePlan(d);
      expect(p.glatt, `${label}: glatt > 0`).toBeGreaterThan(0);
    }
  });

  it("Gegenprobe: i = 1 (echte Faltung Rf 19 < t 22) wirft weiterhin 'nicht vorwärts'", () => {
    const d = sampleCases([1]).get(1);
    expect(d.fillet.atEnd).toBe(false);
    expect(() => edgePlan(d)).toThrow(/nicht vorwärts/);
  });

  it("Gegenprobe: am Throat begrenzte Verrundung (zT1 ≈ 0) hat limited === true, aber atEnd === false", () => {
    const d = make({ openingAngle: 120, L: 500, Lt: 30, hMouth: 260, curve: "conical", wandstaerke: 10, edgeR: 5, filletOn: true, filletR: 5000 });
    expect(d.fillet.limited).toBe(true);
    expect(d.fillet.atEnd).toBe(false);
    expect(d.fillet.zT2).toBeLessThan(d.s.zApex);
  });
});
