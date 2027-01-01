/** Vereinen (kern.js, fuseConnected, fuseMany, missing) an Quadern (Stufe "occ", Sekunden): nichts geht verloren, Getrenntes bleibt getrennt. */
import { describe, it, expect, beforeAll } from "vitest";
import initOC from "replicad-opencascadejs";
import { createKit } from "./kern.js";
import { keepCheck } from "./pruefung.js";
import { createSurfaces } from "./flaeche.js";
import { sewRibs } from "./rippennetz.js";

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
  it("joinV, joinU: zwei Flächen mit passender Ableitung werden eine, dieselbe Form; passt sie nicht, wirft es", () => {
    const S = createSurfaces(kit), F = (x, y) => [x, y, 0.02 * x * x + Math.sin(y / 9) * (1 + x / 30)];
    // Stück über x = a … b, y = c … e, mit den Ableitungen der Formel an allen Rändern
    const piece = (a, b, c, e) => {
      const X = u => a + (b - a) * u, Y = v => c + (e - c) * v, dx = (x, y) => [b - a, 0, (b - a) * (0.04 * x + Math.sin(y / 9) / 30)], dy = (x, y) => [0, e - c, (e - c) * Math.cos(y / 9) / 9 * (1 + x / 30)];
      const G = (u, v) => F(X(u), Y(v)), dxy = y => [0, 0, (b - a) * (e - c) * Math.cos(y / 9) / 270];
      return Object.assign(G, { du0: v => dx(a, Y(v)), du1: v => dx(b, Y(v)), dv0: u => dy(X(u), c), dv1: u => dy(X(u), e), duv: [[dxy(c), dxy(c)], [dxy(e), dxy(e)]] });
    };
    const g = [0, 0.25, 0.5, 0.75, 1], at = (sf, u, v) => { const p = sf.Value(u, v); return [p.X(), p.Y(), p.Z()]; };
    const same = (p, q) => p.forEach((x, k) => expect(x).toBeCloseTo(q[k], 9));
    const [A, B, C] = [piece(0, 10, 0, 6), piece(10, 14, 0, 6), piece(0, 10, 6, 9)].map(G => S.tensorInterp(G, g, g));
    const U = S.joinU([A, B], [10, 4]), V = S.joinV(A, C, 2);   // 6 mm zu 3 mm: v von A läuft bis 2
    for (const v of [0, 0.3, 1]) for (const u of [0, 0.4, 0.9, 1]) { same(at(U, 10 * u, v), at(A, u, v)); same(at(U, 10 + 4 * u, v), at(B, u, v)); same(at(V, v, 2 * u), at(A, v, u)); same(at(V, v, 2 + u), at(C, v, u)); }
    expect(Math.max(...Array.from({ length: U.NbUKnots() - 2 }, (_, i) => U.UMultiplicity(i + 2)))).toBe(2);   // stetige Ableitung am Stoß
    expect(() => S.joinU([A, B], [10, 5])).toThrow(/passen nicht/);
    expect(() => S.joinV(A, C, 1)).toThrow(/passen nicht/);
  });
  it("bandAt: Unter- und Oberseite aus Volumen und Schwerpunkt, auch an einer um 20° geneigten Platte; daneben nichts", () => {
    const { oc } = kit, S = createSurfaces(kit), a = 20 * Math.PI / 180, tr = new oc.gp_Trsf();
    tr.SetRotation(new oc.gp_Ax1(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(0, 0, 1)), a);
    const plate = new oc.BRepBuilderAPI_Transform(box([0, 0, 0], [100, 4, 15]), tr, true, false).Shape(), lo = 50 * Math.tan(a), hi = lo + 4 / Math.cos(a);
    const got = S.bandAt(plate, 50, 7, lo - 1, hi + 1);
    expect(got[0]).toBeCloseTo(lo, 7);
    expect(got[1]).toBeCloseTo(hi, 7);
    expect(S.bandAt(plate, 50, 20, lo - 1, hi + 1)).toBeNull();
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

  describe("Hohlräume füllen (kern.js, fillCavities)", () => {
    const outer = () => box([0, 0, 0], [20, 20, 20]), fill = b => kit.fillCavities(b);
    it("zwei eingeschlossene Räume: gefüllt, eine Schale, außen unverändert", () => {
      const hollow = kit.cut(kit.cut(outer(), box([5, 5, 5], [7, 8, 9])), box([12, 12, 12], [13, 13, 13])), r = fill(hollow);
      expect([kit.parts(hollow, "TopAbs_SHELL").length, kit.parts(r.body, "TopAbs_SHELL").length, kit.parts(r.body, "TopAbs_FACE").length]).toEqual([3, 1, 6]);
      expect(r.volume).toBeCloseTo(25, 6);
      expect(kit.volumeOf(r.body)).toBeCloseTo(8000, 6);
      expect(new kit.oc.BRepCheck_Analyzer(r.body, true, false).IsValid()).toBe(true);
    });
    it("ein nach außen offener Raum bleibt", () => {
      const open = kit.cut(outer(), box([5, 5, 5], [7, 8, 30])), r = fill(open);
      expect([r.volume, r.body === open]).toEqual([0, true]);
    });
    it("zwei getrennte Körper: abgelehnt", () => expect(() => fill(kit.fuse(outer(), box([30, 0, 0], [40, 10, 10])))).toThrow(/2 äußeren Schalen/));
  });
  describe("Vernähen (rippennetz.js)", () => {
    // Querrippe 4 mm dick, Längsrippen enden an ihren Seitenflächen, außen gleich hoch
    const ring = (y0, y1) => box([0, y0, 0], [4, y1, 15]), before = (y, z = 5) => box([-50, y, z], [0, y + 4, 15]), behind = (y, z = 5) => box([4, y, z], [50, y + 4, 15]);
    const one = (b, want) => { expect(kit.parts(b, "TopAbs_SOLID").length).toBe(1); expect(kit.volumeOf(b)).toBeCloseTo(want, 6); expect(new kit.oc.BRepCheck_Analyzer(b, true, false).IsValid()).toBe(true); expect(kit.looseCorner(b).tol).toBeLessThan(1e-5); };
    it("je eine Längsrippe davor und dahinter: ein Körper, keine gemeinsame Fläche mehr", () => {
      const r = sewRibs(kit, [ring(5, 40)], [before(10), behind(10)]);
      expect([r.corners.length, r.rest.length, r.bodies.length]).toEqual([2, 0, 1]);
      one(r.bodies[0], 35 * 4 * 15 + 50 * 40 + 46 * 40);
    });
    it("zwei Längsrippen an derselben Seitenfläche", () => {
      const r = sewRibs(kit, [ring(5, 40)], [behind(20), behind(10)]);
      expect([r.corners.length, r.bodies.length]).toEqual([2, 1]);
      one(r.bodies[0], 35 * 4 * 15 + 2 * 46 * 40);
    });
    it("eine Querrippe oben, eine unten: getrennt bleiben zwei Körper, über eine Seitenrippe verbunden wird es einer ohne Fläche in y = 0", () => {
      const rings = [ring(0, 40), ring(-40, 0)], apart = sewRibs(kit, rings, [behind(10), behind(-14)]);
      expect(apart.bodies.length).toBe(2);
      for (const b of apart.bodies) one(b, 40 * 4 * 15 + 46 * 40);
      const net = kit.fuseConnected([behind(10), behind(-14), box([30, -20, 5], [34, 20, 12])]), whole = sewRibs(kit, rings, net);
      expect([net.length, whole.corners.length, whole.bodies.length]).toEqual([1, 2, 1]);
      one(whole.bodies[0], 80 * 4 * 15 + 2 * 46 * 40 + 32 * 4 * 7);
    });
    it("Querrippe ohne Längsrippe und Längsrippe ohne passende Stirn bleiben, wie sie sind", () => {
      const r = sewRibs(kit, [ring(5, 40)], [box([10, 10, 5], [50, 14, 15])]);
      expect([r.corners.length, r.rest.length, r.bodies.length]).toEqual([0, 1, 1]);
      one(r.bodies[0], 35 * 4 * 15);
    });
    it("Längsrippe niedriger als die Querrippe: keine gemeinsame Außenkante, mit Grund abgelehnt", () => {
      expect(() => sewRibs(kit, [ring(5, 40)], [box([4, 10, 5], [50, 14, 14])])).toThrow(/0 gemeinsame Außenkanten/);
    });
  });
});
