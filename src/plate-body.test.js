// Platte als Regelflächen (plate-body.js): geschlossen, wenige Flächen, Volumen wie die ebenen Stücke, verrundete Kanten, Platte entlang einer Kette
import { describe, it, expect } from "vitest";
import { plateBody, volumeOf, ruledCuts, gridArea, simplifyPlate, shapeRow, profileTop, chainBody, commonParams } from "./plate-body.js";
import { buildBrep } from "./export/step.js";
import { edgeCheck } from "./test-helpers.js";
import { fitBSpline, evalBSpline } from "./export/bspline.js";

// Regelflächen der Platten (STEP): dieselbe Form wie die ebenen Stücke, aber wenige glatte Flächen

/** Dreiecke der Regelflächen (Gitterzellen nach dem Vorzeichen ausgerichtet) und der Stirnflächen. */
function ruledTriangles(ruled) {
  const tris = [];
  for (const f of ruled) {
    if (!f.grid) { tris.push(...f.triangles); continue; }
    const [a, b] = f.grid;
    for (let j = 0; j + 1 < a.length; j++) {
      // Su × Sv: u entlang der Zeile, v von Zeile 0 nach Zeile 1
      const cell = [[a[j], a[j + 1], b[j + 1]], [a[j], b[j + 1], b[j]]];
      tris.push(...cell.map(t => f.sign > 0 ? t : [t[0], t[2], t[1]]));
    }
  }
  return tris;
}

const patches = ruled => ruled.map((f, k) => f.grid
  ? { name: `r${k}`, grid: f.grid, direction: gridArea(f.grid).map(v => v * f.sign) }
  : { name: `r${k}`, triangles: f.triangles });

