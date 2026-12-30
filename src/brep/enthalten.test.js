/** Enthalten ohne Boolean (enthalten.js) an Quadern: ganz enthalten, bündig, angeschnitten, Hohlraum, ganz verloren, nur eins von zweien. */
import { describe, it, expect } from "vitest";
import { missingSpots, solidOfMesh } from "./enthalten.js";

/** Quader als geschlossenes Netz, nach außen orientiert; je Seite n × n Felder. */
function box([x0, y0, z0], [x1, y1, z1], n = 3) {
  const out = [], L = [x0, y0, z0], H = [x1, y1, z1];
  for (const k of [0, 1, 2]) for (const s of [0, 1]) {
    const u = (k + 1) % 3, v = (k + 2) % 3, at = (i, j) => { const p = []; p[k] = s ? H[k] : L[k]; p[u] = L[u] + (H[u] - L[u]) * i / n; p[v] = L[v] + (H[v] - L[v]) * j / n; return p; };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (const t of [[at(i, j), at(i + 1, j), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i, j + 1)]]) out.push(s ? t : [t[0], t[2], t[1]]);
  }
  return out;
}
const flip = m => m.map(([a, b, c]) => [a, c, b]), wall = box([0, 0, 0], [100, 10, 60]), TOL = 0.05;

describe("Teil im Ganzen", () => {
  it("Punkt im Netz", () => {
    const s = solidOfMesh(wall, TOL);
    for (const [p, want] of [[[50, 5, 30], true], [[50, 11, 30], false], [[50, -1, 30], false], [[-1, 5, 30], false], [[99.9, 9.9, 59.9], true]]) expect(s.inside(p)).toBe(want);
    expect(s.near([50, 10.04, 30], TOL)).toBe(true);
    expect(s.near([50, 9.9, 30], TOL)).toBe(false);
  });
  it("derselbe Körper, anders vernetzt, und ein größerer mit bündigen Flächen: nichts fehlt", () => {
    expect(missingSpots([wall], box([0, 0, 0], [100, 10, 60], 7), TOL)).toEqual([]);
    expect(missingSpots([wall], box([0, 0, 0], [120, 25, 60], 5), TOL)).toEqual([]);
  });
  it("am Ende 0,2 mm kürzer: fällt auf", () => expect(missingSpots([wall], box([0, 0, 0], [99.8, 10, 60]), TOL).length).toBeGreaterThan(0));
  it("Hohlraum von 1 mm im Inneren: fällt auf", () => expect(missingSpots([wall], [...wall, ...flip(box([50, 5, 30], [51, 6, 31], 1))], TOL).length).toBeGreaterThan(0));
  it("ganz verloren, ohne Berührung: fällt auf", () => expect(missingSpots([wall], box([200, 0, 0], [300, 10, 60]), TOL).length).toBe(1));
  it("eins von zwei Teilen verloren: fällt auf", () => {
    const other = box([200, 0, 0], [220, 10, 60]);
    expect(missingSpots([wall, other], [...wall, ...other], TOL)).toEqual([]);
    expect(missingSpots([wall, other], wall, TOL).length).toBeGreaterThan(0);
  });
  it("Nachmessung: verworfene Punkte zählen nicht, ein ganz verlorenes Teil trotzdem", () => {
    expect(missingSpots([wall], box([0, 0, 0], [99.8, 10, 60]), TOL, () => false)).toEqual([]);
    expect(missingSpots([wall], box([200, 0, 0], [300, 10, 60]), TOL, () => false).length).toBe(1);
  });
});
