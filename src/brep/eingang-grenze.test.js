/**
 * Schneller Formeltest (ohne OpenCascade) für die exakte Untergrenze von Übergangsbögen in horn-math.js (atThroat)
 * und deren Abfrage in formen.js (entrancePieces) — Behebung des Traktrix-Rests von 1,52e-6 mm.
 */
import { describe, it, expect } from "vitest";
import { createHornMath } from "../horn-math.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { DESIGN_DEFAULTS } from "../project.js";
import { entrancePieces } from "./formen.js";

const RT = 25.4, DW = 120, DH = 100;

describe("horn-math.js & formen.js: exakte Untergrenze am Throat (atThroat)", () => {
  it("Kreisbogen an der Untergrenze: tEnd === tTh, atThroat === true, kein Traktrix-Rest in entrancePieces", () => {
    const eng = createGeometryEngine();
    const q = {
      ...DESIGN_DEFAULTS,
      hornShape: "radial", crossShape: "rect",
      showWandstaerke: true, wandstaerke: 14, edgeOn: true, edgeR: 8,
      openingAngle: 129, L: 492, Lt: 66, hMouth: 171,
      curve: "exponential", showRaumecke: true, arcOn: true, arcRadius: 196,
    };
    const d = exportDesign(q, eng(q).values);
    expect(d.s.atThroat).toBe(true);
    expect(d.s.tEnd).toBe(d.s.tTh);
    expect(d.s.clothoid.start).toEqual([d.rt, 0]);
    const pcs = entrancePieces(d.s);
    expect(pcs.map(p => p.name)).toEqual(["übergang"]);
  });

  it("Klothoide an der Untergrenze: tEnd === tTh, atThroat === true, kein Traktrix-Rest in entrancePieces", () => {
    const m = createHornMath(120, { clothoid: 150 });
    const ltMin = m.minLtForClothoid(RT);
    const s = m.solveHorn(500, ltMin, RT, DW, DH);
    expect(s).not.toBeNull();
    expect(s.atThroat).toBe(true);
    expect(s.tEnd).toBe(s.tTh);
    expect(s.clothoid.start).toEqual([RT, 0]);
    const pcs = entrancePieces(s);
    expect(pcs.map(p => p.name)).toEqual(["übergang"]);
  });

  it("Gegenprobe: echt oberhalb der Untergrenze bleibt atThroat === false mit Traktrix-Stück", () => {
    for (const opts of [{ arc: 196 }, { clothoid: 150 }]) {
      const m = createHornMath(129, opts);
      const ltMin = m.minLtForClothoid(RT);
      const s = m.solveHorn(600, ltMin + 5, RT, DW, DH);
      expect(s).not.toBeNull();
      expect(s.atThroat).toBe(false);
      expect(s.tEnd).toBeLessThan(s.tTh);
      const pcs = entrancePieces(s);
      expect(pcs.map(p => p.name)).toEqual(["traktrix", "übergang"]);
      expect(pcs[0].length).toBeGreaterThan(1);
    }
  });

  it("Gegenprobe: unterhalb der Untergrenze liefert solveHorn null", () => {
    for (const opts of [{ arc: 196 }, { clothoid: 150 }]) {
      const m = createHornMath(129, opts);
      const ltMin = m.minLtForClothoid(RT);
      expect(m.solveHorn(600, ltMin - 1, RT, DW, DH)).toBeNull();
    }
  });
});
