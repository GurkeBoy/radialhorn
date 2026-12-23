/** Gekrümmte Stücke der Innenwand (formen.js, entrancePieces), ohne OpenCascade. */
import { describe, it, expect } from "vitest";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine } from "../geometry.js";
import { entrancePieces } from "./formen.js";

const engine = createGeometryEngine();
const solve = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, ...p }; return { s: engine(q).values.s, rt: q.throatDiam / 2 }; };

describe("Stücke des Eingangs", () => {
  it.each([
    ["ohne Übergangsbogen", {}, ["traktrix"]],
    ["Klothoide 30", { clothoidOn: true, clothoidLength: 30 }, ["traktrix", "übergang"]],
    ["Klothoide 100", { clothoidOn: true, clothoidLength: 100 }, ["traktrix", "übergang"]],
    // beginnt am Throat; von der Traktrix blieben 5e-7 mm der Suche, als eigenes Stück eine Fläche ohne Breite
    ["Klothoide 150 (ohne Traktrix)", { clothoidOn: true, clothoidLength: 150 }, ["übergang"]],
    ["Klothoide 300 (ohne Traktrix)", { clothoidOn: true, clothoidLength: 300 }, ["übergang"]],
  ])("%s", (_, p, names) => {
    const { s, rt } = solve(p), pieces = entrancePieces(s, rt);
    expect(pieces.map(x => x.name)).toEqual(names);
    expect(Math.hypot(pieces[0].P(0)[0] - rt, pieces[0].P(0)[1])).toBeLessThan(1e-12);
    for (let i = 1; i < pieces.length; i++) expect(Math.hypot(...pieces[i].P(0).map((x, k) => x - pieces[i - 1].P(1)[k]))).toBeLessThan(1e-9);
    // Ende: Beginn der geraden Wand (Simpson-Integration der Klothoide, formen.js)
    expect(Math.hypot(pieces.at(-1).P(1)[0] - s.xTrans, pieces.at(-1).P(1)[1] - s.zTrans)).toBeLessThan(1e-6);
    // Länge und Ableitung passen zur Kurve
    for (const x of pieces) {
      const N = 4000; let sum = 0;
      for (let i = 0; i < N; i++) { const a = x.P(i / N), b = x.P((i + 1) / N); sum += Math.hypot(b[0] - a[0], b[1] - a[1]); }
      expect(Math.abs(sum / x.length - 1)).toBeLessThan(1e-6);
      expect(Math.abs(x.lengthTo(1) - x.length)).toBeLessThan(1e-9);
      const h = 1e-5, D = x.D(0.4), a = x.P(0.4 - h), b = x.P(0.4 + h);
      expect(Math.hypot((b[0] - a[0]) / (2 * h) - D[0], (b[1] - a[1]) / (2 * h) - D[1]) / Math.hypot(...D)).toBeLessThan(1e-5);
    }
  });
});
