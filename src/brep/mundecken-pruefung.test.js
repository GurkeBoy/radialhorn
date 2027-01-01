/** Abstandsmessung der Formelprüfung (Stufe "occ", surfaceGap in pruefung.js) an einem Quader. */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { createKit } from "./kern.js";
import { surfaceGap } from "./pruefung.js";

describe("Abstand eines Sollpunkts zur Oberfläche", () => {
  it("0 auf der Fläche, sonst der Abstand; null, wenn die Enden nicht außen und innen liegen", async () => {
    const kit = createKit(await initOC()), { oc } = kit, box = new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(0, 0, 0), new oc.gp_Pnt(10, 10, 10)).Shape(), at = z => [5, 5, z];
    expect(surfaceGap(kit, box, at(15), at(10), at(8))).toBeCloseTo(0, 9);
    expect(surfaceGap(kit, box, at(15), at(9.99), at(8))).toBeCloseTo(0.01, 9);
    expect(surfaceGap(kit, box, at(15), at(10.02), at(8))).toBeCloseTo(0.02, 9);
    expect(surfaceGap(kit, box, at(15), at(10), at(12))).toBeNull();
    expect(surfaceGap(kit, box, at(9), at(10), at(8))).toBeNull();
  }, 120000);
});
