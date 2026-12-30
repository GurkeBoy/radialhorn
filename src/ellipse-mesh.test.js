// Radialhorn mit elliptischem Querschnitt (ellipse-mesh.js): Luftkörper, Fläche der Wellenfront, Schale
import { describe, it, expect } from "vitest";
import { solveHorn, createHornMath, maxLt, makeProfile, computeFillet, computeFilletClothoid, crossSection } from "./horn-math.js";
import { buildHornGeometry, triangulate, DRAFT_RES, EXPORT_RES, DEFAULT_RES } from "./horn-mesh.js";
import { buildEllipseHornGeometry, buildEllipseShellGeometry, ellipseFlangeLayout, ellipsePoints } from "./ellipse-mesh.js";
import { edgeCheck, signedVolume } from "./test-helpers.js";
import { hornStep } from "./export/step.js";

const RT = 25.4;
const SHAPES = {
  "Standard (exponentiell)": () => { const s = solveHorn(500, 60, RT, 120, 100); return { s, profile: makeProfile(s, RT, 200, "exponential", 0.5, null), fillet: null }; },
  "Klothoide + Hypex": () => { const s = createHornMath(140, { clothoid: 30 }).solveHorn(500, 60, RT, 120, 100); return { s, profile: makeProfile(s, RT, 200, "hypex", 0.7, null), fillet: null }; },
  "ohne Traktrix, linear": () => { const s = solveHorn(400, 0, RT, 120, 100); return { s, profile: makeProfile(s, RT, 160, "linear", 0.5, null), fillet: null }; },
  "mit Verrundung": () => { const s = solveHorn(500, 60, RT, 120, 100); const fillet = computeFillet(s, RT, 200, "exponential", 0.5, 100); return { s, profile: makeProfile(s, RT, 200, "exponential", 0.5, fillet), fillet }; },
  "Klothoide + vertikale Klothoide, weit": () => { const s = createHornMath(140, { clothoid: 150 }).solveHorn(791, 182, RT, 182, 90); const fillet = computeFilletClothoid(s, RT, 393, "exponential", 0.7, 438); return { s, profile: makeProfile(s, RT, 393, "exponential", 0.7, fillet), fillet }; },
  "Traktrix bis zum Mund (maximales Lt)": () => { const s = solveHorn(500, maxLt(500, RT, 120, 100) - 0.01, RT, 120, 100); return { s, profile: makeProfile(s, RT, 200, "exponential", 0.5, null), fillet: null }; },
  "weiter Winkel, lange Traktrix": () => { const s = createHornMath(160).solveHorn(300, 40, RT, 120, 100); return { s, profile: makeProfile(s, RT, 300, "exponential", 0.5, null), fillet: null }; },
};
const tris = geo => geo.surfaces.flatMap(triangulate);

/** Anzahl der Dreieckspaare ohne gemeinsamen Punkt, die sich durchdringen (Kante des einen durch das Innere des anderen). */
function selfIntersections(list, cell = 15) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const crosses = (p, q, [a, b, c]) => {
    const n = cr(sub(b, a), sub(c, a)), l = Math.hypot(...n) || 1, dp = dot(n, sub(p, a)) / l, dq = dot(n, sub(q, a)) / l;
    if (!(dp > 1e-4 && dq < -1e-4 || dp < -1e-4 && dq > 1e-4)) return false;
    const x = p.map((u, i) => u + (q[i] - u) * dp / (dp - dq));
    const inside = (u, w) => dot(cr(sub(w, u), sub(x, u)), n) / l > 1e-4;
    return inside(a, b) && inside(b, c) && inside(c, a);
  };
  const T = list.map(t => ({ t, lo: [0, 1, 2].map(i => Math.min(t[0][i], t[1][i], t[2][i])), hi: [0, 1, 2].map(i => Math.max(t[0][i], t[1][i], t[2][i])) }));
  const grid = new Map();
  T.forEach((a, n) => {
    for (let x = Math.floor(a.lo[0] / cell); x <= Math.floor(a.hi[0] / cell); x++)
      for (let y = Math.floor(a.lo[1] / cell); y <= Math.floor(a.hi[1] / cell); y++)
        for (let z = Math.floor(a.lo[2] / cell); z <= Math.floor(a.hi[2] / cell); z++) {
          const key = `${x},${y},${z}`;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(n);
        }
  });
  const hits = new Set();
  for (const members of grid.values()) for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) {
    const a = T[members[i]], b = T[members[j]];
    if (a.lo.some((v, c) => v > b.hi[c] || a.hi[c] < b.lo[c])) continue;
    if (a.t.some(p => b.t.some(q => Math.hypot(...sub(p, q)) < 1e-6))) continue;
    if ([[0, 1], [1, 2], [2, 0]].some(([m, n]) => crosses(a.t[m], a.t[n], b.t) || crosses(b.t[m], b.t[n], a.t))) hits.add(members[i] * T.length + members[j]);
  }
  return hits.size;
}

