import { describe, it, expect } from "vitest";
import { createGeometryEngine } from "../../src/geometry.js";
import { DESIGN_DEFAULTS } from "../../src/project.js";
import { wallPoint } from "../../src/horn-math.js";
import { areaCurve } from "../../src/simulation.js";
import { solveLaplace, energyCurve } from "./laplace.js";
import { blockMesh, solveLaplace3d, rimLevel, volumesBelow, frontArea, energyCurve3d, endRadius } from "./laplace3d.js";
import { roundMesh } from "./grids3d.js";
import { sectionsOf, solveShape, hornFrom } from "./shapes.js";

const at = ({ x, S }, pos) => {
  let i = 1;
  while (i < x.length - 1 && x[i] < pos) i++;
  return S[i - 1] + (pos - x[i - 1]) / (x[i] - x[i - 1]) * (S[i] - S[i - 1]);
};

describe("Laplace-Wellenfronten in 3D", () => {
  it("Kanal mit Rechteckquerschnitt: Leitwert, Volumen und ebene Fronten exakt", () => {
    const sol = solveLaplace3d(blockMesh({ ns: 21, nu: 5, nv: 4, node: (i, j, k) => [i / 2, j / 4 * 3, k / 3 * 2] }));
    const S = 4 * 3 * 2;                                          // vier Viertel zu 3 × 2
    expect(sol.Q).toBeCloseTo(S / 10, 6);
    expect(frontArea(sol, 0.37)).toBeCloseTo(S, 6);
    const volumes = volumesBelow(sol, [0, 0.2, 0.55, 1]);
    [0, 0.2, 0.55, 1].forEach((level, i) => expect(volumes[i]).toBeCloseTo(S * 10 * level, 3));
    const curve = energyCurve3d(sol, 1, 20);
    for (const v of curve.S) expect(v / S).toBeCloseTo(1, 4);
    expect(curve.x.at(-1)).toBeCloseTo(10, 4);
  });

  const engine = createGeometryEngine();

  it("rundes Horn: dieselbe Flächenkurve wie die 2D-Rechnung, Abschlussradius nahe an der halben Kugel", () => {
    const input = { ...DESIGN_DEFAULTS, hornShape: "round", openingAngle: 60, L: 300, Lt: 60 };
    const { s } = engine(input).values;
    const rt = input.throatDiam / 2, wall = [[0, rt]];
    for (let i = 1; i <= 300; i++) {
      const z = s.zMouth * i / 300, x = wallPoint(s, () => rt, z).xWall;
      if (z - wall.at(-1)[0] > 1e-9) wall.push([z, x]);
    }
    const two = energyCurve(solveLaplace({ wall, weight: (x, y) => 2 * Math.PI * y, nx: 120, ny: 17, outside: 8, nOut: 40 }));
    const { mesh, mouth, ...outer } = roundMesh({ wall, nx: 80, n: 11, nOut: 35 });
    const sol = solveLaplace3d(mesh), three = energyCurve3d(sol, rimLevel(sol, mouth));
    const S = three.S.at(-1);
    expect(Math.abs(endRadius(sol, rimLevel(sol, mouth), S, outer) / Math.sqrt(S / (2 * Math.PI)) - 1)).toBeLessThan(0.05);
    expect(three.x.at(-1) / two.x.at(-1)).toBeCloseTo(1, 1);
    for (const share of [0, 0.1, 0.25, 0.5, 0.75, 0.9]) {
      const pos = share * two.x.at(-1);
      expect(Math.abs(at(three, pos) / at(two, pos) - 1)).toBeLessThan(0.005);
    }
  });

  it.each([
    ["radial", {}], ["radial ohne Traktrix", { Lt: 0 }], ["radial lange Traktrix", { Lt: 2000 }],
    ["radial, runder Throat und Mundecken", { morphOn: true, mouthRoundOn: true, mouthRoundR: 40 }],
    ["oval", { hornShape: "oval" }], ["rechteckig", { hornShape: "box" }], ["rechteckig mit scharfen Ecken", { hornShape: "box", boxCorner: 0 }],
  ])("%s: Gitter ohne Falten, am Hals die Halsfläche der App, Fläche am Ende viel größer", (_, design) => {
    const input = { ...DESIGN_DEFAULTS, showRaumecke: false, ...design };
    const g = engine(input).values;
    const { sections, s, profile, rt } = sectionsOf(g, input, 80);
    const curve = solveShape(sections, { nu: 17, nv: 9, nOut: 35 });
    expect(curve.S[0] / (areaCurve(s, rt, profile, undefined, g.morph).S[0] * 1e6)).toBeCloseTo(1, 2);
    expect(curve.S.every(v => v > 0 && Number.isFinite(v))).toBe(true);
    expect(curve.S.at(-1)).toBeGreaterThan(20 * curve.S[0]);
    // Abschlussradius in der Größenordnung der halben Kugel gleicher Fläche
    expect(curve.radius / Math.sqrt(curve.S.at(-1) / (2 * Math.PI))).toBeGreaterThan(0.7);
    expect(curve.radius / Math.sqrt(curve.S.at(-1) / (2 * Math.PI))).toBeLessThan(1.15);
    // die Beschreibung für die 3D-Referenz kennt denselben Hals: Mitte offen, außerhalb fest
    const horn = hornFrom(g, input);
    expect(horn.top(0, 0.0005) * 1000).toBeGreaterThan(0.99 * rt);
    expect(horn.top(1.2 * rt / 1000, 0.0005)).toBe(0);
  });
});
