/**
 * OCC-Test für Übergangsbogen exakt an der Untergrenze (s.atThroat === true):
 *   - Kreisbogen 196 (vorher netzFehler = 16 wegen Traktrix-Rest 1,52e-6 mm)
 *   - Klothoide 150 am Throat (Raumecke aus)
 *   - Gegenprobe: scharfer Körper fällt an den gerundeten Kanten auf
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, brepStep, buildBody } from "./export.js";
import { radialEdgeCheck } from "./pruefung.js";

const engine = createGeometryEngine();
const design = p => {
  const q = { ...DESIGN_DEFAULTS, hornShape: "radial", crossShape: "rect", showWandstaerke: true, edgeOn: true, ...p };
  return brepInput(exportDesign(q, engine(q).values));
};

describe("Übergangsbogen exakt am Throat (atThroat) durch brepStep", () => {
  it("Kreisbogen 196 an der Untergrenze baut ohne Netzfehler", async () => {
    const d = design({
      openingAngle: 129, L: 492, Lt: 66, hMouth: 171,
      wandstaerke: 14, edgeR: 8, curve: "exponential",
      showRaumecke: true, arcOn: true, arcRadius: 196,
    });
    expect(d.s.atThroat).toBe(true);
    expect(brepUncovered(d)).toEqual([]);
    const res = await brepStep(() => initOC(), d, "nr8.step");
    expect(res.volume).toBeGreaterThan(0);

    const kit = createKit(await initOC());
    const rep = kit.report(kit.readStep(res.step));
    expect(rep.valid).toBe(true);
    expect(rep.solids).toBe(1);
  }, 1800000);

  it("Klothoide 150 an der Untergrenze (Raumecke aus) baut ohne Netzfehler", async () => {
    const d = design({
      openingAngle: 120, L: 450, Lt: 60, hMouth: 180,
      wandstaerke: 15, edgeR: 8, showRaumecke: false,
      clothoidOn: true, clothoidLength: 150,
    });
    expect(d.s.atThroat).toBe(true);
    expect(brepUncovered(d)).toEqual([]);
    const res = await brepStep(() => initOC(), d, "klothoide-throat.step");
    expect(res.volume).toBeGreaterThan(0);

    const kit = createKit(await initOC());
    const rep = kit.report(kit.readStep(res.step));
    expect(rep.valid).toBe(true);
    expect(rep.solids).toBe(1);
  }, 1800000);

  it("Gegenprobe: scharfer Körper (Kreisbogen 196, edgeR = 0) fällt in den Kantenstrahlen auf", async () => {
    const d = design({
      openingAngle: 129, L: 492, Lt: 66, hMouth: 171,
      wandstaerke: 14, edgeR: 8, curve: "exponential",
      showRaumecke: true, arcOn: true, arcRadius: 196,
    });
    const kit = createKit(await initOC());
    expect(radialEdgeCheck(kit, d, buildBody(kit, { ...d, edgeR: 0 }).body, false).kante).toBeGreaterThan(1);
  }, 300000);
});
