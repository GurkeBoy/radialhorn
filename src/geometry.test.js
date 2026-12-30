/**
 * Rechenkern der abgeleiteten Geometrie (Worker): gleiche Ergebnisse wie die direkte Rechnung,
 * nur betroffene Stufen rechnen neu, übertragbare Daten, Objekte bleiben bei gleicher Version.
 */
import { describe, it, expect } from "vitest";
import { createHornMath, computeFillet, makeProfile, throatMorph } from "./horn-math.js";
import { flangeLayout, shellPlanOutline } from "./horn-mesh.js";
import { createGeometryEngine, adoptGeometry, exportDesign, GEOMETRY_KEYS, FLARE_MIN_SPAN } from "./geometry.js";

const BASE = {
  hornShape: "radial", mouthFlangeOn: false, mouthFlangeT: 12, mouthFlangeW: 25, mouthFlangeR: 15, mouthHoleMode: "sides", mouthHolesX: 3, mouthHolesY: 2, mouthHoles: 8, mouthHoleAngle: 0, mouthHoleD: 4.5, mouthHoleEdge: null, mouthSinkOn: true, mouthSinkD: 9, boxCorner: 20, ovalL: 300, ovalHFamily: "tractrixStraight", ovalHMouth: 260, ovalHAngle: 100, ovalHLt: 60, ovalHT: 0.5, ovalVFamily: "hypex", ovalVMouth: 150, ovalVAngle: 40, ovalVLt: 60, ovalVT: 0.5, ovalRimMode: "plane", ovalRimAngle: 30, rimMode: "wall", rimAngle: 30, crossShape: "rect", flareMode: "tractrix", flareZ: 200, arcOn: false, arcRadius: 120, filletClothoidOn: false, filletClothoidLength: 60,
  throatDiam: 50.8, openingAngle: 140, L: 700, Lt: 132.3, dw: 182, dh: 90, hMouth: 200, curve: "hypex", hypexT: 0.7,
  showRaumecke: true, showWandstaerke: true, wandstaerke: 10, filletOn: true, filletR: 477, clothoidOn: true, clothoidLength: 30,
  morphOn: true, morphLength: 473, mouthRoundOn: false, mouthRoundR: 20, flangeOn: true, flangeD: 120, flangeT: 10, holeCount: 4, holeCircle: 101.6, holeD: 6.6,
  holeAngle: 0, ribsOn: false, ribThickness: 4, ribLength: 30, ribTaperOn: false, ribEndRim: 1, ribEndTip: 1, ribHeadR: 0, ribRootR: 0, roundOn: false, roundR: 2, edgeOn: true, edgeR: 10,
  vanesOn: false, vaneCount: 2, vaneThickness: 2, vaneStartMode: "z", vaneStart: 300, vaneEndMode: "mouth", vaneEnd: 500, vaneTipStart: false, vaneTipEnd: false, vaneTipLength: 10,
  wallRibsOn: false, wallRibSide: "both", wallRibThickness: 4, wallRibHeight: 15, wallRibLongRampStartOn: false, wallRibLongRampStart: 20, wallRibLongRampEndOn: false, wallRibLongRampEnd: 20, wallRibCrossRampStartOn: false, wallRibCrossRampStart: 20, wallRibCrossRampEndOn: false, wallRibCrossRampEnd: 20, wallRibLongRampThrough: false, wallRibCrossRampThrough: false, wallRibCrossRampFlush: false,
  wallRibFlankHeight: 10, wallRibFlankLongOn: false, wallRibFlankLongCount: 1, wallRibFlankLongStartMode: "throat", wallRibFlankLongStart: 100, wallRibFlankLongEndMode: "mouth", wallRibFlankLongEnd: 300,
  wallRibFlankCrossOn: false, wallRibFlankCrossMode: "own", wallRibFlankCrossCount: 2, wallRibFlankCrossFrom: 150, wallRibFlankCrossTo: 300, wallRibConnectOn: false, wallRibCornerR: 10,
  wallRibLongHeadR: 0, wallRibLongRootR: 0, wallRibCrossEdgesLikeLong: true, wallRibCrossHeadR: 0, wallRibCrossRootR: 0, wallRibFlankEdgesLikeLong: true, wallRibFlankHeadR: 0, wallRibFlankRootR: 0,
  wallRibFlankLongRampStartOn: false, wallRibFlankLongRampStart: 20, wallRibFlankLongRampEndOn: false, wallRibFlankLongRampEnd: 20, wallRibFlankLongRampThrough: false,
  wallRibFlankCrossRampStartOn: false, wallRibFlankCrossRampStart: 20, wallRibFlankCrossRampEndOn: false, wallRibFlankCrossRampEnd: 20, wallRibFlankCrossRampThrough: false, wallRibFlankCrossRampFlush: false,
  wallRibLongRampShape: "linear", wallRibCrossRampShape: "linear", wallRibFlankLongRampShape: "linear", wallRibFlankCrossRampShape: "linear",
  wallRibFlankBossOn: false, wallRibFlankBossAll: true, wallRibFlankBossIds: [], wallRibFlankBossD: 12, wallRibFlankBossH: 15, wallRibFlankBoreD: 5.6, wallRibFlankBoreDepth: 8,
  wallRibCapOn: false, wallRibCap: null, wallRibNormal: false, wallRibBossNormal: false, wallRibLongOn: true, wallRibLongCount: 3, wallRibLongStartMode: "throat", wallRibLongStart: 100, wallRibLongEndMode: "mouth", wallRibLongEnd: 300,
  wallRibSplitOn: false, wallRibSplitZ: 150, wallRibSplitInto: 2, wallRibSplitLength: 60, wallRibCrossOn: false, wallRibCrossCount: 2, wallRibCrossFrom: 150, wallRibCrossTo: 300, wallRibCrossSpan: "wall", wallRibNodes: [], wallRibMantleLong: [], wallRibRingMode: "wave",
  wallRibCrossBossOn: false, wallRibCrossBossAll: true, wallRibCrossBossIds: [], wallRibCrossBossD: 12, wallRibCrossBossH: 15, wallRibCrossBoreD: 5.6, wallRibCrossBoreDepth: 8,
  vaneStagger: false, vaneStages: 1, vaneStagesAuto: false, vaneStageMode: "channel", vaneStageChannel: 30, vaneStageZ1: 200, vaneStageZ2: 300, vaneStageZ3: 400,
};

