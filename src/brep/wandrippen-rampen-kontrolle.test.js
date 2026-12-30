/**
 * Kontrollen beim Vereinen und Beschneiden der Rampen (Stufe "occ", wandrippen-rampen.js, withDeckRamps): Gegenproben – eine Operation von
 * OpenCascade verliert still ein Stück, Bau bzw. Prüfung müssen scheitern. Dass sie an richtigen Körpern nicht anschlagen, zeigen die
 * übrigen wandrippen-rampen*.test.js.
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { createKit } from "./kern.js";
import { buildStep } from "./export.js";
import { design, check } from "./wandrippen-helfer.js";

const D = () => design({ wallRibSide: "bottom", wallRibCrossOn: false, wallRibLongRampEndOn: true, wallRibLongRampEnd: 40 });

describe("Rampen: Kontrolle beim Vereinen und Beschneiden", () => {
  it("Gegenprobe: geht eine Rampe beim Vereinen verloren, scheitert die Formelprüfung (dünne Stufe wie im Export)", async () => {
    const kit = createKit(await initOC()), fuseMany = kit.fuseMany, d = D();
    // zwei Aufrufe: die Teilstücke des Netzes nach dem Schnitt an den Stoßkanten (cutAtJoints), dann Netz und Rampen – nur dort fehlt eine Rampe
    let calls = 0;
    kit.fuseMany = (a, tools) => fuseMany(a, ++calls === 2 ? tools.slice(1) : tools);
    const built = buildStep(kit, d, "t.step");
    expect(calls).toBe(2);
    await expect(check(built, d, false)).rejects.toThrow(/Wandrippenprüfung: .* trifft nichts/);
  }, 1200000);

  it("Gegenprobe: geht nach dem Schnitt an den Stoßkanten ein Teilstück des Netzes verloren, scheitert der Bau", async () => {
    const kit = createKit(await initOC()), fuseMany = kit.fuseMany;
    let calls = 0, tools1 = 0;
    kit.fuseMany = (a, tools) => { if (++calls > 1) return fuseMany(a, tools); tools1 = tools.length; return fuseMany(a, tools.slice(1)); };
    expect(() => buildStep(kit, D(), "t.step")).toThrow(/Stirnfläche der Rampe von \S+: 0 Flächen/);
    expect(calls).toBe(1);
    expect(tools1).toBeGreaterThan(0);
  }, 600000);

  it("Gegenprobe: beim Beschneiden am Rand geht ein Stück des übrigen Netzes verloren", async () => {
    const kit = createKit(await initOC()), { oc, fuseMany, common, cut } = kit;
    let fused = null, hit = 0;
    kit.fuseMany = (a, tools) => (fused = fuseMany(a, tools));
    // der Schnitt am Rand (der einzige an den vereinten Rippen) verliert 1 mm der Länge
    const slab = new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(-9000, -9000, 250), new oc.gp_Pnt(9000, 9000, 251)).Shape();
    kit.common = (a, b) => { const r = common(a, b); if (a !== fused) return r; hit++; return cut(r, slab); };
    expect(() => buildStep(kit, D(), "t.step")).toThrow(/Beschneiden der Rampen am Rand fehlen \d+ Stücke des übrigen Netzes/);
    expect(hit).toBe(1);
  }, 600000);
});
