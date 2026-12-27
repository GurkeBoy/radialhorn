/**
 * Wer baut welche Seiten-Querrippe am runden Throat (ohne OpenCascade, schnelle Stufe)? Rechte und linke Hornseite je genau einmal: als eigener
 * Körper (roundSides, gespiegelt) oder mit der Deckelrippe durchgehend (roundEnds, Beginn und Ende). Der Fehler vom 2026-12-24 (Deckelrippe
 * mit Zylindern in Stücken: eine Hälfte ohne Rippe) fiel sonst erst am fertigen Körper auf.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { CASES, design } from "./wandrippen-helfer.js";
import { deckGeometry, wallRibsCovered } from "./wandrippen.js";
import { ribsAtBosses } from "./zylinder.js";
import { roundEnds, roundSides } from "./wandrippen-rundung.js";

const names = Object.keys(CASES).filter(n => n.startsWith("Rund:") && (CASES[n].wallRibFlankCrossOn || CASES[n].wallRibConnectOn));

describe("Seiten-Querrippen auf der Rundung: jede Seite genau einmal", () => {
  it("es gibt Fälle dafür", () => expect(names.length).toBeGreaterThan(4));
  it.each(names)("%s", name => {
    const d0 = design(CASES[name]), G = deckGeometry(d0), d = ribsAtBosses(d0, G), ends = roundEnds(d, G), { own, skip } = roundSides(d, G, ends);
    expect(skip.size).toBeGreaterThan(0);
    for (const id of skip) {
      const alone = own.filter(X => X.c.id === id).length, joined = ends.filter(X => X.joined === id).map(X => X.side).sort();
      expect([id, alone, joined]).toEqual(alone ? [id, 1, []] : [id, 0, [0, 1]]);
    }
  });
});

describe("Seitenlängsrippen am runden Throat", () => {
  // die ebene Seite endet am Throat 20,0 mm über der Mitte; Oberkante der äußeren Rippe bei zweien 17,1, bei dreien 24,7 mm: ab dreien folgt sie der Rundung
  it.each([[1, true], [2, true], [3, true], [4, true], [5, true]])("%i Rippen: aus den Formeln %s", (count, covered) =>
    expect(wallRibsCovered(design({ ...CASES["Rund: zwei Seitenlängsrippen, eigene Querrippen"], wallRibFlankLongCount: count, wallRibFlankCrossOn: false }))).toBe(covered));
});

describe("Fälle der Wandrippen", () => {
  it("jeder Fall steht in genau einer Testdatei (nach dem Aufteilen geht keiner verloren)", () => {
    const dir = new URL("./", import.meta.url), used = {};
    for (const f of readdirSync(dir).filter(n => /^wandrippen-.*\.test\.js$/.test(n))) {
      const text = readFileSync(new URL(f, dir), "utf8");
      for (const [, list] of text.matchAll(/itCases\(\[([^\]]*)\]/g)) for (const [, n] of list.matchAll(/"([^"]+)"/g)) (used[n] ??= []).push(f);
      for (const [, start] of text.matchAll(/itCases\(Object\.keys\(CASES\)\.filter\(n => n\.startsWith\("([^"]+)"\)/g)) for (const n of Object.keys(CASES)) if (n.startsWith(start)) (used[n] ??= []).push(f);
    }
    expect(Object.keys(used).sort()).toEqual(Object.keys(CASES).sort());
    expect(Object.entries(used).filter(([, l]) => l.length > 1)).toEqual([]);
  });
});