describe("createGeometryEngine: Radialhorn mit elliptischem Querschnitt", () => {
  const ELLIPSE = { ...BASE, crossShape: "ellipse" };

  it("trägt ellipse in s; ohne Eckverrundungen, gerundete Kanten und Lamellen (Eingaben werden ignoriert); Wand und Flansch folgen den Reglern", () => {
    const compute = createGeometryEngine();
    const v = compute({ ...ELLIPSE, morphOn: true, mouthRoundOn: true, edgeOn: true, vanesOn: true }).values;
    expect(v.s.ellipse).toBe(true);
    expect(v.morph).toBeNull();
    expect(v.vanes).toBeNull();
    expect(v.edge).toBe(0);
    expect(v.wall).toBe(10);
    expect(v.flange.thickness).toBe(10);
    expect(v.shellOuter.length).toBeGreaterThan(10);
    const rect = compute(BASE).values;
    expect(rect.s.ellipse).toBeUndefined();
    expect(v.s.xMouth).toBeCloseTo(rect.s.xMouth, 9);            // gleiche Horizontalkontur wie das Rechteck
  });

  it("Version ändert sich mit dem Querschnitt; Wechsel zurück stellt das Rechteck her", () => {
    const compute = createGeometryEngine();
    const a = compute(BASE), b = compute(ELLIPSE), c = compute(BASE);
    expect(b.versions.s).not.toBe(a.versions.s);
    expect(c.values.s.ellipse).toBeUndefined();
  });
});

