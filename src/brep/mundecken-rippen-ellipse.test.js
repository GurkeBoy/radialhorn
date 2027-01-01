/**
 * Senkrechte Wandrippen mit Ellipsenrampen auf der Schale mit gerundeten Mundecken und rundem Throat (Stufe "occ"). An einer Stelle der Rampe
 * übersieht OpenCascade im Strahl der Prüfung ein Stück Rippe; der Körper ist richtig und muss trotzdem bestehen (pruefung.js, wallRibCheck).
 * Gegenprobe: ein wirkliches Loch an derselben Stelle fällt durch.
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { createKit } from "./kern.js";
import { brepUncovered } from "./export.js";
import { design, build, check } from "./wandrippen-helfer.js";

const ELLIPSE = { morphOn: true, mouthRoundOn: true, mouthRoundR: 40, wallRibLongRampStartOn: true, wallRibLongRampEndOn: true, wallRibLongRampEnd: 40, wallRibLongRampShape: "ellipse" };
const SPOT = [262.5, 409.1];   // Längsrippe, übersehen im Strahl bei x −262,518, z 409,124 (gemessen 2027-01-01)

describe("gerundete Mundecken, Wandrippen mit Ellipsenrampen", () => {
  const d = design(ELLIPSE);
  let built = null;
  it("besteht die Prüfung, obwohl der Strahl ein Stück übersieht", async () => {
    expect(brepUncovered(d)).toEqual([]);
    built = await build(d);
    const f = await check(built, d, true);
    expect(f.over).toEqual([]);
    expect(f.r.wandrippeStrahlen).toBeGreaterThan(0);
  }, 3600000);
  it("Gegenprobe: Loch in der Rippe an dieser Stelle", async () => {
    expect(built, "Horn nicht gebaut").not.toBeNull();
    const kit = createKit(await initOC()), { oc } = kit, [x, z] = SPOT;
    const hole = new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(-x - 1, 60, z - 1), new oc.gp_Pnt(-x + 1, 160, z + 1)).Shape();
    const step = kit.stepText(kit.toCad(kit.cut(kit.fromCad(kit.readStep(built.step)), hole)), "t.step");
    await expect(check({ ...built, step, r: kit.report(kit.readStep(step)) }, d, false)).rejects.toThrow(/Wandrippenprüfung: L1 .* kein Material oben/);
  }, 3600000);
});
