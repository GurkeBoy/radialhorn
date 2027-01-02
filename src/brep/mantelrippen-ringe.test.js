/**
 * Mantelrippen am runden Horn aus den Formeln (Stufe "occ"): Ringe (Wellenfront, eben) und Zylinder an Kreuzungen, auch an dünner und dicker Wand.
 * Jeder Fall läuft durch den echten Export samt Formelprüfung (mantelrippen-helfer.js, checkCase).
 */
import { describe, it, expect } from "vitest";
import { checkCase, compare } from "./mantelrippen-helfer.js";

const four = [{ angle: 0, from: 0, to: 400, mirror: "lr" }, { angle: 90, from: 0, to: 400, mirror: "tb" }], bosses = { wallRibCrossBossOn: true, wallRibCrossBossAll: true, wallRibCrossBossD: 16, wallRibCrossBossH: 20, wallRibCrossBoreD: 6, wallRibCrossBoreDepth: 12 };

describe("Mantelrippen am runden Horn: Ringe und Zylinder", () => {
  for (const mode of ["wave", "plane"]) it(`Ringe allein (${mode})`, async () => {
    await checkCase({ wallRibLongOn: false, wallRibCrossCount: 2, wallRibCrossFrom: 80, wallRibCrossTo: 180, wallRibRingMode: mode });
  }, 180_000);

  it("ebene Ringe an dünner, flacher Wand ragen nicht in den Luftkanal", async () => {
    await checkCase({ wandstaerke: 3, roundAngle: 110, wallRibLongOn: false, wallRibThickness: 8, wallRibCrossCount: 2, wallRibCrossFrom: 120, wallRibCrossTo: 250, wallRibRingMode: "plane" });
  }, 180_000);

  it("ebene Ringe zwischen Throat- und Mundflansch", async () => {
    await checkCase({ wallRibMantleLong: four, wallRibCrossCount: 2, wallRibCrossFrom: 100, wallRibCrossTo: 200, wallRibRingMode: "plane", flangeOn: true, mouthFlangeOn: true });
  }, 180_000);

  it("Ring genau auf der Fläche des Throat-Flanschs", async () => {
    await checkCase({ flangeOn: true, flangeT: 10, wallRibThickness: 10, wallRibHeight: 14, wallRibMantleLong: [{ angle: 45, from: 0, to: 400, mirror: "both" }], wallRibCrossCount: 2, wallRibCrossFrom: 15, wallRibCrossTo: 160, wallRibRingMode: "plane" });
  }, 180_000);

  it("Kreisbogen, gekippte Mundstirn, Wand 30 mm", async () => {
    await checkCase({ roundL: 320, roundLt: 80, roundAngle: 100, wandstaerke: 30, arcOn: true, arcRadius: 60, rimMode: "angle", rimAngle: 20, wallRibThickness: 5, wallRibMantleLong: [{ angle: 90, from: 0, to: 400, mirror: "tb" }], wallRibCrossCount: 1, wallRibCrossFrom: 140, wallRibCrossTo: 140, wallRibRingMode: "plane" });
  }, 180_000);

  it("Zylinder mit Bohrung, höher als die Rippen", async () => {
    await checkCase({ ...bosses, wallRibMantleLong: four, wallRibCrossCount: 2, wallRibCrossFrom: 100, wallRibCrossTo: 200, wallRibRingMode: "wave" });
  }, 180_000);

  it("Zylinder niedriger als die Rippen: sie enden mit seiner Oberseite", async () => {
    await checkCase({ ...bosses, wallRibCrossBossH: 9, wallRibCrossCount: 1, wallRibCrossFrom: 150, wallRibCrossTo: 150, wallRibRingMode: "plane" });
  }, 180_000);

  it("Gegenprobe: ein Zylinder fehlt", async () => {
    const base = { ...bosses, wallRibCrossCount: 1, wallRibCrossFrom: 140, wallRibCrossTo: 140, wallRibRingMode: "wave" };
    expect(await compare(base, { ...base, wallRibCrossBossOn: false })).toContainEqual(expect.stringMatching(/^mantelFalsch/));
  }, 180_000);
});
