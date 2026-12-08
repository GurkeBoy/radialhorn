/**
 * Wandrippen auf dem Mantel (mantle-ribs.js) für Oval, Rechteck, Rund und Radial-Ellipse: Auflösen (Spiegelungen, Nummern, Ringe,
 * Kreuzungen), geschlossene Körper, Kehle voll bis in den Zylinder, Stirnen bis oben im Zylinder, Bohrungen frei, STEP baut,
 * Volumen (Überlappung an Kreuzungen und Zylindern wie am Netz gemessen) und Einstellungen.
 */
import { describe, it, expect } from "vitest";
import { createGeometryEngine } from "./geometry.js";
import { DESIGN_DEFAULTS, checkDesignValue } from "./project.js";
import { buildShell } from "./bodies.js";
import { makeProfile } from "./horn-math.js";
import { triangulate } from "./horn-mesh.js";
import { edgeCheck } from "./test-helpers.js";
import { computeVolumes } from "./volume.js";
import { hornStep } from "./export/step.js";
import { resolveMantleRibs, rayIndex, checkMantleLong, spreadMantleLong, MANTLE_LONG_DEFAULT, mantleRibBodies } from "./mantle-ribs.js";
import { surfaceTriangles } from "./flange-ribs.js";
import { ovalMantle } from "./oval-mesh.js";

const BASE = { ...DESIGN_DEFAULTS, showWandstaerke: true, wandstaerke: 4, wallRibsOn: true, wallRibCrossOn: true };

/** Entwurf aus Reglerwerten: Lösung, aufgelöste Rippen und Schale samt Rippenkörpern. */
function design(over) {
  const p = { ...BASE, ...over };
  const { values: v } = createGeometryEngine()(p);
  const rt = p.throatDiam / 2;
  const profile = v.s.oval ? null : makeProfile(v.s, rt, p.hMouth, p.curve, p.hypexT, v.fillet);
  const d = { s: v.s, rt, hMouth: p.hMouth, curve: p.curve, hypexT: p.hypexT, profile, fillet: v.fillet, wall: v.wall, flange: v.flange, edgeR: 0, morph: null, wallRibs: v.wallRibs };
  const g = buildShell(v.s, rt, profile, v.fillet, v.wall, v.flange, 0, null, undefined, null, v.wallRibs);
  return { p, v, d, g };
}