describe("createGeometryEngine: ovale Form", () => {
  const OVAL = { ...BASE, hornShape: "oval" };

  it("liefert die ovale Lösung (klonbar), ohne Verrundungen und Lamellen; Wand, Flansch und Schalen-Umriss folgen den Reglern; Längen gelten unmittelbar", () => {
    const { values: v } = createGeometryEngine()(OVAL);
    expect(v.s.oval).toBe(true);
    expect(v.s.L).toBe(300);
    expect(v.LClamped).toBe(300);
    expect([v.fillet, v.morph, v.vanes, v.shellCut]).toEqual([null, null, null, null]);
    expect([v.wall, v.edge]).toEqual([10, 0]);
    expect(v.flange.thickness).toBe(10);
    expect(v.flange.centers.length).toBeGreaterThan(0);
    expect(v.shellOuter.h[0][1]).toBe(10);                 // Außenumriss beginnt an der Flansch-Vorderseite
    expect(v.shellOuter.v.at(-1)[1]).toBeCloseTo(300, 9);  // … und endet in der Mundebene
    expect(v.warnings.ovalProblems).toEqual([]);
    expect(structuredClone(v.s)).toEqual(v.s);
    expect(structuredClone(v.shellOuter)).toEqual(v.shellOuter);
  });

  it("ohne Wandstärke: keine Schale, kein Flansch; Raumecke, Kanten und Lamellen der Eingabe ändern die Lösung nicht", () => {
    const compute = createGeometryEngine();
    const a = compute(OVAL).values;
    const bare = compute({ ...OVAL, showWandstaerke: false }).values;
    expect([bare.wall, bare.flange, bare.shellOuter]).toEqual([0, null, null]);
    const b = compute({ ...OVAL, showRaumecke: false, edgeOn: false, vanesOn: true, wandstaerke: 30 }).values;
    expect(b.s).toEqual(a.s);
    expect(b.wall).toBe(30);
    expect(b.vanes).toBeNull();
  });

  it("Version bleibt bei gleichen Werten, ändert sich bei einem Profilwert; ungültige Achse: s = null mit Problem", () => {
    const compute = createGeometryEngine();
    const a = compute(OVAL), same = compute({ ...OVAL, dw: 100 }), other = compute({ ...OVAL, ovalVMouth: 200 });
    expect(same.versions.s).toBe(a.versions.s);
    expect(other.versions.s).not.toBe(a.versions.s);
    const bad = compute({ ...OVAL, ovalVFamily: "tractrix", ovalVMouth: 600, ovalL: 100 }).values;
    expect(bad.s).toBeNull();
    expect(bad.warnings.ovalProblems[0]).toMatchObject({ axis: "v", reason: "short" });
  });
});

