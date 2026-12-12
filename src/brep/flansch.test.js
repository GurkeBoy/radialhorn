/**
 * Throat-Flansch aus den Formeln (Stufe "occ", flansch.js): alle Bauformen, mit und ohne Randrundung, zusammen mit dem Mundflansch, rund mit
 * gebohrten Löchern (beim Standard landen dort alle vier in der Schale). Je Fall: gültig, ein Körper, STEP zurückgelesen gleich, Prüfung
 * gegen die Formel dicht (formCheck: Wand wie in rund/quer/radial.test.js, in der Plattenzone nur die Innenseite und der Anschluss; Platte:
 * Seiten, Rand, Rundung, Bohrungen; Grenzen EPS_FORM bzw. die der Wandprüfung).
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildBody } from "./export.js";
import { formCheck } from "./pruefung.js";

const engine = createGeometryEngine();
const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, flangeOn: true, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

// je Fall eine frische OpenCascade-Instanz: der wasm-Speicher wächst trotz Freigabe weiter (quer.test.js)
async function built(d) {
  const kit = createKit(await initOC());
  const b = buildBody(kit, d), r = kit.report(b.body);
  expect(r.valid).toBe(true);
  expect(r.solids).toBe(1);
  const back = kit.report(kit.readStep(kit.stepText(kit.toCad(b.body), "t.step")));
  expect(back.valid).toBe(true);
  expect(back.solids).toBe(1);
  expect(Math.abs(back.volume / r.volume - 1)).toBeLessThanOrEqual(r.volumeError + back.volumeError);
  return { b, kit };
}

const CASES = [
  ["Radialhorn", {}],
  ["Radialhorn, Randrundung 4, Wand 60", { roundOn: true, roundR: 4, wandstaerke: 60 }],
  ["rund", { hornShape: "round" }],
  ["rund, Bohrungen gebohrt, Randrundung 6, Mundflansch", { hornShape: "round", flangeD: 220, holeCircle: 180, roundOn: true, roundR: 6, mouthFlangeOn: true }],
  ["oval", { hornShape: "oval" }],
  ["rechteckig, Randrundung 4", { hornShape: "box", roundOn: true, roundR: 4 }],
  ["rechteckig, Mundflansch", { hornShape: "box", mouthFlangeOn: true }],
];

describe("Throat-Flansch", () => {
  it.each(CASES)("%s", async (_, p) => {
    const d = design(p);
    expect(brepUncovered(d)).toEqual([]);
    expect(d.flange).toBeTruthy();
    const { b, kit } = await built(d), f = formCheck(kit, d, b, true);
    expect(f.over).toEqual([]);
    expect(f.r.platteStrahlen).toBeGreaterThan(0);
    expect(f.r.bohrungStrahlen).toBe(d.flange.centers.length);
  }, 600000);

  it("gebohrt wird nur, was die App bohrt (Fall rund, gebohrt)", () => {
    const d = design(CASES[3][1]);
    expect(d.flange.centers.length).toBeGreaterThan(0);
  });

  // Mutationsprobe: Platte mit Ø + 0,02 gebaut, gegen die richtige geprüft (gemessen 2026-12-12: Rand 1,0·10⁻², Rundung 7,1·10⁻³;
  // ebenso Dicke + 0,01 → Seiten 1,0·10⁻², Bohrung Ø + 0,02 → 1,0·10⁻², Randradius 4,01 → 4,1·10⁻³, fehlende Bohrung oder Platte wirft)
  it("Mutationsprobe: Ø + 0,02 wird erkannt", async () => {
    const d = design({ hornShape: "round", roundOn: true, roundR: 4 }), kit = createKit(await initOC());
    const b = buildBody(kit, { ...d, flange: { ...d.flange, diameter: d.flange.diameter + 0.02 } });
    expect(formCheck(kit, d, b, false).over.some(x => x.startsWith("rand"))).toBe(true);
  }, 120000);
});
