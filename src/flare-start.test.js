/**
 * Wählbarer Beginn der senkrechten Aufweitung (s.zFlare): Netze geschlossen, Throat bleibt unverändert, und die Wand der Schale bleibt
 * auch dort etwa t dick, wo die Aufweitung hinter dem Fokus beginnt (die Außenhöhe muss dort mitsteigen).
 */
import { describe, it, expect } from "vitest";
import { createHornMath, computeFillet, makeProfile } from "./horn-math.js";
import { triangulate } from "./horn-mesh.js";
import { buildAir, buildShell } from "./bodies.js";
import { edgeCheck, trianglesOf } from "./test-helpers.js";
import { hornStep } from "./export/step.js";
import { createGeometryEngine, FLARE_MIN_SPAN } from "./geometry.js";
import { DESIGN_DEFAULTS } from "./project.js";

const RT = 25.4, T = 10, H_MOUTH = 393;
const base = createHornMath(160).solveHorn(791, 380, RT, 182, 90);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Abstand Punkt – Dreieck (Ericson, Real-Time Collision Detection 5.1.5). */
function distance(p, [a, b, c]) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const to = (v, w) => Math.hypot(...sub(p, a.map((x, i) => x + ab[i] * v + ac[i] * w)));
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return to(0, 0);
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return to(1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return to(d1 / (d1 - d3), 0);
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return to(0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return to(0, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 >= d3 && d5 >= d6) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return to(1 - w, w); }
  const den = va + vb + vc;
  return to(vb / den, vc / den);
}

describe.each([["Rechteck", {}], ["Ellipse", { ellipse: true }]])("Beginn der senkrechten Aufweitung: %s", (_, extra) => {
  it.each([60, 150, 250])("ab z = %i mm: Netze geschlossen, Deckel bis dort eben, Wand etwa t dick", zFlare => {
    const s = { ...base, ...extra, zFlare };
    const fillet = computeFillet(s, RT, H_MOUTH, "exponential", 0.7, 80);
    const profile = makeProfile(s, RT, H_MOUTH, "exponential", 0.7, fillet);
    expect(zFlare).toBeLessThan(s.zFocus);                   // die Fälle liegen hinter dem Fokus
    expect(profile(fillet.zT1 - 1)).toBe(RT);
    const air = buildAir(s, RT, profile, fillet, null), shell = buildShell(s, RT, profile, fillet, T, null, 0, null);
    for (const g of [air, shell]) expect(edgeCheck(trianglesOf(g))).toEqual({ open: 0, flipped: 0 });

    const outer = shell.surfaces.filter(f => f.name.startsWith("outer") || (!f.name.startsWith("inner") && !f.name.startsWith("rim")))
      .flatMap(triangulate);
    // Stichprobe auf dem Deckel zwischen Throat und Mund (ohne die Enden, dort endet die Wand an Stirnflächen)
    const inner = air.surfaces.filter(f => !f.name.startsWith("cap")).flatMap(triangulate).map(t => t[0])
      .filter(([, y, z]) => y > 0 && z > 15 && z < s.zFocus);
    const sample = inner.filter((_, i) => i % Math.ceil(inner.length / 150) === 0);
    expect(sample.length).toBeGreaterThan(50);
    const thinnest = Math.min(...sample.map(p => Math.min(...outer.map(tri => distance(p, tri)))));
    expect(thinnest).toBeGreaterThan(0.83 * T);   // Regressionsgrenze: bei sehr frühem bzw. spätem Beginn an einer Ecke ≈ 0,85·t, sonst ≥ 0,97·t
  });
});

