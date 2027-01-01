// Runder Throat (throatMorph): Bogenlänge entlang der Wand, Eckradius, Länge des Übergangs
import { describe, it, expect } from "vitest";
import {
  createHornMath, makeProfile, crossSection, entrancePoints, linearWallPoints,
  wallPoint, cornerRadius, cornerDeficit, maxMorphLength, throatMorph, mouthRounding, mouthBend, maxMouthRound, mouthArea, frequencyEstimates,
} from "./horn-math.js";
import { areaCurve } from "./simulation.js";

const RT = 25.4;
const solve = (Lt, clothoid = 0) => createHornMath(140, { clothoid }).solveHorn(500, Lt, RT, 182, 90);
const profileOf = s => makeProfile(s, RT, 200, "exponential", 0.5);

/** Bogenlänge entlang der Wand bis zWall, numerisch über einen dichten Polygonzug. */
function polylineLength(s, zWall) {
  const pts = [...entrancePoints(s, 20000, 4000), ...linearWallPoints(s, 4000).slice(1)];
  if (pts.length === 0 || pts[0][1] > 0) pts.unshift([s.xTrans, s.zTrans]);
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
    if (z1 >= zWall) {
      const f = (zWall - z0) / (z1 - z0);
      return len + f * Math.hypot(x1 - x0, z1 - z0);
    }
    len += Math.hypot(x1 - x0, z1 - z0);
  }
  return len;
}

describe("Bogenlänge entlang der Wand (wallPoint)", () => {
  for (const [name, s] of [["Traktrix", solve(60)], ["Traktrix + Klothoide", solve(60, 30)], ["ohne Traktrix", solve(0)]]) {
    it(`${name}: gleich der Länge des Polygonzugs`, () => {
      const profile = profileOf(s);
      for (const f of [0, 0.05, 0.2, 0.5, 0.9, 1]) {
        const zWall = s.zMouth * f;
        expect(wallPoint(s, profile, zWall).sWall).toBeCloseTo(polylineLength(s, zWall), 2);
      }
    });
  }

  it("am Throat: s = 0, x = rt, Höhe = rt", () => {
    const s = solve(60);
    const p = wallPoint(s, profileOf(s), 0);
    expect(p.sWall).toBeCloseTo(0, 9);
    expect(p.xWall).toBeCloseTo(RT, 6);
    expect(p.hWall).toBeCloseTo(RT, 9);
  });
});

describe("Eckradius (cornerRadius)", () => {
  const morph = { r: RT, length: 50 };
  it("rt am Throat, rt/2 in der Mitte, 0 am Ende und danach, ohne Übergang 0", () => {
    expect(cornerRadius(0, morph)).toBeCloseTo(RT, 12);
    expect(cornerRadius(25, morph)).toBeCloseTo(RT / 2, 12);
    expect(cornerRadius(50, morph)).toBe(0);
    expect(cornerRadius(80, morph)).toBe(0);
    expect(cornerRadius(10, null)).toBe(0);
  });
  it("fällt linear mit der Bogenlänge", () => {
    for (let sw = 0; sw <= 50; sw += 5) expect(cornerRadius(sw, morph)).toBeCloseTo(RT * (1 - sw / 50), 12);
  });
  it("fällt monoton", () => {
    let prev = Infinity;
    for (let sw = 0; sw <= 50; sw += 0.5) {
      const r = cornerRadius(sw, morph);
      expect(r).toBeLessThanOrEqual(prev);
      prev = r;
    }
  });
});

describe("Länge des Übergangs (maxMorphLength, throatMorph)", () => {
  it("höchstens die ganze Wand bis zum Mund – dort ist r = 0", () => {
    for (const s of [solve(60), solve(0), solve(60, 30)]) {
      const max = maxMorphLength(s);
      expect(max).toBeCloseTo(polylineLength(s, s.zMouth), 2);
      expect(cornerRadius(wallPoint(s, profileOf(s), s.zMouth).sWall, { r: RT, length: max })).toBe(0);
    }
  });

  it("Standard = Throat-Durchmesser; zu lang wird begrenzt", () => {
    const s = solve(60);
    expect(throatMorph(s, RT, null)).toMatchObject({ r: RT, length: 2 * RT, limited: false });
    const m = throatMorph(s, RT, 5000);
    expect(m.limited).toBe(true);
    expect(m.length).toBeCloseTo(maxMorphLength(s), 9);
  });

  it("auch ohne Traktrix und mit Verrundung möglich", () => {
    expect(throatMorph(solve(0), RT, null)).toMatchObject({ length: 2 * RT, limited: false });
    expect(throatMorph(solve(60), RT, 200)).toMatchObject({ length: 200, limited: false });
  });
});

