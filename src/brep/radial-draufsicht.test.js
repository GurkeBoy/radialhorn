/**
 * Draufsicht außen für die Wandrippen (Stufe "occ", radial.js: deck.plan) gegen die Fläche des Umrisses aus der Formel: Parallele der Wand, Stirn, Mundbogen.
 * Bei weiter Öffnung endet die Verlängerung der Wand vor dem Scheitel des Mundbogens; bis 2026-12-31 fehlte dort das Stück um die Achse.
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { createKit } from "./kern.js";
import { shellPlan } from "./morph.js";
import { buildRadial } from "./radial.js";
import { design, ROUND } from "./wandrippen-helfer.js";

/** Umriss ab z = 0 als Vieleck, rechte Hälfte: Fläche [mm²]. */
function outlineArea(sp, n = 20000) {
  const pts = Array.from({ length: n + 1 }, (_, i) => sp.offAt(sp.tauQ0 + (sp.K - sp.tauQ0) * i / n)), phi = Math.atan2(sp.M[0], sp.M[1] - sp.zF);
  pts.push(sp.E, sp.M);
  for (let i = 1; i <= n; i++) { const q = phi * (1 - i / n); pts.push([sp.arcR * Math.sin(q), sp.zF + sp.arcR * Math.cos(q)]); }
  pts.push([0, 0]);
  return Math.abs(pts.reduce((A, p, i) => { const q = pts[(i + 1) % pts.length]; return A + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
}

describe("Draufsicht außen für die Wandrippen", () => {
  for (const [name, wandstaerke, openingAngle] of [["Standard", 25, 140], ["147°", 10, 147], ["147°, Innenkante", 26, 147], ["155°", 10, 155]]) it(name, async () => {
    const kit = createKit(await initOC()), { oc } = kit, d = design({ ...ROUND, wandstaerke, openingAngle }), sp = shellPlan(d);
    const { deck } = buildRadial(kit, d, { deckOnly: true, zTurn: sp.zTurn, xTurn: sp.xTurn }), g = new oc.GProp_GProps();
    const front = kit.common(deck.plan, new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(-5000, -1, 0), new oc.gp_Pnt(5000, 1, 5000)).Shape());
    oc.BRepGProp.SurfaceProperties(front, g, 1e-6, false);
    expect(Math.abs(g.Mass() - 2 * outlineArea(sp))).toBeLessThan(0.1);   // Anpassung der Kurven 1e-5 mm auf rund 2 m Umriss, Vieleck
  }, 600000);
});