describe("createGeometryEngine", () => {
  it("kennt genau die Geometrie-Werte", () => {
    expect([...GEOMETRY_KEYS].sort()).toEqual(Object.keys(BASE).sort());
  });

  it("gleiche Ergebnisse wie die direkte Rechnung", () => {
    const { values: v } = createGeometryEngine()(BASE);
    const rt = BASE.throatDiam / 2, math = createHornMath(140, { clothoid: 30 });
    const extra = (Math.cos(math.ALPHA2) + Math.sin(math.ALPHA2)) * 10;
    const LtMax = math.maxLt(700, rt, 182, 90);
    const LtMin = Math.max(math.minLtForRaumecke(700, rt, 182, 90, extra) ?? 0, math.minLtForClothoid(rt));
    const Lt = Math.min(Math.max(132.3, LtMin), LtMax);
    const LMax = math.maxLforRaumecke(Lt, rt, 182, 90, extra);
    const L = Math.min(700, LMax);
    const s = math.solveHorn(L, Lt, rt, 182, 90);
    expect(v.LtClamped).toBe(Lt);
    expect(v.LClamped).toBe(L);
    expect(v.s).toEqual(s);
    const fillet = computeFillet(s, rt, 200, "hypex", 0.7, 477);
    expect(v.fillet).toEqual(fillet);
    const profile = makeProfile(s, rt, 200, "hypex", 0.7, fillet), morph = throatMorph(s, rt, 473);
    expect(v.morph).toEqual(morph);
    expect(v.flange).toEqual(flangeLayout(s, rt, profile, fillet, 10, {
      diameter: 120, fallback: 182, thickness: 10, holes: { count: 4, circle: 101.6, diameter: 6.6, angle: 0 },
    }, 10, morph));
    expect(v.shellOuter).toEqual(shellPlanOutline(s, rt, 10, 10));
  });

  it("nur betroffene Stufen rechnen neu", () => {
    const compute = createGeometryEngine();
    let prev = compute(BASE);
    // geänderte Teile gegenüber dem vorigen Ergebnis
    const step = params => {
      const next = compute(params);
      const diff = Object.keys(next.versions).filter(k => next.versions[k] !== prev.versions[k]).sort();
      prev = next;
      return diff;
    };
    expect(step({ ...BASE })).toEqual([]);
    expect(step({ ...BASE, flangeD: 140 })).toEqual(["flange"]);
    expect(step({ ...BASE, flangeD: 140 })).toEqual([]);
    // Mundhöhe: Verrundung, Profil und alles daran – nicht die Lösung, nicht der Übergang, nicht der Grundriss
    expect(step({ ...BASE, flangeD: 140, hMouth: 210 })).toEqual(["fillet", "flange", "shellCut"]);
    expect(step({ ...BASE, flangeD: 140, hMouth: 210, L: 650 })).toContain("s");
  });

  it("Mundverrundung: eigener Eckradius im Übergang-Objekt; hängt nur dann am Profil", () => {
    const compute = createGeometryEngine();
    let prev = compute(BASE);
    const step = params => {
      const next = compute(params);
      const diff = Object.keys(next.versions).filter(k => next.versions[k] !== prev.versions[k]).sort();
      const before = prev;
      prev = next;
      return { diff, before, next };
    };
    expect(prev.values.morph.mouth).toBeUndefined();
    // ohne Mundverrundung ändert die Mundhöhe den Übergang nicht (Zwischenspeicher)
    expect(step({ ...BASE, hMouth: 210 }).diff).not.toContain("morph");
    const on = step({ ...BASE, hMouth: 210, mouthRoundOn: true });
    expect(on.diff).toContain("morph");
    expect(on.next.values.morph.mouth.R).toBe(20);
    // mit Übergang am Throat läuft eine Rampe vom Treiberkreis (rt) zum Mund; die Übergangslänge gilt nicht mehr (length = ganze Wand)
    expect(on.next.values.morph).toMatchObject({ r: on.before.values.morph.r, mouth: { from: on.before.values.morph.r } });
    expect(on.next.values.morph.length).toBeGreaterThan(on.before.values.morph.length);
    // mit Mundverrundung hängt der Übergang am Profil (die Höhe der Wand begrenzt den Radius)
    expect(step({ ...BASE, hMouth: 220, mouthRoundOn: true }).diff).toContain("morph");
    // Radius ändern: nur der Übergang und was daran hängt
    expect(step({ ...BASE, hMouth: 220, mouthRoundOn: true, mouthRoundR: 30 }).diff).toEqual(["flange", "morph"]);
  });

  it("Ergebnis ist übertragbar (structuredClone, wie postMessage)", () => {
    const r = createGeometryEngine()(BASE);
    expect(structuredClone(r.values)).toEqual(r.values);
  });
});

describe("adoptGeometry", () => {
  it("behält Objekte gleicher Version, übernimmt neue", () => {
    const compute = createGeometryEngine();
    const first = compute(BASE);
    const copy = structuredClone(compute({ ...BASE, flangeD: 140 }));   // wie aus dem Worker
    const next = adoptGeometry(first, copy);
    expect(next.values.s).toBe(first.values.s);
    expect(next.values.shellOuter).toBe(first.values.shellOuter);
    expect(next.values.flange).toBe(copy.values.flange);
    expect(next.values.flange.diameter).toBe(140);
    expect(next.params.flangeD).toBe(140);
  });

  it("Versionen verschiedener Kerne verwechseln sich nicht", () => {
    const a = createGeometryEngine()(BASE), b = createGeometryEngine()(BASE);
    expect(adoptGeometry(a, b).values.s).toBe(b.values.s);
  });
});

