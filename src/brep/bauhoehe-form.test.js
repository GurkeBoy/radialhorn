/**
 * Bauhöhe gekippter Rippen auf der Rundung am runden Throat, nur die Formel (wandrippen-rundung.js, capSections; ohne OpenCascade): die geteilte
 * Oberseite ist überall die niedrigere von Rippe und Ebene, hinter der Kreuzung liegt ein einziges ebenes Stück, die Abschnitte schließen aneinander an.
 */
import { describe, it, expect } from "vitest";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { brepInput, brepUncovered } from "./export.js";
import { deckGeometry } from "./wandrippen.js";
import { rampAt } from "../rib-corner.js";
import { deckHeight, endFoot, rampAtCap, roundEnds } from "./wandrippen-rundung.js";

const engine = createGeometryEngine();
const design = p => {
  const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, wallRibsOn: true, wallRibCrossOn: true, wallRibCrossFrom: 30, wallRibCrossTo: 100, morphOn: true, morphLength: 200, wallRibNormal: true, wallRibCapOn: true, ...p };
  return brepInput(exportDesign(q, engine(q).values));
};
/** Oberkante der Querrippen auf dem Deckel: halbe Hornhöhe, Wand, Rippenhöhe. */
const FLUSH = 60.4;
const RAMPS = { wallRibCrossRampStartOn: true, wallRibCrossRampEndOn: true }, top = f => f.P.map((v, k) => v + f.h * f.N[k]);

describe("Bauhöhe in der Form der Rippenenden", () => {
  // unter FLUSH gekreuzt (auf der Rundung bzw. mit Rampe erst dahinter), 50 unter dem freien Ende, FLUSH bündig, 120 darüber
  for (const [name, p, caps] of [["stumpf", {}, [50, 58, FLUSH, 120]], ["Rampe gerade", RAMPS, [50, 58, FLUSH, 120]], ["Rampe Bogen bündig", { ...RAMPS, wallRibCrossRampFlush: true, wallRibCrossRampShape: "round" }, [50, 58, FLUSH, 120]]])
    it(name, () => {
      for (const cap of caps) {
        const d = design({ ...p, wallRibCap: cap }), G = deckGeometry(d), half = d.wallRibs.thickness / 2, ends = roundEnds(d, G);
        expect(brepUncovered(d), `Bauhöhe ${cap}`).toEqual([]);
        expect(ends).toHaveLength(4);
        for (const X of ends) for (const vq of [-half, 0.3 * half, half]) {
          const { secs } = X.capped;
          let before = null;
          for (const sc of secs) {
            for (const w of [0, 0.3, 0.7, 1]) {
              const f = endFoot(X, sc, w, vq);
              if (sc.flat) { expect(top(f)[1]).toBeCloseTo(cap, 9); continue; }
              const a = sc.from(vq), raw = endFoot(X, sc.of, a + (sc.to(vq) - a) * w, vq);
              expect(top(f)[1]).toBeCloseTo(Math.min(top(raw)[1], cap), 9);
            }
            const at0 = top(endFoot(X, sc, 0, vq));
            if (before) before.forEach((v, k) => expect(at0[k]).toBeCloseTo(v, 9));
            before = top(endFoot(X, sc, 1, vq));
          }
          // hinter der Kreuzung höchstens ein ebenes Stück, bis zum Deckelrand
          const flat = secs.filter(sc => sc.flat);
          expect(flat.length).toBeLessThanOrEqual(1);
          if (flat.length) { expect(secs.at(-1)).toBe(flat[0]); before.forEach((v, k) => { const f = X.at(1, vq); expect(v).toBeCloseTo(f.P[k] + (cap - f.P[1]) / f.N[1] * f.N[k], 9); }); }
          expect(X.capped.flat).toBe(cap < FLUSH);
        }
      }
    });
  // Oberseite in sich gefaltet: ihr Umlaufsinn um die Höhenrichtung wechselt. Die Formelprüfung am Körper sieht das nicht (sie vergleicht mit derselben
  // Formel). Q2 liegt über einer nach innen gekrümmten Außenkontur mit kleinerem Radius als die Rippenhöhe
  for (const [name, p] of [["stumpf", {}], ["Rampe gerade", RAMPS], ["Rampe Bogen bündig", { ...RAMPS, wallRibCrossRampFlush: true, wallRibCrossRampShape: "round" }]])
    it(`ohne Falte: ${name}`, () => {
      for (const cap of [58, 120]) {
        const d = design({ ...p, wallRibCap: cap }), G = deckGeometry(d), half = d.wallRibs.thickness / 2;
        for (const X of roundEnds(d, G)) for (const [m, sc] of X.capped.secs.entries()) {
          const N = 20, P = (i, j) => top(endFoot(X, sc, i / N, half * (2 * j / N - 1))), signs = new Set();
          for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
            const a = P(i, j), u = P(i + 1, j).map((v, k) => v - a[k]), w = P(i, j + 1).map((v, k) => v - a[k]), n = endFoot(X, sc, (i + 0.5) / N, 0).N;
            signs.add(Math.sign((u[1] * w[2] - u[2] * w[1]) * n[0] + (u[2] * w[0] - u[0] * w[2]) * n[1] + (u[0] * w[1] - u[1] * w[0]) * n[2]));
          }
          expect(signs.size, `Bauhöhe ${cap}, ${X.rib.id}, Abschnitt ${m}`).toBe(1);
        }
      }
    });
  it("Bauhöhe unter dem Deckel: nicht abgedeckt", () => expect(brepUncovered(design({ wallRibCap: 45 }))).toEqual(["ribs"]));
});

// Bauhöhe 55 mit geraden Rampen kreuzte die Rampe 0,05 mm neben dem Deckelrand der Rundung: Kante von 0,07 mm (2026-12-26)
describe("Rampe trifft die Bauhöhe nahe am Deckelrand der Rundung", () => {
  const at = (ramp, hc, H) => { let lo = 0, hi = ramp.length; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; H * rampAt(ramp, m, H) < hc ? (lo = m) : (hi = m); } return lo; };
  for (const shape of ["linear", "ellipse", "round"]) it(shape, () => {
    const rv = 16.7, a = 18.7, H = 15, ramp = { length: 20, shape };
    for (const flush of [true, false]) {
      const before = flush ? a : deckHeight({ rv, H, ramp: { length: 100, shape: "linear" }, flush, a }).before, hAt = H * rampAt(ramp, before, H);
      for (const d of [-0.4, -0.05, 0, 0.05, 0.4]) {
        const hc = H * rampAt(ramp, before + d, H), out = rampAtCap(hc, { rv, H, ramp, flush, a });
        expect(Math.abs(at(out, hc, H) - before)).toBeCloseTo(0.5, 5);
        expect(Math.abs(out.length - ramp.length)).toBeLessThan(1.2);
      }
      for (const hc of [hAt - 3, H + 1, -1, Infinity]) expect(rampAtCap(hc, { rv, H, ramp, flush, a })).toBe(ramp);   // sonst bleibt sie, wie eingestellt
    }
  });
});
