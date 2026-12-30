/**
 * Rampe, die dicht am Deckelrand der Rundung endet (runder Throat), nur die Formel (wandrippen-rundung.js, rampSeam; ohne OpenCascade): kein schmaler
 * Streifen zwischen Rampenende und Deckelrand, die Rampe behält ihre Länge. Bis 2026-12-27 blieben 0,05 bis 0,09 mm (20 mm Rampe, Querrippe bei z 80).
 */
import { describe, it, expect } from "vitest";
import { deckGeometry } from "./wandrippen.js";
import { deckSection, endFoot, roundEnds } from "./wandrippen-rundung.js";
import { CASES, design } from "./wandrippen-helfer.js";

const ALONE = { wallRibFlankCrossOn: false, wallRibFlankLongOn: false, wallRibFlankBossOn: false }, top = f => f.P.map((v, k) => v + f.h * f.N[k]), dist = (p, q) => Math.hypot(...p.map((v, k) => v - q[k]));

describe("Rampe endet dicht am Deckelrand der Rundung", () => {
  // Rampe knapp vor bzw. hinter dem Deckelrand der Querrippe Q2 (dessen Lage aus demselben Entwurf, bis 2026-12-28 fest bei 20,08 mm)
  for (const [name, p] of [["mit der Seitenrippe durchgehend", {}], ["nur auf dem Deckel", ALONE], ["nur auf dem Deckel, Bogen", { ...ALONE, wallRibCrossRampShape: "round" }], ["gekippt", { wallRibNormal: true, wallRibCrossBossOn: false, wallRibFlankBossOn: false }]])
    for (const off of [-0.08, 0.22]) it(`${name}, Rampe endet ${off} mm neben dem Deckelrand`, () => {
      const at = l => design({ ...CASES["Rund: durchgehend, Zylinder"], ...p, wallRibCrossRampStart: l, wallRibCrossRampEnd: l }), d0 = at(10), length = roundEnds(d0, deckGeometry(d0)).find(X => X.rib.id === "Q2").s1(0) + off;
      const d = at(length), G = deckGeometry(d), half = d.wallRibs.thickness / 2, ends = roundEnds(d, G);
      expect(ends.map(X => [X.rib.id, !!X.lean])).toEqual([["Q1", false], ["Q1", false], ["Q2", true], ["Q2", true]]);   // Q1: 3 mm vor dem Rand
      for (const X of ends.filter(X => X.lean)) for (const vq of [-half, 0, half]) {
        const { secs, point, start, footAt, seam } = X.lean, last = secs.at(-1), on = deckSection(G, X), P = [0, 1].map(w => top(endFoot(X, last, w, vq)));
        expect(dist(...P)).toBeGreaterThan(0.5);
        expect(X.joint - seam(vq)).toBeGreaterThan(0.5);
        expect(dist(point(1, footAt(vq), vq), X.at(1, vq).P)).toBeLessThan(1e-3);   // unten auf dem Deckelrand, …
        expect(dist(point(1, 1, vq), P[1])).toBeLessThan(1e-9);                     // … oben auf dem Ende der Rampe
        for (const f of [0, 0.3, 0.7, 1]) expect(dist(on.point(start(f, vq), f, vq), point(1, f, vq))).toBeLessThan(1e-9);
        // dahinter die volle Höhe über dem Deckel; Regressionsgrenze: bis zum Deckelrand folgt die Oberseite noch der Rundung (0,3² / 2 · 20 mm)
        for (const w of [0, 0.3, 0.7, 1]) expect(Math.abs(on.deck(w, vq).h - X.lean.H)).toBeLessThan(0.0025);
        // Länge entlang der Rippe ab der Ebene der Seitenwand, am fertigen Punkt nachgemessen. Regressionsgrenze: gemessen bis 0,066 mm; ohne
        // schräge Naht sind es bei 16 bis 20 mm Länge bis 0,16 mm (der Schnitt der Rundung entlang der Rippe ist als Ellipse gerechnet)
        if (vq === 0) { const a = X.at(0, 0).P; expect(Math.abs(Math.hypot(P[1][0] - a[0], P[1][2] - a[2]) - length)).toBeLessThan(0.1); }
      }
    });
});