describe("Gesamtlänge und Raumecke", () => {
  const SIMPLE = { ...BASE, clothoidOn: false, filletOn: false, morphOn: false, showWandstaerke: false, flangeOn: false, edgeOn: false, Lt: 60 };
  const math = createHornMath(140), rt = BASE.throatDiam / 2;

  it("an der Raumecke: L wächst weiter, Lₜ folgt so, dass die Mundkante an der Wand liegt", () => {
    const LtAtLimit = math.minLtForRaumecke(700, rt, 182, 90);
    expect(LtAtLimit).toBeGreaterThan(60);                       // mit Lₜ = 60 läge L = 700 außerhalb
    const { values: v } = createGeometryEngine()({ ...SIMPLE, L: 700 });
    expect(v.LClamped).toBe(700);
    expect(v.LtClamped).toBe(LtAtLimit);
    expect(v.warnings.ltFollows).toBe(true);
    expect(v.warnings.raumecke).toBe(false);
    expect(v.Lmax).toBe(1200);                                   // Regler bis ans Ende, nicht bis zum heutigen L
    expect(math.maxLforRaumecke(v.LtClamped, rt, 182, 90)).toBeGreaterThanOrEqual(700);
  });

  it("eingestelltes Lₜ gilt wieder, sobald L kleiner wird; Lₜ ändert L nicht", () => {
    const compute = createGeometryEngine();
    expect(compute({ ...SIMPLE, L: 700 }).values.LtClamped).toBeGreaterThan(60);
    const back = compute({ ...SIMPLE, L: 450 }).values;
    expect(back.LtClamped).toBe(60);
    expect(back.warnings.ltFollows).toBe(false);
    for (const Lt of [10, 60, 150]) expect(compute({ ...SIMPLE, L: 700, Lt }).values.LClamped).toBe(700);
  });

  it("Untergrenze von L hängt nicht am eingestellten Lₜ: ein kurzes L lässt sich einstellen, Lₜ schrumpft mit und kehrt bei größerem L zurück", () => {
    for (const showRaumecke of [false, true]) for (const extra of [{}, { clothoidOn: true, clothoidLength: 20 }]) {
      const compute = createGeometryEngine();
      const base = { ...SIMPLE, showRaumecke, Lt: 60, ...extra };
      const { Lmin } = compute({ ...base, L: 500 }).values;
      expect(Lmin).toBe(compute({ ...base, Lt: 0, L: 500 }).values.Lmin);   // dieselbe Untergrenze, egal welches Lₜ eingestellt ist
      for (const L of [Lmin, Lmin + 5, Lmin + 40]) {
        const v = compute({ ...base, L }).values;
        expect(v.s).not.toBeNull();
        expect(v.LClamped).toBe(L);
        expect(v.LtClamped).toBeLessThanOrEqual(v.LtMax + 1e-9);
      }
      expect(compute({ ...base, L: 500 }).values.LtClamped).toBe(60);       // eingestelltes Lₜ gilt wieder
    }
  });

  it("ohne Raumecke zählt L ab dem Flansch (Throat-Ebene) – dasselbe Horn wie L + dh + dw/2 ab der Hut-Spitze", () => {
    const off = createGeometryEngine()({ ...SIMPLE, showRaumecke: false, L: 409 }).values;
    expect(off.LClamped).toBe(409);
    expect(off.s).toEqual(math.solveHorn(409 + 90 + 91, 60, rt, 182, 90));
    expect(off.s.zApex).toBeCloseTo(409, 9);                   // Throat-Ebene (z = 0) bis Mundscheitel
    expect(off.Lmin).toBe(math.minL(0, rt, 182, 90) - 181);   // kürzestes Horn: Lₜ schrumpft mit
    expect(off.LMaxRaumecke).toBe(null);
  });
});

