import { describe, it, expect } from "vitest";
import { rimEnd, rimDelta, RIM_MODES } from "./rim.js";
import { createHornMath, solveHorn, makeProfile, throatMorph } from "./horn-math.js";
import { buildShellGeometry, shellPlanOutline, flangeLayout, triangulate, DRAFT_RES } from "./horn-mesh.js";
import { buildRoundShellGeometry, roundFlangeLayout } from "./round-mesh.js";
import { edgeCheck } from "./test-helpers.js";
import { createGeometryEngine } from "./geometry.js";
import { DESIGN_DEFAULTS } from "./project.js";
import { hornStep } from "./export/step.js";

const RT = 25.4;
const deg = a => a * Math.PI / 180;
const MODES = [["wall", 0], ["plane", 0], ["angle", 0], ["angle", 30], ["angle", 60], ["angle", 80]];
const rimOf = (mode, angle) => ({ mode, angle: deg(angle) });

describe("Mundabschluss: Außenkante (rim.js)", () => {
  const M = [100, 300], t = 12;
  // Abstand eines Punkts von der Wandgeraden durch M (Richtung (sin α, cos α)), positiv nach außen
  const distFromWall = (P, alpha) => (P[0] - M[0]) * Math.cos(alpha) - (P[1] - M[1]) * Math.sin(alpha);

  it("senkrecht zur Wand: M + t·(cos α, −sin α); Mundebene: gleiche z wie die Mundkante; Winkel: auf der Außenparallelen unter δ", () => {
    for (const a of [20, 40, 70, 80]) {
      const alpha = deg(a);
      const w = rimEnd(M, alpha, t, rimDelta(null, alpha));
      expect(w[0]).toBeCloseTo(M[0] + t * Math.cos(alpha), 9);
      expect(w[1]).toBeCloseTo(M[1] - t * Math.sin(alpha), 9);
      const plane = rimEnd(M, alpha, t, rimDelta({ mode: "plane" }, alpha));
      expect(plane[1]).toBeCloseTo(M[1], 9);
      expect(plane[0]).toBeCloseTo(M[0] + t / Math.cos(alpha), 9);
      for (const d of [0, 10, 30, 60, 80]) {
        const E = rimEnd(M, alpha, t, deg(d));
        expect(distFromWall(E, alpha)).toBeCloseTo(t, 9);                               // auf der Außenparallelen
        expect(Math.atan2(M[1] - E[1], E[0] - M[0])).toBeCloseTo(deg(d), 9);             // Richtung der Stirnfläche
      }
    }
  });

  it("Winkel wird auf 0° … 80° begrenzt; ohne rim gilt senkrecht zur Wand; hinter dem Beginn der Außenparallelen: dieser Punkt", () => {
    expect(rimDelta({ mode: "angle", angle: deg(-30) }, 1)).toBe(0);
    expect(rimDelta({ mode: "angle", angle: deg(120) }, 1)).toBeCloseTo(deg(80), 12);
    expect(rimDelta(null, 0.7)).toBe(0.7);
    expect(RIM_MODES).toEqual(["plane", "wall", "angle"]);
    const alpha = deg(50), wallEnd = [M[0] + t * Math.cos(alpha), M[1] - t * Math.sin(alpha)];
    const S = [wallEnd[0] - 3 * Math.sin(alpha), wallEnd[1] - 3 * Math.cos(alpha)];   // Außenparallele beginnt 3 mm vor E_wall
    expect(rimEnd(M, alpha, t, deg(80), S)).toEqual(S);
    expect(rimEnd(M, alpha, t, deg(30), S)[0]).toBeGreaterThan(wallEnd[0]);          // vor E_wall: kein Eingriff
  });
});

describe("Mundabschluss: rundes Horn", () => {
  const SHAPES = {
    "Traktrix + gerade Wand": () => ({ ...createHornMath(70).solveHorn(500, 60, RT, 0, 0), round: true }),
    "Traktrix bis zum Mund (keine gerade Wand)": () => { const m = createHornMath(60); return { ...m.solveHorn(150, m.maxLt(150, RT, 0, 0), RT, 0, 0), round: true }; },
    "weiter Winkel": () => ({ ...createHornMath(160).solveHorn(250, 40, RT, 0, 0), round: true }),
  };
  for (const [name, make] of Object.entries(SHAPES)) for (const t of [3, 12]) for (const [mode, angle] of MODES) {
    it(`${name}, t = ${t}, ${mode}${mode === "angle" ? " " + angle + "°" : ""}: geschlossen und gleichsinnig; Außenkante wie rimEnd`, () => {
      const s = { ...make(), rim: rimOf(mode, angle) };
      const geo = buildRoundShellGeometry(s, RT, t, null, DRAFT_RES);
      expect(edgeCheck(geo.surfaces.flatMap(triangulate))).toEqual({ open: 0, flipped: 0 });
      const out = shellPlanOutline(s, RT, t);
      const E = out.at(-1), expected = rimEnd([s.xMouth, s.zMouth], s.alpha2, t, rimDelta(s.rim, s.alpha2), out.at(-2));
      expect(E[0]).toBeCloseTo(expected[0], 9);
      expect(E[1]).toBeCloseTo(expected[1], 9);
      if (mode === "plane") expect(E[1]).toBeCloseTo(s.zMouth, 9);
    });
  }

  it("mit Flansch samt Rippen und Randverrundung geschlossen, STEP läuft", () => {
    const FLANGE = { diameter: null, fallback: 0, thickness: 10, holes: { count: 4, circle: 101.6, diameter: 6.6, angle: 0 }, ribs: { thickness: 4, length: 30 }, round: 3 };
    for (const [mode, angle] of [["plane", 0], ["angle", 40]]) {
      const s = { ...createHornMath(70).solveHorn(500, 60, RT, 0, 0), round: true, rim: rimOf(mode, angle) };
      const layout = roundFlangeLayout(s, RT, 8, FLANGE, DRAFT_RES);
      expect(edgeCheck(buildRoundShellGeometry(s, RT, 8, layout, DRAFT_RES).surfaces.flatMap(triangulate))).toEqual({ open: 0, flipped: 0 });
      expect(() => hornStep({ s, rt: RT, profile: null, fillet: null, wall: 8, edgeR: 0, morph: null, vanes: null, flange: null, L: 500, hMouth: 0 }, { fileName: "x.step" })).not.toThrow();
    }
  });
});

