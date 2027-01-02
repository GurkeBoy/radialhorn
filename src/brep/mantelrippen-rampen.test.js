/**
 * Mantelrippen am runden Horn aus den Formeln (Stufe "occ"): Rampen in allen drei Formen, mit freien Enden, am Throat, an Flansch und Mund, an Zylindern.
 * Jeder Fall läuft durch den echten Export samt Formelprüfung (mantelrippen-helfer.js, checkCase).
 */
import { describe, it, expect } from "vitest";
import { checkCase, compare } from "./mantelrippen-helfer.js";

const ramps = (shape, start, end) => ({ wallRibLongRampShape: shape, wallRibLongRampStartOn: start > 0, wallRibLongRampStart: start || 20, wallRibLongRampEndOn: end > 0, wallRibLongRampEnd: end || 20 });
const one = { wallRibCrossCount: 1, wallRibCrossFrom: 145, wallRibCrossTo: 145, wallRibRingMode: "wave" };

describe("Mantelrippen am runden Horn: Rampen", () => {
  for (const shape of ["linear", "round", "ellipse"]) {
    it(`${shape}: freie Enden`, async () => { await checkCase({ ...one, ...ramps(shape, 45, 40), wallRibMantleLong: [{ angle: 0, from: 30, to: 260, mirror: "lr" }] }); }, 180_000);
    it(`${shape}: vom Throat bis zum Mund, ohne Flansche`, async () => { await checkCase({ ...one, ...ramps(shape, 30, 25) }); }, 180_000);
  }

  it("Kreisbogen kürzer als die Rippe hoch ist (Stufe), frei und am Mund", async () => {
    await checkCase({ ...one, ...ramps("round", 8, 8), wallRibMantleLong: [{ angle: 0, from: 40, to: 400, mirror: "lr" }] });
  }, 180_000);

  it("Ellipse an Throat- und Mundflansch, mit Zylindern", async () => {
    await checkCase({ roundL: 360, roundLt: 38, roundAngle: 71, wandstaerke: 8, clothoidOn: true, clothoidLength: 30, flangeOn: true, flangeT: 10, mouthFlangeOn: true, ...ramps("ellipse", 25, 23), wallRibRingMode: "plane", wallRibCrossCount: 2, wallRibCrossFrom: 141, wallRibCrossTo: 199,
      wallRibMantleLong: [{ angle: 90, from: 0, to: 500, mirror: "none" }], wallRibCrossBossOn: true, wallRibCrossBossAll: true, wallRibCrossBossD: 16, wallRibCrossBossH: 21, wallRibCrossBoreD: 7, wallRibCrossBoreDepth: 6 });
  }, 180_000);

  it("Gegenprobe: Rampe 0,1 mm länger", async () => {
    const base = { wallRibCrossOn: false, wallRibMantleLong: [{ angle: 0, from: 30, to: 260, mirror: "lr" }] };
    expect(await compare({ ...base, ...ramps("linear", 45, 0) }, { ...base, ...ramps("linear", 45.1, 0) })).toContainEqual(expect.stringMatching(/^mantelAbweichung/));
  }, 180_000);
});
