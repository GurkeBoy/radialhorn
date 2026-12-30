/**
 * Über die Seiten verbundene Querrippen am runden Throat, nur die Formel (wandrippen-rundung.js: ringSections; ohne OpenCascade): die Außenkante
 * gegen den Umriss, wie ihn der Nutzer eingibt – Seitenhöhe vor der Wand, Rippenhöhe über dem Deckel, dazwischen der Eckbogen.
 */
import { describe, it, expect } from "vitest";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { brepInput, brepUncovered } from "./export.js";
import { deckGeometry } from "./wandrippen.js";
import { ribsAtBosses } from "./zylinder.js";
import { endFoot, roundEnds } from "./wandrippen-rundung.js";

const engine = createGeometryEngine();
const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, wallRibsOn: true, wallRibLongOn: false, wallRibCrossOn: true, wallRibCrossFrom: 30, wallRibCrossTo: 100, morphOn: true, morphLength: 200, wallRibConnectOn: true, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

describe("Ring auf der Rundung", () => {
  for (const [name, p] of [["Standard", {}], ["Eckradius 0", { wallRibCornerR: 0 }], ["Eckradius größer als die Rippenhöhe", { wallRibHeight: 8 }], ["Seite 6", { wallRibFlankHeight: 6 }], ["nur oben", { wallRibSide: "top" }]])
    it(name, () => {
      const d = design(p), { height: H, flank, side } = d.wallRibs, ends = roundEnds(d, deckGeometry(d));
      expect(brepUncovered(d)).toEqual([]);
      expect(ends.length).toBe(4);
      for (const X of ends) {
        const P0 = X.at(0, 0).P, P1 = X.at(1, 0).P, top = (sc, x) => { const f = endFoot(X, sc, x, 0); return f.P.map((v, k) => v + f.h * f.N[k]); };
        // Punkte der Außenkante: Abstand vor der Wand entlang der Rippe, Höhe
        const out = P0.map((v, k) => k === 1 ? 0 : v - P1[k]), l = Math.hypot(...out), q = X.secs.flatMap(sc => Array.from({ length: 21 }, (_, i) => { const t = top(sc, i / 20); return [((t[0] - P0[0]) * out[0] + (t[2] - P0[2]) * out[2]) / l, t[1]]; }));
        const start = top(X.secs[0], 0);
        expect(Math.hypot(start[0] - P0[0], start[2] - P0[2])).toBeCloseTo(flank.height, 6);
        expect(q.at(-1)[1]).toBeCloseTo(P1[1] + H, 6);
        if (side === "both") expect(q[0][1]).toBe(0); else { expect(q[0][1] + P0[1]).toBeGreaterThan(0.29); expect(q[0][1] + P0[1]).toBeLessThan(1); }   // kurz vor der unteren Rundung (deren Beginn wechselt über die Dicke)
        // nirgends über den Umriss hinaus (gemessen 0,09 mm: der Weg ist gebogen, hier gerade abgetragen), monoton nach oben und
        // innen, Eckbogen mit Radius der Rundung + Eckradius (gemessen 0,2 mm: Radius der Rundung ändert sich entlang der Rippe). Regressionsgrenzen
        for (const [i, [w, u]] of q.entries()) {
          expect(w).toBeLessThan(flank.height + 0.15); expect(u).toBeLessThan(P1[1] + H + 0.05);
          if (i) { expect(w).toBeLessThan(q[i - 1][0] + 0.02); expect(u).toBeGreaterThan(q[i - 1][1] - 0.02); }
        }
        const R = X.r + Math.min(d.wallRibs.flank.corner, flank.height), C = [flank.height - R, P1[1] + H - R], arc = q.filter(([w, u]) => w > C[0] + 1 && u > C[1] + 1);
        expect(arc.length).toBeGreaterThan(10);
        for (const [w, u] of arc) expect(Math.abs(Math.hypot(w - C[0], u - C[1]) - R)).toBeLessThan(0.3);
        // keine Splitter: jeder Abschnitt der Außenkante mindestens 0,5 mm lang
        for (const sc of X.secs) expect(Math.hypot(...top(sc, 1).map((v, k) => v - top(sc, 0)[k]))).toBeGreaterThan(0.5);
      }
    });
});

describe("Ring über die scharfe Kante", () => {
  for (const normal of [true, false]) for (const [name, p] of [["Standard", {}], ["mit Zylindern auf dem Deckel", { wallRibLongOn: true, wallRibCrossBossOn: true }], ["runder Throat, eine Rippe an der scharfen Kante", { morphOn: true }]]) it(`${normal ? "gekippt" : "senkrecht"}: ${name}`, () => {
    const d = design({ morphOn: false, wallRibNormal: normal, wallRibCrossFrom: DESIGN_DEFAULTS.wallRibCrossFrom, wallRibCrossTo: DESIGN_DEFAULTS.wallRibCrossTo, ...p }), G = deckGeometry(d), H = d.wallRibs.height, Hs = d.wallRibs.flank.height;
    expect(brepUncovered(d)).toEqual([]);
    const ends = roundEnds(ribsAtBosses(d, G), G);
    expect(ends.length).toBe(4);
    for (const X of ends.filter(X => X.rib.sharp)) {
      const a = endFoot(X, X.secs[0], 0, 0), b = endFoot(X, X.secs.at(-1), 1, 0);
      expect(a.P[1]).toBe(0); expect(a.N[1]).toBe(0); expect(a.h).toBeCloseTo(Hs, 9);   // Seitenwand: senkrecht zu ihr, Seitenhöhe
      expect(b.h).toBeCloseTo(H, 6);   // Deckel: Rippenhöhe auf der Außenfläche
      expect(b.P[1]).toBeCloseTo(normal ? G.refSurf(b.P[0], b.P[2])[0] : G.outer().h(b.P[0], b.P[2]), 6);
      for (let i = 1; i < X.secs.length; i++) for (const vq of [-2, 0, 2]) {   // zusammenhängend
        const p = endFoot(X, X.secs[i - 1], 1, vq), q = endFoot(X, X.secs[i], 0, vq);
        expect(Math.hypot(...p.P.map((v, k) => v + p.h * p.N[k] - q.P[k] - q.h * q.N[k]))).toBeLessThan(1e-6);
      }
    }
  });
});

describe("Ring über die scharfe Kante mit Zylindern auf dem Deckel", () => {
  it("Lage der Ringe wie ohne Zylinder, je Rippe an beiden Enden", () => {
    const sharp = { morphOn: false, wallRibLongOn: true, wallRibCrossFrom: DESIGN_DEFAULTS.wallRibCrossFrom, wallRibCrossTo: DESIGN_DEFAULTS.wallRibCrossTo };
    const at = d => { const G = deckGeometry(d); return roundEnds(ribsAtBosses(d, G), G); }, a = at(design(sharp)), d = design({ ...sharp, wallRibCrossBossOn: true }), b = at(d);
    expect(d.wallRibs.ribs.filter(r => r.ring).length).toBeGreaterThan(a.length / 2);   // Rippen an den Zylindern geteilt
    expect(brepUncovered(d)).toEqual([]);
    expect(b.map(X => `${X.rib.id} ${X.side}`)).toEqual(a.map(X => `${X.rib.id} ${X.side}`));
    b.forEach((X, i) => { for (const v of [0, 1]) X.at(v, 0).P.forEach((x, k) => expect(x).toBeCloseTo(a[i].at(v, 0).P[k], 8)); });
  });
});