describe("Mundabschluss: Radialhorn", () => {
  const solution = () => solveHorn(500, 60, RT, 120, 100);
  const profileOf = s => makeProfile(s, RT, 200, "exponential", 0.5, null);
  for (const t of [3, 12]) for (const [mode, angle] of MODES) {
    it(`t = ${t}, ${mode}${mode === "angle" ? " " + angle + "°" : ""}: geschlossen und gleichsinnig; Ende der Seitenwand wie rimEnd`, () => {
      const s = { ...solution(), rim: rimOf(mode, angle) };
      const geo = buildShellGeometry(s, RT, profileOf(s), null, t, null, 0, null, DRAFT_RES);
      expect(edgeCheck(geo.surfaces.flatMap(triangulate))).toEqual({ open: 0, flipped: 0 });
      const outline = shellPlanOutline(s, RT, t);
      const E = outline.at(-1), expected = rimEnd([s.xMouth, s.zMouth], s.alpha2, t, rimDelta(s.rim, s.alpha2), outline.at(-2));
      expect(E[0]).toBeCloseTo(expected[0], 9);
      expect(E[1]).toBeCloseTo(expected[1], 9);
      // die Stirnfläche der Seitenwand endet in diesem Punkt (rechte Seite, Höhe 0)
      const end = geo.surfaces.find(f => f.name === "rimEndR").triangles.flat();
      expect(end.some(p => Math.hypot(p[0] - E[0], p[2] - E[1]) < 1e-6)).toBe(true);
    });
  }

  it("STEP läuft (Mundebene, Winkel; mit und ohne gerundete Kanten)", () => {
    for (const [mode, angle] of [["plane", 0], ["angle", 30], ["angle", 70]]) for (const edgeR of [0, 8]) {
      const s = { ...solution(), rim: rimOf(mode, angle) };
      expect(() => hornStep({ s, rt: RT, profile: profileOf(s), fillet: null, wall: 8, edgeR, morph: null, vanes: null, flange: null, L: 500, hMouth: 200 }, { fileName: "x.step" })).not.toThrow();
    }
  });

  it("mit gerundeten Kanten, rundem Throat und Flansch (Rippen) geschlossen", () => {
    for (const [mode, angle] of [["plane", 0], ["angle", 45]]) {
      const s = { ...solution(), rim: rimOf(mode, angle) }, profile = profileOf(s), morph = throatMorph(s, RT, undefined);
      const flange = { diameter: null, fallback: 120, thickness: 10, holes: { count: 4, circle: 101.6, diameter: 6.6, angle: 0 }, ribs: { thickness: 4, length: 30 } };
      const layout = flangeLayout(s, RT, profile, null, 8, flange, 8, morph, DRAFT_RES);
      expect(edgeCheck(buildShellGeometry(s, RT, profile, null, 8, layout, 8, morph, DRAFT_RES).surfaces.flatMap(triangulate))).toEqual({ open: 0, flipped: 0 });
    }
  });
});

describe("Mundabschluss im Geometrie-Kern", () => {
  const BASE = { ...DESIGN_DEFAULTS, showWandstaerke: true, wandstaerke: 10 };
  it("Standard (senkrecht zur Wand) lässt s unverändert; sonst trägt s den Mundabschluss, nur mit Wandstärke", () => {
    const compute = createGeometryEngine();
    expect(compute(BASE).values.s.rim).toBeUndefined();
    expect(compute({ ...BASE, rimMode: "plane" }).values.s.rim).toEqual({ mode: "plane", angle: deg(30) });
    expect(compute({ ...BASE, rimMode: "plane", showWandstaerke: false }).values.s.rim).toBeUndefined();
    for (const hornShape of ["radial", "round"]) {
      const a = compute({ ...BASE, hornShape, rimMode: "angle", rimAngle: 20 }).values;
      expect(a.s.rim.mode).toBe("angle");
    }
    const wall = compute({ ...BASE, hornShape: "round" }).values.shellOuter.at(-1), plane = compute({ ...BASE, hornShape: "round", rimMode: "plane" }).values.shellOuter.at(-1);
    expect(plane[0]).toBeGreaterThan(wall[0]);   // Mundebene: die Außenkante liegt weiter außen
    expect(plane[1]).toBeGreaterThan(wall[1]);   // … und weiter vorn
  });
});