describe("Rippen und Verrundung im Flansch", () => {
  const flangeOf = over => createGeometryEngine()({ ...BASE, ...over }).values.flange;

  it("ribsOn gibt die Rippenvorgabe an den Flansch, aus: keine", () => {
    expect(flangeOf({ ribsOn: true, ribThickness: 6, ribLength: 45 }).ribs).toEqual({ thickness: 6, length: 45, end: null });
    expect(flangeOf({ ribsOn: true, ribThickness: 6, ribLength: 45, ribTaperOn: true, ribEndRim: 1.5, ribEndTip: 2 }).ribs).toEqual({ thickness: 6, length: 45, end: { rim: 1.5, tip: 2 } });
    expect(flangeOf({ ribsOn: true, ribThickness: 2, ribLength: 45, ribTaperOn: true, ribEndRim: 3, ribEndTip: 1 }).ribs.end).toEqual({ rim: 2, tip: 1 });   // höchstens die Dicke
    expect(flangeOf({ ribsOn: false, ribThickness: 6, ribLength: 45 }).ribs).toBeNull();
  });

  it("roundOn gibt den Verrundungsradius an den Flansch, aus: 0", () => {
    expect(flangeOf({ roundOn: true, roundR: 3.5 }).round).toBe(3.5);
    expect(flangeOf({ roundOn: false, roundR: 3.5 }).round).toBe(0);
  });

  it("ohne Flansch oder ohne Wandstärke gibt es weder Flansch noch Rippen", () => {
    expect(flangeOf({ ribsOn: true, roundOn: true, flangeOn: false })).toBeNull();
    expect(flangeOf({ ribsOn: true, roundOn: true, showWandstaerke: false })).toBeNull();
  });

  it("Zwischenspeicher: jeder Rippen- und Verrundungswert erneuert den Flansch, unveränderte nicht", () => {
    const compute = createGeometryEngine();
    const on = { ...BASE, ribsOn: true, roundOn: true };
    let prev = compute(on);
    const renewed = over => {
      const next = compute({ ...on, ...over });
      const changed = next.versions.flange !== prev.versions.flange;
      prev = next;
      return changed;
    };
    expect(renewed({})).toBe(false);
    expect(renewed({ ribThickness: 6 })).toBe(true);
    expect(renewed({ ribThickness: 6 })).toBe(false);
    expect(renewed({ ribThickness: 6, ribLength: 50 })).toBe(true);
    expect(renewed({ ribThickness: 6, ribLength: 50, ribTaperOn: true })).toBe(true);
    expect(renewed({ ribThickness: 6, ribLength: 50, ribTaperOn: true, ribEndRim: 2 })).toBe(true);
    expect(renewed({ ribThickness: 6, ribLength: 50, ribTaperOn: true, ribEndRim: 2, ribEndTip: 3 })).toBe(true);
    expect(renewed({ ribThickness: 6, ribLength: 50, roundR: 3 })).toBe(true);
    expect(renewed({ ribThickness: 6, ribLength: 50, roundR: 3, ribsOn: false })).toBe(true);
    expect(renewed({ ribThickness: 6, ribLength: 50, roundR: 3, ribsOn: false, roundOn: false })).toBe(true);
  }, 120000);
});

describe("Lamellen", () => {
  const vanesOf = over => createGeometryEngine()({ ...BASE, ...over }).values.vanes;
  const ON = { vanesOn: true, vaneCount: 3, vaneThickness: 2, vaneStartMode: "z", vaneStart: 300, vaneEndMode: "mouth" };

  it("aus: keine; an: aufgelöst gegen die Lösung (Winkel, Beginn und Ende)", () => {
    expect(vanesOf({})).toBeNull();
    const compute = createGeometryEngine();
    const { values } = compute({ ...BASE, ...ON });
    expect(values.vanes.ok).toBe(true);
    expect(values.vanes.count).toBe(3);
    expect(values.vanes.zStart).toBeCloseTo(300, 9);
    expect(values.vanes.zEnd).toBeCloseTo(values.s.zApex, 9);
    expect(values.vanes.fractions[1]).toBeCloseTo(0, 12);
    expect(values.vanes.paths).toHaveLength(3);
  });

  it("Lamellen gibt es auch ohne Wandstärke (wie das Horn selbst), beim runden Horn keine", () => {
    expect(vanesOf({ ...ON, showWandstaerke: false })?.ok).toBe(true);
    expect(vanesOf({ ...ON, hornShape: "round", openingAngle: 70, L: 500, Lt: 60 })).toBeNull();
  });

  it("Zwischenspeicher: nur Lamellenwerte, Lösung und Wandstärke erneuern die Lamellen", () => {
    const compute = createGeometryEngine();
    let prev = compute({ ...BASE, ...ON });
    const renewed = over => {
      const next = compute({ ...BASE, ...ON, ...over });
      const changed = next.versions.vanes !== prev.versions.vanes;
      prev = next;
      return changed;
    };
    expect(renewed({})).toBe(false);
    expect(renewed({ hMouth: 250 })).toBe(false);            // Profil hängt nicht an der Lösung
    expect(renewed({ hMouth: 250, vaneCount: 4 })).toBe(true);
    expect(renewed({ hMouth: 250, vaneCount: 4, vaneThickness: 3 })).toBe(true);
    expect(renewed({ hMouth: 250, vaneCount: 4, vaneThickness: 3, vaneStart: 320 })).toBe(true);
    expect(renewed({ hMouth: 250, vaneCount: 4, vaneThickness: 3, vaneStart: 320, vaneEndMode: "z", vaneEnd: 600 })).toBe(true);
    expect(renewed({ hMouth: 250, vaneCount: 4, vaneThickness: 3, vaneStart: 320, vaneEndMode: "z", vaneEnd: 600, openingAngle: 120 })).toBe(true);
  }, 120000);

  it("übertragbar (structuredClone, wie postMessage)", () => {
    const { values } = createGeometryEngine()({ ...BASE, ...ON });
    expect(structuredClone(values.vanes)).toEqual(values.vanes);
  });
});