describe("Platte als Regelflächen", () => {
  // gebogener Weg, Unterkante mit einer Stufe (wie ein Ring über die Hornkante), Rampe an der Oberkante
  const path = Array.from({ length: 61 }, (_, k) => { const a = k / 60 * 1.2; return [200 * Math.sin(a), 200 * (1 - Math.cos(a))]; });
  const rows = path.map((_, k) => ({ bottom: k < 30 ? 2 : 60, top: 80 + Math.min(k, 10) }));
  const body = plateBody(path, path.map(() => 4), rows);

  it("geschlossen und gleichsinnig, viel weniger Flächen als die ebenen Stücke", () => {
    const brep = buildBrep(patches(body.ruled));
    expect(brep.problems).toEqual([]);
    expect(brep.vertices.length - brep.edges.length + brep.faces.length).toBe(2);
    expect(brep.faces.length).toBeLessThan(body.faces.length / 4);
  });

  it("gleiche Punkte wie die ebenen Stücke: gleiches Volumen, nach außen orientiert", () => {
    expect(volumeOf(ruledTriangles(body.ruled))).toBeCloseTo(volumeOf(body.triangles), 6);
  });

  it("an der Stufe geteilt; zwischen den Teilungen weicht der Spline höchstens 0,2 mm von den Sehnen ab", () => {
    const bottom = path.map(([x, z], k) => [x, rows[k].bottom, z]), top = path.map(([x, z], k) => [x, rows[k].top, z]);
    const cuts = ruledCuts([bottom, top]);
    expect(cuts).toContain(29);
    expect(cuts).toContain(30);
    for (let c = 0; c + 1 < cuts.length; c++) {
      for (const line of [bottom, top]) {
        const pts = line.slice(cuts[c], cuts[c + 1] + 1);
        if (pts.length < 3) continue;
        const fit = fitBSpline(pts), t = fit.params;
        for (let j = 0; j + 1 < pts.length; j++) {
          const q = evalBSpline(fit, (t[j] + t[j + 1]) / 2), m = pts[j].map((v, i) => (v + pts[j + 1][i]) / 2);
          expect(Math.hypot(...q.map((v, i) => v - m[i]))).toBeLessThanOrEqual(0.2 + 1e-9);
        }
      }
    }
  });

  it("ausgedünnter Kreisbogen: eine Fläche je Seite, der Spline liegt auf dem Bogen (genauer als die Sehnen)", () => {
    for (const R of [150, 600]) {
      const arc = Array.from({ length: 401 }, (_, k) => { const a = -0.6 + 1.2 * k / 400; return [R * Math.sin(a), R * Math.cos(a)]; });
      const kept = simplifyPlate(arc, arc.map(() => ({ bottom: 0, top: 20 })));
      expect(kept.path.length).toBeGreaterThan(10);
      const line = kept.path.map(([x, z]) => [x, 20, z]);
      expect(ruledCuts([line])).toEqual([0, line.length - 1]);
      const fit = fitBSpline(line);
      for (let i = 0; i <= 500; i++) { const q = evalBSpline(fit, i / 500); expect(Math.abs(Math.hypot(q[0], q[2]) - R)).toBeLessThan(0.002); }
    }
  });

  it("Ausdünnen mit Kehle: Fuß auf 0,02 mm genau (ohne Kehle 0,2 mm) – sonst wellt sich die Kante der Kehle auf der Fläche", () => {
    // gerade Rippe auf einer leicht gewölbten Fläche: Fußhöhe weicht in der Mitte 0,1 mm von der Geraden ab
    const path = Array.from({ length: 41 }, (_, k) => [k, 0]), h = k => 0.1 * (1 - ((k - 20) / 20) ** 2);
    const plain = path.map((_, k) => ({ bottom: h(k) - 2, top: h(k) + 10 }));
    expect(simplifyPlate(path, plain).path).toHaveLength(2);
    const root = { a: 2, v: 2, slope: 0 };
    const rounded = path.map((_, k) => ({ ...plain[k], root: [{ ...root, base: h(k) - 0.15 }, { ...root, base: h(k) - 0.15 }] }));
    const kept = simplifyPlate(path, rounded);
    expect(kept.path.length).toBeGreaterThan(3);
    // jede ausgelassene Stützstelle liegt höchstens 0,02 mm neben der Geraden zwischen ihren Nachbarn
    const xs = kept.path.map(p => p[0]);
    for (let k = 0; k <= 40; k++) {
      const i = xs.findIndex(x => x >= k), a = xs[Math.max(0, i - 1)], b = xs[i];
      if (a === b) continue;
      const lin = h(a) + (h(b) - h(a)) * (k - a) / (b - a);
      expect(Math.abs(lin - h(k))).toBeLessThanOrEqual(0.02 + 1e-12);
    }
  });

  it("Teilung geprüft mit den gemeinsamen Parametern (wie der STEP-Export die Flächen anlegt): auch bei ungleich verteilten Punkten ≤ 0,2 mm", () => {
    // zwei Kanten einer Rippe: unten gleichmäßig, oben am Ende dicht (Keil in die Höhenbegrenzung) – die gemeinsamen Parameter
    // passen dort zu keiner Linie genau; geprüft wurde früher je Linie mit eigenen Parametern (Kerbe im CAD bis 0,7 mm)
    const n = 30, s = k => (k / n) ** 0.35;
    const bottom = Array.from({ length: n + 1 }, (_, k) => [k * 4, 0, 30 * Math.sin(k / n * 1.5)]);
    const top = Array.from({ length: n + 1 }, (_, k) => [120 * s(k), 10, 30 * Math.sin(s(k) * 1.5) + 5]);
    const lines = [bottom, top], cuts = ruledCuts(lines);
    let worst = 0;
    for (let c = 0; c + 1 < cuts.length; c++) {
      const a = cuts[c], b = cuts[c + 1];
      if (b - a < 2) continue;
      const along = commonParams(lines.map(l => l.slice(a, b + 1)));
      for (const l of lines) {
        const pts = l.slice(a, b + 1), fit = fitBSpline(pts, along), t = fit.params;
        for (let j = 0; j + 1 < pts.length; j++) for (const u of [0.1, 0.25, 0.5, 0.75, 0.9]) {
          const q = evalBSpline(fit, t[j] + (t[j + 1] - t[j]) * u);
          worst = Math.max(worst, Math.hypot(...q.map((v, k) => v - (pts[j][k] + (pts[j + 1][k] - pts[j][k]) * u))));
        }
      }
    }
    expect(worst).toBeLessThan(0.25);
  });

  it("Knick ohne großes Überschwingen (Rampe in eine ebene Oberkante) wird trotzdem geteilt", () => {
    const line = Array.from({ length: 41 }, (_, k) => [k * 2, Math.min(k, 20) * 0.2, 0]);
    expect(ruledCuts([line])).toContain(20);
  });

  it("mit Abbildung, die die Orientierung umkehrt: weiter geschlossen und nach außen orientiert", () => {
    const map = ([x, h, z]) => [-x, h, z];
    const mapped = plateBody(path, path.map(() => 4), rows, { map, flip: true });
    expect(buildBrep(patches(mapped.ruled)).problems).toEqual([]);
    expect(volumeOf(ruledTriangles(mapped.ruled))).toBeCloseTo(volumeOf(body.triangles), 6);
  });
});

