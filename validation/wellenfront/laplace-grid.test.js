// 3D-Löser auf dem rechtwinkligen Gitter: Kanal exakt, mouthLoad, offenes Rohr, frei stehend, Raumecke, rundes Horn gegen die 2D-Rechnung, alle Bauformen
import { describe, it, expect } from "vitest";
import { createGeometryEngine } from "../../src/geometry.js";
import { DESIGN_DEFAULTS } from "../../src/project.js";
import { wallPoint } from "../../src/horn-math.js";
import { areaCurve, mouthLoad } from "../../src/simulation.js";
import { solveLaplace, energyCurve } from "./laplace.js";
import { solveLaplaceGrid, volumesBelowGrid, gridCurve } from "../../src/wavefront/laplace.js";
import { gradedEdges, bothSides, downTo } from "../../src/wavefront/grid.js";
import { hornOf } from "./horn.js";

const at = ({ x, S }, pos) => {
  let i = 1;
  while (i < x.length - 1 && x[i] < pos) i++;
  return S[i - 1] + (pos - x[i - 1]) / (x[i] - x[i - 1]) * (S[i] - S[i - 1]);
};

describe("Laplace-Wellenfronten auf dem rechtwinkligen Gitter", () => {
  it("Gitterachse: fein am Anfang, dann h, jenseits von core bis hMax", () => {
    const { edges } = gradedEdges({ h0: 1, h: 4, core: 20, hMax: 10, end: 80 });
    const steps = edges.slice(1).map((e, i) => e - edges[i]);
    expect(steps[0]).toBeCloseTo(1, 9);
    expect(Math.max(...steps.filter((_, i) => edges[i] < 20))).toBeLessThanOrEqual(4 + 1e-9);
    expect(Math.max(...steps)).toBeLessThanOrEqual(10 + 1e-9);
    expect(edges.at(-1)).toBeGreaterThanOrEqual(80 - 1e-9);
  });

  it("Kanal mit Rechteckquerschnitt (Wände mitten in den Zellen): Leitwert und Volumen exakt", () => {
    const axis = (h, end) => gradedEdges({ h0: h, h, core: end, hMax: h, end });
    // die Kugelfläche mit riesigem Radius ist hier eine Ebene zwischen den Zellmitten z = 9,75 und 10,25
    const far = 1e6, sol = solveLaplaceGrid({
      top: x => x < 3.25 ? 2.2 : 0, centre: 10.2 - far, far,
      axes: { x: axis(0.5, 4), y: axis(0.5, 3), z: axis(0.5, 11) },
    });
    const S = 4 * 3.25 * 2.2;                          // quer zählen sechs Stützstellen je Zelle: 3,25 trifft sie genau
    expect(sol.Q / (S / 10.25)).toBeCloseTo(1, 4);
    const [half] = volumesBelowGrid(sol, [0.5]);
    expect(half / (S * 10.25 / 2)).toBeCloseTo(1, 2);
  });

  it("Abschluss am Mund: Luftmasse und Strahlungswiderstand bei tiefen, freie Ausbreitung bei hohen Frequenzen, nie aktiv", () => {
    const S = 0.2, radius = 0.15;
    for (const solidAngle of [2 * Math.PI, Math.PI]) {
      const k = 1e-3, low = mouthLoad(k, S, radius, solidAngle);
      expect(low.im / (k * radius)).toBeCloseTo(1, 5);
      expect(low.re / (k * k * S / solidAngle)).toBeCloseTo(1, 5);
      const high = mouthLoad(1e5, S, radius, solidAngle);
      expect(high.re).toBeCloseTo(1, 5);
      expect(high.im).toBeCloseTo(0, 3);
      for (let f = 0.1; f < 100; f *= 1.5) expect(mouthLoad(f, S, radius, solidAngle).re).toBeGreaterThan(0);
    }
  });

  // bekannt aus der Literatur: mitschwingende Luft vor einem offenen Rohr 0,61·a (dünne Wand, frei) bis 0,85·a (in der Schallwand)
  it("offenes Rohr: Mündungskorrektur in der Schallwand ≈ 0,8·a, frei stehend mit Wand dazwischen", () => {
    const a = 0.06, L = 0.08, far = 1.2, wall = 0.018;
    const circle = (r, x) => x < r ? Math.sqrt(r * r - x * x) : 0;
    const axis = (core, end) => gradedEdges({ h0: 0.012, h: 0.012, core, hMax: far / 10, end });
    const correction = (top, outer, solidAngle) => {
      const ahead = axis(L + 0.04, L + far + 0.012);
      const sol = solveLaplaceGrid({
        top, outer, centre: L, far,
        axes: { x: axis(0.15, far + 0.012), y: axis(0.15, far + 0.012), z: outer ? bothSides(axis(0.09, far + 0.012 - L), ahead) : ahead },
      });
      const area = 4 * sol.grid.throat.reduce((s, v) => s + v, 0);
      return ((1 / sol.Q + 1 / (solidAngle * far)) * area - L) / a;
    };
    const baffle = correction((x, z) => z >= L ? Infinity : circle(a, x), undefined, 2 * Math.PI);
    const free = correction((x, z) => z < 0 ? 0 : z >= L ? (x < a ? Infinity : 0) : circle(a, x),
      (x, z) => z >= L ? (x < a ? Infinity : 0) : z < -0.05 ? 0 : circle(a + wall, x), 4 * Math.PI);
    expect(baffle).toBeGreaterThan(0.76);
    expect(baffle).toBeLessThan(0.86);
    expect(free).toBeGreaterThan(0.61);
    expect(free).toBeLessThan(0.74);
  }, 120000);

  const engine = createGeometryEngine();

  it("frei stehend: Luft um den Hornkörper und hinter dem Hals, Treiber fest, Abstrahlung in den ganzen Raum", () => {
    const input = { ...DESIGN_DEFAULTS, showRaumecke: false, hornShape: "round", openingAngle: 60, L: 300, Lt: 60 };
    const baffled = hornOf(input, engine), horn = hornOf({ ...input, mount: "free" }, engine), rt = horn.rt;
    expect(horn.solidAngle).toBe(4 * Math.PI);
    expect(horn.back).toBeGreaterThan(0);
    // hinter dem Hals: der Treiber ist fest, darüber Luft
    expect(horn.top(0, -0.01)).toBe(0);
    expect(horn.outer(0, -0.01)).toBeGreaterThan(rt);
    // neben dem Mund ist Luft statt Schallwand
    const beside = horn.size.x + 0.05, behindMouth = horn.centre + 0.01;
    expect(baffled.top(beside, behindMouth)).toBe(Infinity);
    expect(horn.outer(beside, behindMouth)).toBe(0);
    // dazwischen eine Wand, mindestens 18 mm
    expect(horn.outer(0, 0.1) - horn.top(0, 0.1)).toBeGreaterThan(0.0179);
    const free = gridCurve(horn, { h: 0.016 }), wallCurve = gridCurve(baffled, { h: 0.016 });
    expect(free.S[0] / wallCurve.S[0]).toBeCloseTo(1, 2);
    // ohne Schallwand wölbt sich die letzte Front weiter vor
    expect(free.S.at(-1)).toBeGreaterThan(wallCurve.S.at(-1));
  }, 120000);

  it("Raumecke: zwei Wände unter 45° ab der Hut-Spitze, Abstrahlung in den Viertelraum", () => {
    const horn = hornOf({ ...DESIGN_DEFAULTS, showRaumecke: true }, engine), { s } = horn;
    expect(horn.solidAngle).toBe(Math.PI);
    expect(horn.apex).toBeCloseTo(s.hatTipZ / 1000, 9);
    // weit vor dem Mund: innerhalb der Wände Luft, jenseits davon fest
    const z = horn.size.z + 0.5, wall = z - horn.apex;
    expect(horn.top(wall - 0.01, z)).toBe(Infinity);
    expect(horn.top(wall + 0.01, z)).toBe(0);
    const curve = gridCurve(horn, { h: 0.016 });
    // der Viertelraum bremst stärker als der halbe: der Radius der Luftmasse liegt über dem der halben Kugel
    expect(curve.radius).toBeGreaterThan(Math.sqrt(curve.S.at(-1) / (2 * Math.PI)));
  }, 120000);

  it("rundes Horn: dieselbe Flächenkurve wie die unabhängige 2D-Rechnung, Abschlussradius nahe an der halben Kugel", () => {
    const input = { ...DESIGN_DEFAULTS, showRaumecke: false, hornShape: "round", openingAngle: 60, L: 300, Lt: 60 };
    const horn = hornOf(input, engine), { s } = horn, rt = input.throatDiam / 2, wall = [[0, rt]];
    for (let i = 1; i <= 300; i++) {
      const z = s.zMouth * i / 300, x = wallPoint(s, () => rt, z).xWall;
      if (z - wall.at(-1)[0] > 1e-9) wall.push([z, x]);
    }
    const two = energyCurve(solveLaplace({ wall, weight: (x, y) => 2 * Math.PI * y, nx: 120, ny: 17, outside: 8, nOut: 40 }));
    const grid = gridCurve(horn);
    const mm = { x: grid.x.map(v => v * 1000), S: grid.S.map(v => v * 1e6) };
    for (const share of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      const pos = share * two.x.at(-1);
      expect(Math.abs(at(mm, pos) / at(two, pos) - 1)).toBeLessThan(0.02);
    }
    expect(mm.x.at(-1) / two.x.at(-1)).toBeCloseTo(1, 1);
    expect(Math.abs(grid.radius / Math.sqrt(grid.S.at(-1) / (2 * Math.PI)) - 1)).toBeLessThan(0.05);
  }, 120000);

  it("Boden: Höhenachse endet genau am Boden, ohne sehr dünne Schicht", () => {
    const axis = gradedEdges({ h0: 1, h: 4, core: 40, hMax: 10, end: 60 });
    const { edges } = downTo(axis, 30, axis);
    expect(edges[0]).toBe(-30);
    expect(edges).toContain(0);
    const steps = edges.slice(1).map((e, i) => e - edges[i]);
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(1 - 1e-9);
    expect(steps[0]).toBeGreaterThanOrEqual(0.5 * steps[1]);
  });

  // unabhängige Gegenprobe: weit über dem Boden bringt er die Luftmasse des Spiegelbilds im Abstand d = 2H dazu, 1/(Ω·d)
  it("Boden: halber Raumwinkel, gleiche Halsfläche, zusätzliche Luftmasse wie vom Spiegelbild; darf das Horn nicht schneiden", () => {
    const input = { ...DESIGN_DEFAULTS, showRaumecke: false, hornShape: "round", openingAngle: 60, L: 300, Lt: 60 };
    const alone = hornOf(input, engine), floor = hornOf({ ...input, floor: 900 }, engine);
    expect(floor.solidAngle).toBe(alone.solidAngle / 2);
    const mass = ({ x, S, radius }) => x.slice(1).reduce((a, v, i) => a + (v - x[i]) * 2 / (S[i] + S[i + 1]), 0) + radius / S.at(-1);
    const a = gridCurve(alone, { h: 0.016 }), b = gridCurve(floor, { h: 0.016 });
    expect(b.S[0] / a.S[0]).toBeCloseTo(1, 6);
    const mirror = 1 / (alone.solidAngle * 1.8);
    expect(Math.abs(mass(b) - mass(a) - mirror)).toBeLessThan(0.35 * mirror);
    expect(() => hornOf({ ...input, floor: 20 }, engine)).toThrow(/Boden/);
  }, 120000);

  it.each([
    ["radial", {}], ["radial ohne Traktrix", { Lt: 0 }], ["radial lange Traktrix", { Lt: 2000 }],
    ["radial, runder Throat und Mundecken", { morphOn: true, mouthRoundOn: true, mouthRoundR: 40 }],
    ["radial elliptisch", { crossShape: "ellipse" }], ["radial elliptisch, weit und flach", { crossShape: "ellipse", openingAngle: 160, Lt: 100, hMouth: 120 }],
    ["rund", { hornShape: "round", openingAngle: 60, L: 300, Lt: 60 }],
    ["oval", { hornShape: "oval" }], ["rechteckig", { hornShape: "box" }], ["rechteckig mit scharfen Ecken", { hornShape: "box", boxCorner: 0 }],
  ])("%s: am Hals die Halsfläche der App, Fläche am Ende viel größer, Radius plausibel", (_, design) => {
    const input = { ...DESIGN_DEFAULTS, showRaumecke: false, ...design };
    const horn = hornOf(input, engine);
    const curve = gridCurve(horn, { h: 0.016 });
    const rt = input.throatDiam / 2;
    // die Halsfläche der App, bei gerundetem Querschnitt der Kreis des Treiberausgangs
    const app = areaCurve(horn.s, rt, horn.profile, undefined, horn.g.morph).S[0];
    expect(curve.S[0] / app).toBeCloseTo(1, 1);
    expect(curve.S.every(v => v > 0 && Number.isFinite(v))).toBe(true);
    expect(curve.x.every((v, i) => !i || v > curve.x[i - 1])).toBe(true);
    expect(curve.S.at(-1)).toBeGreaterThan(5 * curve.S[0]);
    const ratio = curve.radius / Math.sqrt(curve.S.at(-1) / (2 * Math.PI));
    expect(ratio).toBeGreaterThan(0.7);
    expect(ratio).toBeLessThan(1.15);
    // abgelesene Geometrie: Hals in der Mitte offen, daneben fest, weit vorn offen
    expect(horn.top(0, 0.0005) * 1000).toBeGreaterThan(0.99 * rt);
    expect(horn.top(1.3 * rt / 1000, 0.0005)).toBe(0);
    expect(horn.top(0, horn.size.z + 0.01)).toBe(Infinity);
  }, 120000);
});
