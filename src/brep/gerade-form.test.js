/**
 * Verbundene Querrippe am runden Throat: Beginn ihres geraden Teils (Innenwand, wall-ribs.js ribCurve) auf der Rundung. Dort springt die Krümmung des Wegs:
 * der Abschnitt ist genau dort geteilt (wandrippen-rundung.js, splitAtTurn), und Ober- und Unterseite laufen ohne Knick darüber (nur Formel, ohne OpenCascade).
 */
import { describe, expect, it } from "vitest";
import { CASES, design } from "./wandrippen-helfer.js";
import { deckGeometry } from "./wandrippen.js";
import { endFoot, roundEnds } from "./wandrippen-rundung.js";

const size = v => Math.hypot(...v), C4 = [-25, 48, -36, 16, -3];

describe("Verbundene Querrippe: Beginn des geraden Teils auf der Rundung", () => {
  it.each(["Rund: verbunden", "Rund: verbunden, Höhe 8, Bauhöhe 51", "Rund: verbunden, drei Seitenlängsrippen, Wand 10"])("%s: dort geteilt, ohne Knick", name => {
    const d = design(CASES[name]), G = deckGeometry(d), half = d.wallRibs.thickness / 2;
    let split = 0;
    for (const X of roundEnds(d, G)) for (const secs of [X.secs, X.capped?.secs ?? []]) {
      const m = secs.findIndex(sc => sc.part);
      if (m < 0) continue;
      split++;
      const { th } = X.rib.form, at = (k, low, w, vq) => { const f = endFoot(X, secs[k], w, vq), h = low ? -X.depth : f.h; return f.P.map((v, j) => v + h * f.N[j]); };
      const slope = (k, low, end, vq) => { const g = end ? -1 : 1, e = 5e-3, Q = C4.map((_, i) => at(k, low, end + g * i * e, vq)); return [0, 1, 2].map(j => C4.reduce((t, c, i) => t + c * Q[i][j], 0) * g / (12 * e)); };
      for (const vq of [-half, 0, half]) {
        // die Teilung liegt auf der Querlinie des Wegs am Winkel der Innenwand
        const P = endFoot(X, secs[m], 1, vq).P, c = G.formOf(X.rib), t = X.side ? th : -th, Q = c.P(t), D = c.D(t);
        expect(Math.abs((Math.abs(P[0]) - Math.abs(Q[0])) * Math.abs(D[0]) + (P[2] - Q[1]) * D[1] * (X.side ? 1 : -1)) / Math.hypot(...D)).toBeLessThan(1e-3);
        for (const low of [false, true]) {
          expect(size(at(m, low, 1, vq).map((v, j) => v - at(m + 1, low, 0, vq)[j]))).toBeLessThan(1e-9);
          const a = slope(m, low, 1, vq), b = slope(m + 1, low, 0, vq);
          expect(size(a.map((v, j) => v / size(a) - b[j] / size(b)))).toBeLessThan(1e-7);   // mit der Höhenrichtung des Wegs 0,004 bis 0,05
        }
      }
    }
    expect(split).toBeGreaterThan(0);
  });
});