describe("elliptischer Querschnitt: Luftkörper", () => {
  for (const [name, make] of Object.entries(SHAPES)) {
    it(`${name}: geschlossen und gleichsinnig (Entwurf, Standard, Export); Throat ein Kreis, Mund auf dem Mundbogen`, () => {
      const { s, profile, fillet } = make();
      for (const res of [DRAFT_RES, DEFAULT_RES, EXPORT_RES]) {
        const geo = buildEllipseHornGeometry(s, RT, profile, fillet, res);
        expect(edgeCheck(tris(geo))).toEqual({ open: 0, flipped: 0 });
        expect(signedVolume(tris(geo))).toBeGreaterThan(0);
      }
      const geo = buildEllipseHornGeometry(s, RT, profile, fillet, DRAFT_RES);
      for (const [x, y, z] of geo.throatLoop) { expect(Math.hypot(x, y)).toBeCloseTo(RT, 6); expect(z).toBeCloseTo(0, 9); }
      const mouth = geo.surfaces.filter(f => f.name.startsWith("ellipseWall")).flatMap(f => f.grid.at(-1));
      for (const [x, , z] of mouth) {                                   // auf dem Mundbogen um den Fokus (Sehnen der Zeile liegen bis 0,3 mm innen)
        const r = Math.hypot(x, z - s.zFocus);
        expect(r).toBeLessThanOrEqual(s.arcR + 1e-9);
        expect(r).toBeGreaterThan(s.arcR - 0.3);
      }
    });
  }

  it("Ellipse in der Wellenfront: jede Zeile erfüllt (u/(B/2))² + (y/h)² = 1 in der abgewickelten Zeile; Mundmaße = Bogenlänge × Höhe", () => {
    const { s, profile } = SHAPES["Standard (exponentiell)"]();
    const { pts, rowInfo } = ellipsePoints(s, RT, profile, null, DRAFT_RES);
    const last = rowInfo.length - 1;
    expect(Math.abs(rowInfo[last].S - 2 * s.alpha2 * s.arcR)).toBeLessThan(0.3);   // Bogenlänge des Mundbogens (Polylinie)
    expect(rowInfo[last].h).toBeCloseTo(100, 6);                              // halbe Mundhöhe
    expect(rowInfo[0].S).toBeCloseTo(2 * RT, 6);
    expect(rowInfo[0].h).toBeCloseTo(RT, 6);
    const row = pts[last], k = row.length / 4;
    expect(Math.max(...row.map(p => p[1]))).toBeCloseTo(100, 6);              // Scheitel auf Höhe h
    expect(Math.abs(Math.abs(row[0][0]) - s.xMouth)).toBeLessThan(0.3);        // Wandpunkt bei y = 0
    expect(row[0][1]).toBeCloseTo(0, 9);
    expect(row[k][0]).toBeCloseTo(0, 6);                                      // Scheitel mittig
  });

  it("Luftvolumen ≈ π/4 des Radialhorns mit Rechteckquerschnitt (gleiche Zeilen)", () => {
    for (const name of ["Standard (exponentiell)", "ohne Traktrix, linear", "weiter Winkel, lange Traktrix"]) {
      const { s, profile, fillet } = SHAPES[name]();
      const ellipse = signedVolume(tris(buildEllipseHornGeometry(s, RT, profile, fillet, DEFAULT_RES)));
      const rect = signedVolume(tris(buildHornGeometry(s, RT, profile, fillet, null, DEFAULT_RES)));
      expect(ellipse / rect, name).toBeGreaterThan(Math.PI / 4 * 0.93);
      expect(ellipse / rect, name).toBeLessThan(Math.PI / 4 * 1.07);
    }
  });
});

