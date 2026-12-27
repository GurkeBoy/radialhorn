/**
 * Seitenlängsrippen am runden Throat (ohne OpenCascade, schnelle Stufe): ab drei Rippen stehen die äußeren teils auf der Rundung und folgen ihr
 * (Entscheidung 2026-12-27) – in ihrer Mitte so hoch über der Wand wie eingestellt; eigene Querrippen liegen an jeder Kreuzung auf derselben Außenseite.
 */
import { describe, it, expect } from "vitest";
import { CASES, design } from "./wandrippen-helfer.js";
import { deckGeometry } from "./wandrippen.js";
import { roundSides } from "./wandrippen-rundung.js";
import { flankGeometry } from "./seitenrippen.js";

const at = (count, more = {}) => design({ ...CASES["Rund: zwei Seitenlängsrippen, eigene Querrippen"], wallRibFlankLongCount: count, ...more });

/** Kleinster Abstand des Punkts Q von der Außenfläche in der Rundung: Raster über Stelle und Winkel, um die beste Stelle verfeinert. */
function distToRounding(mo, Q) {
  const kMax = mo.sections.at(-1).k, A = (x, v) => { const k = Math.min(kMax, Math.max(0, Math.floor(x))); return mo.at(k, x - k, v); };
  let best = { d: Infinity, x: 0, v: 0 }, dx = mo.tauL / 2, dv = 0.5, cx = mo.tauL / 2, cv = 0.5;
  for (let n = 0; n < 14; n++) {
    for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) {
      const x = Math.min(mo.tauL, Math.max(0, cx + dx * i / 12)), v = Math.min(1, Math.max(0, cv + dv * j / 12)), p = A(x, v), d = Math.hypot(p[0] - Q[0], p[1] - Q[1], p[2] - Q[2]);
      if (d < best.d) best = { d, x, v };
    }
    cx = best.x; cv = best.v; dx /= 4; dv /= 4;
  }
  return best.d;
}

