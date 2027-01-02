/**
 * OCC-Test für Ursache 2c (PATCH-61-nicht-vorwaerts):
 *   - Sweep #1 (Kreisbogen-Verrundung bis Profilende, Klothoide) durch brepStep
 *   - Seed i = 86 (Klothoiden-Verrundung bis Profilende) durch brepStep
 *   - Gegenprobe: scharfer Körper (#1 mit edgeR = 0) fällt in den Kantenstrahlen auf
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { hasTraktrix } from "../horn-math.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, brepStep, buildBody } from "./export.js";
import { radialEdgeCheck } from "./pruefung.js";

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleCase(targetIdx) {
  const eng = createGeometryEngine(), rGen = rng(20270105);
  const pick = arr => arr[Math.floor(rGen() * arr.length)], unif = (lo, hi) => lo + rGen() * (hi - lo);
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
    if (i === targetIdx) return d;
  }
  throw new Error(`Fall i=${targetIdx} nicht gefunden`);
}

describe("gerundete Kanten – Ursache 2c (atEnd) durch brepStep", () => {
  const eng = createGeometryEngine();
  const sweep1 = () => {
    const q = {
      ...DESIGN_DEFAULTS, hornShape: "radial", crossShape: "rect", showWandstaerke: true, edgeOn: true,
      openingAngle: 123, L: 380, Lt: 87, hMouth: 128, curve: "hypex", showRaumecke: true,
      wandstaerke: 8, edgeR: 4, filletOn: true, filletR: 170, clothoidOn: true, clothoidLength: 90,
    };
    return brepInput(exportDesign(q, eng(q).values));
  };

  it("Sweep #1 (Kreisbogen-Verrundung bis Profilende) durch brepStep", async () => {
    const d = sweep1();
    expect(d.fillet.atEnd).toBe(true);
    expect(brepUncovered(d)).toEqual([]);
    const res = await brepStep(() => initOC(), d, "2c-sweep1.step");
    expect(res.volume).toBeGreaterThan(0);

    const kit = createKit(await initOC());
    const rep = kit.report(kit.readStep(res.step));
    expect(rep.valid).toBe(true);
    expect(rep.solids).toBe(1);
  }, 1800000);

  it("Seed i = 86 (Klothoiden-Verrundung bis Profilende) durch brepStep", async () => {
    const d = sampleCase(86);
    expect(d.fillet.atEnd).toBe(true);
    expect(brepUncovered(d)).toEqual([]);
    const res = await brepStep(() => initOC(), d, "2c-i86.step");
    expect(res.volume).toBeGreaterThan(0);

    const kit = createKit(await initOC());
    const rep = kit.report(kit.readStep(res.step));
    expect(rep.valid).toBe(true);
    expect(rep.solids).toBe(1);
  }, 1800000);

  it("Gegenprobe: scharfer Körper (#1 mit edgeR = 0) fällt in den Kantenstrahlen auf", async () => {
    const d = sweep1(), kit = createKit(await initOC());
    expect(radialEdgeCheck(kit, d, buildBody(kit, { ...d, edgeR: 0 }).body, false).kante).toBeGreaterThan(1);
  }, 300000);
});