/** Körper der Rippen und Zylinder (je Name bzw. body) als Dreiecke. */
function bodiesOf(g) {
  const out = new Map();
  for (const f of g.surfaces.filter(x => x.mantle)) {
    const k = f.body ?? f.name;
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(...triangulate(f));
  }
  return out;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mean = pts => [0, 1, 2].map(i => pts.reduce((s, q) => s + q[i], 0) / pts.length);
/** Liegt P im geschlossenen Körper (Strahl, Zahl der Schnitte ungerade)? */
function inside(tris, P) {
  const D = [0.5773, 0.5774, 0.5775];
  let n = 0;
  for (const [a, b, c] of tris) {
    const e1 = sub(b, a), e2 = sub(c, a), h = cross(D, e2), det = dot(e1, h);
    if (Math.abs(det) < 1e-14) continue;
    const s = sub(P, a), u = dot(s, h) / det;
    if (u < 0 || u > 1) continue;
    const q = cross(s, e1), w = dot(D, q) / det;
    if (w < 0 || u + w > 1) continue;
    if (dot(e2, q) / det > 0) n++;
  }
  return n % 2 === 1;
}

/** Alle Schnitte der Geraden O + t·D mit den Dreiecken, aufsteigend. */
function hitsAlong(O, D, tris) {
  const out = [];
  for (const [a, b, c] of tris) {
    const e1 = sub(b, a), e2 = sub(c, a), h = cross(D, e2), det = dot(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const s = sub(O, a), u = dot(s, h) / det;
    if (u < 0 || u > 1) continue;
    const q = cross(s, e1), w = dot(D, q) / det;
    if (w < 0 || u + w > 1) continue;
    out.push(dot(e2, q) / det);
  }
  return out.sort((x, y) => x - y);
}

/**
 * Überlappung (Σ − Vereinigung) der Körper über der Außenwand um C, am Netz gemessen: Säulen entlang der Normalen N (je Zelle
 * zufällig versetzt, fester Startwert), exakt mit den Dreiecken geschnitten.
 */
function meshOverlap(bodies, outerTris, C, N, half, step) {
  const E = (() => { const a = cross(N, Math.abs(N[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]), l = Math.hypot(...a); return a.map(x => x / l); })(), F = cross(N, E);
  const near = tris => tris.filter(t => t.some(p => Math.hypot(...sub(p, C)) < 2 * half + 25));
  const loc = bodies.map(near).filter(t => t.length), shell = near(outerTris), n = Math.round(2 * half / step);
  let seed = 12345, vol = 0;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) {
    const u = -half + (i + rnd()) * step, w = -half + (k + rnd()) * step;
    const O = [0, 1, 2].map(d => C[d] + u * E[d] + w * F[d] - 15 * N[d]);
    const sh = hitsAlong(O, N, shell).filter(t => t < 25);
    if (!sh.length) continue;
    const wall = sh.at(-1), ev = [];
    for (const tris of loc) {
      const h = hitsAlong(O, N, tris);
      for (let m = 0; m + 1 < h.length; m += 2) { const a = Math.max(h[m], wall), b = h[m + 1]; if (b > a) ev.push([a, 1], [b, -1]); }
    }
    ev.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    let cnt = 0, last = 0;
    for (const [t, d] of ev) { if (cnt > 1) vol += (cnt - 1) * (t - last) * step * step; cnt += d; last = t; }
  }
  return vol;
}

describe("Mantelrippen: Auflösen", () => {
  const { v } = design({ hornShape: "oval" });
  const mantle = ovalMantle(v.s, 4, 0);
  it("Spiegelungen ausgeschrieben, Nummern L1 … und Q1 …, Kreuzungen L…Q…", () => {
    const r = resolveMantleRibs({
      thickness: 4, height: 12,
      long: [{ angle: 90, from: 0, to: 300, mirror: "tb" }, { angle: 30, from: 50, to: 250, mirror: "both" }, { angle: 0, from: 10, to: 11, mirror: "none" }],
      rings: { count: 3, from: 100, to: 250, mode: "wave" }, bosses: { all: false, ids: ["L1Q2"], boss: { d: 12, h: 15, bore: 5, depth: 8 } },
    }, mantle);
    expect(r.long.map(l => [l.id, l.angle])).toEqual([["L1", 90], ["L2", 270], ["L3", 30], ["L4", 150], ["L5", 330], ["L6", 210]]);
    expect(r.longOf).toEqual([2, 4, 0]);   // der letzte Eintrag ist zu kurz
    expect(r.rings.map(q => [q.id, q.z])).toEqual([["Q1", 100], ["Q2", 175], ["Q3", 250]]);
    expect(r.crossings).toHaveLength(18);
    expect(r.bosses.map(b => b.id)).toEqual(["L1Q2"]);
  });
  it("Ringe bleiben vor dem Mund (mit Zylindern: Radius + 1 mm)", () => {
    const r = resolveMantleRibs({ thickness: 4, height: 12, long: [], rings: { count: 2, from: 100, to: 400, mode: "wave" }, bosses: { all: true, ids: [], boss: { d: 20, h: 15, bore: 5, depth: 8 } } }, mantle);
    expect(r.rings.at(-1).z).toBeCloseTo(mantle.L - 11, 9);
  });
  it("Strahlabfrage: nächster Treffer, auch mit großen Dreiecken", () => {
    const hit = rayIndex([[[-500, -500, 0], [500, -500, 0], [0, 500, 0]], [[-500, -500, 5], [500, -500, 5], [0, 500, 5]]]);
    expect(hit([1, 2, 20], [0, 0, -1], 100)).toBeCloseTo(15, 9);
    expect(hit([1, 2, 3], [0, 0, -1], 100)).toBeCloseTo(3, 9);
    expect(hit([1, 2, 20], [0, 0, -1], 10)).toBeNull();
  });
});

describe("Mantelrippen: Körper", () => {
  for (const [label, over] of [
    ["Oval, Ringe auf der Wellenfront", { hornShape: "oval" }],
    ["Rechteck, ebene Ringe", { hornShape: "box", wallRibRingMode: "plane" }],
    ["Rund", { hornShape: "round" }],
    ["Radial-Ellipse", { hornShape: "radial", crossShape: "ellipse" }],
  ]) {
    it(`${label}: alle Körper geschlossen, Zylinder an allen Kreuzungen, STEP baut`, () => {
      const { d, g, v } = design({ ...over, wallRibCrossBossOn: true, wallRibLongRootR: 2, wallRibLongHeadR: 1 });
      expect(v.wallRibs.mantle).toBe(true);
      const bodies = bodiesOf(g);
      expect(g.wallRibs.count).toBeGreaterThanOrEqual(8);
      expect(g.wallRibs.bosses).toBe(8);
      expect(g.wallRibs.droppedBosses + g.wallRibs.droppedRings).toBe(0);
      for (const [name, tris] of bodies) {
        const r = edgeCheck(tris);
        expect(r.open + r.flipped, name).toBe(0);
      }
      expect(() => hornStep(d, { fileName: "test.step" })).not.toThrow();
    });
  }

  it("Bohrungen frei: kein Punkt der Bohrung liegt in einer Rippe (Oval und Rechteck)", () => {
    for (const hornShape of ["oval", "box"]) {
      const { g } = design({ hornShape, wallRibCrossBossOn: true, wallRibLongRootR: 3, wallRibCrossEdgesLikeLong: true, wallRibCrossBoreDepth: 20 });
      const ribs = [...bodiesOf(g)].filter(([name]) => !/Boss/.test(name)).map(([, tris]) => tris);
      const bores = g.surfaces.filter(f => /^mantleBoss.*\.bohrung$/.test(f.name));
      expect(bores.length).toBe(8);
      for (const f of bores) {
        const ground = mean(triangulate(g.surfaces.find(x => x.name === f.name.replace("bohrung", "grund"))).flat());
        const ring = f.grid[1].slice(0, -1), top = mean(ring), A0 = sub(top, ground), len = Math.hypot(...A0), A = A0.map(x => x / len);
        for (let i = 1; i < 10; i++) for (const p of ring.filter((_, k) => k % 6 === 0)) {
          // Punkte innen in der Bohrung (90 % des Radius) zwischen Grund und Deckel
          const P = [0, 1, 2].map(j => ground[j] + A[j] * len * i / 10 + 0.9 * (p[j] - top[j]));
          for (const tris of ribs) expect(inside(tris, P)).toBe(false);
        }
      }
    }
  });

  it("Kehle läuft voll bis in den Zylinder: Fuß direkt am Mantel so breit wie weit davor", () => {
    const { g, v } = design({ hornShape: "oval", wallRibCrossBossOn: true, wallRibLongRootR: 3, wallRibCrossOn: true, wallRibCrossCount: 1, wallRibCrossFrom: 180 });
    g.s = v.s;
    const boss = g.surfaces.find(f => f.name === "mantleBossL1Q1.mantel"), C = mean(boss.grid[0].slice(0, -1));
    const R = Math.hypot(...sub(boss.grid[0][0], C));
    // Rippe L1 (oben): Breite quer (x) im Schnitt z = konst. 0,2 mm über der Außenfläche (Kehlenfüße)
    const rib = [...bodiesOf(g)].filter(([name]) => /^mantleLongL1_/.test(name)).flatMap(([, tris]) => tris);
    const mantle = ovalMantle(g.s ?? design({ hornShape: "oval" }).v.s, 4, 0);
    const width = z => {
      const h = mantle.at(z, Math.PI / 2).P[1] + 0.2, xs = [];
      for (const tri of rib) {
        const seg = [];
        for (let e = 0; e < 3; e++) {
          const a = tri[e], b = tri[(e + 1) % 3];
          if ((a[2] - z) * (b[2] - z) < 0) { const u = (z - a[2]) / (b[2] - a[2]); seg.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]); }
        }
        if (seg.length === 2 && (seg[0][1] - h) * (seg[1][1] - h) < 0) xs.push(seg[0][0] + (seg[1][0] - seg[0][0]) * (h - seg[0][1]) / (seg[1][1] - seg[0][1]));
      }
      return Math.max(...xs) - Math.min(...xs);
    };
    const near = width(C[2] - R - 0.4), far = width(C[2] - R - 20);
    expect(far).toBeGreaterThan(4 + 2);   // Kehle vorhanden (0,2 mm über der glatten Fläche schon schmaler als t + 2·rW)
    expect(near).toBeGreaterThan(far - 0.5);
  });

  it.each([
    ["Oval", { hornShape: "oval" }, 32], ["Rechteck, ebene Ringe (hinter dem Ring am Mund kein Längsstück)", { hornShape: "box", wallRibRingMode: "plane" }, 28],
    ["Rund (Längsrippen enden am zweiten Ring)", { hornShape: "round" }, 28], ["Radial-Ellipse (ebenso)", { hornShape: "radial", crossShape: "ellipse" }, 28],
  ])("%s: Stirnen bis oben im Zylinder, auch auf stark gekrümmter Wand (kein Spalt zwischen Rippe und Zylinder)", (_, over, pieces) => {
    const { g } = design({ ...over, wallRibCrossBossOn: true, wallRibLongRootR: 2 });
    const ribs = [...bodiesOf(g)].filter(([name]) => !/Boss/.test(name));
    const bosses = g.surfaces.filter(f => /^mantleBoss.*\.mantel$/.test(f.name));
    expect(bosses.length).toBe(8);
    let checked = 0;
    for (const boss of bosses) {
      const low = mean(boss.grid[0].slice(0, -1)), top = mean(boss.grid.at(-1).slice(0, -1));
      const A0 = sub(top, low), A = A0.map(x => x / Math.hypot(...A0)), R = Math.hypot(...sub(boss.grid[0][0], low));
      for (const [name, tris] of ribs) {
        // Punkte der Rippe nahe der Achse; davon das oberste Stück (1,5 mm unter ihrer Oberkante dort) muss im Zylinder liegen
        const pts = tris.flat().map(p => { const d = sub(p, top), n = dot(d, A); return { n, r: Math.sqrt(Math.max(0, dot(d, d) - n * n)) }; })
          .filter(o => o.r < R + 3 && o.n < 1 && o.n > -25);
        if (!pts.length) continue;
        checked++;
        const nTop = Math.max(...pts.map(o => o.n));
        expect(Math.min(...pts.filter(o => o.n > nTop - 1.5).map(o => o.r)), `${boss.name} ${name}`).toBeLessThan(R - 0.5);
      }
    }
    expect(checked).toBe(pieces);   // je Zylinder zwei Längs- und zwei Ringstücke (wo eine Längsrippe dort endet: eins)
  });

  it("Überlappung je Kreuzung und Zylinder wie am Netz gemessen (Oval oben und an der stark gekrümmten Seite)", () => {
    for (const wallRibCrossBossOn of [true, false]) {
      const { g, v } = design({ hornShape: "oval", wallRibCrossBossOn, wallRibLongRootR: 2, wallRibLongHeadR: 1 });
      const outerTris = surfaceTriangles(g.surfaces.filter(f => /^outer\./.test(f.name)));
      const mantle = { ...ovalMantle(v.s, v.wall, v.flange ? v.flange.thickness : 0), flanges: { throat: !!v.flange, mouth: !!v.s.mouthFlange } };
      const set = mantleRibBodies(v.wallRibs, mantle, outerTris, v.wall);
      const groups = new Map();
      for (const f of set.surfaces) { const k = f.body ?? f.name; (groups.get(k) ?? groups.set(k, []).get(k)).push(...triangulate(f)); }
      for (const id of ["L1Q1", "L3Q1"]) {
        const c = v.wallRibs.crossings.find(x => x.id === id);
        const l = v.wallRibs.long.find(x => x.id === c.long), q = v.wallRibs.rings.find(x => x.id === c.ring);
        const { P: C, N } = mantle.at(q.z, l.phi);
        const ref = meshOverlap([...groups.values()], outerTris, C, N, 8, 0.25);
        const got = set.joints.find(j => j.id === id).overlap;
        expect(Math.abs(got - ref) / ref, `${id} ${wallRibCrossBossOn ? "mit" : "ohne"} Zylinder: ${got.toFixed(1)} gegen ${ref.toFixed(1)} mm³`).toBeLessThan(0.06);
      }
    }
  }, 60000);

  it("Volumen: Schale mit Rippen = ohne + Körper − Überlapp; Überlapp plausibel (eingebettet, Kreuzungen, Zylinder)", () => {
    const over = { hornShape: "oval", wallRibCrossBossOn: true };
    const a = design(over), b = design({ ...over, wallRibsOn: false });
    const va = computeVolumes(a.d), vb = computeVolumes(b.d);
    expect(va.shell - vb.shell).toBeCloseTo(va.wallRibs.volume - va.wallRibs.overlap, 3);
    expect(va.wallRibs.overlap / va.wallRibs.volume).toBeGreaterThan(0.05);
    expect(va.wallRibs.overlap / va.wallRibs.volume).toBeLessThan(0.4);
  });
});

