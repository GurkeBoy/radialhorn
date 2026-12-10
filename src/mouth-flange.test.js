/**
 * Mundflansch an den Formen mit ebener Mundkante (rund, oval, rechteckig): Umriss, Lochbild, Senkungen, Netze und STEP.
 */
import { describe, it, expect } from "vitest";
import { createGeometryEngine, exportDesign } from "./geometry.js";
import { DESIGN_DEFAULTS } from "./project.js";
import { buildShell } from "./bodies.js";
import { triangulate } from "./horn-mesh.js";
import { holePositions } from "./mouth-flange.js";
import { edgeCheck, signedVolume, trianglesOf } from "./test-helpers.js";
import { hornStep } from "./export/step.js";
import { buildDXF, ALL_LAYERS } from "./export/dxf.js";
import { buildDatasheet } from "./export/pdf.js";
import { shellPlanOutline } from "./horn-mesh.js";

const RT = DESIGN_DEFAULTS.throatDiam / 2, T = 10;
const engine = createGeometryEngine();
const solve = extra => engine({ ...DESIGN_DEFAULTS, showWandstaerke: true, wandstaerke: T, mouthFlangeOn: true, ...extra }).values;
const shellOf = g => buildShell(g.s, RT, null, null, T, g.flange);

describe("Lochbild", () => {
  it("je Seite mit Ecklöchern: 2·nx + 2·(ny − 2), symmetrisch auf der Lochlinie", () => {
    const holes = holePositions({ mode: "sides", nx: 4, ny: 3 }, 200, 100, 20, 12);
    expect(holes).toHaveLength(10);
    for (const [x, y] of holes) {
      expect(holes.some(([a, b]) => Math.abs(a + x) < 1e-9 && Math.abs(b - y) < 1e-9)).toBe(true);
      expect(Math.abs(x)).toBeLessThanOrEqual(188 + 1e-9);
      expect(Math.abs(y)).toBeLessThanOrEqual(88 + 1e-9);
    }
  });
  it("gleichmäßig: gleiche Anzahl, auf dem Kreis gleiche Winkel", () => {
    const holes = holePositions({ mode: "even", count: 6, angle: 0 }, 100, 100, 100, 10);
    expect(holes).toHaveLength(6);
    holes.forEach(([x, y], i) => {
      expect(Math.hypot(x, y)).toBeCloseTo(90, 9);
      expect(Math.cos(Math.atan2(y, x) - i * Math.PI / 3)).toBeCloseTo(1, 9);
    });
  });
});

describe.each([
  ["rechteckig", { hornShape: "box" }],
  ["oval", { hornShape: "oval", mouthHoleMode: "even" }],
  ["rund", { hornShape: "round", mouthHoleMode: "even", mouthFlangeR: 500 }],
  ["rechteckig, scharfe Ecken, ohne Senkung", { hornShape: "box", boxCorner: 0, mouthFlangeR: 0, mouthSinkOn: false }],
  ["rund, dicke Wand und weiter Winkel", { hornShape: "round", roundAngle: 150, roundL: 150, mouthFlangeT: 6, wandstaerke: 25, mouthFlangeW: 40 }],
  ["rechteckig mit Throat-Flansch", { hornShape: "box", flangeOn: true }],
])("Schale mit Mundflansch: %s", (_, extra) => {
  const g = solve(extra), shell = shellOf(g), m = g.mouthFlange;

  it("geschlossen, gleichsinnig, nirgends vor der Mundebene; STEP baut", () => {
    expect(edgeCheck(trianglesOf(shell))).toEqual({ open: 0, flipped: 0 });
    expect(signedVolume(trianglesOf(shell))).toBeGreaterThan(0);
    const z = shell.surfaces.flatMap(triangulate).flat().map(p => p[2]);
    expect(z.reduce((a, b) => Math.max(a, b))).toBeCloseTo(m.z1, 6);
    expect(() => hornStep({ s: g.s, rt: RT, wall: g.wall, flange: g.flange }, { fileName: "t.step", date: "2026-12-03T12:00:00" })).not.toThrow();
  });

  it("Löcher sitzen im Ring, Senkungen als Kegelflächen im STEP", () => {
    expect(m.holes.length).toBeGreaterThanOrEqual(4);
    expect(m.conflicts).toHaveLength(0);
    // das runde Horn hat zusätzlich eigene Kegelflächen (gerade Wand): gezählt wird der Zuwachs gegenüber Löchern ohne Senkung
    const cones = values => (hornStep({ s: values.s, rt: RT, wall: values.wall, flange: values.flange }, { fileName: "t.step", date: "2026-12-03T12:00:00" }).match(/CONICAL_SURFACE/g) ?? []).length;
    expect(cones(g) - cones(solve({ ...extra, mouthSinkOn: false }))).toBe(m.sinkD ? m.holes.length : 0);
  });
});

