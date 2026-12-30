/** Gekippte, über die Kante verbundene Querrippe an Seitenlängsrippen auf der Rundung: Form ohne OpenCascade (levelEnds, wandrippen-rundung.js). */
import { describe, it, expect } from "vitest";
import { deckGeometry } from "./wandrippen.js";
import { endFoot, roundEnds, roundSides } from "./wandrippen-rundung.js";
import { flankGeometry } from "./seitenrippen.js";
import { CASES, design } from "./wandrippen-helfer.js";

describe("Gekippte Querrippe an Seitenlängsrippen auf der Rundung", () => {
  it.each(["drei Seitenlängsrippen, Wand 20", "fünf Seitenlängsrippen, Wand 20"])("%s: bündig, ohne Naht im Bereich der Längsrippe", name => {
    const d = design(CASES[`Rund: gekippt verbunden, ${name}`]), G = deckGeometry(d), ends = roundEnds(d, G), sides = roundSides(d, G, ends), F = flankGeometry(d, sides.joined), half = F.t / 2;
    expect(sides.joined.map(x => x.level)).toEqual([true, true]);
    expect(sides.joined[0].cut.on.length).toBeGreaterThan(0);
    let points = 0;
    for (const X of ends.filter(X => X.mir > 0)) {
      const c = F.cross.find(c => c.id === X.joined), top = (sc, w, vq) => { const f = endFoot(X, sc, w, vq); return f.P.map((v, k) => v + f.h * f.N[k]); };
      for (const [i, sc] of X.secs.entries()) {
        if (i) expect(Math.hypot(...top(sc, 0, half).map((v, k) => v - top(X.secs[i - 1], 1, half)[k]))).toBeLessThan(1e-9);
        for (const L of F.long) {
          const lo = L.yc(c.tau) - half, hi = lo + F.t;
          // keine Naht näher als 0,5 mm neben einer Kante der Längsrippe
          if (i) for (const edge of [lo, hi]) expect(Math.abs(top(sc, 0, 0)[1] - edge)).toBeGreaterThan(0.5);
          // an den Seitenflächen genau auf der Außenseite der Längsrippe: Abstand zu ihr entlang der Tangente gesucht
          for (const vq of [-half, half]) for (let k = 0; k <= 10; k++) {
            const p = top(sc, k / 10, vq);
            if (p[1] < lo || p[1] > hi) continue;
            // erst über die ganze Umgebung (an einer Faltung kommt die Außenseite dreimal vorbei), dann fein
            let tau = c.tau, best = Infinity;
            const near = (mid, step, n) => { for (let q = -n; q <= n; q++) { const m = mid + q * step, o = L.O(m, p[1] - L.yc(m)), e = Math.hypot(o[0] - p[0], o[1] - p[2]); if (e < best) { best = e; tau = m; } } };
            near(c.tau, 4e-4, 750);
            for (let s = 1e-4; s > 1e-9; s /= 4) near(tau, s, 5);
            expect(best).toBeLessThan(1e-4); points++;
          }
        }
      }
    }
    expect(points).toBeGreaterThan(20);
  });

  // Rampen: der Bereich beginnt an deren Ende, das zum Rand der Rundung einen festen Abstand hat; an den Seiten blieben 0,06 mm offen (2026-12-29)
  const RAMPS = { wallRibNormal: true, morphOn: true, morphLength: 200, wallRibLongOn: false, wallRibCrossOn: true, wallRibFlankLongOn: true, wallRibFlankCrossOn: true, wallRibFlankCrossMode: "deck", wallRibCrossRampStartOn: true, wallRibCrossRampEndOn: true, wallRibCrossRampFlush: true, wallRibCrossRampShape: "ellipse", wallRibFlankCrossRampStartOn: true, wallRibFlankCrossRampEndOn: true, wallRibFlankCrossRampFlush: true, wallRibFlankCrossRampShape: "ellipse" };
  it.each([[4, 14, 30], [3, 14, 30], [4, 14, 34], [4, 20, 30]])("%i Seitenlängsrippen, Wand %i, ab z %i, mit Rampen: die Abschnitte schließen lückenlos aneinander", (count, wall, z) => {
    const d = design({ ...RAMPS, wallRibFlankLongCount: count, wandstaerke: wall, wallRibCrossFrom: z, wallRibCrossTo: z + 70 }), ends = roundEnds(d, deckGeometry(d)), half = d.wallRibs.thickness / 2;
    expect(ends.length).toBe(4);
    for (const X of ends) X.secs.slice(1).forEach((sc, i) => {
      for (const vq of [-half, -half / 2, 0, half / 2, half]) {
        const [a, b] = [endFoot(X, X.secs[i], 1, vq), endFoot(X, sc, 0, vq)];
        for (const [p, q] of [[a.h, b.h], [-X.depth, -X.depth]]) expect(Math.hypot(...a.P.map((v, k) => v + p * a.N[k] - b.P[k] - q * b.N[k]))).toBeLessThan(1e-9);
      }
    });
  });

  // Rückmeldung des Nutzers in NX (2026-12-29): die Querrippe tauchte an der Längsrippe ab und stand daneben 1,3 mm über ihrer Bauhöhe. Seitdem passt sich die
  // Längsrippe an (raiseAt). Regressionsgrenzen: gemessen an 125 Rippenenden 0,00 bis 0,23 mm (die Längsrippe folgt dem Eckbogen als Parabel), knapp vor oder in
  // einer Faltung bis 0,46 (dort bleibt die Außenkante der Längsrippe, die Querrippe passt sich an; fünf Rippen, Wand 20, zweite Querrippe)
  const PLAIN = { wallRibNormal: true, morphOn: true, morphLength: 200, wallRibLongOn: false, wallRibCrossOn: true, wallRibConnectOn: true };
  const outline = p => {
    const d = design({ ...PLAIN, ...p }), G = deckGeometry(d), ends = roundEnds(d, G);
    return { d, G, ends, lines: ends.filter(X => X.mir > 0).map(X => X.secs.flatMap(sc => Array.from({ length: 41 }, (_, k) => { const f = endFoot(X, sc, k / 40, 0); return f.P.map((v, j) => v + f.h * f.N[j]); }))) };
  };
  const away = (q, line) => Math.min(...line.slice(1).map((e, i) => { const o = line[i], v = e.map((x, k) => x - o[k]), l = v.reduce((m, x) => m + x * x, 0), u = l ? Math.max(0, Math.min(1, v.reduce((m, x, k) => m + x * (q[k] - o[k]), 0) / l)) : 0; return Math.hypot(...v.map((x, k) => o[k] + u * x - q[k])); }));
  it.each([[3, 10, 30], [4, 10, 30], [4, 20, 30], [5, 20, 30, 0.5], [3, 20, 34], [4, 14, 40]])("%i Seitenlängsrippen, Wand %i, ab z %i: die Querrippe behält ihre Linie", (count, wall, z, fold = 0.25) => {
    const p = { wandstaerke: wall, wallRibCrossFrom: z, wallRibCrossTo: z + 70 }, a = outline({ ...p, wallRibFlankLongOn: true, wallRibFlankLongCount: count }), b = outline({ ...p, wallRibFlankLongOn: false });
    expect(a.lines.length).toBe(b.lines.length);
    const worst = a.lines.map((line, i) => Math.max(...line.map(q => away(q, b.lines[i]))));
    expect(worst[0], worst.map(x => x.toFixed(3)).join(" ")).toBeLessThan(0.25); expect(worst[1]).toBeLessThan(fold);
  });

  // Steht an der Querrippe nur ein Teil der Zylinder (gewählt oder außen kein Platz), passen sich die übrigen Längsrippen trotzdem an (vorher 0,74 mm daneben)
  it.each([["außen kein Platz", 4, 26, null, "Q2"], ["nur in der Mitte", 3, 12, ["SL2Q1"], "Q1"]])("Zylinder nur an einem Teil der Kreuzungen (%s): die Querrippe behält ihre Linie", (_, count, D, ids, at) => {
    const p = { wandstaerke: 10, wallRibCrossFrom: 30, wallRibCrossTo: 100 }, b = outline({ ...p, wallRibFlankLongOn: false });
    const a = outline({ ...p, wallRibFlankLongOn: true, wallRibFlankLongCount: count, wallRibFlankBossOn: true, wallRibFlankBossD: D, ...(ids ? { wallRibFlankBossAll: false, wallRibFlankBossIds: ids } : {}) });
    const F = flankGeometry(a.d, roundSides(a.d, a.G, a.ends).joined), i = F.cross.findIndex(c => c.id === at), on = F.bosses.filter(x => x.cross === at).map(x => x.long);
    expect(on.length).toBeGreaterThan(0); expect(on.length).toBeLessThan(count);
    // Zugabe an den Längsrippen ohne Zylinder auf der Rundung, nie an einer mit Zylinder
    F.long.forEach((L, k) => { if (on.includes(k)) expect(L.raises.some(r => r.cross === at)).toBe(false); });
    expect(F.long[0].raises.some(r => r.cross === at)).toBe(true);
    expect(Math.max(...a.lines[i].map(q => away(q, b.lines[i])))).toBeLessThan(0.25);
  });

  it("die Zugabe der Längsrippe klingt vor der nächsten Querrippe aus und gilt oben und unten gleich", () => {
    const { d, G, ends } = outline({ wandstaerke: 10, wallRibCrossFrom: 30, wallRibCrossTo: 100, wallRibFlankLongOn: true, wallRibFlankLongCount: 3 }), F = flankGeometry(d, roundSides(d, G, ends).joined), L = F.long.at(-1), M = F.long[0];
    const [c, o] = F.cross;
    expect(L.raise(c.tau)).toBeGreaterThan(0.3);
    for (const dy of [-2, 0, 2]) { expect(M.raise(c.tau, -dy)).toBeCloseTo(L.raise(c.tau, dy), 12); expect(Math.abs(L.raise(L.a, dy))).toBe(0); }
    for (let i = 0; i <= 20; i++) { const tau = c.tau + (o.tau - c.tau) * i / 20; expect(L.raise(tau)).toBeLessThan(0.7); }
    expect(F.long.find(l => l.f === 0).raise(c.tau)).toBe(0);
  });
});