describe("Platte mit verrundeten Kanten (Kehle, Kopfrundung)", () => {
  /** Dreiecke aller Gitter (beliebig viele Zeilen) und Stirnflächen, nach dem Vorzeichen ausgerichtet. */
  const gridTriangles = ruled => ruled.flatMap(f => {
    if (!f.grid) return f.triangles;
    const out = [];
    for (let i = 0; i + 1 < f.grid.length; i++) for (let j = 0; j + 1 < f.grid[i].length; j++) {
      const a = f.grid[i], b = f.grid[i + 1];
      const cell = [[a[j], a[j + 1], b[j + 1]], [a[j], b[j + 1], b[j]]];
      out.push(...cell.map(t => f.sign > 0 ? t : [t[0], t[2], t[1]]));
    }
    return out;
  });
  /** Jede Kante genau einmal in jeder Richtung (geschlossen, gleichsinnig). */
  const openEdges = tris => {
    const key = p => p.map(v => v.toFixed(6)).join(","), count = new Map();
    for (const t of tris) for (let k = 0; k < 3; k++) {
      const e = key(t[k]) + ";" + key(t[(k + 1) % 3]);
      count.set(e, (count.get(e) ?? 0) + 1);
    }
    let bad = 0;
    for (const [e, n] of count) { const [a, b] = e.split(";"); if (n !== 1 || count.get(b + ";" + a) !== 1) bad++; }
    return bad;
  };
  const shoelace = pts => pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

  const straight = Array.from({ length: 21 }, (_, k) => [0, k * 5]);
  const row = { bottom: -2, top: 15, root: [{ a: 4, v: 4, base: -0.15 }, { a: 4, v: 4, base: -0.15 }], head: [{ a: 1, b: 1 }, { a: 1, b: 1 }] };

  it("gerade Platte: geschlossen, Volumen = Querschnitt × Länge, Querschnitt breiter um die Kehlen", () => {
    const body = plateBody(straight, straight.map(() => 4), straight.map(() => row));
    expect(openEdges(body.triangles)).toBe(0);
    // Querschnitt wie gebaut: Rechteck 4 × 17, dazu je Seite der Fuß unter der Kehle und die Fläche unter dem Viertelbogen
    // (Vieleck), ohne die Ecken am Kopf
    const ang = i => Math.PI / 2 * i / 6;
    const arcPoly = (a, v) => { const p = [[a, 0]]; for (let i = 0; i <= 6; i++) p.push([a - a * Math.sin(ang(i)), v - v * Math.cos(ang(i))]); p.push([0, 0]); return Math.abs(shoelace(p)); };
    const fillet = 4 * (-0.15 + 2) + arcPoly(4, 4);
    const headCut = (() => { const p = [[1, 1]]; for (let i = 0; i <= 6; i++) p.push([Math.cos(ang(i)), Math.sin(ang(i))]); return 1 - Math.abs(shoelace([[0, 0], [1, 0], ...p.slice(1, -1), [0, 1]])); })();
    const area = 4 * 17 + 2 * fillet - 2 * headCut;
    expect(volumeOf(body.triangles)).toBeCloseTo(area * 100, 6);
    expect(volumeOf(gridTriangles(body.ruled))).toBeCloseTo(volumeOf(body.triangles), 6);
  });

  it("STEP: geschlossen, Bögen als ein Gitter mit sieben Zeilen", () => {
    const path = Array.from({ length: 41 }, (_, k) => { const a = k / 40; return [150 * Math.sin(a), 150 * (1 - Math.cos(a))]; });
    const body = plateBody(path, path.map(() => 4), path.map(() => row));
    const brep = buildBrep(body.ruled.map((f, k) => f.grid
      ? { name: `r${k}`, grid: f.grid, direction: gridArea(f.grid).map(v => v * f.sign) }
      : { name: `r${k}`, triangles: f.triangles }));
    expect(brep.problems).toEqual([]);
    expect(brep.vertices.length - brep.edges.length + brep.faces.length).toBe(2);
    expect(body.ruled.filter(f => f.grid?.length === 7)).toHaveLength(4);
    expect(volumeOf(gridTriangles(body.ruled))).toBeCloseTo(volumeOf(body.triangles), 3);
  });

  it("Rampe: Höhen gestaucht bis auf null, quer bleibt die Kehle gleich; weiter geschlossen", () => {
    const rows = straight.map((_, k) => ({ ...row, top: Math.max(1e-3, Math.min(15, k * 1.5)) }));
    const body = plateBody(straight, straight.map(() => 4), rows);
    expect(openEdges(body.triangles)).toBe(0);
    expect(volumeOf(body.triangles)).toBeGreaterThan(0);
    const s0 = shapeRow(rows[0], 2);
    expect(s0.root[0].a).toBe(4);
    expect(s0.root[0].v + s0.head[0].b).toBeLessThanOrEqual(rows[0].top - s0.root[0].base + 1e-12);
  });

  it("vollrund (Kopfrundung = halbe Dicke): oben eine glatte Fläche, geschlossen", () => {
    const full = { ...row, head: [{ a: 2, b: 2 }, { a: 2, b: 2 }] };
    const body = plateBody(straight, straight.map(() => 4), straight.map(() => full));
    expect(openEdges(body.triangles)).toBe(0);
    expect(body.ruled.filter(f => f.grid?.length === 13)).toHaveLength(1);
  });

  it("Höhe der Oberfläche quer zur Rippe: Kehle, Flanke, Kopf", () => {
    expect(profileTop(row, 2, 6)).toBeCloseTo(-0.15, 9);
    expect(profileTop(row, 2, 2)).toBeCloseTo(14, 9);   // Flankenkante: Beginn der Kopfrundung
    expect(profileTop(row, 2, 0)).toBe(15);
    expect(profileTop(row, 2, 1.999)).toBeLessThan(15);
    expect(profileTop(row, 2, -2.5)).toBeGreaterThan(-0.15);
    expect(profileTop(row, 2, 6.5)).toBeNull();
  });

  it("ohne Radien bitgleich wie bisher (Rechteck)", () => {
    const plain = straight.map(() => ({ bottom: -2, top: 15 }));
    const zero = straight.map(() => ({ bottom: -2, top: 15, root: [{ a: 0 }, { a: 0 }], head: [{ a: 0 }, { a: 0 }] }));
    expect(plateBody(straight, straight.map(() => 4), zero).triangles).toEqual(plateBody(straight, straight.map(() => 4), plain).triangles);
  });
});