// Traktrix bis fast zum Mund: ohne Länge für die senkrechte Aufweitung sprang der Deckel am Mund, die Netze rissen auf und die Wand wurde
// an den Mundecken bis auf ≈ 2 mm dünn. Alle Optionen zusammen (so trat es auf): Klothoide senkrecht, runder Throat, gerundete Kanten,
// schräger Mundabschluss.
describe("Traktrix bis zum Mund", () => {
  const input = {
    ...DESIGN_DEFAULTS, hornShape: "radial", openingAngle: 160, throatDiam: 50.8, dw: 182, dh: 90, L: 280, hMouth: 193, curve: "hypex", hypexT: 0.7,
    showRaumecke: false, showWandstaerke: true, wandstaerke: 10, filletClothoidOn: true, filletClothoidLength: 600, morphOn: true, morphLength: 472,
    edgeOn: true, edgeR: 2, rimMode: "angle", rimAngle: 32, flangeOn: true, flangeD: 120, flangeT: 10,
  };
  const engine = createGeometryEngine();
  const build = extra => {
    const p = { ...input, ...extra }, { values: g } = engine(p), rt = p.throatDiam / 2;
    const profile = makeProfile(g.s, rt, p.hMouth, p.curve, p.hypexT, g.fillet);
    return {
      g, air: buildAir(g.s, rt, profile, g.fillet, g.morph),
      shell: buildShell(g.s, rt, profile, g.fillet, g.wall, g.flange, g.edge, g.morph),
    };
  };

  it.each([["größtes Lₜ", 999], ["knapp darunter", 170]])("%s: Netze geschlossen, Wand an den Mundecken nirgends viel dünner als t", (_, Lt) => {
    const { g, air, shell } = build({ Lt });
    expect(g.warnings.flareShifted).toBe(true);
    expect(g.s.zFlare).toBeCloseTo(g.s.zApex - FLARE_MIN_SPAN, 6);
    for (const geo of [air, shell]) expect(edgeCheck(trianglesOf(geo))).toEqual({ open: 0, flipped: 0 });

    const outer = shell.surfaces.filter(f => f.name.startsWith("outer.")).flatMap(triangulate);
    // Innenpunkte am Mundende der Seitenwände (dort lag die dünne Stelle)
    const corner = air.surfaces.filter(f => !f.name.startsWith("cap")).flatMap(triangulate).map(t => t[0])
      .filter(([x, y, z]) => y > 0 && Math.abs(x) > 0.9 * g.s.xMouth && z > g.s.zMouth - 20);
    const sample = corner.filter((_, i) => i % Math.ceil(corner.length / 150) === 0);
    expect(sample.length).toBeGreaterThan(50);
    const thinnest = Math.min(...sample.map(p => Math.min(...outer.map(tri => distance(p, tri)))));
    expect(thinnest).toBeGreaterThan(8);   // Regressionsgrenze (gemessen ≈ 8,9 mm)

    const p = { ...input, Lt };
    const design = { s: g.s, rt: p.throatDiam / 2, profile: makeProfile(g.s, p.throatDiam / 2, p.hMouth, p.curve, p.hypexT, g.fillet),
      fillet: g.fillet, wall: g.wall, edgeR: g.edge, morph: g.morph, flange: g.flange };
    expect(() => hornStep(design, { fileName: "t.step", date: "2026-12-02T12:00:00" })).not.toThrow();
  });

  // Der Deckel steigt hier erst auf den letzten Millimetern steil an: mit abgetasteter Einhüllender und wenigen Zeilen standen außen Grate (Knicke ≈ 40°).
  it("Außenseite ohne Grate: Knick zwischen den Eingangszeilen klein, auch wo der Deckel steil steigt", () => {
    const { shell } = build({
      openingAngle: 140, L: 750, Lt: 999, hMouth: 240, clothoidOn: true, clothoidLength: 49, filletClothoidLength: 198, morphLength: 472,
      mouthRoundOn: true, mouthRoundR: 6, edgeR: 6, rimMode: "wall",
    });
    const grid = shell.surfaces.find(f => f.name === "outer.kloTop").grid;
    let worst = 0;
    for (let j = 0; j < grid[0].length; j++) {
      for (let i = 1; i < grid.length - 1; i++) {
        const a = sub(grid[i][j], grid[i - 1][j]), b = sub(grid[i + 1][j], grid[i][j]);
        const la = Math.hypot(...a), lb = Math.hypot(...b);
        if (la > 0.01 && lb > 0.01) worst = Math.max(worst, Math.acos(Math.min(1, dot(a, b) / (la * lb))) * 180 / Math.PI);
      }
    }
    expect(grid.length).toBeGreaterThan(20);
    expect(worst).toBeLessThan(25);   // Regressionsgrenze (gemessen ≈ 15°)
  });

  it("mit gerader Wand bleiben Beginn und Mundabschluss wie eingestellt", () => {
    const { g } = build({ Lt: 110 });
    expect(g.warnings.flareShifted).toBe(false);
    expect(g.warnings.rimLimited).toBe(false);
    expect(g.s.zFlare).toBeUndefined();
    expect(g.s.rim.angle).toBeCloseTo(32 * Math.PI / 180, 12);
  });
});
