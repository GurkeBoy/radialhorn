/** Mantelrippen mit gerundetem Kopf, Kreuzungen mit Ringen auf der Wellenfront (Stufe "occ"): die Stoßkante der Rundungen ist vorgegeben (mantelrippen.js, roundNet). */
import { describe, it } from "vitest";
import { checkCase } from "./mantelrippen-helfer.js";

const CROSS = { wallRibThickness: 5, wallRibCrossEdgesLikeLong: true, wallRibCrossOn: true, wallRibCrossCount: 2, wallRibCrossFrom: 100, wallRibCrossTo: 200, wallRibRingMode: "wave" };

describe("Mantelrippen am runden Horn: Kreuzungen mit gerundetem Kopf", () => {
  it("Kopf 1,5", () => checkCase({ ...CROSS, wallRibLongHeadR: 1.5 }), 1_200_000);
  it("vollrund: die Scheitel berühren sich nur in einem Punkt", () => checkCase({ ...CROSS, wallRibLongHeadR: 2.5 }), 1_200_000);
});
