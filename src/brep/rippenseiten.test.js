/**
 * Gekippte Rippen überall genau so dick wie eingestellt (rippenseiten.js) und Länge ihrer Rampen auf der Rundung, nur die Formel: Abstand der beiden Seitenflächen senkrecht zur
 * Mittelfläche, am Fuß und an der Oberkante. Die Formelprüfung am Körper sieht eine falsche Formel nicht (sie vergleicht mit derselben).
 */
import { describe, it, expect } from "vitest";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { brepInput } from "./export.js";
import { deckGeometry } from "./wandrippen.js";
import { cornerOf, onRule } from "./rippenseiten.js";
import { endFoot, roundEnds } from "./wandrippen-rundung.js";

const engine = createGeometryEngine();
const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, wallRibsOn: true, wallRibLongOn: true, wallRibCrossOn: true, wallRibNormal: true, ...p }; return brepInput(exportDesign(q, engine(q).values)); };
const sub = (a, b) => a.map((v, k) => v - b[k]), dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

describe("Dicke gekippter Rippen", () => {
  // Grenze: gemessen höchstens 0,0144 mm (über der Kehle verwindet sich die Mittelfläche), Regressionsgrenze.
  // 30 bis 100: Querrippe über der Kehle, wo beide Seiten bis 2026-12-25 oben auf 2,64 mm zusammenliefen
  for (const [name, p] of [["Standard", {}], ["über der Kehle", { wallRibCrossFrom: 30, wallRibCrossTo: 100 }], ["Teilung, Höhe 30", { wallRibSplitOn: true, wallRibHeight: 30 }]])
    it(name, () => {
      const d = design(p), G = deckGeometry(d), w = d.wallRibs, half = w.thickness / 2;
      for (const rib of w.ribs) {
        const sp = G.curveOf(rib, false), [a, b] = [1, -1].map(sg => G.sideOf(sp, sg, half, rib.range).rule), e = (sp.b - sp.a) * 1e-5;
        for (let i = 1; i < 200; i++) for (const lam of [0, w.height]) {
          const u = sp.a + (sp.b - sp.a) * i / 200, mid = x => { const f = G.frame(sp, x); return f.P.map((v, k) => v + lam * f.N[k]); };
          const n = cross(G.frame(sp, u).N, sub(mid(u + e), mid(u - e))), t = Math.abs(dot(sub(onRule(a, u, lam), onRule(b, u, lam)), n)) / Math.hypot(...n);
          expect(Math.abs(t - w.thickness), `${rib.id} bei z ${sp.P(u)[1].toFixed(1)}, Höhe ${lam}: ${t.toFixed(3)} mm`).toBeLessThan(0.02);
        }
      }
    });

  // Rippenenden auf der Rundung am runden Throat. Der Weg läuft schräg herum, die Mittelfläche verwindet sich: In der Höhe h ist ihre Normale um φ gegen
  // die am Fuß gedreht, und zwei Geraden im Abstand T liegen dort senkrecht zur Fläche T · cos φ auseinander. Dieser Sollwert ist gerechnet, nicht gemessen.
  // Regressionsgrenze für den Rest: gemessen höchstens 0,0123 mm (Höhe 27 mm). Bis 2026-12-30 standen die Seiten oben bis 0,12 mm daneben (docs/entscheidungen.md)
  const FLUSH = { wallRibCrossRampStartOn: true, wallRibCrossRampEndOn: true, wallRibCrossRampFlush: true };
  for (const [name, p] of [["stumpf", {}], ["durchgehend", { ...FLUSH, wallRibFlankCrossOn: true, wallRibFlankCrossMode: "deck", wallRibFlankCrossRampStartOn: true, wallRibFlankCrossRampEndOn: true, wallRibFlankCrossRampFlush: true, wallRibFlankCrossRampShape: "ellipse" }], ["verbunden, Höhe 30", { wallRibConnectOn: true, wallRibHeight: 30 }], ["Wand 10, Höhe 30", { wandstaerke: 10, wallRibHeight: 30 }]])
    it(`auf der Rundung: ${name}`, () => {
      const d = design({ wallRibLongOn: false, wallRibCrossFrom: 30, wallRibCrossTo: 100, morphOn: true, morphLength: 200, ...p }), G = deckGeometry(d), T = d.wallRibs.thickness, ends = roundEnds(d, G);
      expect(ends.length).toBeGreaterThan(0);
      for (const X of ends) for (const [m, sc] of X.secs.entries()) for (const w of [0.02, 0.05, 0.15, 0.5, 0.85, 0.95, 0.98]) for (const part of [0, 0.5, 0.9]) {
        const h = endFoot(X, sc, w, 0).h, at = (x, vq, part) => { const f = endFoot(X, sc, x, vq); return f.P.map((v, k) => v + part * h * f.N[k]); };
        const n = part => cross(endFoot(X, sc, w, 0).N, sub(at(w + 1e-3, 0, part), at(w - 1e-3, 0, part))), nh = n(part), n0 = n(0), t = Math.abs(dot(sub(at(w, T / 2, part), at(w, -T / 2, part)), nh)) / Math.hypot(...nh);
        const soll = T * Math.abs(dot(nh, n0)) / Math.hypot(...nh) / Math.hypot(...n0);
        expect(Math.abs(t - soll), `${X.rib.id} Abschnitt ${m}, Stelle ${w}, Höhe ${part * h}: ${t.toFixed(4)} statt ${soll.toFixed(4)} mm`).toBeLessThan(0.015);
      }
    });

  // Länge der Rampe entlang der Rippe (Entscheidung 2026-12-26), an der wirklichen Fußlinie nachgemessen: die Querrippe bei z ≈ 100 trifft schräg auf
  // die Seitenwand (Tiefe der Rundung 18,7 statt 16,7 mm). Bis dahin zählte der STEP quer zur Wand, bis 1,4 mm zu niedrig. Regressionsgrenze:
  // gemessen höchstens 0,23 mm, weil sich der Radius der Rundung entlang der Rippe ändert (16,7 bis 17,1) und die Formel den an der Wand nimmt.
  const RAMP = { wallRibLongOn: false, wallRibCrossFrom: 30, wallRibCrossTo: 100, morphOn: true, morphLength: 200, wallRibCrossRampStartOn: true, wallRibCrossRampEndOn: true };
  const foots = X => Array.from({ length: 2001 }, (_, i) => X.at(i / 2000, 0).P);
  for (const normal of [true, false]) it(`Rampe zählt entlang der Fläche, ${normal ? "gekippt" : "senkrecht"}`, () => {
    const d = design({ ...RAMP, wallRibNormal: normal }), { height: H, ramps } = d.wallRibs, L = ramps.cross.start;
    for (const X of roundEnds(d, deckGeometry(d))) {
      const F = foots(X), i0 = Math.round(50 / 90 * 2000); let s = 0;
      for (let i = i0 + 1; i <= 2000; i++) { s += Math.hypot(...sub(F[i], F[i - 1])); if (i % 100 === 0) expect(Math.abs(X.height.h(i / 2000 * Math.PI / 2) - H * Math.min(1, s / L)), `${X.rib.id} Winkel ${i / 2000 * 90}`).toBeLessThan(0.25); }
    }
  });
  it("bündige Rampe zählt entlang der Rippe", () => {
    const d = design({ ...RAMP, wallRibNormal: false, wallRibCrossRampFlush: true }), { height: H, ramps } = d.wallRibs, L = ramps.cross.start;
    for (const X of roundEnds(d, deckGeometry(d))) {
      const F = foots(X), run = p => Math.hypot(p[0] - F[0][0], p[2] - F[0][2]);
      for (let i = 200; i < 2000; i += 100) {   // Oberkante über der Stelle x des Wegs: um H · x / L über der Fläche dort
        const f = X.at(i / 2000, 0), h = X.height.h(i / 2000 * Math.PI / 2), top = f.P.map((v, k) => v + h * f.N[k]), x = run(top), under = F.find(p => run(p) >= x);
        expect(Math.abs(top[1] - under[1] - H * Math.min(1, x / L)), `${X.rib.id} Winkel ${i / 2000 * 90}`).toBeLessThan(0.25);
      }
    }
  });

  it("Ecke zweier Seitenflächen: gemeinsame Kurve liegt auf beiden", () => {
    // zwei Ebenen, jede mit eigener Richtung: Schnitt ist eine Gerade, aber keine der beiden Richtungen
    const A = u => ({ E: [u, 0, 0], N: [0, 1, 0.1] }), B = u => ({ E: [0, 0, u], N: [0.2, 1, 0] }), c = cornerOf(A, 0, B, 0, [-3, 16], 10, 10);
    expect(c.straight).toBe(false);
    for (const lam of [-3, 0, 7, 16]) { const { K, a, b } = c.at(lam); for (const [r, q] of [[A, a], [B, b]]) expect(Math.hypot(...sub(onRule(r, ...q), K))).toBeLessThan(1e-8); }
    // gleiche Gerade: glatter Anschluss
    expect(cornerOf(A, 0, u => ({ E: [-u, 0, 0], N: [0, 1, 0.1] }), 0, [-3, 16], 10, 10).straight).toBe(true);
  });
});