describe("Querschnitt mit rundem Throat", () => {
  const s = solve(60), profile = profileOf(s);
  const morph = throatMorph(s, RT, null);

  it("je Wellenfront genau der Abzug (4 − π)·r² mit dem Radius ihres Wandpunkts", () => {
    const zWalls = [0, 5, 10, 20, 30, 45, 60, 120, 300];
    const square = crossSection(s, profile, 0, zWalls);
    const round = crossSection(s, profile, 0, zWalls, morph);
    expect(round).toHaveLength(square.length + 1);   // + Stützstelle am Ende des Übergangs
    for (const p of square.slice(1)) {
      const q = round.find(r => r.zWall === p.zWall);
      const r = cornerRadius(wallPoint(s, profile, p.zWall).sWall, morph);
      expect(q.cornerR).toBeCloseTo(r, 12);
      expect(p.A - q.A).toBeCloseTo(cornerDeficit(r), 9);
    }
  });

  it("erste Wellenfront mit Eckradius rt, hinter dem Übergang unverändert", () => {
    const round = crossSection(s, profile, 100, null, morph);
    expect(round[1].cornerR).toBeCloseTo(RT, 9);
    const square = crossSection(s, profile, 100);
    expect(round.at(-1).A).toBe(square.at(-1).A);
  });

  it("die Ecke wird an der Wand bemessen, nicht auf der Achse: Wandpunkt liegt hinter der Wellenfront", () => {
    const round = crossSection(s, profile, 100, null, morph);
    const inside = round.filter(p => p.cornerR > 0 && p.zWall > 0);
    for (const p of inside) expect(p.zWall).toBeLessThan(p.z);
  });

  it("Simulation: Halsfläche = Kreis des Treiberausgangs", () => {
    expect(areaCurve(s, RT, profile, undefined, morph).S[0]).toBeCloseTo(Math.PI * RT * RT * 1e-6, 15);
    expect(areaCurve(s, RT, profile).S[0]).toBeCloseTo(4 * RT * RT * 1e-6, 15);
  });

  it("Horn-Cutoff mit rundem Throat: Flare-Konstante um ln(4/π)/L größer", () => {
    const sq = frequencyEstimates(s, RT, 200), rd = frequencyEstimates(s, RT, 200, true);
    const c = 343000, L = s.zApex - s.hatTipZ;
    expect((rd.fcCut - sq.fcCut) * 4 * Math.PI / c).toBeCloseTo(Math.log(4 / Math.PI) / L, 12);
  });
});

