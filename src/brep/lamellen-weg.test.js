/**
 * Weg der Lamellen aus den Formeln (lamellen.js: vanePaths, ohne OpenCascade): die Punkte der App (resolveVanes, aus wavefrontAtAxis –
 * in Traktrix und gerader Wand geschlossen) liegen auf dem Weg; Knick am Beginn der geraden Wand genau dort, wo die Wand gekrümmt endet.
 */
import { describe, it, expect } from "vitest";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { brepInput } from "./export.js";
import { vanePaths } from "./lamellen.js";

const engine = createGeometryEngine();
const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, vanesOn: true, vaneStart: 0, vaneCount: 3, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

/** Abstand eines Punkts vom Weg (Abschnitte aus vanePaths): Gerade exakt, Kurve dicht abgetastet und eingegrenzt. */
function distance(path, [x, z]) {
  let best = Infinity;
  for (const p of path.pieces) {
    if (p.kind === "line") {
      const d = [p.B[0] - p.A[0], p.B[1] - p.A[1]], l = Math.hypot(...d), u = Math.max(0, Math.min(l, ((x - p.A[0]) * d[0] + (z - p.A[1]) * d[1]) / l));
      best = Math.min(best, Math.hypot(p.A[0] + d[0] * u / l - x, p.A[1] + d[1] * u / l - z));
      continue;
    }
    const at = u => { const c = p.C(u); return Math.hypot(c[0] - x, c[1] - z); }, N = 2000;
    let k = 0;
    for (let i = 1; i <= N; i++) if (at(p.u0 + (p.u1 - p.u0) * i / N) < at(p.u0 + (p.u1 - p.u0) * k / N)) k = i;
    let lo = p.u0 + (p.u1 - p.u0) * Math.max(0, k - 1) / N, hi = p.u0 + (p.u1 - p.u0) * Math.min(N, k + 1) / N;
    for (let i = 0; i < 100; i++) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; at(a) < at(b) ? (hi = b) : (lo = a); }
    best = Math.min(best, at((lo + hi) / 2));
  }
  return best;
}

describe("Weg der Lamellen", () => {
  // Traktrix (Standard, 60°) und gerade Wand: die App rechnet dort geschlossen; ihr erster Punkt am Throat ist entlang der ersten Sehne
  // verlängert (hier entlang der Tangente), er bleibt außen vor
  it.each([["Standard", {}], ["Öffnungswinkel 60", { openingAngle: 60 }], ["gestaffelt", { vaneCount: 1, vaneStagger: true, vaneStages: 2 }]])("%s: Punkte der App liegen auf dem Weg", (_, p) => {
    const d = design(p), paths = vanePaths(d);
    let worst = 0;
    d.vanes.paths.forEach((app, i) => app.forEach((q, k) => { if (k > 0 || !paths[i].atThroat) worst = Math.max(worst, distance(paths[i], q)); }));
    expect(worst).toBeLessThan(1e-9);
  });

  it("Knick nur, wo die Wand gekrümmt in die Gerade läuft und f ≠ 0", () => {
    const kinks = p => vanePaths(design(p)).map(v => v.pieces.some(x => x.kink));
    expect(kinks({})).toEqual([true, false, true]);                                       // Traktrix endet mit Krümmung
    expect(kinks({ clothoidOn: true, clothoidLength: 150 })).toEqual([false, false, false]);   // Klothoide endet mit Krümmung 0
    expect(kinks({ vaneStart: 150 })).toEqual([false, false, false]);                      // ganz im geraden Bereich
  });
});
