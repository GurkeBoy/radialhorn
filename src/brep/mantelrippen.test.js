/**
 * Mantelrippen am runden Horn aus den Formeln (Stufe "occ"): Abdeckung, Längsrippen an Throat, Mund, Flanschen und mit freien Enden, Gegenproben der Prüfung.
 * Jeder Fall läuft durch den echten Export samt Formelprüfung (mantelrippen-helfer.js, checkCase).
 */
import { describe, it, expect } from "vitest";
import { brepUncovered, buildBody } from "./export.js";
import { mantleRibsCovered, withMantleRibs } from "./mantelrippen.js";
import { checkCase, compare, faceAtPoint, fresh, makeDesign } from "./mantelrippen-helfer.js";
import { envelope, planCurve } from "./pruefung.js";

const four = [{ angle: 0, from: 0, to: 400, mirror: "lr" }, { angle: 90, from: 0, to: 400, mirror: "tb" }], rings = { wallRibCrossCount: 2, wallRibCrossFrom: 100, wallRibCrossTo: 200 };

describe("Mantelrippen am runden Horn: Längsrippen", () => {
  it("abgedeckt: scharfkantig oder mit Kopfrundung, mit Rampen und Zylindern, nicht mit Kehle", () => {
    expect(brepUncovered(makeDesign({}))).toEqual([]);
    expect(brepUncovered(makeDesign({ wallRibLongRampStartOn: true, wallRibLongRampStart: 20, wallRibLongRampThrough: true, wallRibCrossBossOn: true, wallRibCrossBossAll: true }))).toEqual([]);
    expect(mantleRibsCovered(makeDesign({ wallRibLongHeadR: 1 }))).toBe(true);
    // gerundeter Kopf: Fuß der Rampe nicht genau am Wandende; ein Kreisbogen trifft die Wand dahinter bzw. endet mit Stufe
    const ramp = (shape, from) => makeDesign({ wallRibLongHeadR: 1, wallRibMantleLong: [{ angle: 0, from, to: 200, mirror: "lr" }], wallRibLongRampStartOn: true, wallRibLongRampStart: 40, wallRibLongRampShape: shape });
    expect(["linear", "ellipse", "round"].map(shape => mantleRibsCovered(ramp(shape, 0)))).toEqual([false, false, true]);
    expect(["linear", "ellipse", "round"].map(shape => mantleRibsCovered(ramp(shape, 40)))).toEqual([true, true, true]);
    // … ein Kreisbogen kürzer als die Rippe hoch ist, am freien Ende zum Mund hin (stepAtFreeEnd)
    const step = (end, to) => makeDesign({ wallRibLongHeadR: 1, wallRibMantleLong: [{ angle: 0, from: 40, to, mirror: "lr" }], wallRibLongRampEndOn: true, wallRibLongRampEnd: end, wallRibLongRampShape: "round" });
    expect([step(9, 200), step(40, 200), step(9, 400)].map(mantleRibsCovered)).toEqual([false, true, true]);
    expect(mantleRibsCovered(makeDesign({ wallRibLongRootR: 1 }))).toBe(false);
    expect(mantleRibsCovered(makeDesign({ wallRibCrossEdgesLikeLong: false, wallRibCrossRootR: 2 }))).toBe(false);
  });

  it("mit Ringen auf der Wellenfront: an der Kreuzung eine gemeinsame Oberseite", async () => {
    const { d, kit, body } = await checkCase({ ...rings, wallRibMantleLong: four, wallRibRingMode: "wave" });
    const pts = planCurve(d.s, d.rt, 2 * (d.wall + 15)).pts, outer = envelope(pts, d.wall), top = envelope(pts, d.wall + 15);
    const k = (outer(100.05) - outer(99.95)) / 0.1, zTop = 100 - 15 * k / Math.hypot(1, k);   // Oberkante des Rings mit dem Fuß bei z 100
    const at = (phi, z) => faceAtPoint(kit, body, [top(z) * Math.cos(phi), top(z) * Math.sin(phi), z]), faces = [at(0, zTop), at(0, zTop + 20), at(0.15, zTop)];
    for (const x of faces) { expect(x.dist).toBeLessThan(1e-3); expect(x.face.IsSame(faces[0].face)).toBe(true); }
  }, 180_000);

  it("freie Enden auf der Wand", async () => {
    await checkCase({ wallRibCrossOn: false, wallRibMantleLong: [{ angle: 45, from: 50, to: 200, mirror: "both" }] });
  }, 180_000);

  it("Klothoide, Wand 3 mm", async () => {
    await checkCase({ ...rings, roundL: 280, roundLt: 70, roundAngle: 80, wandstaerke: 3, clothoidOn: true, clothoidLength: 40, rimMode: "plane", wallRibThickness: 3, wallRibHeight: 10, wallRibRingMode: "wave" });
  }, 180_000);

  it("viele Längsrippen, die am Throat ineinanderlaufen", async () => {
    await checkCase({ roundL: 240, roundLt: 50, roundAngle: 80, wandstaerke: 8, wallRibCrossOn: false, wallRibThickness: 12, wallRibHeight: 12,
      wallRibMantleLong: Array.from({ length: 12 }, (_, i) => ({ angle: i * 30, from: 0, to: 400, mirror: "none" })) });
  }, 180_000);

  it("neben Stützrippen am Throat-Flansch", async () => {
    await checkCase({ flangeOn: true, flangeT: 10, ribsOn: true, ribThickness: 4, ribLength: 30, wallRibMantleLong: four, wallRibCrossCount: 1, wallRibCrossFrom: 140, wallRibCrossTo: 140, wallRibRingMode: "wave" });
  }, 180_000);

  it("Gegenprobe: Rippe um 0,02 mm zu hoch", async () => {
    expect(await compare({ wallRibCrossOn: false }, { wallRibCrossOn: false, wallRibHeight: 15.02 })).toEqual([expect.stringMatching(/^mantelAbweichung/), expect.stringMatching(/^mantelFalsch/)]);
  }, 180_000);

  it("Gegenprobe: eine Längsrippe fehlt", async () => {
    expect(await compare({ wallRibCrossOn: false, wallRibMantleLong: four }, { wallRibCrossOn: false })).toContainEqual(expect.stringMatching(/^mantelFalsch/));
  }, 180_000);

  it("Gegenprobe: Rippe im Luftkanal", async () => {
    const d = makeDesign({ wallRibLongOn: false, wallRibCrossCount: 1, wallRibCrossFrom: 140, wallRibCrossTo: 140, wallRibRingMode: "plane" }), kit = await fresh(), plain = buildBody(kit, makeDesign({ wallRibsOn: false }));
    expect(() => withMantleRibs(kit, d, plain.body, plain.meridian, plain.air(), { embed: d.wall + 2 })).toThrow(/Luftkanal/);
  }, 180_000);
});