describe("elliptischer Querschnitt: Fläche der Wellenfront (crossSection)", () => {
  it("π/4 der Fläche mit Rechteckquerschnitt, am Mund und längs des Horns", () => {
    const { s, profile } = SHAPES["Standard (exponentiell)"]();
    const rect = crossSection(s, profile, 60), ell = crossSection({ ...s, ellipse: true }, profile, 60);
    expect(ell.length).toBe(rect.length);
    for (let i = 0; i < rect.length; i++) expect(ell[i].A).toBeCloseTo(rect[i].A * Math.PI / 4, 6);
  });
});

describe("elliptischer Querschnitt: Schale", () => {
  const FLANGE = { diameter: null, fallback: 120, thickness: 10, holes: { count: 4, circle: 101.6, diameter: 6.6, angle: 0 }, ribs: { thickness: 4, length: 30 } };
  for (const [name, make] of Object.entries(SHAPES)) for (const t of [3, 12]) {
    it(`${name}, t = ${t}: geschlossen und gleichsinnig, bündig und mit Flansch samt Rippen`, () => {
      const { s, profile, fillet } = make();
      expect(edgeCheck(tris(buildEllipseShellGeometry(s, RT, profile, fillet, t, null, DRAFT_RES)))).toEqual({ open: 0, flipped: 0 });
      const layout = ellipseFlangeLayout(s, RT, profile, fillet, t, FLANGE, DRAFT_RES);
      const geo = buildEllipseShellGeometry(s, RT, profile, fillet, t, layout, DRAFT_RES);
      expect(edgeCheck(tris(geo))).toEqual({ open: 0, flipped: 0 });
      expect(geo.ribs.count).toBe(4);
    });
  }

  it("Wandstärke senkrecht zur Fläche: Abstand der Außenpunkte zur Innenfläche etwa t (an steilen Stellen mehr, nie viel weniger), dünne Wand: Material ≈ Wandfläche · t", () => {
    const { s, profile } = SHAPES["Standard (exponentiell)"](), t = 8;
    const geo = buildEllipseShellGeometry(s, RT, profile, null, t, null, DRAFT_RES);
    const inner = geo.surfaces.filter(f => f.name.startsWith("inner.")).flatMap(triangulate);
    const outerPts = geo.surfaces.filter(f => f.name.startsWith("outer.")).flatMap(f => f.grid.slice(3, -3).filter((_, r) => r % 6 === 0).flat().filter((_, k) => k % 5 === 0));
    const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    function dist(p, [a, b, c]) {   // Abstand zum Dreieck (Projektion mit Randklemmung durch Abtastung der Kanten genügt für t ≫ Facette)
      const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
      const d11 = dot(ab, ab), d12 = dot(ab, ac), d22 = dot(ac, ac), det = d11 * d22 - d12 * d12 || 1;
      let v = (d22 * d1 - d12 * d2) / det, w = (d11 * d2 - d12 * d1) / det;
      v = Math.max(0, v); w = Math.max(0, w);
      if (v + w > 1) { const sum = v + w; v /= sum; w /= sum; }
      const q = [a[0] + v * ab[0] + w * ac[0], a[1] + v * ab[1] + w * ac[1], a[2] + v * ab[2] + w * ac[2]];
      return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    }
    expect(outerPts.length).toBeGreaterThan(50);
    const ds = outerPts.map(p => inner.reduce((d, tri) => Math.min(d, dist(p, tri)), Infinity)).sort((a, b) => a - b);
    expect(ds[0]).toBeGreaterThan(t * 0.93);                    // Regressionsgrenze
    expect(ds[ds.length >> 1]).toBeLessThan(t * 1.2);
    const air = buildEllipseHornGeometry(s, RT, profile, null, DRAFT_RES);
    const area = air.surfaces.filter(f => f.name.startsWith("ellipseWall")).flatMap(triangulate)
      .reduce((sum, [a, b, c]) => { const u = sub(b, a), v = sub(c, a); return sum + 0.5 * Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]); }, 0);
    const thin = signedVolume(tris(buildEllipseShellGeometry(s, RT, profile, null, 0.5, null, DRAFT_RES)));
    expect(thin / (area * 0.5)).toBeGreaterThan(0.95);
    expect(thin / (area * 0.5)).toBeLessThan(1.05);
  });

  it("Außenfläche glatt: kein Knick über 50° zwischen Nachbarzellen in Zeilenrichtung (Normalen einheitlich orientiert, keine Kerben)", () => {
    const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
    const cr = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const unit = v => { const l = Math.hypot(...v); return l < 1e-9 ? [0, 0, 0] : v.map(x => x / l); };   // Zellen ohne Fläche (zusammengefallene Zeilen) zählen nicht
    for (const name of ["Standard (exponentiell)", "mit Verrundung", "Klothoide + vertikale Klothoide, weit"]) for (const t of [6, 10]) {
      const { s, profile, fillet } = SHAPES[name]();
      for (const f of buildEllipseShellGeometry(s, RT, profile, fillet, t, null, DEFAULT_RES).surfaces.filter(f => f.name.startsWith("outer."))) {
        const G = f.grid, N = (i, j) => unit(cr(sub(G[i][j + 1], G[i][j]), sub(G[i + 1][j], G[i][j])));
        let worst = 0;
        for (let i = 0; i < G.length - 2; i++) for (let j = 0; j < G[0].length - 1; j++) {
          const a = N(i, j), b = N(i + 1, j);
          if (!a.some(Boolean) || !b.some(Boolean)) continue;
          worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180 / Math.PI);
        }
        expect(worst, name + " t=" + t + " " + f.name).toBeLessThan(50);   // Regressionsgrenze: der Übergang Eingang → Aufweitung knickt bis ≈ 45°
      }
    }
  });

  it("keine Selbstdurchdringung der Außenfläche, wo die Wand am Mund enger gekrümmt ist als t (maximales Lt, weiter Winkel, Mundwinkel)", () => {
    // Versatz entlang der Normalen überschlug sich hier (Stirnfläche gezackt, von vorn sah man die Rückseite)
    const s = createHornMath(160).solveHorn(791, 410, RT, 182, 90);
    const fillet = computeFilletClothoid(s, RT, 393, "hypex", 0.7, 600);
    const profile = makeProfile(s, RT, 393, "hypex", 0.7, fillet);
    const geo = buildEllipseShellGeometry(s, RT, profile, fillet, 10, null, DRAFT_RES);
    expect(edgeCheck(tris(geo))).toEqual({ open: 0, flipped: 0 });
    expect(selfIntersections(geo.surfaces.filter(f => f.name.startsWith("outer.") || f.name.startsWith("rimMouth")).flatMap(triangulate))).toBe(0);
  });

  it("STEP läuft: Luftvolumen, Schale bündig, Schale mit Flansch samt Rippen", () => {
    const { s, profile } = SHAPES["Standard (exponentiell)"](), se = { ...s, ellipse: true };
    const base = { s: se, rt: RT, profile, fillet: null, edgeR: 0, morph: null, vanes: null, L: 500, hMouth: 200 };
    expect(() => hornStep({ ...base, wall: 0, flange: null }, { fileName: "x.step" })).not.toThrow();
    expect(() => hornStep({ ...base, wall: 8, flange: null }, { fileName: "x.step" })).not.toThrow();
    const layout = ellipseFlangeLayout(se, RT, profile, null, 8, FLANGE, DEFAULT_RES);
    expect(() => hornStep({ ...base, wall: 8, flange: layout }, { fileName: "x.step" })).not.toThrow();
  });
});
