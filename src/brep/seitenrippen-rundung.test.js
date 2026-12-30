/**
 * Seitenlängsrippen am runden Throat (ohne OpenCascade, schnelle Stufe): ab drei Rippen stehen die äußeren teils auf der Rundung und folgen ihr
 * (Entscheidung 2026-12-27) – in ihrer Mitte so hoch über der Wand wie eingestellt; eigene Querrippen liegen an jeder Kreuzung auf derselben Außenseite.
 */
import { describe, it, expect } from "vitest";
import { CASES, design } from "./wandrippen-helfer.js";
import { deckGeometry } from "./wandrippen.js";
import { roundSides } from "./wandrippen-rundung.js";
import { flankGeometry } from "./seitenrippen.js";
import { morphInner, morphPlan } from "./morph.js";
import { buildShell } from "../bodies.js";
import { makeProfile } from "../horn-math.js";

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

  it.each([[4, 10], [5, 10], [5, 14]])("%i Rippen, Wand %i, ohne Faltung: die Außenseite steht senkrecht auf der Wand in ihrer Höhe und knickt am Ende der Traktrix nicht", (count, wall) => {
    const G = flankGeometry(at(count, { wandstaerke: wall, wallRibFlankCrossOn: false })), L = G.long.at(-1), k = G.sp.K - 1;
    expect(L.folds).toHaveLength(0);
    // sie steht dort auf der Rundung – sonst prüft der Fall nichts (die alte Zeile entlang N knickte dort, bei vier Rippen um 1°)
    expect(L.back(k)).toBeLessThan(-0.01);
    const dir = (F, tau, h) => { const p = F(tau - h), q = F(tau + h); return Math.atan2(q[0] - p[0], q[1] - p[1]); };
    // Richtungssprung: Richtungen je 0,2 h neben der Grenze, linear auf sie verlängert
    const turn = F => { const at = sg => { const [a, b] = [1, 2].map(i => dir(F, k + sg * i * 1e-4, 5e-5)); return 2 * a - b; }; return Math.abs(at(1) - at(-1)) * 180 / Math.PI; };
    expect(turn(L.O)).toBeLessThan(0.02);
    const old = tau => { const { P, N } = G.frame(tau), h = G.Hs + L.back(tau); return [P[0] + h * N[0], P[1] + h * N[1]]; };
    expect(turn(old)).toBeGreaterThan(0.1);
    // Richtung der Zeile gegen den nächsten Punkt der Wand in gleicher Höhe: Abstand der Außenseite von der Wand dort genau Hs (Höhe hier waagerecht gemessen)
    for (const tau of [0.3, 0.5, 0.7]) {
      const y = L.yc(tau), O = L.O(tau); let best = Infinity;
      for (let i = -400; i <= 400; i++) { const x = tau + i * 2e-4, lo = G.sp.mo.at(0, x, 0)[1], hi = G.sp.mo.at(0, x, 1)[1], v = y <= lo ? 0 : Math.asin((y - lo) / (hi - lo)) * 2 / Math.PI, p = G.sp.mo.at(0, x, v); best = Math.min(best, Math.hypot(p[0] - O[0], p[2] - O[1])); }
      expect(Math.abs(best - G.Hs)).toBeLessThan(2e-3);
    }
  });

  it.each([[4, 10], [4, 14]])("%i Rippen, Wand %i, mit Querrippen: an der Kreuzung ohne Faltung liegt deren Außenseite in der Mitte auf der Längsrippe", (count, wall) => {
    const G = flankGeometry(at(count, { wandstaerke: wall })), L = G.long.at(-1);
    let tested = 0;
    for (const c of G.cross) {
      const lv = c.levels?.find(l => Math.abs(L.yc(c.tau)) >= l.lo && Math.abs(L.yc(c.tau)) <= l.hi);
      if (!lv) continue;
      const Q = [0, 1].map(k => c.P[k] + lv.top(0) * c.N[k]);
      let best = Infinity;
      for (let i = -2000; i <= 2000; i++) { const p = L.O(c.tau + i * 5e-5); best = Math.min(best, Math.hypot(p[0] - Q[0], p[1] - Q[1])); }
      expect(best, c.id).toBeLessThan(5e-3); tested++;
    }
    expect(tested).toBeGreaterThan(0);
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
        const O = L.O(0.5), T = L.topAt(0.5, G.Hs, dy, foot);
        expect(Math.hypot(T[0] - O[0], T[2] - O[1])).toBeLessThan(1e-9);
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

describe("Zylinder an Kreuzungen auf der Rundung", () => {
  it.each([3, 4, 5])("%i Rippen: Höhe ab der Wand in der Mitte, der Fuß steckt am ganzen Rand in der Wand", count => {
    const d = at(count, { wallRibFlankBossOn: true }), G = flankGeometry(d), { mo } = G.sp, h = d.wallRibs.flank.bosses[0].h;
    let on = 0;
    expect(G.bosses).toHaveLength(3 * count);
    for (const b of G.bosses) {
      // Wand auf der Rundung entlang der Achse, unabhängig gesucht: nächster Punkt der Außenfläche auf der Geraden durch (a, y)
      const wall = (a, y) => {
        const P = lam => [b.P[0] + a * b.T[0] + lam * b.N[0], Math.abs(y), b.P[1] + a * b.T[1] + lam * b.N[1]];
        let best = { d: Infinity, lam: 0 }, step = 1;
        for (let n = 0; n < 5; n++) { const mid = n ? best.lam : -5; for (let i = -6; i <= 6; i++) { const lam = mid + i * step, q = distToRounding(mo, P(lam)); if (q < best.d) best = { d: q, lam }; } step /= 5; }
        return best;
      };
      // nur Zylinder, die ganz auf der Rundung stehen; die übrigen wie auf der ebenen Seite
      if (Math.abs(b.yc) + b.R <= mo.at(Math.floor(b.tau), b.tau % 1, 0)[1] || b.tau > mo.tauL) { expect(b.top).toBeCloseTo(h, 6); continue; }
      const top = wall(0, Math.abs(b.yc) + b.R);
      expect(top.d).toBeLessThan(0.02);
      expect(b.bottom + b.R * b.lean[1] * Math.sign(b.yc)).toBeLessThan(top.lam - 0.45 * G.e);   // halb so tief wie die Rippen
      if (Math.abs(b.yc) > mo.at(Math.floor(b.tau), b.tau % 1, 0)[1]) { const m = wall(0, b.yc); expect(m.d).toBeLessThan(0.02); expect(Math.abs(b.top - h - m.lam)).toBeLessThan(0.02); }
      on++;
    }
    expect(on).toBeGreaterThan(0);
  });
});

/** Innenfläche des Kanals bis z 120 als Punkte mit Richtung nach außen: ebene Seite und Rundung, aus der Formel des Luftvolumens. */
function channel(d) {
  const p = morphPlan({ ...d, wall: 0 }), pts = [], h = 1e-4, sub = (a, b) => a.map((x, i) => x - b[i]);
  p.pieces.forEach((_, k) => {
    for (let i = 0; i <= 40; i++) {
      const u = i / 40, us = Math.min(u, 1 - h), rw = p.gk({ k, u0: 0, u1: 1 }, u), at = (x, v) => morphInner(p, k, x, v), foot = at(u, 0);
      if (foot[2] > 120) return;
      const A = sub(at(us + h, 0), at(us, 0)), l = Math.hypot(A[0], A[2]), side = [A[2] / l, 0, -A[0] / l];
      for (let y = 0; y < rw.H - rw.r; y += 1) pts.push([[foot[0], y, foot[2]], side]);
      if (rw.r > 0.01) for (let j = 0; j <= 30; j++) {
        const v = j / 30, B = sub(at(us + h, v), at(us, v)), C = v < 0.5 ? sub(at(us, v + h), at(us, v)) : sub(at(us, v), at(us, v - h));
        const N = [B[1] * C[2] - B[2] * C[1], B[2] * C[0] - B[0] * C[2], B[0] * C[1] - B[1] * C[0]], q = Math.hypot(...N) * (N[0] < 0 ? -1 : 1);
        pts.push([at(u, v), N.map(x => x / q)]);
      }
    }
  });
  return pts;
}

describe("Boden der Zylinder", () => {
  // mit ebenem Boden ragten sie bei 8 mm Wand und Ø 20 bis 7 mm in den Kanal (gemessen 2026-12-27)
  it.each([[5, 18, 3], [5, 12, 5], [8, 20, 5], [12, 20, 5]])("Wand %i, Ø %i, %i Rippen: ragt nicht in den Kanal, im Netz dieselben Zylinder", (wandstaerke, D, count) => {
    const d = at(count, { wallRibFlankBossOn: true, wallRibFlankBossD: D, wandstaerke, wallRibFlankCrossFrom: 25, wallRibFlankCrossTo: 145 }), G = flankGeometry(d), inner = channel(d);
    const foot = (b, f) => { const a = b.R * Math.cos(f), c = b.R * Math.sin(f), l = b.bottom + a * b.lean[0] + c * b.lean[1]; return [b.P[0] + a * b.T[0] + l * b.N[0], b.yc + c, b.P[1] + a * b.T[1] + l * b.N[1]]; };
    // Abstand zum Kanal, negativ: darin
    const depth = Q => {
      let best = Infinity, s = 0;
      for (const [P, N] of inner) { const v = [Q[0] - P[0], Math.abs(Q[1]) - P[1], Q[2] - P[2]], dd = v[0] * v[0] + v[1] * v[1] + v[2] * v[2]; if (dd < best) { best = dd; s = v[0] * N[0] + v[1] * N[1] + v[2] * N[2]; } }
      return Math.sign(s) * Math.sqrt(best);
    };
    // Netz (3D-Ansicht, STL): dieselben Zylinder, derselbe Boden
    const g = buildShell(d.s, d.rt, makeProfile(d.s, d.rt, d.hMouth, d.curve, d.hypexT, d.fillet), d.fillet, d.wall, d.flange, d.edgeR, d.morph, undefined, d.vanes, d.wallRibs);
    const shells = g.surfaces.filter(f => /^flankBoss.*_R\.mantel$/.test(f.name));
    expect(shells.map(f => f.body).sort()).toEqual(G.bosses.map(b => `flankBoss${b.id}_R`).sort());
    let near = 0, least = Infinity;
    for (const b of G.bosses) {
      const row = shells.find(f => f.body === `flankBoss${b.id}_R`).grid[0], n = row.length - 1;
      for (let i = 0; i < n; i += 3) {
        const Q = foot(b, 2 * Math.PI * i / n);
        expect(Math.abs(row[i][1] - Q[1])).toBeLessThan(0.1);   // gleiche Höhe im Horn
        // Regressionsgrenze: die Außenwand der Rundung selbst liegt im Netz bis 0,6 mm anders als im STEP, entlang der schrägen Achse etwas mehr
        expect(Math.hypot(...row[i].map((x, k) => x - Q[k]))).toBeLessThan(1);
        if (b.yc >= 0 && b.P[1] < 80) { near++; least = Math.min(least, depth(Q), depth(row[i])); }
      }
    }
    expect(near).toBeGreaterThan(0);
    expect(least).toBeGreaterThan(0.19 * wandstaerke);   // der Boden nimmt höchstens 80 % der Wand
  });
});

describe("Bohrung der Zylinder", () => {
  it("dichter als ihr Durchmesser: nach außen offen, auch durch den höheren Nachbarn", () => {
    const { bosses } = flankGeometry(at(5, { wallRibFlankBossOn: true, wallRibFlankBossD: 20, wandstaerke: 8, wallRibFlankCrossFrom: 25, wallRibFlankCrossTo: 145 }));
    // Nachbarn an derselben Querrippe haben dieselbe Achsrichtung: die Höhen sind vergleichbar
    const pairs = bosses.flatMap(b => bosses.filter(o => o !== b && o.cross === b.cross && Math.abs(o.yc - b.yc) < o.R + b.r).map(o => [b, o]));
    expect(pairs.some(([b, o]) => o.top > b.top + 1)).toBe(true);   // der Fall kommt vor
    for (const [b, o] of pairs) expect(b.open).toBeGreaterThan(o.top + 0.99);
    for (const b of bosses) expect(b.open).toBeGreaterThan(b.top + 0.99);
  });
});

describe("Seitenlängsrippe: Ende in der Throat-Ebene", () => {
  const ramp = (shape, length) => ({ wallRibFlankLongRampStartOn: true, wallRibFlankLongRampShape: shape, wallRibFlankLongRampStart: length });
  // Außenkante der Rippe an der Stelle τ in der Höhe h: z
  const zAt = (G, L, tau, h) => { const { P, N } = L.base(tau); return P[1] + h * N[1]; };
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
