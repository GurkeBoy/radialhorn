/** Oberseite an den Kreuzungen als eine Fläche, nur die Formel (oberseiten.js, levelEnds in wandrippen-rundung.js; ohne OpenCascade). */
import { describe, it, expect } from "vitest";
import { freeing } from "./flaeche.js";
import { topRuns } from "./oberseiten.js";
import { deckGeometry } from "./wandrippen.js";
import { endFoot, roundEnds, roundSides } from "./wandrippen-rundung.js";
import { flankGeometry } from "./seitenrippen.js";
import { design } from "./wandrippen-helfer.js";

const TILTED = { morphOn: true, morphLength: 200, wallRibNormal: true, wallRibLongOn: false, wallRibCrossOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true, wallRibCrossFrom: 30, wallRibCrossTo: 100 };

describe("Zwischenobjekte von OpenCascade", () => {
  it("freeing gibt alles Gemerkte frei, in umgekehrter Reihenfolge und auch nach einem Fehler; das Ergebnis bleibt", () => {
    const gone = [], obj = n => ({ n, delete() { gone.push(n); } });
    expect(freeing(tmp => { tmp(obj(1)); tmp(obj(2)); return obj(3); }).n).toBe(3);
    expect(gone).toEqual([2, 1]);
    expect(() => freeing(tmp => { tmp(obj(4)); throw new Error("Abbruch"); })).toThrow("Abbruch");
    expect(gone).toEqual([2, 1, 4]);
  });
});

describe("Gemeinsame Oberseite an gekippten Querrippen", () => {
  it.each([[3, 6], [3, 10], [4, 10], [5, 10]])("%i Seitenlängsrippen, Wand %i: jede Kreuzung gehört dazu, die Querrippe liegt über ihre ganze Dicke auf der Formel der Längsrippe", (count, wall) => {
    const d = design({ ...TILTED, wallRibFlankLongCount: count, wandstaerke: wall }), G = deckGeometry(d), ends = roundEnds(d, G), { joined } = roundSides(d, G, ends), F = flankGeometry(d, joined), half = F.t / 2;
    let points = 0;
    for (const L of F.long) {
      expect(L.folds).toEqual([]);
      const b = [L.tau0, ...L.cuts, L.b], { runs, getrennt } = topRuns(F, L, b.slice(1).map((x, i) => [b[i], x]), joined);
      expect(getrennt).toEqual([]);
      expect(runs.flatMap(r => r.at.map(a => a.id)).sort()).toEqual(joined.map(x => x.c.id).sort());
      if (L.f < 0) continue;
      for (const X of ends.filter(X => X.mir > 0)) {
        const c = F.cross.find(c => c.id === X.joined);
        for (const sc of X.secs) for (let k = 0; k <= 20; k++) for (const vq of [-half, -0.37 * half, 0, 0.6 * half, half]) {
          const f = endFoot(X, sc, k / 20, vq), p = f.P.map((v, i) => v + f.h * f.N[i]);
          if (Math.abs(p[1] - L.yc(c.tau)) > half + 0.5) continue;
          // Abstand zur Außenseite der Längsrippe in der Höhe des Punkts: nächste Stelle in τ (Newton auf der Tangente)
          const o = tau => L.O(tau, p[1] - L.yc(tau));
          let tau = c.tau;
          for (let i = 0; i < 40; i++) { const e = 1e-6, a = o(tau), D = o(tau + e).map((v, j) => (v - a[j]) / e); tau += ((p[0] - a[0]) * D[0] + (p[2] - a[1]) * D[1]) / (D[0] ** 2 + D[1] ** 2); }
          const q = o(tau);
          expect(Math.hypot(q[0] - p[0], q[1] - p[2]), `${X.joined}, Rippe ${L.f}, y ${p[1].toFixed(2)}, vq ${vq}`).toBeLessThan(1e-7); points++;
        }
      }
    }
    expect(points).toBeGreaterThan(50);
  });

  // auf der ebenen Seite hatte die Querrippe ein Band für alle Längsrippen: ihre Oberseite gehörte keiner allein
  it("eckiger Throat, vier Seitenlängsrippen: je Längsrippe ein eigenes Band der Querrippe, dazwischen ohne Stufe", () => {
    const d = design({ ...TILTED, morphOn: false, wallRibFlankLongCount: 4, wandstaerke: 10 }), G = deckGeometry(d), ends = roundEnds(d, G), F = flankGeometry(d, roundSides(d, G, ends).joined), half = F.t / 2;
    for (const X of ends.filter(X => X.mir > 0)) {
      const c = F.cross.find(c => c.id === X.joined), y = (sc, w) => endFoot(X, sc, w, 0).P[1], on = F.long.filter(L => L.f > 0).map(L => X.secs.findIndex(sc => sc.wall && y(sc, 0) <= L.yc(c.tau) && y(sc, 1) >= L.yc(c.tau)));
      expect(new Set(on).size).toBe(2);
      for (const [k, L] of F.long.filter(L => L.f > 0).entries()) { const sc = X.secs[on[k]]; expect(sc.flush).toBe(true); expect(y(sc, 0)).toBeLessThan(L.yc(c.tau) - half); expect(y(sc, 1)).toBeGreaterThan(L.yc(c.tau) + half); }
      X.secs.slice(1).forEach((sc, i) => { for (const vq of [-half, 0, half]) { const [a, b] = [endFoot(X, X.secs[i], 1, vq), endFoot(X, sc, 0, vq)]; expect(Math.hypot(...a.P.map((v, k) => v + a.h * a.N[k] - b.P[k] - b.h * b.N[k]))).toBeLessThan(1e-9); } });
    }
  });
});