describe("Auflösung", () => {
  it("automatisch sitzen die Löcher mittig zwischen Mundöffnung und Außenrand, mit eigenem Wert zählt dieser ab dem Außenrand", () => {
    const g = solve({ hornShape: "box", boxCorner: 0 }), m = g.mouthFlange;
    const top = m.holes.find(([x, y]) => Math.abs(x) < 1e-6 && y > 0);   // 3 je Breitseite: das mittlere oben
    expect(m.halfH - top[1]).toBeCloseTo(top[1] - g.s.yMouth, 6);
    const side = m.holes.reduce((a, b) => b[0] > a[0] ? b : a);
    expect(m.halfW - side[0]).toBeCloseTo(side[0] - g.s.xMouth, 0);
    const own = solve({ hornShape: "box", boxCorner: 0, mouthHoleEdge: 9 }).mouthFlange;
    expect(own.halfH - own.holes.find(([x, y]) => Math.abs(x) < 1e-6 && y > 0)[1]).toBeCloseTo(9, 9);
  });

  it("großer Eckradius: kein Loch entfällt, die Ecklöcher rücken spiegelgleich von der Ecke weg", () => {
    for (const [mouthHoleMode, count] of [["sides", 8], ["even", 12]]) {
      const m = solve({ hornShape: "box", boxCorner: 0, mouthFlangeW: 25, mouthFlangeR: 89, mouthHoleMode, mouthHolesX: 3, mouthHolesY: 3, mouthHoles: 12 }).mouthFlange;
      expect(m.conflicts).toHaveLength(0);
      expect(m.holes).toHaveLength(count);
      for (const [x, y] of m.holes) {
        expect(m.holes.some(([a, b]) => Math.hypot(a + x, b - y) < 0.1)).toBe(true);
        expect(m.holes.some(([a, b]) => Math.hypot(a - x, b + y) < 0.1)).toBe(true);
      }
    }
  });

  it("Senkung höchstens so tief, dass Loch stehen bleibt; zu große Löcher entfallen als Konflikt; Radialhorn hat keinen Mundflansch", () => {
    const thin = solve({ hornShape: "box", mouthFlangeT: 3, mouthSinkD: 20 }).mouthFlange;
    expect(thin.sinkDepth).toBeLessThanOrEqual(3 - 0.8 + 1e-9);
    const crowded = solve({ hornShape: "box", mouthFlangeW: 5, mouthSinkD: 12, mouthHoleEdge: 2 }).mouthFlange;
    expect(crowded.holes).toHaveLength(0);
    expect(crowded.conflicts.length).toBeGreaterThan(0);
    const radial = engine({ ...DESIGN_DEFAULTS, showWandstaerke: true, mouthFlangeOn: true }).values;
    expect(radial.mouthFlange).toBeNull();
    expect(radial.s.mouthFlange).toBeUndefined();
  });
});

describe.each([["rechteckig", "box"], ["rund", "round"]])("Ausgaben: %s", (_, hornShape) => {
  it("DXF mit Mundflansch-Layer, PDF mit Ausschnitt", () => {
    const p = { ...DESIGN_DEFAULTS, showWandstaerke: true, wandstaerke: T, mouthFlangeOn: true, hornShape };
    const g = engine(p).values;
    const design = exportDesign(p, g);
    const circles = buildDXF(design, ALL_LAYERS).match(/CIRCLE\n8\nMundflansch\n/g);
    expect(circles).toHaveLength(3 * g.mouthFlange.holes.length);
    expect(buildDatasheet(design, ALL_LAYERS, new Date("2026-12-03"), "de")).toContain("Ausschnitt Schallwand");
  });
});

it("rundes Horn: der Umriss der Draufsicht endet an der Rückseite der Platte", () => {
  const g = solve({ hornShape: "round" });
  expect(shellPlanOutline(g.s, RT, T).at(-1)[1]).toBeCloseTo(g.mouthFlange.z0, 6);
});