describe("Mantelrippen: Einstellungen", () => {
  it("Längsrippenliste wird geprüft, ungültige Einträge entfallen bzw. bekommen den Standard", () => {
    expect(checkMantleLong([MANTLE_LONG_DEFAULT])).toEqual({ value: [MANTLE_LONG_DEFAULT], invalid: false });
    expect(checkMantleLong("x").invalid).toBe(true);
    const r = checkMantleLong([{ angle: 10, from: 0, to: 100, mirror: "quer" }, null, { angle: "a", from: 1, to: 2, mirror: "lr" }]);
    expect(r.invalid).toBe(true);
    expect(r.value).toEqual([{ angle: 10, from: 0, to: 100, mirror: MANTLE_LONG_DEFAULT.mirror }, { angle: MANTLE_LONG_DEFAULT.angle, from: 1, to: 2, mirror: "lr" }]);
    expect(checkDesignValue("wallRibMantleLong", [{ angle: 0, from: 0, to: 50, mirror: "none" }]).invalid).toEqual([]);
    expect(checkDesignValue("wallRibRingMode", "schief").invalid).toEqual(["wallRibRingMode"]);
  });
  it("gleichmäßig verteilen: Abstand 360°/n ab dem ersten, ohne Spiegelung", () => {
    const list = [{ angle: 90, from: 0, to: 100, mirror: "tb" }, { angle: 0, from: 5, to: 50, mirror: "lr" }, { angle: 0, from: 0, to: 1, mirror: "none" }];
    expect(spreadMantleLong(list).map(r => [r.angle, r.mirror, r.from])).toEqual([[90, "none", 0], [-150, "none", 5], [-30, "none", 0]]);
  });
});
