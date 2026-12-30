// Teilung der Seitenquerrippen an kreuzenden Längsrippen (fits, wandrippen-rundung.js): kein Abschnitt überschlägt sich, auch nicht am Rand der Rippe
import { describe, expect, it } from "vitest";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { brepInput } from "./export.js";
import { deckGeometry } from "./wandrippen.js";
import { roundEnds, roundSides } from "./wandrippen-rundung.js";

const BASE = {
  ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, wallRibsOn: true, wallRibCrossOn: true, morphOn: true,
  wallRibFlankLongOn: true, wallRibFlankCrossOn: true, wallRibFlankCrossRampStartOn: true, wallRibFlankCrossRampEndOn: true,
};
// Rampe endet schräg über die Rippendicke dicht neben der Längsrippe: bis 2026-12-30 kreuzten sich Teilung und Rampenende, der Bau scheiterte nach Minuten
const CASES = {
  "eigene Seitenrippen": { morphLength: 170, wandstaerke: 16, wallRibThickness: 5, wallRibHeight: 11, wallRibNormal: true, wallRibCrossFrom: 45, wallRibCrossTo: 156, wallRibCrossCount: 2, wallRibFlankLongCount: 2,
    wallRibFlankCrossMode: "own", hMouth: 230, wallRibCrossRampStartOn: true, wallRibCrossRampEndOn: true, wallRibCrossRampStart: 20, wallRibCrossRampEnd: 35, wallRibFlankCrossRampStart: 23, wallRibFlankCrossRampEnd: 24, wallRibLongOn: false },
  "mit den Deckelrippen": { morphLength: 130, wandstaerke: 16, wallRibThickness: 6, wallRibHeight: 21, wallRibNormal: true, wallRibCrossFrom: 20, wallRibCrossTo: 196, wallRibCrossCount: 2, wallRibFlankLongCount: 1,
    wallRibFlankCrossMode: "deck", hMouth: 180, wallRibFlankCrossRampStart: 13, wallRibFlankCrossRampEnd: 51 },
};

// In der Mitte der Rippe liegen zwischen beiden Rampen noch 0,65 mm, an ihrem Rand überlappen sie um 1,26 mm
const MEETING = { morphLength: 185, wandstaerke: 12, wallRibThickness: 7, wallRibHeight: 22, wallRibNormal: true, wallRibCrossFrom: 44, wallRibCrossTo: 191, wallRibCrossCount: 2,
  wallRibFlankLongCount: 4, wallRibFlankCrossMode: "own", hMouth: 290, wallRibFlankCrossRampStart: 23, wallRibFlankCrossRampEnd: 56, wallRibLongOn: false };

const sidesOf = p => { const q = { ...BASE, ...p }, d = brepInput(exportDesign(q, createGeometryEngine()(q).values)), G = deckGeometry(d); return { d, sides: () => roundSides(d, G, roundEnds(d, G)) }; };

describe("Teilung der Seitenquerrippen", () => {
  it.each(Object.entries(CASES))("%s: jeder Abschnitt hat über die ganze Dicke eine Länge", (_, p) => {
    const { d, sides } = sidesOf(p), half = d.wallRibs.thickness / 2, secs = sides().own.flatMap(o => o.secs).filter(sc => sc.y);
    expect(secs.length).toBeGreaterThan(0);
    for (const sc of secs) for (const vq of [-half, 0, half]) expect(sc.y(1, vq) - sc.y(0, vq), `quer ${vq}, ab y ${sc.y(0, vq).toFixed(2)}`).toBeGreaterThan(0);
  });

  it("Rampen, die sich nur am Rand der Rippe treffen: sofort nicht abgedeckt", () => expect(sidesOf(MEETING).sides).toThrow("Rampen treffen sich"));
});
