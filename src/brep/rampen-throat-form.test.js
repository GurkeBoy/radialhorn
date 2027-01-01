/**
 * Rampen der Längsrippen beginnen über die ganze Dicke an der Throat-Kante, auch wenn die Rippe schräg auf sie läuft, nur die Formel (wandrippen-rampen.js,
 * edgeStart; ohne OpenCascade). Am Körper prüft es wallRibCheck (rampeKante).
 */
import { describe, it, expect } from "vitest";
import { edgeStart, mouthEdge } from "./wandrippen-rampen.js";

// gerade Rippe, um a gegen die Hornachse geneigt: Fuß an der Stelle s, Querlage q
const rib = a => (s, q) => [s * Math.sin(a) + q * Math.cos(a), s * Math.cos(a) - q * Math.sin(a)];
const A = 9.7 * Math.PI / 180, HALF = 2, LR = 20;

describe("Beginn der Rampe an der Throat-Kante", () => {
  it.each([[A], [-A]])("Neigung %f: beide Seiten beginnen bei z = 0, quer zur Rippe begonnen lägen sie 0,34 mm davor und dahinter", a => {
    const foot = rib(a), at = edgeStart(foot, LR, HALF, 0, -5);
    for (const q of [-HALF, -0.7, 0, 1.3, HALF]) {
      expect(foot(at(0, q), q)[1]).toBeCloseTo(0, 9);
      expect(at(0, q)).toBeCloseTo(q * Math.tan(a), 9);
    }
    expect(Math.abs(foot(0, HALF)[1])).toBeGreaterThan(0.33);
  });

  it("in der Rippenmitte und ab dem Ende der Rampe bleibt die Regel, dazwischen läuft jede Seite stetig vorwärts", () => {
    const at = edgeStart(rib(A), LR, HALF, 0, -5);
    for (const s of [-2, 0, 7, LR, 30]) expect(at(s, 0)).toBe(s);
    for (const q of [-HALF, HALF]) {
      expect(at(LR, q)).toBe(LR);
      for (let i = -20; i < 300; i++) expect(at((i + 1) / 10, q)).toBeGreaterThan(at(i / 10, q));
    }
  });

  it("in der Verlängerung über die Kante geht der Versatz auf 0: der Abschluss liegt gerade quer", () => {
    const at = edgeStart(rib(A), LR, HALF, 3, -5);
    expect(at(-5, HALF)).toBe(-5);
    expect(at(-1, HALF) + 1).toBeCloseTo((at(3, HALF) - 3) / 2, 12);
    for (const s of [-6, -2, 2.9, 3.1, 12, LR, 25]) for (const q of [-HALF, HALF]) expect(at.inverse(at(s, q), q)).toBeCloseTo(s, 9);
  });

  it("keine schräge Kante: gerade auf den Throat zu oder Beginn dahinter", () => {
    expect(edgeStart(rib(0), LR, HALF, 0, -5)).toBe(null);
    expect(edgeStart((s, q) => { const [x, z] = rib(A)(s, q); return [x, z + 5]; }, LR, HALF, 0, -5)).toBe(null);
  });

  it("am Mund ist die Kante ein Bogen: beide Seiten beginnen auf ihm, quer begonnen lägen sie 0,004 mm davor", () => {
    const s = { arcR: 500, zFocus: -20 }, edge = mouthEdge(s), foot = (a, q) => [q, 480 - a], at = edgeStart(foot, LR, HALF, 0, -5, edge);
    for (const q of [-HALF, 1.3, HALF]) expect(edge(foot(at(0, q), q))).toBeCloseTo(0, 9);
    expect(edge(foot(0, HALF))).toBeCloseTo(-0.004, 4);
    expect(at(LR, HALF)).toBe(LR);
  });

  it("Rampe kürzer als der Versatz: nicht abgedeckt", () => {
    expect(() => edgeStart(rib(A), 0.5, HALF, 0, -5)).toThrow("nicht abgedeckt");
  });
});
