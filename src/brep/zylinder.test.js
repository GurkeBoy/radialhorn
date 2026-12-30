/**
 * Zylinder der Wandrippen als Formel (zylinder.js) gegen das Netz der App (wall-ribs.js) – unabhängig gebaut: das Netz misst Fläche und
 * Neigung an den Dreiecken der Schale, die Formel rechnet sie aus dem Profil. Lage der Achse, Oberseite, Bohrungsgrund, Radien.
 */
import { describe, it, expect } from "vitest";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { makeProfile } from "../horn-math.js";
import { buildShell } from "../bodies.js";
import { triangulate } from "../horn-mesh.js";
import { brepInput, brepUncovered } from "./export.js";
import { deckGeometry } from "./wandrippen.js";
import { bossShapes, ribsAtBosses } from "./zylinder.js";

const engine = createGeometryEngine();
const BASE = { showRaumecke: false, showWandstaerke: true, wallRibsOn: true, wallRibLongOn: true, wallRibCrossOn: true, wallRibCrossBossOn: true, wallRibSide: "top" };
const setup = p => {
  const q = { ...DESIGN_DEFAULTS, ...BASE, ...p }, d = exportDesign(q, engine(q).values), input = brepInput(d);
  const mesh = buildShell(d.s, d.rt, makeProfile(d.s, d.rt, d.hMouth, d.curve, d.hypexT, d.fillet), d.fillet, d.wall, d.flange, d.edgeR, d.morph, undefined, d.vanes, d.wallRibs);
  return { d: input, G: deckGeometry(input), mesh };
};
/** Lage der Netzpunkte eines Zylinders zur Achse der Formel: [Abstand von der Achse, Lage entlang der Achse]. */
const cylPoints = (mesh, i, b) => mesh.surfaces.filter(f => new RegExp(`^bossT${i}(\\D|$)`).test(f.name)).flatMap(f => triangulate(f)).flat().map(p => {
  const v = p.map((x, k) => x - b.O[k]), a = v.reduce((s, x, k) => s + x * b.A[k], 0);
  return [Math.hypot(...v.map((x, k) => x - a * b.A[k])), a];
});

describe("Zylinder der Wandrippen als Formel", () => {
  it.each([
    ["senkrecht", {}],
    ["gekippt, Achse senkrecht", { wallRibNormal: true }],
    ["gekippt, Achse entlang der Wandnormalen", { wallRibNormal: true, wallRibBossNormal: true }],
    ["gekippt, Achse entlang der Wandnormalen, Bauhöhe 97", { wallRibNormal: true, wallRibBossNormal: true, wallRibCapOn: true, wallRibCap: 97 }],
  ])("%s: Achse, Oberseite, Bohrung wie das Netz", (_, p) => {
    const { d, G, mesh } = setup(p), shapes = bossShapes(d, G);
    expect(brepUncovered(d)).toEqual([]);
    expect(shapes.length).toBeGreaterThan(0);
    shapes.forEach((b, i) => {
      const pts = b ? cylPoints(mesh, i, b) : [];
      if (!b) { expect(mesh.surfaces.some(f => new RegExp(`^bossT${i}(\\D|$)`).test(f.name))).toBe(false); return; }
      expect(pts.length).toBeGreaterThan(0);
      // Punkte liegen auf der Achse, der Bohrung oder dem Mantel; Oberseite und Bohrungsgrund. Grenze: Fehler des Netzes der Schale
      const off = Math.max(...pts.map(([q]) => Math.min(q, Math.abs(q - b.R), b.r > 0 ? Math.abs(q - b.r) : Infinity)));
      expect(off, `Zylinder ${i} Lage der Achse`).toBeLessThan(0.05);
      expect(Math.abs(Math.max(...pts.map(x => x[1])) - b.top), `Zylinder ${i} Oberseite`).toBeLessThan(0.05);
      if (b.r > 0) expect(Math.abs(Math.min(...pts.filter(x => Math.abs(x[0] - b.r) < 0.1).map(x => x[1])) - b.boreBottom), `Zylinder ${i} Bohrungsgrund`).toBeLessThan(0.05);
    });
  });

  it("Rippenenden: am Zylinder entlang der Wandnormalen unverändert, am senkrechten Zylinder gekippter Rippen im Mantel und vor der Bohrung", () => {
    const n = setup({ wallRibNormal: true, wallRibBossNormal: true }), v = setup({ wallRibNormal: true });
    const ends = ({ d, G }) => ribsAtBosses(d, G).wallRibs.ribs.flatMap((r, i) => [0, 1].filter(e => !r.free[e]).map(e => ({ r, e, dt: Math.abs(r.range[e] - d.wallRibs.ribs[i].range[e]) })));
    expect(Math.max(...ends(n).map(x => x.dt))).toBeLessThan(1e-6);
    expect(Math.max(...ends(v).map(x => x.dt))).toBeGreaterThan(0);
  });
});