describe("createGeometryEngine: Beginn der senkrechten Aufweitung", () => {
  it("ohne Wahl bleibt s unverändert; ab z gilt die Stelle, begrenzt auf rt … Mundscheitel − FLARE_MIN_SPAN; nicht beim runden Horn", () => {
    const compute = createGeometryEngine();
    expect(compute(BASE).values.s.zFlare).toBeUndefined();
    expect(compute({ ...BASE, flareZ: 321 }).values.s.zFlare).toBeUndefined();   // nur mit flareMode "z"
    const at = z => compute({ ...BASE, flareMode: "z", flareZ: z }).values.s;
    expect(at(250).zFlare).toBe(250);
    expect(at(0).zFlare).toBeCloseTo(BASE.throatDiam / 2, 9);
    expect(at(5000).zFlare).toBeCloseTo(at(5000).zApex - FLARE_MIN_SPAN, 9);
    expect(compute({ ...BASE, flareMode: "z", hornShape: "round" }).values.s.zFlare).toBeUndefined();
  });

  it("Profil: waagerecht bis zur Stelle, dann Aufweitung bis zur halben Mundhöhe; Verrundung sitzt am neuen Knick", () => {
    const v = createGeometryEngine()({ ...BASE, flareMode: "z", flareZ: 250, filletOn: true, filletR: 100 }).values;
    const rt = BASE.throatDiam / 2;
    const sharp = makeProfile(v.s, rt, BASE.hMouth, BASE.curve, BASE.hypexT, null);
    expect(sharp(250)).toBe(rt);
    expect(sharp(260)).toBeGreaterThan(rt);
    expect(sharp(v.s.zApex)).toBeCloseTo(BASE.hMouth / 2, 9);
    expect(v.fillet.zT1).toBeLessThan(250);
    expect(v.fillet.zT2).toBeGreaterThan(250);
  });
});

describe("exportDesign: Entwurf der Exporte aus Reglerwerten und Engine-Ergebnis (derselbe Weg in App und Tests)", () => {
  // Radialhorn: Flansch, Wandrippen, Lamellen, Kanten und Übergang belegt (den Mundflansch prüft mouth-flange.test.js, das Radialhorn hat keinen)
  it("reicht die Teile der Engine unverändert weiter und baut das Profil aus Lösung und Verrundung", () => {
    const p = { ...BASE, showWandstaerke: true, wandstaerke: 10, flangeOn: true, ribsOn: true, wallRibsOn: true, vanesOn: true, edgeOn: true, morphOn: true };
    const v = createGeometryEngine()(p).values;
    const d = exportDesign(p, v);
    expect(d.flange).not.toBeNull();
    expect(d.wallRibs).not.toBeNull();
    expect(d.edgeR).toBeGreaterThan(0);
    expect(d.morph).not.toBeNull();
    for (const [key, from] of [["s", "s"], ["L", "LClamped"], ["fillet", "fillet"], ["wall", "wall"], ["flange", "flange"], ["mouthFlange", "mouthFlange"],
      ["vanes", "vanes"], ["wallRibs", "wallRibs"], ["edgeR", "edge"], ["morph", "morph"]]) expect(d[key], key).toBe(v[from]);
    for (const key of ["hMouth", "curve", "hypexT", "showRaumecke", "showWandstaerke", "wandstaerke"]) expect(d[key], key).toBe(p[key]);
    expect(d.rt).toBe(p.throatDiam / 2);
    const ref = makeProfile(v.s, p.throatDiam / 2, p.hMouth, p.curve, p.hypexT, v.fillet);
    for (const z of [0, 50, 300, v.s.zMouth]) expect(d.profile(z)).toBe(ref(z));
    const own = () => 1;
    expect(exportDesign(p, v, own).profile).toBe(own);
  });
});