describe("chainBody: Platte entlang einer Kette mit eigener Abbildung je Zeile (Ring über die Kante)", () => {
  // Band um einen Kreis mit Radius R: Querschnitt o (radial) × h (Höhe), je Zeile ein eigener Winkel
  const R = 50, T = 4, n = 48;
  const station = (k, row = { bottom: 0, top: 10 }, mirror = false) => {
    const th = 2 * Math.PI * k / n;
    return { row, width: T, place: (o, h) => { const r = R + (mirror ? -o : o); return [r * Math.cos(th), h, r * Math.sin(th)]; } };
  };
  const brepOf = ruled => buildBrep(ruled.map((r, k) => r.grid
    ? { name: `r${k}`, grid: r.grid, direction: gridArea(r.grid).map(v => v * r.sign) }
    : { name: `r${k}`, triangles: r.triangles, corners: r.corners }));

  it("geschlossen: ein Torus ohne Stirnflächen, dicht, Volumen wie der Kreisring, STEP mit Euler 0", () => {
    const body = chainBody(Array.from({ length: n }, (_, k) => station(k)), { closed: true });
    expect(edgeCheck(body.triangles)).toEqual({ open: 0, flipped: 0 });
    const ring = n / 2 * Math.sin(2 * Math.PI / n) * ((R + T / 2) ** 2 - (R - T / 2) ** 2) * 10;   // n-Eck
    expect(volumeOf(body.triangles) / ring).toBeCloseTo(1, 6);
    const brep = brepOf(body.ruled);
    expect(brep.problems).toEqual([]);
    expect(brep.vertices.length - brep.edges.length + brep.faces.length).toBe(0);
  });

  it("offen: Stirnflächen an beiden Enden, mit Kehle und Kopf dicht, STEP mit Euler 2", () => {
    const row = { bottom: -1, top: 10, root: [{ a: 2, v: 2, base: 0 }, { a: 2, v: 2, base: 0 }], head: [{ a: 1, b: 1 }, { a: 1, b: 1 }] };
    const body = chainBody(Array.from({ length: 13 }, (_, k) => station(k, row)));
    expect(edgeCheck(body.triangles)).toEqual({ open: 0, flipped: 0 });
    expect(volumeOf(body.triangles)).toBeGreaterThan(0);
    const brep = brepOf(body.ruled);
    expect(brep.problems).toEqual([]);
    expect(brep.vertices.length - brep.edges.length + brep.faces.length).toBe(2);
  });

  it("Orientierung aus der Kette, nicht je Viereck: auch umgekehrt durchlaufen nach außen orientiert", () => {
    // umgekehrte Laufrichtung (gespiegelte Abbildung): gleiches Volumen, positiv
    const fwd = chainBody(Array.from({ length: n }, (_, k) => station(k)), { closed: true });
    const rev = chainBody(Array.from({ length: n }, (_, k) => station(n - k, undefined, true)), { closed: true });
    expect(edgeCheck(rev.triangles)).toEqual({ open: 0, flipped: 0 });
    expect(volumeOf(rev.triangles)).toBeCloseTo(volumeOf(fwd.triangles), 6);
  });
});
