/**
 * Bauhöhe gekippter Rippen auf der Rundung am runden Throat, nur die Formel (wandrippen-rundung.js, capSections; ohne OpenCascade): die geteilte
 * Oberseite ist überall die niedrigere von Rippe und Ebene, hinter der Kreuzung liegt ein einziges ebenes Stück, die Abschnitte schließen aneinander an.
 */
import { describe, it, expect } from "vitest";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { brepInput, brepUncovered } from "./export.js";
import { EPS_FORM } from "./formen.js";
import { deckGeometry } from "./wandrippen.js";
import { deckSection, endFoot, roundEnds } from "./wandrippen-rundung.js";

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
  for (const [name, p, caps] of [["stumpf", {}, [50, 58, FLUSH, 120]], ["Rampe gerade", RAMPS, [50, 58, FLUSH, 120]], ["Rampe Bogen bündig", { ...RAMPS, wallRibCrossRampFlush: true, wallRibCrossRampShape: "round" }, [50, 58, FLUSH, 120]]]) {
    let ohne = null;   // ohne Bauhöhe, für alle Bauhöhen dieselbe
    const uncapped = () => { if (!ohne) { const d0 = design({ ...p, wallRibCapOn: false }), G0 = deckGeometry(d0); ohne = { G0, free: roundEnds(d0, G0) }; } return ohne; };
    // je Bauhöhe ein eigener Test: alle vier zusammen brauchen auf einem ausgelasteten Rechner über eine Minute
    for (const cap of caps) it(`${name}, Bauhöhe ${cap}`, () => {
      const { G0, free } = uncapped();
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
        // eben hinter der Kreuzung, wenn die Rippe am Stoß höher wäre (Q2 steht schon auf der ausgerundeten Kehle: etwas über FLUSH)
        const F = free.find(o => o.rib.id === X.rib.id && o.side === X.side), rim = Math.max(...[-half, 0, half].map(q => top(deckSection(G0, F).deck(1, q))[1]));
        expect(X.capped.flat).toBe(cap < rim - EPS_FORM);
      }
    });
  }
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

// Bauhöhe 55 mit geraden Rampen kreuzte die Rampe 0,05 mm neben dem Deckelrand der Rundung: Kante von 0,07 mm (2026-12-26). Die Naht dort gehört
// nicht zur Form: sie rückt auf die Kreuzung, die Rampe bleibt, wie eingestellt
describe("Rampe trifft die Bauhöhe nahe am Deckelrand der Rundung", () => {
  // Bauhöhe knapp unter und über der Rampe von Q2 am Deckelrand: Kreuzung vor bzw. hinter dem Rand. Die Höhe dort kommt aus dem Horn ohne Bauhöhe
  // (Lage der Rippe und Form der Wand dürfen sich ändern, ohne dass der Fall verloren geht)
  for (const [name, p, off] of [["senkrecht", { wallRibNormal: false }, 0.1], ["gekippt", {}, 0.1], ["senkrecht bündig", { wallRibNormal: false, wallRibCrossRampFlush: true }, 0.2]])
    [-off, off].forEach((dh, beyond) => it(`${name}, Bauhöhe ${dh} mm neben der Rampe am Deckelrand`, () => {
      const q = { ...RAMPS, ...p, wallRibLongOn: false }, free = design({ ...q, wallRibCapOn: false }), X0 = roundEnds(free, deckGeometry(free)).find(X => X.rib.id === "Q2");
      const cap = top(endFoot(X0, X0.secs.at(-1), 1, 0))[1] + dh, d = design({ ...q, wallRibCap: cap }), G = deckGeometry(d), half = d.wallRibs.thickness / 2;
      expect(brepUncovered(d)).toEqual([]);
      const mine = roundEnds(d, G).filter(X => X.rib.id === "Q2");
      expect(mine).toHaveLength(2);
      for (const X of mine) for (const vq of [-half, 0, half]) {
        const { secs, seam } = X.capped, end = secs.at(-1), P = [0, 0.02, 0.5, 1].map(x => top(endFoot(X, end, x, vq)));
        expect(X.capped.beyond).toBe(!!beyond);
        expect(seam(vq) > X.s1(vq)).toBe(!!beyond);
        expect(P[3][1]).toBeCloseTo(cap, 6);                                              // die Rampe endet genau in der Ebene …
        expect(Math.hypot(...P[3].map((v, k) => v - P[0][k]))).toBeGreaterThan(0.5);      // … kein kurzes Stück davor, kein ebenes dahinter
        expect(secs.some(sc => sc.flat)).toBe(false);
        for (const x of [0.2, 0.5, 0.8]) {   // die Höhe über der Rundung ist die eingestellte
          const a = end.to(vq) * x, raw = endFoot(X, end.of, a, vq);
          expect(endFoot(X, end, x, vq).h).toBeCloseTo(raw.h, 9);
        }
        // die Naht steht unten auf dem Deckelrand und oben auf der Kreuzung, Rundung und Deckel schließen dort an
        const C = X.capped, on = deckSection(G, X), own = X.at(1, half).P.map((v, k) => v - X.at(1, -half).P[k]), l = Math.hypot(...own), rim = X.at(1, vq);
        const across = (p, q) => Math.abs(p.reduce((e, v, k) => e + (v - q[k]) * own[k] / l, 0)), low = rim.raise ? rim.raise(-X.depth) : -X.depth, f0 = -low / (C.toCap(endFoot(X, end, 1, vq)) - low);
        expect(Math.hypot(...C.point(1, f0, vq).map((v, k) => v - rim.P[k]))).toBeLessThan(1e-3);
        C.point(1, 1, vq).forEach((v, k) => expect(v).toBeCloseTo(P[3][k], 9));
        for (const f of [0, 0.3, 0.7, 1]) C.point(1, f, vq).forEach((v, k) => expect(on.point(C.start(f, vq), f, vq)[k]).toBeCloseTo(v, 9));
        // quer zur Rippe versetzt der Übergang sie kaum. Regressionsgrenze: gekippt gemessen 0,027 mm oben, 0,3 mm hinter dem Rand (die Höhenrichtung
        // dreht sich dort noch mit der Rundung: 0,3/17 · 10 mm Höhe · Schräglage 0,2)
        for (const x of [0.2, 0.5, 0.9]) {
          const b = on.deck(x, vq), s = seam(vq) + (X.joint - seam(vq)) * x;
          expect(across(on.point(s, 1, vq), top(b)), `quer bei ${x}`).toBeLessThan(0.035);
        }
        // hinter dem Rand läuft die Rampe der Rundung statt der des Deckels bis zur Ebene: Regressionsgrenze (gemessen 0,02 mm, bündig 0,09 mm)
        for (let i = 1; beyond && i < 60; i++) {
          const x = 1 - i / 1000, v = end.of.at(end.to(vq) * x).v;
          if (v <= 1) break;
          const y1 = X.at(1, vq).P[1], want = Math.min(cap - y1, X.lam(X.sAt(v, vq) - X.s1(vq)));
          expect(Math.abs(top(endFoot(X, end, x, vq))[1] - y1 - want)).toBeLessThan(0.12);
        }
      }
    }));
});