describe("Mundverrundung (mouthRounding)", () => {
  const s = solve(60), profile = profileOf(s), S = maxMorphLength(s);

  it("Radius steigt gleichmäßig von 0 am Throat auf R am Mund (linear in der Bogenlänge)", () => {
    const morph = mouthRounding(s, profile, null, 30);
    expect(cornerRadius(0, morph)).toBe(0);
    expect(cornerRadius(S / 2, morph)).toBeCloseTo(15, 6);
    expect(cornerRadius(S, morph)).toBeCloseTo(30, 6);
    for (let k = 1; k <= 50; k++) expect(cornerRadius(S * k / 50, morph)).toBeCloseTo(30 * k / 50, 6);   // gleichbleibende Steigung
  });

  it("nie größer als fast die halbe Höhe an der Stelle; R wird auf maxMouthRound begrenzt", () => {
    const morph = mouthRounding(s, profile, null, 1e6);
    expect(morph.mouth.R).toBeCloseTo(maxMouthRound(profile(s.zApex), s.arcR), 9);
    for (let k = 0; k <= 40; k++) {
      const sw = S * k / 40, p = [0, 1].map(() => 0);
      void p;
      // halbe Höhe an der Stelle über die Wand (wallPoint) – der Radius bleibt darunter
      let lo = 0, hi = s.zMouth;
      for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; wallPoint(s, profile, mid).sWall < sw ? (lo = mid) : (hi = mid); }
      expect(cornerRadius(sw, morph)).toBeLessThanOrEqual(wallPoint(s, profile, lo).hWall + 1e-6);
    }
  });

  it("weicher Verlauf (mouthBend): Gerade, wo sie unter den Grenzen bleibt; sonst so wenig gebogen wie nötig, ohne Knick, nie über einer Grenze", () => {
    const n = 640, us = Array.from({ length: n + 1 }, (_, i) => i / n), at = (from, R, bend) => us.map(u => cornerRadius(u * 100, { r: from, length: 100, mouth: { R, S: 100, from, bend } }));
    const free = us.map(() => 1e3);
    expect(mouthBend(us, free, 40, 0)).toEqual({ u0: 0, k: 0, flat: false });
    // eckiger Throat: Grenze 10 + 90·u² schneidet die Gerade auf 80
    const lim = us.map(u => 10 + 90 * u * u), r = at(0, 80, mouthBend(us, lim, 80, 0));
    expect(Math.max(...r.map((x, i) => x - lim[i]))).toBeLessThanOrEqual(1e-9);
    expect(Math.min(...r.slice(1, -1).map((x, i) => lim[i + 1] - x))).toBeLessThan(1e-9);   // berührt sie: weniger Biegung ginge nicht
    expect(r[1] * n).toBeGreaterThan(20);                                                   // beginnt mit einer Steigung
    // runder Throat: bis 0,2 nur der Throatradius erlaubt, dann steil steigend
    const lim2 = us.map(u => u <= 0.2 ? 25 : 25 + 200 * (u - 0.2)), b2 = mouthBend(us, lim2, 60, 25), r2 = at(25, 60, b2);
    expect(b2.u0).toBeGreaterThanOrEqual(0.2);
    expect(b2.u0).toBeLessThan(0.2 + 2 / n);
    expect(Math.max(...r2.map((x, i) => x - lim2[i]))).toBeLessThanOrEqual(1e-9);
    expect(r2.at(-1)).toBe(60);
    // ohne Knick: der Sprung der Steigung zwischen Nachbarzellen geht mit der Zellbreite gegen 0 (heutige Regel bis 2026-12-30: 0,1 je mm)
    const slope = r2.slice(1).map((x, i) => (x - r2[i]) * n / 100);
    expect(Math.max(...slope.slice(1).map((x, i) => Math.abs(x - slope[i])))).toBeLessThan(0.01);
    for (const c of [r, r2]) for (let i = 1; i <= n; i++) expect(c[i]).toBeGreaterThanOrEqual(c[i - 1] - 1e-12);
  });

  it("zusammen mit dem Übergang am Throat: eine einzige Rampe vom Treiberkreis rt auf R, ohne Delle; die Übergangslänge gilt nicht mehr", () => {
    for (const R of [10, 30, 60]) {
      const both = mouthRounding(s, profile, throatMorph(s, RT, 120), R);
      expect(both).toMatchObject({ r: RT, length: S });
      expect(cornerRadius(0, both)).toBeCloseTo(RT, 9);
      expect(cornerRadius(S, both)).toBeCloseTo(R, 6);
      // monoton zwischen rt und R (nie unter dem kleineren der beiden Enden), im Inneren genau linear, soweit die Höhe nicht begrenzt
      for (let k = 1; k < 20; k++) {
        const r = cornerRadius(S * k / 20, both);
        expect(r).toBeGreaterThanOrEqual(Math.min(RT, R) - 1e-9);
        expect(r).toBeLessThanOrEqual(Math.max(RT, R) + 1e-9);
      }
      expect(mouthRounding(s, profile, throatMorph(s, RT, 300), R).mouth.from).toBe(RT);   // Länge egal
    }
    const a = mouthRounding(s, profile, throatMorph(s, RT, 60), 30), b = mouthRounding(s, profile, throatMorph(s, RT, 250), 30);
    for (const sw of [0, 20, 100, 200, S]) expect(cornerRadius(sw, a)).toBe(cornerRadius(sw, b));
  });

  it("Mundfläche und Grenzfrequenzen berücksichtigen die gerundeten Ecken", () => {
    const morph = mouthRounding(s, profile, null, 30), plain = mouthArea(s, 200);
    expect(mouthArea(s, 200, morph)).toBeCloseTo(plain - cornerDeficit(30), 6);
    expect(mouthArea(s, 200, null)).toBe(plain);
    // dieselbe Fläche wie am Ende der Flächenkurve (Simulation)
    expect(areaCurve(s, RT, profile, undefined, morph).S.at(-1) * 1e6).toBeCloseTo(mouthArea(s, 200, morph), 6);
    const f0 = frequencyEstimates(s, RT, 200), f1 = frequencyEstimates(s, RT, 200, false, morph);
    expect(f1.fcLow).toBeGreaterThan(f0.fcLow);                         // kleinere Mundfläche: höhere Grenzfrequenz
    expect(f1.fcCut).toBeLessThan(f0.fcCut);                            // kleinere Flare-Konstante: tiefere Cutoff-Frequenz
  });

  it("ohne nennenswerten Radius bleibt alles beim Alten", () => {
    expect(mouthRounding(s, profile, null, 0.2)).toBeNull();
    const throat = throatMorph(s, RT, 120);
    expect(mouthRounding(s, profile, throat, 0)).toBe(throat);
  });

  it("verkleinert die Querschnittsfläche am Mund um (4 − π)·R², davor weniger", () => {
    const plain = crossSection(s, profile, 50), rounded = crossSection(s, profile, 50, null, mouthRounding(s, profile, null, 30));
    const atWall = (pts, zWall) => pts.find(p => p.zWall === zWall);   // die Abtastpunkte stimmen bis auf die zusätzliche Stützstelle überein
    expect(atWall(plain, s.zMouth).A - atWall(rounded, s.zMouth).A).toBeCloseTo(cornerDeficit(30), 6);
    for (const p of plain) expect(atWall(rounded, p.zWall).A).toBeLessThanOrEqual(p.A + 1e-9);
    expect(atWall(rounded, 0).A).toBeCloseTo(atWall(plain, 0).A, 6);   // am Throat unverändert
  });
});