describe("Seitenlängsrippen auf der Rundung", () => {
  it.each([3, 4, 5])("%i Rippen: Fuß in der Mitte auf der Wand, außerhalb der Rundung unverändert", count => {
    const G = flankGeometry(at(count, { wallRibFlankCrossOn: false })), L = G.long.at(-1), F = L.folds[0];
    expect(L.back(L.a)).toBeLessThan(-0.01);
    let tested = 0;
    for (let i = 0; i <= 40; i++) {
      const tau = L.a + (L.b - L.a) * i / 40, { P, N } = G.frame(tau), b = L.back(tau);
      expect(b).toBeLessThanOrEqual(0);
      if (b < 0 && !(F && tau > F.a0 && tau < F.b0)) { expect(distToRounding(G.sp.mo, [P[0] + b * N[0], L.yc(tau), P[1] + b * N[1]])).toBeLessThan(1e-4); tested++; }
      if (tau > G.sp.mo.tauL) expect(b).toBe(0);
    }
    expect(tested).toBeGreaterThan(0);
    for (const l of G.long) if (l.f === 0) expect(l.back(l.a)).toBe(0);
  });

  it("über der Faltung treffen sich die Zeilen in einem Punkt, der Rücksprung ist dort konstant und läuft ohne Sprung an", () => {
    for (const count of [3, 4, 5]) for (const L of flankGeometry(at(count)).long) for (const F of L.folds) {
      const p = L.O(F.t1), q = L.O(F.t2);
      expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeLessThan(1e-9);
      for (const x of [F.a0, F.a1, F.t2, F.b0]) expect(Math.abs(L.back(x + 1e-9) - L.back(x - 1e-9))).toBeLessThan(1e-6);
      expect(L.back(F.a1)).toBe(L.back(F.t2));
    }
  });

  it("die Teilung am Ende der Rundung liegt nicht knapp neben einer Seitenfläche, die Rippe verschiebt sich dadurch kaum", () => {
    // Regressionsgrenze, gemessen 0,010 mm
    const alone = flankGeometry(at(3, { wallRibFlankCrossOn: false })).long.at(-1), moved = flankGeometry(at(3)).long.at(-1);
    for (let i = 0; i <= 200; i++) { const tau = alone.a + i / 400; expect(Math.abs(moved.back(tau) - alone.back(tau))).toBeLessThan(0.015); }
    for (const from of [20, 30, 45]) {
      const G = flankGeometry(at(3, { wallRibFlankCrossFrom: from, wallRibFlankCrossTo: from + 120 }));
      for (const L of G.long) for (const o of L.onset) for (const c of G.cross) {
        const p = L.O(o), v = Math.abs((p[0] - c.P[0]) * c.T[0] + (p[1] - c.P[1]) * c.T[1]);
        expect(v < 1e-6 || v > G.t - 1e-6, `ab z ${from}, ${c.id}: ${v}`).toBe(true);
      }
    }
  });

  it.each([3, 4, 5])("%i Rippen: der Fuß einer Rampe folgt über die ganze Breite dem Rand der Wand am Throat", count => {
    for (const shape of ["linear", "ellipse", "round"]) {
      const G = flankGeometry(at(count, { wallRibFlankCrossOn: false, wallRibFlankLongRampStartOn: true, wallRibFlankLongRampShape: shape, wallRibFlankLongRampStart: 25 })), L = G.long.at(-1), [foot] = L.ramp.foot;
      // der Kreisbogen (25 lang, 10 hoch) erreicht die Wand erst 5 mm hinter dem Anfang (25 · (1 − 0,8)), dort folgt er ihr entlang N
      const late = shape === "round", a = late ? G.tauAtArc(G.arcOf(L.a) + 5) : L.a;
      for (const dy of late && count === 3 ? [] : [-G.t / 2, -1, 0, 1, G.t / 2]) {
        // sie beginnt gleich tief unter dem Rand (höchstens 0,3 mm, entlang N) und läuft durch die Wand hindurch
        const Q = L.topAt(a, 0, dy, foot), n = G.frame(a).N, deep = late ? -0.3 : Q[2] / n[1];
        expect(deep).toBeGreaterThan(-0.3 - 1e-9); expect(deep).toBeLessThan(-0.05);
        Q[0] -= deep * n[0]; Q[2] -= deep * n[1];
        expect(Q[1]).toBeCloseTo(L.yc(a) + dy, 9);
        // unter dem Rand der Rundung (Zeile v = 0) die ebene Seite: dort beginnt sie bei z = 0 im Punkt der Stelle
        if (Q[1] > G.sp.mo.at(0, L.a, 0)[1]) expect(distToRounding(G.sp.mo, Q)).toBeLessThan(1e-3); else expect(Q[0]).toBeCloseTo(G.frame(L.a).P[0], 6);
        // am Ende der Rampe steht die Zeile wieder gerade entlang N
        const { P, N } = G.frame(0.5), h = G.Hs + L.back(0.5), T = L.topAt(0.5, G.Hs, dy, foot);
        expect(Math.hypot(T[0] - P[0] - h * N[0], T[2] - P[1] - h * N[1])).toBeLessThan(1e-9);
      }
      // auf der ebenen Seite bleibt die Rampe, wie sie ist
      for (const l of G.long) if (Math.abs(l.f) < 0.4) expect(l.ramp.foot[0]).toBeNull();
    }
  });

  it.each([[3, 30], [4, 30], [5, 30], [3, 22]])("%i Rippen, Querrippen ab z %i: an jeder Kreuzung gemeinsame Außenseite", (count, from) => {
    const d = at(count, { wallRibFlankCrossFrom: from, wallRibFlankCrossTo: from + 120 }), G = flankGeometry(d), { own } = roundSides(d, deckGeometry(d)), hit = new Set(), lines = new Map();
    const lineOf = (c, L) => {
      const key = `${c.id} ${L.f}`, taus = Array.from({ length: 3001 }, (_, j) => c.tau + (j / 1500 - 1) * 0.6).filter(tau => tau >= L.a && tau <= L.b);
      if (!lines.has(key)) lines.set(key, taus.map(L.O));
      return lines.get(key);
    };
    expect(own.length).toBeGreaterThan(0);
    for (const X of own) for (const sc of X.secs) for (let i = 0; i <= 12; i++) for (const vq of [-X.half, X.half]) {
      const f = X.foot(sc, i / 12, vq), T = f.P.map((v, k) => v + f.h * f.N[k]), L = G.long.find(l => Math.abs(T[1] - l.yc(X.c.tau)) < G.t / 2);
      if (!L) continue;
      hit.add(`${X.c.id} ${L.f}`);
      // Abstand der Oberkante von der Außenkante der Längsrippe im Grundriss (Strecken dicht abgetastet)
      let best = Infinity;
      lineOf(X.c, L).forEach((p, j, all) => {
        if (!j) return;
        const q = all[j - 1], u = [p[0] - q[0], p[1] - q[1]], w = Math.min(1, Math.max(0, ((T[0] - q[0]) * u[0] + (T[2] - q[1]) * u[1]) / (u[0] ** 2 + u[1] ** 2)));
        best = Math.min(best, Math.hypot(q[0] + w * u[0] - T[0], q[1] + w * u[1] - T[2]));
      });
      expect(best, `${X.c.id}, f ${L.f}, Höhe ${T[1].toFixed(2)}`).toBeLessThan(2e-3);
    }
    expect(hit.size).toBe(own.length * count);
  });
});

describe("Seitenlängsrippe: Ende in der Throat-Ebene", () => {
  const ramp = (shape, length) => ({ wallRibFlankLongRampStartOn: true, wallRibFlankLongRampShape: shape, wallRibFlankLongRampStart: length });
  // Außenkante der Rippe an der Stelle τ in der Höhe h: z
  const zAt = (G, L, tau, h) => { const { P, N } = G.frame(tau); return P[1] + (h + L.back(tau)) * N[1]; };
  it("stumpf: läuft vor die Ebene weiter und wird dort abgeschnitten, bei jeder Rippenzahl", () => {
    for (const count of [1, 3, 5]) { const G = flankGeometry(at(count)); for (const L of G.long) { expect(zAt(G, L, L.a, G.Hs)).toBeLessThan(-3); expect(L.front).toMatchObject({ tau: L.a, ahead: true }); expect(zAt(G, L, L.tau0, -1)).toBeLessThan(0); } }
  });
  it("Rampen: abgeschnitten nur, wo ihre Außenkante vor der Ebene liegt", () => {
    const of = (shape, length) => { const G = flankGeometry(at(1, ramp(shape, length))); return { G, L: G.long[0] }; };
    expect(of("linear", 20).L.front).toBeNull();
    expect(of("round", 28).L.front).toBeNull();
    expect(of("linear", 3).L.front.full).toBe(true);
    const { G, L } = of("ellipse", 20);
    expect(L.front).toMatchObject({ ahead: true, full: false });
    expect(zAt(G, L, L.front.tau, L.hOf(L.front.tau))).toBeLessThan(-0.1);
  });
  it("mit Throat-Flansch bleibt das Ende im Flansch", () => { for (const L of flankGeometry(at(1, { flangeOn: true })).long) expect(L.front).toBeNull(); });
});
