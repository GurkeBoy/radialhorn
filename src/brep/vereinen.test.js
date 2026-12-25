/** Vereinen (kern.js, fuseConnected, fuseMany, missing) an Quadern (Stufe "occ", Sekunden): nichts geht verloren, Getrenntes bleibt getrennt. */
import { describe, it, expect, beforeAll } from "vitest";
import initOC from "replicad-opencascadejs";
import { createKit } from "./kern.js";
import { keepCheck } from "./pruefung.js";

describe("Vereinen untereinander", () => {
  let kit;
  beforeAll(async () => { kit = createKit(await initOC()); }, 60000);
  const box = (a, b) => new kit.oc.BRepPrimAPI_MakeBox(new kit.oc.gp_Pnt(...a), new kit.oc.gp_Pnt(...b)).Shape();
  const long = y => box([0, y, 0], [100, y + 4, 15]), cross = x => box([x, -5, 0], [x + 4, 45, 15]);
  const total = l => l.reduce((a, s) => a + kit.volumeOf(s), 0);

  it("leere Liste: nichts", () => expect(kit.fuseConnected([])).toEqual([]));
  it("getrennte Körper bleiben getrennt", () => {
    const g = kit.fuseConnected([long(0), long(20), long(40)]);
    expect(g.length).toBe(3);
    expect(total(g)).toBeCloseTo(3 * 100 * 4 * 15, 6);
  });
  it("Querstücke verbinden drei getrennte Längsstücke zu einem Körper mit dem ganzen Volumen", () => {
    const g = kit.fuseConnected([long(0), long(20), long(40), cross(20), cross(60)]);
    expect(g.length).toBe(1);
    // je Querstück liegen 4 + 4 + 4 mm Breite in den Längsstücken
    expect(total(g)).toBeCloseTo(3 * 6000 + 2 * (50 - 12) * 4 * 15, 6);
  });
  it("zwei Gruppen", () => {
    const g = kit.fuseConnected([long(0), box([200, 0, 0], [210, 10, 10]), cross(20), box([205, 5, 0], [220, 20, 10])]);
    expect(g.length).toBe(2);
    for (const s of g) expect(kit.parts(s, "TopAbs_SOLID").length).toBe(1);
  });
  it("keepCheck: verlorenes Netz, verlorenes Stück der Wand und Loch von 0,5 mm fallen auf, der richtige Körper nicht", () => {
    const plain = box([0, -10, -10], [100, 60, 0.001]), nets = kit.fuseConnected([box([0, 0, -5], [100, 4, 15]), box([0, 40, -5], [100, 44, 15])]), body = kit.fuseMany(plain, nets);
    const lost = (b, n = nets) => keepCheck(kit, { plain, ribParts: n, body: b }).verloren;
    expect(lost(body)).toBe(0);
    expect(lost(kit.fuseMany(plain, [nets[0]]))).toBeGreaterThan(0);
    expect(lost(kit.cut(body, box([90, 50, -20], [120, 80, 20])))).toBeGreaterThan(0);
    expect(lost(kit.cut(body, box([50, 20, -5], [50.5, 20.5, -4.5])))).toBeGreaterThan(0);
    expect(lost(nets[0], [])).toBeGreaterThan(0);
  });
  it("keepCheck: eine Bohrung aus dem Entwurf zählt nicht als Verlust, daneben oder tiefer schon", () => {
    const plain = box([0, -10, -10], [100, 60, 0.001]), net = box([0, 0, -5], [100, 14, 15]), whole = kit.fuse(plain, net);
    const drill = (x, from) => kit.cut(whole, new kit.oc.BRepPrimAPI_MakeCylinder(new kit.oc.gp_Ax2(new kit.oc.gp_Pnt(x, 7, from), new kit.oc.gp_Dir(0, 0, 1)), 3, 30).Shape());
    const lost = body => keepCheck(kit, { plain, ribParts: [net], holes: [{ O: [50, 7, 0], A: [0, 0, 1], r: 3, from: 7, to: 16 }], body }).verloren;
    expect(lost(drill(50, 7))).toBe(0);
    expect(lost(drill(51, 7))).toBeGreaterThan(0);
    expect(lost(drill(50, 5))).toBeGreaterThan(0);
  });
});
