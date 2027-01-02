/** Mantelrippen, Kreuzungen von Längsrippen und Ringen mit verschiedenen Kopfradien (Stufe "occ"): Stoßkante auf gleicher Höhe vorgegeben (mantelrippen.js, roundNet). */
import { describe, it } from "vitest";
import { checkCase } from "./mantelrippen-helfer.js";

const CROSS = { wallRibThickness: 5, wallRibCrossEdgesLikeLong: false, wallRibCrossOn: true, wallRibCrossCount: 1, wallRibCrossFrom: 140, wallRibCrossTo: 140, wallRibRingMode: "wave" };

describe("Mantelrippen am runden Horn: Kreuzungen mit verschiedenen Kopfradien", () => {
  it("Ring vollrund, Längsrippe 1,5", () => checkCase({ ...CROSS, wallRibLongHeadR: 1.5, wallRibCrossHeadR: 2.5 }), 1_200_000);
  it("Ring scharf, Längsrippe vollrund", () => checkCase({ ...CROSS, wallRibLongHeadR: 2.5, wallRibCrossHeadR: 0 }), 1_200_000);
  it("Ring 1,5, Längsrippe scharf", () => checkCase({ ...CROSS, wallRibLongHeadR: 0, wallRibCrossHeadR: 1.5 }), 1_200_000);
});
