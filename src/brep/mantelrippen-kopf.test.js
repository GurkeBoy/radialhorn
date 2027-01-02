/**
 * Mantelrippen mit gerundetem Kopf (Stufe "occ"): Enden, Rampen, Flansche, Kreuzungen mit Ringen, Gegenprobe der Prüfung.
 * Jeder Fall läuft durch den echten Export samt Formelprüfung (mantelrippen-helfer.js, checkCase).
 */
import { describe, it, expect } from "vitest";
import { checkCase, compare } from "./mantelrippen-helfer.js";

const HEAD = { wallRibThickness: 5, wallRibLongHeadR: 1.5, wallRibCrossEdgesLikeLong: true, wallRibCrossOn: false }, FULL = { ...HEAD, wallRibLongHeadR: 2.5 };
const FREE = { wallRibMantleLong: [{ angle: 0, from: 40, to: 250, mirror: "lr" }] }, rings = mode => ({ wallRibCrossOn: true, wallRibCrossCount: 2, wallRibCrossFrom: 100, wallRibCrossTo: 200, wallRibRingMode: mode });
const ramps = shape => ({ ...FREE, wallRibLongRampStartOn: true, wallRibLongRampStart: 40, wallRibLongRampEndOn: true, wallRibLongRampEnd: 40, wallRibLongRampShape: shape });

describe("Mantelrippen am runden Horn: gerundeter Kopf", () => {
  it("Längsrippen an Throat-Flansch und Mundflansch", () => checkCase({ ...HEAD, flangeOn: true, mouthFlangeOn: true }), 240_000);
  it("freie Enden, vollrund", () => checkCase({ ...FULL, ...FREE }), 240_000);
  it("gerade Rampen, vollrund", () => checkCase({ ...FULL, ...ramps("linear") }), 240_000);
  it("runde Rampen", () => checkCase({ ...HEAD, ...ramps("round") }), 240_000);
  it("elliptische Rampen", () => checkCase({ ...HEAD, ...ramps("ellipse") }), 240_000);
  it("ebene Ringe, vollrund", () => checkCase({ ...FULL, ...rings("plane") }), 240_000);
  it("Ring auf der Wellenfront ohne Längsrippe", () => checkCase({ ...HEAD, ...rings("wave"), wallRibLongOn: false, wallRibCrossHeadR: 1.5 }), 240_000);

  // Alle Schnitte sind da, nur verschoben: bei 45° auf der Rundung um (√2 − 1) · 0,1 = 0,041 mm
  it("Gegenprobe: Kopfradius um 0,1 mm zu klein", async () => {
    expect(await compare({ ...HEAD, ...FREE }, { ...HEAD, ...FREE, wallRibLongHeadR: 1.4 })).toEqual([expect.stringMatching(/^mantelAbweichung 4\.1e-2/)]);
  }, 240_000);
});
